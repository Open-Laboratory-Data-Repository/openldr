import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mockCtx = vi.hoisted(() => ({
  close: vi.fn(),
  sync: { status: vi.fn(), triggerNow: vi.fn(), runNow: vi.fn() },
  syncActivity: { list: vi.fn() },
  fhirStore: { amend: vi.fn() },
}));
const enrollSite = vi.hoisted(() => vi.fn());
const listSites = vi.hoisted(() => vi.fn());
const rotateSite = vi.hoisted(() => vi.fn());
const revokeSite = vi.hoisted(() => vi.fn());
const exportPushBundle = vi.hoisted(() => vi.fn());
const importPushBundle = vi.hoisted(() => vi.fn());
const exportPullBundle = vi.hoisted(() => vi.fn());
const importPullBundle = vi.hoisted(() => vi.fn());
const mergePatients = vi.hoisted(() => vi.fn());
const listSiteHealth = vi.hoisted(() => vi.fn());
const getSiteHealth = vi.hoisted(() => vi.fn());
const planFns = vi.hoisted(() => ({ getSitePlan: vi.fn(), saveSitePlan: vi.fn(), copySitePlan: vi.fn() }));
const unpackBundle = vi.hoisted(() => vi.fn());
const readFile = vi.hoisted(() => vi.fn(async () => Buffer.from('bundle-bytes')));
const mocks = vi.hoisted(() => ({ recordAuditEvent: vi.fn() }));

vi.mock('node:fs/promises', () => ({ readFile }));

vi.mock('@openldr/config', () => ({ loadConfig: vi.fn(() => ({ config: true })) }));

vi.mock('@openldr/sync', () => ({ unpackBundle }));

vi.mock('@openldr/bootstrap', () => ({
  createAppContext: vi.fn(async () => mockCtx),
  enrollSite,
  listSites,
  rotateSite,
  revokeSite,
  exportPushBundle,
  importPushBundle,
  exportPullBundle,
  importPullBundle,
  mergePatients,
  listSiteHealth,
  getSiteHealth,
  getSitePlan: planFns.getSitePlan,
  saveSitePlan: planFns.saveSitePlan,
  copySitePlan: planFns.copySitePlan,
  recordAuditEvent: mocks.recordAuditEvent,
}));

import {
  runSyncEnroll,
  runSyncList,
  runSyncRotate,
  runSyncRevoke,
  runSyncExport,
  runSyncImport,
  runSyncAmend,
  runSyncMergePatient,
  runSyncNow,
  runSyncStatus,
  runSyncHealth,
  runSyncSite,
  runSyncPlanShow,
  runSyncPlanSet,
  runSyncPlanCopy,
} from './sync';

// A typed enrollment error mirrors the orchestrator's `.name`-tagged Error subclasses.
function named(name: string): Error {
  const e = new Error(name);
  e.name = name;
  return e;
}

