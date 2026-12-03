import { sql } from 'kysely';
import type { Logger } from '@openldr/core';
import type { SiteSignal } from './site-signal';
// Type-only: index.ts re-exports this module, so a value import of AppContext would make a cycle.
import type { AppContext } from './index';

// Central management slice 6, central side: tell a site's held live-link call that central has
// something new for it. The CLI saves plans and adds jobs in its own process, so the wake goes
// through Postgres too: the server listens on this channel and wakes the call it holds.

export const SITE_CHANGE_CHANNEL = 'central_site_changes';

/** The NOTIFY payload: which process sent it, and for which site. The sending server already woke
 *  its own held call, so it skips its own echo; without that the echo was remembered and gave the
 *  site an extra, empty cycle per change (Codex #834). */
export function siteChangePayload(origin: string, siteId: string): string {
  return JSON.stringify({ origin, siteId });
}

export function readSiteChangePayload(payload: string): { origin: string; siteId: string } | null {
  try {
    const p = JSON.parse(payload) as { origin?: unknown; siteId?: unknown };
    if (typeof p.origin !== 'string' || !p.origin || typeof p.siteId !== 'string' || !p.siteId) return null;
    return { origin: p.origin, siteId: p.siteId };
  } catch {
    return null;
  }
}

/** Wakes a held call in this process, then tells other processes through Postgres. Never throws:
 *  a site that misses the wake still gets the change at its next sync cycle. */
export async function announceSiteChange(
  ctx: Pick<AppContext, 'siteSignal' | 'internalDb' | 'logger'>,
  siteId: string,
): Promise<void> {
  ctx.siteSignal.notify(siteId);
  try {
    const payload = siteChangePayload(ctx.siteSignal.origin, siteId);
    await sql`select pg_notify(${SITE_CHANGE_CHANNEL}, ${payload})`.execute(ctx.internalDb);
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
    if (m.channel !== SITE_CHANGE_CHANNEL || !m.payload) return;
    const change = readSiteChangePayload(m.payload);
    // Our own announcement already woke the call it was for.
    if (change && change.origin !== signal.origin) signal.notify(change.siteId);
  });
}

// Codex #840: a site admin's decision (from Studio, or from the CLI in its own process) must reach the
// site server's plan worker, which sends results to central before anything else.
export const SITE_DECISION_CHANNEL = 'site_decisions';

/** Wakes the plan worker in this process (the server), then tells the server through Postgres (from
 *  the CLI). The payload is this process's id, so the server skips its own echo. Never throws. */
export async function announceSiteDecision(ctx: Pick<AppContext, 'syncRuntime' | 'siteSignal' | 'internalDb' | 'logger'>): Promise<void> {
  try { ctx.syncRuntime.planWorker()?.trigger(); } catch { /* the Postgres path below still runs */ }
  try {
    await sql`select pg_notify(${SITE_DECISION_CHANNEL}, ${ctx.siteSignal.origin})`.execute(ctx.internalDb);
  } catch (err) {
    ctx.logger.debug({ err: (err as Error).message }, 'site decision: pg_notify failed; the result goes at the next cycle');
  }
}

/** The server's side: a decision made in another process wakes its plan worker. */
export function listenForSiteDecisions(client: SiteChangeListenClient, origin: string, onDecision: () => void, logger: Logger): void {
  client.query(`listen ${SITE_DECISION_CHANNEL}`).catch((err: unknown) => {
    logger.warn({ err: (err as Error).message }, 'site decision: LISTEN failed; results go at the next cycle');
  });
  client.on('notification', (m) => {
    if (m.channel !== SITE_DECISION_CHANNEL || !m.payload || m.payload === origin) return;
    try { onDecision(); } catch (err) {
      logger.warn({ err: (err as Error).message }, 'site decision: could not wake the plan worker; the result goes at the next cycle');
    }
  });
}
