import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { randomUUID } from 'node:crypto';
import { Kysely, PostgresDialect } from 'kysely';
import pg from 'pg';
import { createSiteJobStore } from './site-job-store';
import { up } from './migrations/internal/149_site_jobs';

// A temporary password at central must be read once only. takeSecret is one DELETE ... RETURNING,
// and two readers at once is a race pg-mem cannot show. Proved here on real PostgreSQL, with two
// stores on their own pools as two requests. FHIR_SAVE_TEST_DATABASE_URL points at a server's
// maintenance database, as for site-plan-store.live.test.ts.
const url = process.env.FHIR_SAVE_TEST_DATABASE_URL;

describe.skipIf(!url)('a job password taken twice at once, on real PostgreSQL', () => {
  let admin: pg.Client;
  const dbs: Kysely<any>[] = [];
  const dbName = `site_jobs_${randomUUID().replaceAll('-', '')}`;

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
    await up(dbs[0]!);
  });

  afterAll(async () => {
    for (const db of dbs) await db.destroy();
    await admin?.query(`drop database if exists ${dbName} with (force)`);
    await admin?.end();
  });

  it('exactly one of two readers gets the password, every time', async () => {
    const until = new Date(Date.now() + 7 * 86_400_000);
    for (let i = 0; i < 25; i++) {
      const id = randomUUID();
      const store = createSiteJobStore(dbs[0]!);
      await store.add('lab-a', { id, kind: 'reset_password' }, { id: 'u-it', name: 'it' });
      expect(await store.putResult('lab-a', id, { outcome: 'done' }, 'done', `sealed-${i}`, until)).toBe('stored');
      const got = await Promise.all([createSiteJobStore(dbs[0]!).takeSecret('lab-a', id), createSiteJobStore(dbs[1]!).takeSecret('lab-a', id)]);
      expect(got.filter((g) => g !== null), String(i)).toEqual([`sealed-${i}`]);
    }
  });

  it('two first results at once: one is stored, the other answers already, and one password is kept', async () => {
    const until = new Date(Date.now() + 7 * 86_400_000);
    for (let i = 0; i < 25; i++) {
      const id = randomUUID();
      await createSiteJobStore(dbs[0]!).add('lab-a', { id, kind: 'add_user' }, { id: 'u-it', name: 'it' });
      const answers = await Promise.all([
        createSiteJobStore(dbs[0]!).putResult('lab-a', id, { outcome: 'done' }, 'done', 'first', until),
        createSiteJobStore(dbs[1]!).putResult('lab-a', id, { outcome: 'done' }, 'done', 'second', until),
      ]);
      expect([...answers].sort(), String(i)).toEqual(['already', 'stored']);
      const kept = await createSiteJobStore(dbs[0]!).takeSecret('lab-a', id);
      expect(['first', 'second']).toContain(kept);
    }
  });
});
