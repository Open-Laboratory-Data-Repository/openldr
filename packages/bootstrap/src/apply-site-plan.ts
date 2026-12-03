import { ExclusiveBusy, runExclusive, type ReceivedPlanStore } from '@openldr/db';
import { announceSiteDecision } from './site-change';
import type { Kysely } from 'kysely';
import { capabilityLabel, type Bundle } from '@openldr/marketplace';
import { parseSitePlan, type PlanResult, type PlanStepResult, type SitePlan } from '@openldr/sync';
import type { InstallerCapabilities } from './content-pack-profile';
import { installMarketplaceBundle, type InstallBundleOptions, type InstallBundleResult } from './marketplace-install';
import { createMarketplaceRegistries } from './marketplace-registries';
import { checkBundleKind, planDifference, planDifferenceDeps, type PlanStep } from './plan-difference';
import { CE_VERSION } from './plugin-registry';
import { recordAuditEvent, type AuditActor } from './record-audit';
import { setSyncIntervalOnly } from './sync-settings';
import { writeUpdateRequest as writeRequestFile, type UpdateRequest } from './update-files';
import { randomUUID } from 'node:crypto';
// Type-only: index.ts re-exports this module, so a value import of AppContext would make a cycle.
import type { AppContext } from './index';

// Central management slice 2, site side: a site administrator approves or declines the plan
// central sent. Approval works out the changes again, runs them in order (plugins, packs,
// settings) and stops at the first failure. Nothing here runs without that approval.

/** Who approves or declines. `auditActor` is how the audit records them when it is not a Studio
 *  user: the CLI passes cliActor(), so a local or served CLI approval keeps its own actor. */
export interface Approver { id: string | null; name: string; capabilities: InstallerCapabilities; auditActor?: AuditActor }
export type Decliner = Omit<Approver, 'capabilities'>;

export function auditActorOf(a: Decliner): AuditActor {
  return a.auditActor ?? { actorType: 'user', actorId: a.id, actorName: a.name };
}

/** Another apply holds the lock: in this process, or in a CLI command or the server elsewhere. */
export class ApplyBusyError extends Error {
  constructor() { super('another apply of central\'s changes is running'); this.name = 'ApplyBusyError'; }
}

/** Runs work while no other process on this database applies central's changes. A PostgreSQL
 *  advisory lock (runExclusive): a process that stops loses it with its connection. */
export type ApplyLock = <T>(work: () => Promise<T>) => Promise<T>;

export function planApplyLock(db: Kysely<any>): ApplyLock {
  return async (work) => {
    try {
      return await runExclusive(db, 'openldr:central-plan-apply', 1000, work);
    } catch (err) {
      if (err instanceof ExclusiveBusy) throw new ApplyBusyError();
      throw err;
    }
  };
}

/** The revision is not the current one in a state that allows this: a stale page, or an apply running. */
export class StalePlanError extends Error {
  constructor(public revision: number) { super(`plan revision ${revision} is not the current one`); this.name = 'StalePlanError'; }
}

export interface ApplyDeps {
  store: ReceivedPlanStore;
  difference(plan: SitePlan): Promise<PlanStep[]>;
  findBundle(spec: { id: string; version: string }): Promise<Bundle>;
  install(bundle: Bundle, opts: InstallBundleOptions): Promise<InstallBundleResult>;
  setSyncInterval(minutes: number, approver: Approver): Promise<void>;
  setUpdateCheck(on: boolean, approver: Approver): Promise<void>;
  audit(action: string, metadata: Record<string, unknown>, approver: Decliner): Promise<void>;
  /** Slice 4: writes update/request.json in the data folder. The launcher watches it and stops for
   *  the update. Throws when it cannot be written. */
  writeUpdateRequest(req: UpdateRequest): void;
  /** A new id for one update attempt. */
  newAttempt(): string;
  /** The apply lock. Recovery at server start takes the same one. */
  exclusive: ApplyLock;
  now(): Date;
  /** A decision was stored: send its result to central now (Codex #840). Must not throw. */
  decided?(): Promise<void>;
}

const messageOf = (e: unknown): string => (e instanceof Error ? e.message : String(e));

