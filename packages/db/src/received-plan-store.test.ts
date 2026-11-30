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
    await store.finish(1, 'applied', { outcome: 'applied' }, 't1');
    await store.markResultSent(1, 't1'); // central has the result, so a newer plan may replace it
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
    await store.finish(2, 'failed', { outcome: 'failed' }, 't1');
    await store.markResultSent(2, 't1');
    expect(await store.startApply(2)).toBe(true); // approve again after a failure
    await store.finish(2, 'failed', { outcome: 'failed' }, 't2');
    await store.markResultSent(2, 't2');
    expect(await store.finish(2, 'declined', { outcome: 'declined' }, 't3')).toBe(true); // decline after a failure
    expect(await store.startApply(2)).toBe(false); // declined stays declined
    await db.destroy();
  });

  it('finish stores the result as unsent, and markResultSent marks it', async () => {
    const db = await makeMigratedDb();
    const store = createReceivedPlanStore(db as never);
    await store.receive(1, plan('0.6.2'));
    await store.startApply(1);
    await store.finish(1, 'applied', { outcome: 'applied', steps: [] }, 't1');
    expect(await store.get()).toMatchObject({ state: 'applied', result: { outcome: 'applied', steps: [] }, resultSent: false, resultAt: 't1' });
    await store.markResultSent(0, 't1'); // another revision changes nothing
    expect((await store.get())!.resultSent).toBe(false);
    await store.markResultSent(1, 't1');
    expect((await store.get())!.resultSent).toBe(true);
    await db.destroy();
  });

  it('a decline needs no apply first: finish from waiting', async () => {
    const db = await makeMigratedDb();
    const store = createReceivedPlanStore(db as never);
    await store.receive(1, plan('0.6.2'));
    expect(await store.finish(1, 'declined', { outcome: 'declined' }, 't1')).toBe(true);
    expect(await store.get()).toMatchObject({ state: 'declined' });
    await db.destroy();
  });

  // Codex Task 3 findings 2 to 4.
  it('keeps an unsent result: a newer plan waits until central has it', async () => {
    const db = await makeMigratedDb();
    const store = createReceivedPlanStore(db as never);
    await store.receive(1, plan('0.6.2'));
    await store.startApply(1);
    await store.finish(1, 'applied', { outcome: 'applied' }, 't1');
    expect(await store.receive(2, plan('0.6.7'))).toBe(false);
    await store.markResultSent(1, 't1');
    expect(await store.receive(2, plan('0.6.7'))).toBe(true);
    await db.destroy();
  });

  it('a late acknowledgement for an earlier failure does not mark the retry as sent', async () => {
    const db = await makeMigratedDb();
    const store = createReceivedPlanStore(db as never);
    await store.receive(1, plan('0.6.2'));
    await store.startApply(1);
    await store.finish(1, 'failed', { outcome: 'failed' }, 't-fail');
    await store.startApply(1); // approved again before the failure's send was acknowledged
    await store.finish(1, 'applied', { outcome: 'applied' }, 't-ok');
    await store.markResultSent(1, 't-fail'); // the delayed acknowledgement
    expect(await store.get()).toMatchObject({ state: 'applied', resultSent: false, resultAt: 't-ok' });
    await db.destroy();
  });

  it('finish refuses a transition that does not fit the state', async () => {
    const db = await makeMigratedDb();
    const store = createReceivedPlanStore(db as never);
    await store.receive(1, plan('0.6.2'));
    expect(await store.finish(1, 'applied', { outcome: 'applied' }, 't1')).toBe(false); // not applying
    expect(await store.finish(1, 'failed', { outcome: 'failed' }, 't1')).toBe(false);
    await store.startApply(1);
    expect(await store.finish(1, 'declined', { outcome: 'declined' }, 't1')).toBe(false); // cannot decline mid-apply
    expect(await store.finish(1, 'applied', { outcome: 'applied' }, 't2')).toBe(true);
    expect(await store.finish(1, 'applied', { outcome: 'applied' }, 't3')).toBe(false); // already finished
    expect(await store.finish(2, 'declined', { outcome: 'declined' }, 't4')).toBe(false); // another revision
    await db.destroy();
  });

  // Codex Task 6 finding 2: an apply cut short by a restart can be approved again.
  it('recoverInterrupted turns an applying revision into failed with the given result, and nothing else', async () => {
    const db = await makeMigratedDb();
    const store = createReceivedPlanStore(db as never);
    expect(await store.recoverInterrupted({ outcome: 'failed' }, 't0')).toBe(false); // no row
    await store.receive(1, plan('0.6.2'));
    expect(await store.recoverInterrupted({ outcome: 'failed' }, 't0')).toBe(false); // waiting is left alone
    await store.startApply(1);
    expect(await store.recoverInterrupted({ outcome: 'failed', note: 'interrupted' }, 't1')).toBe(true);
    expect(await store.get()).toMatchObject({ state: 'failed', result: { outcome: 'failed', note: 'interrupted' }, resultAt: 't1', resultSent: false });
    expect(await store.startApply(1)).toBe(true); // approve again
    await db.destroy();
  });

  // Central management slice 4: an approved OpenLDR update holds the revision across a restart.
  it('startUpdate moves applying to updating; a newer plan is not stored while updating', async () => {
    const db = await makeMigratedDb();
    const store = createReceivedPlanStore(db as never);
    await store.receive(1, plan('0.6.2'));
    expect(await store.startUpdate(1)).toBe(false); // only from applying
    expect(await store.startApply(1)).toBe(true);
    expect(await store.startUpdate(2)).toBe(false); // only this revision
    expect(await store.startUpdate(1)).toBe(true);
    expect(await store.get()).toMatchObject({ revision: 1, state: 'updating' });
    expect(await store.receive(2, plan('0.6.7'))).toBe(false);
    expect(await store.startApply(1)).toBe(false); // a second approval cannot start
    expect(await store.get()).toMatchObject({ revision: 1, state: 'updating' });
    await db.destroy();
  });

  it('finish ends an updating revision as applied or failed, never declined; recovery leaves it alone', async () => {
    const db = await makeMigratedDb();
    const store = createReceivedPlanStore(db as never);
    await store.receive(1, plan('0.6.2'));
    await store.startApply(1);
    await store.startUpdate(1);
    expect(await store.recoverInterrupted({ outcome: 'failed' }, 't0')).toBe(false);
    expect(await store.finish(1, 'declined', { outcome: 'declined' }, 't1')).toBe(false);
    expect(await store.finish(1, 'applied', { outcome: 'applied' }, 't2')).toBe(true);
    expect(await store.get()).toMatchObject({ state: 'applied', resultAt: 't2', resultSent: false });
    await db.destroy();
  });
});

