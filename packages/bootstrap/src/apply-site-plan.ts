import type { ReceivedPlanStore } from '@openldr/db';
import type { Bundle } from '@openldr/marketplace';
import { parseSitePlan, type PlanResult, type PlanStepResult, type SitePlan } from '@openldr/sync';
import type { InstallerCapabilities } from './content-pack-profile';
import { installMarketplaceBundle, type InstallBundleOptions, type InstallBundleResult } from './marketplace-install';
import { createMarketplaceRegistries } from './marketplace-registries';
import { checkBundleKind, planDifference, planDifferenceDeps, type PlanStep } from './plan-difference';
import { CE_VERSION } from './plugin-registry';
import { recordAuditEvent } from './record-audit';
import { setSyncIntervalOnly } from './sync-settings';
// Type-only: index.ts re-exports this module, so a value import of AppContext would make a cycle.
import type { AppContext } from './index';

// Central management slice 2, site side: a site administrator approves or declines the plan
// central sent. Approval works out the changes again, runs them in order (plugins, packs,
// settings) and stops at the first failure. Nothing here runs without that approval.

export interface Approver { id: string | null; name: string; capabilities: InstallerCapabilities }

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
  audit(action: string, metadata: Record<string, unknown>, approver: { id: string | null; name: string }): Promise<void>;
  now(): Date;
}

const messageOf = (e: unknown): string => (e instanceof Error ? e.message : String(e));

// The result goes to central, whose parser refuses empty strings and anything past its limits
// (packages/sync/src/site-plan.ts). A result it refused would never be acknowledged, and the site
// would then refuse every newer plan. So everything this site writes into a result is bounded here.
const clip = (s: string, max: number, empty: string): string => (s.length === 0 ? empty : s.slice(0, max));
const errorText = (e: unknown): string => clip(messageOf(e), 2000, 'failed with no message');

/** For each plugin, the permissions the approver was shown when they approved. */
export type ReviewedCapabilities = Record<string, string[]>;

async function runStep(deps: ApplyDeps, step: PlanStep, approver: Approver, reviewed: ReviewedCapabilities): Promise<PlanStepResult> {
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
    const caps = (Array.isArray(bundle.manifest.capabilities) ? bundle.manifest.capabilities : []).map(String);
    if (step.kind === 'plugin') {
      // Only what the approver was shown may be acknowledged. A bundle that now asks for more
      // needs a fresh look, not a silent grant.
      const shown = new Set(reviewed[step.id] ?? []);
      const extra = caps.filter((c) => !shown.has(c));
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
export async function applySitePlan(deps: ApplyDeps, revision: number, approver: Approver, reviewed: ReviewedCapabilities): Promise<PlanResult> {
  if (!(await deps.store.startApply(revision))) throw new StalePlanError(revision);

  let steps: PlanStepResult[];
  // Everything after startApply is inside the try, so the revision always ends applied or failed
  // and never stays applying (a restart mid-apply is recovered at start: recoverInterruptedApply).
  try {
    const row = await deps.store.get();
    const plan = row ? parseSitePlan(row.plan) : null;
    if (!plan) throw new Error('the stored plan cannot be read');
    const changes = await deps.difference(plan);
    steps = [];
    for (const step of changes) {
      const r = await runStep(deps, step, approver, reviewed);
      steps.push(r);
      if (!r.ok) break; // stop at the first failure
    }
  } catch (e) {
    steps = [{ kind: 'plan', id: 'changes', to: String(revision), ok: false, error: clip(`could not work out the changes: ${messageOf(e)}`, 2000, '-') }];
  }

  const outcome = steps.every((s) => s.ok) ? 'applied' : 'failed';
  const result: PlanResult = { revision, outcome, by: clip(approver.name, 200, 'unknown'), at: deps.now().toISOString(), steps };
  await deps.store.finish(revision, outcome, result, result.at);
  await deps.audit('central.plan.apply', { revision, outcome, steps }, approver);
  return result;
}

/** Decline the current waiting or failed revision. Nothing changes on the site. */
export async function declineSitePlan(deps: ApplyDeps, revision: number, approver: { id: string | null; name: string }): Promise<PlanResult> {
  const result: PlanResult = { revision, outcome: 'declined', by: clip(approver.name, 200, 'unknown'), at: deps.now().toISOString(), steps: [] };
  if (!(await deps.store.finish(revision, 'declined', result, result.at))) throw new StalePlanError(revision);
  await deps.audit('central.plan.decline', { revision }, approver);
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
  const auditActor = (a: { id: string | null; name: string }) => ({ actorType: 'user' as const, actorId: a.id, actorName: a.name });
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
    audit: (action, metadata, approver) => recordAuditEvent(ctx, auditActor(approver), { action, entityType: 'central_plan', entityId: String(metadata.revision ?? ''), metadata }),
    now: () => new Date(),
  };
}

/** At server start no apply can be running, so a revision still marked applying was cut short by a
 *  restart. It becomes failed, which a site admin can approve again: nothing is re-run unapproved. */
export async function recoverInterruptedApply(store: ReceivedPlanStore, now: Date): Promise<boolean> {
  const row = await store.get();
  if (!row || row.state !== 'applying') return false;
  const result: PlanResult = {
    revision: row.revision, outcome: 'failed', by: 'system', at: now.toISOString(),
    steps: [{ kind: 'plan', id: 'changes', to: String(row.revision), ok: false, error: 'the apply was interrupted by a restart; approve again to finish it' }],
  };
  return store.recoverInterrupted(result, result.at);
}
