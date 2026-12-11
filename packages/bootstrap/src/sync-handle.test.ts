import { describe, it, expect, vi } from 'vitest';
import { makeMigratedDb } from '@openldr/db/testing';
import { createSyncQuarantineStore, createSyncDivergenceStore, recordDivergence } from '@openldr/db';
import { createSyncHandle } from './sync-handle';

type Db = Awaited<ReturnType<typeof makeMigratedDb>>;

const PUSH_DATE = new Date('2026-07-14T08:30:00.000Z');

// Every SyncDirectionStatus now carries the four Track A liveness fields (Task 8). Tests that don't
// wire an `activity` tracker get this all-null shape spread onto their expected cursor fields.
const NO_LIVENESS = { lastAttemptAt: null, lastOkAt: null, lastSuccessAt: null, lastErrorAt: null, lastError: null };

// migration 072 (facility level/status ValueSets) deliberately writes a fhir.change_log row for
// each of the two ValueSets it seeds, so the projection worker populates terminology_codes without
// a manual `openldr terminology reproject` backfill (see that migration's seedHistoryAndChangeLog()
// comment). migration 073 (facility country ValueSet) adds a THIRD such row the same way, for the
// one ValueSet it seeds. migration 081 (facility source + register-state ValueSet, this slice's
// Task 1) adds a FOURTH such row the same way, for the register-state ValueSet it seeds — see that
// migration's own copy of seedHistoryAndChangeLog(). That means EVERY freshly migrated database —
// including a bare makeMigratedDb() with no test-authored seed() — starts with this many change_log
// rows already present. If a future migration seeds another resource the same way, bump this number
// and it flows into the pendingPush arithmetic below.
const MIGRATION_SEEDED_CHANGE_LOG_ROWS = 4;

async function seed(db: Db) {
  // Separate inserts: pg-mem rejects a multi-row insert that mixes an explicit value with a
  // column default (sync-pull's updated_at defaults to now()).
  await db.insertInto('fhir.change_cursors').values({ consumer: 'sync-push', last_seq: 142, updated_at: PUSH_DATE }).execute();
  await db.insertInto('fhir.change_cursors').values({ consumer: 'sync-pull', last_seq: 88 }).execute();
  // change_log rows up to seq 150 (default-generated seq is sequential in insert order).
  await db
    .insertInto('fhir.change_log')
    .values(
      Array.from({ length: 150 }, (_, i) => ({
        resource_type: 'Patient',
        resource_id: `p${i}`,
        version: 1,
        op: 'upsert',
        content_hash: null,
        site_id: null,
      })),
    )
    .execute();
}

// SyncRuntimeView.pushWorker()/pullWorker() are typed RuntimeWorker (start/stop/trigger/isRunning) —
// include start/stop no-ops so these fakes satisfy the type, even though createSyncHandle itself only
// ever calls isRunning()/trigger().
const runningWorker = () => ({ isRunning: () => true, trigger: vi.fn(), start: vi.fn(), stop: vi.fn() });
const stoppedWorker = () => ({ isRunning: () => false, trigger: vi.fn(), start: vi.fn(), stop: vi.fn() });

/** Mirrors the live opts.runtime shape (SyncRuntimeView) as a plain stub for tests. */
function fakeRuntime(init: {
  enabled?: boolean;
  mode?: 'push' | 'pull' | 'bidirectional';
  centralUrl?: string;
  siteId?: string;
  pushWorker?: ReturnType<typeof runningWorker> | undefined;
  pullWorker?: ReturnType<typeof runningWorker> | undefined;
  retryQuarantine?: (t: string, id: string) => Promise<{ ok: boolean; error?: string }>;
} = {}) {
  return {
    isEnabled: () => init.enabled ?? true,
    mode: () => init.mode ?? 'bidirectional',
    centralUrl: () => init.centralUrl ?? '',
    siteId: () => init.siteId ?? '',
    pushWorker: () => init.pushWorker,
    pullWorker: () => init.pullWorker,
    retryQuarantine: () => init.retryQuarantine,
  };
}

