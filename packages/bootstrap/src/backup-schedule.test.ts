import { describe, it, expect, vi, afterEach } from 'vitest';
import { isBackupDue, watchBackups } from './backup-schedule';
import { BackupUnavailableError, type BackupEntry, type BackupSchedule, type BackupService } from './backups';

const ON: BackupSchedule = { enabled: true, time: '02:00', keepDays: 14 };
const DAR = 'Africa/Dar_es_Salaam'; // UTC+3, no daylight saving

describe('isBackupDue', () => {
  it('due at 02:00 in Africa/Dar_es_Salaam, not at 01:59', () => {
    expect(isBackupDue(ON, new Date('2026-12-10T22:59:00Z'), DAR, null)).toBe(false); // 01:59 local
    expect(isBackupDue(ON, new Date('2026-12-10T23:00:00Z'), DAR, null)).toBe(true); // 02:00 local
  });

  it('not due again the same local day after a failed run', () => {
    // The run started at 02:00 local on 11 Dec. At 23:30 local the same day it is not due.
    expect(isBackupDue(ON, new Date('2026-12-11T20:30:00Z'), DAR, new Date('2026-12-10T23:00:10Z'))).toBe(false);
    // At 02:00 local the next day it is due again.
    expect(isBackupDue(ON, new Date('2026-12-11T23:00:00Z'), DAR, new Date('2026-12-10T23:00:10Z'))).toBe(true);
  });

  it('a run from the previous local day does not count, even when it was the same UTC date', () => {
    // 2026-12-11 00:30 UTC is 03:30 local on 11 Dec; 2026-12-10 22:00 UTC was 01:00 local on 11 Dec too.
    expect(isBackupDue(ON, new Date('2026-12-11T00:30:00Z'), DAR, new Date('2026-12-10T22:00:00Z'))).toBe(false);
    // 2026-12-10 20:00 UTC was 23:00 local on 10 Dec, so on 11 Dec it is due.
    expect(isBackupDue(ON, new Date('2026-12-11T00:30:00Z'), DAR, new Date('2026-12-10T20:00:00Z'))).toBe(true);
  });

  it('an unset zone reads the time in UTC', () => {
    expect(isBackupDue(ON, new Date('2026-12-11T01:59:00Z'), undefined, null)).toBe(false);
    expect(isBackupDue(ON, new Date('2026-12-11T02:00:00Z'), undefined, null)).toBe(true);
  });

  it('a zone the runtime does not know reads the time in UTC', () => {
    expect(isBackupDue(ON, new Date('2026-12-11T02:00:00Z'), 'Not/AZone', null)).toBe(true);
  });

  it('disabled is never due', () => {
    expect(isBackupDue({ ...ON, enabled: false }, new Date('2026-12-11T12:00:00Z'), undefined, null)).toBe(false);
  });
});

describe('watchBackups', () => {
  afterEach(() => { vi.useRealTimers(); });

  function fakeService(o: { schedule?: BackupSchedule; runMs?: number; unavailable?: boolean; listThrows?: boolean } = {}) {
    const entries: BackupEntry[] = [];
    const actors: string[] = [];
    const service: BackupService = {
      run: async (actor) => {
        actors.push(`${actor.actorType}:${actor.actorName}`);
        entries.unshift({ name: 'n', startedAt: new Date().toISOString(), sizeBytes: 1, complete: true, running: false, startedBy: 'system', error: null, databases: [], objects: 0 });
        await new Promise((r) => setTimeout(r, o.runMs ?? 0));
        return entries[0]!;
      },
      list: async () => { if (o.unavailable) throw new BackupUnavailableError(); if (o.listThrows) throw new Error('list walked every file'); return entries; },
      lastStartedAt: async () => { if (o.unavailable) throw new BackupUnavailableError(); return entries[0] ? new Date(entries[0].startedAt) : null; },
      start: async () => ({ name: 'n' }),
      getSchedule: async () => { if (o.unavailable) throw new BackupUnavailableError(); return o.schedule ?? ON; },
      setSchedule: async (s) => s,
      open: async () => { throw new Error('no'); },
    };
    return { service, actors };
  }

  it('two ticks in the same minute start one run', async () => {
    vi.useFakeTimers({ now: new Date('2026-12-11T02:00:00Z') });
    const { service, actors } = fakeService({ runMs: 25 });
    const warn = vi.fn();
    const stop = watchBackups({ service, timezone: async () => undefined, intervalMs: 10, logger: { info() {}, warn, error() {} } as never });
    await vi.advanceTimersByTimeAsync(55);
    await stop();
    expect(actors).toEqual(['system:System']);
    expect(warn).not.toHaveBeenCalled();
  });

  it('the due check reads only the newest start time, never the full list', async () => {
    vi.useFakeTimers({ now: new Date('2026-12-11T02:00:00Z') });
    const { service, actors } = fakeService({ listThrows: true });
    const warn = vi.fn();
    const stop = watchBackups({ service, timezone: async () => undefined, intervalMs: 10, logger: { info() {}, warn, error() {} } as never });
    await vi.advanceTimersByTimeAsync(15);
    await stop();
    expect(actors).toEqual(['system:System']);
    expect(warn).not.toHaveBeenCalled();
  });

  it('stop does not wait for a backup in progress', async () => {
    vi.useFakeTimers({ now: new Date('2026-12-11T02:00:00Z') });
    const { service, actors } = fakeService({ runMs: 60 * 60_000 });
    const stop = watchBackups({ service, timezone: async () => undefined, intervalMs: 10, logger: { info() {}, warn() {}, error() {} } as never });
    await vi.advanceTimersByTimeAsync(5);
    expect(actors).toEqual(['system:System']);
    let stopped = false;
    void stop().then(() => { stopped = true; });
    await vi.advanceTimersByTimeAsync(1);
    expect(stopped).toBe(true);
  });

  it('a process with no backups volume never runs and never warns', async () => {
    vi.useFakeTimers({ now: new Date('2026-12-11T02:00:00Z') });
    const { service, actors } = fakeService({ unavailable: true });
    const warn = vi.fn();
    const stop = watchBackups({ service, timezone: async () => undefined, intervalMs: 10, logger: { info() {}, warn, error() {} } as never });
    await vi.advanceTimersByTimeAsync(35);
    await stop();
    expect(actors).toEqual([]);
    expect(warn).not.toHaveBeenCalled();
  });
});
