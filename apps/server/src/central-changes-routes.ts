import type { FastifyInstance } from 'fastify';
import {
  applyDeps, applySitePlan, declineSitePlan, planDifference, planDifferenceDeps, StalePlanError, type AppContext,
  approveSiteJob, declineSiteJob, jobDeps,
} from '@openldr/bootstrap';
import { parseSitePlan, parseSiteJob } from '@openldr/sync';
import { requireCapability } from './rbac';

// Central management slice 2, site side: a site administrator sees the changes central plans for
// this site, and approves or declines them. Nothing central sends is applied any other way.
const APPROVE = { preHandler: requireCapability('central.approve') };

export function registerCentralChangesRoutes(app: FastifyInstance<any, any, any, any>, ctx: AppContext): void {
  // A decision's result goes to central at once, not at the next sync: the plan worker sends results
  // before it asks for anything. Without sync on, there is no worker and nothing to send.
  const sendResultsNow = (): void => { ctx.syncRuntime.planWorker()?.trigger(); };

  // Slice 3: the user jobs this site received, newest state first as stored. Never a password.
  const jobsView = async () => (await ctx.receivedJobs.list()).map((r) => ({
    id: r.id, job: parseSiteJob(r.job), receivedAt: r.receivedAt.toISOString(), state: r.state, result: r.result,
  }));

  app.get('/api/central-changes', APPROVE, async () => {
    const row = await ctx.receivedPlan.get();
    const jobs = await jobsView();
    if (!row) return { revision: null, jobs };
    const plan = parseSitePlan(row.plan);
    // The changes are worked out only while they can still be approved; afterwards the result says
    // what happened.
    const open = row.state === 'waiting' || row.state === 'failed';
    const steps = open && plan ? await planDifference(planDifferenceDeps(ctx), plan) : [];
    // Slice 4: while OpenLDR updates, the page names the version it updates to.
    const updating = row.state === 'updating' && plan?.openldrVersion ? { updatingTo: plan.openldrVersion } : {};
    return { revision: row.revision, receivedAt: row.receivedAt.toISOString(), state: row.state, ...updating, steps, result: row.result, jobs };
  });

  // A positive whole number that fits received_plan.revision (a Postgres integer).
  const revisionOf = (raw: string): number | null => {
    if (!/^[1-9]\d{0,9}$/.test(raw)) return null;
    const n = Number(raw);
    return n <= 2147483647 ? n : null;
  };
  const reviewedOf = (raw: unknown): Record<string, string[]> | null => {
    if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return null;
    const out: Record<string, string[]> = {};
    for (const [id, caps] of Object.entries(raw)) {
      if (!Array.isArray(caps) || !caps.every((c) => typeof c === 'string')) return null;
      out[id] = caps;
    }
    return out;
  };
  const conflict = async (e: unknown, reply: { code(n: number): { send(b: unknown): unknown } }) => {
    if (!(e instanceof StalePlanError) && (e as Error)?.name !== 'StalePlanError') throw e;
    const row = await ctx.receivedPlan.get();
    return reply.code(409).send({ error: row?.state === 'applying' ? 'busy' : 'stale' });
  };

  app.post('/api/central-changes/:revision/approve', APPROVE, async (req, reply) => {
    const revision = revisionOf((req.params as { revision: string }).revision);
    if (revision === null) return reply.code(400).send({ error: 'invalid revision' });
    // The permissions the approver was shown for each plugin. Approval acknowledges no more.
    const raw = (req.body as { reviewed?: unknown } | undefined)?.reviewed ?? {};
    const reviewed = reviewedOf(raw);
    if (!reviewed) return reply.code(400).send({ error: 'reviewed must map each plugin id to the permissions shown' });
    const u = req.user!;
    try {
      const out = await applySitePlan(applyDeps(ctx), revision, { id: u.id, name: u.username, capabilities: u.capabilities }, reviewed);
      sendResultsNow();
      return out;
    } catch (e) {
      return conflict(e, reply);
    }
  });

  app.post('/api/central-changes/:revision/decline', APPROVE, async (req, reply) => {
    const revision = revisionOf((req.params as { revision: string }).revision);
    if (revision === null) return reply.code(400).send({ error: 'invalid revision' });
    const u = req.user!;
    try {
      const out = await declineSitePlan(applyDeps(ctx), revision, { id: u.id, name: u.username });
      sendResultsNow();
      return out;
    } catch (e) {
      return conflict(e, reply);
    }
  });

  // Slice 3: approve or decline one user job. The approver also needs the site's own user
  // permission for the job; the job checks that. The answer is the only place the password is
  // shown at the site, so it is never cached.
  const JOB_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  const jobConflict = (e: unknown, reply: { code(n: number): { send(b: unknown): unknown } }) => {
    const name = (e as Error)?.name;
    if (name === 'StaleJobError') return reply.code(409).send({ error: 'stale' });
    if (name === 'JobBusyError') return reply.code(409).send({ error: 'busy' });
    if (name === 'JobNotAllowedError') return reply.code(403).send({ error: (e as Error).message });
    throw e;
  };

  app.post('/api/central-changes/jobs/:jobId/approve', APPROVE, async (req, reply) => {
    const { jobId } = req.params as { jobId: string };
    reply.header('cache-control', 'no-store');
    if (!JOB_ID.test(jobId)) return reply.code(400).send({ error: 'invalid job id' });
    const u = req.user!;
    try {
      const out = await approveSiteJob(jobDeps(ctx), jobId.toLowerCase(), { id: u.id, name: u.username, capabilities: u.capabilities });
      sendResultsNow();
      return out;
    } catch (e) {
      return jobConflict(e, reply);
    }
  });

  app.post('/api/central-changes/jobs/:jobId/decline', APPROVE, async (req, reply) => {
    const { jobId } = req.params as { jobId: string };
    if (!JOB_ID.test(jobId)) return reply.code(400).send({ error: 'invalid job id' });
    const u = req.user!;
    try {
      const out = await declineSiteJob(jobDeps(ctx), jobId.toLowerCase(), { id: u.id, name: u.username });
      sendResultsNow();
      return out;
    } catch (e) {
      return jobConflict(e, reply);
    }
  });
}
