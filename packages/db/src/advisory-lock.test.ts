import { describe, expect, it, vi } from 'vitest';
import { tryWithAdvisoryLock, type LockClient } from './advisory-lock';

// A stand-in for pg.Client that records what the lock does with it.
function fakeClient(gotLock: boolean) {
  const calls: string[] = [];
  const client: LockClient & { calls: string[]; errorListeners: number } = {
    calls,
    errorListeners: 0,
    on(event: string) { if (event === 'error') client.errorListeners++; calls.push(`on:${event}`); return client; },
    async connect() { calls.push('connect'); },
    async query(text: string) {
      calls.push(text.includes('try_advisory_lock') ? 'try' : text.includes('unlock') ? 'unlock' : text);
      return { rows: [{ ok: gotLock }] };
    },
    async end() { calls.push('end'); },
  };
  return client;
}

describe('tryWithAdvisoryLock', () => {
  // Codex review S4 (2026-12-11): a lock client with no error listener crashed the process when
  // Postgres dropped the connection while the sync waited on the network.
  it('listens for errors before connecting, runs fn under the lock, then unlocks and ends', async () => {
    const c = fakeClient(true);
    const fn = vi.fn(async () => 'ran');
    await expect(tryWithAdvisoryLock('postgres://x', 'openldr.sync.push', fn, () => c)).resolves.toBe('ran');
    expect(c.errorListeners).toBe(1);
    expect(c.calls).toEqual(['on:error', 'connect', 'try', 'unlock', 'end']);
  });

  it('returns busy without running fn when another session holds the lock, and still ends', async () => {
    const c = fakeClient(false);
    const fn = vi.fn(async () => 'ran');
    await expect(tryWithAdvisoryLock('postgres://x', 'openldr.sync.pull', fn, () => c)).resolves.toBe('busy');
    expect(fn).not.toHaveBeenCalled();
    expect(c.calls.at(-1)).toBe('end');
  });

  it('ends the connection when fn throws', async () => {
    const c = fakeClient(true);
    await expect(tryWithAdvisoryLock('postgres://x', 'k', async () => { throw new Error('boom'); }, () => c)).rejects.toThrow('boom');
    expect(c.calls.at(-1)).toBe('end');
  });
});
