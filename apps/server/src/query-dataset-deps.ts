import { queryLockKey, withAdvisoryLock } from '@openldr/db';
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
    // A session lock on the internal database, taken on a connection of its own so a guard never waits
    // on the pool its own work needs. Every process takes the same lock for the same query.
    guard: (queryId, fn) => withAdvisoryLock(ctx.cfg.INTERNAL_DATABASE_URL, queryLockKey(queryId), fn),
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
