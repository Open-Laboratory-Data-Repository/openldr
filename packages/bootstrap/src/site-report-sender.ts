import type { Logger } from '@openldr/core';
import {
  SITE_REPORT_MAX_BUNDLES,
  SITE_REPORT_MAX_BYTES,
  type CycleResult,
  type InstallKind,
  type SiteReport,
  type SiteReportBundle,
  type SiteReportDirection,
} from '@openldr/sync';
import type { SyncStatus } from './sync-handle';

// Central management slice 1, site side: build the report and send it to central on the sync
// timer. A report is a nice-to-have next to sync, so nothing here may fail or slow a sync cycle:
// every source failure becomes an empty value, and every send failure becomes a log line.

export interface SiteReportSources {
  version: string;
  installKind: InstallKind;
  intervalMinutes: number;
  /** The configured sync mode. Sent even when the sync state cannot be read. */
  mode: SiteReport['sync']['mode'];
  listBundles(): Promise<SiteReportBundle[]>;
  syncState(): Promise<SiteReport['sync']>;
  /** Free bytes where the data folder is, or null when the site has no local data folder. */
  diskFreeBytes(): Promise<number | null>;
  now(): Date;
}

// The parser's limits (packages/sync/src/site-report.ts). Clipping here means a long sync error
// or a long plugin id can never make central refuse the whole report.
const SHORT = 200;
const LONG = 2000;
const clip = (s: string, max: number): string => (s.length > max ? s.slice(0, max) : s);
const clipDir = (d: SiteReportDirection | null): SiteReportDirection | null =>
  d ? { ...d, lastError: d.lastError === null ? null : clip(d.lastError, LONG) } : null;

const emptySync = (mode: SiteReport['sync']['mode']): SiteReport['sync'] => ({
  mode, push: null, pull: null, pendingPush: 0, oldestPendingAt: null, quarantined: 0, divergences: 0,
});

// Central refuses a body over SITE_REPORT_MAX_BYTES. Aim a little under it, so the JSON the fetch
// sends always fits. Clipping each string is not enough: 500 long ids still add up.
const BODY_BUDGET = SITE_REPORT_MAX_BYTES - 4096;
const bodyBytes = (r: SiteReport): number => Buffer.byteLength(JSON.stringify(r), 'utf8');

/** Drop bundles from the end until the JSON fits. The health fields are never dropped. */
function fitBody(r: SiteReport, logger: Logger): SiteReport {
  if (bodyBytes(r) <= BODY_BUDGET) return r;
  // The largest count that fits, found by halving.
  let lo = 0;
  let hi = r.bundles.length;
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    if (bodyBytes({ ...r, bundles: r.bundles.slice(0, mid) }) <= BODY_BUDGET) lo = mid;
    else hi = mid - 1;
  }
  logger.warn({ kept: lo, of: r.bundles.length }, 'site report: too large; sending only the first bundles');
  return { ...r, bundles: r.bundles.slice(0, lo) };
}

async function orEmpty<T>(what: string, read: () => Promise<T>, empty: T, logger: Logger): Promise<T> {
  try {
    return await read();
  } catch (err) {
    logger.warn({ err: (err as Error).message, what }, 'site report: could not read a field; sending it empty');
    return empty;
  }
}

/** Build one report. Never throws on a source failure: that field is sent empty. */
export async function buildSiteReport(src: SiteReportSources, logger: Logger): Promise<SiteReport> {
  const [bundles, sync, diskFreeBytes] = await Promise.all([
    orEmpty('bundles', () => src.listBundles(), [] as SiteReportBundle[], logger),
    orEmpty('sync', () => src.syncState(), emptySync(src.mode), logger),
    orEmpty('disk', () => src.diskFreeBytes(), null as number | null, logger),
  ]);
  return fitBody({
    reportedAt: src.now().toISOString(),
    version: clip(src.version, SHORT),
    installKind: src.installKind,
    intervalMinutes: src.intervalMinutes,
    bundles: bundles.slice(0, SITE_REPORT_MAX_BUNDLES).map((b) => ({
      id: clip(b.id, SHORT),
      version: clip(b.version, SHORT),
      type: b.type,
      status: clip(b.status, SHORT),
    })),
    sync: { ...sync, push: clipDir(sync.push), pull: clipDir(sync.pull) },
    diskFreeBytes: diskFreeBytes === null ? null : Math.max(0, Math.floor(diskFreeBytes)),
  }, logger);
}

