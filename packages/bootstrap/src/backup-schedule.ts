// The nightly backup (design 2026-12-11-openldr-backup). The api checks once a minute; OpenLDR runs
// the schedule, so a lab needs no cron or Task Scheduler entry.
import type { Logger } from '@openldr/core';
import type { AppContext } from './index';
import { labTimeZone } from './lab-identity';
import { BackupUnavailableError, type BackupSchedule, type BackupService } from './backups';

/** The local date (YYYY-MM-DD) and time (HH:MM) of `at` in `timezone`, or in UTC when it is unset or
 *  a zone this runtime does not know. */
function localParts(at: Date, timezone: string | undefined): { date: string; time: string } {
  let tz = timezone || 'UTC';
  let f: Intl.DateTimeFormat;
  try {
    f = new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
  } catch {
    tz = 'UTC';
    f = new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
  }
  const p = Object.fromEntries(f.formatToParts(at).map((x) => [x.type, x.value]));
  return { date: `${p.year}-${p.month}-${p.day}`, time: `${p.hour}:${p.minute}` };
}

/** Due when enabled, the local time has reached `time`, and no backup, complete or failed, started on
 *  the same local date. */
export function isBackupDue(s: BackupSchedule, now: Date, timezone: string | undefined, lastStartedAt: Date | null): boolean {
  if (!s.enabled) return false;
  const here = localParts(now, timezone);
  if (here.time < s.time) return false;
  return !lastStartedAt || localParts(lastStartedAt, timezone).date !== here.date;
}

/** Checks at once and every minute, never two at a time. Returns the stop, which does not wait for a
 *  run already going: a backup can take most of an hour, and a folder without COMPLETE is already a
 *  safe thing to leave behind. A process with no backups volume does nothing and says nothing. */
export function watchBackups(o: {
  service: BackupService;
  timezone: () => Promise<string | undefined>;
  now?: () => Date;
  intervalMs?: number;
  logger: Logger;
}): () => Promise<void> {
  const now = o.now ?? (() => new Date());
  let running: Promise<void> | null = null;
  let stopped = false;
  const check = async (): Promise<void> => {
    const schedule = await o.service.getSchedule();
    if (!schedule.enabled) return;
    const last = await o.service.lastStartedAt();
    if (!isBackupDue(schedule, now(), await o.timezone(), last)) return;
    const entry = await o.service.run({ actorType: 'system', actorId: null, actorName: 'System' });
    if (entry.complete) o.logger.info({ backup: entry.name }, 'nightly backup complete');
    else o.logger.warn({ backup: entry.name, error: entry.error }, 'nightly backup failed');
  };
  const tick = (): void => {
    if (running || stopped) return;
    running = check()
      .catch((err: unknown) => { if (!(err instanceof BackupUnavailableError)) o.logger.warn({ err }, 'nightly backup: could not check or run'); })
      .finally(() => { running = null; });
  };
  tick();
  const timer = setInterval(tick, o.intervalMs ?? 60_000);
  timer.unref?.();
  return async () => {
    stopped = true;
    clearInterval(timer);
  };
}

/** watchBackups against this install. apps/server/src/start.ts runs it once the server listens. */
export function startBackupWatch(ctx: AppContext): () => Promise<void> {
  return watchBackups({ service: ctx.backups, timezone: () => labTimeZone(ctx.labIdentity), logger: ctx.logger });
}