describe('createSyncHandle.status', () => {
  it('reports both directions, cursors, running state, and pendingPush', async () => {
    const db = await makeMigratedDb();
    await seed(db);
    const handle = createSyncHandle({
      db,
      runtime: fakeRuntime({
        mode: 'bidirectional',
        centralUrl: 'https://central.example',
        siteId: 'lab-7',
        pushWorker: runningWorker(),
        pullWorker: runningWorker(),
      }),
    });

    const s = await handle.status();
    expect(s.enabled).toBe(true);
    expect(s.mode).toBe('bidirectional');
    expect(s.centralUrl).toBe('https://central.example');
    expect(s.siteId).toBe('lab-7');
    expect(s.push).toEqual({ running: true, lastSeq: 142, lastSyncedAt: PUSH_DATE.toISOString(), ...NO_LIVENESS });
    expect(s.pull?.running).toBe(true);
    expect(s.pull?.lastSeq).toBe(88);
    expect(typeof s.pull?.lastSyncedAt).toBe('string'); // updated_at defaults to now() on insert
    // 150 rows from seed() + MIGRATION_SEEDED_CHANGE_LOG_ROWS (migrations 072 and 073 each seed a
    // FHIR resource's change_log row this way — see that constant's comment for which), minus the
    // 142 already-pushed cursor.
    expect(s.pendingPush).toBe(150 + MIGRATION_SEEDED_CHANGE_LOG_ROWS - 142);
  });

  it('reports disabled state with null directions and no head query', async () => {
    const db = await makeMigratedDb();
    await seed(db);
    const handle = createSyncHandle({
      db,
      runtime: fakeRuntime({ enabled: false, mode: 'bidirectional' }),
    });

    const s = await handle.status();
    expect(s.enabled).toBe(false);
    expect(s.push).toBeNull();
    expect(s.pull).toBeNull();
    expect(s.pendingPush).toBe(0);
  });

  it('push-only: pull is null, push present', async () => {
    const db = await makeMigratedDb();
    await seed(db);
    const handle = createSyncHandle({
      db,
      runtime: fakeRuntime({ mode: 'push', centralUrl: 'https://c', siteId: 's', pushWorker: runningWorker() }),
    });

    const s = await handle.status();
    expect(s.pull).toBeNull();
    expect(s.push).toEqual({ running: true, lastSeq: 142, lastSyncedAt: PUSH_DATE.toISOString(), ...NO_LIVENESS });
    // 150 rows from seed() + MIGRATION_SEEDED_CHANGE_LOG_ROWS (migrations 072 and 073 each seed a
    // FHIR resource's change_log row this way — see that constant's comment for which), minus the
    // 142 already-pushed cursor.
    expect(s.pendingPush).toBe(150 + MIGRATION_SEEDED_CHANGE_LOG_ROWS - 142);
  });

  it('a stopped worker reports running:false', async () => {
    const db = await makeMigratedDb();
    await seed(db);
    const handle = createSyncHandle({
      db,
      runtime: fakeRuntime({ mode: 'push', centralUrl: 'https://c', siteId: 's', pushWorker: stoppedWorker() }),
    });

    const s = await handle.status();
    expect(s.push?.running).toBe(false);
  });

  it('lastSyncedAt is null when the direction has no cursor row', async () => {
    const db = await makeMigratedDb(); // no seed → empty cursors, but NOT an empty change_log:
    // migrations 072 and 073 each seed a change_log row this way (see MIGRATION_SEEDED_CHANGE_LOG_ROWS's
    // comment for which), always leaving MIGRATION_SEEDED_CHANGE_LOG_ROWS rows behind. This test's
    // intent is genuinely the empty-change_log path, so delete those rows rather than reinterpreting
    // "empty" to mean "only the migration-seeded baseline".
    await db.deleteFrom('fhir.change_log').execute();
    const handle = createSyncHandle({
      db,
      runtime: fakeRuntime({ mode: 'push', centralUrl: 'https://c', siteId: 's', pushWorker: runningWorker() }),
    });

    const s = await handle.status();
    expect(s.push).toEqual({ running: true, lastSeq: 0, lastSyncedAt: null, ...NO_LIVENESS });
    expect(s.pendingPush).toBe(0); // empty change_log (seeded rows explicitly deleted above)
  });

  it('status() reflects the runtime LIVE (enabled flips without rebuilding the handle)', async () => {
    let enabled = false;
    let pw: ReturnType<typeof runningWorker> | undefined;
    const runtime = {
      isEnabled: () => enabled,
      mode: () => 'push' as const,
      centralUrl: () => 'u',
      siteId: () => 's',
      pushWorker: () => pw,
      pullWorker: () => undefined,
      retryQuarantine: () => undefined,
    };
    const db = await makeMigratedDb();
    const handle = createSyncHandle({ db, runtime });
    expect((await handle.status()).enabled).toBe(false);
    enabled = true;
    pw = runningWorker();
    const s = await handle.status();
    expect(s.enabled).toBe(true);
    expect(s.push?.running).toBe(true);
  });
});

