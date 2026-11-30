import { describe, it, expect } from 'vitest';
import { makeMigratedDb } from './migrations/internal/test-helpers';
import { createReceivedPlanStore } from './received-plan-store';

const plan = (v: string) => ({ plugins: [{ id: 'lab-bench', version: v }], packs: [], settings: {} });

describe('received-plan-store (site)', () => {
  it('stores a first plan as waiting, and a newer one replaces it', async () => {
    const db = await makeMigratedDb();
    const store = createReceivedPlanStore(db as never);
    expect(await store.get()).toBeUndefined();
    expect(await store.receive(1, plan('0.6.2'))).toBe(true);
    expect(await store.get()).toMatchObject({ revision: 1, plan: plan('0.6.2'), state: 'waiting', result: null, resultSent: false });
    expect(await store.receive(2, plan('0.6.7'))).toBe(true);
    expect(await store.get()).toMatchObject({ revision: 2, state: 'waiting' });
    await db.destroy();
  });

  it('refuses the same or an older revision', async () => {
    const db = await makeMigratedDb();
    const store = createReceivedPlanStore(db as never);
    await store.receive(3, plan('0.6.7'));
    expect(await store.receive(3, plan('0.6.8'))).toBe(false);
    expect(await store.receive(2, plan('0.6.2'))).toBe(false);
    expect((await store.get())!.plan).toEqual(plan('0.6.7'));
    await db.destroy();
  });

  it('refuses a newer revision while an apply runs', async () => {
    const db = await makeMigratedDb();
    const store = createReceivedPlanStore(db as never);
    await store.receive(1, plan('0.6.2'));
    expect(await store.startApply(1)).toBe(true);
    expect(await store.receive(2, plan('0.6.7'))).toBe(false);
    expect(await store.get()).toMatchObject({ revision: 1, state: 'applying' });
    await store.finish(1, 'applied', { outcome: 'applied' });
    expect(await store.receive(2, plan('0.6.7'))).toBe(true);
    await db.destroy();
  });

  it('startApply only for the current revision, from waiting or failed', async () => {
    const db = await makeMigratedDb();
    const store = createReceivedPlanStore(db as never);
    await store.receive(2, plan('0.6.7'));
    expect(await store.startApply(1)).toBe(false); // not the current revision
    expect(await store.startApply(2)).toBe(true);
    expect(await store.startApply(2)).toBe(false); // already applying
    await store.finish(2, 'failed', { outcome: 'failed' });
    expect(await store.startApply(2)).toBe(true); // approve again after a failure
    await store.finish(2, 'declined', { outcome: 'declined' });
    expect(await store.startApply(2)).toBe(false); // declined stays declined
    await db.destroy();
  });

  it('finish stores the result as unsent, and markResultSent marks it', async () => {
    const db = await makeMigratedDb();
    const store = createReceivedPlanStore(db as never);
    await store.receive(1, plan('0.6.2'));
    await store.startApply(1);
    await store.finish(1, 'applied', { outcome: 'applied', steps: [] });
    expect(await store.get()).toMatchObject({ state: 'applied', result: { outcome: 'applied', steps: [] }, resultSent: false });
    await store.markResultSent(1);
    expect((await store.get())!.resultSent).toBe(true);
    await store.markResultSent(0); // another revision changes nothing
    expect((await store.get())!.resultSent).toBe(true);
    await db.destroy();
  });

  it('a decline needs no apply first: finish from waiting', async () => {
    const db = await makeMigratedDb();
    const store = createReceivedPlanStore(db as never);
    await store.receive(1, plan('0.6.2'));
    await store.finish(1, 'declined', { outcome: 'declined' });
    expect(await store.get()).toMatchObject({ state: 'declined' });
    await db.destroy();
  });
});