describe('sync enroll|list|rotate|revoke commands', () => {
  let out: ReturnType<typeof vi.fn>;
  let err: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    vi.clearAllMocks();
    out = vi.spyOn(process.stdout, 'write').mockImplementation(() => true) as unknown as ReturnType<typeof vi.fn>;
    err = vi.spyOn(process.stderr, 'write').mockImplementation(() => true) as unknown as ReturnType<typeof vi.fn>;
  });
  afterEach(() => {
    out.mockRestore();
    err.mockRestore();
  });

  const stdout = (): string => out.mock.calls.map((c) => c[0]).join('');
  const stderr = (): string => err.mock.calls.map((c) => c[0]).join('');

  it('requires --central-url and never builds a context', async () => {
    await expect(runSyncEnroll('lab-a', {})).resolves.toBe(1);
    expect(enrollSite).not.toHaveBeenCalled();
    expect(mockCtx.close).not.toHaveBeenCalled();
    expect(stderr()).toContain('central URL required (use --central-url)');
  });

  it('enrolls a site, prints the secret once with the warning, and closes the context', async () => {
    const result = {
      clientId: 'sync-lab-a',
      clientSecret: 'sekret',
      siteId: 'lab-a',
      centralUrl: 'https://central.example',
      oidcIssuer: 'https://kc/realms/openldr',
      signingPrivateKey: 'deadbeefpriv',
      centralPublicKey: 'cafef00dpub',
    };
    enrollSite.mockResolvedValueOnce(result);

    await expect(runSyncEnroll('lab-a', { centralUrl: 'https://central.example' })).resolves.toBe(0);

    expect(enrollSite).toHaveBeenCalledWith(mockCtx, {
      siteId: 'lab-a',
      name: null,
      centralUrl: 'https://central.example',
      actor: null,
    });
    const text = stdout();
    expect(text).toContain('will not be shown again');
    expect((text.match(/sekret/g) ?? []).length).toBe(1); // printed exactly once
    // The one-time signing keys the lab needs are surfaced in the text block.
    expect(text).toContain('signingPrivateKey = deadbeefpriv');
    expect(text).toContain('centralPublicKey  = cafef00dpub');
    expect(mockCtx.close).toHaveBeenCalledTimes(1);
  });

  it('emits the full EnrollResult as JSON with --json', async () => {
    const result = { clientId: 'sync-lab-a', clientSecret: 's', siteId: 'lab-a', centralUrl: 'u', oidcIssuer: 'i' };
    enrollSite.mockResolvedValueOnce(result);
    await expect(runSyncEnroll('lab-a', { centralUrl: 'u', json: true })).resolves.toBe(0);
    expect(stdout()).toBe(JSON.stringify(result, null, 2) + '\n');
  });

  it('maps AlreadyEnrolledError to a rotate hint and exit 1', async () => {
    enrollSite.mockRejectedValueOnce(named('AlreadyEnrolledError'));
    await expect(runSyncEnroll('lab-a', { centralUrl: 'u' })).resolves.toBe(1);
    expect(stderr()).toContain('site already enrolled');
    expect(mockCtx.close).toHaveBeenCalledTimes(1);
  });

  it('maps InvalidSiteIdError and IdentityAdminNotConfiguredError', async () => {
    enrollSite.mockRejectedValueOnce(named('InvalidSiteIdError'));
    await expect(runSyncEnroll('BAD', { centralUrl: 'u' })).resolves.toBe(1);
    expect(stderr()).toContain('invalid site id');

    enrollSite.mockRejectedValueOnce(named('IdentityAdminNotConfiguredError'));
    await expect(runSyncEnroll('lab-a', { centralUrl: 'u' })).resolves.toBe(1);
    expect(stderr()).toContain('Keycloak admin not configured');
  });

  it('lists sites as an aligned table and JSON', async () => {
    const sites = [
      { siteId: 'lab-a', name: 'Lab A', clientId: 'sync-lab-a', enrolledAt: '2026-07-14T00:00:00.000Z', enrolledBy: null, status: 'active' },
    ];
    listSites.mockResolvedValue(sites);

    await expect(runSyncList({ json: false })).resolves.toBe(0);
    expect(stdout()).toContain('lab-a');
    expect(stdout()).toContain('sync-lab-a');

    out.mockClear();
    await expect(runSyncList({ json: true })).resolves.toBe(0);
    expect(stdout()).toBe(JSON.stringify(sites, null, 2) + '\n');
  });

  it('prints "no sites enrolled" when empty', async () => {
    listSites.mockResolvedValueOnce([]);
    await expect(runSyncList({ json: false })).resolves.toBe(0);
    expect(stdout()).toContain('no sites enrolled');
  });

  it('rotates a secret once and maps SiteNotFoundError to exit 1', async () => {
    rotateSite.mockResolvedValueOnce({ clientId: 'sync-lab-a', clientSecret: 'new-sekret', signingPrivateKey: 'rotpriv', centralPublicKey: 'rotpub' });
    await expect(runSyncRotate('lab-a', { json: false })).resolves.toBe(0);
    expect((stdout().match(/new-sekret/g) ?? []).length).toBe(1);
    expect(stdout()).toContain('will not be shown again');
    expect(stdout()).toContain('signingPrivateKey = rotpriv');
    expect(stdout()).toContain('centralPublicKey  = rotpub');

    err.mockClear();
    rotateSite.mockRejectedValueOnce(named('SiteNotFoundError'));
    await expect(runSyncRotate('nope', { json: false })).resolves.toBe(1);
    expect(stderr()).toContain('site not found');
  });

  it('revokes idempotently, in text and JSON', async () => {
    revokeSite.mockResolvedValue(undefined);
    await expect(runSyncRevoke('lab-a', { json: false })).resolves.toBe(0);
    expect(stdout()).toContain('revoked lab-a');

    out.mockClear();
    await expect(runSyncRevoke('lab-a', { json: true })).resolves.toBe(0);
    expect(stdout()).toBe(JSON.stringify({ revoked: true, siteId: 'lab-a' }, null, 2) + '\n');
  });
});

