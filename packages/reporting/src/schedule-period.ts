export type ScheduleFrequency = 'daily' | 'weekly' | 'monthly' | 'quarterly';

/** When a schedule runs: its cadence, plus a whole local hour (0 to 23) in a named IANA zone. */
export interface ScheduleTiming {
  frequency: ScheduleFrequency;
  dayOfWeek: number | null;
  dayOfMonth: number | null;
  runHour: number;
  timeZone: string;
}

const ZONE_NAME = /^[A-Za-z][A-Za-z0-9_+-]*(\/[A-Za-z0-9_+-]+)*$/;

/**
 * True for a named IANA zone such as `Africa/Maputo`, `UTC` or `Etc/GMT-3`. Offsets such as
 * `+03:00` are refused by the name pattern, because Intl accepts them as zones.
 */
export function isValidTimeZone(tz: string): boolean {
  if (!ZONE_NAME.test(tz)) return false;
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

interface LocalParts { y: number; m: number; d: number; h: number; min: number; dow: number }

const formatters = new Map<string, Intl.DateTimeFormat>();
function formatter(tz: string): Intl.DateTimeFormat {
  let f = formatters.get(tz);
  if (!f) {
    f = new Intl.DateTimeFormat('en-US', {
      timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', weekday: 'short',
    });
    formatters.set(tz, f);
  }
  return f;
}

const WEEKDAYS: Record<string, number> = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };

function localParts(at: Date, tz: string): LocalParts {
  const p: Record<string, string> = {};
  for (const part of formatter(tz).formatToParts(at)) p[part.type] = part.value;
  return { y: +p.year!, m: +p.month!, d: +p.day!, h: +p.hour!, min: +p.minute!, dow: WEEKDAYS[p.weekday!] ?? 0 };
}

/** Local wall-clock minutes of `at` in `tz`, as a UTC epoch value. */
function wallOf(at: Date, tz: string): number {
  const l = localParts(at, tz);
  return Date.UTC(l.y, l.m - 1, l.d, l.h, l.min);
}

/** Minutes the zone is ahead of UTC at `at`. */
function offsetMinutes(at: Date, tz: string): number {
  return Math.round((wallOf(at, tz) - Math.floor(at.getTime() / 60000) * 60000) / 60000);
}

/**
 * The instant at local `y-m-d h:00` in `tz`. On a repeated hour, the earlier one. When that local time
 * does not exist (a summer-time gap), the first instant whose local time is after it.
 */
function zonedInstant(y: number, m: number, d: number, h: number, tz: string): Date {
  const wall = Date.UTC(y, m - 1, d, h, 0);
  // The offsets in force around the target. One of them fits unless the time falls in a gap.
  const offsets = new Set([-14, 0, 14].map((hrs) => offsetMinutes(new Date(wall + hrs * 36e5), tz)));
  const fits = [...offsets].map((off) => wall - off * 60000).filter((t) => wallOf(new Date(t), tz) === wall);
  if (fits.length > 0) return new Date(Math.min(...fits));
  // A gap: step forward a minute at a time from before it, for at most 6 hours.
  let t = wall - Math.max(...offsets) * 60000;
  for (let i = 0; i < 360; i += 1, t += 60000) {
    if (wallOf(new Date(t), tz) >= wall) return new Date(t);
  }
  return new Date(wall - offsetMinutes(new Date(wall), tz) * 60000);
}

/** A local calendar date, normalised by UTC date arithmetic (so day 0 or month 13 roll over). */
function calendar(y: number, m: number, d: number): Date { return new Date(Date.UTC(y, m - 1, d)); }

/**
 * Next run in the next period after `from`, at the schedule's local hour in its zone: daily is the next
 * local day, weekly the next chosen weekday at least a day ahead, monthly the chosen day next month
 * (capped at 28), quarterly the first day of the next quarter. With hour 6 and UTC this gives exactly
 * the instants of the old 06:00 UTC rule.
 */
export function nextRunAt(timing: ScheduleTiming, from: Date): Date {
  const { frequency, dayOfWeek, dayOfMonth, runHour, timeZone } = timing;
  const l = localParts(from, timeZone);
  let date: Date;
  switch (frequency) {
    case 'daily':
      date = calendar(l.y, l.m, l.d + 1);
      break;
    case 'weekly': {
      const target = dayOfWeek ?? 1; // 0=Sun..6=Sat, default Monday
      const daysUntil = ((target - l.dow) + 7) % 7 || 7;
      date = calendar(l.y, l.m, l.d + daysUntil);
      break;
    }
    case 'monthly':
      date = calendar(l.y, l.m + 1, Math.min(dayOfMonth ?? 1, 28));
      break;
    case 'quarterly': {
      const q = Math.floor((l.m - 1) / 3);
      date = calendar(l.y, (q + 1) * 3 + 1, 1);
      break;
    }
  }
  return zonedInstant(date.getUTCFullYear(), date.getUTCMonth() + 1, date.getUTCDate(), runHour, timeZone);
}

const endOfDay = (d: Date) => new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), 23, 59, 59, 999));

/**
 * The just-completed period a run at `at` covers, in local calendar dates of `timeZone`. The dates are
 * returned as UTC midnight and UTC 23:59:59.999 of those local dates, so `toISOString().slice(0, 10)`
 * gives the local date. Never convert them back through the zone.
 */
export function periodFor(frequency: ScheduleFrequency, at: Date, timeZone: string): { start: Date; end: Date } {
  const l = localParts(at, timeZone);
  switch (frequency) {
    case 'daily': {
      const prev = calendar(l.y, l.m, l.d - 1);
      return { start: prev, end: endOfDay(prev) };
    }
    case 'weekly':
      return { start: calendar(l.y, l.m, l.d - 7), end: endOfDay(calendar(l.y, l.m, l.d - 1)) };
    case 'monthly':
      return { start: calendar(l.y, l.m - 1, 1), end: endOfDay(calendar(l.y, l.m, 0)) };
    case 'quarterly': {
      const prevQStartMonth = Math.floor((l.m - 1) / 3) * 3 - 3; // 0-based, may be negative
      return { start: calendar(l.y, prevQStartMonth + 1, 1), end: endOfDay(calendar(l.y, prevQStartMonth + 4, 0)) };
    }
  }
}

/** `YYYY-MM-DD HH:mm` of `at` in `timeZone`. */
export function formatInZone(at: Date, timeZone: string): string {
  const l = localParts(at, timeZone);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${l.y}-${p(l.m)}-${p(l.d)} ${p(l.h)}:${p(l.min)}`;
}
