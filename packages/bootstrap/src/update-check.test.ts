import { describe, it, expect, vi } from 'vitest';
import {
  createUpdateCheck,
  decideUpdate,
  UPDATE_KEYS,
  pollOnce,
  startUpdateCheck,
  LATEST_JSON_URL,
  setUpdateCheckEnabled,
  UpdateCheckInputError,
} from './update-check';
import type { AppSettingStore } from '@openldr/db';
import { updateVerdict } from '@openldr/core/pure';

function fakeStore(initial: Record<string, string> = {}): AppSettingStore & { data: Record<string, string> } {
  const data = { ...initial };
  return {
    data,
    get: vi.fn(async (k: string) => (k in data ? { key: k, value: data[k]!, updatedAt: new Date(), updatedBy: null } : null)),
    getAll: vi.fn(async () => []),
    set: vi.fn(async (k: string, v: string) => { data[k] = v; }),
  } as unknown as AppSettingStore & { data: Record<string, string> };
}

const cached = (over: Partial<{ version: string|null; releasedAt: string|null; notesUrl: string|null; firstSeenAt: string|null }> = {}) => ({
  version: '0.2.0', releasedAt: '2026-08-20', notesUrl: 'https://example.org/x', firstSeenAt: '2026-08-20T10:00:00.000Z', ...over,
});

describe('decideUpdate', () => {
  it('reports an update when the published version is newer', () => {
    const s = decideUpdate({ enabled: true, running: '0.1.1', cached: cached(), lastCheckedAt: null, lastError: null });
    expect(s.updateAvailable).toBe(true);
    expect(s.latestVersion).toBe('0.2.0');
  });

  it('reports none when the running version equals the published one', () => {
    expect(decideUpdate({ enabled: true, running: '0.2.0', cached: cached(), lastCheckedAt: null, lastError: null }).updateAvailable).toBe(false);
  });

  it('reports none when the running version is ahead — a dev build must not be told to downgrade', () => {
    expect(decideUpdate({ enabled: true, running: '0.3.0', cached: cached(), lastCheckedAt: null, lastError: null }).updateAvailable).toBe(false);
  });

  // Never announce an update you could not verify.
  it('reports none when the cached version is unparseable', () => {
    expect(decideUpdate({ enabled: true, running: '0.1.1', cached: cached({ version: 'latest' }), lastCheckedAt: null, lastError: null }).updateAvailable).toBe(false);
  });

  it('reports none when the running version is unparseable', () => {
    expect(decideUpdate({ enabled: true, running: 'dev', cached: cached(), lastCheckedAt: null, lastError: null }).updateAvailable).toBe(false);
  });

  it('reports none when nothing is cached yet', () => {
    expect(decideUpdate({ enabled: true, running: '0.1.1', cached: cached({ version: null }), lastCheckedAt: null, lastError: null }).updateAvailable).toBe(false);
  });

  // The switch suppresses the ANSWER, not just the polling — an operator who turned it off
  // must not still see a banner from a stale cache.
  it('reports none when the check is disabled, even with a newer version cached', () => {
    const s = decideUpdate({ enabled: false, running: '0.1.1', cached: cached(), lastCheckedAt: null, lastError: null });
    expect(s.updateAvailable).toBe(false);
    expect(s.enabled).toBe(false);
  });

  it('passes through lastCheckedAt and lastError so the UI can say "never checked"', () => {
    const s = decideUpdate({ enabled: true, running: '0.1.1', cached: cached(), lastCheckedAt: '2026-08-21T00:00:00.000Z', lastError: 'getaddrinfo ENOTFOUND' });
    expect(s.lastCheckedAt).toBe('2026-08-21T00:00:00.000Z');
    expect(s.lastError).toBe('getaddrinfo ENOTFOUND');
  });

  // The invariant that keeps the About card and the notification bell from contradicting each
  // other. This calls decideUpdate itself, not a copy of its rule, so a future edit to
  // decideUpdate's logic that updateVerdict does not follow fails this test instead of passing
  // it silently. @openldr/core cannot import this module the other way round (core has no
  // dependency on bootstrap), so the check lives here, where both sides are reachable.
  it('agrees with decideUpdate about when an update is available', () => {
    const cases: Array<{ enabled: boolean; running: string; latestVersion: string | null }> = [
      { enabled: true, running: '0.1.2', latestVersion: '0.1.3' },
      { enabled: true, running: '0.1.3', latestVersion: '0.1.3' },
      { enabled: true, running: '0.2.0', latestVersion: '0.1.3' },
      { enabled: false, running: '0.1.2', latestVersion: '0.1.3' },
      { enabled: true, running: '0.1.2', latestVersion: null },
      { enabled: true, running: 'dev', latestVersion: '0.1.3' },
    ];
    for (const c of cases) {
      const decided = decideUpdate({
        enabled: c.enabled,
        running: c.running,
        cached: { version: c.latestVersion, releasedAt: null, notesUrl: null, firstSeenAt: null },
        lastCheckedAt: null,
        lastError: null,
      });
      const verdict = updateVerdict({
        enabled: c.enabled,
        running: c.running,
        latestVersion: c.latestVersion,
        releasedAt: null,
        notesUrl: null,
        lastError: null,
      });
      expect(verdict.kind === 'update_available').toBe(decided.updateAvailable);
    }
  });
});

