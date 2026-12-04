import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { randomUUID } from 'node:crypto';
import { Kysely, PostgresDialect, sql } from 'kysely';
import pg from 'pg';
import { buildWarehouseDataset, createExplorerGroupStore, createWarehouseDatasetStore, internalMigrations } from '@openldr/db';
import { createWarehouseDatasetService, type WarehouseDatasetService } from './warehouse-datasets';

// Two service instances, as the server and a CLI command are: each has its own build queue, so only
// the warehouse lock orders them (Codex review of Task 3). Instance A reads a dataset's definition and
// is held before it builds. Meanwhile B deletes the dataset, gives the name to another query and
// builds it. When A goes on, it must not publish the old query's rows under the new owner's name.
// Runs on real PostgreSQL. FHIR_SAVE_TEST_DATABASE_URL points at a server's maintenance database.
const url = process.env.FHIR_SAVE_TEST_DATABASE_URL;
const quiet = { info() {}, warn() {}, error() {}, debug() {} } as never;

describe.skipIf(!url)('a dataset deleted and its name reused while another instance builds it, on real PostgreSQL', () => {
  let admin: pg.Client;
  const dbs: Kysely<any>[] = [];
  const dbName = `dataset_reuse_${randomUUID().replaceAll('-', '')}`;
  let a: WarehouseDatasetService;
  let b: WarehouseDatasetService;
  let release: () => void = () => {};
  let held: () => void = () => {};

  beforeAll(async () => {
    admin = new pg.Client({ connectionString: url });
    await admin.connect();
    await admin.query(`create database ${dbName}`);
    const target = new URL(url!);
    target.pathname = `/${dbName}`;
    for (let i = 0; i < 2; i++) {
      const pool = new pg.Pool({ connectionString: target.toString(), max: 4 });
      pool.on('error', () => {});
      dbs.push(new Kysely<any>({ dialect: new PostgresDialect({ pool }) }));
    }
    for (const m of Object.values(internalMigrations)) await m.up(dbs[0]!);
    const make = (db: Kysely<any>, hold: boolean) => createWarehouseDatasetService({
      store: createWarehouseDatasetStore(db), groups: createExplorerGroupStore(db), internalDb: db, warehouseDb: db,
      engine: 'postgres', logger: quiet,
      build: async (wdb, def, opts) => {
        if (hold) { held(); await new Promise<void>((r) => { release = r; }); }
        return buildWarehouseDataset(wdb, def, opts);
      },
    });
    a = make(dbs[0]!, true);
    b = make(dbs[1]!, false);
  }, 120_000);

  afterAll(async () => {
    for (const db of dbs) await db.destroy();
    await admin?.query(`drop database if exists ${dbName} with (force)`);
    await admin?.end();
  });

  it('the held build of the old query publishes nothing and records nothing', async () => {
    await b.saveForQuery('old', 'select 1 as v', 'trial');
    const started = new Promise<void>((r) => { held = r; });
    const aRebuild = a.rebuild('q_trial');
    await started;
    await b.removeForQuery('old');
    expect(await b.saveForQuery('new', 'select 2 as v', 'trial')).toMatchObject({ name: 'q_trial', ok: true, rows: 1 });
    release();
    const [out] = await aRebuild;
    expect(out).toMatchObject({ name: 'q_trial', ok: false });
    const rows = await sql<{ v: number }>`select v from dataset.q_trial`.execute(dbs[0]!);
    expect(rows.rows.map((r) => Number(r.v))).toEqual([2]);
    const def = await createWarehouseDatasetStore(dbs[0]!).get('q_trial');
    expect(def).toMatchObject({ sourceQueryId: 'new', sql: 'select 2 as v', rowCount: 1, lastError: null });
  });
});