describe('createSyncHandle.status liveness (Track A)', () => {
  it('folds the activity summary into each direction when an activity tracker is wired', async () => {
    const db = await makeMigratedDb();
    await seed(db);
    const activity = {
      summary: (d: 'push' | 'pull') =>
        d === 'push'
          ? { lastAttemptAt: '2026-07-19T00:00:00.000Z', lastOkAt: '2026-07-19T00:00:01.000Z', lastSuccessAt: '2026-07-19T00:00:01.000Z', lastErrorAt: null, lastError: null }
          : { lastAttemptAt: '2026-07-19T00:00:02.000Z', lastOkAt: null, lastSuccessAt: null, lastErrorAt: '2026-07-19T00:00:03.000Z', lastError: 'boom' },
    };
    const handle = createSyncHandle({
      db,
      runtime: fakeRuntime({ mode: 'bidirectional', pushWorker: runningWorker(), pullWorker: runningWorker() }),
      activity,
    });

    const s = await handle.status();
    expect(s.push?.lastAttemptAt).toBe('2026-07-19T00:00:00.000Z');
    expect(s.push?.lastSuccessAt).toBe('2026-07-19T00:00:01.000Z');
    expect(s.push?.lastErrorAt).toBeNull();
    expect(s.push?.lastError).toBeNull();
    expect(s.pull?.lastAttemptAt).toBe('2026-07-19T00:00:02.000Z');
    expect(s.pull?.lastSuccessAt).toBeNull();
    expect(s.pull?.lastErrorAt).toBe('2026-07-19T00:00:03.000Z');
    expect(s.pull?.lastError).toBe('boom');
    // Cursor fields are unaffected by the liveness fold.
    expect(s.push?.lastSeq).toBe(142);
  });

  it('reports all-null liveness when no activity tracker is wired', async () => {
    const db = await makeMigratedDb();
    await seed(db);
    const handle = createSyncHandle({
      db,
      runtime: fakeRuntime({ mode: 'push', pushWorker: runningWorker() }),
    });

    const s = await handle.status();
    expect(s.push).toMatchObject(NO_LIVENESS);
  });
});

describe('createSyncHandle.runNow', () => {
  it('starts sync, runs one drain of each direction and returns both results', async () => {
    const db = await makeMigratedDb();
    const order: string[] = [];
    const push = { ...runningWorker(), tickOnce: vi.fn(async () => { order.push('push'); return { outcome: 'failed' as const, applied: 0, error: 'driver has already been destroyed' }; }) };
    const pull = { ...runningWorker(), tickOnce: vi.fn(async () => { order.push('pull'); return { outcome: 'drained' as const, applied: 44 }; }) };
    const handle = createSyncHandle({
      db,
      runtime: fakeRuntime({ mode: 'bidirectional', pushWorker: push, pullWorker: pull }),
      ensureStarted: async () => { order.unshift('start'); },
    });

    await expect(handle.runNow()).resolves.toEqual({
      push: { outcome: 'failed', applied: 0, error: 'driver has already been destroyed' },
      pull: { outcome: 'drained', applied: 44 },
    });
    expect(order[0]).toBe('start');
    expect(push.trigger).not.toHaveBeenCalled();
  });

  it('reports null for a direction this node does not run', async () => {
    const db = await makeMigratedDb();
    const push = { ...runningWorker(), tickOnce: vi.fn(async () => ({ outcome: 'drained' as const, applied: 0 })) };
    const handle = createSyncHandle({ db, runtime: fakeRuntime({ mode: 'push', pushWorker: push }) });

    await expect(handle.runNow()).resolves.toEqual({ push: { outcome: 'drained', applied: 0 }, pull: null });
  });
});

describe('createSyncHandle.triggerNow', () => {
  it('triggers both workers when both are present', async () => {
    const db = await makeMigratedDb();
    const push = runningWorker();
    const pull = runningWorker();
    const handle = createSyncHandle({
      db,
      runtime: fakeRuntime({ mode: 'bidirectional', pushWorker: push, pullWorker: pull }),
    });

    handle.triggerNow();
    expect(push.trigger).toHaveBeenCalledTimes(1);
    expect(pull.trigger).toHaveBeenCalledTimes(1);
  });

  it('also wakes the plan worker, so Sync now fetches central plans and user requests', async () => {
    const db = await makeMigratedDb();
    const plan = runningWorker();
    const handle = createSyncHandle({
      db,
      runtime: { ...fakeRuntime({ mode: 'bidirectional', pushWorker: runningWorker(), pullWorker: runningWorker() }), planWorker: () => plan },
    });

    handle.triggerNow();
    expect(plan.trigger).toHaveBeenCalledTimes(1);
  });

  it('triggers only the push worker when it is the only one present', async () => {
    const db = await makeMigratedDb();
    const push = runningWorker();
    const handle = createSyncHandle({
      db,
      runtime: fakeRuntime({ mode: 'push', pushWorker: push }),
    });

    handle.triggerNow();
    expect(push.trigger).toHaveBeenCalledTimes(1);
  });

  it('is a no-op when no workers are present (disabled)', async () => {
    const db = await makeMigratedDb();
    const handle = createSyncHandle({
      db,
      runtime: fakeRuntime({ enabled: false, mode: 'bidirectional' }),
    });

    expect(() => handle.triggerNow()).not.toThrow();
  });
});

