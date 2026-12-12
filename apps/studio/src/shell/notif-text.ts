import type { TFunction } from 'i18next';
import type { Notification } from '@/api';

/**
 * Resolves a notification's display title from `notifications.triggers.<type>`,
 * falling back to the server-supplied `n.title` for unknown/future types.
 */
export function notifTitle(n: Notification, t: TFunction): string {
  return t(`notifications.triggers.${n.type}`, { defaultValue: n.title });
}

/**
 * Resolves a notification's display body from `notifications.body.<type>`,
 * interpolated with `n.metadata`. Falls back to the server-supplied `n.body`
 * when there's no localized template for the type (or it resolves empty).
 */
export function notifBody(n: Notification, t: TFunction): string | null {
  // Central management slice 3: the central notice may be for user requests, a plan, or both.
  if (n.type === 'central_changes_waiting') {
    const m = (n.metadata ?? {}) as { revision?: number | null; jobs?: number };
    const jobs = m.jobs ?? 0;
    if (jobs > 0) {
      const key = m.revision == null ? 'notifications.body.central_changes_jobs' : 'notifications.body.central_changes_both';
      const resolved = t(key, { count: jobs, revision: m.revision, defaultValue: '' });
      if (resolved) return resolved;
    }
  }
  // The server records the reason as a code ("locked") in entityId and metadata.reason. Name it in
  // words; a code with no label shows as it came (B3, 2026-12-12).
  if (n.type === 'auth_failed') {
    const m = (n.metadata ?? {}) as { reason?: unknown; entityId?: unknown };
    const code = String(m.reason ?? m.entityId ?? '');
    const reason = t(`notifications.authReasons.${code}`, { defaultValue: code });
    const resolved = t('notifications.body.auth_failed', { reason, defaultValue: '' });
    if (resolved) return resolved;
  }
  const key = `notifications.body.${n.type}`;
  const resolved = t(key, { ...(n.metadata ?? {}), defaultValue: '' });
  return resolved || n.body;
}
