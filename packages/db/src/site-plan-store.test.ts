import { describe, it, expect } from 'vitest';
import { makeMigratedDb } from './migrations/internal/test-helpers';
import { createSitePlanStore } from './site-plan-store';

const plan = (v: string) => ({ plugins: [{ id: 'lab-bench', version: v }], packs: [], settings: {} });

describe('site-plan-store (central)', () => {
  it('a first save is revision 1, the next is 2, and get returns the latest', async () => {
    const db = await makeMigratedDb();
    const store = createSitePlanStore(db as never);
    expect(await store.save('lab-a', plan('0.6.2'), 'it-user')).toBe(1);
    expect(await store.save('lab-a', plan('0.6.7'), 'it-user')).toBe(2);
    const row = await store.get('lab-a');
    expect(row).toMatchObject({ siteId: 'lab-a', revision: 2, plan: plan('0.6.7'), savedBy: 'it-user' });
    expect(row!.savedAt).toBeInstanceOf(Date);
    expect(await store.save('lab-b', plan('0.6.7'), null)).toBe(1);
    await db.destroy();
  });

  it('get of a site with no plan is undefined', async () => {
    const db = await makeMigratedDb();
    expect(await createSitePlanStore(db as never).get('nope')).toBeUndefined();
    await db.destroy();
  });

  it('keeps a result only when its revision is at least the stored one', async () => {
    const db = await makeMigratedDb();
    const store = createSitePlanStore(db as never);
    expect(await store.putResult('lab-a', 3, { outcome: 'applied' })).toBe(true);
    expect(await store.putResult('lab-a', 2, { outcome: 'failed' })).toBe(false); // late, older
    expect((await store.getResult('lab-a'))).toMatchObject({ revision: 3, result: { outcome: 'applied' } });
    expect(await store.putResult('lab-a', 3, { outcome: 'failed' })).toBe(true); // the same revision again
    expect((await store.getResult('lab-a'))!.result).toEqual({ outcome: 'failed' });
    expect(await store.putResult('lab-a', 4, { outcome: 'declined' })).toBe(true);
    expect((await store.getResult('lab-a'))!.revision).toBe(4);
    await db.destroy();
  });

  it('getResult of a site with none is undefined', async () => {
    const db = await makeMigratedDb();
    expect(await createSitePlanStore(db as never).getResult('nope')).toBeUndefined();
    await db.destroy();
  });

  // Codex Task 3 finding 1: two first results at once must not fail on the insert.
  it('two first results at once both resolve, and the newer revision is kept', async () => {
    const db = await makeMigratedDb();
    const store = createSitePlanStore(db as never);
    const [a, b] = await Promise.all([store.putResult('lab-a', 1, { r: 1 }), store.putResult('lab-a', 2, { r: 2 })]);
    expect(a || b).toBe(true);
    expect((await store.getResult('lab-a'))!.revision).toBe(2);
    await db.destroy();
  });

  it('a first result is written whole by the insert, with its real revision', async () => {
    const db = await makeMigratedDb();
    const store = createSitePlanStore(db as never);
    await store.putResult('lab-a', 4, { r: 4 });
    const raw = await db.selectFrom('site_plan_results' as never).selectAll().execute() as { revision: number }[];
    expect(raw.map((r) => Number(r.revision))).toEqual([4]);
    await db.destroy();
  });
});
