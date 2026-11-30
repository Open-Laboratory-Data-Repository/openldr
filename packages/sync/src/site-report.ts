// Central management slice 1: what a site tells central about itself on each sync call.
// The site posts it to POST /api/sync/report. It crosses a trust boundary, so central parses it
// with parseSiteReport and stores only what parses. Unknown keys drop, so a newer site can add a
// field without an older central refusing the whole report.

export type InstallKind = 'desktop' | 'launcher' | 'server';

export interface SiteReportDirection {
  lastSuccessAt: string | null;
  lastErrorAt: string | null;
  lastError: string | null;
  /** When this direction last started a cycle. A quiet cycle that works records no success (only
   *  moved records do), so an error older than this attempt is not the latest outcome. Missing on
   *  the wire reads as null. */
  lastAttemptAt: string | null;
}

export interface SiteReportBundle {
  id: string;
  version: string;
  type: 'plugin' | 'content-pack' | 'form-template';
  /** 'enabled' | 'disabled' for a plugin, or a content pack's install status. */
  status: string;
}

export interface SiteReport {
  /** ISO time on the site's clock. Shown only. Central judges staleness by its own receive time. */
  reportedAt: string;
  version: string;
  installKind: InstallKind;
  /** The site's sync interval, 1 to 1440 minutes. */
  intervalMinutes: number;
  bundles: SiteReportBundle[];
  sync: {
    mode: 'push' | 'pull' | 'bidirectional';
    push: SiteReportDirection | null;
    pull: SiteReportDirection | null;
    pendingPush: number;
    oldestPendingAt: string | null;
    quarantined: number;
    divergences: number;
  };
  /** Null when the site has no local data folder. */
  diskFreeBytes: number | null;
}

export const SITE_REPORT_MAX_BUNDLES = 500;
export const SITE_REPORT_MAX_BYTES = 262_144;

const SHORT = 200;
const LONG = 2000;
const INSTALL_KINDS: readonly InstallKind[] = ['desktop', 'launcher', 'server'];
const BUNDLE_TYPES: readonly SiteReportBundle['type'][] = ['plugin', 'content-pack', 'form-template'];
const MODES: readonly SiteReport['sync']['mode'][] = ['push', 'pull', 'bidirectional'];

/** Thrown inside the parser only. parseSiteReport turns it into null. */
class Bad extends Error {}

const obj = (v: unknown): Record<string, unknown> => {
  if (typeof v !== 'object' || v === null || Array.isArray(v)) throw new Bad();
  return v as Record<string, unknown>;
};
const str = (v: unknown, max: number): string => {
  if (typeof v !== 'string' || v.length === 0 || v.length > max) throw new Bad();
  return v;
};
// ISO 8601 date and time with a zone: Z or +hh:mm. Date.parse alone is too loose: it takes "0",
// "11/30/2026" and rolls 30 February over to 2 March.
const ISO = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(\.\d{1,9})?(Z|[+-](\d{2}):(\d{2}))$/;
const date = (v: unknown): string => {
  const s = str(v, SHORT);
  const m = ISO.exec(s);
  if (!m) throw new Bad();
  const [y, mo, d, h, mi, se] = m.slice(1, 7).map(Number) as [number, number, number, number, number, number];
  // A real calendar day: build it in UTC and check nothing rolled over.
  const day = new Date(Date.UTC(y, mo - 1, d));
  if (day.getUTCFullYear() !== y || day.getUTCMonth() !== mo - 1 || day.getUTCDate() !== d) throw new Bad();
  if (h > 23 || mi > 59 || se > 59) throw new Bad();
  if (m[9] !== undefined && (Number(m[9]) > 23 || Number(m[10]) > 59)) throw new Bad();
  return s;
};
const nullable = <T>(v: unknown, read: (x: unknown) => T): T | null => (v === null ? null : read(v));
const count = (v: unknown): number => {
  if (typeof v !== 'number' || !Number.isSafeInteger(v) || v < 0) throw new Bad();
  return v;
};
const oneOf = <T extends string>(v: unknown, allowed: readonly T[]): T => {
  if (typeof v !== 'string' || !allowed.includes(v as T)) throw new Bad();
  return v as T;
};

const direction = (v: unknown): SiteReportDirection => {
  const d = obj(v);
  return {
    lastSuccessAt: nullable(d.lastSuccessAt, date),
    lastErrorAt: nullable(d.lastErrorAt, date),
    lastError: nullable(d.lastError, (x) => str(x, LONG)),
    lastAttemptAt: d.lastAttemptAt === undefined ? null : nullable(d.lastAttemptAt, date),
  };
};

const bundle = (v: unknown): SiteReportBundle => {
  const b = obj(v);
  return {
    id: str(b.id, SHORT),
    version: str(b.version, SHORT),
    type: oneOf(b.type, BUNDLE_TYPES),
    status: str(b.status, SHORT),
  };
};

/** Parse a report that arrived over the network. Returns null on any bad field. Never throws. */
export function parseSiteReport(raw: unknown): SiteReport | null {
  try {
    const r = obj(raw);
    const interval = r.intervalMinutes;
    if (typeof interval !== 'number' || !Number.isInteger(interval) || interval < 1 || interval > 1440) throw new Bad();
    if (!Array.isArray(r.bundles) || r.bundles.length > SITE_REPORT_MAX_BUNDLES) throw new Bad();
    const s = obj(r.sync);
    return {
      reportedAt: date(r.reportedAt),
      version: str(r.version, SHORT),
      installKind: oneOf(r.installKind, INSTALL_KINDS),
      intervalMinutes: interval,
      bundles: r.bundles.map(bundle),
      sync: {
        mode: oneOf(s.mode, MODES),
        push: nullable(s.push, direction),
        pull: nullable(s.pull, direction),
        pendingPush: count(s.pendingPush),
        oldestPendingAt: nullable(s.oldestPendingAt, date),
        quarantined: count(s.quarantined),
        divergences: count(s.divergences),
      },
      diskFreeBytes: nullable(r.diskFreeBytes, count),
    };
  } catch (e) {
    if (e instanceof Bad) return null;
    throw e;
  }
}
