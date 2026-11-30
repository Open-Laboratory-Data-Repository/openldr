import type { FastifyInstance } from 'fastify';
import {
  applyDeps, applySitePlan, declineSitePlan, planDifference, planDifferenceDeps, StalePlanError, type AppContext,
} from '@openldr/bootstrap';
import { parseSitePlan } from '@openldr/sync';
import { requireCapability } from './rbac';

// Central management slice 2, site side: a site administrator sees the changes central plans for
// this site, and approves or declines them. Nothing central sends is applied any other way.
const APPROVE = { preHandler: requireCapability('central.approve') };

export function registerCentralChangesRoutes(app: FastifyInstance<any, any, any, any>, ctx: AppContext): void {
  app.get('/api/central-changes', APPROVE, async () => {
    const row = await ctx.receivedPlan.get();
    if (!row) return { revision: null };
    const plan = parseSitePlan(row.plan);
    // The changes are worked out only while they can still be approved; afterwards the result says
    // what happened.
    const open = row.state === 'waiting' || row.state === 'failed';
    const steps = open && plan ? await planDifference(planDifferenceDeps(ctx), plan) : [];
    return { revision: row.revision, receivedAt: row.receivedAt.toISOString(), state: row.state, steps, result: row.result };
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
      return await applySitePlan(applyDeps(ctx), revision, { id: u.id, name: u.username, capabilities: u.capabilities }, reviewed);
    } catch (e) {
      return conflict(e, reply);
    }
  });

  app.post('/api/central-changes/:revision/decline', APPROVE, async (req, reply) => {
    const revision = revisionOf((req.params as { revision: string }).revision);
    if (revision === null) return reply.code(400).send({ error: 'invalid revision' });
    const u = req.user!;
    try {
      return await declineSitePlan(applyDeps(ctx), revision, { id: u.id, name: u.username });
    } catch (e) {
      return conflict(e, reply);
    }
  });
}
