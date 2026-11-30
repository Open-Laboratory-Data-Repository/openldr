import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { randomUUID } from 'node:crypto';
import { Kysely, PostgresDialect, sql } from 'kysely';
import pg from 'pg';
import { createSiteJobStore } from './site-job-store';
import { createReceivedJobStore } from './received-job-store';
import { up } from './migrations/internal/149_site_jobs';

// A temporary password at central must be read once only. takeSecret is one DELETE ... RETURNING,
// and two readers at once is a race pg-mem cannot show. Proved here on real PostgreSQL, with two
// stores on their own pools as two requests. FHIR_SAVE_TEST_DATABASE_URL points at a server's
// maintenance database, as for site-plan-store.live.test.ts.
const url = process.env.FHIR_SAVE_TEST_DATABASE_URL;
const IT = { id: 'u-it', name: 'it', key: 'user:u-it' };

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
    // addIfRoom locks the site's sync_sites row; only that column is needed here.
    await sql`create table sync_sites (site_id text primary key, status text not null default 'active')`.execute(dbs[0]!);
    await sql`insert into sync_sites (site_id) values ('lab-a')`.execute(dbs[0]!);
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
      await store.addIfRoom('lab-a', { id, kind: 'reset_password' }, IT, 1000);
      expect(await store.putResult('lab-a', id, { outcome: 'done' }, 'done', `sealed-${i}`, until)).toBe('stored');
      const got = await Promise.all([createSiteJobStore(dbs[0]!).takeSecret('lab-a', id, IT.key, new Date()), createSiteJobStore(dbs[1]!).takeSecret('lab-a', id, IT.key, new Date())]);
      expect(got.filter((g) => g !== null), String(i)).toEqual([`sealed-${i}`]);
    }
  });

  it('two first results at once: one is stored, the other answers already, and one password is kept', async () => {
    const until = new Date(Date.now() + 7 * 86_400_000);
    for (let i = 0; i < 25; i++) {
      const id = randomUUID();
      await createSiteJobStore(dbs[0]!).addIfRoom('lab-a', { id, kind: 'add_user' }, IT, 1000);
      const answers = await Promise.all([
        createSiteJobStore(dbs[0]!).putResult('lab-a', id, { outcome: 'done' }, 'done', 'first', until),
        createSiteJobStore(dbs[1]!).putResult('lab-a', id, { outcome: 'done' }, 'done', 'second', until),
      ]);
      expect([...answers].sort(), String(i)).toEqual(['already', 'stored']);
      const kept = await createSiteJobStore(dbs[0]!).takeSecret('lab-a', id, IT.key, new Date());
      expect(['first', 'second']).toContain(kept);
    }
  });

  it('two adds at once to a site with 49 waiting: one is let in, the other refused', async () => {
    for (let round = 0; round < 10; round++) {
      // Each round its own site, so every round starts from exactly 49 waiting jobs.
      const site = `lab-full-${round}`;
      await sql`insert into sync_sites (site_id) values (${site})`.execute(dbs[0]!);
      for (let i = 0; i < 49; i++) await createSiteJobStore(dbs[0]!).addIfRoom(site, { id: randomUUID(), kind: 'disable_user' }, IT, 50);
      const answers = await Promise.all([
        createSiteJobStore(dbs[0]!).addIfRoom(site, { id: randomUUID(), kind: 'disable_user' }, IT, 50),
        createSiteJobStore(dbs[1]!).addIfRoom(site, { id: randomUUID(), kind: 'disable_user' }, IT, 50),
      ]);
      expect([...answers].sort(), String(round)).toEqual(['added', 'full']);
      expect(await createSiteJobStore(dbs[0]!).openCount(site)).toBe(50);
    }
  });

  it('a site revoked while an add waits for the lock gets no job', async () => {
    await sql`insert into sync_sites (site_id) values ('lab-revoking')`.execute(dbs[0]!);
    // Hold the site's row lock in one transaction, revoke inside it, and add from the other pool.
    // The add is returned inside an object, so the transaction commits (releasing the lock)
    // without waiting for the add, which is waiting for that lock.
    const { add } = await dbs[0]!.transaction().execute(async (trx) => {
      await trx.selectFrom('sync_sites').select('site_id').where('site_id', '=', 'lab-revoking').forUpdate().execute();
      const pending = createSiteJobStore(dbs[1]!).addIfRoom('lab-revoking', { id: randomUUID(), kind: 'disable_user' }, IT, 50);
      await new Promise((r) => setTimeout(r, 200));
      await trx.updateTable('sync_sites').set({ status: 'revoked' }).where('site_id', '=', 'lab-revoking').execute();
      return { add: pending };
    });
    expect(await add).toBe('unavailable');
    expect(await createSiteJobStore(dbs[0]!).openCount('lab-revoking')).toBe(0);
  });

  it('two receives of the same jobs at once: each job is new exactly once', async () => {
    const job = (id: string) => ({ id, kind: 'disable_user', username: 'ana', role: null, name: null, email: null, requestedBy: 'it', requestedAt: '2026-11-30T12:00:00.000Z' });
    for (let round = 0; round < 10; round++) {
      const ids = [randomUUID(), randomUUID(), randomUUID()];
      const [a, b] = await Promise.all([
        createReceivedJobStore(dbs[0]!).receive(ids.map(job)),
        createReceivedJobStore(dbs[1]!).receive(ids.map(job)),
      ]);
      expect([...a, ...b].sort(), String(round)).toEqual([...ids].sort());
    }
  });

  it('claimSecret: two readers at once, exactly one gets the opened value; a failed open keeps it', async () => {
    const until = new Date(Date.now() + 7 * 86_400_000);
    for (let i = 0; i < 25; i++) {
      const id = randomUUID();
      await createSiteJobStore(dbs[0]!).addIfRoom('lab-a', { id, kind: 'reset_password' }, IT, 1000);
      await createSiteJobStore(dbs[0]!).putResult('lab-a', id, { outcome: 'done' }, 'done', `sealed-${i}`, until);
      await expect(createSiteJobStore(dbs[0]!).claimSecret('lab-a', id, IT.key, new Date(), () => { throw new Error('no key'); })).rejects.toThrow('no key');
      const got = await Promise.all([
        createSiteJobStore(dbs[0]!).claimSecret('lab-a', id, IT.key, new Date(), (s) => `open:${s}`),
        createSiteJobStore(dbs[1]!).claimSecret('lab-a', id, IT.key, new Date(), (s) => `open:${s}`),
      ]);
      expect(got.filter((g) => g !== null), String(i)).toEqual([`open:sealed-${i}`]);
    }
  });
});