describe('sync export|import commands', () => {
  let out: ReturnType<typeof vi.fn>;
  let err: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    vi.clearAllMocks();
    out = vi.spyOn(process.stdout, 'write').mockImplementation(() => true) as unknown as ReturnType<typeof vi.fn>;
    err = vi.spyOn(process.stderr, 'write').mockImplementation(() => true) as unknown as ReturnType<typeof vi.fn>;
  });
  afterEach(() => {
    out.mockRestore();
    err.mockRestore();
  });

  const stdout = (): string => out.mock.calls.map((c) => c[0]).join('');
  const stderr = (): string => err.mock.calls.map((c) => c[0]).join('');

  const pushManifest = {
    formatVersion: 1,
    kind: 'push' as const,
    siteId: 'lab-a',
    fromCursor: 0,
    toCursor: 12,
    recordCount: 12,
    signerKeyId: 'lab-a',
    producedAt: '2026-07-14T00:00:00.000Z',
  };

  it('exports a push bundle by default (no --site) and prints the summary + path', async () => {
    exportPushBundle.mockResolvedValueOnce({ path: '/tmp/sync-push.bundle', manifest: pushManifest });
    await expect(runSyncExport({})).resolves.toBe(0);
    expect(exportPushBundle).toHaveBeenCalledWith(mockCtx, { from: undefined, out: undefined });
    expect(exportPullBundle).not.toHaveBeenCalled();
    const text = stdout();
    expect(text).toContain('kind        = push');
    expect(text).toContain('cursor      = 0 → 12');
    expect(text).toContain('recordCount = 12');
    expect(text).toContain('/tmp/sync-push.bundle');
    // No secret material is ever written by export.
    expect(text).not.toMatch(/clientSecret|signingPrivateKey/);
    expect(mockCtx.close).toHaveBeenCalledTimes(1);
  });

  it('exports a pull bundle when --site is given and forwards siteId', async () => {
    const manifest = { ...pushManifest, kind: 'pull' as const, signerKeyId: 'central' };
    exportPullBundle.mockResolvedValueOnce({ path: '/tmp/sync-pull.bundle', manifest });
    await expect(runSyncExport({ site: 'lab-a', out: '/tmp/sync-pull.bundle' })).resolves.toBe(0);
    expect(exportPullBundle).toHaveBeenCalledWith(mockCtx, { siteId: 'lab-a', out: '/tmp/sync-pull.bundle' });
    expect(stdout()).toContain('kind        = pull');
  });

  it('coerces --from to a number for a push export', async () => {
    exportPushBundle.mockResolvedValueOnce({ path: 'p', manifest: pushManifest });
    await expect(runSyncExport({ from: '7' })).resolves.toBe(0);
    expect(exportPushBundle).toHaveBeenCalledWith(mockCtx, { from: 7, out: undefined });
  });

  it('fails a pull export with no --site (exit 1) and never builds a bundle', async () => {
    await expect(runSyncExport({ kind: 'pull' })).resolves.toBe(1);
    expect(exportPullBundle).not.toHaveBeenCalled();
    expect(stderr()).toContain('--site required for a pull export');
  });

  it('emits the manifest as JSON with --json', async () => {
    exportPushBundle.mockResolvedValueOnce({ path: 'p', manifest: pushManifest });
    await expect(runSyncExport({ json: true })).resolves.toBe(0);
    expect(stdout()).toBe(JSON.stringify(pushManifest, null, 2) + '\n');
  });

  it('imports a push bundle (dispatch on manifest kind) and reports applied + ackSeq', async () => {
    unpackBundle.mockReturnValueOnce({ manifest: { kind: 'push' } });
    importPushBundle.mockResolvedValueOnce({ applied: 9, ackSeq: 12, siteId: 'lab-a' });
    await expect(runSyncImport('/tmp/in.bundle', { json: false })).resolves.toBe(0);
    expect(readFile).toHaveBeenCalledWith('/tmp/in.bundle');
    expect(importPushBundle).toHaveBeenCalledWith(mockCtx, expect.any(Buffer));
    expect(importPullBundle).not.toHaveBeenCalled();
    const text = stdout();
    expect(text).toContain('applied 9');
    expect(text).toContain('ack seq 12');
    expect(mockCtx.close).toHaveBeenCalledTimes(1);
  });

  it('imports a pull bundle and reports applied + toCursor, JSON with --json', async () => {
    unpackBundle.mockReturnValueOnce({ manifest: { kind: 'pull' } });
    importPullBundle.mockResolvedValueOnce({ applied: 3, toCursor: 40 });
    await expect(runSyncImport('/tmp/in.bundle', { json: true })).resolves.toBe(0);
    expect(importPullBundle).toHaveBeenCalledWith(mockCtx, expect.any(Buffer));
    expect(stdout()).toBe(JSON.stringify({ applied: 3, toCursor: 40 }, null, 2) + '\n');
  });

  it('maps BundleSignatureError to exit 1 with a clear message', async () => {
    unpackBundle.mockReturnValueOnce({ manifest: { kind: 'push' } });
    importPushBundle.mockRejectedValueOnce(named('BundleSignatureError'));
    await expect(runSyncImport('/tmp/in.bundle', { json: false })).resolves.toBe(1);
    expect(stderr()).toContain('bundle signature invalid — wrong key or tampered');
    expect(mockCtx.close).toHaveBeenCalledTimes(1);
  });

  it('maps BundleGapError to exit 1 with an import-earlier-first hint', async () => {
    unpackBundle.mockReturnValueOnce({ manifest: { kind: 'pull' } });
    importPullBundle.mockRejectedValueOnce(named('BundleGapError'));
    await expect(runSyncImport('/tmp/in.bundle', { json: false })).resolves.toBe(1);
    expect(stderr()).toContain('bundle is out of order');
  });

  it('maps BundleFormatError (from unpackBundle) and SiteNotFoundError to exit 1', async () => {
    unpackBundle.mockImplementationOnce(() => { throw named('BundleFormatError'); });
    await expect(runSyncImport('/tmp/bad', { json: false })).resolves.toBe(1);
    expect(stderr()).toContain('not a valid bundle file');

    err.mockClear();
    unpackBundle.mockReturnValueOnce({ manifest: { kind: 'push' } });
    importPushBundle.mockRejectedValueOnce(named('SiteNotFoundError'));
    await expect(runSyncImport('/tmp/in.bundle', { json: false })).resolves.toBe(1);
    expect(stderr()).toContain('unknown or revoked site');
  });
});

