import type { ReceivedPlanStore } from '@openldr/db';
import type { PlanResult, PlanStepResult } from '@openldr/sync';
import { applyDeps, continueAfterUpdate, planApplyLock, type ApplyLock, type Approver, type Decliner, type ReviewedCapabilities } from './apply-site-plan';
import { CE_VERSION } from './plugin-registry';
import { recordAuditEvent } from './record-audit';
import { announceSiteDecision } from './site-change';
import {
  clearStartedExcept, clearUpdateRequest, readUpdateRequest, readUpdateResult, readUpdaterHeartbeat, writeStarted, type UpdateApprover,
} from './update-files';
// Type-only: index.ts re-exports this module, so a value import of AppContext would make a cycle.
import type { AppContext } from './index';

// Central management slice 4, site side: what the server does at start about an OpenLDR update an
// admin approved before the restart. It reads update/request.json and update/result.json (see
// update-files.ts) and ends the revision the update held as `updating`:
//
//   running the new version            the update worked: applied, or the rest of the plan runs
//   a result for this attempt          the helper rolled back, or the download failed: failed
//   updating but no request            stopped before the request was written: failed
//   still the old version, no result   left alone: the launcher stops for the update again
//
// It runs twice at start (Codex #719). At boot, before the server listens, it settles only failures
// and leftovers: a request for the running version is kept. Once the server listens, it writes the
// started file the helper waits on, and only then ends the revision as applied, or runs the rest of
// the plan. A server that never listens writes no started file, and the helper rolls back.
// It never deletes the current attempt's started file: the helper may still be waiting on it.

export interface FinishUpdateDeps {
  store: Pick<ReceivedPlanStore, 'get' | 'finish'>;
  dataDir: string;
  running: string;
  /** The approver's current permissions, or why they may no longer approve. */
  currentApprover(a: UpdateApprover): Promise<{ capabilities: string[] | 'all' } | { refused: string }>;
  /** Runs the rest of the revision after the update (continueAfterUpdate). */
  continueApply(revision: number, approver: Approver, reviewed: ReviewedCapabilities, before: PlanStepResult[]): Promise<PlanResult>;
  audit(action: string, metadata: Record<string, unknown>, approver: Decliner): Promise<void>;
  exclusive: ApplyLock;
  now(): Date;
  /** Wakes the plan worker so central hears how the update ended now, not at the next interval. */
  decided?(): Promise<void>;
}

/** pending: boot found the running version requested; the listening phase ends it. */
export type FinishUpdateOutcome = 'none' | 'pending' | 'waiting' | 'applied' | 'failed';
export type FinishUpdatePhase = 'boot' | 'listening';

const clip = (s: string, max: number): string => (s.length === 0 ? '-' : s.slice(0, max));

export async function finishUpdate(deps: FinishUpdateDeps, phase: FinishUpdatePhase): Promise<FinishUpdateOutcome> {
  return deps.exclusive(async () => {
    const row = await deps.store.get();
    const req = readUpdateRequest(deps.dataDir);
    const res = readUpdateResult(deps.dataDir);

    if (phase === 'listening') {
      // Only the success of this very attempt is settled here; boot settled everything else.
      if (!row || row.state !== 'updating' || !req || req.revision !== row.revision) return 'none';
      if (deps.running !== req.version || (res && res.attempt === req.attempt)) return 'none';
      writeStarted(deps.dataDir, req.attempt);
    } else {
      // Started files of earlier attempts are done with. The current one stays for the helper.
      clearStartedExcept(deps.dataDir, req?.attempt ?? null);
    }

    if (!row || row.state !== 'updating') {
      // A request with no update in progress is left over: drop it, so the launcher never acts on it.
      if (req) clearUpdateRequest(deps.dataDir);
      return 'none';
    }

    const end = (outcome: 'applied' | 'failed', steps: PlanStepResult[], by: string, extra: Record<string, unknown> = {}) =>
      endRevision(deps, row.revision, outcome, steps, by, extra);

    // The state changed, then the process stopped before the request was written.
    if (!req || req.revision !== row.revision) {
      const p = row.plan as { openldrVersion?: unknown } | null;
      const to = typeof p?.openldrVersion === 'string' ? p.openldrVersion : '-';
      return end('failed', [{ kind: 'openldr', id: 'openldr', to, ok: false, error: 'The update did not start.' }], 'system');
    }

    const step = (ok: boolean, error: string | null): PlanStepResult => ({ kind: 'openldr', id: 'openldr', to: req.version, ok, error });
    const attempt = { attempt: req.attempt };

    if (res && res.attempt === req.attempt) {
      return end('failed', [...req.done, step(false, clip(res.error, 2000))], req.approver.name, attempt);
    }

    if (deps.running === req.version) {
      // At boot the server has not listened yet: the helper has no started file, so nothing ends yet.
      if (phase === 'boot') return 'pending';
      if (req.then === 'finish') return end('applied', [...req.done, step(true, null)], req.approver.name, attempt);
      const current = await deps.currentApprover(req.approver);
      if ('refused' in current) {
        return end('failed', [
          ...req.done, step(true, null),
          { kind: 'plan', id: 'changes', to: String(row.revision), ok: false, error: clip(`Approve again: ${current.refused}`, 2000) },
        ], req.approver.name, attempt);
      }
      const approver: Approver = { id: req.approver.id, name: req.approver.name, capabilities: current.capabilities };
      const result = await deps.continueApply(row.revision, approver, req.reviewed, [...req.done, step(true, null)]);
      clearUpdateRequest(deps.dataDir);
      return result.outcome === 'applied' ? 'applied' : 'failed';
    }

    // Still the version the update started from: the launcher stops for it again.
    if (deps.running === req.from) return 'waiting';
    return end('failed', [...req.done, step(false, `This site runs OpenLDR ${deps.running}, not ${req.version} or ${req.from}.`)], req.approver.name, attempt);
  });
}

