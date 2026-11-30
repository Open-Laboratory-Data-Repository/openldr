import { type Kysely, sql } from 'kysely';

// Central management slice 1: the latest report each enrolled site sent central (POST
// /api/sync/report). One row per site, overwritten on every report: a current state, not a log.
// `received_at` is central's clock. Health is judged by it, never by the site's own reportedAt,
// because a site's clock may be wrong.
//
// Public schema (operational state), sibling of sync_sites and sync_site_cursors.
export async function up(db: Kysely<any>): Promise<void> {
  await db.schema
    .createTable('sync_site_reports')
    .addColumn('site_id', 'text', (c) => c.primaryKey())
    .addColumn('report', 'jsonb', (c) => c.notNull())
    .addColumn('received_at', 'timestamptz', (c) => c.notNull().defaultTo(sql`now()`))
    .execute();
}

export async function down(db: Kysely<any>): Promise<void> {
  await db.schema.dropTable('sync_site_reports').execute();
}
