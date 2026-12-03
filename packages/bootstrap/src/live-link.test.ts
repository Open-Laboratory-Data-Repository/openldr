import { describe, expect, it } from 'vitest';
import {
  createLiveLink, createPlanWorker, createWakeableRunner, LIVE_LINK_BACKOFF_MAX_MS, LIVE_LINK_BACKOFF_MS, LIVE_LINK_MIN_GAP_MS, type LiveLinkDeps,
} from './live-link';
import { createDrainWorker } from './drain-worker';
import type { CycleResult } from '@openldr/sync';

// A scripted central: each call takes the next answer (or throws it when it is an Error). When the
// script runs out, the next call stops the loop, so every test ends on its own.
function harness(answers: Array<unknown | Error>) {
  const sleeps: number[] = [];
  const signals: AbortSignal[] = [];
  const logs: string[] = [];
  let wakes = 0;
  let calls = 0;
  let link: ReturnType<typeof createLiveLink>;
  let finish: () => void;
  const finished = new Promise<void>((r) => { finish = r; });
  const deps: LiveLinkDeps = {
    call: async (_have, _token, abort) => {
      signals.push(abort);
      const next = answers[calls++];
      if (next === undefined) { link.stop(); finish(); return new Promise(() => {}); }
      if (next instanceof Error) throw next;
      return next;
    },
    getToken: async () => 'tok',
    haveRevision: async () => 3,
    onWake: () => { wakes++; },
    sleep: async (ms) => { sleeps.push(ms); },
    logger: { info: (_o: unknown, m: string) => { logs.push(m); }, warn: () => {}, error: () => {}, debug: () => {} } as never,
  };
  link = createLiveLink(deps);
  return { link, deps, sleeps, signals, logs, finished, get wakes() { return wakes; }, get calls() { return calls; } };
}

const quiet = { revision: 3, unchanged: true, live: true };

describe('createLiveLink', () => {
  it('uses the decided timings', () => {
    expect([LIVE_LINK_MIN_GAP_MS, LIVE_LINK_BACKOFF_MS, LIVE_LINK_BACKOFF_MAX_MS]).toEqual([5_000, 30_000, 300_000]);
  });

  it('wakes the plan worker when central sends a plan', async () => {
    const h = harness([{ revision: 4, plan: {}, live: true }]);
    h.link.start();
    await h.finished;
    expect(h.wakes).toBe(1);
  });

  it('wakes the plan worker on woke', async () => {
    const h = harness([{ ...quiet, woke: true }]);
    h.link.start();
    await h.finished;
    expect(h.wakes).toBe(1);
  });

  it('does not wake on a plain no-change answer, and waits the gap before the next call', async () => {
    const h = harness([quiet, quiet]);
    h.link.start();
    await h.finished;
    expect(h.wakes).toBe(0);
    expect(h.sleeps).toEqual([LIVE_LINK_MIN_GAP_MS, LIVE_LINK_MIN_GAP_MS]);
  });

  it('stops for an older central that ignores wait', async () => {
    const h = harness([{ revision: 3, unchanged: true }, quiet]);
    h.link.start();
    for (let i = 0; i < 20 && h.link.isRunning(); i++) await Promise.resolve();
    expect(h.link.isRunning()).toBe(false);
    expect(h.calls).toBe(1);
    expect(h.wakes).toBe(0);
    expect(h.logs.filter((m) => m.includes('older central'))).toHaveLength(1);
  });

  it('backs off 30 s, 60 s, up to 300 s, and resets after a good answer', async () => {
    const e = new Error('down');
    const h = harness([e, e, e, e, e, e, quiet, e]);
    h.link.start();
    await h.finished;
    expect(h.sleeps).toEqual([30_000, 60_000, 120_000, 240_000, 300_000, 300_000, LIVE_LINK_MIN_GAP_MS, 30_000]);
  });

  it('a token failure backs off too', async () => {
    const h = harness([quiet]);
    h.deps.getToken = async () => { throw new Error('no token'); };
    h.link = createLiveLink(h.deps);
    h.link.start();
    for (let i = 0; i < 20 && h.sleeps.length < 2; i++) await Promise.resolve();
    h.link.stop();
    expect(h.sleeps.slice(0, 2)).toEqual([30_000, 60_000]);
  });

  it('stop aborts the in-flight call and makes no further call', async () => {
    let calls = 0;
    let seen: AbortSignal | undefined;
    const link = createLiveLink({
      call: (_h, _t, abort) => { calls++; seen = abort; return new Promise(() => {}); },
      getToken: async () => 'tok',
      haveRevision: async () => 0,
      onWake: () => {},
      sleep: async () => {},
      logger: { info() {}, warn() {}, error() {}, debug() {} } as never,
    });
    link.start();
    for (let i = 0; i < 20 && !seen; i++) await Promise.resolve();
    expect(link.isRunning()).toBe(true);
    link.stop();
    expect(seen?.aborted).toBe(true);
    expect(link.isRunning()).toBe(false);
    for (let i = 0; i < 20; i++) await Promise.resolve();
    expect(calls).toBe(1);
  });

  it('start twice runs one loop', async () => {
    let calls = 0;
    const link = createLiveLink({
      call: () => { calls++; return new Promise(() => {}); },
      getToken: async () => 'tok',
      haveRevision: async () => 0,
      onWake: () => {},
      sleep: async () => {},
      logger: { info() {}, warn() {}, error() {}, debug() {} } as never,
    });
    link.start();
    link.start();
    for (let i = 0; i < 20; i++) await Promise.resolve();
    expect(calls).toBe(1);
    link.stop();
  });
});

