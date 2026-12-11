import { createWriteStream } from 'node:fs';
import { chmod } from 'node:fs/promises';
import { pipeline } from 'node:stream/promises';
import { loadConfig } from '@openldr/config';
import {
  createAppContext, labTimeZone, BackupBusyError, BackupNotFoundError, BackupRefusedError, BackupRuleError, BackupUnavailableError,
  type BackupSchedule,
} from '@openldr/bootstrap';
import { cliActor } from './cli-actor';
import { redactError } from './redact-error';
import { servedCaller } from './served-caller';

/**
 * `openldr backup now | list | schedule | export` (design 2026-12-11-openldr-backup). Each calls the
 * same service as Settings > Backups, inside the api, so it reaches the backups volume. A served
 * caller needs backups.manage. The audit actor is cliActor().
 */

type AppCtx = Awaited<ReturnType<typeof createAppContext>>;
const KEY = 'backups.manage';

function failer(label: string, json: boolean) {
  return (msg: string): number => {
    if (json) process.stdout.write(JSON.stringify({ error: msg }) + '\n');
    else process.stderr.write(`${label} failed: ${msg}\n`);
    return 1;
  };
}

/** The service's own refusals, said as they are. Read when an error comes, not at load: other
 *  command tests mock bootstrap without these. */
const known = (e: unknown): boolean =>
  [BackupBusyError, BackupRefusedError, BackupRuleError, BackupNotFoundError, BackupUnavailableError].some((k) => e instanceof k);

async function withService(label: string, json: boolean, body: (ctx: AppCtx, fail: (msg: string) => number) => Promise<number>): Promise<number> {
  const fail = failer(label, json);
  let ctx: AppCtx | undefined;
  try {
    ctx = await createAppContext(loadConfig());
    const caller = await servedCaller(ctx);
    if (caller !== 'local' && !caller?.capabilities.includes(KEY)) return fail(`this needs ${KEY}`);
    return await body(ctx, fail);
  } catch (e) {
    if (known(e)) return fail((e as Error).message);
    return fail(redactError(e));
  } finally {
    await ctx?.close();
  }
}

/** 5242880 -> "5.0 MB". */
export function humanSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  const units = ['KB', 'MB', 'GB', 'TB'];
  let v = bytes / 1024;
  let i = 0;
  while (v >= 1024 && i < units.length - 1) { v /= 1024; i++; }
  return `${v.toFixed(1)} ${units[i]}`;
}

function describeSchedule(s: BackupSchedule, tz: string | undefined): string {
  if (!s.enabled) return 'off';
  return `on at ${s.time} (${tz ?? 'UTC, no lab time zone set'}), keep ${s.keepDays} days`;
}

export async function runBackupNow(opts: { json: boolean }): Promise<number> {
  return withService('backup', opts.json, async (ctx, fail) => {
    const e = await ctx.backups.run(cliActor());
    if (opts.json) { process.stdout.write(JSON.stringify(e, null, 2) + '\n'); return e.complete ? 0 : 1; }
    if (!e.complete) return fail(e.error ?? 'the run did not finish');
    process.stdout.write(`backup ${e.name} complete, ${humanSize(e.sizeBytes)}\n`);
    return 0;
  });
}

export async function runBackupList(opts: { json: boolean }): Promise<number> {
  return withService('backup list', opts.json, async (ctx) => {
    const entries = await ctx.backups.list();
    if (opts.json) { process.stdout.write(JSON.stringify(entries, null, 2) + '\n'); return 0; }
    if (entries.length === 0) { process.stdout.write('no backups yet\n'); return 0; }
    const rows = [['NAME', 'SIZE', 'STATUS', 'STARTED BY'], ...entries.map((e) => [e.name, humanSize(e.sizeBytes), e.complete ? 'complete' : e.running ? 'running' : `failed: ${e.error ?? 'unknown'}`, e.startedBy])];
    const widths = [0, 1, 2].map((c) => Math.max(...rows.map((r) => r[c]!.length)));
    for (const r of rows) process.stdout.write(`${r.slice(0, 3).map((v, c) => v.padEnd(widths[c]!)).join('  ')}  ${r[3]}\n`);
    return 0;
  });
}

export interface BackupScheduleOpts { on?: boolean; off?: boolean; time?: string; keepDays?: string; json: boolean }

export async function runBackupSchedule(opts: BackupScheduleOpts): Promise<number> {
  if (opts.on && opts.off) return failer('backup schedule', opts.json)('give --on or --off, not both');
  return withService('backup schedule', opts.json, async (ctx) => {
    let s = await ctx.backups.getSchedule();
    const changing = opts.on || opts.off || opts.time !== undefined || opts.keepDays !== undefined;
    if (changing) {
      s = await ctx.backups.setSchedule({
        enabled: opts.on ? true : opts.off ? false : s.enabled,
        time: opts.time ?? s.time,
        keepDays: opts.keepDays !== undefined ? Number(opts.keepDays) : s.keepDays,
      }, cliActor());
    }
    const tz = await labTimeZone(ctx.labIdentity);
    if (opts.json) process.stdout.write(JSON.stringify({ ...s, timezone: tz ?? null }, null, 2) + '\n');
    else process.stdout.write(describeSchedule(s, tz) + '\n');
    return 0;
  });
}

export async function runBackupExport(name: string, opts: { out: string; json: boolean }): Promise<number> {
  return withService('backup export', opts.json, async (ctx) => {
    const tar = await ctx.backups.open(name, cliActor());
    let size = 0;
    tar.on('data', (c: Buffer) => { size += c.length; });
    await pipeline(tar, createWriteStream(opts.out, { mode: 0o600 }));
    // mode applies only to a new file; an existing one keeps its old mode unless set here.
    await chmod(opts.out, 0o600);
    if (opts.json) process.stdout.write(JSON.stringify({ out: opts.out, sizeBytes: size }) + '\n');
    else process.stdout.write(`wrote ${opts.out} (${humanSize(size)}). It holds the install's keys: keep it private.\n`);
    return 0;
  });
}