describe('sync CLI audit', () => {
  let out: ReturnType<typeof vi.fn>;
  let err: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    vi.clearAllMocks();
    out = vi.spyOn(process.stdout, 'write').mockImplementation(() => true) as unknown as ReturnType<typeof vi.fn>;
    err = vi.spyOn(process.stderr, 'write').mockImplementation(() => true) as unknown as ReturnType<typeof vi.fn>;
  });
  afterEach(() => {
    out.mockRestore();
    err.mockRestore();
  });
  const stdout = (): string => out.mock.calls.map((c) => c[0]).join('');

  it('sync enroll records settings.sync.enroll at cli parity', async () => {
    enrollSite.mockResolvedValueOnce({
      clientId: 'sync-lab-1',
      clientSecret: 'sekret',
      siteId: 'lab-1',
      centralUrl: 'https://c',
      oidcIssuer: 'https://kc/realms/openldr',
      signingPrivateKey: 'priv',
      centralPublicKey: 'pub',
    });

    await expect(runSyncEnroll('lab-1', { centralUrl: 'https://c', json: true })).resolves.toBe(0);

    expect(mocks.recordAuditEvent).toHaveBeenCalledWith(
      mockCtx,
      expect.objectContaining({ actorType: 'cli' }),
      expect.objectContaining({
        action: 'settings.sync.enroll',
        entityType: 'sync_site',
        entityId: 'lab-1',
        metadata: expect.objectContaining({ clientId: 'sync-lab-1' }),
      }),
    );
  });

  it('sync rotate records settings.sync.rotate at cli parity', async () => {
    rotateSite.mockResolvedValueOnce({
      clientId: 'sync-lab-1',
      clientSecret: 'new-sekret',
      signingPrivateKey: 'rotpriv',
      centralPublicKey: 'rotpub',
    });

    await expect(runSyncRotate('lab-1', { json: true })).resolves.toBe(0);

    expect(mocks.recordAuditEvent).toHaveBeenCalledWith(
      mockCtx,
      expect.objectContaining({ actorType: 'cli' }),
      expect.objectContaining({
        action: 'settings.sync.rotate',
        entityType: 'sync_site',
        entityId: 'lab-1',
        metadata: expect.objectContaining({ clientId: 'sync-lab-1' }),
      }),
    );
  });

  it('sync revoke records settings.sync.revoke at cli parity', async () => {
    revokeSite.mockResolvedValueOnce(undefined);

    await expect(runSyncRevoke('lab-1', { json: true })).resolves.toBe(0);

    expect(mocks.recordAuditEvent).toHaveBeenCalledWith(
      mockCtx,
      expect.objectContaining({ actorType: 'cli' }),
      expect.objectContaining({
        action: 'settings.sync.revoke',
        entityType: 'sync_site',
        entityId: 'lab-1',
        metadata: {},
      }),
    );
  });

  it('sync amend records settings.sync.amend at cli parity', async () => {
    mockCtx.fhirStore.amend.mockResolvedValueOnce({ version: 3, provenanceId: 'prov-1', siteId: 'lab-1' });

    await expect(
      runSyncAmend({ resourceType: 'Observation', id: 'obs-1', status: 'corrected', activity: 'correct', json: true }),
    ).resolves.toBe(0);

    expect(mocks.recordAuditEvent).toHaveBeenCalledWith(
      mockCtx,
      expect.objectContaining({ actorType: 'cli' }),
      expect.objectContaining({
        action: 'settings.sync.amend',
        entityType: 'Observation',
        entityId: 'obs-1',
        metadata: { version: 3, provenanceId: 'prov-1', siteId: 'lab-1', activity: 'correct' },
      }),
    );
  });

  it("sync amend defaults metadata.activity to 'amend' when --activity is omitted (HTTP-twin parity)", async () => {
    mockCtx.fhirStore.amend.mockResolvedValueOnce({ version: 1, provenanceId: 'prov-9', siteId: 'lab-1' });

    await expect(
      runSyncAmend({ resourceType: 'Observation', id: 'obs-9', status: 'corrected', json: true }),
    ).resolves.toBe(0);

    expect(mocks.recordAuditEvent).toHaveBeenCalledWith(
      mockCtx,
      expect.objectContaining({ actorType: 'cli' }),
      expect.objectContaining({
        action: 'settings.sync.amend',
        entityType: 'Observation',
        entityId: 'obs-9',
        metadata: { version: 1, provenanceId: 'prov-9', siteId: 'lab-1', activity: 'amend' },
      }),
    );
  });

  it('sync merge-patient records settings.sync.merge at cli parity', async () => {
    mergePatients.mockResolvedValueOnce({ survivorId: 'pat-1', duplicateId: 'pat-2', repointed: 4, provenanceId: 'prov-2', siteId: 'lab-1' });

    await expect(runSyncMergePatient({ survivor: 'pat-1', duplicate: 'pat-2', json: true })).resolves.toBe(0);

    expect(mocks.recordAuditEvent).toHaveBeenCalledWith(
      mockCtx,
      expect.objectContaining({ actorType: 'cli' }),
      expect.objectContaining({
        action: 'settings.sync.merge',
        entityType: 'Patient',
        entityId: 'pat-2',
        metadata: { survivorId: 'pat-1', duplicateId: 'pat-2', repointed: 4, provenanceId: 'prov-2' },
      }),
    );
  });

  it('sync now records settings.sync.now at cli parity when triggered', async () => {
    mockCtx.sync.status.mockResolvedValueOnce({ enabled: true });
    mockCtx.sync.runNow.mockResolvedValueOnce({ push: { outcome: 'drained', applied: 0 }, pull: { outcome: 'drained', applied: 0 } });

    await expect(runSyncNow({ json: true })).resolves.toBe(0);

    expect(mockCtx.sync.runNow).toHaveBeenCalledTimes(1);
    expect(mocks.recordAuditEvent).toHaveBeenCalledWith(
      mockCtx,
      expect.objectContaining({ actorType: 'cli' }),
      expect.objectContaining({
        action: 'settings.sync.now',
        entityType: 'app_settings',
        entityId: 'sync',
        metadata: {},
      }),
    );
  });

  it('sync now does NOT record an audit event when sync is disabled', async () => {
    mockCtx.sync.status.mockResolvedValueOnce({ enabled: false });

    await expect(runSyncNow({ json: true })).resolves.toBe(1);

    expect(mockCtx.sync.runNow).not.toHaveBeenCalled();
    expect(mocks.recordAuditEvent).not.toHaveBeenCalled();
  });

  // R2 (computer-use run 2026-12-11): `sync now` printed "sync triggered" and exited 0 while both
  // cycles failed with "driver has already been destroyed". It now waits for the cycles.
  it('sync now waits for the cycles and exits 1 naming a failed direction', async () => {
    mockCtx.sync.status.mockResolvedValueOnce({ enabled: true });
    mockCtx.sync.runNow.mockResolvedValueOnce({
      push: { outcome: 'failed', applied: 0, error: 'central refused the token' },
      pull: { outcome: 'drained', applied: 44 },
    });

    await expect(runSyncNow({ json: false })).resolves.toBe(1);

    const text = stdout();
    expect(text).toContain('push = failed: central refused the token');
    expect(text).toContain('pull = done, 44 applied');
    expect(text).not.toContain('sync triggered');
  });

  it('sync now exits 0 and prints each direction when both finish', async () => {
    mockCtx.sync.status.mockResolvedValueOnce({ enabled: true });
    mockCtx.sync.runNow.mockResolvedValueOnce({ push: { outcome: 'drained', applied: 261 }, pull: null });

    await expect(runSyncNow({ json: false })).resolves.toBe(0);

    expect(stdout()).toContain('push = done, 261 applied');
    expect(stdout()).toContain('pull = not run on this node');
  });

  // Codex review S3: a drain that stopped at its time limit has more to send; it is not "done".
  it('sync now says when a drain stopped at its time limit with more waiting', async () => {
    mockCtx.sync.status.mockResolvedValueOnce({ enabled: true });
    mockCtx.sync.runNow.mockResolvedValueOnce({ push: { outcome: 'progressed', applied: 500 }, pull: { outcome: 'drained', applied: 0 } });

    await expect(runSyncNow({ json: false })).resolves.toBe(0);
    expect(stdout()).toContain('push = stopped at the time limit, 500 applied, more waiting');
    expect(stdout()).not.toContain('push = done');
  });

  it('sync now exits 1 when a sync was already running, rather than claiming success', async () => {
    mockCtx.sync.status.mockResolvedValueOnce({ enabled: true });
    mockCtx.sync.runNow.mockResolvedValueOnce({ push: { outcome: 'busy', applied: 0 }, pull: { outcome: 'drained', applied: 0 } });

    await expect(runSyncNow({ json: false })).resolves.toBe(1);
    expect(stdout()).toContain('push = already running; try again when it ends');
  });
});