describe('createUpdateCheck', () => {
  it('defaults to enabled when the key is absent', async () => {
    const s = await createUpdateCheck(fakeStore()).read('0.1.1');
    expect(s.enabled).toBe(true);
  });

  it('treats only the exact string "false" as off', async () => {
    expect((await createUpdateCheck(fakeStore({ [UPDATE_KEYS.enabled]: 'false' })).read('0.1.1')).enabled).toBe(false);
    expect((await createUpdateCheck(fakeStore({ [UPDATE_KEYS.enabled]: 'true' })).read('0.1.1')).enabled).toBe(true);
    expect((await createUpdateCheck(fakeStore({ [UPDATE_KEYS.enabled]: 'nonsense' })).read('0.1.1')).enabled).toBe(true);
  });

  it('setEnabled writes the flag', async () => {
    const store = fakeStore();
    await createUpdateCheck(store).setEnabled(false, 'admin');
    expect(store.data[UPDATE_KEYS.enabled]).toBe('false');
  });

  // firstSeenAt is what keeps the bell dismissible. It must not move on a repeat sighting.
  it('record sets firstSeenAt on a new version and does NOT move it on a repeat', async () => {
    const store = fakeStore();
    const uc = createUpdateCheck(store);
    const m = { version: '0.2.0', releasedAt: '2026-08-20', notesUrl: 'https://example.org/x' };
    await uc.record(m, '2026-08-20T10:00:00.000Z');
    expect(store.data[UPDATE_KEYS.firstSeenAt]).toBe('2026-08-20T10:00:00.000Z');
    await uc.record(m, '2026-08-25T10:00:00.000Z');
    expect(store.data[UPDATE_KEYS.firstSeenAt]).toBe('2026-08-20T10:00:00.000Z');
  });

  it('record moves firstSeenAt when the version changes', async () => {
    const store = fakeStore();
    const uc = createUpdateCheck(store);
    await uc.record({ version: '0.2.0', releasedAt: '2026-08-20', notesUrl: 'u' }, '2026-08-20T10:00:00.000Z');
    await uc.record({ version: '0.3.0', releasedAt: '2026-09-01', notesUrl: 'u2' }, '2026-09-01T10:00:00.000Z');
    expect(store.data[UPDATE_KEYS.firstSeenAt]).toBe('2026-09-01T10:00:00.000Z');
  });

  it('record clears a previous error', async () => {
    const store = fakeStore({ [UPDATE_KEYS.lastError]: 'boom' });
    await createUpdateCheck(store).record({ version: '0.2.0', releasedAt: '2026-08-20', notesUrl: 'u' }, '2026-08-20T10:00:00.000Z');
    expect(store.data[UPDATE_KEYS.lastError]).toBe('');
  });

  // A failed fetch must never discard a good answer — an air-gapped lab keeps what it knew.
  it('recordFailure keeps the cached version and records the error', async () => {
    const store = fakeStore();
    const uc = createUpdateCheck(store);
    await uc.record({ version: '0.2.0', releasedAt: '2026-08-20', notesUrl: 'u' }, '2026-08-20T10:00:00.000Z');
    await uc.recordFailure('getaddrinfo ENOTFOUND', '2026-08-26T10:00:00.000Z');
    const s = await uc.read('0.1.1');
    expect(s.latestVersion).toBe('0.2.0');
    expect(s.updateAvailable).toBe(true);
    expect(s.lastError).toBe('getaddrinfo ENOTFOUND');
    expect(s.lastCheckedAt).toBe('2026-08-26T10:00:00.000Z');
  });
});

