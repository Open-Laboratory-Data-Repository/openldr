import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { randomUUID } from 'node:crypto';
import { Kysely, PostgresDialect } from 'kysely';
import pg from 'pg';
import { createCustomQueryStore, createWarehouseDatasetStore, internalMigrations, queryLockKey, withAdvisoryLock } from '@openldr/db';
import { importPackQueries } from './pack-query-import';
import { withAdvisoryLocks } from '@openldr/db';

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
  let other: Kysely<any>;
  let targetUrl = '';
  const dbName = `pack_query_import_${randomUUID().replaceAll('-', '')}`;

  beforeAll(async () => {
    admin = new pg.Client({ connectionString: url });
    await admin.connect();
    await admin.query(`create database ${dbName}`);
    const target = new URL(url!);
    target.pathname = `/${dbName}`;
    targetUrl = target.toString();
    const pool = new pg.Pool({ connectionString: targetUrl, max: 3 });
    pool.on('error', () => {});
    db = new Kysely<any>({ dialect: new PostgresDialect({ pool }) });
    const pool2 = new pg.Pool({ connectionString: targetUrl, max: 3 });
    pool2.on('error', () => {});
    other = new Kysely<any>({ dialect: new PostgresDialect({ pool: pool2 }) });
    for (const m of Object.values(internalMigrations)) await m.up(db);
  }, 120_000);

  afterAll(async () => {
    await db?.destroy();
    await other?.destroy();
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

  it('a pack waits for a dataset save in progress on the same query, then refuses to replace it', async () => {
    // Codex review of Task 5: a save held the query's lock after reading it (no pack mark), a pack on
    // another pool replaced the query meanwhile, and the save then built the old SQL.
    const queries = createCustomQueryStore(db);
    await queries.create({ id: 'cq_local', name: 'Local count', connectorId: 'wh', sql: 'select 1 as v', params: [] });
    const lock = <T>(ids: string[], fn: () => Promise<T>) => withAdvisoryLocks(targetUrl, ids.map(queryLockKey), fn);
    let packStarted = false;
    const saving = withAdvisoryLock(targetUrl, queryLockKey('cq_local'), async () => {
      const packing = importPackQueries({ db: other, connectors, lockQueries: lock }, {
        format: 'openldr.custom-queries', version: 1, exportedAt: '2026-01-01T00:00:00Z',
        queries: [{ name: 'Local count', sql: 'select 2 as v', params: [] }],
      }, 'reports-zm').then(() => 'replaced', (e: Error) => e.message);
      packStarted = true;
      await new Promise((r) => setTimeout(r, 200));
      // The save, still holding the lock, records the query's dataset.
      await createWarehouseDatasetStore(db).putForQuery('cq_local', { name: 'q_local', sql: 'select 1 as v' });
      // Wrapped: returning the promise itself would make the lock wait on the pack that waits on it.
      return [packing] as const;
    });
    const packOutcome = await (await saving)[0];
    expect(packStarted).toBe(true);
    expect(packOutcome).toBe('the saved query Local count has the dataset q_local; delete the dataset before installing this pack');
    expect((await queries.get('cq_local'))?.sql).toBe('select 1 as v');
    expect(await db.selectFrom('custom_query_packs').select('query_id').where('query_id', '=', 'cq_local').execute()).toEqual([]);
  });

  it('a query made and saved as a dataset after the pack read the list stops the install', async () => {
    // Codex review of Task 5: the pack read no query of that name, so it locked none; another pool
    // then made the query and saved its dataset; the import's own lookup found it and replaced it.
    const lock = <T>(ids: string[], fn: () => Promise<T>) => withAdvisoryLocks(targetUrl, ids.map(queryLockKey), fn);
    let lists = 0;
    let done = false;
    const listIds = new Set<unknown>();
    const hooked = other.withPlugin({
      // The pack lists the saved queries twice: before taking its locks, and inside its transaction.
      transformQuery: (args: any) => {
        const n = args.node;
        const table = n?.from?.froms?.[0]?.table?.identifier?.name;
        if (n?.kind === 'SelectQueryNode' && table === 'custom_queries' && n.orderBy) listIds.add(args.queryId);
        return n;
      },
      transformResult: async (args: any) => {
        if (!done && listIds.has(args.queryId)) {
          lists += 1;
          // After the list inside the transaction: the other process makes the query and saves its dataset.
          if (lists === 2) {
            done = true;
            await withAdvisoryLock(targetUrl, queryLockKey('cq_late'), async () => {
              await createCustomQueryStore(db).create({ id: 'cq_late', name: 'Late count', connectorId: 'wh', sql: 'select 1 as v', params: [] });
              await createWarehouseDatasetStore(db).putForQuery('cq_late', { name: 'q_late', sql: 'select 9 as v' });
            });
          }
        }
        return args.result;
      },
    });
    const outcome = await importPackQueries({ db: hooked, connectors, lockQueries: lock }, {
      format: 'openldr.custom-queries', version: 1, exportedAt: '2026-01-01T00:00:00Z',
      queries: [{ name: 'Late count', sql: 'select 2 as v', params: [] }],
    }, 'reports-mz').then(() => 'replaced', (e: Error) => e.message);
    expect(done).toBe(true);
    expect(outcome).toMatch(/Late count/);
    expect(outcome).not.toBe('replaced');
    expect((await createCustomQueryStore(db).get('cq_late'))?.sql).toBe('select 1 as v');
    expect(await db.selectFrom('custom_query_packs').select('query_id').where('query_id', '=', 'cq_late').execute()).toEqual([]);
  });
});
