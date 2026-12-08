import { readFileSync, writeFileSync } from 'node:fs';
import {
  createAppContext, createWorkflow, droppedSecretKinds, workflowImportWithoutSecrets, deleteWorkflowById, duplicateWorkflowById, listWorkflowsRedacted, newWorkflowId,
  recordAuditEvent, resetSystemWorkflow, runSavedWorkflow, setWorkflowWebhookSecret, stripWorkflowSecrets,
  type WorkflowAdminResult,
} from '@openldr/bootstrap';
import { loadConfig } from '@openldr/config';
import { callerName, cliNamedActor } from './cli-actor';
import { redact } from '@openldr/core';
import { redactError } from './redact-error';

// `openldr workflows list, export, import, copy, delete, reset, run, runs and set-secret`: the
// Workflows page's actions from the command line. Each write calls the same @openldr/bootstrap
// function as its route (workflow-admin.ts), so the checks, the stored workflow and the audit row
// match. The capability is checked by the server for a served run (command-meta.ts); a local run is
// the operator on the box.

type AppCtx = Awaited<ReturnType<typeof createAppContext>>;
type Wf = { id: string; name: string; enabled: boolean; protected?: boolean };

/** Printed after a write that changes triggers. The running server's in-memory lists follow at its next start. */
export const RESTART_NOTE = 'Webhooks and schedules follow now. Restart the server for listeners, ingest and event triggers to follow.';

/** Open the app, run one shared function, record its audit row, and print the result or refusal. */
async function runAdmin(
  command: string,
  opts: { json: boolean },
  run: (ctx: AppCtx) => Promise<WorkflowAdminResult>,
  done: (body: unknown) => string,
): Promise<number> {
  const ctx = await createAppContext(loadConfig());
  try {
    const r = await run(ctx);
    if (r.audit) await recordAuditEvent(ctx, cliNamedActor(), r.audit);
    if (r.status >= 300) {
      const error = (r.body as { error?: unknown } | null)?.error;
      process.stderr.write(`workflows ${command} refused: ${typeof error === 'string' ? redact(error) : `status ${r.status}`}\n`);
      return 1;
    }
    if (opts.json) process.stdout.write(JSON.stringify(r.body ?? {}, null, 2) + '\n');
    else process.stdout.write(done(r.body) + '\n');
    return 0;
  } finally {
    await ctx.close();
  }
}

/** A stored run with its error texts redacted: a driver error can echo a connection string. */
function redactRun<T extends { error?: unknown; result?: unknown }>(run: T): T {
  const result = run.result as { results?: Array<{ error?: unknown }> } | null | undefined;
  return {
    ...run,
    error: typeof run.error === 'string' ? redact(run.error) : run.error,
    ...(result && Array.isArray(result.results)
      ? { result: { ...result, results: result.results.map((n) => (typeof n.error === 'string' ? { ...n, error: redact(n.error) } : n)) } }
      : {}),
  };
}

/** A stored time as ISO 8601. The run store returns a Date from Postgres and a string from pg-mem. */
const isoTime = (t: unknown): string => { const d = new Date(t as string); return Number.isNaN(d.getTime()) ? String(t) : d.toISOString(); };

const refuse = (command: string, msg: string): number => { process.stderr.write(`workflows ${command} refused: ${msg}\n`); return 1; };

/** Read a JSON file, or say why it cannot be read. */
function readJson(file: string): { ok: true; value: unknown } | { ok: false; msg: string } {
  try {
    return { ok: true, value: JSON.parse(readFileSync(file, 'utf8')) };
  } catch (err) {
    return { ok: false, msg: err instanceof SyntaxError ? `${file} is not valid JSON` : `cannot read ${file}: ${redactError(err)}` };
  }
}

/** Every workflow, with its secrets hidden as the Workflows list hides them. */
export async function runWorkflowsList(opts: { json: boolean }): Promise<number> {
  const ctx = await createAppContext(loadConfig());
  try {
    const rows = await listWorkflowsRedacted(ctx) as unknown as Wf[];
    if (opts.json) { process.stdout.write(JSON.stringify(rows, null, 2) + '\n'); return 0; }
    process.stdout.write((rows.map((w) => `${w.id}\t${w.enabled ? 'enabled' : 'disabled'}${w.protected ? '\tsystem' : ''}\t${w.name}`).join('\n') || '(no workflows)') + '\n');
    return 0;
  } finally {
    await ctx.close();
  }
}

