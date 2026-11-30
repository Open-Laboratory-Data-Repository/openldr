import type { Logger } from '@openldr/core';
import {
  SITE_REPORT_MAX_BUNDLES,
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

const EMPTY_SYNC: SiteReport['sync'] = {
  mode: 'bidirectional', push: null, pull: null, pendingPush: 0, oldestPendingAt: null, quarantined: 0, divergences: 0,
};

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
    orEmpty('sync', () => src.syncState(), EMPTY_SYNC, logger),
    orEmpty('disk', () => src.diskFreeBytes(), null as number | null, logger),
  ]);
  return {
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
  };
}

/** What the sources read from. Narrow shapes, so tests can pass plain objects. */
export interface SiteReportSourceDeps {
  version: string;
  installKind: InstallKind;
  intervalMinutes: number;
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
  d ? { lastSuccessAt: d.lastSuccessAt, lastErrorAt: d.lastErrorAt, lastError: d.lastError } : null;

export function siteReportSourcesFrom(deps: SiteReportSourceDeps): SiteReportSources {
  return {
    version: deps.version,
    installKind: deps.installKind,
    intervalMinutes: deps.intervalMinutes,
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
      const [status, quarantine, divergences] = await Promise.all([
        deps.sync.status(), deps.sync.listQuarantine(), deps.sync.listDivergences(),
      ]);
      const oldest = status.pendingPush > 0 ? await deps.oldestPending() : null;
      return {
        mode: status.mode,
        push: toDir(status.push),
        pull: toDir(status.pull),
        pendingPush: status.pendingPush,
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
