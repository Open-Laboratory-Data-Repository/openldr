import { randomUUID } from 'node:crypto';
import pg from 'pg';
import { describe, expect, it } from 'vitest';
import { createInternalDb, createMigrator, internalMigrations } from '@openldr/db';
import { resetInternalData } from './danger';
import { PLUGIN_PATIENT_REF_KEY } from './plugin-patient-ref';

// U4 of the Dec 8 CLI run, on a real Postgres: every internal migration runs down and up again, and
// the reference rows are as on a fresh install. Runs only when FACTORY_RESET_TEST_DATABASE_URL names
// a Postgres server it may make and drop a database on. Never point it at a database you keep.
const url = process.env.FACTORY_RESET_TEST_DATABASE_URL;
const REFERENCE_TABLES = ['publishers', 'coding_systems', 'value_sets', 'role_capabilities', 'terminology_concepts'] as const;

describe.skipIf(!url)('factory reset on PostgreSQL', () => {
  it('leaves the reference rows a fresh install has, none of the data added since, and the kept key', async () => {
    const name = `fr_${randomUUID().replaceAll('-', '')}`;
    const admin = new pg.Pool({ connectionString: url, max: 1 });
    await admin.query(`create database "${name}"`);
    const dbUrl = new URL(url!);
    dbUrl.pathname = `/${name}`;
    const internal = createInternalDb(dbUrl.toString());
    try {
      const db = internal.db as any;
      const { error } = await createMigrator(db, internalMigrations).migrateToLatest();
      if (error) throw error;
      const counts = async () => {
        const out: Record<string, number> = {};
        for (const t of REFERENCE_TABLES) out[t] = Number((await db.selectFrom(t).select((eb: any) => eb.fn.countAll().as('n')).executeTakeFirstOrThrow()).n);
        return out;
      };
      const fresh = await counts();
      expect(fresh.publishers).toBeGreaterThan(0);

      const pub = await db.selectFrom('publishers').selectAll().executeTakeFirstOrThrow();
      await db.insertInto('publishers').values({ ...pub, id: 'pub-mine', name: 'My lab' }).execute();
      await db.insertInto('app_settings').values({ key: PLUGIN_PATIENT_REF_KEY, value: 'kept-value' })
        .onConflict((oc: any) => oc.column('key').doUpdateSet({ value: 'kept-value' })).execute();

      await resetInternalData(db);

      expect(await counts()).toEqual(fresh);
      expect(await db.selectFrom('publishers').select('id').where('id', '=', 'pub-mine').executeTakeFirst()).toBeUndefined();
      expect((await db.selectFrom('app_settings').select('value').where('key', '=', PLUGIN_PATIENT_REF_KEY).executeTakeFirstOrThrow()).value).toBe('kept-value');
      const pending = (await createMigrator(db, internalMigrations).getMigrations()).filter((m) => !m.executedAt);
      expect(pending).toEqual([]);
    } finally {
      await internal.close();
      await admin.query(`drop database "${name}" with (force)`);
      await admin.end();
    }
  }, 300_000);
});
