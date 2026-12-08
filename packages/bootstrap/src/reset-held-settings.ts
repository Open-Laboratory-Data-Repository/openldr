import { type Kysely, sql } from 'kysely';

/** Not made by a migration, so going down leaves it. A factory reset holds the kept settings here
 *  while the migrations run down and up, so a reset that stops part way does not lose them. */
export const RESET_KEPT_TABLE = 'reset_kept_settings';

export async function heldTableExists(db: Kysely<any>): Promise<boolean> {
  const row = await db.selectFrom('information_schema.tables').select('table_name')
    .where('table_schema', '=', 'public').where('table_name', '=', RESET_KEPT_TABLE).executeTakeFirst();
  return row !== undefined;
}

/** Put the held settings back over whatever is in app_settings now, in one transaction, then drop
 *  the holding table. No-op when there is no holding table. Rows written since are left alone. */
export async function restoreHeldSettings(db: Kysely<any>): Promise<boolean> {
  if (!(await heldTableExists(db))) return false;
  await db.transaction().execute(async (trx) => {
    const rows = await trx.selectFrom(RESET_KEPT_TABLE).selectAll().execute();
    if (rows.length) {
      await trx.deleteFrom('app_settings').where('key', 'in', rows.map((r) => r.key)).execute();
      await trx.insertInto('app_settings').values(rows.map((r) => ({ ...r, updated_at: r.updated_at ?? new Date() }))).execute();
    }
    await trx.schema.dropTable(RESET_KEPT_TABLE).execute();
  });
  return true;
}

/** Any fixed number: the Postgres advisory lock a factory reset holds from start to end. */
export const RESET_LOCK = 7_302_118_441;

/** Runs fn on one connection holding the reset lock. 'try' gives null without running fn when the
 *  lock is held elsewhere; 'wait' waits for it. */
export type ResetLock = <T>(db: Kysely<any>, mode: 'try' | 'wait', fn: (conn: Kysely<any>) => Promise<T>) => Promise<T | null>;

export const advisoryResetLock: ResetLock = (db, mode, fn) =>
  db.connection().execute(async (conn) => {
    if (mode === 'wait') {
      await sql`select pg_advisory_lock(${RESET_LOCK})`.execute(conn);
    } else {
      const got = await sql<{ ok: boolean }>`select pg_try_advisory_lock(${RESET_LOCK}) as ok`.execute(conn);
      if (!got.rows[0]?.ok) return null;
    }
    try {
      return await fn(conn);
    } finally {
      await sql`select pg_advisory_unlock(${RESET_LOCK})`.execute(conn);
    }
  });

/** For pg-mem, which has no advisory locks: runs fn on the same handle with no lock. Tests only. */
export const noResetLock: ResetLock = async (db, _mode, fn) => fn(db);
