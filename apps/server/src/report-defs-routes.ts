import type { FastifyInstance } from 'fastify';
import { createReportDef, type AppContext } from '@openldr/bootstrap';
import { ReportDefSchema } from '@openldr/reporting';
import { recordAudit } from './audit-helper';
import { requireCapability } from './rbac';

export function registerReportDefRoutes(
  app: FastifyInstance<any, any, any, any>, ctx: AppContext,
): void {
  const MANAGE = { preHandler: requireCapability('reports.edit_templates') };
  const VIEW = { preHandler: requireCapability('reports.view') };

  app.get('/api/report-defs', VIEW, async () => ctx.reportDefs.list());

  app.get('/api/report-defs/:id', VIEW, async (req, reply) => {
    const { id } = req.params as { id: string };
    const r = await ctx.reportDefs.get(id);
    if (!r) { reply.code(404); return { error: 'not found' }; }
    return r;
  });

  // The same function `openldr report-def add` calls (bootstrap report-admin.ts).
  app.post('/api/report-defs', MANAGE, async (req, reply) => {
    const r = await createReportDef(ctx, req.body);
    if (r.audit) await recordAudit(ctx, req, r.audit);
    reply.code(r.status);
    return r.body;
  });

  app.put('/api/report-defs/:id', MANAGE, async (req, reply) => {
    const { id } = req.params as { id: string };
    const p = ReportDefSchema.safeParse(req.body);
    if (!p.success) { reply.code(400); return { error: p.error.message }; }
    const before = await ctx.reportDefs.get(id);
    if (!before) { reply.code(404); return { error: 'not found' }; }
    const after = await ctx.reportDefs.update(id, p.data as never);
    await recordAudit(ctx, req, { action: 'report-def.update', entityType: 'report-def', entityId: id, before, after });
    return after;
  });

  app.delete('/api/report-defs/:id', MANAGE, async (req, reply) => {
    const { id } = req.params as { id: string };
    const before = await ctx.reportDefs.get(id);
    if (!before) { reply.code(404); return { error: 'not found' }; }
    await ctx.reportDefs.remove(id);
    await recordAudit(ctx, req, { action: 'report-def.delete', entityType: 'report-def', entityId: id, before, after: null });
    reply.code(204);
    return null;
  });
}
