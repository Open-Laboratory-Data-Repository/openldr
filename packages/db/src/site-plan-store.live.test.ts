import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { randomUUID } from 'node:crypto';
import { Kysely, PostgresDialect, sql } from 'kysely';
import pg from 'pg';
import { createSitePlanStore } from './site-plan-store';

// putResult writes a site's first result with an insert that ignores a conflict, then keeps it with
// a conditional update. Two results arriving at once for a site with none is a race that pg-mem, one
// statement at a time, cannot show. Proved here on real PostgreSQL, with two stores on their own
// pools as two requests. FHIR_SAVE_TEST_DATABASE_URL points at a server's maintenance database, as
// for app-settings-store.live.test.ts.
const url = process.env.FHIR_SAVE_TEST_DATABASE_URL;

describe.skipIf(!url)('site plan results written at once, on real PostgreSQL', () => {
  let admin: pg.Client;
  const dbs: Kysely<any>[] = [];
  const dbName = `site_plans_${randomUUID().replaceAll('-', '')}`;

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
      dbs.push(new Kysely<any>({ dialect: new PostgresDialect({ pool }) }));
    }
    // The one table putResult writes, as migration 148 makes it.
    await sql`create table site_plan_results (site_id text primary key, revision integer not null, result jsonb not null, received_at timestamptz not null default now())`.execute(dbs[0]!);
  });

  afterAll(async () => {
    for (const db of dbs) await db.destroy();
    await admin?.query(`drop database if exists ${dbName} with (force)`);
    await admin?.end();
  });

  const result = (revision: number) => ({ revision, outcome: 'applied', by: 'site-admin', at: '2026-11-30T12:00:00.000Z', steps: [] });

  it('two first results at once: the newer revision is stored, neither call fails', async () => {
    for (let i = 0; i < 25; i++) {
      const site = `race-${i}`;
      // Alternate which store sends the newer one, so both orders of arrival are tried.
      const [older, newer] = i % 2 === 0 ? [dbs[0]!, dbs[1]!] : [dbs[1]!, dbs[0]!];
      const [keptOld, keptNew] = await Promise.all([
        createSitePlanStore(older).putResult(site, 1, result(1)),
        createSitePlanStore(newer).putResult(site, 2, result(2)),
      ]);
      expect(keptNew, site).toBe(true);
      const row = await createSitePlanStore(dbs[0]!).getResult(site);
      expect(row?.revision, site).toBe(2);
      expect((row?.result as { revision: number }).revision, site).toBe(2);
      // The older one may land first and be replaced, but it is never what stays.
      expect(typeof keptOld).toBe('boolean');
    }
  });

  it('the same first result sent twice at once is stored once and kept by both', async () => {
    const [a, b] = await Promise.all([
      createSitePlanStore(dbs[0]!).putResult('twice', 3, result(3)),
      createSitePlanStore(dbs[1]!).putResult('twice', 3, result(3)),
    ]);
    expect([a, b]).toEqual([true, true]);
    const n = await sql<{ n: number }>`select count(*)::int as n from site_plan_results where site_id = 'twice'`.execute(dbs[0]!);
    expect(n.rows[0]!.n).toBe(1);
  });
});
