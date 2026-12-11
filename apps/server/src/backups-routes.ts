import type { FastifyInstance, FastifyReply } from 'fastify';
import type { AppContext, BackupSchedule } from '@openldr/bootstrap';
import {
  BackupBusyError, BackupNotFoundError, BackupRefusedError, BackupRuleError, BackupUnavailableError, labTimeZone,
} from '@openldr/bootstrap';
import { requireCapability } from './rbac';
import { actorFromRequest } from './audit-helper';

/**
 * Settings > Backups and `openldr backup` in served mode (design 2026-12-11-openldr-backup). All
 * behind `backups.manage`. The rules live in `ctx.backups`; these routes only carry the answers.
 */

/** Turns a service error into the answer, or rethrows what it does not know. */
function refused(reply: FastifyReply, err: unknown): { error: string } {
  if (err instanceof BackupBusyError) { reply.code(409); return { error: err.message }; }
  if (err instanceof BackupRefusedError || err instanceof BackupRuleError) { reply.code(400); return { error: err.message }; }
  if (err instanceof BackupNotFoundError) { reply.code(404); return { error: 'not-found' }; }
  if (err instanceof BackupUnavailableError) { reply.code(503); return { error: err.message }; }
  throw err;
}

export function registerBackupRoutes(app: FastifyInstance<any, any, any, any>, ctx: AppContext): void {
  const guard = { preHandler: requireCapability('backups.manage') };

  app.get('/api/backups', guard, async (_req, reply) => {
    reply.header('Cache-Control', 'no-store');
    try { return await ctx.backups.list(); } catch (err) { return refused(reply, err); }
  });

  app.post('/api/backups', guard, async (req, reply) => {
    try {
      // Studio asks for ?background=1: a backup takes longer than the gateway's 120 s read timeout, so
      // the answer comes once the run has begun and the page watches the list. The CLI waits.
      if ((req.query as { background?: string }).background === '1') {
        const started = await ctx.backups.start(actorFromRequest(req));
        reply.code(202);
        return started;
      }
      const entry = await ctx.backups.run(actorFromRequest(req));
      reply.code(201);
      return entry;
    } catch (err) { return refused(reply, err); }
  });

  app.get('/api/backups/schedule', guard, async (_req, reply) => {
    reply.header('Cache-Control', 'no-store');
    try {
      const s = await ctx.backups.getSchedule();
      return { ...s, timezone: (await labTimeZone(ctx.labIdentity)) ?? null };
    } catch (err) { return refused(reply, err); }
  });

  app.put('/api/backups/schedule', guard, async (req, reply) => {
    try { return await ctx.backups.setSchedule(req.body as BackupSchedule, actorFromRequest(req)); } catch (err) { return refused(reply, err); }
  });

  app.get<{ Params: { name: string } }>('/api/backups/:name/download', guard, async (req, reply) => {
    try {
      const tar = await ctx.backups.open(req.params.name, actorFromRequest(req));
      reply.header('Content-Type', 'application/x-tar');
      reply.header('Content-Disposition', `attachment; filename="openldr-backup-${req.params.name}.tar"`);
      reply.header('Cache-Control', 'no-store');
      return reply.send(tar);
    } catch (err) { return refused(reply, err); }
  });
}
