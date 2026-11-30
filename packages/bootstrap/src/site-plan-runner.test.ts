import { describe, it, expect, vi } from 'vitest';
import type { ReceivedPlanRow, ReceivedPlanStore } from '@openldr/db';
import { createSitePlanRunner } from './site-plan-runner';

const plan = { plugins: [{ id: 'lab-bench', version: '0.6.7' }], packs: [], settings: {} };
const result = { revision: 1, outcome: 'applied', by: 'site-admin', at: '2026-11-30T12:00:00.000Z', steps: [] };
const logger = () => ({ debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() });

function fakeStore(row?: Partial<ReceivedPlanRow>) {
  let current: ReceivedPlanRow | undefined = row
    ? { revision: 1, plan, receivedAt: new Date(), state: 'waiting', result: null, resultAt: null, resultSent: false, ...row }
    : undefined;
  const store: ReceivedPlanStore = {
    get: vi.fn(async () => current),
    receive: vi.fn(async (revision: number, p: unknown) => {
      // The real store's rules (received-plan-store.ts): newer only, never mid-apply, never over an
      // unacknowledged result.
      if (current && (current.revision >= revision || current.state === 'applying' || current.state === 'updating'
        || (current.state !== 'waiting' && !current.resultSent))) return false;
      current = { revision, plan: p, receivedAt: new Date(), state: 'waiting', result: null, resultAt: null, resultSent: false };
      return true;
    }),
    startApply: vi.fn(async () => false),
    startUpdate: vi.fn(async () => false),
    finish: vi.fn(async () => false),
    markResultSent: vi.fn(async (revision: number, at: string) => {
      if (current && current.revision === revision && current.resultAt === at) current = { ...current, resultSent: true };
    }),
    recoverInterrupted: vi.fn(async () => false),
  };
  return { store, row: () => current };
}

function runner(overAll: Record<string, unknown> = {}) {
  const { store: given, ...over } = overAll;
  const s = (given as ReturnType<typeof fakeStore> | undefined) ?? fakeStore();
  const deps = {
    fetchPlan: vi.fn(async () => ({ revision: 2, plan })),
    sendResult: vi.fn(async () => undefined),
    getToken: vi.fn(async () => 'tok'),
    store: s.store,
    onNewPlan: vi.fn(async () => undefined),
    logger: logger(),
    ...over,
  };
  return { deps, run: createSitePlanRunner(deps as never), s };
}

describe('createSitePlanRunner', () => {
  it('stores a newer plan as waiting and tells once', async () => {
    const { deps, run, s } = runner();
    expect(await run.runCycle()).toEqual({ outcome: 'drained', applied: 0 });
    expect(deps.fetchPlan).toHaveBeenCalledWith(0, 'tok');
    expect(s.row()).toMatchObject({ revision: 2, state: 'waiting' });
    expect(deps.onNewPlan).toHaveBeenCalledWith(2);
  });

  it('asks with the revision it has, and stores nothing when unchanged', async () => {
    const s = fakeStore({ revision: 2, state: 'applied', result, resultAt: result.at, resultSent: true });
    const { deps, run } = runner({ store: s, fetchPlan: vi.fn(async () => ({ unchanged: true })) });
    await run.runCycle();
    expect(deps.fetchPlan).toHaveBeenCalledWith(2, 'tok');
    expect(s.store.receive).not.toHaveBeenCalled();
    expect(deps.onNewPlan).not.toHaveBeenCalled();
  });

  it('sends an unsent result first and marks it sent by its own time', async () => {
    const s = fakeStore({ revision: 1, state: 'applied', result, resultAt: result.at, resultSent: false });
    const { deps, run } = runner({ store: s });
    await run.runCycle();
    expect(deps.sendResult).toHaveBeenCalledWith(result, 'tok');
    expect(s.store.markResultSent).toHaveBeenCalledWith(1, result.at);
    expect(s.row()).toMatchObject({ revision: 2 }); // then the newer plan could come in
  });

  it('keeps the result unsent when the send fails, and still returns drained', async () => {
    const s = fakeStore({ revision: 1, state: 'applied', result, resultAt: result.at, resultSent: false });
    const { run } = runner({ store: s, sendResult: vi.fn(async () => { throw Object.assign(new Error('central responded 503'), { status: 503 }); }) });
    expect(await run.runCycle()).toEqual({ outcome: 'drained', applied: 0 });
    expect(s.store.markResultSent).not.toHaveBeenCalled();
    expect(s.row()).toMatchObject({ revision: 1, resultSent: false });
  });

  it('ignores a plan that does not parse', async () => {
    const { deps, run, s } = runner({ fetchPlan: vi.fn(async () => ({ revision: 2, plan: { plugins: 'x' } })) });
    await run.runCycle();
    expect(s.store.receive).not.toHaveBeenCalled();
    expect(deps.logger.warn).toHaveBeenCalled();
  });

  it('a 404 from an older central logs once at debug', async () => {
    const { deps, run } = runner({ fetchPlan: vi.fn(async () => { throw Object.assign(new Error('central responded 404'), { status: 404 }); }) });
    await run.runCycle();
    await run.runCycle();
    expect(deps.logger.debug).toHaveBeenCalledTimes(1);
    expect(deps.logger.warn).not.toHaveBeenCalled();
  });

  it('a token failure returns drained', async () => {
    const { run, deps } = runner({ getToken: vi.fn(async () => { throw new Error('kc down'); }) });
    expect(await run.runCycle()).toEqual({ outcome: 'drained', applied: 0 });
    expect(deps.fetchPlan).not.toHaveBeenCalled();
  });

  it('does not tell when the store refuses the plan (an apply is running)', async () => {
    const s = fakeStore({ revision: 1, state: 'applying' });
    const { deps, run } = runner({ store: s });
    await run.runCycle();
    expect(deps.onNewPlan).not.toHaveBeenCalled();
  });

  // Codex Task 6 finding 5: the revision central sends is checked before it is stored.
  it('ignores a reply whose revision is not a positive whole number that fits the column', async () => {
    for (const revision of [0, -1, 1.5, 2147483648, '3', null]) {
      const { deps, run, s } = runner({ fetchPlan: vi.fn(async () => ({ revision, plan })) });
      await run.runCycle();
      expect(s.store.receive, String(revision)).not.toHaveBeenCalled();
      expect(deps.logger.warn).toHaveBeenCalled();
    }
  });
});
