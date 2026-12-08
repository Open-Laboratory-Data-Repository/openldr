import { type Kysely, type Migrator, sql } from 'kysely';
import { createMigrator, internalMigrations, migrateAllDown } from '@openldr/db';
import type { InternalSchema } from '@openldr/db';
import { PLUGIN_PATIENT_REF_KEY } from './plugin-patient-ref';
import { heldTableExists, RESET_KEPT_TABLE, restoreHeldSettings } from './reset-held-settings';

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

export { RESET_KEPT_TABLE };

/** Factory reset (U4 of the Dec 8 CLI run): rebuild the internal database from the migrations, so
 *  the reference rows they write (publishers, code systems, value sets, role capabilities) are back
 *  as on a fresh install. A truncate removed them and nothing wrote them back. Keeps
 *  RESET_KEPT_SETTING_KEYS. If going down fails part way, it still goes up again and puts the kept
 *  settings back before throwing, so the server is never left without its tables or its keys. */
export async function rebuildInternalDatabase(db: Kysely<InternalSchema>, runner: MigrationRunner): Promise<void> {
  const any = db as unknown as Kysely<any>;
  if (!(await heldTableExists(any))) {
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
    await restoreHeldSettings(any);
  }
}

/** Thrown when a factory reset is asked for while another one is running. */
export class ResetBusyError extends Error {
  constructor() {
    super('A factory reset is already running. Wait for it to finish.');
    this.name = 'ResetBusyError';
  }
}

/** Any fixed number: the advisory lock that lets one factory reset run at a time. */
const RESET_LOCK = 7_302_118_441;

/** The factory reset's database step: empty every table (some are not made by a migration), then
 *  rebuild from the migrations so their reference rows are back. Returns the tables emptied. It runs
 *  on one connection holding a Postgres advisory lock, so a second reset is refused, not run
 *  alongside (Codex review of Task 3). */
export async function resetInternalData(db: Kysely<InternalSchema>): Promise<string[]> {
  return db.connection().execute(async (conn) => {
    const got = await sql<{ ok: boolean }>`select pg_try_advisory_lock(${RESET_LOCK}) as ok`.execute(conn);
    if (!got.rows[0]?.ok) throw new ResetBusyError();
    try {
      const wiped = await wipeInternalDatabase(conn);
      await rebuildInternalDatabase(conn, migratorRunner(createMigrator(conn, internalMigrations)));
      return wiped;
    } finally {
      await sql`select pg_advisory_unlock(${RESET_LOCK})`.execute(conn);
    }
  });
}