// Central management slice 1: IT at central reads each site's report.
describe('sync health|site commands', () => {
  let out: ReturnType<typeof vi.fn>;
  let err: ReturnType<typeof vi.fn>;
  beforeEach(() => {
    vi.clearAllMocks();
    out = vi.spyOn(process.stdout, 'write').mockImplementation(() => true) as unknown as ReturnType<typeof vi.fn>;
    err = vi.spyOn(process.stderr, 'write').mockImplementation(() => true) as unknown as ReturnType<typeof vi.fn>;
  });
  afterEach(() => {
    out.mockRestore();
    err.mockRestore();
  });
  const stdout = (): string => out.mock.calls.map((c) => c[0]).join('');
  const stderr = (): string => err.mock.calls.map((c) => c[0]).join('');

  const row = {
    siteId: 'lab-a', name: 'Lab A', status: 'active', health: 'warning', receivedAt: '2026-11-30T11:58:00.000Z',
    report: {
      reportedAt: '2026-11-30T11:58:00.000Z', version: '0.1.15', installKind: 'launcher', intervalMinutes: 15,
      bundles: [{ id: 'lab-bench', version: '0.6.7', type: 'plugin', status: 'enabled' }],
      sync: {
        mode: 'bidirectional',
        push: { lastSuccessAt: '2026-11-30T11:50:00.000Z', lastErrorAt: null, lastError: null, lastOkAt: null },
        pull: { lastSuccessAt: null, lastErrorAt: '2026-11-30T11:55:00.000Z', lastError: 'central responded 503', lastOkAt: null },
        pendingPush: 3, oldestPendingAt: '2026-11-30T11:00:00.000Z', quarantined: 0, divergences: 0,
      },
      diskFreeBytes: 12_500_000_000,
    },
  };
  // As central sends it: one rule, worked out by site-health.ts (Codex #599).
  (row as Record<string, unknown>).directions = { push: { failed: false, workedAt: '2026-11-30T11:50:00.000Z' }, pull: { failed: true, workedAt: null } };
  const never = { siteId: 'lab-b', name: null, status: 'active', health: 'never', receivedAt: null, report: null, directions: null };

  it('sync health prints a table with health, version, kind and last report', async () => {
    listSiteHealth.mockResolvedValueOnce([row, never]);
    await expect(runSyncHealth({ json: false })).resolves.toBe(0);
    const text = stdout();
    for (const head of ['SITE ID', 'NAME', 'HEALTH', 'VERSION', 'KIND', 'LAST REPORT']) expect(text).toContain(head);
    expect(text).toMatch(/lab-a\s+Lab A\s+warning\s+0\.1\.15\s+launcher\s+2026-11-30T11:58:00\.000Z/);
    expect(text).toMatch(/lab-b\s+-\s+never\s+-\s+-\s+-/);
  });

  it('sync health --json prints the rows', async () => {
    listSiteHealth.mockResolvedValueOnce([row]);
    await expect(runSyncHealth({ json: true })).resolves.toBe(0);
    expect(stdout()).toBe(JSON.stringify([row], null, 2) + '\n');
  });

  it('sync health with no sites says so', async () => {
    listSiteHealth.mockResolvedValueOnce([]);
    await expect(runSyncHealth({ json: false })).resolves.toBe(0);
    expect(stdout()).toContain('no sites enrolled');
  });

  it('sync site prints version, kind, sync state, plugins and health', async () => {
    getSiteHealth.mockResolvedValueOnce(row);
    await expect(runSyncSite('lab-a', { json: false })).resolves.toBe(0);
    const text = stdout();
    expect(getSiteHealth).toHaveBeenCalledWith(expect.anything(), 'lab-a');
    for (const want of ['health', 'warning', '0.1.15', 'launcher', 'central responded 503', 'lab-bench', '0.6.7', '11.6 GB', '3']) {
      expect(text).toContain(want);
    }
  });

  it('sync site says when a site has not reported yet', async () => {
    getSiteHealth.mockResolvedValueOnce(never);
    await expect(runSyncSite('lab-b', { json: false })).resolves.toBe(0);
    expect(stdout()).toContain('this site has not reported yet');
  });

  it('sync site --json prints the row', async () => {
    getSiteHealth.mockResolvedValueOnce(row);
    await expect(runSyncSite('lab-a', { json: true })).resolves.toBe(0);
    expect(stdout()).toBe(JSON.stringify(row, null, 2) + '\n');
  });

  it('sync site says when the stored report cannot be read, apart from never reported', async () => {
    getSiteHealth.mockResolvedValueOnce({ ...never, receivedAt: '2026-11-30T11:00:00.000Z' });
    await expect(runSyncSite('lab-b', { json: false })).resolves.toBe(0);
    const text = stdout();
    expect(text).toContain('the last report could not be read');
    expect(text).not.toContain('has not reported yet');
  });

  it('escapes line breaks and terminal control characters from the site in plain text', async () => {
    const hostile = {
      ...row,
      report: {
        ...row.report,
        version: '0.1.15\nlab-z  Lab Z  ok',
        bundles: [{ id: 'evil\u001b[2Jid', version: '1\r2', type: 'plugin', status: 'on\u0007' }],
        sync: { ...row.report.sync, pull: { lastSuccessAt: null, lastErrorAt: '2026-11-30T11:55:00.000Z', lastError: 'bad\nhealth      = ok', lastOkAt: null } },
      },
    };
    getSiteHealth.mockResolvedValueOnce(hostile);
    await expect(runSyncSite('lab-a', { json: false })).resolves.toBe(0);
    const text = stdout();
    expect(text).not.toMatch(/\u001b|\u0007|\r/);
    expect(text).toContain('0.1.15\\nlab-z');
    expect(text).toContain('evil\\u001b[2Jid');
    expect(text).toContain('bad\\nhealth');
    // Only the real health line starts with "health".
    expect(text.split('\n').filter((l) => l.startsWith('health'))).toHaveLength(1);

    out.mockClear();
    listSiteHealth.mockResolvedValueOnce([hostile]);
    await expect(runSyncHealth({ json: false })).resolves.toBe(0);
    expect(stdout().trimEnd().split('\n')).toHaveLength(2); // the head and one row
  });

  it('keeps --json lossless', async () => {
    const hostile = { ...row, report: { ...row.report, version: '0.1.15\nx' } };
    getSiteHealth.mockResolvedValueOnce(hostile);
    await expect(runSyncSite('lab-a', { json: true })).resolves.toBe(0);
    expect(JSON.parse(stdout()).report.version).toBe('0.1.15\nx');
  });

  it('sync site says when a direction last worked, and an error only while it is the latest', async () => {
    const quiet = {
      ...row,
      report: {
        ...row.report,
        sync: {
          ...row.report.sync,
          push: { lastSuccessAt: null, lastErrorAt: null, lastError: null, lastOkAt: '2026-11-30T11:58:00.000Z' },
          pull: { lastSuccessAt: null, lastErrorAt: '2026-11-30T11:50:00.000Z', lastError: 'old 403', lastOkAt: '2026-11-30T11:57:00.000Z' },
        },
      },
    };
    (quiet as Record<string, unknown>).directions = { push: { failed: false, workedAt: '2026-11-30T11:58:00.000Z' }, pull: { failed: false, workedAt: '2026-11-30T11:57:00.000Z' } };
    getSiteHealth.mockResolvedValueOnce(quiet);
    await expect(runSyncSite('lab-a', { json: false })).resolves.toBe(0);
    const text = stdout();
    expect(text).toMatch(/push\s+= worked 2026-11-30T11:58:00\.000Z/);
    expect(text).toMatch(/pull\s+= worked 2026-11-30T11:57:00\.000Z/);
    expect(text).not.toContain('old 403');
    expect(text).not.toContain('never');
  });

  it("shows central's outcome, not its own reading of the times (a tie inside one millisecond)", async () => {
    const tie = {
      ...row,
      report: { ...row.report, sync: { ...row.report.sync, pull: { lastSuccessAt: null, lastErrorAt: '2026-11-30T10:00:00.123999Z', lastError: 'late 403', lastOkAt: '2026-11-30T10:00:00.123001Z' } } },
      directions: { push: { failed: false, workedAt: '2026-11-30T11:50:00.000Z' }, pull: { failed: true, workedAt: '2026-11-30T10:00:00.123001Z' } },
    };
    getSiteHealth.mockResolvedValueOnce(tie);
    await expect(runSyncSite('lab-a', { json: false })).resolves.toBe(0);
    expect(stdout()).toMatch(/pull\s+= failed 2026-11-30T10:00:00\.123999Z: late 403; last worked 2026-11-30T10:00:00\.123001Z/);
  });

  it('sync health prints unreadable for a report central holds but cannot read', async () => {
    listSiteHealth.mockResolvedValueOnce([{ ...never, receivedAt: '2026-11-30T11:00:00.000Z' }]);
    await expect(runSyncHealth({ json: false })).resolves.toBe(0);
    expect(stdout()).toMatch(/lab-b\s+-\s+unreadable/);
  });

  it('sync site of an unknown id exits 1', async () => {
    getSiteHealth.mockResolvedValueOnce(undefined);
    await expect(runSyncSite('nope', { json: false })).resolves.toBe(1);
    expect(stderr()).toContain('site not found: nope');
  });
});

