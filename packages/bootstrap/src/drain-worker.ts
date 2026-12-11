import type { Logger } from '@openldr/core';
import type { CycleOutcome, CycleResult } from '@openldr/sync';

/** What one awaited drain did. `busy` means a drain was already running, so this call ran none.
 *  `applied` is the sum over the drain's cycles, for reporting only. A thrown cycle is `failed`
 *  with its message. */
export interface TickResult {
  outcome: CycleOutcome | 'busy';
  applied: number;
  error?: string;
}

// Distributed sync S7: the shared host loop for every sync direction.
//
// WHY THIS EXISTS AT ALL: before S7, a tick ran exactly ONE runCycle() — one <=500-record batch — on
// a 15-minute default interval. ~2,000 records/hour. A first enrollment or multi-day outage leaving
// 100k records queued took ~50 hours to drain. A wakeup makes a drain START sooner, not FINISH; the
// drain loop is the actual fix.
//
// WHY SHARED: sync-push-worker.ts and sync-pull-worker.ts were byte-for-byte identical except for log
// strings. Duplicating deadline arithmetic and the stop check into both is how siblings drift — the
// one real defect of the divergence slice was exactly that (the amendment runner was the sibling that
// got missed while its two cousins were fixed).

export interface DrainWorker {
  /** Begin the interval loop. Idempotent — a second call while running is a no-op. */
  start(): void;
  /** Halt the loop; no further cycles are scheduled. SYNCHRONOUS — index.ts calls it without await. */
  stop(): void;
  /** Drain now (no-overlap guarded). Used by "sync now", the LISTEN wakeup, and tests. */
  trigger(): void;
  /** True once start() has scheduled the loop and stop() has not been called. Read by the sync status surface. */
  isRunning(): boolean;
  /** One full drain, awaitable, and what it did. The awaitable form of trigger() — start()/trigger()
   *  fire it without awaiting. `openldr sync now` waits on it, so it can say whether the sync worked. */
  tickOnce(): Promise<TickResult>;
  /** The resolved drain budget, for status/diagnostics — it is derived from intervalMs, so it is otherwise invisible to an operator. */
  readonly budgetMs: number;
}

/** The subset of `pg.Client` we use — narrowed so tests can fake it without a real client. */
export interface DrainListenClient {
  query(sql: string): Promise<unknown>;
  on(event: 'notification', cb: () => void): void;
}

export interface DrainWorkerDeps {
  runner: { runCycle(): Promise<CycleResult> };
  intervalMs: number;
  /** Defaults to floor(intervalMs / 2). Injected by tests so they never sleep. */
  drainBudgetMs?: number;
  // Push only — a lab cannot LISTEN to central's Postgres. Absent → interval-only, exactly as pre-S7.
  // One optional, not two: a client without a channel would silently degrade to interval-only — no
  // LISTEN, no error, no log — which is the exact slow-drain bug this slice exists to kill.
  listen?: { client: DrainListenClient; channel: string };
  /** 'sync push' | 'sync pull' — disambiguates log lines now that both share this loop. */
  label: string;
  /** A lock every process that drains this direction takes: the server's workers and the ones an
   *  `openldr sync now` process starts. Returns 'busy' without calling fn when another holds it.
   *  Absent = no cross-process lock (one process only, and tests). `stillHeld` turns false when the
   *  lock's connection drops; Postgres has then freed the lock and another process may start. */
  lock?: <T>(fn: (stillHeld: () => boolean) => Promise<T>) => Promise<T | 'busy'>;
  logger: Logger;
}

/** Advisory lock keys for the two sync directions (tryWithAdvisoryLock in @openldr/db). */
export const SYNC_PUSH_LOCK = 'openldr.sync.push';
export const SYNC_PULL_LOCK = 'openldr.sync.pull';

