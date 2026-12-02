import { describe, expect, it } from 'vitest';
import {
  createLiveLink, LIVE_LINK_BACKOFF_MAX_MS, LIVE_LINK_BACKOFF_MS, LIVE_LINK_MIN_GAP_MS, type LiveLinkDeps,
} from './live-link';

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