describe('createSyncHandle with a start that waits for first use (the CLI shape)', () => {
  // A runtime that holds nothing until `start` runs, as SyncRuntime does before its first reconcile().
  function lateRuntime(startFails?: Error) {
    const push = runningWorker();
    const retry = vi.fn(async () => ({ ok: true }));
    let started = false;
    const start = vi.fn(async () => {
      if (startFails) throw startFails;
      started = true;
    });
    const runtime = {
      isEnabled: () => started,
      mode: () => 'push' as const,
      centralUrl: () => (started ? 'https://c' : ''),
      siteId: () => (started ? 's' : ''),
      pushWorker: () => (started ? push : undefined),
      pullWorker: () => undefined,
      retryQuarantine: () => (started ? retry : undefined),
    };
    return { runtime, start, push, retry };
  }

  it('status() starts sync first, so it reports what a started process reports', async () => {
    const db = await makeMigratedDb();
    const { runtime, start } = lateRuntime();
    const handle = createSyncHandle({ db, runtime, ensureStarted: start });

    const s = await handle.status();
    expect(start).toHaveBeenCalledTimes(1);
    expect(s.enabled).toBe(true);
    expect(s.centralUrl).toBe('https://c');
    expect(s.siteId).toBe('s');
    expect(s.push?.running).toBe(true);
  });

  it('retryQuarantine() starts sync first, then retries', async () => {
    const db = await makeMigratedDb();
    const { runtime, start, retry } = lateRuntime();
    const handle = createSyncHandle({ db, runtime, ensureStarted: start });

    expect(await handle.retryQuarantine('terminology_system', 'http://x')).toEqual({ ok: true });
    expect(start).toHaveBeenCalledTimes(1);
    expect(retry).toHaveBeenCalledWith('terminology_system', 'http://x');
  });

  it('triggerNow() starts sync, then triggers the workers the start built', async () => {
    const db = await makeMigratedDb();
    const { runtime, start, push } = lateRuntime();
    const handle = createSyncHandle({ db, runtime, ensureStarted: start });

    handle.triggerNow();
    await vi.waitFor(() => expect(push.trigger).toHaveBeenCalledTimes(1));
    expect(start).toHaveBeenCalledTimes(1);
  });

  it('the calls that only read stored rows do not start sync', async () => {
    const db = await makeMigratedDb();
    const { runtime, start } = lateRuntime();
    const handle = createSyncHandle({
      db, runtime, ensureStarted: start,
      quarantine: createSyncQuarantineStore(db), divergences: createSyncDivergenceStore(db),
    });

    await handle.listQuarantine();
    await handle.listDivergences();
    await handle.getDivergence('Observation', 'o1', 2);
    await handle.clearDivergence('Observation', 'o1', 2);
    expect(start).not.toHaveBeenCalled();
  });

  it('a start that fails reaches the caller of status() and of retryQuarantine()', async () => {
    const db = await makeMigratedDb();
    const { runtime, start } = lateRuntime(new Error('push worker could not be built'));
    const handle = createSyncHandle({ db, runtime, ensureStarted: start });

    await expect(handle.status()).rejects.toThrow('push worker could not be built');
    await expect(handle.retryQuarantine('terminology_system', 'http://x')).rejects.toThrow('push worker could not be built');
    // triggerNow() has nothing to trigger after a failed start, and must not throw or leave a rejection.
    expect(() => handle.triggerNow()).not.toThrow();
  });
});

