import { describe, expect, it } from 'vitest';
import { makeMigratedDb } from '@openldr/db/testing';
import { announceSiteChange, listenForSiteChanges, SITE_CHANGE_CHANNEL } from './site-change';
import { createSiteSignal } from './site-signal';

const quiet = { warn() {}, error() {}, info() {}, debug() {} } as never;

describe('announceSiteChange', () => {
  it('uses the central_site_changes channel', () => {
    expect(SITE_CHANGE_CHANNEL).toBe('central_site_changes');
  });

  it('wakes a local waiter even when pg_notify fails', async () => {
    // pg-mem has no pg_notify, so the database half fails here and must be swallowed.
    const db = await makeMigratedDb();
    const siteSignal = createSiteSignal();
    const woke = siteSignal.wait('lab-a', 50_000);
    await expect(announceSiteChange({ siteSignal, internalDb: db as never, logger: quiet }, 'lab-a')).resolves.toBeUndefined();
    await expect(woke).resolves.toBe(true);
    siteSignal.closeAll();
  });
});

describe('listenForSiteChanges', () => {
  function fakeClient() {
    const queries: string[] = [];
    let cb: ((m: { channel: string; payload?: string }) => void) | undefined;
    return {
      queries,
      send: (m: { channel: string; payload?: string }) => cb?.(m),
      client: {
        query: async (sql: string) => { queries.push(sql); return undefined; },
        on: (_e: 'notification', f: (m: { channel: string; payload?: string }) => void) => { cb = f; },
      },
    };
  }

  it('listens on its channel and wakes only the named site', async () => {
    const f = fakeClient();
    const siteSignal = createSiteSignal();
    listenForSiteChanges(f.client, siteSignal, quiet);
    expect(f.queries).toEqual(['listen central_site_changes']);
    let a: boolean | undefined;
    let b: boolean | undefined;
    void siteSignal.wait('lab-a', 50_000).then((v) => { a = v; });
    void siteSignal.wait('lab-b', 50_000).then((v) => { b = v; });
    f.send({ channel: SITE_CHANGE_CHANNEL, payload: 'lab-a' });
    await Promise.resolve();
    expect(a).toBe(true);
    expect(b).toBeUndefined();
    siteSignal.closeAll();
  });

  it('ignores another channel and an empty payload', async () => {
    const f = fakeClient();
    const siteSignal = createSiteSignal();
    listenForSiteChanges(f.client, siteSignal, quiet);
    let a: boolean | undefined;
    void siteSignal.wait('lab-a', 50_000).then((v) => { a = v; });
    f.send({ channel: 'fhir_changes', payload: 'lab-a' });
    f.send({ channel: SITE_CHANGE_CHANNEL, payload: '' });
    f.send({ channel: SITE_CHANGE_CHANNEL });
    await Promise.resolve();
    expect(a).toBeUndefined();
    expect(siteSignal.waiting()).toBe(1);
    siteSignal.closeAll();
  });
});