/** Ends the revision the update held as `updating`, clears the request, and audits it. */
async function endRevision(deps: FinishUpdateDeps, revision: number, outcome: 'applied' | 'failed', steps: PlanStepResult[], by: string, extra: Record<string, unknown> = {}): Promise<'applied' | 'failed'> {
  const at = deps.now().toISOString();
  const result: PlanResult = { revision, outcome, by: clip(by, 200), at, steps };
  const stored = await deps.store.finish(revision, outcome, result, at);
  clearUpdateRequest(deps.dataDir);
  await deps.audit('central.plan.apply', { revision, outcome, steps, ...extra, ...(stored ? {} : { stored: false }) }, { id: null, name: by });
  // A normal approval wakes the plan worker (apply-site-plan.ts announce). An update ends here, after the
  // restart, and the worker's one start-up send had already run by then, so central kept saying
  // "waiting for the site to approve" until the next interval.
  if (stored) {
    try { await deps.decided?.(); } catch { /* the result goes at the next cycle instead */ }
  }
  return outcome;
}

/** A Docker server's helper counts as quiet once its heartbeat is this old (slice 5). */
const QUIET_MS = 10 * 60_000;
const QUIET_LINE = 'The self-update helper stopped during the update. OpenLDR still runs the version it had.';

/** Central management slice 5. On a Docker server the api keeps running while its helper prepares,
 *  so the boot step alone cannot settle an update. Run every minute on a server install, under the
 *  apply lock, it settles: a request that does not read (as boot does), a result the helper wrote
 *  for this attempt (a refusal before anything stopped), and a helper quiet for 10 minutes. A
 *  success is never settled here: that is the new server's `listening` step. */
export async function checkUpdateWhileRunning(deps: FinishUpdateDeps, now: Date): Promise<'none' | 'failed'> {
  return deps.exclusive(async () => {
    const row = await deps.store.get();
    if (!row || row.state !== 'updating') return 'none';
    const req = readUpdateRequest(deps.dataDir);
    if (!req || req.revision !== row.revision) {
      const p = row.plan as { openldrVersion?: unknown } | null;
      const to = typeof p?.openldrVersion === 'string' ? p.openldrVersion : '-';
      return endRevision(deps, row.revision, 'failed', [{ kind: 'openldr', id: 'openldr', to, ok: false, error: 'The update did not start.' }], 'system') as Promise<'failed'>;
    }
    const step = (error: string): PlanStepResult => ({ kind: 'openldr', id: 'openldr', to: req.version, ok: false, error: clip(error, 2000) });
    const res = readUpdateResult(deps.dataDir);
    if (res && res.attempt === req.attempt) {
      return endRevision(deps, row.revision, 'failed', [...req.done, step(res.error)], req.approver.name, { attempt: req.attempt }) as Promise<'failed'>;
    }
    const beat = readUpdaterHeartbeat(deps.dataDir);
    const age = beat ? now.getTime() - Date.parse(beat.at) : Infinity;
    // A beat more than 60 s ahead does not count, as in updateSupport: it could hold the revision
    // `updating` for as long as its clock runs ahead (Codex #769).
    if (age > QUIET_MS || age < -60_000) {
      return endRevision(deps, row.revision, 'failed', [...req.done, step(QUIET_LINE)], req.approver.name, { attempt: req.attempt }) as Promise<'failed'>;
    }
    return 'none';
  });
}

export interface WatchUpdatesOptions {
  installKind: string | undefined;
  deps: FinishUpdateDeps | null;
  logger: { info(obj: object, msg: string): void; warn(obj: object, msg: string): void };
  check?: typeof checkUpdateWhileRunning;
  intervalMs?: number;
}

