import type { ReceivedPlanStore } from '@openldr/db';
import type { Bundle } from '@openldr/marketplace';
import { parseSitePlan, type PlanResult, type PlanStepResult, type SitePlan } from '@openldr/sync';
import type { InstallerCapabilities } from './content-pack-profile';
import { installMarketplaceBundle, type InstallBundleOptions, type InstallBundleResult } from './marketplace-install';
import { createMarketplaceRegistries } from './marketplace-registries';
import { checkBundleKind, planDifference, planDifferenceDeps, type PlanStep } from './plan-difference';
import { CE_VERSION } from './plugin-registry';
import { recordAuditEvent } from './record-audit';
import { getSyncConfig, setSyncConfig } from './sync-settings';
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

async function runStep(deps: ApplyDeps, step: PlanStep, approver: Approver): Promise<PlanStepResult> {
  const done = (ok: boolean, error: string | null): PlanStepResult => ({ kind: step.kind, id: step.id, to: step.to, ok, error });
  try {
    if (step.kind === 'setting') {
      if (step.id === 'syncIntervalMinutes') await deps.setSyncInterval(Number(step.to), approver);
      else await deps.setUpdateCheck(step.to === 'on', approver);
      return done(true, null);
    }
    const bundle = await deps.findBundle({ id: step.id, version: step.to });
    checkBundleKind(step.kind, step.id, bundle.manifest);
    const caps = Array.isArray(bundle.manifest.capabilities) ? bundle.manifest.capabilities : [];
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
    return done(false, messageOf(e));
  }
}

/** Apply the current revision for an approver. Throws StalePlanError when it is not the current
 *  waiting or failed revision; any other failure ends as a failed result, never a throw. */
export async function applySitePlan(deps: ApplyDeps, revision: number, approver: Approver): Promise<PlanResult> {
  if (!(await deps.store.startApply(revision))) throw new StalePlanError(revision);
  const row = await deps.store.get();
  const plan = row ? parseSitePlan(row.plan) : null;

  let steps: PlanStepResult[];
  try {
    if (!plan) throw new Error('the stored plan cannot be read');
    const changes = await deps.difference(plan);
    steps = [];
    for (const step of changes) {
      const r = await runStep(deps, step, approver);
      steps.push(r);
      if (!r.ok) break; // stop at the first failure
    }
  } catch (e) {
    steps = [{ kind: 'plan', id: 'changes', to: String(revision), ok: false, error: `could not work out the changes: ${messageOf(e)}` }];
  }

  const outcome = steps.every((s) => s.ok) ? 'applied' : 'failed';
  const result: PlanResult = { revision, outcome, by: approver.name, at: deps.now().toISOString(), steps };
  await deps.store.finish(revision, outcome, result, result.at);
  await deps.audit('central.plan.apply', { revision, outcome, steps }, approver);
  return result;
}

/** Decline the current waiting or failed revision. Nothing changes on the site. */
export async function declineSitePlan(deps: ApplyDeps, revision: number, approver: { id: string | null; name: string }): Promise<PlanResult> {
  const result: PlanResult = { revision, outcome: 'declined', by: approver.name, at: deps.now().toISOString(), steps: [] };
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
      const v = await getSyncConfig(ctx.appSettings);
      // Secrets and central's key are left out, so the stored ones stay.
      await setSyncConfig(ctx.appSettings, {
        enabled: v.enabled, mode: v.mode, centralUrl: v.centralUrl, siteId: v.siteId,
        oidcIssuer: v.oidcIssuer, clientId: v.clientId, intervalMinutes: minutes,
      }, approver.id, (p) => ctx.encryptSecret(p));
      await ctx.syncRuntime.reconcile();
    },
    setUpdateCheck: (on, approver) => ctx.updateCheck.setEnabled(on, approver.id),
    audit: (action, metadata, approver) => recordAuditEvent(ctx, auditActor(approver), { action, entityType: 'central_plan', entityId: String(metadata.revision ?? ''), metadata }),
    now: () => new Date(),
  };
}