const MANIFEST = JSON.stringify({ version: '0.2.0', releasedAt: '2026-08-20', notesUrl: 'https://example.org/x' });

describe('pollOnce', () => {
  it('caches a good manifest', async () => {
    const store = fakeStore();
    const check = createUpdateCheck(store);
    await pollOnce({ check, fetchText: async () => MANIFEST, now: () => '2026-08-20T10:00:00.000Z' });
    const s = await check.read('0.1.1');
    expect(s.latestVersion).toBe('0.2.0');
    expect(s.updateAvailable).toBe(true);
    expect(s.lastError).toBeNull();
  });

  it('fetches the published release asset URL by default', async () => {
    const seen: string[] = [];
    await pollOnce({
      check: createUpdateCheck(fakeStore()),
      fetchText: async (u) => { seen.push(u); return MANIFEST; },
      now: () => '2026-08-20T10:00:00.000Z',
    });
    expect(seen).toEqual([LATEST_JSON_URL]);
    expect(LATEST_JSON_URL).toBe(
      'https://github.com/Open-Laboratory-Data-Repository/openldr/releases/latest/download/latest.json',
    );
  });

  // An air-gapped lab must not be nagged, and must not lose what it knew.
  it('records a network failure without discarding the cached answer', async () => {
    const store = fakeStore();
    const check = createUpdateCheck(store);
    await pollOnce({ check, fetchText: async () => MANIFEST, now: () => '2026-08-20T10:00:00.000Z' });
    await pollOnce({
      check,
      fetchText: async () => { throw new Error('getaddrinfo ENOTFOUND github.com'); },
      now: () => '2026-08-26T10:00:00.000Z',
    });
    const s = await check.read('0.1.1');
    expect(s.latestVersion).toBe('0.2.0');
    expect(s.lastError).toMatch(/ENOTFOUND/);
  });

  it('records a malformed manifest as a failure, not as an update', async () => {
    const store = fakeStore();
    const check = createUpdateCheck(store);
    await pollOnce({ check, fetchText: async () => '{"version":"latest"}', now: () => '2026-08-20T10:00:00.000Z' });
    const s = await check.read('0.1.1');
    expect(s.latestVersion).toBeNull();
    expect(s.updateAvailable).toBe(false);
    expect(s.lastError).toMatch(/manifest/i);
  });

  it('records non-JSON as a failure', async () => {
    const store = fakeStore();
    const check = createUpdateCheck(store);
    await pollOnce({ check, fetchText: async () => '<html>404</html>', now: () => '2026-08-20T10:00:00.000Z' });
    expect((await check.read('0.1.1')).lastError).toBeTruthy();
  });

  // The switch suppresses the request itself. "Off" must mean no traffic leaves the lab.
  it('does not fetch at all when the check is disabled', async () => {
    const store = fakeStore({ [UPDATE_KEYS.enabled]: 'false' });
    let called = 0;
    await pollOnce({
      check: createUpdateCheck(store),
      fetchText: async () => { called += 1; return MANIFEST; },
      now: () => '2026-08-20T10:00:00.000Z',
    });
    expect(called).toBe(0);
  });

  it('never throws — a poll failure must not take down the caller', async () => {
    await expect(pollOnce({
      check: createUpdateCheck(fakeStore()),
      fetchText: async () => { throw new Error('boom'); },
      now: () => '2026-08-20T10:00:00.000Z',
    })).resolves.toBeUndefined();
  });
});

