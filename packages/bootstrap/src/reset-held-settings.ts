import type { Kysely } from 'kysely';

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
