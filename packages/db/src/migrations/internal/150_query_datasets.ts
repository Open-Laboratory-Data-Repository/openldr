import { type Kysely, sql } from 'kysely';

// A saved custom query can own a dataset, as a content pack does (save a query as a dataset design,
// 2026-12-04). `owner_pack` holds the pack for a pack dataset, `source_query_id` the query for a
// query dataset. Exactly one of the two is set. A query owns at most one dataset.
export async function up(db: Kysely<unknown>): Promise<void> {
  await sql`alter table warehouse_datasets add column source_query_id text`.execute(db);
  await sql`alter table warehouse_datasets alter column owner_pack drop not null`.execute(db);
  await sql`alter table warehouse_datasets add constraint warehouse_datasets_one_owner
    check ((owner_pack is null) <> (source_query_id is null))`.execute(db);
  await sql`create unique index warehouse_datasets_source_query_idx on warehouse_datasets (source_query_id)`.execute(db);
  // Set while a delete drops the table. A build treats it as gone; a drop that fails clears it, so the
  // dataset stays listed and the delete can be tried again (Codex review of Task 3).
  await sql`alter table warehouse_datasets add column deleting boolean not null default false`.execute(db);
}

export async function down(db: Kysely<unknown>): Promise<void> {
  await sql`alter table warehouse_datasets drop column if exists deleting`.execute(db);
  await sql`drop index if exists warehouse_datasets_source_query_idx`.execute(db);
  // A query dataset has no pack to put back in owner_pack, so its row cannot stay.
  await sql`delete from warehouse_datasets where source_query_id is not null`.execute(db);
  await sql`alter table warehouse_datasets drop constraint if exists warehouse_datasets_one_owner`.execute(db);
  await sql`alter table warehouse_datasets alter column owner_pack set not null`.execute(db);
  await sql`alter table warehouse_datasets drop column source_query_id`.execute(db);
}
