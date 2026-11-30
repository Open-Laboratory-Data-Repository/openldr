import type { FastifyInstance } from 'fastify';
import type { AppContext } from '@openldr/bootstrap';
import {
  listNotifications, markNotificationsRead, markAllNotificationsRead,
  getNotificationPrefs, saveNotificationPrefs, type NotificationPreference, type NotificationPriority,
} from '@openldr/bootstrap';
import { requireCapability } from './rbac';
import { readAppVersion } from './version';

const VIEW = { preHandler: requireCapability('notifications.view') };

function userId(req: { user?: { id?: string } }): string {
  return req.user?.id ?? 'anonymous';
}

export function registerNotificationRoutes(app: FastifyInstance<any, any, any, any>, ctx: AppContext): void {
  app.get('/api/notifications', VIEW, async (req) => {
    const q = req.query as Record<string, string>;
    try {
      const limit = Math.min(Math.max(Number(q.limit ?? 50) || 50, 1), 200);
      const offset = Math.max(Number(q.offset ?? 0) || 0, 0);
      // The bell's update entry is synthesised from cached state — see updateStateToNotification.
      // Its own catch: a failed update read must not blank the sync/audit rows the bell exists for.
      const updateState = await ctx.updateCheck.read(readAppVersion()).catch((err: unknown) => {
        ctx.logger.warn({ err }, 'update state read failed; notification feed continues without it');
        return undefined;
      });
      // Central management slice 2: a waiting plan revision, only for a user who may approve it.
      // Its own catch, for the same reason as the update read above.
      const mayApprove = req.user?.capabilities?.includes('central.approve') ?? false;
      const waiting = mayApprove
        ? await Promise.resolve(ctx.receivedPlan?.get()).catch((err: unknown) => {
          ctx.logger.warn({ err }, 'received plan read failed; notification feed continues without it');
          return undefined;
        })
        : undefined;
      // Slice 3: waiting user jobs from central count too.
      const jobs = mayApprove
        ? (await Promise.resolve(ctx.receivedJobs?.list()).catch((err: unknown) => {
          ctx.logger.warn({ err }, 'received jobs read failed; notification feed continues without them');
          return undefined;
        }) ?? []).filter((j) => j.state === 'waiting')
        : [];
      const planWaits = Boolean(waiting && waiting.state === 'waiting');
      const firstJobAt = jobs.map((j) => j.receivedAt.getTime()).sort((a, b) => a - b)[0];
      const centralChanges = planWaits || jobs.length > 0
        ? {
          revision: planWaits ? waiting!.revision : null,
          jobs: jobs.length,
          receivedAt: (planWaits ? waiting!.receivedAt : new Date(firstJobAt!)).toISOString(),
        }
        : null;
      return await listNotifications({ ...ctx, updateState, centralChanges }, userId(req), {
        limit,
        offset,
        unreadOnly: q.unreadOnly === 'true',
        type: q.type || undefined,
        priority: q.priority || undefined,
      });
    } catch (e) {
      ctx.logger.error({ err: e }, 'notifications list failed');
      return { notifications: [], unreadCount: 0, total: 0 };
    }
  });

  app.post('/api/notifications/read', VIEW, async (req) => {
    const body = (req.body ?? {}) as { ids?: unknown };
    const ids = Array.isArray(body.ids) ? body.ids.filter((x): x is string => typeof x === 'string') : [];
    await markNotificationsRead(ctx, userId(req), ids);
    return { ok: true };
  });

  app.post('/api/notifications/read-all', VIEW, async (req) => {
    await markAllNotificationsRead(ctx, userId(req));
    return { ok: true };
  });

  app.get('/api/notifications/preferences', VIEW, async (req) => {
    return getNotificationPrefs(ctx, userId(req));
  });

  app.put('/api/notifications/preferences', VIEW, async (req) => {
    const body = (req.body ?? {}) as { prefs?: NotificationPreference[]; minPriority?: NotificationPriority };
    await saveNotificationPrefs(ctx, userId(req), Array.isArray(body.prefs) ? body.prefs : [], body.minPriority);
    return { ok: true };
  });
}
