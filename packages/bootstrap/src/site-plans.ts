import { parsePlanResult, parseSitePlan, type PlanResult, type SitePlan } from '@openldr/sync';
import { SiteNotFoundError } from './enrollment';
import { recordAuditEvent, type AuditActor } from './record-audit';
import { announceSiteChange } from './site-change';
// Type-only: index.ts re-exports this module, so a value import of AppContext would make a cycle.
import type { AppContext } from './index';

// Central management slice 2, central side: the plan IT keeps for each enrolled site. One set of
// functions for the settings routes, the machine routes and the CLI.

export interface SitePlanView {
  siteId: string;
  revision: number | null;
  plan: SitePlan | null;
  savedAt: string | null;
  savedBy: string | null;
  /** What the site last said, for any revision. Null when it has said nothing, or it no longer parses. */
  result: PlanResult | null;
}

export class InvalidPlanError extends Error {
  constructor() { super('invalid plan'); this.name = 'InvalidPlanError'; }
}
export class NoPlanError extends Error {
  constructor(public siteId: string) { super(`site has no plan: ${siteId}`); this.name = 'NoPlanError'; }
}

type Ctx = Pick<AppContext, 'syncSites' | 'sitePlans' | 'audit' | 'logger' | 'siteSignal' | 'internalDb'>;

/** A plan may be read for any enrolled site; saved only for an active one. */
async function requireSite(ctx: Ctx, siteId: string, active: boolean): Promise<void> {
  const site = await ctx.syncSites.get(siteId);
  if (!site || (active && site.status !== 'active')) throw new SiteNotFoundError(siteId);
}

async function view(ctx: Ctx, siteId: string): Promise<SitePlanView> {
  const [row, res] = await Promise.all([ctx.sitePlans.get(siteId), ctx.sitePlans.getResult(siteId)]);
  return {
    siteId,
    revision: row?.revision ?? null,
    plan: row ? parseSitePlan(row.plan) : null,
    savedAt: row ? row.savedAt.toISOString() : null,
    savedBy: row?.savedBy ?? null,
    result: res ? parsePlanResult(res.result) : null,
  };
}

export async function getSitePlan(ctx: Ctx, siteId: string): Promise<SitePlanView> {
  await requireSite(ctx, siteId, false);
  return view(ctx, siteId);
}

export async function saveSitePlan(ctx: Ctx, siteId: string, raw: unknown, actor: AuditActor): Promise<SitePlanView> {
  const plan = parseSitePlan(raw);
  if (!plan) throw new InvalidPlanError();
  await requireSite(ctx, siteId, true);
  const revision = await ctx.sitePlans.save(siteId, plan, actor.actorName ?? null);
  await recordAuditEvent(ctx, actor, {
    action: 'central.plan.save', entityType: 'sync_site', entityId: siteId, metadata: { revision, plan },
  });
  // A site holding a live link gets the new plan now, not at its next cycle.
  await announceSiteChange(ctx, siteId);
  return view(ctx, siteId);
}

export async function copySitePlan(ctx: Ctx, fromSiteId: string, toSiteId: string, actor: AuditActor): Promise<SitePlanView> {
  await requireSite(ctx, fromSiteId, false);
  const source = await ctx.sitePlans.get(fromSiteId);
  const plan = source ? parseSitePlan(source.plan) : null;
  if (!plan) throw new NoPlanError(fromSiteId);
  return saveSitePlan(ctx, toSiteId, plan, actor);
}

/** What a site gets when it asks: the plan when central has a newer revision than the site, else unchanged. */
export async function servePlan(
  ctx: Ctx,
  siteId: string,
  haveRevision: number,
): Promise<{ revision: number; plan: SitePlan } | { revision: number | null; unchanged: true }> {
  const row = await ctx.sitePlans.get(siteId);
  const plan = row ? parseSitePlan(row.plan) : null;
  if (!row || !plan || row.revision <= haveRevision) return { revision: row?.revision ?? null, unchanged: true };
  return { revision: row.revision, plan };
}

/** A site's result for one revision central issued. A late result for an older revision is stale and
 *  changes nothing; a revision never issued (none saved, or above the latest) is invalid. */
export async function takePlanResult(ctx: Ctx, siteId: string, raw: unknown): Promise<'kept' | 'stale' | 'invalid'> {
  const result = parsePlanResult(raw);
  if (!result) return 'invalid';
  // Only a revision central issued to this site: none above its latest plan. A result for a
  // revision never issued would otherwise make the real results look stale.
  const issued = await ctx.sitePlans.get(siteId);
  if (!issued || result.revision > issued.revision) return 'invalid';
  const kept = await ctx.sitePlans.putResult(siteId, result.revision, result);
  if (!kept) return 'stale';
  await recordAuditEvent(ctx, { actorType: 'system', actorId: null, actorName: `site ${siteId}` }, {
    action: 'central.plan.result', entityType: 'sync_site', entityId: siteId,
    metadata: { revision: result.revision, outcome: result.outcome, by: result.by },
  });
  return 'kept';
}