// Central management slice 2: a plan per site, from the CLI at central.
describe('sync plan show|set|copy commands', () => {
  let out: ReturnType<typeof vi.fn>;
  let err: ReturnType<typeof vi.fn>;
  beforeEach(() => {
    vi.clearAllMocks();
    out = vi.spyOn(process.stdout, 'write').mockImplementation(() => true) as unknown as ReturnType<typeof vi.fn>;
    err = vi.spyOn(process.stderr, 'write').mockImplementation(() => true) as unknown as ReturnType<typeof vi.fn>;
  });
  afterEach(() => { out.mockRestore(); err.mockRestore(); });
  const stdout = (): string => out.mock.calls.map((c) => c[0]).join('');
  const stderr = (): string => err.mock.calls.map((c) => c[0]).join('');
  const view = {
    siteId: 'lab-a', revision: 2, savedAt: '2026-11-30T12:00:00.000Z', savedBy: 'it',
    plan: { plugins: [{ id: 'lab-bench', version: '0.6.7' }], packs: [{ id: 'lab-profile', version: '0.1.0' }], settings: { syncIntervalMinutes: 30, updateCheckEnabled: false } },
    result: { revision: 1, outcome: 'failed', by: 'site-admin', at: '2026-11-30T11:00:00.000Z', steps: [{ kind: 'pack', id: 'lab-profile', to: '0.1.0', ok: false, error: 'not found' }] },
  };

  it('show prints the revision, the plan and the last result', async () => {
    planFns.getSitePlan.mockResolvedValueOnce(view);
    await expect(runSyncPlanShow('lab-a', { json: false })).resolves.toBe(0);
    const text = stdout();
    for (const want of ['revision 2', 'plugin lab-bench 0.6.7', 'pack lab-profile 0.1.0', 'sync interval 30 min', 'update check off', 'last result: revision 1 failed', 'pack lab-profile 0.1.0: not found']) {
      expect(text).toContain(want);
    }
  });

  it('show prints the OpenLDR version the plan names (Codex #711)', async () => {
    planFns.getSitePlan.mockResolvedValueOnce({ ...view, plan: { ...view.plan, openldrVersion: '0.1.16' } });
    await expect(runSyncPlanShow('lab-a', { json: false })).resolves.toBe(0);
    expect(stdout()).toContain('OpenLDR 0.1.16');
  });

  it('show names a failed OpenLDR update as OpenLDR, as the site does (slice 4 live check)', async () => {
    planFns.getSitePlan.mockResolvedValueOnce({ ...view, result: { ...view.result, steps: [{ kind: 'openldr', id: 'openldr', to: '0.1.98', ok: false, error: 'did not start' }] } });
    await expect(runSyncPlanShow('lab-a', { json: false })).resolves.toBe(0);
    expect(stdout()).toContain('  OpenLDR 0.1.98: did not start');
    expect(stdout()).not.toContain('openldr openldr');
  });

  it('show of a site with no plan says so', async () => {
    planFns.getSitePlan.mockResolvedValueOnce({ ...view, revision: null, plan: null, result: null });
    await expect(runSyncPlanShow('lab-a', { json: false })).resolves.toBe(0);
    expect(stdout()).toContain('no plan for lab-a');
  });

  it('set builds the plan from repeated flags and saves it', async () => {
    planFns.saveSitePlan.mockResolvedValueOnce({ ...view, revision: 3 });
    await expect(runSyncPlanSet('lab-a', { plugin: ['lab-bench@0.6.7'], pack: ['lab-profile@0.1.0'], syncInterval: '30', updateCheck: 'off', json: false })).resolves.toBe(0);
    expect(planFns.saveSitePlan).toHaveBeenCalledWith(expect.anything(), 'lab-a', {
      plugins: [{ id: 'lab-bench', version: '0.6.7' }], packs: [{ id: 'lab-profile', version: '0.1.0' }],
      settings: { syncIntervalMinutes: 30, updateCheckEnabled: false },
    }, expect.objectContaining({ actorType: expect.any(String) }));
    expect(stdout()).toContain('saved revision 3');
  });

  it('set takes --openldr for the OpenLDR version, and refuses one that is not a plain version', async () => {
    planFns.saveSitePlan.mockResolvedValueOnce({ ...view, revision: 4 });
    await expect(runSyncPlanSet('lab-a', { openldr: '0.1.16', json: false })).resolves.toBe(0);
    expect(planFns.saveSitePlan).toHaveBeenCalledWith(expect.anything(), 'lab-a', { plugins: [], packs: [], settings: {}, openldrVersion: '0.1.16' }, expect.anything());
    planFns.saveSitePlan.mockClear();
    await expect(runSyncPlanSet('lab-a', { openldr: 'latest', json: false })).resolves.toBe(1);
    // The parser allows at most nine digits a part (Codex #711): refused here, not at save.
    await expect(runSyncPlanSet('lab-a', { openldr: '1234567890.1.1', json: false })).resolves.toBe(1);
    expect(stderr()).toContain('--openldr takes a version such as 0.1.16');
    expect(planFns.saveSitePlan).not.toHaveBeenCalled();
  });

  it('set refuses a bad id@version, a bad interval and a bad on|off, saving nothing', async () => {
    await expect(runSyncPlanSet('lab-a', { plugin: ['lab-bench'], json: false })).resolves.toBe(1);
    expect(stderr()).toContain('"lab-bench" is not <id>@<version>');
    await expect(runSyncPlanSet('lab-a', { syncInterval: 'often', json: false })).resolves.toBe(1);
    await expect(runSyncPlanSet('lab-a', { updateCheck: 'maybe', json: false })).resolves.toBe(1);
    expect(planFns.saveSitePlan).not.toHaveBeenCalled();
  });

  it('set maps an invalid plan and an unknown site to exit 1', async () => {
    planFns.saveSitePlan.mockRejectedValueOnce(Object.assign(new Error('invalid plan'), { name: 'InvalidPlanError' }));
    await expect(runSyncPlanSet('lab-a', { json: false })).resolves.toBe(1);
    planFns.saveSitePlan.mockRejectedValueOnce(Object.assign(new Error('site not found: nope'), { name: 'SiteNotFoundError' }));
    await expect(runSyncPlanSet('nope', { json: false })).resolves.toBe(1);
    expect(stderr()).toContain('site not found: nope');
  });

  it('copy copies and reports the new revision; no plan at the source is exit 1', async () => {
    planFns.copySitePlan.mockResolvedValueOnce({ ...view, siteId: 'lab-b', revision: 1 });
    await expect(runSyncPlanCopy('lab-a', 'lab-b', { json: false })).resolves.toBe(0);
    expect(planFns.copySitePlan).toHaveBeenCalledWith(expect.anything(), 'lab-a', 'lab-b', expect.anything());
    expect(stdout()).toContain('lab-b now has revision 1');
    planFns.copySitePlan.mockRejectedValueOnce(Object.assign(new Error('site has no plan: lab-a'), { name: 'NoPlanError' }));
    await expect(runSyncPlanCopy('lab-a', 'lab-b', { json: false })).resolves.toBe(1);
  });

  // Codex Task 8 finding 4: a typed site id in an error goes to a terminal escaped, and exact in --json.
  it('an error naming a site id escapes control characters, and --json keeps the id exact', async () => {
    planFns.copySitePlan.mockRejectedValueOnce(Object.assign(new Error('site not found: a\u001b[2Jb'), { name: 'SiteNotFoundError' }));
    await expect(runSyncPlanCopy('a\u001b[2Jb', 'lab-b', { json: false })).resolves.toBe(1);
    expect(stderr()).toContain('site not found: a\\u001b[2Jb');
    expect(stderr()).not.toContain('\u001b');
    planFns.copySitePlan.mockRejectedValueOnce(Object.assign(new Error('site not found: a\u001b[2Jb'), { name: 'SiteNotFoundError' }));
    await expect(runSyncPlanCopy('a\u001b[2Jb', 'lab-b', { json: true })).resolves.toBe(1);
    expect(JSON.parse(stdout().trim().split('\n').slice(-3).join('\n'))).toEqual({ error: 'site not found: a\u001b[2Jb' });
  });
});