// The result goes to central, whose parser refuses empty strings and anything past its limits
// (packages/sync/src/site-plan.ts). A result it refused would never be acknowledged, and the site
// would then refuse every newer plan. So everything this site writes into a result is bounded here.
const clip = (s: string, max: number, empty: string): string => (s.length === 0 ? empty : s.slice(0, max));
const errorText = (e: unknown): string => clip(messageOf(e), 2000, 'failed with no message');

/** For each plugin, the permissions the approver was shown when they approved. */
export type ReviewedCapabilities = Record<string, string[]>;

type RunnableStep = Exclude<PlanStep, { kind: 'openldr' }>;

/** What an approval answers when it starts an OpenLDR update: the revision is held as updating, and
 *  its result comes after the restart (finishUpdate). */
export interface UpdateStarted { revision: number; outcome: 'updating'; version: string; at: string }

async function runStep(deps: ApplyDeps, step: RunnableStep, approver: Approver, reviewed: ReviewedCapabilities): Promise<PlanStepResult> {
  const done = (ok: boolean, error: string | null): PlanStepResult => ({
    kind: step.kind, id: clip(step.id, 200, '-'), to: clip(step.to, 200, '-'), ok, error: error === null ? null : clip(error, 2000, 'failed with no message'),
  });
  try {
    if (step.kind === 'setting') {
      if (step.id === 'syncIntervalMinutes') await deps.setSyncInterval(Number(step.to), approver);
      else await deps.setUpdateCheck(step.to === 'on', approver);
      return done(true, null);
    }
    const bundle = await deps.findBundle({ id: step.id, version: step.to });
    checkBundleKind(step.kind, step.id, bundle.manifest);
    // The manifest's own capability objects: the plugin runtime compares the acknowledgement with
    // them exactly. The approver was shown one line each (capabilityLabel), so compare those lines.
    const caps: unknown[] = Array.isArray(bundle.manifest.capabilities) ? bundle.manifest.capabilities : [];
    if (step.kind === 'plugin') {
      // Only what the approver was shown may be acknowledged. A bundle that now asks for more
      // needs a fresh look, not a silent grant.
      const shown = new Set(reviewed[step.id] ?? []);
      const extra = caps.map(capabilityLabel).filter((c) => !shown.has(c));
      if (extra.length > 0) return done(false, `${step.id} now asks for permissions you were not shown: ${extra.join(', ')}. Look at the changes again.`);
    }
    const result = await deps.install(bundle, {
      actor: { id: approver.id, name: approver.name },
      installerCapabilities: approver.capabilities,
      approval: { approvedBy: approver.name, acknowledgedCapabilities: caps as never },
    });
    if (result.kind === 'content-pack' && result.status === 'failed') {
      return done(false, `${result.failedStep !== undefined ? `step ${result.failedStep}: ` : ''}${result.error ?? 'the pack failed'}`);
    }
    return done(true, null);
  } catch (e) {
    return done(false, errorText(e));
  }
}

/** Apply the current revision for an approver. Throws StalePlanError when it is not the current
 *  waiting or failed revision; any other failure ends as a failed result, never a throw. */
export async function applySitePlan(deps: ApplyDeps, revision: number, approver: Approver, reviewed: ReviewedCapabilities): Promise<PlanResult | UpdateStarted> {
  try {
    return await deps.exclusive(() => applyLocked(deps, revision, approver, reviewed));
  } catch (e) {
    if (e instanceof ApplyBusyError) throw new StalePlanError(revision);
    throw e;
  }
}