/** What the sources read from. Narrow shapes, so tests can pass plain objects. */
export interface SiteReportSourceDeps {
  version: string;
  installKind: InstallKind;
  intervalMinutes: number;
  mode: SiteReport['sync']['mode'];
  logger: Logger;
  plugins: { list(): Promise<{ id: string; version: string; active: boolean; enabled: boolean }[]> };
  forms: { list(): Promise<{ artifactId: string; version: string }[]> };
  packs: { list(): Promise<{ artifactId: string; version: string; status: string }[]> };
  sync: {
    status(): Promise<SyncStatus>;
    listQuarantine(): Promise<{ status: string }[]>;
    listDivergences(): Promise<unknown[]>;
  };
  /** The earliest change_log time above the push cursor, or null. */
  oldestPending(): Promise<Date | null>;
  diskFree(): Promise<number | null>;
  now(): Date;
}

const toDir = (d: SyncStatus['push']): SiteReportDirection | null =>
  d ? { lastSuccessAt: d.lastSuccessAt, lastErrorAt: d.lastErrorAt, lastError: d.lastError, lastAttemptAt: d.lastAttemptAt } : null;

export function siteReportSourcesFrom(deps: SiteReportSourceDeps): SiteReportSources {
  return {
    version: deps.version,
    installKind: deps.installKind,
    intervalMinutes: deps.intervalMinutes,
    mode: deps.mode,
    async listBundles() {
      const [plugins, forms, packs] = await Promise.all([deps.plugins.list(), deps.forms.list(), deps.packs.list()]);
      return [
        // Only the active version of a plugin is the one that runs.
        ...plugins.filter((p) => p.active).map((p): SiteReportBundle => ({
          id: p.id, version: p.version, type: 'plugin', status: p.enabled ? 'enabled' : 'disabled',
        })),
        ...forms.map((f): SiteReportBundle => ({ id: f.artifactId, version: f.version, type: 'form-template', status: 'installed' })),
        ...packs.map((p): SiteReportBundle => ({ id: p.artifactId, version: p.version, type: 'content-pack', status: p.status })),
      ];
    },
    async syncState() {
      // Each read stands alone: one that fails is sent empty, and never hides what the others found.
      const [status, quarantine, divergences] = await Promise.all([
        orEmpty('sync status', () => deps.sync.status(), null, deps.logger),
        orEmpty('quarantine', () => deps.sync.listQuarantine(), [] as { status: string }[], deps.logger),
        orEmpty('divergences', () => deps.sync.listDivergences(), [] as unknown[], deps.logger),
      ]);
      const pendingPush = status?.pendingPush ?? 0;
      const oldest = pendingPush > 0 ? await orEmpty('oldest pending', () => deps.oldestPending(), null, deps.logger) : null;
      return {
        mode: status?.mode ?? deps.mode,
        push: toDir(status?.push ?? null),
        pull: toDir(status?.pull ?? null),
        pendingPush,
        oldestPendingAt: oldest ? oldest.toISOString() : null,
        // 'holding' rows are still being retried; only a quarantined one needs a person.
        quarantined: quarantine.filter((q) => q.status === 'quarantined').length,
        divergences: divergences.length,
      };
    },
    diskFreeBytes: () => deps.diskFree(),
    now: deps.now,
  };
}

export interface SiteReportRunnerDeps {
  build: () => Promise<SiteReport>;
  /** Throws on a non-2xx answer, with the HTTP status on the error as `status`. */
  post: (report: SiteReport, token: string) => Promise<void>;
  getToken: () => Promise<string>;
  logger: Logger;
}

/** One report per cycle. Always answers 'drained', so the drain loop never repeats it in a tick. */
export function createSiteReportRunner(deps: SiteReportRunnerDeps): { runCycle(): Promise<CycleResult> } {
  let olderCentralLogged = false;
  const done: CycleResult = { outcome: 'drained', applied: 0 };
  return {
    async runCycle() {
      try {
        const report = await deps.build();
        const token = await deps.getToken();
        await deps.post(report, token);
      } catch (err) {
        const status = (err as { status?: unknown }).status;
        if (status === 404) {
          // A central older than this site has no report route. Say so once, quietly.
          if (!olderCentralLogged) deps.logger.debug({}, 'site report: central has no report route (older central); skipping');
          olderCentralLogged = true;
        } else {
          deps.logger.warn({ err: (err as Error).message }, 'site report: not sent; will try at the next cycle');
        }
      }
      return done;
    },
  };
}

/** The report worker belongs to the long-running server. A CLI command that starts sync in its own
 *  process (its status reads it) must not send a report: its liveness is empty, and the report
 *  would overwrite the server's on central. */
export function siteReportBuilderFor<B>(startSyncWorkers: boolean | undefined, build: B): B | undefined {
  return startSyncWorkers ? build : undefined;
}
