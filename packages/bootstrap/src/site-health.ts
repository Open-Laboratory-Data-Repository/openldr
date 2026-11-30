import { parseSiteReport, type SiteReport, type SiteReportDirection } from '@openldr/sync';
// Type-only: index.ts re-exports this module, so a value import of AppContext would make a cycle.
import type { AppContext } from './index';

// Central management slice 1: what IT at central sees about each enrolled site. One function for
// the Fastify route, the CLI and (through the route) Studio, so all three agree.

export type SiteHealth = 'ok' | 'warning' | 'not-heard-from' | 'never';

export interface SiteHealthRow {
  siteId: string;
  name: string | null;
  status: string;
  health: SiteHealth;
  /** When central received the latest report, on central's clock (ISO), or null. */
  receivedAt: string | null;
  /** Null when the site never reported, or when its stored report no longer parses. */
  report: SiteReport | null;
}

/** A site is "not heard from" after this many of its own sync intervals with no report. */
export const NOT_HEARD_FROM_INTERVALS = 3;

// The digits past the millisecond, as nanoseconds (0 to 999999). The wire allows up to nine
// fractional digits, and Date.parse drops all but three.
const subMillisecond = (iso: string): number => {
  const m = /\.(\d+)/.exec(iso);
  return m ? Number(m[1].slice(3, 9).padEnd(6, '0')) : 0;
};

/** Negative, zero or positive as instant a is before, at or after instant b. Zones are honoured. */
const compareInstants = (a: string, b: string): number =>
  Date.parse(a) - Date.parse(b) || subMillisecond(a) - subMillisecond(b);

const failedLast = (d: SiteReportDirection | null): boolean => {
  if (!d || d.lastErrorAt === null) return false;
  // Only a cycle that FINISHED after the error clears it: a success (records moved) or a cycle that
  // completed without failing (lastOkAt). A retry that has only started does not.
  if (d.lastSuccessAt !== null && compareInstants(d.lastErrorAt, d.lastSuccessAt) <= 0) return false;
  if (d.lastOkAt !== null && compareInstants(d.lastErrorAt, d.lastOkAt) < 0) return false;
  return true;
};

/** Pure. Staleness uses central's receive time, never the site's own reportedAt: a site's clock
 *  may be wrong. Rules in order: no report, not heard from, a problem, otherwise ok. */
export function siteHealth(report: SiteReport | null, receivedAt: Date | null, now: Date): SiteHealth {
  if (!report || !receivedAt) return 'never';
  const limitMs = NOT_HEARD_FROM_INTERVALS * report.intervalMinutes * 60_000;
  if (now.getTime() - receivedAt.getTime() > limitMs) return 'not-heard-from';
  const s = report.sync;
  if (failedLast(s.push) || failedLast(s.pull) || s.quarantined > 0 || s.divergences > 0) return 'warning';
  return 'ok';
}

/** Every enrolled site with its latest report and health. A report from a site that is no longer
 *  in the registry is left out. */
export async function listSiteHealth(ctx: AppContext, now: Date = new Date()): Promise<SiteHealthRow[]> {
  const [sites, reports] = await Promise.all([ctx.syncSites.list(), ctx.syncSiteReports.list()]);
  const bySite = new Map(reports.map((r) => [r.siteId, r]));
  return sites.map((s) => {
    const stored = bySite.get(s.siteId);
    const report = stored ? parseSiteReport(stored.report) : null;
    return {
      siteId: s.siteId,
      name: s.name,
      status: s.status,
      health: siteHealth(report, stored?.receivedAt ?? null, now),
      receivedAt: stored ? stored.receivedAt.toISOString() : null,
      report,
    };
  });
}

/** One enrolled site, or undefined when no site has that id. */
export async function getSiteHealth(ctx: AppContext, siteId: string, now: Date = new Date()): Promise<SiteHealthRow | undefined> {
  return (await listSiteHealth(ctx, now)).find((r) => r.siteId === siteId);
}