describe('createWakeableRunner (Codex #821 finding 2)', () => {
  const quietLog = { info() {}, warn() {}, error() {}, debug() {} } as never;

  it('a wake during a running cycle runs one more cycle after it', async () => {
    let n = 0;
    let release: () => void = () => {};
    const gate = new Promise<void>((r) => { release = r; });
    const wr = createWakeableRunner({
      runCycle: async (): Promise<CycleResult> => { n++; if (n === 1) await gate; return { outcome: 'drained', applied: 0 }; },
    });
    const w = createDrainWorker({ runner: wr.runner, intervalMs: 60_000, drainBudgetMs: 60_000, label: 'test', logger: quietLog });
    const first = w.tickOnce();
    // The jobs fetch of cycle 1 is done; central now says a new job is there.
    wr.wake();
    w.trigger(); // skipped by the drain worker: a cycle is running
    release();
    await first;
    expect(n).toBe(2);
    w.stop();
  });

  it('many wakes during one cycle run only one more', async () => {
    let n = 0;
    let release: () => void = () => {};
    const gate = new Promise<void>((r) => { release = r; });
    const wr = createWakeableRunner({
      runCycle: async (): Promise<CycleResult> => { n++; if (n === 1) await gate; return { outcome: 'drained', applied: 0 }; },
    });
    const w = createDrainWorker({ runner: wr.runner, intervalMs: 60_000, drainBudgetMs: 60_000, label: 'test', logger: quietLog });
    const first = w.tickOnce();
    wr.wake(); wr.wake(); wr.wake();
    release();
    await first;
    expect(n).toBe(2);
    w.stop();
  });

  it('runs the extra cycle even when the drain budget is used up (Codex #825)', async () => {
    let n = 0;
    let release: () => void = () => {};
    const gate = new Promise<void>((r) => { release = r; });
    const wr = createWakeableRunner({
      runCycle: async (): Promise<CycleResult> => { n++; if (n === 1) await gate; return { outcome: 'drained', applied: 0 }; },
    });
    // Budget 0: the drain loop stops after the first cycle whatever it reports.
    const w = createDrainWorker({ runner: wr.runner, intervalMs: 60_000, drainBudgetMs: 0, label: 'test', logger: quietLog });
    const first = w.tickOnce();
    wr.wake();
    release();
    await first;
    expect(n).toBe(2);
    w.stop();
  });

  it('stops after 10 extra cycles if central keeps waking it', async () => {
    let n = 0;
    const wr = createWakeableRunner({ runCycle: async (): Promise<CycleResult> => { n++; wr.wake(); return { outcome: 'drained', applied: 0 }; } });
    await wr.runner.runCycle();
    expect(n).toBe(11);
  });

  it('a wake queued before stop does not run another cycle after it (Codex #829)', async () => {
    let n = 0;
    let release: () => void = () => {};
    const gate = new Promise<void>((r) => { release = r; });
    const wr = createWakeableRunner({
      runCycle: async (): Promise<CycleResult> => { n++; if (n === 1) await gate; return { outcome: 'drained', applied: 0 }; },
    });
    const w = createDrainWorker({ runner: wr.runner, intervalMs: 60_000, drainBudgetMs: 60_000, label: 'test', logger: quietLog });
    const first = w.tickOnce();
    wr.wake();
    w.trigger();
    wr.stop();
    w.stop();
    release();
    await first;
    expect(n).toBe(1);
  });

  it('a wake after stop runs nothing more', async () => {
    let n = 0;
    const wr = createWakeableRunner({ runCycle: async (): Promise<CycleResult> => { n++; wr.wake(); return { outcome: 'drained', applied: 0 }; } });
    wr.stop();
    await wr.runner.runCycle();
    expect(n).toBe(1);
  });

  it('with no wake it passes the cycle result through', async () => {
    const wr = createWakeableRunner({ runCycle: async (): Promise<CycleResult> => ({ outcome: 'failed', applied: 0 }) });
    await expect(wr.runner.runCycle()).resolves.toEqual({ outcome: 'failed', applied: 0 });
  });

  it('a wake before a cycle starts is covered by that cycle, not one more', async () => {
    let n = 0;
    const wr = createWakeableRunner({ runCycle: async (): Promise<CycleResult> => { n++; return { outcome: 'drained', applied: 0 }; } });
    const w = createDrainWorker({ runner: wr.runner, intervalMs: 60_000, drainBudgetMs: 60_000, label: 'test', logger: quietLog });
    wr.wake();
    await w.tickOnce();
    expect(n).toBe(1);
    w.stop();
  });
});

