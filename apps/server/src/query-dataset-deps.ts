import { sql } from 'kysely';
import { loadQueryDatasetContext, queryDatasetEligibility, type AppContext } from '@openldr/bootstrap';
import type { QueryRouteDeps } from './query-routes';

/** The query routes' view of saved-query datasets (save a query as a dataset design), built from the
 *  app context. Kept apart from app.ts so it can be tested on its own. */
export function queryDatasetDeps(
  ctx: Pick<AppContext, 'internalDb' | 'connectors' | 'cfg' | 'warehouseDatasets'>,
): NonNullable<QueryRouteDeps['queryDatasets']> {
  const context = () => loadQueryDatasetContext({
    internalDb: ctx.internalDb, connectors: ctx.connectors, targetStoreAdapter: ctx.cfg.TARGET_STORE_ADAPTER,
  });
  return {
    // A session advisory lock on the internal database, held on one connection while `fn` runs. Every
    // process (the server, a CLI command) takes the same lock for the same query.
    guard: (queryId, fn) => ctx.internalDb.connection().execute(async (conn) => {
      const key = `openldr.query.${queryId}`;
      await sql`select pg_advisory_lock(hashtext(${key}))`.execute(conn);
      try {
        return await fn();
      } finally {
        await sql`select pg_advisory_unlock(hashtext(${key}))`.execute(conn).catch(() => undefined);
      }
    }),
    states: async (queries) => {
      const [qctx, all] = await Promise.all([context(), ctx.warehouseDatasets.list()]);
      // A dataset being deleted is not shown as the query's.
      const owned = new Map(all.filter((d) => d.sourceQueryId && !d.deleting).map((d) => [d.sourceQueryId!, d.name]));
      return new Map(queries.map((q) => {
        const verdict = queryDatasetEligibility(q, qctx);
        return [q.id, { dataset: owned.get(q.id) ?? null, refusal: verdict.ok ? null : verdict.reason }];
      }));
    },
    refusal: async (q) => {
      const verdict = queryDatasetEligibility(q, await context());
      return verdict.ok ? null : verdict.reason;
    },
    save: (queryId, sql, name) => ctx.warehouseDatasets.saveForQuery(queryId, sql, name),
    follow: (queryId, sql, params) => ctx.warehouseDatasets.followQuery(queryId, sql, params),
    remove: (queryId) => ctx.warehouseDatasets.removeForQuery(queryId),
  };
}
