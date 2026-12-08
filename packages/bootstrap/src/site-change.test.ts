import { describe, expect, it } from 'vitest';
import { DummyDriver, Kysely, PostgresAdapter, PostgresIntrospector, PostgresQueryCompiler } from 'kysely';
import { makeMigratedDb } from '@openldr/db/testing';
import { announceSiteChange, announceSiteDecision, announceSyncConfigChange, listenForSiteChanges, listenForSiteDecisions, listenForSyncConfigChanges, readSiteChangePayload, siteChangePayload, SITE_CHANGE_CHANNEL, SITE_DECISION_CHANNEL, SYNC_CONFIG_CHANNEL } from './site-change';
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

// Codex #840: a site admin's decision, from Studio or the CLI, reaches the site server's plan worker.
describe('site decisions', () => {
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

  it('uses the site_decisions channel', () => {
    expect(SITE_DECISION_CHANNEL).toBe('site_decisions');
  });

  it('announcing wakes the plan worker in this process, even when pg_notify fails', async () => {
    const db = await makeMigratedDb();
    const trigger = { n: 0 };
    const ctx = { syncRuntime: { planWorker: () => ({ trigger: () => { trigger.n++; } }) }, siteSignal: createSiteSignal(), internalDb: db, logger: quiet } as never;
    await expect(announceSiteDecision(ctx)).resolves.toBeUndefined();
    expect(trigger.n).toBe(1);
  });

  it('announcing in a process with no plan worker (the CLI) does not throw', async () => {
    const db = await makeMigratedDb();
    const ctx = { syncRuntime: { planWorker: () => undefined }, siteSignal: createSiteSignal(), internalDb: db, logger: quiet } as never;
    await expect(announceSiteDecision(ctx)).resolves.toBeUndefined();
  });

  it("the server wakes its plan worker for another process's decision, not its own", () => {
    const f = fakeClient();
    let n = 0;
    listenForSiteDecisions(f.client, 'me', () => { n++; }, quiet);
    expect(f.queries).toEqual(['listen site_decisions']);
    f.send({ channel: SITE_DECISION_CHANNEL, payload: 'cli-process' });
    expect(n).toBe(1);
    f.send({ channel: SITE_DECISION_CHANNEL, payload: 'me' });
    f.send({ channel: SITE_CHANGE_CHANNEL, payload: 'cli-process' });
    f.send({ channel: SITE_DECISION_CHANNEL, payload: '' });
    expect(n).toBe(1);
  });

  it('a wake that throws stays inside the listener', () => {
    const f = fakeClient();
    listenForSiteDecisions(f.client, 'me', () => { throw new Error('not ready'); }, quiet);
    expect(() => f.send({ channel: SITE_DECISION_CHANNEL, payload: 'cli-process' })).not.toThrow();
  });
});

// R11 of the Dec 8 CLI run: `openldr settings sync set` saves in its own process, so the running
// server must hear of it to rebuild its sync workers, as a save from Studio does.
describe('sync config change', () => {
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

  it('uses the openldr_sync_config channel', () => {
    expect(SYNC_CONFIG_CHANNEL).toBe('openldr_sync_config');
  });

  it('announcing sends pg_notify on the channel with this process as the payload', async () => {
    const sent: string[] = [];
    // A database that runs nothing and logs each query it is given.
    const spy = new Kysely<never>({
      dialect: {
        createAdapter: () => new PostgresAdapter(),
        createDriver: () => new DummyDriver(),
        createIntrospector: (db) => new PostgresIntrospector(db),
        createQueryCompiler: () => new PostgresQueryCompiler(),
      },
      log: (e) => { sent.push(`${e.query.sql}|${e.query.parameters.join(',')}`); },
    });
    const siteSignal = createSiteSignal();
    await expect(announceSyncConfigChange({ siteSignal, internalDb: spy as never, logger: quiet })).resolves.toBeUndefined();
    expect(sent).toEqual([`select pg_notify($1, $2)|openldr_sync_config,${siteSignal.origin}`]);
  });

  it('a pg_notify that fails is swallowed and logged at debug', async () => {
    const db = await makeMigratedDb(); // pg-mem has no pg_notify
    const seen: string[] = [];
    const logger = { warn() {}, error() {}, info() {}, debug: (_o: unknown, msg: string) => { seen.push(msg); } } as never;
    await expect(announceSyncConfigChange({ siteSignal: createSiteSignal(), internalDb: db as never, logger })).resolves.toBeUndefined();
    expect(seen).toHaveLength(1);
  });

  it("the server reconciles for another process's change, not its own or another channel's", () => {
    const f = fakeClient();
    let n = 0;
    listenForSyncConfigChanges(f.client, 'me', () => { n++; }, quiet);
    expect(f.queries).toEqual(['listen openldr_sync_config']);
    f.send({ channel: SYNC_CONFIG_CHANNEL, payload: 'cli-process' });
    expect(n).toBe(1);
    f.send({ channel: SYNC_CONFIG_CHANNEL, payload: 'me' });
    f.send({ channel: SITE_DECISION_CHANNEL, payload: 'cli-process' });
    f.send({ channel: SYNC_CONFIG_CHANNEL, payload: '' });
    expect(n).toBe(1);
  });

  it('after stop, a notification no longer rebuilds the workers', () => {
    // Codex review of Task 2: close() stops this before the sync runtime, so a CLI save during
    // shutdown cannot restart workers while the databases close.
    const f = fakeClient();
    let n = 0;
    const listener = listenForSyncConfigChanges(f.client, 'me', () => { n++; }, quiet);
    listener.stop();
    f.send({ channel: SYNC_CONFIG_CHANNEL, payload: 'cli-process' });
    expect(n).toBe(0);
  });

  it('a reconcile that throws stays inside the listener', () => {
    const f = fakeClient();
    listenForSyncConfigChanges(f.client, 'me', () => { throw new Error('not ready'); }, quiet);
    expect(() => f.send({ channel: SYNC_CONFIG_CHANNEL, payload: 'cli-process' })).not.toThrow();
  });
});