describe('createPlanWorker', () => {
  const quietLog = { info() {}, warn() {}, error() {}, debug() {} } as never;

  it('a trigger during a running cycle runs one more after it (a decision during a cycle is sent)', async () => {
    let n = 0;
    let release: () => void = () => {};
    const gate = new Promise<void>((r) => { release = r; });
    const wakeable = createWakeableRunner({
      runCycle: async (): Promise<CycleResult> => { n++; if (n === 1) await gate; return { outcome: 'drained', applied: 0 }; },
    });
    const drain = createDrainWorker({ runner: wakeable.runner, intervalMs: 60_000, drainBudgetMs: 60_000, label: 'test', logger: quietLog });
    const plan = createPlanWorker(drain, wakeable);
    const first = drain.tickOnce();
    plan.trigger();
    release();
    await first;
    expect(n).toBe(2);
    plan.stop();
  });

  it('starts and stops the live link with it, and stops the wrapper', () => {
    const calls: string[] = [];
    const worker = { start: () => calls.push('w.start'), stop: () => calls.push('w.stop'), trigger: () => calls.push('w.trigger'), isRunning: () => true };
    const live = { start: () => calls.push('l.start'), stop: () => calls.push('l.stop'), trigger() {}, isRunning: () => true };
    const wakeable = { runner: { runCycle: async () => ({ outcome: 'drained' as const, applied: 0 }) }, wake: () => calls.push('wake'), stop: () => calls.push('wr.stop') };
    const plan = createPlanWorker(worker, wakeable, live);
    plan.start(); plan.trigger(); plan.stop();
    expect(calls).toEqual(['w.start', 'l.start', 'wake', 'w.trigger', 'l.stop', 'wr.stop', 'w.stop']);
    expect(plan.isRunning()).toBe(true);
  });
});
