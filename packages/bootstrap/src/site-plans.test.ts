import { describe, it, expect, vi } from 'vitest';
import { getSitePlan, saveSitePlan, copySitePlan, servePlan, takePlanResult, InvalidPlanError, NoPlanError } from './site-plans';
import { SiteNotFoundError } from './enrollment';
import { createSiteSignal } from './site-signal';

const plan = (v: string) => ({ plugins: [{ id: 'lab-bench', version: v }], packs: [], settings: {} });
const actor = { actorType: 'user' as const, actorId: 'u1', actorName: 'it-user' };

function fakeCtx(sites: Record<string, 'active' | 'revoked'> = { 'lab-a': 'active', 'lab-b': 'active' }) {
  const plans = new Map<string, { revision: number; plan: unknown; savedAt: Date; savedBy: string | null }>();
  const results = new Map<string, { revision: number; result: unknown; receivedAt: Date }>();
  const audit = vi.fn(async () => undefined);
  const siteSignal = createSiteSignal();
  const ctx = {
    logger: { warn() {}, error() {}, info() {}, debug() {} },
    siteSignal,
    // No database here: announceSiteChange's pg_notify fails and is swallowed, as on pg-mem.
    internalDb: {},
    audit: { record: audit },
    syncSites: { get: async (id: string) => (sites[id] ? { siteId: id, status: sites[id] } : undefined) },
    sitePlans: {
      get: async (id: string) => (plans.has(id) ? { siteId: id, ...plans.get(id)! } : undefined),
      save: async (id: string, p: unknown, by: string | null) => {
        const revision = (plans.get(id)?.revision ?? 0) + 1;
        plans.set(id, { revision, plan: p, savedAt: new Date('2026-11-30T12:00:00Z'), savedBy: by });
        return revision;
      },
      getResult: async (id: string) => results.get(id),
      putResult: async (id: string, revision: number, result: unknown) => {
        const cur = results.get(id);
        if (cur && cur.revision > revision) return false;
        results.set(id, { revision, result, receivedAt: new Date() });
        return true;
      },
    },
  };
  return { ctx: ctx as never, audit, plans, results, siteSignal };
}

const result = (revision: number, outcome = 'applied') => ({ revision, outcome, by: 'site-admin', at: '2026-11-30T12:05:00.000Z', steps: [] });

describe('saveSitePlan', () => {
  it("wakes the site's waiting call", async () => {
    const { ctx, siteSignal } = fakeCtx();
    const woke = siteSignal.wait('lab-a', 50_000);
    await saveSitePlan(ctx, 'lab-a', plan('0.6.7'), actor);
    await expect(woke).resolves.toBe(true);
  });

  it('a refused plan wakes nothing', async () => {
    const { ctx, siteSignal } = fakeCtx();
    let woke: boolean | undefined;
    void siteSignal.wait('lab-a', 50_000).then((v) => { woke = v; });
    await expect(saveSitePlan(ctx, 'lab-a', { plugins: 'x' }, actor)).rejects.toBeInstanceOf(InvalidPlanError);
    await Promise.resolve();
    expect(woke).toBeUndefined();
    siteSignal.closeAll();
  });

  it('saves a valid plan, audits it with the plan, and returns the view', async () => {
    const { ctx, audit } = fakeCtx();
    const v = await saveSitePlan(ctx, 'lab-a', plan('0.6.7'), actor);
    expect(v).toMatchObject({ siteId: 'lab-a', revision: 1, plan: plan('0.6.7'), savedBy: 'it-user', result: null });
    expect(audit).toHaveBeenCalledWith(expect.objectContaining({ action: 'central.plan.save', entityType: 'sync_site', entityId: 'lab-a', metadata: { revision: 1, plan: plan('0.6.7') } }));
    expect((await saveSitePlan(ctx, 'lab-a', plan('0.6.8'), actor)).revision).toBe(2);
  });

  it('saves the OpenLDR version a site should run', async () => {
    const { ctx } = fakeCtx();
    const v = await saveSitePlan(ctx, 'lab-a', { ...plan('0.6.7'), openldrVersion: '0.1.16' }, actor);
    expect(v.plan).toMatchObject({ openldrVersion: '0.1.16' });
  });

  it('refuses an invalid plan', async () => {
    const { ctx, plans } = fakeCtx();
    await expect(saveSitePlan(ctx, 'lab-a', { plugins: 'x' }, actor)).rejects.toBeInstanceOf(InvalidPlanError);
    await expect(saveSitePlan(ctx, 'lab-a', { ...plan('0.6.7'), openldrVersion: 'latest' }, actor)).rejects.toBeInstanceOf(InvalidPlanError);
    expect(plans.size).toBe(0);
  });

  it('refuses an unknown or revoked site', async () => {
    const { ctx } = fakeCtx({ 'lab-r': 'revoked' });
    await expect(saveSitePlan(ctx, 'nope', plan('1'), actor)).rejects.toBeInstanceOf(SiteNotFoundError);
    await expect(saveSitePlan(ctx, 'lab-r', plan('1'), actor)).rejects.toBeInstanceOf(SiteNotFoundError);
  });
});