export function createDrainWorker(opts: DrainWorkerDeps): DrainWorker {
  // Half the interval: a drain can never eat the whole gap to the next tick, and the operator's one
  // existing dial (sync.interval_minutes) scales it. No second knob to reason about — see spec §4.4.
  const budgetMs = opts.drainBudgetMs ?? Math.floor(opts.intervalMs / 2);
  let stopped = false;
  let running = false;
  let timer: ReturnType<typeof setInterval> | undefined;

  async function tickOnce(): Promise<TickResult> {
    // never overlap cycles — a tick firing mid-drain is skipped (pre-S7 behaviour)
    if (running) return { outcome: 'busy', applied: 0 };
    running = true;
    try {
      if (!opts.lock) return await drain();
      const r = await opts.lock(drain);
      return r === 'busy' ? { outcome: 'busy', applied: 0 } : r;
    } catch (err) {
      // The lock itself failed (the database is down, say). Same handling as a failed cycle.
      opts.logger.error({ err, label: opts.label }, 'sync cycle failed');
      return { outcome: 'failed', applied: 0, error: err instanceof Error ? err.message : String(err) };
    } finally {
      running = false;
    }
  }

  async function drain(stillHeld: () => boolean = () => true): Promise<TickResult> {
    const deadline = Date.now() + budgetMs;
    let applied = 0;
    let last: CycleOutcome = 'drained';
    try {
      for (;;) {
        // Codex review S2b: once the lock is lost another process may be draining. Stop before the
        // next cycle writes anything. A cycle already running when it dropped still finishes.
        if (!stillHeld()) {
          opts.logger.error({ label: opts.label }, 'sync: lost the sync lock; stopping this drain');
          return { outcome: 'failed', applied, error: 'lost the sync lock' };
        }
        const r = await opts.runner.runCycle();
        const { outcome } = r;
        applied += r.applied;
        last = outcome;
        // 'drained' → caught up. 'failed' → transport down, or a bulk hold that would re-fail
        // immediately; either way going again would only hammer. ONLY 'progressed' continues, and
        // runners report it because the WINDOW was processed — never because a count was non-zero.
        if (outcome !== 'progressed') break;
        if (stopped) break; // stop() mid-drain must be observed, or shutdown hangs for minutes
        if (Date.now() >= deadline) {
          opts.logger.info({ label: opts.label }, 'sync: drain budget exhausted; resuming next tick');
          break;
        }
      }
      // Codex review S5: a lock lost during the last cycle must not report a clean result.
      if (!stillHeld()) {
        opts.logger.error({ label: opts.label }, 'sync: lost the sync lock during the last cycle');
        return { outcome: 'failed', applied, error: 'lost the sync lock' };
      }
      return { outcome: last, applied };
    } catch (err) {
      // A transient failure (peer down, token outage, transport error) must not kill the loop.
      opts.logger.error({ err, label: opts.label }, 'sync cycle failed');
      return { outcome: 'failed', applied, error: err instanceof Error ? err.message : String(err) };
    }
  }

  if (opts.listen) {
    // Mirrors projection-worker.ts:34-37. Interval polling stays the correctness-bearing path: if the
    // LISTEN never lands (pooled/serverless PG), we degrade to exactly the pre-S7 cadence.
    opts.listen.client.query(`listen ${opts.listen.channel}`).catch(() => undefined);
    opts.listen.client.on('notification', () => { if (!stopped) void tickOnce(); });
  }

  return {
    budgetMs,
    tickOnce,
    start() {
      if (timer || stopped) return;
      timer = setInterval(() => { if (!stopped) void tickOnce(); }, opts.intervalMs);
    },
    stop() {
      stopped = true;
      if (timer) { clearInterval(timer); timer = undefined; }
      // Fire-and-forget: this stop() is SYNCHRONOUS because index.ts:1115-1116 calls it without await
      // (unlike projection-worker's async stop). The client is .end()ed at shutdown anyway.
      if (opts.listen) {
        void opts.listen.client.query(`unlisten ${opts.listen.channel}`).catch(() => undefined);
      }
    },
    trigger() {
      if (!stopped) void tickOnce();
    },
    isRunning() {
      return timer !== undefined && !stopped;
    },
  };
}