async function applyLocked(deps: ApplyDeps, revision: number, approver: Approver, reviewed: ReviewedCapabilities): Promise<PlanResult | UpdateStarted> {
  if (!(await deps.store.startApply(revision))) throw new StalePlanError(revision);

  let steps: PlanStepResult[];
  let update: Extract<PlanStep, { kind: 'openldr' }> | null = null;
  // Everything after startApply is inside the try, so the revision always ends applied or failed
  // and never stays applying (a restart mid-apply is recovered at start: recoverInterruptedApply).
  try {
    const row = await deps.store.get();
    const plan = row ? parseSitePlan(row.plan) : null;
    if (!plan) throw new Error('the stored plan cannot be read');
    const changes = await deps.difference(plan);
    steps = [];
    for (const step of changes) {
      if (step.kind === 'openldr') {
        if (step.problem !== null) {
          steps.push({ kind: 'openldr', id: 'openldr', to: clip(step.to, 200, '-'), ok: false, error: clip(step.problem, 2000, '-') });
          break;
        }
        // Slice 4: the update is the last thing this process does for the revision. Whatever comes
        // after it in the plan runs after the restart (finishUpdate), under this same approval.
        update = step;
        break;
      }
      const r = await runStep(deps, step, approver, reviewed);
      steps.push(r);
      if (!r.ok) break; // stop at the first failure
    }
  } catch (e) {
    steps = [{ kind: 'plan', id: 'changes', to: String(revision), ok: false, error: clip(`could not work out the changes: ${messageOf(e)}`, 2000, '-') }];
  }

  if (update !== null) {
    const started = await startUpdate(deps, revision, update, approver, reviewed, steps);
    if ('outcome' in started) return started;
    steps.push({ kind: 'openldr', id: 'openldr', to: clip(update.to, 200, '-'), ok: false, error: clip(`the update could not be started: ${started.error}`, 2000, '-') });
  }

  const outcome = steps.every((s) => s.ok) ? 'applied' : 'failed';
  const result: PlanResult = { revision, outcome, by: clip(approver.name, 200, 'unknown'), at: deps.now().toISOString(), steps };
  // Under the lock nothing else should end this revision. If something did, the steps above still
  // ran: audit them, then say the revision is no longer this apply's rather than claim a result.
  const stored = await deps.store.finish(revision, outcome, result, result.at);
  await deps.audit('central.plan.apply', stored ? { revision, outcome, steps } : { revision, outcome, steps, stored: false }, approver);
  if (!stored) throw new StalePlanError(revision);
  await announce(deps);
  return result;
}

/** Holds the revision as updating, then writes the request the launcher acts on. The state changes
 *  first: a stop between the two leaves `updating` with no request, which finishUpdate fails. When
 *  the request cannot be written, the reason comes back and the caller fails the revision. */
async function startUpdate(
  deps: ApplyDeps, revision: number, step: Extract<PlanStep, { kind: 'openldr' }>, approver: Approver,
  reviewed: ReviewedCapabilities, done: PlanStepResult[],
): Promise<UpdateStarted | { error: string }> {
  if (!(await deps.store.startUpdate(revision))) throw new StalePlanError(revision);
  const at = deps.now().toISOString();
  const req: UpdateRequest = {
    attempt: deps.newAttempt(), version: step.to, from: step.from, revision,
    approver: { id: approver.id, name: approver.name, capabilities: approver.capabilities === 'all' ? 'all' : [...approver.capabilities] },
    reviewed, done, then: step.first ? 'continue' : 'finish', requestedAt: at,
  };
  try {
    deps.writeUpdateRequest(req);
  } catch (e) {
    return { error: messageOf(e) };
  }
  await deps.audit('central.plan.update', { revision, attempt: req.attempt, from: step.from, to: step.to, then: req.then }, approver);
  return { revision, outcome: 'updating', version: step.to, at };
}

/** Slice 4: after OpenLDR updated first, the rest of the revision runs under the same approval. The
 *  revision is still `updating` here. `before` holds the steps already run, the update included. The
 *  difference is worked out again on the new version, and each plugin is checked against what the
 *  approver was shown for that plugin only (runStep). Call it under the apply lock. */
export async function continueAfterUpdate(
  deps: ApplyDeps, revision: number, approver: Approver, reviewed: ReviewedCapabilities, before: PlanStepResult[],
): Promise<PlanResult> {
  const steps = [...before];
  try {
    const row = await deps.store.get();
    const plan = row ? parseSitePlan(row.plan) : null;
    if (!plan) throw new Error('the stored plan cannot be read');
    for (const step of await deps.difference(plan)) {
      if (step.kind === 'openldr') {
        // The site should now run the plan's version. Anything else here means it does not.
        steps.push({ kind: 'openldr', id: 'openldr', to: clip(step.to, 200, '-'), ok: false, error: clip(step.problem ?? `this site still does not run OpenLDR ${step.to}`, 2000, '-') });
        break;
      }
      const r = await runStep(deps, step, approver, reviewed);
      steps.push(r);
      if (!r.ok) break;
    }
  } catch (e) {
    steps.push({ kind: 'plan', id: 'changes', to: String(revision), ok: false, error: clip(`could not work out the changes: ${messageOf(e)}`, 2000, '-') });
  }
  const outcome = steps.every((x) => x.ok) ? 'applied' : 'failed';
  const result: PlanResult = { revision, outcome, by: clip(approver.name, 200, 'unknown'), at: deps.now().toISOString(), steps };
  const stored = await deps.store.finish(revision, outcome, result, result.at);
  await deps.audit('central.plan.apply', stored ? { revision, outcome, steps } : { revision, outcome, steps, stored: false }, approver);
  if (stored) await announce(deps);
  return result;
}

