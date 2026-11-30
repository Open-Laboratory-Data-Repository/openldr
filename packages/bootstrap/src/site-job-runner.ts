import type { Logger } from '@openldr/core';
import type { ReceivedJobStore } from '@openldr/db';
import { parseJobResult, parseSiteJob, type CycleResult, type JobResult, type SiteJob } from '@openldr/sync';

// Central management slice 3, site side: on the sync timer, send central every job result it is
// owed, then fetch the site's open jobs. Nothing here runs a job: each one waits for a site admin.
// Like the plan worker, no failure here may fail or slow a sync cycle. A temporary password is
// unsealed only to send it, and never logged.

export interface SiteJobRunnerDeps {
  getToken: () => Promise<string>;
  fetchJobs: (token: string) => Promise<{ jobs: unknown[] }>;
  /** Throws on a non-2xx answer, with the HTTP status on the error as `status`. */
  sendResult: (result: JobResult, token: string) => Promise<'stored' | 'already'>;
  store: ReceivedJobStore;
  /** Opens a sealed password (ctx.decryptSecret). */
  unseal: (sealed: string) => string;
  /** New jobs now wait for a site admin. */
  onNewJobs: (ids: string[]) => Promise<void>;
  logger: Logger;
}

export function createSiteJobRunner(deps: SiteJobRunnerDeps): { runCycle(): Promise<CycleResult> } {
  let olderCentralLogged = false;
  const done: CycleResult = { outcome: 'drained', applied: 0 };
  // Only the message and status of an error are logged: never a request body.
  const failed = (what: string, err: unknown): void => {
    if ((err as { status?: unknown }).status === 404) {
      if (!olderCentralLogged) deps.logger.debug({}, 'site jobs: central has no job routes (older central); skipping');
      olderCentralLogged = true;
      return;
    }
    deps.logger.warn({ err: (err as Error).message, what }, 'site jobs: will try again at the next cycle');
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

      // Results first: central learns what happened before the site asks for more.
      try {
        for (const { row, secret } of await deps.store.outbound()) {
          const result = parseJobResult({ ...(row.result as object), temporaryPassword: secret === null ? null : deps.unseal(secret) });
          if (!result || row.resultAt === null) {
            deps.logger.warn({ jobId: row.id }, 'site jobs: a stored result cannot be read; it is not sent');
            continue;
          }
          await deps.sendResult(result, token);
          await deps.store.markSent(row.id, row.resultAt);
        }
      } catch (err) {
        failed('send result', err);
      }

      try {
        const { jobs } = await deps.fetchJobs(token);
        const parsed = (Array.isArray(jobs) ? jobs : []).map(parseSiteJob).filter((j): j is SiteJob => j !== null);
        const added = await deps.store.receive(parsed);
        if (added.length > 0) await deps.onNewJobs(added);
      } catch (err) {
        failed('fetch jobs', err);
      }
      return done;
    },
  };
}
