import { loadConfig } from '@openldr/config';
import {
  createAppContext, loadQueryDatasetContext, queryDatasetEligibility, recordAuditEvent, type DatasetBuildResult,
} from '@openldr/bootstrap';
import { createCustomQueryStore, queryLockKey, referenceCapture, withAdvisoryLock } from '@openldr/db';
import { cliActor } from './cli-actor';
import { redactError } from './redact-error';
import { servedCaller } from './served-caller';

export interface QueryDatasetOpts {
  /** The dataset name. The table is dataset.q_<name>. */
  name: string;
  json: boolean;
}

/**
 * `openldr query dataset <query-name> --name <name> [--json]`
 *
 * Saves a custom query as the dataset `q_<name>` (save a query as a dataset design), as the Query page's
 * Save as dataset does: under the same per-query lock, with the same eligibility rule and the same
 * dataset service. Exits 1 when the query is unknown, may not become a dataset, the name is taken, or
 * the first build fails.
 */
export async function runQueryDataset(queryName: string, opts: QueryDatasetOpts): Promise<number> {
  const fail = (msg: string): number => {
    if (opts.json) process.stdout.write(JSON.stringify({ error: msg }) + '\n');
    else process.stderr.write(`query dataset failed: ${msg}\n`);
    return 1;
  };

  const ctx = await createAppContext(loadConfig());
  try {
    // The route needs query.run and query.manage (query-routes.ts, MANAGE); a served caller needs both
    // here too. A local run is the machine's operator and is not checked.
    const caller = await servedCaller(ctx);
    if (caller !== 'local' && !(caller?.capabilities.includes('query.run') && caller.capabilities.includes('query.manage'))) {
      return fail('saving a query as a dataset needs query.run and query.manage');
    }
    const queries = createCustomQueryStore(ctx.internalDb, referenceCapture);
    const found = await queries.getByName(queryName);
    if (!found) return fail(`no saved query named ${queryName}`);

    let result: DatasetBuildResult | null = null;
    let refusal: string | null = null;
    await withAdvisoryLock(ctx.cfg.INTERNAL_DATABASE_URL, queryLockKey(found.id), async () => {
      // Read again under the lock, as the route does: an edit or a delete cannot land in between.
      const q = await queries.get(found.id);
      if (!q) { refusal = `no saved query named ${queryName}`; return; }
      const verdict = queryDatasetEligibility(q, await loadQueryDatasetContext({
        internalDb: ctx.internalDb, connectors: ctx.connectors, targetStoreAdapter: ctx.cfg.TARGET_STORE_ADAPTER,
      }));
      if (!verdict.ok) { refusal = `this query cannot be saved as a dataset: ${verdict.reason}`; return; }
      const saved = await ctx.warehouseDatasets.saveForQuery(q.id, q.sql, opts.name);
      result = saved;
      await recordAuditEvent(ctx, cliActor(), {
        action: 'dataset.createFromQuery', entityType: 'dataset', entityId: saved.name,
        metadata: { queryId: q.id, queryName: q.name, ...saved },
      });
    });
    if (refusal) return fail(refusal);
    const done = result as DatasetBuildResult | null;
    if (!done) return fail('nothing was saved');
    if (opts.json) {
      // One JSON object, the build result, whether the build worked or not; the exit code says which.
      process.stdout.write(JSON.stringify(done) + '\n');
      return done.ok ? 0 : 1;
    }
    if (!done.ok) return fail(`dataset ${done.name}: saved, but its first build failed: ${done.error ?? ''}`);
    process.stdout.write(`dataset ${done.name}: built (${done.rows ?? 0} rows, ${done.ms ?? 0} ms)\n`);
    return 0;
  } catch (e) {
    return fail(redactError(e));
  } finally {
    await ctx.close();
  }
}
