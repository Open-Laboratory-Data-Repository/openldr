import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { randomUUID } from 'node:crypto';
import { Kysely, PostgresDialect } from 'kysely';
import pg from 'pg';
import { createWarehouseDatasetStore, type WarehouseDatasetStore } from './warehouse-dataset-store';
import { up as up131 } from './migrations/internal/131_warehouse_datasets';
import { up as up132 } from './migrations/internal/132_warehouse_dataset_group';
import { up as up150 } from './migrations/internal/150_query_datasets';

// Two saved queries claiming one dataset name at the same moment. The store reads, then inserts, so
// two requests can both see the name free; pg-mem runs one at a time and cannot show it. Proved here
// on real PostgreSQL, with two stores on their own pools as two requests (Codex review of Task 1).
// FHIR_SAVE_TEST_DATABASE_URL points at a server's maintenance database, as for
// site-job-store.live.test.ts.
const url = process.env.FHIR_SAVE_TEST_DATABASE_URL;
const ROUNDS = 25;

describe.skipIf(!url)('query datasets claimed at the same moment, on real PostgreSQL', () => {
  let admin: pg.Client;
  const dbs: Kysely<any>[] = [];
  const stores: WarehouseDatasetStore[] = [];
  const dbName = `query_datasets_${randomUUID().replaceAll('-', '')}`;

  beforeAll(async () => {
    admin = new pg.Client({ connectionString: url });
    await admin.connect();
    await admin.query(`create database ${dbName}`);
    const target = new URL(url!);
    target.pathname = `/${dbName}`;
    for (let i = 0; i < 2; i++) {
      const pool = new pg.Pool({ connectionString: target.toString(), max: 5 });
      // The drop at the end ends any idle connection; without a listener that would be an uncaught error.
      pool.on('error', () => {});
      const db = new Kysely<any>({ dialect: new PostgresDialect({ pool }) });
      dbs.push(db);
      stores.push(createWarehouseDatasetStore(db));
    }
    await up131(dbs[0]!);
    await up132(dbs[0]!);
    await up150(dbs[0]!);
  });

  afterAll(async () => {
    for (const db of dbs) await db.destroy();
    await admin?.query(`drop database if exists ${dbName} with (force)`);
    await admin?.end();
  });

  it('two queries claiming one name: one wins, the other gets the owner refusal, every round', async () => {
    for (let i = 0; i < ROUNDS; i++) {
      const name = `q_shared_${i}`;
      const out = await Promise.allSettled([
        stores[0]!.putForQuery(`qa_${i}`, { name, sql: 'select 1' }),
        stores[1]!.putForQuery(`qb_${i}`, { name, sql: 'select 2' }),
      ]);
      const won = out.filter((o) => o.status === 'fulfilled');
      const lost = out.filter((o): o is PromiseRejectedResult => o.status === 'rejected');
      expect(won, `round ${i}`).toHaveLength(1);
      expect(String(lost[0]?.reason?.message), `round ${i}`).toMatch(new RegExp(`^dataset ${name} belongs to query q[ab]_${i}$`));
    }
  });

  it('one query saved as two new datasets at once: one wins, the other is told the query already has one', async () => {
    for (let i = 0; i < ROUNDS; i++) {
      const out = await Promise.allSettled([
        stores[0]!.putForQuery(`qn_${i}`, { name: `q_first_${i}`, sql: 'select 1' }, { newOnly: true }),
        stores[1]!.putForQuery(`qn_${i}`, { name: `q_second_${i}`, sql: 'select 1' }, { newOnly: true }),
      ]);
      const lost = out.filter((o): o is PromiseRejectedResult => o.status === 'rejected');
      expect(lost, `round ${i}`).toHaveLength(1);
      expect(String(lost[0]?.reason?.message), `round ${i}`).toMatch(new RegExp(`^query qn_${i} already has the dataset q_(first|second)_${i}$`));
      expect((await stores[0]!.list()).filter((d) => d.sourceQueryId === `qn_${i}`), `round ${i}`).toHaveLength(1);
    }
  });

  it('one query saved twice at once with the same definition: both succeed, one row', async () => {
    for (let i = 0; i < ROUNDS; i++) {
      const name = `q_same_${i}`;
      const out = await Promise.allSettled([
        stores[0]!.putForQuery(`qs_${i}`, { name, sql: 'select 1' }),
        stores[1]!.putForQuery(`qs_${i}`, { name, sql: 'select 1' }),
      ]);
      expect(out.map((o) => o.status), `round ${i}`).toEqual(['fulfilled', 'fulfilled']);
      expect((await stores[0]!.getByQuery(`qs_${i}`))?.name, `round ${i}`).toBe(name);
    }
  });
});