/**
 * Write a workflow to a file that `workflows import` or Studio's Import reads. Secrets are left out,
 * sealed or not: a sealed one names a row in this install's store and means nothing elsewhere.
 */
export async function runWorkflowsExport(id: string, opts: { json: boolean; out: string }): Promise<number> {
  const ctx = await createAppContext(loadConfig());
  try {
    const w = await ctx.workflows.store.get(id);
    if (!w) return refuse('export', `unknown workflow: ${id}`);
    const { definition, removed } = stripWorkflowSecrets(w.definition);
    writeFileSync(opts.out, JSON.stringify({ name: w.name, description: w.description, definition, enabled: w.enabled }, null, 2) + '\n');
    if (opts.json) process.stdout.write(JSON.stringify({ out: opts.out, id, secretsLeftOut: removed }) + '\n');
    else {
      process.stdout.write(`wrote "${w.name}" to ${opts.out}\n`);
      if (removed.length > 0) process.stdout.write(`left out ${removed.length} secret field(s): ${removed.join(', ')}. Set a webhook secret after import with workflows set-secret; set HTTP auth headers again in Studio.\n`);
    }
    return 0;
  } finally {
    await ctx.close();
  }
}

/**
 * Add a workflow from a file, as Import on the Workflows page does. A sealed secret in the file
 * names a row of another workflow, so it is dropped; a webhook with no secret refuses every request
 * until one is set.
 */
export async function runWorkflowsImport(file: string, opts: { json: boolean }): Promise<number> {
  const read = readJson(file);
  if (!read.ok) return refuse('import', read.msg);
  const prepared = workflowImportWithoutSecrets(read.value, newWorkflowId());
  if (!prepared) return refuse('import', `${file} needs a "name" and a "definition" with "nodes" and "edges" arrays`);
  const { input, dropped } = prepared;
  return runAdmin('import', opts, (ctx) => createWorkflow(ctx, input), (b) => {
    const w = b as Wf;
    const lines = [`imported "${w.name}" as ${w.id} (${w.enabled ? 'enabled' : 'disabled'}). ${RESTART_NOTE}`];
    if (dropped.length > 0) {
      lines.push(`left out the ${droppedSecretKinds(dropped).join(' and ')} saved in another workflow (${dropped.join(', ')}), so it was imported disabled. Set them again (a webhook secret with workflows set-secret, HTTP auth headers in Studio), then run workflows enable ${w.id}.`);
    }
    return lines.join('\n');
  });
}

/** A disabled copy with a fresh webhook secret, as Duplicate on the Workflows page makes. */
export async function runWorkflowsCopy(id: string, opts: { json: boolean }): Promise<number> {
  return runAdmin('copy', opts, (ctx) => duplicateWorkflowById(ctx, id, callerName()), (b) => {
    const w = b as Wf;
    return `copied ${id} as ${w.id} ("${w.name}"). The copy is disabled: change its webhook path, then run workflows enable ${w.id}.`;
  });
}

/** Delete a workflow, its secrets and its schedules. System workflows are refused; reset them instead. */
export async function runWorkflowsDelete(id: string, opts: { json: boolean; force: boolean }): Promise<number> {
  if (!opts.force) return refuse('delete', `this removes ${id}, its secrets and its schedules; re-run with --force`);
  return runAdmin('delete', opts, (ctx) => deleteWorkflowById(ctx, id), () => `deleted ${id}. ${RESTART_NOTE}`);
}

/** Put a system workflow back to its seeded graph. Says when a new webhook secret is now in force. */
export async function runWorkflowsReset(id: string, opts: { json: boolean; force: boolean }): Promise<number> {
  if (!opts.force) return refuse('reset', `this replaces ${id}'s graph with the default; re-run with --force`);
  return runAdmin('reset', opts, (ctx) => resetSystemWorkflow(ctx, id), (b) => {
    const preserved = (b as { secretPreserved?: boolean }).secretPreserved !== false;
    return `reset ${id} to its default. ${RESTART_NOTE}` + (preserved ? ''
      : `\nWARNING: ${id} had no webhook secret to keep, so a new one is now in force and senders are refused. Set one you can give them with workflows set-secret ${id}.`);
  });
}

/**
 * Run a saved workflow now, as the Run button does, with the same code and loop limits. Its steps
 * do what they always do: a step that saves records or calls another system does so.
 */