describe('sync status', () => {
  let out: ReturnType<typeof vi.fn>;
  beforeEach(() => {
    vi.clearAllMocks();
    out = vi.spyOn(process.stdout, 'write').mockImplementation(() => true) as unknown as ReturnType<typeof vi.fn>;
  });
  afterEach(() => { out.mockRestore(); });
  const stdout = (): string => out.mock.calls.map((c) => c[0]).join('');

  // As this command's own process sees it: the times and errors of the server's memory are empty.
  const dir = (over = {}) => ({ running: true, lastSeq: 5, lastSyncedAt: null, lastAttemptAt: null, lastOkAt: null, lastSuccessAt: null, lastErrorAt: null, lastError: null, ...over });
  const status = (over = {}) => ({ enabled: true, mode: 'bidirectional', centralUrl: 'https://central.example', siteId: 'lab-a', push: dir(), pull: dir(), pendingPush: 0, ...over });
  const row = (event: string, occurredAt: string, error: string | null = null) => ({ id: occurredAt, direction: 'pull', event, occurredAt, records: 1, error, metadata: null });
  const stored = (pull: unknown[]) => mockCtx.syncActivity.list.mockImplementation(async (o: { direction: string }) => (o.direction === 'pull' ? pull : []));

  it('shows the last failure the server stored', async () => {
    mockCtx.sync.status.mockResolvedValueOnce(status());
    stored([row('failed', '2026-12-30T10:00:00.000Z', 'central answered 401'), row('synced', '2026-12-30T09:00:00.000Z')]);
    await expect(runSyncStatus({ json: false })).resolves.toBe(0);
    expect(stdout()).toContain('pull last error = 2026-12-30T10:00:00.000Z · central answered 401');
    expect(stdout()).not.toContain('push last error');
    expect(mockCtx.close).toHaveBeenCalledTimes(1);
  });

  it('leaves a failure out of the text once records moved after it, and keeps both times in JSON', async () => {
    const rows = [row('synced', '2026-12-30T11:00:00.000Z'), row('failed', '2026-12-30T10:00:00.000Z', 'central answered 401')];
    mockCtx.sync.status.mockResolvedValue(status());
    stored(rows);
    await runSyncStatus({ json: false });
    expect(stdout()).not.toContain('last error');
    out.mockClear();
    await runSyncStatus({ json: true });
    expect(JSON.parse(stdout()).pull).toMatchObject({ lastSuccessAt: '2026-12-30T11:00:00.000Z', lastErrorAt: '2026-12-30T10:00:00.000Z', lastError: 'central answered 401' });
  });

  it('keeps an error of its own process, and reads nothing for a direction that is off', async () => {
    mockCtx.sync.status.mockResolvedValueOnce(status({ push: null, pull: dir({ lastErrorAt: '2026-12-30T12:00:00.000Z', lastError: 'fresh' }) }));
    stored([row('failed', '2026-12-30T10:00:00.000Z', 'older')]);
    await runSyncStatus({ json: true });
    expect(JSON.parse(stdout())).toMatchObject({ push: null, pull: { lastError: 'fresh' } });
    expect(mockCtx.syncActivity.list).toHaveBeenCalledTimes(1);
  });

  it('prints control characters of an error as text', async () => {
    mockCtx.sync.status.mockResolvedValueOnce(status());
    stored([row('failed', '2026-12-30T10:00:00.000Z', 'bad\u001b[2Jline')]);
    await runSyncStatus({ json: false });
    expect(stdout()).not.toContain('\u001b');
  });
});
