import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createSiteSignal, LIVE_LINK_HOLD_MS } from './site-signal';

describe('site signal', () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); });

  it('holds for 50 seconds', () => {
    expect(LIVE_LINK_HOLD_MS).toBe(50_000);
  });

  it('wait resolves true when notified', async () => {
    const s = createSiteSignal();
    const p = s.wait('a', LIVE_LINK_HOLD_MS);
    await vi.advanceTimersByTimeAsync(1_000);
    s.notify('a');
    await expect(p).resolves.toBe(true);
    expect(s.waiting()).toBe(0);
  });

  it('wait resolves false at the timeout', async () => {
    const s = createSiteSignal();
    const p = s.wait('a', LIVE_LINK_HOLD_MS);
    await vi.advanceTimersByTimeAsync(LIVE_LINK_HOLD_MS);
    await expect(p).resolves.toBe(false);
    expect(s.waiting()).toBe(0);
  });

  it('notify for another site does not wake', async () => {
    const s = createSiteSignal();
    let done = false;
    void s.wait('a', LIVE_LINK_HOLD_MS).then(() => { done = true; });
    s.notify('b');
    await vi.advanceTimersByTimeAsync(10);
    expect(done).toBe(false);
    expect(s.waiting()).toBe(1);
  });

  it('a notify with no waiter wakes the next wait at once (Codex #821 finding 1)', async () => {
    // A job added while the site sleeps between two held calls must not wait for the normal sync.
    const s = createSiteSignal();
    s.notify('a');
    expect(s.waiting()).toBe(0);
    await expect(s.wait('a', LIVE_LINK_HOLD_MS)).resolves.toBe(true);
  });

  it('the remembered wake is used once', async () => {
    const s = createSiteSignal();
    s.notify('a');
    await expect(s.wait('a', LIVE_LINK_HOLD_MS)).resolves.toBe(true);
    const second = s.wait('a', LIVE_LINK_HOLD_MS);
    await vi.advanceTimersByTimeAsync(LIVE_LINK_HOLD_MS);
    await expect(second).resolves.toBe(false);
  });

  it('a remembered wake for one site does not wake another', async () => {
    const s = createSiteSignal();
    s.notify('b');
    const a = s.wait('a', LIVE_LINK_HOLD_MS);
    await vi.advanceTimersByTimeAsync(LIVE_LINK_HOLD_MS);
    await expect(a).resolves.toBe(false);
  });

  it('a second wait for the same site ends the first', async () => {
    const s = createSiteSignal();
    const first = s.wait('a', LIVE_LINK_HOLD_MS);
    const second = s.wait('a', LIVE_LINK_HOLD_MS);
    await expect(first).resolves.toBe(false);
    expect(s.waiting()).toBe(1);
    s.notify('a');
    await expect(second).resolves.toBe(true);
  });

  it('abort ends the wait', async () => {
    const s = createSiteSignal();
    const ac = new AbortController();
    const p = s.wait('a', LIVE_LINK_HOLD_MS, ac.signal);
    ac.abort();
    await expect(p).resolves.toBe(false);
    expect(s.waiting()).toBe(0);
  });

  it('an already aborted signal ends the wait at once', async () => {
    const s = createSiteSignal();
    const ac = new AbortController();
    ac.abort();
    await expect(s.wait('a', LIVE_LINK_HOLD_MS, ac.signal)).resolves.toBe(false);
    expect(s.waiting()).toBe(0);
  });

  it('closeAll ends every wait', async () => {
    const s = createSiteSignal();
    const a = s.wait('a', LIVE_LINK_HOLD_MS);
    const b = s.wait('b', LIVE_LINK_HOLD_MS);
    s.closeAll();
    await expect(a).resolves.toBe(false);
    await expect(b).resolves.toBe(false);
    expect(s.waiting()).toBe(0);
  });

  it('after closeAll a new wait ends at once', async () => {
    const s = createSiteSignal();
    s.closeAll();
    await expect(s.wait('a', LIVE_LINK_HOLD_MS)).resolves.toBe(false);
    expect(s.waiting()).toBe(0);
  });
});
