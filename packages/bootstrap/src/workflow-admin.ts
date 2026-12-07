import { randomUUID } from 'node:crypto';
import { ConfigError, redact } from '@openldr/core';
import {
  WorkflowSchema, WorkflowDefinitionSchema, runWorkflow, mapSecretFields, isSecretRef, isWebhookTrigger,
  findWebhookPathClaims, WebhookPathClaimedError, WorkflowChangedError, type RunEvent, type BinaryRef,
} from '@openldr/workflows';
import { ZodError } from 'zod';
import type { AppContext } from './index';
import type { AuditDetails } from './record-audit';
import { sealForSave, secretRefsOf } from './workflow-secret-seal';
import { duplicateWorkflow, newWorkflowId } from './workflow-duplicate';
import { syncWorkflowSchedules } from './workflow-schedules';
import { isProtectedWorkflowId, rebuildSystemWorkflow } from './system-workflows';

// The workflow writes, runs and reads the Workflows page uses, shared by workflows-routes.ts and the
// `openldr workflows` commands, so both give the same statuses, bodies and audit rows. Each returns
// the status and body the route sends, and the audit row the caller records: the route with the
// request's actor, the CLI with its own. The capability is checked before these run (the route's
// preHandler, or command-meta.ts for a served command).
//
// A write stores schedules and webhook paths here, so those follow at once wherever it runs. The
// running server's ingest, event and listener lists live in its memory: the route refreshes them
// after a write (refreshInServer in workflows-routes.ts), and a CLI write reaches them at the next
// server start.

type Ctx = Pick<AppContext, 'workflows' | 'cfg' | 'logger'>;

export interface WorkflowAdminResult {
  status: number;
  body: unknown;
  /** Set only when something changed: the row the caller records in the audit log. */
  audit?: AuditDetails;
}

/**
 * Hide the secrets in a definition for a list or an audit row (SEC-06). A `{ secretRef }` is an
 * opaque store id, so it stays. A plaintext webhook secret is removed and a plaintext auth headers
 * blob is masked whole.
 */
export function redactWorkflowSecrets(definition: unknown): unknown {
  return mapSecretFields(definition, (f) => {
    if (isSecretRef(f.value)) return;
    if (f.path.endsWith('.data.config.headers')) f.set('***');
    else f.set(undefined);
  });
}

/**
 * Remove every secret field, sealed or not, for a file that leaves this install. A `{ secretRef }`
 * names a row in this install's store, so it means nothing elsewhere. Returns the fields removed.
 */
export function stripWorkflowSecrets(definition: unknown): { definition: unknown; removed: string[] } {
  const removed: string[] = [];
  const out = mapSecretFields(definition, (f) => { removed.push(f.path); f.set(undefined); });
  return { definition: out, removed };
}

/**
 * Drop every `{ secretRef }` from a definition read from a file. A ref names a row in the store of
 * the workflow it came from, so an imported copy would share, and lose, that workflow's secret.
 * Plaintext secrets stay and are sealed on save. Returns the fields dropped.
 */
export function dropSecretRefs<T>(definition: T): { definition: T; dropped: string[] } {
  const dropped: string[] = [];
  const out = mapSecretFields(definition, (f) => { if (isSecretRef(f.value)) { dropped.push(f.path); f.set(undefined); } }) as T;
  return { definition: out, dropped };
}

/** GET /api/workflows: every workflow, its secrets redacted, with whether it is a system workflow. */
export async function listWorkflowsRedacted(ctx: Pick<AppContext, 'workflows'>): Promise<Array<Record<string, unknown>>> {
  const all = await ctx.workflows.store.list();
  return all.map((w) => ({ ...w, definition: redactWorkflowSecrets(w.definition), protected: isProtectedWorkflowId(w.id) }));
}

/** The message for a webhook path another enabled workflow holds, or null. */
async function pathClash(ctx: Ctx, w: { id: string; enabled: boolean; definition: { nodes: unknown[] } }): Promise<string | null> {
  if (!w.enabled) return null;
  const claims = await findWebhookPathClaims(
    w.definition.nodes as Parameters<typeof findWebhookPathClaims>[0],
    w.id,
    (path) => ctx.workflows.store.findByWebhookPath(path),
  );
  const c = claims[0];
  return c ? new WebhookPathClaimedError(c.path, c.name).message : null;
}

