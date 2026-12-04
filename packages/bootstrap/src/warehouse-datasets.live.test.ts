import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { randomUUID } from 'node:crypto';
import { Kysely, PostgresDialect, sql } from 'kysely';
import pg from 'pg';
import { buildWarehouseDataset, createExplorerGroupStore, createWarehouseDatasetStore, dropWarehouseDataset, internalMigrations, type WarehouseDatasetStore } from '@openldr/db';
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

describe.skipIf(!url)('a dataset deleted while another instance builds or recreates it, on real PostgreSQL (Codex review of Task 3)', () => {
  let admin: pg.Client;
  const dbs: Kysely<any>[] = [];
  const dbName = `dataset_delete_${randomUUID().replaceAll('-', '')}`;
  const quietLog = quiet;
  const hooks: { beforeRemove: (() => Promise<void>) | null; beforeDrop: (() => Promise<void>) | null; afterGetByQuery: (() => Promise<void>) | null } = { beforeRemove: null, beforeDrop: null, afterGetByQuery: null };

  const service = (db: Kysely<any>, hooked: boolean) => {
    const store = createWarehouseDatasetStore(db);
    const s: WarehouseDatasetStore = hooked ? { ...store, remove: async (...args: Parameters<WarehouseDatasetStore['remove']>) => {
      if (hooks.beforeRemove) await hooks.beforeRemove();
      return store.remove(...args);
    }, getByQuery: async (queryId: string) => {
      const out = await store.getByQuery(queryId);
      if (hooks.afterGetByQuery) await hooks.afterGetByQuery();
      return out;
    } } : store;
    return createWarehouseDatasetService({
      store: s, groups: createExplorerGroupStore(db), internalDb: db, warehouseDb: db, engine: 'postgres', logger: quietLog,
      drop: async (wdb, name, opts) => { if (hooked && hooks.beforeDrop) await hooks.beforeDrop(); return dropWarehouseDataset(wdb, name, opts); },
    });
  };
  const values = async (db: Kysely<any>, name: string): Promise<number[] | null> => {
    try { return (await sql<{ v: number }>`select v from ${sql.id('dataset', name)}`.execute(db)).rows.map((r) => Number(r.v)); } catch { return null; }
  };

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
  }, 120_000);

  afterAll(async () => {
    for (const db of dbs) await db.destroy();
    await admin?.query(`drop database if exists ${dbName} with (force)`);
    await admin?.end();
  });

  it('a rebuild in the middle of a deletion leaves no table behind', async () => {
    const a = service(dbs[0]!, true);
    const b = service(dbs[1]!, false);
    await b.saveForQuery('gone', 'select 7 as v', 'gone');
    let release: () => void = () => {};
    const atDrop = new Promise<void>((r) => { hooks.beforeDrop = async () => { r(); await new Promise<void>((go) => { release = go; }); }; });
    const removing = a.removeForQuery('gone');
    await atDrop;
    const [rebuilt] = await b.rebuild('q_gone').catch(() => [{ name: 'q_gone', ok: false }]);
    expect(rebuilt).toMatchObject({ ok: false });
    hooks.beforeDrop = null;
    release();
    await removing;
    expect(await createWarehouseDatasetStore(dbs[0]!).get('q_gone')).toBeUndefined();
    expect(await values(dbs[0]!, 'q_gone')).toBeNull();
  });

  it('a drop that fails keeps the dataset listed, and a retry after the cause is gone removes it', async () => {
    const a = service(dbs[0]!, false);
    await a.saveForQuery('viewed', 'select 7 as v', 'viewed');
    await sql`create view public.reads_viewed as select v from dataset.q_viewed`.execute(dbs[0]!);
    // PostgreSQL refuses the drop (2BP01): a view depends on the table. Nothing is cascaded.
    await expect(a.removeForQuery('viewed')).rejects.toThrow(/depend/);
    expect(await createWarehouseDatasetStore(dbs[0]!).get('q_viewed')).toMatchObject({ sourceQueryId: 'viewed', deleting: false });
    expect(await values(dbs[0]!, 'q_viewed')).toEqual([7]);
    await sql`drop view public.reads_viewed`.execute(dbs[0]!);
    await a.removeForQuery('viewed');
    expect(await createWarehouseDatasetStore(dbs[0]!).get('q_viewed')).toBeUndefined();
    expect(await values(dbs[0]!, 'q_viewed')).toBeNull();
  });

  it('a query edit held after reading its dataset does not recreate it once another instance deleted it', async () => {
    const a = service(dbs[0]!, true);
    const b = service(dbs[1]!, false);
    await b.saveForQuery('qa', 'select 1 as v', 'edited');
    let release: () => void = () => {};
    const afterRead = new Promise<void>((r) => { hooks.afterGetByQuery = async () => { r(); await new Promise<void>((go) => { release = go; }); }; });
    const following = a.followQuery('qa', 'select 8 as v', []);
    await afterRead;
    hooks.afterGetByQuery = null;
    await b.removeForQuery('qa');
    expect(await createWarehouseDatasetStore(dbs[1]!).getByQuery('qa')).toBeUndefined();
    release();
    await following;
    expect(await createWarehouseDatasetStore(dbs[0]!).getByQuery('qa')).toBeUndefined();
    expect(await values(dbs[0]!, 'q_edited')).toBeNull();
  });

  it('a delayed deletion does not remove a dataset another query has since taken over', async () => {
    const a = service(dbs[0]!, true);
    const b = service(dbs[1]!, false);
    await b.saveForQuery('first', 'select 1 as v', 'taken');
    let release: () => void = () => {};
    const atRemove = new Promise<void>((r) => { hooks.beforeRemove = async () => { r(); await new Promise<void>((go) => { release = go; }); }; });
    const removing = a.removeForQuery('first');
    await atRemove;
    hooks.beforeRemove = null;
    // While A is held, B deletes the first query's dataset and gives the name to another query.
    await createWarehouseDatasetStore(dbs[1]!).remove('q_taken');
    expect(await b.saveForQuery('second', 'select 2 as v', 'taken')).toMatchObject({ ok: true });
    release();
    await removing;
    expect(await createWarehouseDatasetStore(dbs[0]!).get('q_taken')).toMatchObject({ sourceQueryId: 'second' });
    expect(await values(dbs[0]!, 'q_taken')).toEqual([2]);
  });
});
