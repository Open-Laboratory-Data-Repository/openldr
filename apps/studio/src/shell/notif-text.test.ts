import { describe, it, expect } from 'vitest';
import i18n from '@/i18n';
import type { Notification } from '@/api';
import { notifTitle, notifBody } from './notif-text';

/** notifTitle/notifBody re-resolve the text from `type` + `metadata`, so a type the
 *  locales do not know about renders whatever the server sent — or, once a caller
 *  passes no fallback, a raw key. Every type the server can emit needs both keys. */
const t = i18n.getFixedT('en');

function make(over: Partial<Notification>): Notification {
  return {
    id: 'n1', type: 'update_available', priority: 'info',
    title: 'server title', body: 'server body', linkTo: '/settings/general',
    createdAt: '2026-08-20T10:00:00.000Z', readAt: null, metadata: null,
    ...over,
  } as Notification;
}

describe('notif-text for update_available', () => {
  it('resolves a localized title, not the server string and not a raw key', () => {
    const title = notifTitle(make({}), t);
    expect(title).not.toContain('{{');
    expect(title).not.toBe('server title');
    expect(title).toMatch(/update/i);
  });

  it('resolves a localized body with the version interpolated', () => {
    const body = notifBody(make({ metadata: { version: '0.2.0', running: '0.1.1' } }), t);
    expect(body).not.toContain('{{');
    expect(body).toContain('0.2.0');
    expect(body).toContain('0.1.1');
  });
});

// Central management slice 3: the notice may be for waiting user jobs, a waiting plan, or both.
describe('notif-text for central_changes_waiting', () => {
  const n = (metadata: Record<string, unknown>) => make({ type: 'central_changes_waiting' as never, metadata });
  it('a plan revision alone', () => {
    expect(notifBody(n({ revision: 4 }), t)).toBe("Revision 4 of central's changes waits for your approval.");
  });
  it('user requests alone, one and several', () => {
    expect(notifBody(n({ revision: null, jobs: 1 }), t)).toBe('1 user request from central waits for your approval.');
    expect(notifBody(n({ revision: null, jobs: 3 }), t)).toBe('3 user requests from central wait for your approval.');
  });
  it('both', () => {
    expect(notifBody(n({ revision: 4, jobs: 2 }), t)).toBe("Revision 4 of central's changes and 2 user requests wait for your approval.");
  });
});

// B3, checklist run 2026-12-12: the server puts the reason code in entityId ("locked"), so the body
// read "Authentication failed for locked". The body names the reason in words in every language.
describe('notif-text for auth_failed', () => {
  const n = (entityId: string) => make({ type: 'auth_failed' as never, metadata: { entityType: 'auth', entityId, reason: entityId } });
  it('names the reason in words, in en, fr and pt', () => {
    expect(notifBody(n('locked'), t)).toBe('Authentication failed: account locked');
    expect(notifBody(n('locked'), i18n.getFixedT('fr'))).toBe('Échec d’authentification : compte verrouillé');
    expect(notifBody(n('locked'), i18n.getFixedT('pt'))).toBe('Falha de autenticação: conta bloqueada');
  });
  it('has a label for every reason the server can record', () => {
    const reasons = ['missing', 'expired', 'bad-signature', 'wrong-audience', 'wrong-issuer', 'no-matching-key',
      'invalid', 'account-disabled', 'sync-failed', 'bad-credentials', 'locked'];
    for (const lng of ['en', 'fr', 'pt']) {
      for (const r of reasons) expect(i18n.exists(`notifications.authReasons.${r}`, { lng }), `${lng} ${r}`).toBe(true);
    }
  });
  it('shows an unknown reason as it came, never a raw key', () => {
    const body = notifBody(n('future-reason'), t)!;
    expect(body).toBe('Authentication failed: future-reason');
  });
});