describe('startUpdateCheck', () => {
  it('polls immediately and returns a stop function that stops further polls', async () => {
    vi.useFakeTimers();
    let calls = 0;
    const stop = startUpdateCheck({
      check: createUpdateCheck(fakeStore()),
      fetchText: async () => { calls += 1; return MANIFEST; },
      now: () => '2026-08-20T10:00:00.000Z',
      intervalMs: 1000,
    });
    await vi.advanceTimersByTimeAsync(0);
    expect(calls).toBe(1);
    await vi.advanceTimersByTimeAsync(1000);
    expect(calls).toBe(2);
    stop();
    await vi.advanceTimersByTimeAsync(5000);
    expect(calls).toBe(2);
    vi.useRealTimers();
  });

  it('warns once per distinct failure instead of on every poll, and re-arms after a success', async () => {
    vi.useFakeTimers();
    const warns: string[] = [];
    let mode: 'fail' | 'ok' = 'fail';
    const stop = startUpdateCheck({
      check: createUpdateCheck(fakeStore()),
      fetchText: async () => {
        if (mode === 'fail') throw new Error('getaddrinfo ENOTFOUND github.com');
        return MANIFEST;
      },
      now: () => '2026-08-20T10:00:00.000Z',
      intervalMs: 1000,
      logger: { warn: (o: any) => { warns.push(String(o.err)); } },
    });
    await vi.advanceTimersByTimeAsync(0);
    await vi.advanceTimersByTimeAsync(3000);
    // Four polls, one line: the same outage must not fill the log.
    expect(warns).toHaveLength(1);
    expect(warns[0]).toMatch(/ENOTFOUND/);

    mode = 'ok';
    await vi.advanceTimersByTimeAsync(1000);
    mode = 'fail';
    await vi.advanceTimersByTimeAsync(1000);
    // A success in between means the next outage is news again.
    expect(warns).toHaveLength(2);
    stop();
    vi.useRealTimers();
  });
});

describe('setUpdateCheckEnabled', () => {
  const actor = { actorType: 'user' as const, actorId: 'u-admin', actorName: 'admin' };
  function ctxWith(initial: Record<string, string>) {
    const store = fakeStore(initial);
    const events: Array<Record<string, unknown>> = [];
    const ctx = {
      updateCheck: createUpdateCheck(store),
      audit: { record: vi.fn(async (e: Record<string, unknown>) => { events.push(e); return e; }) },
      logger: { error: vi.fn(), warn: vi.fn(), info: vi.fn() },
    };
    return { ctx, store, events };
  }

  it('turns the check off, names the actor on the setting, and audits before and after', async () => {
    const { ctx, store, events } = ctxWith({ [UPDATE_KEYS.enabled]: 'true' });
    expect(await setUpdateCheckEnabled(ctx as never, actor, false, '0.1.20')).toEqual({ enabled: false });
    expect(store.data[UPDATE_KEYS.enabled]).toBe('false');
    expect(store.set).toHaveBeenCalledWith(UPDATE_KEYS.enabled, 'false', 'u-admin');
    expect(events).toEqual([expect.objectContaining({
      action: 'settings.update_check', entityType: 'app_setting', entityId: 'update.enabled',
      before: { enabled: true }, after: { enabled: false },
    })]);
  });

  it('refuses anything but a real boolean, so the string "false" never turns the check on', async () => {
    const { ctx, store, events } = ctxWith({ [UPDATE_KEYS.enabled]: 'false' });
    await expect(setUpdateCheckEnabled(ctx as never, actor, 'false', '0.1.20')).rejects.toBeInstanceOf(UpdateCheckInputError);
    await expect(setUpdateCheckEnabled(ctx as never, actor, 'false', '0.1.20')).rejects.toThrow('enabled must be a boolean');
    expect(store.set).not.toHaveBeenCalled();
    expect(events).toHaveLength(0);
  });
});
