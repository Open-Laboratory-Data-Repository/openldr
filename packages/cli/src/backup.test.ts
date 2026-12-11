import { beforeEach, describe, expect, it, vi } from 'vitest';
import { mkdtempSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Readable } from 'node:stream';

const mocks = vi.hoisted(() => ({
  service: { run: vi.fn(), list: vi.fn(), getSchedule: vi.fn(), setSchedule: vi.fn(), open: vi.fn() },
  close: vi.fn(),
  createAppContext: vi.fn(),
  servedCaller: vi.fn(async (): Promise<unknown> => 'local'),
  tz: vi.fn(async (): Promise<string | undefined> => 'Africa/Dar_es_Salaam'),
}));

vi.mock('@openldr/config', () => ({ loadConfig: vi.fn(() => ({ config: true })) }));
vi.mock('./served-caller', () => ({ servedCaller: mocks.servedCaller }));
vi.mock('@openldr/bootstrap', async () => {
  const actual = await vi.importActual<typeof import('@openldr/bootstrap')>('@openldr/bootstrap');
  return { ...actual, createAppContext: mocks.createAppContext, labTimeZone: mocks.tz };
});

import { BackupBusyError, BackupRuleError, type BackupEntry } from '@openldr/bootstrap';
import { runBackupExport, runBackupList, runBackupNow, runBackupSchedule } from './backup';

let out: string[];
let err: string[];
const good: BackupEntry = { name: '2026-12-11-020005', startedAt: '2026-12-11T02:00:05.000Z', sizeBytes: 5 * 1024 * 1024, complete: true, running: false, startedBy: 'cuadmin', error: null, databases: ['openldr', 'openldr_target'], objects: 3 };
const bad: BackupEntry = { ...good, name: '2026-12-10-020000', sizeBytes: 2048, complete: false, startedBy: 'System', error: 'the openldr_target database is missing' };

beforeEach(() => {
  vi.clearAllMocks();
  mocks.createAppContext.mockResolvedValue({ backups: mocks.service, labIdentity: {}, close: mocks.close });
  mocks.tz.mockResolvedValue('Africa/Dar_es_Salaam');
  mocks.servedCaller.mockResolvedValue('local');
  out = [];
  err = [];
  vi.spyOn(process.stdout, 'write').mockImplementation((s) => { out.push(String(s)); return true; });
  vi.spyOn(process.stderr, 'write').mockImplementation((s) => { err.push(String(s)); return true; });
});

