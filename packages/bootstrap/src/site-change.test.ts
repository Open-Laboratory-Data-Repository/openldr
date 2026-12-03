import { describe, expect, it } from 'vitest';
import { makeMigratedDb } from '@openldr/db/testing';
import { announceSiteChange, listenForSiteChanges, readSiteChangePayload, siteChangePayload, SITE_CHANGE_CHANNEL } from './site-change';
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
    f.send({ channel: SITE_CHANGE_CHANNEL, payload: siteChangePayload('another-process', 'lab-a') });
    await Promise.resolve();
    expect(a).toBe(true);
    expect(b).toBeUndefined();
    siteSignal.closeAll();
  });

  it("ignores its own process's notification, so a change wakes the site once (Codex #834)", async () => {
    const f = fakeClient();
    const siteSignal = createSiteSignal();
    listenForSiteChanges(f.client, siteSignal, quiet);
    // The direct wake already ended the held call; the echo arrives with no call waiting.
    f.send({ channel: SITE_CHANGE_CHANNEL, payload: siteChangePayload(siteSignal.origin, 'lab-a') });
    await expect(siteSignal.wait('lab-a', 20)).resolves.toBe(false);
    siteSignal.closeAll();
  });

  it('ignores a payload it cannot read', async () => {
    const f = fakeClient();
    const siteSignal = createSiteSignal();
    listenForSiteChanges(f.client, siteSignal, quiet);
    f.send({ channel: SITE_CHANGE_CHANNEL, payload: 'lab-a' });
    f.send({ channel: SITE_CHANGE_CHANNEL, payload: '{"origin":"x"}' });
    await expect(siteSignal.wait('lab-a', 20)).resolves.toBe(false);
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

describe('site change payload', () => {
  it('round-trips the sending process and the site', () => {
    expect(readSiteChangePayload(siteChangePayload('p1', 'lab-a'))).toEqual({ origin: 'p1', siteId: 'lab-a' });
  });

  it('reads nothing from a bad payload', () => {
    for (const p of ['lab-a', '{', '{"origin":"p1"}', '{"siteId":"lab-a"}', '{"origin":1,"siteId":"lab-a"}', '{"origin":"p1","siteId":""}']) {
      expect(readSiteChangePayload(p)).toBeNull();
    }
  });

  it('gives each process its own origin', () => {
    expect(createSiteSignal().origin).not.toBe(createSiteSignal().origin);
  });
});

