import { randomUUID } from 'node:crypto';

// Central management slice 6, central side: the sites holding a live plan call open, waiting for a
// change. A plan save or a new job for a site wakes its call (site-change.ts). Nothing is stored:
// a central restart ends every wait, and each site simply calls again.

/** How long central holds a site's plan call before answering "no change". Under the 60 s many
 *  site networks allow an idle call, and under our nginx's 120 s (deploy/nginx). */
export const LIVE_LINK_HOLD_MS = 50_000;

export interface SiteSignal {
  /** This process's id on the Postgres wake, so it can skip its own echo (site-change.ts). */
  readonly origin: string;
  /** True when a change for this site ended the wait. False on timeout, abort, closeAll(), or a
   *  newer wait for the same site. */
  wait(siteId: string, ms: number, abort?: AbortSignal): Promise<boolean>;
  notify(siteId: string): void;
  /** Ends every wait, and every later one at once. For shutdown, so held calls never delay it. */
  closeAll(): void;
  waiting(): number;
}

export function createSiteSignal(): SiteSignal {
  // One waiter per site: a site that restarts while its old call is held replaces it.
  const waiters = new Map<string, (woke: boolean) => void>();
  // A change for a site with no call waiting (it sleeps between two calls) is remembered, so its next
  // call answers at once. A job alone does not change the plan revision the call checks first.
  // At most one entry per enrolled site, and it is used up by the next wait.
  const pending = new Set<string>();
  let closed = false;

  return {
    origin: randomUUID(),
    wait(siteId, ms, abort) {
      if (closed || abort?.aborted) return Promise.resolve(false);
      if (pending.delete(siteId)) return Promise.resolve(true);
      waiters.get(siteId)?.(false);
      return new Promise<boolean>((resolve) => {
        const end = (woke: boolean): void => {
          clearTimeout(timer);
          abort?.removeEventListener('abort', onAbort);
          if (waiters.get(siteId) === end) waiters.delete(siteId);
          resolve(woke);
        };
        const onAbort = (): void => end(false);
        const timer = setTimeout(() => end(false), ms);
        abort?.addEventListener('abort', onAbort, { once: true });
        waiters.set(siteId, end);
      });
    },
    notify(siteId) {
      const waiter = waiters.get(siteId);
      if (waiter) waiter(true);
      else pending.add(siteId);
    },
    closeAll() {
      closed = true;
      pending.clear();
      for (const end of [...waiters.values()]) end(false);
    },
    waiting() {
      return waiters.size;
    },
  };
}
