import { type Kysely, type Migrator, sql } from 'kysely';
import { createMigrator, internalMigrations, migrateAllDown } from '@openldr/db';
import type { InternalSchema } from '@openldr/db';
import { PLUGIN_PATIENT_REF_KEY } from './plugin-patient-ref';

/** Kysely's own bookkeeping — never truncate these or migration tracking breaks. */
export const RESERVED_TABLES = ['kysely_migration', 'kysely_migration_lock'] as const;

/** Build a single CASCADE TRUNCATE over `tables` (identifiers quoted). Null when empty. */
export function buildTruncateSql(tables: string[]): string | null {
  if (tables.length === 0) return null;
  const list = tables.map((t) => `"${t.replace(/"/g, '""')}"`).join(', ');
  return `TRUNCATE ${list} RESTART IDENTITY CASCADE`;
}

/** Every user/public table in the internal DB except the reserved migration tables. */
export async function listInternalDataTables(db: Kysely<InternalSchema>): Promise<string[]> {
  const rows = await sql<{ tablename: string }>`
    select tablename from pg_tables where schemaname = 'public'
  `.execute(db);
  return dataTables(rows.rows.map((r) => r.tablename));
}

/** The tables a wipe empties: all but kysely's bookkeeping and the settings a factory reset holds aside. */
export function dataTables(all: string[]): string[] {
  return all.filter((t) => !RESERVED_TABLES.includes(t as never) && t !== RESET_KEPT_TABLE);
}

/** Truncate the given tables in one CASCADE statement. No-op when the list is empty. */
export async function truncateTables(db: Kysely<InternalSchema>, tables: string[]): Promise<void> {
  const stmt = buildTruncateSql(tables);
  if (!stmt) return;
  await sql.raw(stmt).execute(db);
}

/** Factory reset: wipe ALL internal-DB data (except kysely bookkeeping). Reseed is done by
 *  the caller via seedDatabase(). Does NOT touch the external target store or Keycloak. */
export async function wipeInternalDatabase(db: Kysely<InternalSchema>): Promise<string[]> {
  const tables = await listInternalDataTables(db);
  await wipeTables(db, tables);
  return tables;
}

/** app_settings rows a factory reset keeps. The plugin patient ref key: plugin schemas keep their
 *  rows through a reset, and the refs stored in them only open with this key. Keeping the row also
 *  keeps the running process's cached key right. */
export const RESET_KEPT_SETTING_KEYS: readonly string[] = [PLUGIN_PATIENT_REF_KEY];

/** Truncate `tables` in one transaction, putting the kept app_settings rows back. */
export async function wipeTables(db: Kysely<InternalSchema>, tables: string[]): Promise<void> {
  await db.transaction().execute(async (trx) => {
    const kept = tables.includes('app_settings')
      ? await trx.selectFrom('app_settings').selectAll().where('key', 'in', [...RESET_KEPT_SETTING_KEYS]).execute()
      : [];
    await truncateTables(trx, tables);
    if (kept.length) await trx.insertInto('app_settings').values(kept).execute();
  });
}

/** Clear the audit log + workflow run history only. */
export async function clearAuditAndRunHistory(db: Kysely<InternalSchema>): Promise<void> {
  await truncateTables(db, ['audit_events', 'workflow_runs']);
}

/** Runs every migration down to nothing, and up again. In production this wraps kysely's Migrator
 *  (`migratorRunner`); a test can run each migration's own up and down. */
export interface MigrationRunner {
  downAll(): Promise<void>;
  upAll(): Promise<void>;
}

export function migratorRunner(migrator: Migrator): MigrationRunner {
  return {
    downAll: () => migrateAllDown(migrator),
    async upAll() {
      const { error } = await migrator.migrateToLatest();
      if (error) throw error;
    },
  };
}

/** Not made by a migration, so going down leaves it. It holds the kept settings while the
 *  migrations run down and up, so a reset that stops part way does not lose them: the next factory
 *  reset finds them here and puts them back over whatever the boot in between wrote. */
export const RESET_KEPT_TABLE = 'reset_kept_settings';

/** Factory reset (U4 of the Dec 8 CLI run): rebuild the internal database from the migrations, so
 *  the reference rows they write (publishers, code systems, value sets, role capabilities) are back
 *  as on a fresh install. A truncate removed them and nothing wrote them back. Keeps
 *  RESET_KEPT_SETTING_KEYS. If going down fails part way, it still goes up again and puts the kept
 *  settings back before throwing, so the server is never left without its tables or its keys. */
export async function rebuildInternalDatabase(db: Kysely<InternalSchema>, runner: MigrationRunner): Promise<void> {
  const any = db as unknown as Kysely<any>;
  const held = await any.selectFrom('information_schema.tables').select('table_name')
    .where('table_schema', '=', 'public').where('table_name', '=', RESET_KEPT_TABLE).executeTakeFirst();
  if (!held) {
    await any.schema.createTable(RESET_KEPT_TABLE)
      .addColumn('key', 'text', (c) => c.primaryKey())
      .addColumn('value', 'text', (c) => c.notNull())
      .addColumn('updated_at', 'timestamptz')
      .addColumn('updated_by', 'text')
      .execute();
  }
  const kept = await db.selectFrom('app_settings').selectAll().where('key', 'in', [...RESET_KEPT_SETTING_KEYS]).execute();
  // A row already held is from a reset that stopped part way: that one is the original, so it wins.
  if (kept.length) await any.insertInto(RESET_KEPT_TABLE).values(kept).onConflict((oc) => oc.column('key').doNothing()).execute();
  try {
    await runner.downAll();
  } finally {
    await runner.upAll();
    await restoreKeptSettings(any);
  }
}

/** Put the held settings back over any default a migration wrote, in one transaction, then drop the
 *  holding table. */
async function restoreKeptSettings(db: Kysely<any>): Promise<void> {
  await db.transaction().execute(async (trx) => {
    const rows = await trx.selectFrom(RESET_KEPT_TABLE).selectAll().execute();
    if (rows.length) {
      await trx.deleteFrom('app_settings').where('key', 'in', rows.map((r) => r.key)).execute();
      await trx.insertInto('app_settings').values(rows).execute();
    }
    await trx.schema.dropTable(RESET_KEPT_TABLE).execute();
  });
}

/** The factory reset's database step: empty every table (some are not made by a migration), then
 *  rebuild from the migrations so their reference rows are back. Returns the tables emptied. */
export async function resetInternalData(db: Kysely<InternalSchema>): Promise<string[]> {
  const wiped = await wipeInternalDatabase(db);
  await rebuildInternalDatabase(db, migratorRunner(createMigrator(db, internalMigrations)));
  return wiped;
}
