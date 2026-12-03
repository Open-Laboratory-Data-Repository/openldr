import type { Logger } from '@openldr/core';
import type { CycleResult } from '@openldr/sync';
import type { RuntimeWorker } from './sync-runtime';

// Central management slice 6, site side: the live link. The site holds its plan call open at
// central. When central answers with a newer plan, or says a change woke it, the site runs its usual
// plan and jobs cycle at once instead of at the next sync. The answer only wakes the plan worker:
// every plan and job still waits for a site admin. The sync timer keeps running either way.

/** At least this long between two live calls from one site. */
export const LIVE_LINK_MIN_GAP_MS = 5_000;
/** After a failed call the site waits this long, then twice as long each failure... */
export const LIVE_LINK_BACKOFF_MS = 30_000;
/** ...up to this. */
export const LIVE_LINK_BACKOFF_MAX_MS = 300_000;

export interface LiveLinkDeps {
  /** POST /api/sync/plan with { haveRevision, wait: true }. Throws on a failed call. */
  call(haveRevision: number, token: string, abort: AbortSignal): Promise<unknown>;
  getToken(): Promise<string>;
  haveRevision(): Promise<number>;
  /** Run the plan and jobs cycle now. */
  onWake(): void;
  /** Resolves after ms, or at once when aborted. */
  sleep(ms: number, abort: AbortSignal): Promise<void>;
  logger: Logger;
}

export function createLiveLink(deps: LiveLinkDeps): RuntimeWorker {
  let running = false;
  let abort: AbortController | undefined;

  async function loop(ac: AbortController): Promise<void> {
    let backoff = LIVE_LINK_BACKOFF_MS;
    while (!ac.signal.aborted) {
      let answer: unknown;
      try {
        const token = await deps.getToken();
        const have = await deps.haveRevision();
        answer = await deps.call(have, token, ac.signal);
      } catch (err) {
        if (ac.signal.aborted) return;
        deps.logger.warn({ err: (err as Error).message, retryInMs: backoff }, 'live link: call failed; trying again later');
        await deps.sleep(backoff, ac.signal);
        backoff = Math.min(backoff * 2, LIVE_LINK_BACKOFF_MAX_MS);
        continue;
      }
      if (ac.signal.aborted) return;
      backoff = LIVE_LINK_BACKOFF_MS;
      const a = (answer ?? {}) as { live?: unknown; woke?: unknown; plan?: unknown };
      if (a.live !== true) {
        // A central from before slice 6 ignores `wait` and answers at once. Calling again every few
        // seconds would only load it. The sync timer still brings plans and jobs.
        deps.logger.info({}, 'live link: older central has no live link; changes arrive at the next sync');
        stop();
        return;
      }
      if (a.woke === true || a.plan !== undefined) deps.onWake();
      await deps.sleep(LIVE_LINK_MIN_GAP_MS, ac.signal);
    }
  }

  function stop(): void {
    running = false;
    abort?.abort();
    abort = undefined;
  }

  return {
    start() {
      if (running) return;
      running = true;
      const ac = new AbortController();
      abort = ac;
      void loop(ac).catch((err: unknown) => {
        deps.logger.error({ err: (err as Error).message }, 'live link: stopped by an unexpected error');
        if (abort === ac) stop();
      });
    },
    stop,
    // The plan worker owns "run now"; the live link only wakes it.
    trigger() {},
    isRunning() {
      return running;
    },
  };
}

/**
 * Wraps the plan worker's cycle so a live-link wake is never lost. The drain worker skips a trigger
 * while a cycle runs (drain-worker.ts), and that cycle may have fetched jobs before the new one
 * arrived. A wake during a cycle runs the cycle again inside the same call, so the drain loop's
 * time limit cannot cut it off (Codex #825). At most WAKE_RERUN_MAX extra runs per call: each needs
 * a real change at central, and the cap stops a stream of them holding the worker. A wake before a
 * cycle starts is covered by that cycle. Local to the plan worker: push and pull keep the shared
 * worker's skip.
 */
/** Extra plan cycles one call may run for wakes that arrive during it. */
export const WAKE_RERUN_MAX = 10;

export function createWakeableRunner(inner: { runCycle(): Promise<CycleResult> }): {
  runner: { runCycle(): Promise<CycleResult> };
  wake(): void;
  /** No more reruns, even for a wake already queued (Codex #829). Call it with the worker's stop. */
  stop(): void;
} {
  let woken = false;
  let stopped = false;
  return {
    wake() { woken = true; },
    stop() { stopped = true; woken = false; },
    runner: {
      async runCycle() {
        let result: CycleResult;
        let extra = 0;
        do {
          woken = false;
          result = await inner.runCycle();
        } while (woken && !stopped && extra++ < WAKE_RERUN_MAX);
        return result;
      },
    },
  };
}

/**
 * The site plan worker as the runtime sees it. trigger() always reaches the cycle: a trigger during a
 * running cycle runs one more after it (createWakeableRunner), so a site admin's decision made while a
 * cycle runs is still sent at once. With the live link, it starts and stops with the worker.
 */
export function createPlanWorker(
  worker: RuntimeWorker,
  wakeable: { wake(): void; stop(): void },
  live?: RuntimeWorker,
): RuntimeWorker {
  return {
    start() { worker.start(); live?.start(); },
    stop() { live?.stop(); wakeable.stop(); worker.stop(); },
    trigger() { wakeable.wake(); worker.trigger(); },
    isRunning() { return worker.isRunning(); },
  };
}