/** Tells the site's plan worker a result waits. A failure here never fails the decision: the result
 *  still goes at the next sync cycle. */
async function announce(deps: { decided?(): Promise<void> }): Promise<void> {
  try { await deps.decided?.(); } catch { /* sent at the next cycle instead */ }
}

/** Decline the current waiting or failed revision. Nothing changes on the site. */
export async function declineSitePlan(deps: ApplyDeps, revision: number, approver: Decliner): Promise<PlanResult> {
  const result: PlanResult = { revision, outcome: 'declined', by: clip(approver.name, 200, 'unknown'), at: deps.now().toISOString(), steps: [] };
  if (!(await deps.store.finish(revision, 'declined', result, result.at))) throw new StalePlanError(revision);
  await deps.audit('central.plan.decline', { revision }, approver);
  await announce(deps);
  return result;
}

/** Apply and decline against this install. */
export function applyDeps(ctx: AppContext): ApplyDeps {
  const registries = createMarketplaceRegistries({
    internalDb: ctx.internalDb,
    localRoot: ctx.cfg.MARKETPLACE_LOCAL_REGISTRY_ROOT ?? '',
    maxPayloadBytes: () => ctx.numberSettings.get('marketplace.max_payload_bytes'),
  });
  const diffDeps = planDifferenceDeps(ctx);
  return {
    store: ctx.receivedPlan,
    difference: (plan) => planDifference(diffDeps, plan),
    findBundle: async (spec) => (await registries.findBundle(spec, CE_VERSION)).bundle,
    install: (bundle, opts) => installMarketplaceBundle(ctx, bundle, opts),
    setSyncInterval: async (minutes, approver) => {
      // Only the interval key, so a local edit of another sync setting is never undone.
      await setSyncIntervalOnly(ctx.appSettings, minutes, approver.id);
      await ctx.syncRuntime.reconcile();
    },
    setUpdateCheck: (on, approver) => ctx.updateCheck.setEnabled(on, approver.id),
    audit: (action, metadata, approver) => recordAuditEvent(ctx, auditActorOf(approver), { action, entityType: 'central_plan', entityId: String(metadata.revision ?? ''), metadata }),
    writeUpdateRequest: (req) => {
      // updateSupport refuses the step without a data folder, so this is only a last guard.
      if (!ctx.cfg.OPENLDR_DATA_DIR) throw new Error('this server does not know its data folder');
      writeRequestFile(ctx.cfg.OPENLDR_DATA_DIR, req);
    },
    newAttempt: () => randomUUID(),
    exclusive: planApplyLock(ctx.internalDb),
    now: () => new Date(),
    decided: () => announceSiteDecision(ctx),
  };
}

/** A revision still marked applying while nobody holds the apply lock was cut short by a stop. It
 *  becomes failed, which a site admin can approve again: nothing is re-run unapproved. A CLI apply
 *  in another process holds the lock, so a server starting meanwhile leaves it alone. */
export async function recoverInterruptedApply(store: ReceivedPlanStore, now: Date, exclusive: ApplyLock): Promise<boolean> {
  try {
    return await exclusive(async () => {
      const row = await store.get();
      if (!row || row.state !== 'applying') return false;
      const result: PlanResult = {
        revision: row.revision, outcome: 'failed', by: 'system', at: now.toISOString(),
        steps: [{ kind: 'plan', id: 'changes', to: String(row.revision), ok: false, error: 'the apply was interrupted by a restart; approve again to finish it' }],
      };
      return store.recoverInterrupted(result, result.at);
    });
  } catch (e) {
    if (e instanceof ApplyBusyError) return false;
    throw e;
  }
}