/** The status and body for a refused or failed write. */
export function workflowErrorResult(err: unknown): WorkflowAdminResult {
  if (err instanceof ZodError) return { status: 400, body: { error: 'invalid payload' } };
  // The database refused a webhook path claim: another enabled workflow holds it (store.ts).
  if (err instanceof WebhookPathClaimedError) return { status: 409, body: { error: err.message } };
  // Another save replaced the version this one was based on (store.ts, expectedVersion).
  if (err instanceof WorkflowChangedError) return { status: 409, body: { error: err.message } };
  // A secret with no SECRETS_ENCRYPTION_KEY set. Server config, not the caller's payload; nothing was stored.
  if (err instanceof ConfigError) return { status: 503, body: { error: err.message } };
  const msg = err instanceof Error ? err.message : String(err);
  const isConn = /ECONNREFUSED|ETIMEDOUT|connection|connect/i.test(msg);
  return { status: isConn ? 503 : 500, body: { error: msg } };
}

/**
 * Seal every plaintext secret into the secret store and store refs only (SEC-06). The ref-only
 * definition is built before `write` runs, so a missing key stores nothing. A refused write drops
 * only what this save sealed; a stored one drops only what the replaced version named.
 */
async function storeWithSecrets<T>(ctx: Ctx, workflowId: string, definition: unknown, previous: unknown, write: (sealed: unknown) => Promise<T>): Promise<T> {
  const sealed = await sealForSave(definition, workflowId, ctx.workflows.secretStore, ctx.cfg.SECRETS_ENCRYPTION_KEY, previous);
  let result: T;
  try {
    result = await write(sealed.definition);
  } catch (err) {
    await sealed.abort().catch((e) => ctx.logger.warn({ err: e }, 'could not drop the secrets of a refused workflow save'));
    throw err;
  }
  await sealed.commit().catch((e) => ctx.logger.warn({ err: e }, 'could not drop unused workflow secrets after a save'));
  return result;
}

async function syncTriggers(ctx: Ctx, workflow: { id: string; enabled: boolean; definition: unknown }): Promise<void> {
  await syncWorkflowSchedules({ schedules: ctx.workflows.schedules, logger: ctx.logger }, workflow);
}

/** POST /api/workflows: a new workflow from a create body. */
export async function createWorkflow(ctx: Ctx, body: unknown): Promise<WorkflowAdminResult> {
  try {
    const parsed = WorkflowSchema.parse(body);
    const clash = await pathClash(ctx, parsed);
    if (clash) return { status: 409, body: { error: clash } };
    const created = await storeWithSecrets(ctx, parsed.id, parsed.definition, null,
      (definition) => ctx.workflows.store.create({ ...parsed, definition: definition as typeof parsed.definition }));
    await syncTriggers(ctx, created);
    return { status: 200, body: created, audit: { action: 'workflow.create', entityType: 'workflow', entityId: created.id, before: null, after: created } };
  } catch (err) { return workflowErrorResult(err); }
}

/** PUT /api/workflows/:id: a field the body leaves out keeps its stored value. */
export async function updateWorkflow(ctx: Ctx, id: string, body: unknown): Promise<WorkflowAdminResult> {
  try {
    const before = await ctx.workflows.store.get(id);
    // The editor's Save sends the graph and name only. A field it leaves out keeps its stored
    // value, so a page opened before Disable never turns the workflow back on (review C7-1).
    const raw = (body ?? {}) as Record<string, unknown>;
    const parsed = WorkflowSchema.parse({
      ...raw,
      enabled: Object.hasOwn(raw, 'enabled') ? raw.enabled : (before?.enabled ?? true),
      description: Object.hasOwn(raw, 'description') ? raw.description : (before?.description ?? null),
    });
    const clash = await pathClash(ctx, { ...parsed, id });
    if (clash) return { status: 409, body: { error: clash } };
    // A save names only secrets the stored version holds. Another one comes from an editor opened
    // before a later save, whose clean-up may have dropped it: refuse rather than store a dead link.
    const held = new Set(secretRefsOf(before?.definition));
    if (secretRefsOf(parsed.definition).some((ref) => !held.has(ref))) throw new WorkflowChangedError();
    const updated = await storeWithSecrets(ctx, id, parsed.definition, before?.definition ?? null,
      (definition) => ctx.workflows.store.update(id, { ...parsed, definition: definition as typeof parsed.definition }, { expectedVersion: before?.version }));
    await syncTriggers(ctx, updated);
    return { status: 200, body: updated, audit: { action: 'workflow.update', entityType: 'workflow', entityId: id, before, after: updated } };
  } catch (err) { return workflowErrorResult(err); }
}