export async function runWorkflowsRun(id: string, opts: { json: boolean; input?: string }): Promise<number> {
  let input: unknown;
  if (opts.input) {
    const read = readJson(opts.input);
    if (!read.ok) return refuse('run', read.msg);
    input = read.value;
  }
  const ctx = await createAppContext(loadConfig());
  try {
    const w = await ctx.workflows.store.get(id);
    if (!w) return refuse('run', `unknown workflow: ${id}`);
    const outcome = redactRun({ ...(await runSavedWorkflow(ctx, w, { input })) });
    const historyError = outcome.historyError === null ? null : redact(outcome.historyError);
    await recordAuditEvent(ctx, cliNamedActor(), { action: 'workflow.run', entityType: 'workflow', entityId: id, metadata: { runId: outcome.runId, status: outcome.status } });
    if (opts.json) process.stdout.write(JSON.stringify({ ...outcome, historyError }, null, 2) + '\n');
    else {
      process.stdout.write(`run ${outcome.runId} ${outcome.status}\n`);
      if (outcome.error) process.stderr.write(`workflows run failed: ${outcome.error as string}\n`);
      else if (outcome.status !== 'completed' && historyError === null) process.stderr.write(`a step failed; see workflows runs show ${outcome.runId}\n`);
    }
    // The steps' outcome decides the exit code. A missing history row does not undo saved work, so
    // the run must not be repeated for it.
    if (historyError !== null) process.stderr.write(`the run finished but was not saved to run history: ${historyError}. Do not run it again for this; its steps already ran.\n`);
    return outcome.status === 'completed' ? 0 : 1;
  } finally {
    await ctx.close();
  }
}

/** A workflow's recorded runs, newest first, 1 to 100 at a time. */
export async function runWorkflowsRunsList(workflowId: string, opts: { json: boolean; limit?: string; offset?: string }): Promise<number> {
  const limit = Number(opts.limit ?? '25');
  const offset = Number(opts.offset ?? '0');
  if (!Number.isSafeInteger(limit) || limit < 1 || limit > 100 || !Number.isSafeInteger(offset) || offset < 0) {
    return refuse('runs list', 'limit must be 1 to 100; offset must be a non-negative integer');
  }
  const ctx = await createAppContext(loadConfig());
  try {
    const rows = (await ctx.workflows.runs.list(workflowId, { limit, offset })).map(redactRun);
    if (opts.json) process.stdout.write(JSON.stringify(rows, null, 2) + '\n');
    else process.stdout.write((rows.map((r) => `${r.id}\t${r.status}\t${r.triggerSource}\t${isoTime(r.startedAt)}${r.error ? `\t${r.error}` : ''}`).join('\n') || '(no runs)') + '\n');
    return 0;
  } finally {
    await ctx.close();
  }
}

/** One recorded run with each step's result. */
export async function runWorkflowsRunsShow(runId: string, _opts: { json: boolean }): Promise<number> {
  const ctx = await createAppContext(loadConfig());
  try {
    const run = await ctx.workflows.runs.get(runId);
    if (!run) return refuse('runs show', `unknown run: ${runId}`);
    process.stdout.write(JSON.stringify(redactRun(run), null, 2) + '\n');
    return 0;
  } finally {
    await ctx.close();
  }
}

/**
 * Give a webhook trigger a new secret, read from a file so it stays out of the command line and
 * shell history. Senders holding the old secret are refused from the next request. The secret is
 * never printed or audited.
 */
export async function runWorkflowsSetSecret(id: string, secretFile: string, opts: { json: boolean; force: boolean; node?: string }): Promise<number> {
  if (!opts.force) return refuse('set-secret', `senders using ${id}'s current secret are refused from the next request; re-run with --force`);
  let secret: string;
  try {
    // One trailing newline is what an editor or `echo` adds; it is not part of the secret.
    secret = readFileSync(secretFile, 'utf8').replace(/\r?\n$/, '');
  } catch (err) {
    return refuse('set-secret', `cannot read ${secretFile}: ${redactError(err)}`);
  }
  if (secret.length === 0) return refuse('set-secret', `${secretFile} is empty`);
  return runAdmin('set-secret', opts, (ctx) => setWorkflowWebhookSecret(ctx, id, secret, opts.node), (b) => {
    const node = (b as { nodeId?: string | null }).nodeId;
    return `set a new webhook secret on ${id}${node ? ` (${node})` : ''}. Senders must use it from now on.`;
  });
}
