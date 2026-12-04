import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';
import { Kysely, PostgresDialect, sql } from 'kysely';
import { queryDatasetDeps } from './query-dataset-deps';

// The per-query lock the dataset save, a query edit and a query delete share (Codex review of Task 4).
// Two deps on separate pools stand in for the server and a CLI command. Real PostgreSQL:
// FHIR_SAVE_TEST_DATABASE_URL points at a server's maintenance database.
const url = process.env.FHIR_SAVE_TEST_DATABASE_URL;
// The server package does not depend on pg itself; load the copy @openldr/db uses, as scope.postgres.test.ts does.
const pg = createRequire(createRequire(import.meta.url).resolve('@openldr/db'))('pg');

describe.skipIf(!url)('the per-query lock, on real PostgreSQL', () => {
  let admin: any;
  const dbs: Kysely<any>[] = [];
  const dbName = `query_guard_${randomUUID().replaceAll('-', '')}`;

  beforeAll(async () => {
    admin = new pg.Client({ connectionString: url });
    await admin.connect();
    await admin.query(`create database ${dbName}`);
    const u = new URL(url!);
    u.pathname = `/${dbName}`;
    target = u.toString();
    for (let i = 0; i < 2; i++) {
      const pool = new pg.Pool({ connectionString: target, max: 3 });
      pool.on('error', () => {});
      dbs.push(new Kysely<any>({ dialect: new PostgresDialect({ pool }) }));
    }
  });

  afterAll(async () => {
    for (const db of dbs) await db.destroy();
    await admin?.query(`drop database if exists ${dbName} with (force)`);
    await admin?.end();
  });

  let target = '';
  const depsOn = (db: Kysely<any>) => queryDatasetDeps({ internalDb: db, connectors: {} as never, cfg: { INTERNAL_DATABASE_URL: target } as never, warehouseDatasets: {} as never });

  it('two processes on one query run one after the other; on different queries they overlap', async () => {
    const a = depsOn(dbs[0]!);
    const b = depsOn(dbs[1]!);
    const log: string[] = [];
    const slow = (who: string) => async () => { log.push(`${who} start`); await new Promise((r) => setTimeout(r, 150)); log.push(`${who} end`); };
    const first = a.guard('cq_1', slow('a'));
    await new Promise((r) => setTimeout(r, 30));
    await Promise.all([first, b.guard('cq_1', slow('b'))]);
    expect(log).toEqual(['a start', 'a end', 'b start', 'b end']);

    log.length = 0;
    const one = a.guard('cq_1', slow('a'));
    await new Promise((r) => setTimeout(r, 30));
    await Promise.all([one, b.guard('cq_2', slow('b'))]);
    expect(log.indexOf('b start')).toBeLessThan(log.indexOf('a end'));
  });

  it('a failing body still frees the lock', async () => {
    const a = depsOn(dbs[0]!);
    const b = depsOn(dbs[1]!);
    await expect(a.guard('cq_3', async () => { throw new Error('boom'); })).rejects.toThrow('boom');
    await expect(b.guard('cq_3', async () => 'ran')).resolves.toBe('ran');
  });

  it('guards on different queries finish with a small pool busy, each reading the database inside', async () => {
    // Codex review of Task 4: a guard that held a pool connection for its lock and needed a second for
    // its work stopped for good once guards held every connection. A pool of 2, 4 guards at once.
    const pool = new pg.Pool({ connectionString: target, max: 2 });
    pool.on('error', () => {});
    const small = new Kysely<any>({ dialect: new PostgresDialect({ pool }) });
    const d = depsOn(small);
    const read = (n: number) => async () => {
      await new Promise((r) => setTimeout(r, 50));
      const out = await sql<{ n: number }>`select ${n}::int as n`.execute(small);
      return Number(out.rows[0]!.n);
    };
    const all = Promise.all([1, 2, 3, 4].map((n) => d.guard(`cq_busy_${n}`, read(n))));
    const timeout = new Promise((_, reject) => setTimeout(() => reject(new Error('guards did not finish in 10 s')), 10_000));
    await expect(Promise.race([all, timeout])).resolves.toEqual([1, 2, 3, 4]);
    await small.destroy();
  }, 20_000);
});
