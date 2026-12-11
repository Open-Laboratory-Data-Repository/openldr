import { describe, it, expect, vi } from 'vitest';
import { createDrainWorker, type DrainListenClient, type TickResult } from './drain-worker';
import type { Logger } from '@openldr/core';
import type { CycleResult } from '@openldr/sync';

const res = (outcome: CycleResult['outcome'], applied = 0): CycleResult => ({ outcome, applied });
const silentLogger = { info() {}, warn() {}, error() {}, debug() {} } as unknown as Logger;

/** A runner that returns the given outcomes in order, then 'drained' forever. */
function scriptedRunner(outcomes: CycleResult['outcome'][]) {
  const calls: number[] = [];
  let i = 0;
  return {
    calls,
    runner: {
      runCycle: async (): Promise<CycleResult> => {
        calls.push(i);
        return res(outcomes[i++] ?? 'drained');
      },
    },
  };
}

describe('createDrainWorker', () => {
  it('keeps draining while the runner reports progressed, stops on drained', async () => {
    const { calls, runner } = scriptedRunner(['progressed', 'progressed', 'drained']);
    const w = createDrainWorker({ runner, intervalMs: 60_000, drainBudgetMs: 60_000, label: 'test', logger: silentLogger });
    await w.tickOnce();
    expect(calls).toHaveLength(3); // two progressed + the drained that stopped it
    w.stop();
  });

  it('stops on failed — a down peer must not be hammered for the whole budget', async () => {
    const { calls, runner } = scriptedRunner(['failed', 'progressed', 'progressed']);
    const w = createDrainWorker({ runner, intervalMs: 60_000, drainBudgetMs: 60_000, label: 'test', logger: silentLogger });
    await w.tickOnce();
    expect(calls).toHaveLength(1);
    w.stop();
  });

  it('exits on the deadline even when the runner never stops progressing', async () => {
    let n = 0;
    const runner = { runCycle: async (): Promise<CycleResult> => { n++; return res('progressed'); } };
    // Levels are separate mocks: exhaustion must log at INFO, not warn. During a 100k backfill it is
    // the EXPECTED path for many consecutive ticks — a warn per tick would be noise, not a signal.
    const info = vi.fn();
    const warn = vi.fn();
    // A budget of 0 means the deadline has already passed when the first cycle returns.
    const w = createDrainWorker({
      runner, intervalMs: 60_000, drainBudgetMs: 0, label: 'test',
      logger: { info, warn, error() {}, debug() {} } as unknown as Logger,
    });
    await w.tickOnce();
    expect(n).toBe(1); // ran once, then the budget stopped it — did NOT spin
    expect(info).toHaveBeenCalled();
    expect(warn).not.toHaveBeenCalled();
    w.stop();
  });

  it('observes stop() between cycles so shutdown is not blocked by a long drain', async () => {
    let n = 0;
    const w: { tickOnce(): Promise<TickResult>; stop(): void } = createDrainWorker({
      runner: { runCycle: async (): Promise<CycleResult> => { n++; w.stop(); return res('progressed'); } },
      intervalMs: 60_000, drainBudgetMs: 60_000, label: 'test', logger: silentLogger,
    });
    await w.tickOnce();
    expect(n).toBe(1);
  });

  it('never overlaps: trigger() during an in-flight drain is skipped', async () => {
    let n = 0;
    let release: () => void = () => {};
    const gate = new Promise<void>((r) => { release = r; });
    const w = createDrainWorker({
      runner: { runCycle: async (): Promise<CycleResult> => { n++; await gate; return res('drained'); } },
      intervalMs: 60_000, drainBudgetMs: 60_000, label: 'test', logger: silentLogger,
    });
    const first = w.tickOnce();
    w.trigger();          // must be a no-op — a cycle is in flight
    release();
    await first;
    expect(n).toBe(1);
    w.stop();
  });

  it('a throwing runner is swallowed and does not kill the loop', async () => {
    const error = vi.fn();
    const w = createDrainWorker({
      runner: { runCycle: async (): Promise<CycleResult> => { throw new Error('boom'); } },
      intervalMs: 60_000, drainBudgetMs: 60_000, label: 'test',
      logger: { info() {}, warn() {}, error, debug() {} } as unknown as Logger,
    });
    // The loop goes on, and the caller that awaited the drain learns it failed and why (R2: `sync now`
    // printed "sync triggered" and exited 0 while its cycle failed).
    await expect(w.tickOnce()).resolves.toEqual({ outcome: 'failed', applied: 0, error: 'boom' });
    expect(error).toHaveBeenCalled();
    w.stop();
  });

  it('tickOnce reports the last outcome and the records applied over the drain', async () => {
    const results: CycleResult[] = [{ outcome: 'progressed', applied: 3 }, { outcome: 'drained', applied: 2 }];
    const w = createDrainWorker({
      runner: { runCycle: async () => results.shift()! },
      intervalMs: 60_000, drainBudgetMs: 60_000, label: 'test',
      logger: { info() {}, warn() {}, error() {}, debug() {} } as unknown as Logger,
    });
    await expect(w.tickOnce()).resolves.toEqual({ outcome: 'drained', applied: 5 });
    w.stop();
  });

  // Codex review S2 (2026-12-11): `openldr sync now` runs its own workers in a CLI process beside
  // the server's. A lock both processes take keeps two drains of one direction from running at once.
  it('runs the drain inside the shared lock', async () => {
    const order: string[] = [];
    const w = createDrainWorker({
      runner: { runCycle: async () => { order.push('cycle'); return res('drained'); } },
      lock: async (fn) => { order.push('lock'); const r = await fn(() => true); order.push('unlock'); return r; },
      intervalMs: 60_000, drainBudgetMs: 60_000, label: 'test', logger: silentLogger,
    });
    await expect(w.tickOnce()).resolves.toEqual({ outcome: 'drained', applied: 0 });
    expect(order).toEqual(['lock', 'cycle', 'unlock']);
    w.stop();
  });

  it('stops before its next cycle and fails when the lock is lost mid-drain', async () => {
    let held = true;
    const runCycle = vi.fn(async () => { held = false; return res('progressed', 7); });
    const w = createDrainWorker({
      runner: { runCycle },
      lock: async (fn) => fn(() => held),
      intervalMs: 60_000, drainBudgetMs: 60_000, label: 'test', logger: silentLogger,
    });
    await expect(w.tickOnce()).resolves.toEqual({ outcome: 'failed', applied: 7, error: 'lost the sync lock' });
    expect(runCycle).toHaveBeenCalledTimes(1);
    w.stop();
  });

  // Codex review S5: a lock lost during the last cycle must not read as a clean drain.
  it('fails, keeping the applied count, when the lock is lost during the last cycle', async () => {
    let held = true;
    const w = createDrainWorker({
      runner: { runCycle: async () => { held = false; return res('drained', 1); } },
      lock: async (fn) => fn(() => held),
      intervalMs: 60_000, drainBudgetMs: 60_000, label: 'test', logger: silentLogger,
    });
    await expect(w.tickOnce()).resolves.toEqual({ outcome: 'failed', applied: 1, error: 'lost the sync lock' });
    w.stop();
  });

  it('reports busy and runs nothing when another process holds the lock', async () => {
    const runCycle = vi.fn(async () => res('drained'));
    const w = createDrainWorker({
      runner: { runCycle },
      lock: async () => 'busy',
      intervalMs: 60_000, drainBudgetMs: 60_000, label: 'test', logger: silentLogger,
    });
    await expect(w.tickOnce()).resolves.toEqual({ outcome: 'busy', applied: 0 });
    expect(runCycle).not.toHaveBeenCalled();
    w.stop();
  });

  it('tickOnce during an in-flight drain reports busy, not success', async () => {
    let release!: () => void;
    const w = createDrainWorker({
      runner: { runCycle: () => new Promise<CycleResult>((r) => { release = () => r({ outcome: 'drained', applied: 0 }); }) },
      intervalMs: 60_000, drainBudgetMs: 60_000, label: 'test',
      logger: { info() {}, warn() {}, error() {}, debug() {} } as unknown as Logger,
    });
    const first = w.tickOnce();
    await expect(w.tickOnce()).resolves.toEqual({ outcome: 'busy', applied: 0 });
    release();
    await first;
    w.stop();
  });

  it('defaults the budget to half the interval', async () => {
    const w = createDrainWorker({
      runner: { runCycle: async (): Promise<CycleResult> => res('drained') },
      intervalMs: 60_000, label: 'test', logger: silentLogger,
    });
    expect(w.budgetMs).toBe(30_000);
    w.stop();
  });

  it('subscribes to the LISTEN channel and drains on notification', async () => {
    let notify: (() => void) | undefined;
    const queries: string[] = [];
    const client: DrainListenClient = {
      query: async (sql: string) => { queries.push(sql); return undefined; },
      on: (_ev: 'notification', cb: () => void) => { notify = cb; },
    };
    let n = 0;
    const w = createDrainWorker({
      runner: { runCycle: async (): Promise<CycleResult> => { n++; return res('drained'); } },
      intervalMs: 60_000, drainBudgetMs: 60_000, label: 'test', logger: silentLogger,
      listen: { client, channel: 'fhir_changes' },
    });
    expect(queries).toEqual(['listen fhir_changes']);
    notify!();
    await new Promise((r) => setImmediate(r));
    expect(n).toBe(1);
    w.stop();
  });

  it('unsubscribes on stop() so a reused client is not left listening', async () => {
    const queries: string[] = [];
    const client: DrainListenClient = {
      query: async (sql: string) => { queries.push(sql); return undefined; },
      on: () => {},
    };
    const w = createDrainWorker({
      runner: { runCycle: async (): Promise<CycleResult> => res('drained') },
      intervalMs: 60_000, drainBudgetMs: 60_000, label: 'test', logger: silentLogger,
      listen: { client, channel: 'fhir_changes' },
    });
    w.stop();
    expect(queries).toEqual(['listen fhir_changes', 'unlisten fhir_changes']);
  });

  it('a notification after stop() is ignored — no cycle races the shutdown', async () => {
    let notify: (() => void) | undefined;
    const client: DrainListenClient = {
      query: async () => undefined,
      on: (_ev: 'notification', cb: () => void) => { notify = cb; },
    };
    let n = 0;
    const w = createDrainWorker({
      runner: { runCycle: async (): Promise<CycleResult> => { n++; return res('drained'); } },
      intervalMs: 60_000, drainBudgetMs: 60_000, label: 'test', logger: silentLogger,
      listen: { client, channel: 'fhir_changes' },
    });
    w.stop();
    notify!(); // a NOTIFY already in flight when shutdown began
    await new Promise((r) => setImmediate(r));
    expect(n).toBe(0);
  });

  it('stop() is synchronous — index.ts:1115-1116 calls it un-awaited', () => {
    // tsc will NOT catch this: `() => Promise<void>` is assignable to `() => void`. An async stop()
    // would return a Promise here, and its unlisten/teardown would silently never be awaited.
    const w = createDrainWorker({
      runner: { runCycle: async (): Promise<CycleResult> => res('drained') },
      intervalMs: 60_000, drainBudgetMs: 60_000, label: 'test', logger: silentLogger,
    });
    expect(w.stop()).toBeUndefined();
  });

  it('without a listen client behaves exactly as today (interval-only)', async () => {
    const w = createDrainWorker({
      runner: { runCycle: async (): Promise<CycleResult> => res('drained') },
      intervalMs: 60_000, drainBudgetMs: 60_000, label: 'test', logger: silentLogger,
    });
    expect(w.isRunning()).toBe(false); // not started yet
    w.start();
    expect(w.isRunning()).toBe(true);
    w.stop();
    expect(w.isRunning()).toBe(false);
  });
});
