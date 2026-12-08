import { randomUUID } from 'node:crypto';
import pg from 'pg';
import { describe, expect, it } from 'vitest';
import { createInternalDb, createMigrator, internalMigrations, migrateAllDown } from '@openldr/db';
import { listInternalDataTables, migratorRunner, rebuildInternalDatabase, RESET_KEPT_TABLE, ResetBusyError, resetInternalData } from './danger';
import { loadPluginPatientRefKey, PLUGIN_PATIENT_REF_KEY } from './plugin-patient-ref';

// U4 of the Dec 8 CLI run, on a real Postgres: every internal migration runs down and up again, and
// the reference rows are as on a fresh install. Runs only when FACTORY_RESET_TEST_DATABASE_URL names
// a Postgres server it may make and drop a database on. Never point it at a database you keep.
const url = process.env.FACTORY_RESET_TEST_DATABASE_URL;
// A real 32-byte key, since the key loader checks its length.
const KEPT = Buffer.alloc(32, 7).toString('base64');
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
      await db.insertInto('app_settings').values({ key: PLUGIN_PATIENT_REF_KEY, value: KEPT })
        .onConflict((oc: any) => oc.column('key').doUpdateSet({ value: KEPT })).execute();

      await resetInternalData(db);

      expect(await counts()).toEqual(fresh);
      expect(await db.selectFrom('publishers').select('id').where('id', '=', 'pub-mine').executeTakeFirst()).toBeUndefined();
      expect((await db.selectFrom('app_settings').select('value').where('key', '=', PLUGIN_PATIENT_REF_KEY).executeTakeFirstOrThrow()).value).toBe(KEPT);
      const pending = (await createMigrator(db, internalMigrations).getMigrations()).filter((m) => !m.executedAt);
      expect(pending).toEqual([]);

      // Codex review of Task 3: a reset that stops after going down keeps the key in the held table,
      // committed, so a boot in between and the next reset still end on the original key.
      const migrator = createMigrator(db, internalMigrations);
      await expect(rebuildInternalDatabase(db, {
        downAll: () => migrateAllDown(migrator),
        upAll: async () => { throw new Error('the process stopped'); },
      })).rejects.toThrow('the process stopped');
      expect((await db.selectFrom(RESET_KEPT_TABLE).select('value').executeTakeFirstOrThrow()).value).toBe(KEPT);
      // A normal start: migrations up, then the first key load puts the original back. No second reset,
      // so a row written after the start stays.
      const boot = await createMigrator(db, internalMigrations).migrateToLatest();
      if (boot.error) throw boot.error;
      await db.insertInto('app_settings').values({ key: 'lab.name', value: 'Written after' }).execute();
      expect((await loadPluginPatientRefKey(db)).toString('utf8')).not.toBe('');
      expect((await db.selectFrom('app_settings').select('value').where('key', '=', PLUGIN_PATIENT_REF_KEY).executeTakeFirstOrThrow()).value).toBe(KEPT);
      expect((await db.selectFrom('app_settings').select('value').where('key', '=', 'lab.name').executeTakeFirstOrThrow()).value).toBe('Written after');
      expect(await listInternalDataTables(db)).not.toContain(RESET_KEPT_TABLE);

      // A key load while a reset is under way waits for it (Codex review of Task 3): pause the reset
      // after it has held the key aside, load the key on another connection, then let the reset go on.
      let staged!: () => void;
      let release!: () => void;
      const isStaged = new Promise<void>((r) => { staged = r; });
      const gate = new Promise<void>((r) => { release = r; });
      const paused = resetInternalData(db, (conn) => {
        const real = migratorRunner(createMigrator(conn, internalMigrations));
        return { async downAll() { staged(); await gate; await real.downAll(); }, upAll: () => real.upAll() };
      });
      await isStaged;
      expect(Number((await db.selectFrom(RESET_KEPT_TABLE).select((eb: any) => eb.fn.countAll().as('n')).executeTakeFirstOrThrow()).n)).toBe(1);
      let loaded: string | undefined;
      const loading = loadPluginPatientRefKey(db).then((k) => { loaded = k.toString('base64'); });
      await new Promise((r) => setTimeout(r, 500));
      expect(loaded).toBeUndefined();
      expect(Number((await db.selectFrom(RESET_KEPT_TABLE).select((eb: any) => eb.fn.countAll().as('n')).executeTakeFirstOrThrow()).n)).toBe(1);
      release();
      await paused;
      await loading;
      expect(loaded).toBe(KEPT);
      expect((await db.selectFrom('app_settings').select('value').where('key', '=', PLUGIN_PATIENT_REF_KEY).executeTakeFirstOrThrow()).value).toBe(KEPT);

      // Two resets asked for at once: one runs, the other is refused before it touches anything.
      const both = await Promise.allSettled([resetInternalData(db), resetInternalData(db)]);
      expect(both.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
      const refused = both.find((r) => r.status === 'rejected') as PromiseRejectedResult;
      expect(refused.reason).toBeInstanceOf(ResetBusyError);
      expect(await counts()).toEqual(fresh);
      expect((await db.selectFrom('app_settings').select('value').where('key', '=', PLUGIN_PATIENT_REF_KEY).executeTakeFirstOrThrow()).value).toBe(KEPT);
    } finally {
      await internal.close();
      await admin.query(`drop database "${name}" with (force)`);
      await admin.end();
    }
  }, 300_000);
});
