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

  // Packs installed before this migration left no mark. Their imports were audited with metadata
  // { source: 'content-pack', pack: '<id>@<version>' } (content-pack-install.ts:187), so the mark is
  // read back from the audit log, for queries that still exist. The newest pack event wins. A query
  // whose audit events were cleared (Settings, Danger zone) cannot be told apart and stays unmarked.
  const events = await sql<{ entity_id: string; metadata: unknown }>`
    select entity_id, metadata from audit_events
    where entity_type = 'customQuery' and action in ('customQuery.create', 'customQuery.update')
    order by occurred_at, id`.execute(db);
  const existing = new Set((await sql<{ id: string }>`select id from custom_queries`.execute(db)).rows.map((r) => r.id));
  const packOf = new Map<string, string>();
  for (const e of events.rows) {
    const meta = (typeof e.metadata === 'string' ? JSON.parse(e.metadata) : e.metadata) as { source?: unknown; pack?: unknown } | null;
    if (!meta || meta.source !== 'content-pack' || typeof meta.pack !== 'string') continue;
    if (!existing.has(e.entity_id)) continue;
    packOf.set(e.entity_id, meta.pack.split('@')[0]!);
  }
  for (const [queryId, packId] of packOf) {
    await sql`insert into custom_query_packs (query_id, pack_id) values (${queryId}, ${packId})
      on conflict (query_id) do update set pack_id = excluded.pack_id`.execute(db);
  }
}

export async function down(db: Kysely<unknown>): Promise<void> {
  await sql`drop table if exists custom_query_packs`.execute(db);
}
