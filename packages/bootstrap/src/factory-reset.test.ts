import { describe, expect, it } from 'vitest';
import { makeMigratedDb } from '@openldr/db/testing';
import type { Kysely } from 'kysely';
import { rebuildInternalDatabase, type MigrationRunner } from './danger';
import { PLUGIN_PATIENT_REF_KEY } from './plugin-patient-ref';

// U4 of the Dec 8 CLI run: a factory reset truncated the reference rows the migrations write, and
// nothing wrote them back. The reset now runs the migrations down and up again. pg-mem cannot drop
// and recreate a table (it keeps the primary key's name), so these tests use a stand-in runner; the
// real migrations are run by factory-reset.live.test.ts on a real Postgres.

/** Down empties app_settings; up writes one default, as a migration might. */
function standIn(db: Kysely<any>, steps: string[], opts: { downFails?: boolean } = {}): MigrationRunner {
  return {
    async downAll() {
      steps.push('down');
      await db.deleteFrom('app_settings').execute();
      if (opts.downFails) throw new Error('a down migration failed');
    },
    async upAll() {
      steps.push('up');
      await db.insertInto('app_settings').values({ key: PLUGIN_PATIENT_REF_KEY, value: 'migration-default' } as never).execute();
    },
  };
}

async function seeded() {
  const db = await makeMigratedDb();
  await db.deleteFrom('app_settings').where('key', 'in', [PLUGIN_PATIENT_REF_KEY, 'lab.name']).execute();
  await db.insertInto('app_settings').values([
    { key: PLUGIN_PATIENT_REF_KEY, value: 'kept-value' },
    { key: 'lab.name', value: 'Old Lab' },
  ] as never).execute();
  return db;
}

const settings = (db: Kysely<any>) =>
  db.selectFrom('app_settings').select(['key', 'value']).where('key', 'in', [PLUGIN_PATIENT_REF_KEY, 'lab.name']).execute();

describe('rebuildInternalDatabase (factory reset)', () => {
  it('runs the migrations down then up, and keeps the plugin patient ref key over a migration default', async () => {
    const db = await seeded();
    const steps: string[] = [];
    await rebuildInternalDatabase(db, standIn(db, steps));
    expect(steps).toEqual(['down', 'up']);
    expect(await settings(db)).toEqual([{ key: PLUGIN_PATIENT_REF_KEY, value: 'kept-value' }]);
  });

  it('still runs the migrations up when going down fails, then reports the failure', async () => {
    const db = await seeded();
    const steps: string[] = [];
    await expect(rebuildInternalDatabase(db, standIn(db, steps, { downFails: true }))).rejects.toThrow('a down migration failed');
    expect(steps).toEqual(['down', 'up']);
  });
});
