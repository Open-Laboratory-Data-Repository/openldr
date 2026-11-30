import type { Logger } from '@openldr/core';
import type { ReceivedPlanStore } from '@openldr/db';
import { parsePlanResult, parseSitePlan, type CycleResult, type PlanResult } from '@openldr/sync';

// Central management slice 2, site side: on the sync timer, send central the result it is owed,
// then ask for a newer plan. Nothing here applies anything: a plan only waits for a site admin.
// Like the report worker, no failure here may fail or slow a sync cycle.

export interface SitePlanRunnerDeps {
  fetchPlan: (haveRevision: number, token: string) => Promise<{ revision: number; plan: unknown } | { unchanged: true }>;
  /** Throws on a non-2xx answer, with the HTTP status on the error as `status`. */
  sendResult: (result: PlanResult, token: string) => Promise<void>;
  getToken: () => Promise<string>;
  store: ReceivedPlanStore;
  /** A newer plan now waits for approval. Audits central.plan.received. */
  onNewPlan: (revision: number) => Promise<void>;
  logger: Logger;
}

export function createSitePlanRunner(deps: SitePlanRunnerDeps): { runCycle(): Promise<CycleResult> } {
  let olderCentralLogged = false;
  const done: CycleResult = { outcome: 'drained', applied: 0 };
  const failed = (what: string, err: unknown): void => {
    if ((err as { status?: unknown }).status === 404) {
      // A central older than this site has no plan routes. Say so once, quietly.
      if (!olderCentralLogged) deps.logger.debug({}, 'site plan: central has no plan routes (older central); skipping');
      olderCentralLogged = true;
      return;
    }
    deps.logger.warn({ err: (err as Error).message, what }, 'site plan: will try again at the next cycle');
  };

  return {
    async runCycle() {
      let token: string;
      try {
        token = await deps.getToken();
      } catch (err) {
        failed('token', err);
        return done;
      }

      // The result central is owed goes first: a newer plan is refused until central has it.
      try {
        const row = await deps.store.get();
        if (row && row.result !== null && !row.resultSent && row.resultAt) {
          const result = parsePlanResult(row.result);
          if (result) {
            await deps.sendResult(result, token);
            await deps.store.markResultSent(row.revision, row.resultAt);
          }
        }
      } catch (err) {
        failed('send result', err);
      }

      try {
        const have = (await deps.store.get())?.revision ?? 0;
        const res = await deps.fetchPlan(have, token);
        if ('unchanged' in res) return done;
        // The revision crosses a trust boundary too: a positive whole number that fits the column.
        const revision = (res as { revision?: unknown }).revision;
        if (typeof revision !== 'number' || !Number.isSafeInteger(revision) || revision < 1 || revision > 2147483647) {
          deps.logger.warn({ revision: String(revision) }, 'site plan: central sent a revision this site cannot use; ignored');
          return done;
        }
        const plan = parseSitePlan(res.plan);
        if (!plan) {
          deps.logger.warn({ revision: res.revision }, 'site plan: central sent a plan this site cannot read; ignored');
          return done;
        }
        if (await deps.store.receive(res.revision, plan)) await deps.onNewPlan(res.revision);
      } catch (err) {
        failed('fetch plan', err);
      }
      return done;
    },
  };
}
