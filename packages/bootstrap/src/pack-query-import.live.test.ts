import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { randomUUID } from 'node:crypto';
import { Kysely, PostgresDialect } from 'kysely';
import pg from 'pg';
import { internalMigrations } from '@openldr/db';
import { importPackQueries } from './pack-query-import';

// A pack's queries and their marks commit together (Codex review of Task 2). pg-mem does not roll a
// failed transaction back, so this runs on real PostgreSQL. FHIR_SAVE_TEST_DATABASE_URL points at a
// server's maintenance database, as for site-job-store.live.test.ts.
const url = process.env.FHIR_SAVE_TEST_DATABASE_URL;
const connectors = { list: async () => [{ id: 'wh', name: 'Target Warehouse (Postgres)' }] };
const file = {
  format: 'openldr.custom-queries', version: 1, exportedAt: '2026-01-01T00:00:00Z',
  queries: [{ name: 'Requests by month', sql: 'select 1', params: [], group: 'reports-zm' }],
};

describe.skipIf(!url)('a pack query import that fails part way, on real PostgreSQL', () => {
  let admin: pg.Client;
  let db: Kysely<any>;
  const dbName = `pack_query_import_${randomUUID().replaceAll('-', '')}`;

  beforeAll(async () => {
    admin = new pg.Client({ connectionString: url });
    await admin.connect();
    await admin.query(`create database ${dbName}`);
    const target = new URL(url!);
    target.pathname = `/${dbName}`;
    const pool = new pg.Pool({ connectionString: target.toString(), max: 3 });
    pool.on('error', () => {});
    db = new Kysely<any>({ dialect: new PostgresDialect({ pool }) });
    for (const m of Object.values(internalMigrations)) await m.up(db);
  }, 120_000);

  afterAll(async () => {
    await db?.destroy();
    await admin?.query(`drop database if exists ${dbName} with (force)`);
    await admin?.end();
  });

  it('a failure after the query is written leaves neither the query nor its mark', async () => {
    // Fail the group insert, which comes after the query insert.
    const failing = db.withPlugin({
      transformQuery: (args: any) => {
        const into = args.node?.into?.table?.identifier?.name;
        if (args.node?.kind === 'InsertQueryNode' && into === 'custom_query_groups') throw new Error('group write failed');
        return args.node;
      },
      transformResult: async (args: any) => args.result,
    });
    await expect(importPackQueries({ db: failing, connectors }, file, 'reports-zm')).rejects.toThrow('group write failed');
    expect(await db.selectFrom('custom_queries').select('id').execute()).toEqual([]);
    expect(await db.selectFrom('custom_query_packs').select('query_id').execute()).toEqual([]);
  });

  it('a successful import shows the query and its mark together', async () => {
    const out = await importPackQueries({ db, connectors }, file, 'reports-zm');
    expect(await db.selectFrom('custom_query_packs').select(['query_id', 'pack_id']).execute())
      .toEqual([{ query_id: out.changes[0]!.id, pack_id: 'reports-zm' }]);
  });
});