/**
 * Give one webhook trigger a new secret. Senders holding the old one are refused from the next
 * request, because the webhook reads the stored workflow each time. The secret is sealed like any
 * save and never appears in the body or the audit row. `nodeId` is needed only when the workflow
 * has more than one webhook trigger.
 */
export async function setWorkflowWebhookSecret(ctx: Ctx, id: string, secret: string, nodeId?: string): Promise<WorkflowAdminResult> {
  if (secret.length === 0) return { status: 400, body: { error: 'the secret is empty' } };
  try {
    const before = await ctx.workflows.store.get(id);
    if (!before) return { status: 404, body: { error: `unknown workflow: ${id}` } };
    const definition = structuredClone(before.definition) as { nodes: Array<{ id?: string; type?: string; data?: Record<string, unknown> }>; edges: unknown[] };
    const hooks = definition.nodes.filter((n) => isWebhookTrigger(n));
    if (hooks.length === 0) return { status: 400, body: { error: 'this workflow has no webhook trigger' } };
    const target = nodeId ? hooks.find((n) => n.id === nodeId) : hooks.length === 1 ? hooks[0] : undefined;
    if (!target) {
      const ids = hooks.map((n) => n.id).join(', ');
      return { status: 400, body: { error: nodeId ? `no webhook trigger ${nodeId}; this workflow has ${ids}` : `this workflow has more than one webhook trigger; name one with --node (${ids})` } };
    }
    target.data = { ...(target.data ?? {}), secret };
    const updated = await storeWithSecrets(ctx, id, definition, before.definition,
      (sealed) => ctx.workflows.store.update(id, { ...before, definition: sealed as typeof before.definition }, { expectedVersion: before.version }));
    await syncTriggers(ctx, updated);
    return {
      status: 200, body: { ok: true, id, nodeId: target.id ?? null },
      audit: {
        action: 'workflow.secret.set', entityType: 'workflow', entityId: id,
        before: { ...before, definition: redactWorkflowSecrets(before.definition) },
        after: { ...updated, definition: redactWorkflowSecrets(updated.definition) },
        metadata: { nodeId: target.id ?? null },
      },
    };
  } catch (err) { return workflowErrorResult(err); }
}

/** POST /api/workflows/:id/duplicate: a disabled copy with a fresh webhook secret and its own sealed secrets. */
export async function duplicateWorkflowById(ctx: Ctx, id: string, createdBy: string | null): Promise<WorkflowAdminResult> {
  try {
    const source = await ctx.workflows.store.get(id);
    if (!source) return { status: 404, body: { error: `unknown workflow: ${id}` } };
    const copy = await duplicateWorkflow(source, {
      newId: newWorkflowId(), secretStore: ctx.workflows.secretStore, key: ctx.cfg.SECRETS_ENCRYPTION_KEY, createdBy,
    });
    // The copy's secrets were sealed under its new id. If the copy is not stored, drop them.
    const created = await ctx.workflows.store.create(copy).catch(async (err) => {
      await ctx.workflows.secretStore.deleteForWorkflow(copy.id).catch(() => undefined);
      throw err;
    });
    await syncTriggers(ctx, created);
    return { status: 200, body: created, audit: { action: 'workflow.duplicate', entityType: 'workflow', entityId: created.id, before: null, after: created, metadata: { sourceId: id } } };
  } catch (err) { return workflowErrorResult(err); }
}

/** DELETE /api/workflows/:id: refuses a system workflow; removes the secrets and schedules too. */
export async function deleteWorkflowById(ctx: Pick<AppContext, 'workflows'>, id: string): Promise<WorkflowAdminResult> {
  if (isProtectedWorkflowId(id)) {
    const base = `'${id}' is a system workflow and cannot be deleted. Use reset to restore it to its default.`;
    return { status: 409, body: { error: id === 'wf-ingest' ? `${base} Form capture and automated ingest both run through it.` : base } };
  }
  const before = await ctx.workflows.store.get(id);
  await ctx.workflows.store.remove(id);
  await ctx.workflows.secretStore.deleteForWorkflow(id);
  await ctx.workflows.schedules.removeForWorkflow(id);
  // `before` can hold a plaintext secret from a graph saved before SEC-06, so it is masked.
  return { status: 200, body: { ok: true }, ...(before ? { audit: { action: 'workflow.delete', entityType: 'workflow', entityId: id, before: { ...before, definition: redactWorkflowSecrets(before.definition) }, after: null } } : {}) };
}