/** Slice 5: runs checkUpdateWhileRunning at once and every minute on a Docker server, never two at
 *  a time. Returns the stop. Does nothing on a desktop or launcher install (its launcher restarts
 *  the server for an update), or without a data folder. */
export function watchUpdates(o: WatchUpdatesOptions): () => Promise<void> {
  const deps = o.deps;
  if (o.installKind !== 'server' || !deps) return async () => {};
  const check = o.check ?? checkUpdateWhileRunning;
  let running: Promise<void> | null = null;
  let stopped = false;
  const tick = (): void => {
    if (running || stopped) return;
    running = check(deps, deps.now())
      .then((outcome) => { if (outcome !== 'none') o.logger.info({ outcome }, 'central plan: OpenLDR update settled while running'); })
      .catch((err: unknown) => o.logger.warn({ err }, 'central plan: could not check an OpenLDR update'))
      .finally(() => { running = null; });
  };
  tick();
  const timer = setInterval(tick, o.intervalMs ?? 60_000);
  timer.unref?.();
  // Resolves once a check already running has finished, so the caller can close the database after
  // it (Codex #769).
  return async () => {
    stopped = true;
    clearInterval(timer);
    await running;
  };
}

/** watchUpdates against this install. apps/server/src/start.ts runs it once the server listens. */
export function startUpdateWatch(ctx: AppContext): () => Promise<void> {
  return watchUpdates({ installKind: ctx.cfg.OPENLDR_INSTALL_KIND, deps: finishUpdateDeps(ctx), logger: ctx.logger });
}

/** Polled by a running launcher. The version an approved update asks for, while this is not that
 *  version and no result has ended this attempt (a failed download, a rollback). Null otherwise. */
export function pendingUpdateVersion(dataDir: string, running: string): string | null {
  const req = readUpdateRequest(dataDir);
  if (!req || req.version === running) return null;
  const res = readUpdateResult(dataDir);
  if (res && res.attempt === req.attempt) return null;
  return req.version;
}

/** The approver's permissions now, the way a sign-in works them out (access-key-auth.ts). The local
 *  CLI operator ('all') keeps 'all'. */
export async function currentApproverOf(ctx: AppContext, a: UpdateApprover): Promise<{ capabilities: string[] | 'all' } | { refused: string }> {
  if (a.capabilities === 'all') return { capabilities: 'all' };
  if (!a.id) return { refused: `the approver ${a.name} cannot be found` };
  const u = await ctx.users.get(a.id);
  if (!u) return { refused: `the account ${a.name} no longer exists` };
  const subject = u.subject ?? u.id;
  if (u.status === 'disabled' || (await ctx.users.isSubjectBlocked(subject))) return { refused: `the account ${a.name} is turned off` };
  const capabilities = await ctx.roles.resolveCapabilities(subject);
  if (!capabilities.includes('central.approve')) return { refused: `${a.name} may no longer approve central changes` };
  return { capabilities };
}

/** finishUpdate against this install. Null when this server does not know its data folder. */
export function finishUpdateDeps(ctx: AppContext): FinishUpdateDeps | null {
  const dataDir = ctx.cfg.OPENLDR_DATA_DIR;
  if (!dataDir) return null;
  const apply = applyDeps(ctx);
  return {
    store: ctx.receivedPlan,
    dataDir,
    running: CE_VERSION,
    currentApprover: (a) => currentApproverOf(ctx, a),
    continueApply: (revision, approver, reviewed, before) => continueAfterUpdate(apply, revision, approver, reviewed, before),
    audit: (action, metadata, approver) => recordAuditEvent(ctx, { actorType: 'user', actorId: approver.id, actorName: approver.name }, { action, entityType: 'central_plan', entityId: String(metadata.revision ?? ''), metadata }),
    exclusive: planApplyLock(ctx.internalDb),
    now: () => new Date(),
    decided: () => announceSiteDecision(ctx),
  };
}

/** The server's start runs this twice (apps/server/src/start.ts): `boot` once its context is built,
 *  and `listening` once it listens. It needs the whole context, to install what the rest of a plan
 *  names, so it cannot run inside createAppContext. Never throws: a failure is logged. */
export async function finishUpdateAtStart(ctx: AppContext, phase: FinishUpdatePhase): Promise<void> {
  const deps = finishUpdateDeps(ctx);
  if (!deps) return;
  try {
    const outcome = await finishUpdate(deps, phase);
    if (outcome !== 'none') ctx.logger.info({ outcome, phase }, 'central plan: OpenLDR update at start');
  } catch (err) {
    ctx.logger.warn({ err, phase }, 'central plan: could not finish an OpenLDR update');
  }
}