describe('createSyncHandle quarantine', () => {
  it('listQuarantine returns [] when no store; delegates when present', async () => {
    const db = await makeMigratedDb();
    const rows = [{ entityType: 'terminology_system', entityId: 'http://x', attempts: 3, status: 'quarantined' }] as any;
    const h1 = createSyncHandle({ db, runtime: fakeRuntime({ mode: 'pull' }) });
    expect(await h1.listQuarantine()).toEqual([]);
    const h2 = createSyncHandle({ db, runtime: fakeRuntime({ mode: 'pull' }), quarantine: { list: async () => rows } as any });
    expect(await h2.listQuarantine()).toEqual(rows);
  });

  it('listQuarantine reads durable rows on a sync-DISABLED / push-only node (no pull worker)', async () => {
    // Regression: the store used to be built only inside the pull gate, so a push-only or sync-disabled
    // node reported [] even though durable rows from earlier boots were sitting in the table — hiding
    // them exactly where an operator goes looking. Listing only reads the table; it is never gated.
    const db = await makeMigratedDb();
    const store = createSyncQuarantineStore(db);
    await store.recordFailure('terminology_system', 'http://x', { seq: 9, error: 'boom', threshold: 3 });

    const handle = createSyncHandle({
      db,
      runtime: fakeRuntime({ enabled: false, mode: 'push' }), // sync off this boot
      quarantine: store, // ...but the store is still wired
    });
    const rows = await handle.listQuarantine();
    expect(rows).toHaveLength(1);
    expect(rows[0]?.entityId).toBe('http://x');
    // Retry, by contrast, legitimately needs the pull-side bulk sync and stays unavailable here.
    expect(await handle.retryQuarantine('terminology_system', 'http://x')).toEqual({
      ok: false,
      error: expect.stringContaining('not enabled'),
    });
  });

  it('retryQuarantine errors when pull not enabled; delegates when wired', async () => {
    const db = await makeMigratedDb();
    const h1 = createSyncHandle({ db, runtime: fakeRuntime({ mode: 'pull' }) });
    expect(await h1.retryQuarantine('terminology_system', 'http://x')).toEqual({
      ok: false,
      error: expect.stringContaining('not enabled'),
    });
    const retry = vi.fn(async () => ({ ok: true }));
    const h2 = createSyncHandle({ db, runtime: fakeRuntime({ mode: 'pull', retryQuarantine: retry }) });
    expect(await h2.retryQuarantine('terminology_system', 'http://x')).toEqual({ ok: true });
    expect(retry).toHaveBeenCalledWith('terminology_system', 'http://x');
  });
});

describe('createSyncHandle divergences', () => {
  it('passes list/get/clear through to the store: list() is PHI-free, get() carries the body, clear() removes it', async () => {
    // Scope note: unlike the quarantine suite above, there is NO gated counterpart to contrast against
    // here — all three divergence methods are available whenever opts.divergences is set, and
    // opts.enabled/opts.mode play no part in any of them. So this does NOT cover the S7-A
    // "hidden behind a sync gate" regression class; that lives in where index.ts CONSTRUCTS the store
    // (outside both gates), which nothing currently asserts — it is a whole-slice review checklist item.
    // Seed via the REAL store (not a hand-rolled row) so this pins the actual bigint/jsonb coercion too.
    const db = await makeMigratedDb();
    const store = createSyncDivergenceStore(db);
    await recordDivergence(db, {
      resourceType: 'Observation',
      resourceId: 'o1',
      version: 2,
      localHash: 'a',
      incomingHash: 'b',
      incomingBody: { status: 'amended' },
      incomingSiteId: 'lab-a',
    });

    const handle = createSyncHandle({
      db,
      // inert here: no divergence method reads enabled/mode (see scope note above)
      runtime: fakeRuntime({ enabled: false, mode: 'push', siteId: 'lab-a' }),
      divergences: store,
    });

    const rows = await handle.listDivergences();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ resourceType: 'Observation', resourceId: 'o1', version: 2 });
    expect((rows[0] as any).incomingBody).toBeUndefined(); // list() stays PHI-free

    const full = await handle.getDivergence('Observation', 'o1', 2);
    expect(full?.incomingBody).toEqual({ status: 'amended' });

    await handle.clearDivergence('Observation', 'o1', 2);
    expect(await handle.getDivergence('Observation', 'o1', 2)).toBeUndefined();
  });

  it('degrades to empty/undefined/no-op when no divergence store was provided', async () => {
    const db = await makeMigratedDb();
    const handle = createSyncHandle({ db, runtime: fakeRuntime({ enabled: false, mode: 'push', siteId: 'lab-a' }) });
    expect(await handle.listDivergences()).toEqual([]);
    expect(await handle.getDivergence('Observation', 'o1', 2)).toBeUndefined();
    await expect(handle.clearDivergence('Observation', 'o1', 2)).resolves.toBeUndefined();
  });
});
