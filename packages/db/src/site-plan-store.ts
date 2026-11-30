import { type Kysely, sql } from 'kysely';
import type { InternalSchema } from './schema/internal';

// Central management slice 2, central side: the plan IT keeps for each site (migration 148) and
// what the site last said about it. The plan and the result are `unknown` here because
// @openldr/db does not depend on @openldr/sync; bootstrap parses them.

export interface SitePlanRow { siteId: string; revision: number; plan: unknown; savedAt: Date; savedBy: string | null }
export interface SitePlanResultRow { revision: number; result: unknown; receivedAt: Date }

export interface SitePlanStore {
  get(siteId: string): Promise<SitePlanRow | undefined>;
  /** Saves and returns the new revision: 1 for a first plan, else the stored one plus 1. One statement. */
  save(siteId: string, plan: unknown, savedBy: string | null): Promise<number>;
  getResult(siteId: string): Promise<SitePlanResultRow | undefined>;
  /** Keeps the result only when its revision is at least the stored one. Returns whether it was kept. */
  putResult(siteId: string, revision: number, result: unknown): Promise<boolean>;
}

const json = (v: unknown): unknown => (typeof v === 'string' ? JSON.parse(v) : v);

export function createSitePlanStore(db: Kysely<InternalSchema>): SitePlanStore {
  return {
    async get(siteId) {
      const r = await db.selectFrom('site_plans').selectAll().where('site_id', '=', siteId).executeTakeFirst();
      return r
        ? { siteId: r.site_id, revision: Number(r.revision), plan: json(r.plan), savedAt: r.saved_at, savedBy: r.saved_by }
        : undefined;
    },
    async save(siteId, plan, savedBy) {
      const body = JSON.stringify(plan);
      // One upsert, so two saves at once cannot both take the same revision.
      const r = await db
        .insertInto('site_plans')
        .values({ site_id: siteId, revision: 1, plan: body, saved_by: savedBy })
        .onConflict((oc) => oc.column('site_id').doUpdateSet({
          revision: sql`site_plans.revision + 1`,
          plan: body,
          saved_at: sql`now()`,
          saved_by: savedBy,
        }))
        .returning('revision')
        .executeTakeFirstOrThrow();
      return Number(r.revision);
    },
    async getResult(siteId) {
      const r = await db.selectFrom('site_plan_results').selectAll().where('site_id', '=', siteId).executeTakeFirst();
      return r ? { revision: Number(r.revision), result: json(r.result), receivedAt: r.received_at } : undefined;
    },
    async putResult(siteId, revision, result) {
      const body = JSON.stringify(result);
      // Two statements, each atomic. The insert writes this result when the site has none, and never
      // fails when two first results arrive at once. It writes the real revision, so a stop between
      // the two statements leaves a consistent row. The conditional update then keeps this result
      // only when no newer revision is stored; its row count says whether it was kept (it also
      // matches the row the insert just wrote).
      await db
        .insertInto('site_plan_results')
        .values({ site_id: siteId, revision, result: body })
        .onConflict((oc) => oc.column('site_id').doNothing())
        .execute();
      const u = await db
        .updateTable('site_plan_results')
        .set({ revision, result: body, received_at: sql`now()` })
        .where('site_id', '=', siteId)
        .where('revision', '<=', revision)
        .executeTakeFirst();
      return Number(u.numUpdatedRows) > 0;
    },
  };
}