describe('openldr backup', () => {
  it('now prints the name and size of a complete backup, as cliActor', async () => {
    mocks.service.run.mockResolvedValue(good);
    expect(await runBackupNow({ json: false })).toBe(0);
    expect(out.join('')).toBe('backup 2026-12-11-020005 complete, 5.0 MB\n');
    expect(mocks.service.run.mock.calls[0]![0]).toMatchObject({ actorType: 'cli' });
    expect(mocks.close).toHaveBeenCalled();
  });

  it('now prints the error and exits 1 when the run failed', async () => {
    mocks.service.run.mockResolvedValue(bad);
    expect(await runBackupNow({ json: false })).toBe(1);
    expect(err.join('')).toBe('backup failed: the openldr_target database is missing\n');
  });

  it('now gives the entry as JSON, and exit 1 when it failed', async () => {
    mocks.service.run.mockResolvedValue(bad);
    expect(await runBackupNow({ json: true })).toBe(1);
    expect(JSON.parse(out.join(''))).toEqual(bad);
  });

  it('now says a backup is already running and exits 1', async () => {
    mocks.service.run.mockRejectedValue(new BackupBusyError());
    expect(await runBackupNow({ json: false })).toBe(1);
    expect(err.join('')).toBe('backup failed: a backup is already running\n');
  });

  it('a served caller without backups.manage is refused before anything runs', async () => {
    mocks.servedCaller.mockResolvedValue({ capabilities: ['settings.view'] });
    expect(await runBackupNow({ json: false })).toBe(1);
    expect(err.join('')).toBe('backup failed: this needs backups.manage\n');
    expect(mocks.service.run).not.toHaveBeenCalled();
  });

  it('list prints NAME SIZE STATUS STARTED BY with failed rows saying why', async () => {
    mocks.service.list.mockResolvedValue([good, bad]);
    expect(await runBackupList({ json: false })).toBe(0);
    const lines = out.join('').trimEnd().split('\n');
    expect(lines[0]).toMatch(/^NAME\s+SIZE\s+STATUS\s+STARTED BY$/);
    expect(lines[1]).toMatch(/^2026-12-11-020005\s+5\.0 MB\s+complete\s+cuadmin$/);
    expect(lines[2]).toMatch(/^2026-12-10-020000\s+2\.0 KB\s+failed: the openldr_target database is missing\s+System$/);
  });

  it('list shows a run in progress as running, not failed', async () => {
    mocks.service.list.mockResolvedValue([{ ...good, complete: false, running: true }]);
    expect(await runBackupList({ json: false })).toBe(0);
    expect(out.join('').trimEnd().split('\n')[1]).toMatch(/^2026-12-11-020005\s+5\.0 MB\s+running\s+cuadmin$/);
  });

  it('list says when there are no backups', async () => {
    mocks.service.list.mockResolvedValue([]);
    expect(await runBackupList({ json: false })).toBe(0);
    expect(out.join('')).toBe('no backups yet\n');
  });

  it('list --json gives the entries', async () => {
    mocks.service.list.mockResolvedValue([good]);
    expect(await runBackupList({ json: true })).toBe(0);
    expect(JSON.parse(out.join(''))).toEqual([good]);
  });

  it('schedule with no flags prints it with the lab time zone', async () => {
    mocks.service.getSchedule.mockResolvedValue({ enabled: true, time: '02:00', keepDays: 14 });
    expect(await runBackupSchedule({ json: false })).toBe(0);
    expect(out.join('')).toBe('on at 02:00 (Africa/Dar_es_Salaam), keep 14 days\n');
    expect(mocks.service.setSchedule).not.toHaveBeenCalled();
  });

  it('schedule says UTC when no lab time zone is set', async () => {
    mocks.tz.mockResolvedValue(undefined);
    mocks.service.getSchedule.mockResolvedValue({ enabled: true, time: '02:00', keepDays: 14 });
    expect(await runBackupSchedule({ json: false })).toBe(0);
    expect(out.join('')).toBe('on at 02:00 (UTC, no lab time zone set), keep 14 days\n');
  });

  it('schedule prints off when it is off', async () => {
    mocks.service.getSchedule.mockResolvedValue({ enabled: false, time: '02:00', keepDays: 14 });
    expect(await runBackupSchedule({ json: false })).toBe(0);
    expect(out.join('')).toBe('off\n');
  });

  it('schedule --on --time --keep-days changes only what was given', async () => {
    mocks.service.getSchedule.mockResolvedValue({ enabled: false, time: '02:00', keepDays: 14 });
    mocks.service.setSchedule.mockImplementation(async (s) => s);
    expect(await runBackupSchedule({ on: true, time: '03:30', keepDays: '7', json: false })).toBe(0);
    expect(mocks.service.setSchedule.mock.calls[0]![0]).toEqual({ enabled: true, time: '03:30', keepDays: 7 });
    expect(mocks.service.setSchedule.mock.calls[0]![1]).toMatchObject({ actorType: 'cli' });
    expect(out.join('')).toBe('on at 03:30 (Africa/Dar_es_Salaam), keep 7 days\n');
  });

  it('schedule --json gives the schedule and the time zone', async () => {
    mocks.service.getSchedule.mockResolvedValue({ enabled: true, time: '02:00', keepDays: 14 });
    expect(await runBackupSchedule({ json: true })).toBe(0);
    expect(JSON.parse(out.join(''))).toEqual({ enabled: true, time: '02:00', keepDays: 14, timezone: 'Africa/Dar_es_Salaam' });
  });

  it('schedule refuses --on with --off before opening the app', async () => {
    expect(await runBackupSchedule({ on: true, off: true, json: false })).toBe(1);
    expect(err.join('')).toBe('backup schedule failed: give --on or --off, not both\n');
    expect(mocks.createAppContext).not.toHaveBeenCalled();
  });

  it('schedule passes the service rule error on', async () => {
    mocks.service.getSchedule.mockResolvedValue({ enabled: false, time: '02:00', keepDays: 14 });
    mocks.service.setSchedule.mockRejectedValue(new BackupRuleError('keep days must be a whole number from 1 to 365'));
    expect(await runBackupSchedule({ keepDays: '0', json: false })).toBe(1);
    expect(err.join('')).toBe('backup schedule failed: keep days must be a whole number from 1 to 365\n');
  });

  it('export writes the tar, mode 600, and warns that it holds the keys', async () => {
    mocks.service.open.mockResolvedValue(Readable.from([Buffer.alloc(3000, 1)]));
    const outFile = join(mkdtempSync(join(tmpdir(), 'bk-cli-')), 'b.tar');
    expect(await runBackupExport('2026-12-11-020005', { out: outFile, json: false })).toBe(0);
    expect(readFileSync(outFile).length).toBe(3000);
    expect(statSync(outFile).mode & 0o777).toBe(0o600);
    expect(out.join('')).toBe(`wrote ${outFile} (2.9 KB). It holds the install's keys: keep it private.\n`);
  });

  it('export over an existing readable file makes it mode 600', async () => {
    mocks.service.open.mockResolvedValue(Readable.from([Buffer.alloc(10, 1)]));
    const outFile = join(mkdtempSync(join(tmpdir(), 'bk-cli-')), 'b.tar');
    writeFileSync(outFile, 'old', { mode: 0o644 });
    expect(await runBackupExport('2026-12-11-020005', { out: outFile, json: false })).toBe(0);
    expect(statSync(outFile).mode & 0o777).toBe(0o600);
  });
});
