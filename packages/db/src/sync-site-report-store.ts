import { type Kysely, sql } from 'kysely';
import type { InternalSchema } from './schema/internal';

// Central management slice 1: the latest report per enrolled site (migration 147). The route
// parses a report before it calls put, so this store keeps it as given. The report is `unknown`
// here because @openldr/db does not depend on @openldr/sync. Bootstrap parses it again on read.

export interface SyncSiteReportRow {
  siteId: string;
  report: unknown;
  /** Central's clock. */
  receivedAt: Date;
}

export interface SyncSiteReportStore {
  /** Store the site's latest report. Overwrites, and sets receivedAt to now. */
  put(siteId: string, report: unknown): Promise<void>;
  get(siteId: string): Promise<SyncSiteReportRow | undefined>;
  list(): Promise<SyncSiteReportRow[]>;
}

type Raw = { site_id: string; report: unknown; received_at: Date };

const toRow = (r: Raw): SyncSiteReportRow => ({
  siteId: r.site_id,
  // jsonb reads back as an object on real pg and may read back as a string on pg-mem.
  report: typeof r.report === 'string' ? JSON.parse(r.report) : r.report,
  receivedAt: r.received_at,
});

export function createSyncSiteReportStore(db: Kysely<InternalSchema>): SyncSiteReportStore {
  return {
    async put(siteId, report) {
      const json = JSON.stringify(report);
      await db
        .insertInto('sync_site_reports')
        .values({ site_id: siteId, report: json })
        .onConflict((oc) => oc.column('site_id').doUpdateSet({ report: json, received_at: sql`now()` }))
        .execute();
    },
    async get(siteId) {
      const r = await db.selectFrom('sync_site_reports').selectAll().where('site_id', '=', siteId).executeTakeFirst();
      return r ? toRow(r as Raw) : undefined;
    },
    async list() {
      const rows = await db.selectFrom('sync_site_reports').selectAll().orderBy('site_id').execute();
      return rows.map((r) => toRow(r as Raw));
    },
  };
}