describe('getSitePlan and copySitePlan', () => {
  it('a site with no plan has a null plan and revision', async () => {
    const { ctx } = fakeCtx();
    expect(await getSitePlan(ctx, 'lab-a')).toEqual({ siteId: 'lab-a', revision: null, plan: null, savedAt: null, savedBy: null, result: null });
  });

  it('getSitePlan of an unknown site throws', async () => {
    const { ctx } = fakeCtx();
    await expect(getSitePlan(ctx, 'nope')).rejects.toBeInstanceOf(SiteNotFoundError);
  });

  it('includes the last result when it parses', async () => {
    const { ctx, results } = fakeCtx();
    await saveSitePlan(ctx, 'lab-a', plan('0.6.7'), actor);
    results.set('lab-a', { revision: 1, result: result(1), receivedAt: new Date() });
    expect((await getSitePlan(ctx, 'lab-a')).result).toEqual(result(1));
  });

  it('copy gives the target a new revision with the source content', async () => {
    const { ctx } = fakeCtx();
    await saveSitePlan(ctx, 'lab-a', plan('0.6.7'), actor);
    const v = await copySitePlan(ctx, 'lab-a', 'lab-b', actor);
    expect(v).toMatchObject({ siteId: 'lab-b', revision: 1, plan: plan('0.6.7') });
  });

  it('copy from a site with no plan throws NoPlanError', async () => {
    const { ctx } = fakeCtx();
    await expect(copySitePlan(ctx, 'lab-a', 'lab-b', actor)).rejects.toBeInstanceOf(NoPlanError);
  });
});

describe('servePlan', () => {
  it('serves the plan when the site has an older revision, and unchanged when it has this one', async () => {
    const { ctx } = fakeCtx();
    expect(await servePlan(ctx, 'lab-a', 0)).toEqual({ revision: null, unchanged: true });
    await saveSitePlan(ctx, 'lab-a', plan('0.6.7'), actor);
    expect(await servePlan(ctx, 'lab-a', 0)).toEqual({ revision: 1, plan: plan('0.6.7') });
    expect(await servePlan(ctx, 'lab-a', 1)).toEqual({ revision: 1, unchanged: true });
  });
});

describe('takePlanResult', () => {
  it('keeps a result and audits it; a late older one is stale; a bad one is invalid', async () => {
    const { ctx, audit } = fakeCtx();
    for (let i = 0; i < 3; i++) await saveSitePlan(ctx, 'lab-a', plan(`0.6.${i}`), actor);
    audit.mockClear();
    expect(await takePlanResult(ctx, 'lab-a', result(3))).toBe('kept');
    expect(audit).toHaveBeenCalledWith(expect.objectContaining({ action: 'central.plan.result', entityId: 'lab-a' }));
    expect(await takePlanResult(ctx, 'lab-a', result(2, 'failed'))).toBe('stale');
    expect(await takePlanResult(ctx, 'lab-a', { revision: 'x' })).toBe('invalid');
  });
});

describe('takePlanResult only for a revision central issued (Codex Task 4 finding 1)', () => {
  it('refuses a result when the site has no plan, without storing or auditing it', async () => {
    const { ctx, audit, results } = fakeCtx();
    expect(await takePlanResult(ctx, 'lab-a', result(1))).toBe('invalid');
    expect(results.size).toBe(0);
    expect(audit).not.toHaveBeenCalled();
  });

  it('refuses a revision above the latest issued, then keeps a valid one', async () => {
    const { ctx, audit, results } = fakeCtx();
    await saveSitePlan(ctx, 'lab-a', plan('0.6.7'), actor);
    audit.mockClear();
    expect(await takePlanResult(ctx, 'lab-a', result(5))).toBe('invalid');
    expect(results.size).toBe(0);
    expect(audit).not.toHaveBeenCalled();
    expect(await takePlanResult(ctx, 'lab-a', result(1))).toBe('kept');
    expect(results.get('lab-a')!.revision).toBe(1);
  });
});
