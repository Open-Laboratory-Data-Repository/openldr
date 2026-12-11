import { describe, expect, it, vi } from 'vitest';
import { tryWithAdvisoryLock, type LockClient } from './advisory-lock';

// A stand-in for pg.Client that records what the lock does with it.
function fakeClient(gotLock: boolean) {
  const calls: string[] = [];
  const listeners: Record<string, Array<() => void>> = {};
  const client: LockClient & { calls: string[]; errorListeners: number; emit(e: string): void } = {
    calls,
    errorListeners: 0,
    emit(e: string) { for (const l of listeners[e] ?? []) l(); },
    on(event: string, l: () => void) {
      if (event === 'error') client.errorListeners++;
      (listeners[event] ??= []).push(l);
      calls.push(`on:${event}`);
      return client;
    },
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
    expect(c.calls).toEqual(['on:error', 'on:end', 'connect', 'try', 'unlock', 'end']);
  });

  it('returns busy without running fn when another session holds the lock, and still ends', async () => {
    const c = fakeClient(false);
    const fn = vi.fn(async () => 'ran');
    await expect(tryWithAdvisoryLock('postgres://x', 'openldr.sync.pull', fn, () => c)).resolves.toBe('busy');
    expect(fn).not.toHaveBeenCalled();
    expect(c.calls.at(-1)).toBe('end');
  });

  // Codex review S2b: when the lock's own connection drops, Postgres frees the lock and another
  // process may start. The work is told, so it stops before writing more.
  it('tells the work when the lock connection is lost', async () => {
    const c = fakeClient(true);
    const seen: boolean[] = [];
    await tryWithAdvisoryLock('postgres://x', 'k', async (stillHeld) => {
      seen.push(stillHeld());
      c.emit('error');
      seen.push(stillHeld());
    }, () => c);
    expect(seen).toEqual([true, false]);
  });

  it('ends the connection when fn throws', async () => {
    const c = fakeClient(true);
    await expect(tryWithAdvisoryLock('postgres://x', 'k', async () => { throw new Error('boom'); }, () => c)).rejects.toThrow('boom');
    expect(c.calls.at(-1)).toBe('end');
  });
});