/**
 * POST /api/workflows/:id/reset: a system workflow back to its seeded graph. The webhook's stored
 * secret and the bound order form carry over; `secretPreserved` is false when there was no secret
 * to keep and a new one is now in force.
 */
export async function resetSystemWorkflow(ctx: Ctx, id: string): Promise<WorkflowAdminResult> {
  if (!isProtectedWorkflowId(id)) return { status: 400, body: { error: `'${id}' is not a system workflow; there is no default to reset to` } };
  const before = await ctx.workflows.store.get(id);
  if (!before) return { status: 404, body: { error: 'workflow not found' } };
  try {
    const { workflow, secretPreserved } = rebuildSystemWorkflow(before as never);
    // Reset seals like any save: with no secret to carry over, the rebuilt graph holds a fresh
    // plaintext one, which must not reach the definition, the audit log or the detail response.
    const updated = await storeWithSecrets(ctx, id, workflow.definition, before.definition,
      (definition) => ctx.workflows.store.update(id, { ...workflow, definition: definition as typeof workflow.definition }, { expectedVersion: before.version }));
    await syncTriggers(ctx, updated);
    return {
      status: 200, body: { ok: true, secretPreserved },
      // `before` can hold a live plaintext secret from a graph saved before SEC-06, so it is masked.
      audit: { action: 'workflow.reset', entityType: 'workflow', entityId: id, before: { ...before, definition: redactWorkflowSecrets(before.definition) }, after: updated, metadata: { secretPreserved } },
    };
  } catch (err) { return workflowErrorResult(err); }
}

export interface ManualRunOutcome {
  runId: string;
  status: string;
  result: unknown;
  /** Set when the run threw; the run is recorded as failed. */
  error: string | null;
  /**
   * Set when the steps ran but the run could not be saved to history. The outcome above still
   * stands: a step that saved records or called another system did so, so running it again repeats
   * that work.
   */
  historyError: string | null;
}

/**
 * Run a saved workflow by hand, with the configured code and loop limits, and record it as a
 * manual run. The route streams `onEvent` to Studio; the CLI waits for the outcome. A workflow runs
 * whether it is enabled or not, as Studio's Run button does. Running and recording are kept apart,
 * so a history store that fails never turns a finished run into a failed one.
 */
export async function runSavedWorkflow(
  ctx: Pick<AppContext, 'workflows' | 'cfg'>,
  workflow: { id: string; definition: unknown },
  opts: { input?: unknown; files?: Record<string, BinaryRef>; onEvent?: (evt: RunEvent) => void },
): Promise<ManualRunOutcome> {
  const def = WorkflowDefinitionSchema.parse(workflow.definition);
  const runId = randomUUID();
  let outcome: Omit<ManualRunOutcome, 'historyError'>;
  let row: Parameters<typeof ctx.workflows.runs.record>[0];
  try {
    const result = await runWorkflow(def.nodes, def.edges, {
      input: opts.input,
      files: opts.files,
      onEvent: opts.onEvent,
      codeLimits: { timeoutMs: ctx.cfg.WORKFLOW_CODE_TIMEOUT_MS, memoryMb: ctx.cfg.WORKFLOW_CODE_MEMORY_MB, enabled: ctx.cfg.WORKFLOW_CODE_ENABLED },
      loopMaxItems: ctx.cfg.WORKFLOW_LOOP_MAX_ITEMS,
      services: ctx.workflows.services,
      workflowId: workflow.id,
    });
    outcome = { runId, status: result.status, result, error: null };
    row = { id: runId, workflowId: workflow.id, triggerSource: 'manual', status: result.status, startedAt: result.startedAt, finishedAt: result.finishedAt, result, error: null };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    const now = new Date().toISOString();
    outcome = { runId, status: 'failed', result: null, error: message };
    row = { id: runId, workflowId: workflow.id, triggerSource: 'manual', status: 'failed', startedAt: now, finishedAt: now, result: { status: 'failed', results: [] }, error: message };
  }
  try {
    await ctx.workflows.runs.record(row);
    return { ...outcome, historyError: null };
  } catch (err) {
    // Redacted here, once: a driver error can echo a connection string, and the route logs this text.
    return { ...outcome, historyError: redact(err instanceof Error ? err.message : String(err)) };
  }
}
