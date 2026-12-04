import { type Kysely, sql } from 'kysely';

// Which saved custom queries a content pack put on this install (save a query as a dataset design,
// 2026-12-04, decision 9). A pack's query cannot become a dataset, because a pack update can change
// or remove it with nobody to ask. Kept beside custom_queries, not in it, so a query's sync hash does
// not change. A row stays after the pack is removed: the query still came from that pack.
export async function up(db: Kysely<unknown>): Promise<void> {
  await sql`create table if not exists custom_query_packs (
    query_id text primary key,
    pack_id text not null,
    created_at timestamptz not null default now()
  )`.execute(db);
}

export async function down(db: Kysely<unknown>): Promise<void> {
  await sql`drop table if exists custom_query_packs`.execute(db);
}
