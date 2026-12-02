import { sql } from 'kysely';
import type { Logger } from '@openldr/core';
import type { SiteSignal } from './site-signal';
// Type-only: index.ts re-exports this module, so a value import of AppContext would make a cycle.
import type { AppContext } from './index';

// Central management slice 6, central side: tell a site's held live-link call that central has
// something new for it. The CLI saves plans and adds jobs in its own process, so the wake goes
// through Postgres too: the server listens on this channel and wakes the call it holds.

export const SITE_CHANGE_CHANNEL = 'central_site_changes';

/** Wakes a held call in this process, then tells other processes through Postgres. Never throws:
 *  a site that misses the wake still gets the change at its next sync cycle. */
export async function announceSiteChange(
  ctx: Pick<AppContext, 'siteSignal' | 'internalDb' | 'logger'>,
  siteId: string,
): Promise<void> {
  ctx.siteSignal.notify(siteId);
  try {
    await sql`select pg_notify(${SITE_CHANGE_CHANNEL}, ${siteId})`.execute(ctx.internalDb);
  } catch (err) {
    ctx.logger.debug({ err: (err as Error).message, siteId }, 'site change: pg_notify failed; the site gets it at its next cycle');
  }
}

export interface SiteChangeListenClient {
  query(sql: string): Promise<unknown>;
  on(event: 'notification', cb: (m: { channel: string; payload?: string }) => void): void;
}

/** The server's side of the Postgres wake: a change announced by any process wakes the call held here. */
export function listenForSiteChanges(client: SiteChangeListenClient, signal: SiteSignal, logger: Logger): void {
  client.query(`listen ${SITE_CHANGE_CHANNEL}`).catch((err: unknown) => {
    logger.warn({ err: (err as Error).message }, 'site change: LISTEN failed; sites get changes at their next cycle');
  });
  client.on('notification', (m) => {
    if (m.channel === SITE_CHANGE_CHANNEL && m.payload) signal.notify(m.payload);
  });
}
