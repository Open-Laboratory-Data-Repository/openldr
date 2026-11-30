import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// Fake plugin runtime methods
const mockPlugins = vi.hoisted(() => ({
  install: vi.fn(),
  list: vi.fn(),
  rollback: vi.fn(),
  setEnabled: vi.fn(),
  remove: vi.fn(),
  load: vi.fn(),
  test: vi.fn(),
}));

const mockPacks = vi.hoisted(() => ({
  check: vi.fn(),
  install: vi.fn(),
  list: vi.fn(),
  removal: vi.fn(),
  detach: vi.fn(),
}));

const mockForms = vi.hoisted(() => ({
  install: vi.fn(),
  list: vi.fn(),
}));

const mockRegs = vi.hoisted(() => ({ listAvailable: vi.fn(), findBundle: vi.fn() }));

const mockCtx = vi.hoisted(() => ({
  close: vi.fn(),
  cfg: {},
  numberSettings: { get: vi.fn(async () => 1) },
  plugins: mockPlugins,
  marketplacePacks: mockPacks,
  marketplaceForms: mockForms,
}));

vi.mock('@openldr/config', () => ({
  loadConfig: vi.fn(() => ({ config: true })),
}));

const mockInstallList = vi.hoisted(() => vi.fn());
const mockInternalClose = vi.hoisted(() => vi.fn());

vi.mock('@openldr/db', () => ({
  createInternalDb: vi.fn(() => ({ db: {}, close: mockInternalClose })),
  createMarketplaceInstallStore: vi.fn(() => ({ list: mockInstallList })),
}));

const PackRemovalError = vi.hoisted(() => class PackRemovalError extends Error {
  constructor(readonly holders: { role: string; users: string[] }[]) {
    super('users still hold a role this pack made');
  }
});

vi.mock('@openldr/bootstrap', async () => ({
  // The real shared install call, so the assertions below still see the store calls it makes. Only
  // its own file is loaded: it imports types alone, so the mocked marketplace package stays mocked.
  installMarketplaceBundle: (await vi.importActual<typeof import('../../bootstrap/src/marketplace-install')>('../../bootstrap/src/marketplace-install')).installMarketplaceBundle,
  CE_VERSION: '0.1.12',
  createMarketplaceRegistries: vi.fn(() => mockRegs),
  createIngestContext: vi.fn(async () => mockCtx),
  createAppContext: vi.fn(async () => mockCtx),
  PackRemovalError,
}));

// The signed-in caller of a served command. 'local' is a run on the box, as in a test.
const mockServedCaller = vi.hoisted(() => vi.fn(async (): Promise<unknown> => 'local'));
vi.mock('./served-caller', () => ({ servedCaller: mockServedCaller }));

const mockPluginRemoval = vi.hoisted(() => ({
  runWholePluginRemove: vi.fn(async () => 0),
  runPluginVersionRemove: vi.fn(async () => 0),
}));
vi.mock('./plugin-removal', () => mockPluginRemoval);

// Mock readBundle / verifyBundle from @openldr/marketplace
const mockBundle = vi.hoisted(() => ({
  manifest: {
    id: 'demo',
    version: '1.0.0',
    publisher: { id: 'acme', name: 'Acme', keyFingerprint: 'a'.repeat(64) },
    compatibility: { ceVersion: '*' },
    capabilities: [{ kind: 'emit-fhir', resourceTypes: ['Patient'] }],
  },
  raw: {},
  wasm: new Uint8Array([1, 2, 3]),
  publicKeyDer: new Uint8Array([4, 5, 6]),
  payloadSha256: 'abc123',
}));

vi.mock('@openldr/marketplace', async (importOriginal) => {
  const real = await importOriginal<typeof import('@openldr/marketplace')>();
  return {
    readBundle: vi.fn(async () => mockBundle),
    verifyBundle: vi.fn(() => ({ valid: true, fingerprint: 'f'.repeat(64) })),
    requiredNewerCe: real.requiredNewerCe,
    UnreadableManifestError: real.UnreadableManifestError,
  };
});

import {
  runMarketAdd,
  runMarketBrowse,
  parseBundleSpec,
  runMarketVerify,
  runMarketInstall,
  runMarketUpdate,
  runMarketList,
  runMarketRollback,
  runMarketEnable,
  runMarketDisable,
  runMarketRemove,
  runMarketRemoveCommand,
} from './market';
import { setActorOverride } from './cli-actor';

describe('market commands', () => {
  let writeSpy: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    vi.clearAllMocks();
    mockPacks.list.mockReset();
    mockPacks.list.mockResolvedValue([]);
    mockInstallList.mockReset();
    mockInstallList.mockResolvedValue([]);
    writeSpy = vi.spyOn(process.stdout, 'write').mockImplementation(() => true) as unknown as ReturnType<typeof vi.fn>;
  });

  afterEach(() => {
    writeSpy.mockRestore();
  });

  // ------------------------------------------------------------------
  // verify
  // ------------------------------------------------------------------
  it('verify: calls readBundle + verifyBundle and emits JSON', async () => {
    const { readBundle, verifyBundle } = await import('@openldr/marketplace');
    const code = await runMarketVerify('/some/dir', { json: true });
    expect(readBundle).toHaveBeenCalledWith('/some/dir');
    expect(verifyBundle).toHaveBeenCalledWith(mockBundle);
    expect(code).toBe(0);
    const written = writeSpy.mock.calls[0][0] as string;
    const parsed = JSON.parse(written);
    expect(parsed.id).toBe('demo');
    expect(parsed.valid).toBe(true);
  });

  it('verify: returns 1 when verifyBundle returns invalid', async () => {
    const { verifyBundle } = await import('@openldr/marketplace');
    (verifyBundle as ReturnType<typeof vi.fn>).mockReturnValueOnce({ valid: false, fingerprint: '0'.repeat(64) });
    const code = await runMarketVerify('/some/dir', { json: false });
    expect(code).toBe(1);
  });

  // A CE 0.1.12 cannot read lab-bench 0.6.2, which needs 0.1.13 (2026-11-26). Say which CE it needs.
  it('verify and install: a bundle made for a later CE names the CE version it needs', async () => {
    const { readBundle, UnreadableManifestError } = await import('@openldr/marketplace');
    const err = () => new UnreadableManifestError(
      { raw: { id: 'lab-bench', version: '0.6.2', compatibility: { ceVersion: '>=0.1.13' } }, wasm: new Uint8Array(), publicKeyDer: new Uint8Array(), payloadSha256: '' },
      new Error('unknown capability'),
    );
    (readBundle as ReturnType<typeof vi.fn>).mockRejectedValueOnce(err()).mockRejectedValueOnce(err());
    const errSpy = vi.spyOn(process.stderr, 'write').mockImplementation(() => true);
    try {
      expect(await runMarketVerify('/some/dir', { json: false })).toBe(1);
      expect(await runMarketInstall('/some/dir', { json: false })).toBe(1);
      expect(errSpy.mock.calls.map((c) => String(c[0]))).toEqual([
        'market verify failed: lab-bench 0.6.2 cannot be read by this CLI; it asks for CE >=0.1.13\n',
        'market install failed: lab-bench 0.6.2 needs CE >=0.1.13; this CE is 0.1.12\n',
      ]);
    } finally {
      errSpy.mockRestore();
    }
  });

  // ------------------------------------------------------------------
  // browse / add (M6, 2026-11-26): a headless lab installs from the marketplace by id
  // ------------------------------------------------------------------
  it('parseBundleSpec reads <id> and <id>@<version>, and refuses anything else', () => {
    expect(parseBundleSpec('lab-bench')).toEqual({ id: 'lab-bench' });
    expect(parseBundleSpec('lab-bench@0.6.2')).toEqual({ id: 'lab-bench', version: '0.6.2' });
    expect(parseBundleSpec('../etc')).toBeNull();
    expect(parseBundleSpec('Lab Bench')).toBeNull();
  });

  it('browse lists each bundle with its registry, and which need a newer CE', async () => {
    mockRegs.listAvailable.mockResolvedValueOnce({
      registries: [{ name: 'Default registry' }],
      listings: [
        { id: 'lab-bench', version: '0.6.2', type: 'plugin', registry: { name: 'Default registry' }, ceVersion: '>=0.1.13', compatible: false },
        { id: 'tabular', version: '0.1.0', type: 'plugin', registry: { name: 'Default registry' } },
      ],
    });
    expect(await runMarketBrowse({ json: true })).toBe(0);
    expect(JSON.parse(writeSpy.mock.calls[0][0] as string)).toEqual({
      registries: ['Default registry'],
      bundles: [
        { id: 'lab-bench', version: '0.6.2', type: 'plugin', registry: 'Default registry', ceVersion: '>=0.1.13', needsCe: '>=0.1.13' },
        { id: 'tabular', version: '0.1.0', type: 'plugin', registry: 'Default registry' },
      ],
    });
  });

  it('add installs a plugin from a registry with the same checks as install, and says a server needs a restart', async () => {
    mockRegs.findBundle.mockResolvedValueOnce({ bundle: mockBundle, listing: {} });
    mockPlugins.install.mockResolvedValueOnce({ id: 'demo', version: '1.0.0' });
    expect(await runMarketAdd('demo@1.0.0', { json: false, approve: true, registry: 'Default registry' })).toBe(0);
    expect(mockRegs.findBundle).toHaveBeenCalledWith({ id: 'demo', version: '1.0.0', registryName: 'Default registry' }, '0.1.12');
    expect(mockPlugins.install).toHaveBeenCalledWith(mockBundle.wasm, mockBundle.raw, expect.objectContaining({
      approval: expect.objectContaining({ acknowledgedCapabilities: mockBundle.manifest.capabilities }),
    }));
    expect(writeSpy.mock.calls.map((c) => String(c[0]))).toContain('a running server loads this plugin after a restart\n');
  });

  it('add says why it cannot find or run a bundle, and installs nothing', async () => {
    mockRegs.findBundle.mockRejectedValueOnce(new Error('lab-bench 0.6.2 needs CE >=0.1.13; this CE is 0.1.12'));
    const errSpy = vi.spyOn(process.stderr, 'write').mockImplementation(() => true);
    try {
      expect(await runMarketAdd('lab-bench', { json: false })).toBe(1);
      expect(await runMarketAdd('not a spec', { json: false })).toBe(1);
      expect(errSpy.mock.calls.map((c) => String(c[0]))).toEqual([
        'market add failed: lab-bench 0.6.2 needs CE >=0.1.13; this CE is 0.1.12\n',
        'market add failed: "not a spec" is not <id> or <id>@<version>\n',
      ]);
      expect(mockPlugins.install).not.toHaveBeenCalled();
    } finally {
      errSpy.mockRestore();
    }
  });

  // ------------------------------------------------------------------
  // install
  // ------------------------------------------------------------------
  it('install: calls readBundle then ctx.plugins.install without approval when flag absent', async () => {
    mockPlugins.install.mockResolvedValueOnce({ id: 'demo', version: '1.0.0' });
    const code = await runMarketInstall('/some/dir', { json: true, approve: false });
    expect(mockPlugins.install).toHaveBeenCalledTimes(1);
    const [, , opts] = mockPlugins.install.mock.calls[0];
    expect(opts.approval).toBeUndefined();
    expect(code).toBe(0);
    const written = writeSpy.mock.calls[0][0] as string;
    const parsed = JSON.parse(written);
    expect(parsed.id).toBe('demo');
  });

  it('install: passes approval when --approve is set', async () => {
    mockPlugins.install.mockResolvedValueOnce({ id: 'demo', version: '1.0.0' });
    await runMarketInstall('/some/dir', { json: false, approve: true, approvedBy: 'admin' });
    const [, , opts] = mockPlugins.install.mock.calls[0];
    expect(opts.approval).toEqual({
      approvedBy: 'admin',
      acknowledgedCapabilities: mockBundle.manifest.capabilities,
    });
  });

  it('install: defaults approvedBy to "cli" when --approve set but no --approved-by', async () => {
    mockPlugins.install.mockResolvedValueOnce({ id: 'demo', version: '1.0.0' });
    await runMarketInstall('/some/dir', { json: false, approve: true });
    const [, , opts] = mockPlugins.install.mock.calls[0];
    expect(opts.approval?.approvedBy).toBe('cli');
  });

  it('install: returns 1 and writes error on failure', async () => {
    mockPlugins.install.mockRejectedValueOnce(new Error('boom'));
    const stderrSpy = vi.spyOn(process.stderr, 'write').mockImplementation(() => true);
    const code = await runMarketInstall('/some/dir', { json: false, approve: false });
    expect(code).toBe(1);
    stderrSpy.mockRestore();
  });

  // ------------------------------------------------------------------
  // list
  // ------------------------------------------------------------------
  it('list: calls plugins.list and emits JSON array', async () => {
    mockPlugins.list.mockResolvedValueOnce([
      { id: 'demo', version: '1.0.0', status: 'installed', sha256: 'a'.repeat(64), enabled: true, active: true, approvedBy: null },
    ]);
    const code = await runMarketList({ json: true });
    expect(mockPlugins.list).toHaveBeenCalledTimes(1);
    expect(code).toBe(0);
    const written = writeSpy.mock.calls[0][0] as string;
    const parsed = JSON.parse(written);
    expect(Array.isArray(parsed)).toBe(true);
    expect(parsed[0].id).toBe('demo');
  });

  it('list: emits tab-separated human rows when --json absent', async () => {
    mockPlugins.list.mockResolvedValueOnce([
      { id: 'demo', version: '1.0.0', status: 'installed', sha256: 'a'.repeat(64), enabled: true, active: true, approvedBy: 'admin' },
    ]);
    const code = await runMarketList({ json: false });
    expect(code).toBe(0);
    const written = writeSpy.mock.calls[0][0] as string;
    expect(written).toContain('demo');
  });

  // ------------------------------------------------------------------
  // rollback
  // ------------------------------------------------------------------
  it('rollback: delegates to plugins.rollback with id+version', async () => {
    mockPlugins.rollback.mockResolvedValueOnce(undefined);
    const code = await runMarketRollback('demo', '1.0.0', { json: true });
    expect(mockPlugins.rollback).toHaveBeenCalledWith('demo', '1.0.0', expect.anything());
    expect(code).toBe(0);
    const written = writeSpy.mock.calls[0][0] as string;
    const parsed = JSON.parse(written);
    expect(parsed.id).toBe('demo');
    expect(parsed.version).toBe('1.0.0');
  });

  // ------------------------------------------------------------------
  // enable / disable
  // ------------------------------------------------------------------
  it('enable: calls plugins.setEnabled(id, true)', async () => {
    mockPlugins.setEnabled.mockResolvedValueOnce(undefined);
    const code = await runMarketEnable('demo', { json: true });
    expect(mockPlugins.setEnabled).toHaveBeenCalledWith('demo', true, expect.anything());
    expect(code).toBe(0);
    const written = writeSpy.mock.calls[0][0] as string;
    expect(JSON.parse(written)).toMatchObject({ id: 'demo', enabled: true });
  });

  it('disable: calls plugins.setEnabled(id, false)', async () => {
    mockPlugins.setEnabled.mockResolvedValueOnce(undefined);
    const code = await runMarketDisable('demo', { json: false });
    expect(mockPlugins.setEnabled).toHaveBeenCalledWith('demo', false, expect.anything());
    expect(code).toBe(0);
  });

  // ------------------------------------------------------------------
  // remove
  // ------------------------------------------------------------------
  it('remove: calls plugins.remove with id (no version)', async () => {
    mockPlugins.remove.mockResolvedValueOnce(undefined);
    const code = await runMarketRemove('demo', undefined, { json: true });
    expect(mockPlugins.remove).toHaveBeenCalledWith('demo', undefined, expect.anything());
    expect(code).toBe(0);
    const written = writeSpy.mock.calls[0][0] as string;
    const parsed = JSON.parse(written);
    expect(parsed.removed).toBe('demo');
  });

  it('remove: passes version when provided', async () => {
    mockPlugins.remove.mockResolvedValueOnce(undefined);
    await runMarketRemove('demo', '1.0.0', { json: false });
    expect(mockPlugins.remove).toHaveBeenCalledWith('demo', '1.0.0', expect.anything());
  });

  // ------------------------------------------------------------------
  // content packs and form templates
  // ------------------------------------------------------------------
  const packBundle = {
    ...mockBundle,
    manifest: { ...mockBundle.manifest, id: 'demo-pack', type: 'content-pack', capabilities: [] },
  };
  const formBundle = {
    ...mockBundle,
    manifest: { ...mockBundle.manifest, id: 'demo-form', type: 'form-template' },
  };

  async function useBundle(b: unknown): Promise<void> {
    const { readBundle } = await import('@openldr/marketplace');
    (readBundle as ReturnType<typeof vi.fn>).mockResolvedValueOnce(b);
  }

  it('install pack: goes to the pack installer, not plugins.install', async () => {
    await useBundle(packBundle);
    mockPacks.install.mockResolvedValueOnce({ id: 'demo-pack', version: '1.0.0', status: 'installed' });
    const code = await runMarketInstall('/some/dir', { json: false });
    expect(code).toBe(0);
    expect(mockPlugins.install).not.toHaveBeenCalled();
    expect(mockPacks.install).toHaveBeenCalledTimes(1);
    const [bundle, opts] = mockPacks.install.mock.calls[0];
    expect(bundle).toBe(packBundle);
    expect(opts.actor).toEqual({ id: null, name: 'cli', capabilities: 'all' });
    expect(mockCtx.close).toHaveBeenCalled();
  });

  it('install pack: the audit names the CLI actor', async () => {
    setActorOverride('tester');
    await useBundle(packBundle);
    mockPacks.install.mockResolvedValueOnce({ id: 'demo-pack', version: '1.0.0', status: 'installed' });
    const code = await runMarketInstall('/some/dir', { json: false });
    setActorOverride(undefined);
    expect(code).toBe(0);
    expect(mockPacks.install.mock.calls[0][1].auditActor).toEqual({ actorType: 'cli', actorId: null, actorName: 'tester' });
  });

  it('install pack --dry-run: calls check only and prints the steps', async () => {
    await useBundle(packBundle);
    mockPacks.check.mockResolvedValueOnce({
      steps: [{ kind: 'value-set', label: 'Specimen types', count: 1 }],
    });
    const code = await runMarketInstall('/some/dir', { json: false, dryRun: true });
    expect(code).toBe(0);
    expect(mockPacks.check).toHaveBeenCalledWith(packBundle);
    expect(mockPacks.install).not.toHaveBeenCalled();
    const text = writeSpy.mock.calls.map((c) => String(c[0])).join('');
    expect(text).toContain('Specimen types');
  });

  it('install pack --dry-run: prints what link-matching would link', async () => {
    await useBundle(packBundle);
    mockPacks.check.mockResolvedValueOnce({
      steps: [{ kind: 'link-matching', label: 'Link codes', count: 1 }],
      linkPreview: [{ registerUrl: 'urn:test:reg', wouldLink: 7 }, { registerUrl: 'urn:test:new', wouldLink: null }],
    });
    const code = await runMarketInstall('/some/dir', { json: false, dryRun: true });
    expect(code).toBe(0);
    const text = writeSpy.mock.calls.map((c) => String(c[0])).join('');
    expect(text).toContain('would link 7 code(s) to urn:test:reg');
    expect(text).toContain('would link codes to urn:test:new once this pack loads its register (not counted yet)');
  });

  it('install pack --dry-run: prints the test mapping plan', async () => {
    await useBundle(packBundle);
    mockPacks.check.mockResolvedValueOnce({
      steps: [{ kind: 'test-mappings', label: 'Test mappings', count: 2 }],
      testMapPreview: [{
        mapped: [{ system: 's', code: 'A', catalogCode: 'VL' }],
        kept: [],
        skipped: [{ system: 's', code: 'B', reason: 'no catalog test is linked to LOINC 9999-9' }],
      }],
    });
    const code = await runMarketInstall('/some/dir', { json: false, dryRun: true });
    expect(code).toBe(0);
    const text = writeSpy.mock.calls.map((c) => String(c[0])).join('');
    expect(text).toContain('test mappings: 1 to map, 0 kept, 1 skipped');
    expect(text).toContain('skipped s B: no catalog test is linked to LOINC 9999-9');
  });

  it('install pack: a failed row installs again without --force', async () => {
    await useBundle(packBundle);
    mockPacks.list.mockResolvedValueOnce([{ artifactId: 'demo-pack', version: '1.0.0', status: 'failed', failedStep: 3 }]);
    mockPacks.install.mockResolvedValueOnce({ id: 'demo-pack', version: '1.0.0', status: 'installed' });
    const code = await runMarketInstall('/some/dir', { json: false });
    expect(code).toBe(0);
    expect(mockPacks.install).toHaveBeenCalledTimes(1);
  });

  it('install pack: masks a secret in the failed step line', async () => {
    await useBundle(packBundle);
    mockPacks.install.mockResolvedValueOnce({
      id: 'demo-pack', version: '1.0.0', status: 'failed', failedStep: 1, error: 'connect postgres://ops:hunter2@db/x failed',
    });
    const stderrSpy = vi.spyOn(process.stderr, 'write').mockImplementation(() => true);
    const code = await runMarketInstall('/some/dir', { json: false });
    const err = stderrSpy.mock.calls.map((c) => String(c[0])).join('');
    stderrSpy.mockRestore();
    expect(code).toBe(1);
    expect(err).toContain('failed at step 1: connect postgres://ops:***@db/x failed');
    expect(err).not.toContain('hunter2');
  });

  it('install pack: refuses an installed pack without --force', async () => {
    await useBundle(packBundle);
    mockPacks.list.mockResolvedValueOnce([{ artifactId: 'demo-pack', version: '1.0.0', status: 'installed' }]);
    const stderrSpy = vi.spyOn(process.stderr, 'write').mockImplementation(() => true);
    const code = await runMarketInstall('/some/dir', { json: false });
    const err = stderrSpy.mock.calls.map((c) => String(c[0])).join('');
    stderrSpy.mockRestore();
    expect(code).toBe(1);
    expect(err).toContain('already installed; use --force to install again');
    expect(mockPacks.install).not.toHaveBeenCalled();
  });

  it('install pack --force: installs an installed pack again', async () => {
    await useBundle(packBundle);
    mockPacks.list.mockResolvedValueOnce([{ artifactId: 'demo-pack', version: '1.0.0', status: 'installed' }]);
    mockPacks.install.mockResolvedValueOnce({ id: 'demo-pack', version: '1.0.0', status: 'installed' });
    const code = await runMarketInstall('/some/dir', { json: false, force: true });
    expect(code).toBe(0);
    expect(mockPacks.install).toHaveBeenCalledTimes(1);
  });

  // `market update` (spec: chat 2026-10-08). A newer version needs no --force; the same or an older
  // version, or a pack that is not installed, is refused; errors say "market update".
  function stderrOf(fn: () => Promise<number>): Promise<{ code: number; err: string }> {
    const spy = vi.spyOn(process.stderr, 'write').mockImplementation(() => true);
    return fn().then((code) => {
      const err = spy.mock.calls.map((c) => String(c[0])).join('');
      spy.mockRestore();
      return { code, err };
    });
  }
  const packAt = (version: string) => ({ ...packBundle, manifest: { ...packBundle.manifest, version } });

  it('update pack: installs a newer version without --force', async () => {
    await useBundle(packAt('1.0.1'));
    mockPacks.list.mockResolvedValueOnce([{ artifactId: 'demo-pack', version: '1.0.0', status: 'installed' }]);
    mockPacks.install.mockResolvedValueOnce({ id: 'demo-pack', version: '1.0.1', status: 'installed' });
    const code = await runMarketUpdate('/some/dir', { json: false });
    expect(code).toBe(0);
    expect(mockPacks.install).toHaveBeenCalledTimes(1);
  });

  it('update pack: refuses the same version without --force, naming both versions', async () => {
    await useBundle(packAt('1.0.0'));
    mockPacks.list.mockResolvedValueOnce([{ artifactId: 'demo-pack', version: '1.0.0', status: 'installed' }]);
    const { code, err } = await stderrOf(() => runMarketUpdate('/some/dir', { json: false }));
    expect(code).toBe(1);
    expect(err).toContain('market update failed: demo-pack 1.0.0 is installed and this bundle is 1.0.0, not newer; use --force to install it anyway');
    expect(mockPacks.install).not.toHaveBeenCalled();
  });

  it('update pack: refuses an older version without --force', async () => {
    await useBundle(packAt('0.9.0'));
    mockPacks.list.mockResolvedValueOnce([{ artifactId: 'demo-pack', version: '1.0.0', status: 'installed' }]);
    const { code, err } = await stderrOf(() => runMarketUpdate('/some/dir', { json: false }));
    expect(code).toBe(1);
    expect(err).toContain('this bundle is 0.9.0, not newer');
    expect(mockPacks.install).not.toHaveBeenCalled();
  });

  it('update pack --force: installs the same version again', async () => {
    await useBundle(packAt('1.0.0'));
    mockPacks.list.mockResolvedValueOnce([{ artifactId: 'demo-pack', version: '1.0.0', status: 'installed' }]);
    mockPacks.install.mockResolvedValueOnce({ id: 'demo-pack', version: '1.0.0', status: 'installed' });
    const code = await runMarketUpdate('/some/dir', { json: false, force: true });
    expect(code).toBe(0);
    expect(mockPacks.install).toHaveBeenCalledTimes(1);
  });

  it('update pack: refuses a pack that is not installed, pointing at market install', async () => {
    await useBundle(packAt('1.0.0'));
    mockPacks.list.mockResolvedValueOnce([]);
    const { code, err } = await stderrOf(() => runMarketUpdate('/some/dir', { json: false }));
    expect(code).toBe(1);
    expect(err).toContain('market update failed: demo-pack is not installed; use market install');
    expect(mockPacks.install).not.toHaveBeenCalled();
  });

  it('update pack: finishes a failed install of the same version without --force', async () => {
    await useBundle(packAt('1.0.0'));
    mockPacks.list.mockResolvedValueOnce([{ artifactId: 'demo-pack', version: '1.0.0', status: 'failed', failedStep: 3 }]);
    mockPacks.install.mockResolvedValueOnce({ id: 'demo-pack', version: '1.0.0', status: 'installed' });
    const code = await runMarketUpdate('/some/dir', { json: false });
    expect(code).toBe(0);
    expect(mockPacks.install).toHaveBeenCalledTimes(1);
  });

  it('update: an unreadable bundle reports "market update failed"', async () => {
    const { readBundle } = await import('@openldr/marketplace');
    (readBundle as ReturnType<typeof vi.fn>).mockRejectedValueOnce(new Error('no manifest'));
    const { code, err } = await stderrOf(() => runMarketUpdate('/some/dir', { json: false }));
    expect(code).toBe(1);
    expect(err).toContain('market update failed: no manifest');
  });

  it('install pack --dry-run: does not need --force for an installed pack', async () => {
    await useBundle(packBundle);
    mockPacks.list.mockResolvedValueOnce([{ artifactId: 'demo-pack', version: '1.0.0', status: 'installed' }]);
    mockPacks.check.mockResolvedValueOnce({ steps: [] });
    const code = await runMarketInstall('/some/dir', { json: false, dryRun: true });
    expect(code).toBe(0);
    expect(mockPacks.install).not.toHaveBeenCalled();
  });

  it('install pack: a failed step prints "failed at step N" and returns 1', async () => {
    await useBundle(packBundle);
    mockPacks.install.mockResolvedValueOnce({
      id: 'demo-pack', version: '1.0.0', status: 'failed', failedStep: 2, error: 'bad csv',
    });
    const stderrSpy = vi.spyOn(process.stderr, 'write').mockImplementation(() => true);
    const code = await runMarketInstall('/some/dir', { json: false });
    const err = stderrSpy.mock.calls.map((c) => String(c[0])).join('');
    stderrSpy.mockRestore();
    expect(code).toBe(1);
    expect(err).toContain('failed at step 2: bad csv');
  });

  it('install pack --json: prints the failed result object', async () => {
    await useBundle(packBundle);
    mockPacks.install.mockResolvedValueOnce({
      id: 'demo-pack', version: '1.0.0', status: 'failed', failedStep: 2, error: 'bad csv',
    });
    const code = await runMarketInstall('/some/dir', { json: true });
    expect(code).toBe(1);
    const parsed = JSON.parse(writeSpy.mock.calls[0][0] as string);
    expect(parsed).toMatchObject({ status: 'failed', failedStep: 2, error: 'bad csv' });
  });

  it('install form template: goes to the form installer', async () => {
    await useBundle(formBundle);
    mockForms.install.mockResolvedValueOnce({ id: 'demo-form', version: '1.0.0' });
    const code = await runMarketInstall('/some/dir', { json: false });
    expect(code).toBe(0);
    expect(mockPlugins.install).not.toHaveBeenCalled();
    expect(mockForms.install).toHaveBeenCalledTimes(1);
    const [, opts] = mockForms.install.mock.calls[0];
    expect(opts.approval).toBeUndefined();
  });

  it('install form template --approve: passes the approval', async () => {
    await useBundle(formBundle);
    mockForms.install.mockResolvedValueOnce({ id: 'demo-form', version: '1.0.0' });
    await runMarketInstall('/some/dir', { json: false, approve: true, approvedBy: 'admin' });
    const [, opts] = mockForms.install.mock.calls[0];
    expect(opts.approval).toEqual({
      approvedBy: 'admin',
      acknowledgedCapabilities: formBundle.manifest.capabilities,
    });
  });

  it('list: includes content packs with their status', async () => {
    mockPlugins.list.mockResolvedValueOnce([]);
    mockInstallList.mockResolvedValueOnce([
      { artifactId: 'demo-pack', kind: 'content-pack', version: '2.0.0', status: 'failed', failedStep: 3, error: 'boom' },
      { artifactId: 'a-form', kind: 'form-template', version: '1.0.0', status: 'installed', failedStep: null, error: null },
    ]);
    const { createAppContext } = await import('@openldr/bootstrap');
    const code = await runMarketList({ json: false });
    expect(code).toBe(0);
    expect(createAppContext).not.toHaveBeenCalled();
    expect(mockInternalClose).toHaveBeenCalled();
    expect(writeSpy.mock.calls.map((c) => String(c[0])).join('')).not.toContain('a-form');
    const text = writeSpy.mock.calls.map((c) => String(c[0])).join('');
    expect(text).toContain('demo-pack');
    expect(text).toContain('failed');
    expect(text).toContain('content-pack');
  });

  // ------------------------------------------------------------------
  // capabilities passed to the pack installer
  // ------------------------------------------------------------------
  it('install pack: a local run passes every capability', async () => {
    await useBundle(packBundle);
    mockPacks.install.mockResolvedValueOnce({ id: 'demo-pack', version: '1.0.0', status: 'installed' });
    expect(await runMarketInstall('/some/dir', { json: false })).toBe(0);
    expect(mockPacks.install.mock.calls[0][1].actor.capabilities).toBe('all');
  });

  it('install pack: a served run passes the signed-in caller\'s capabilities', async () => {
    await useBundle(packBundle);
    mockServedCaller.mockResolvedValueOnce({ id: 'u1', roleIds: ['r1'], capabilities: ['marketplace.manage'], dataScope: {} });
    mockPacks.install.mockResolvedValueOnce({ id: 'demo-pack', version: '1.0.0', status: 'installed' });
    expect(await runMarketInstall('/some/dir', { json: false })).toBe(0);
    expect(mockPacks.install.mock.calls[0][1].actor.capabilities).toEqual(['marketplace.manage']);
  });

  it('install pack: a served caller who cannot be found passes no capabilities, never all', async () => {
    await useBundle(packBundle);
    mockServedCaller.mockResolvedValueOnce(null);
    mockPacks.install.mockResolvedValueOnce({ id: 'demo-pack', version: '1.0.0', status: 'installed' });
    expect(await runMarketInstall('/some/dir', { json: false })).toBe(0);
    expect(mockPacks.install.mock.calls[0][1].actor.capabilities).toEqual([]);
  });

  // ------------------------------------------------------------------
  // remove of a content pack
  // ------------------------------------------------------------------
  const installedPack = [{ artifactId: 'demo-pack', version: '1.0.0', status: 'installed' }];
  const plan = { roles: ['Sample Clerk'], layouts: ['Clerk home'], formsKept: ['Sample intake'], holders: [] };
  const OPEN_TO_ALL = "If these forms were limited to the pack's roles, anyone who may view forms can open them after removal.";

  it('remove pack without --force: prints what it would remove, exits 1 and changes nothing', async () => {
    mockPacks.list.mockResolvedValueOnce(installedPack);
    mockPacks.removal.mockResolvedValueOnce(plan);
    const { code, err } = await stderrOf(() => runMarketRemoveCommand('demo-pack', undefined, { force: false, json: false }));
    expect(code).toBe(1);
    expect(err).toContain('roles: Sample Clerk');
    expect(err).toContain('layouts: Clerk home');
    expect(err).toContain('forms kept: Sample intake');
    expect(err).toContain(`forms kept: Sample intake\n  ${OPEN_TO_ALL}\n`);
    expect(err).toContain('use --force to remove it');
    expect(mockPacks.detach).not.toHaveBeenCalled();
    expect(mockPluginRemoval.runWholePluginRemove).not.toHaveBeenCalled();
    expect(mockCtx.close).toHaveBeenCalled();
  });

  it('remove pack without --force: says nothing about form access when the pack removes no role or keeps no form', async () => {
    mockPacks.list.mockResolvedValueOnce(installedPack);
    mockPacks.removal.mockResolvedValueOnce({ ...plan, roles: [] });
    expect((await stderrOf(() => runMarketRemoveCommand('demo-pack', undefined, { force: false, json: false }))).err).not.toContain(OPEN_TO_ALL);
    mockPacks.list.mockResolvedValueOnce(installedPack);
    mockPacks.removal.mockResolvedValueOnce({ ...plan, formsKept: [] });
    expect((await stderrOf(() => runMarketRemoveCommand('demo-pack', undefined, { force: false, json: false }))).err).not.toContain(OPEN_TO_ALL);
  });

  it('remove pack without --force: names who holds a role', async () => {
    mockPacks.list.mockResolvedValueOnce(installedPack);
    mockPacks.removal.mockResolvedValueOnce({ ...plan, holders: [{ role: 'Sample Clerk', users: ['Ann', 'Ben'] }] });
    const { code, err } = await stderrOf(() => runMarketRemoveCommand('demo-pack', undefined, { force: false, json: false }));
    expect(code).toBe(1);
    expect(err).toContain('Sample Clerk: Ann, Ben');
    expect(mockPacks.detach).not.toHaveBeenCalled();
  });

  it('remove pack --force: detaches it, audited through cliActor', async () => {
    setActorOverride('tester');
    mockPacks.list.mockResolvedValueOnce(installedPack);
    mockPacks.removal.mockResolvedValueOnce(plan);
    const code = await runMarketRemoveCommand('demo-pack', undefined, { force: true, json: false });
    setActorOverride(undefined);
    expect(code).toBe(0);
    expect(mockPacks.detach).toHaveBeenCalledWith('demo-pack', {
      actor: { id: null, name: 'tester', capabilities: 'all' },
      auditActor: { actorType: 'cli', actorId: null, actorName: 'tester' },
    });
    expect(writeSpy.mock.calls.map((c) => String(c[0])).join('')).toContain('removed demo-pack');
  });

  it('remove pack --force: a served caller without roles.manage exits 1 with the message', async () => {
    mockServedCaller.mockResolvedValueOnce({ id: 'u1', roleIds: ['r1'], capabilities: ['marketplace.manage'], dataScope: {} });
    mockPacks.list.mockResolvedValueOnce(installedPack);
    mockPacks.removal.mockResolvedValueOnce(plan);
    // The real installer refuses before it deletes anything (bootstrap content-pack-install.test.ts).
    mockPacks.detach.mockRejectedValueOnce(new Error('removing this pack needs the roles.manage capability'));
    const { code, err } = await stderrOf(() => runMarketRemoveCommand('demo-pack', undefined, { force: true, json: false }));
    expect(code).toBe(1);
    expect(err).toContain('market remove failed: removing this pack needs the roles.manage capability');
    expect(mockPacks.detach.mock.calls[0][1].actor.capabilities).toEqual(['marketplace.manage']);
    expect(writeSpy.mock.calls.map((c) => String(c[0])).join('')).not.toContain('removed demo-pack');
  });

  it('remove pack --force --json: prints the removal as JSON', async () => {
    mockPacks.list.mockResolvedValueOnce(installedPack);
    mockPacks.removal.mockResolvedValueOnce(plan);
    expect(await runMarketRemoveCommand('demo-pack', undefined, { force: true, json: true })).toBe(0);
    const out = JSON.parse(writeSpy.mock.calls.map((c) => String(c[0])).join(''));
    expect(out).toEqual({ removed: 'demo-pack', roles: ['Sample Clerk'], layouts: ['Clerk home'], formsKept: ['Sample intake'] });
  });

  it('remove pack --force: a held role exits 1, names the users and does not detach', async () => {
    mockPacks.list.mockResolvedValueOnce(installedPack);
    mockPacks.removal.mockResolvedValueOnce({ ...plan, holders: [{ role: 'Sample Clerk', users: ['Ann'] }] });
    const { code, err } = await stderrOf(() => runMarketRemoveCommand('demo-pack', undefined, { force: true, json: false }));
    expect(code).toBe(1);
    expect(err).toContain('Sample Clerk: Ann');
    expect(mockPacks.detach).not.toHaveBeenCalled();
  });

  it('remove pack --force: a role taken between the check and the detach still exits 1', async () => {
    mockPacks.list.mockResolvedValueOnce(installedPack);
    mockPacks.removal.mockResolvedValueOnce(plan);
    mockPacks.detach.mockRejectedValueOnce(new PackRemovalError([{ role: 'Sample Clerk', users: ['Cy'] }]));
    const { code, err } = await stderrOf(() => runMarketRemoveCommand('demo-pack', undefined, { force: true, json: false }));
    expect(code).toBe(1);
    expect(err).toContain('Sample Clerk: Cy');
  });

  it('remove pack with a version: refuses', async () => {
    mockPacks.list.mockResolvedValueOnce(installedPack);
    const { code, err } = await stderrOf(() => runMarketRemoveCommand('demo-pack', '1.0.0', { force: true, json: false }));
    expect(code).toBe(1);
    expect(err).toContain('market remove failed: a content pack is removed whole, without a version');
    expect(mockPacks.detach).not.toHaveBeenCalled();
    expect(mockPluginRemoval.runPluginVersionRemove).not.toHaveBeenCalled();
  });

  it('remove of an id that is not a pack: keeps the plugin removal', async () => {
    const opts = { keep: 'settings', force: true, json: false };
    expect(await runMarketRemoveCommand('cdr-source', undefined, opts)).toBe(0);
    expect(mockPluginRemoval.runWholePluginRemove).toHaveBeenCalledWith('cdr-source', opts);
    expect(await runMarketRemoveCommand('cdr-source', '0.1.4', opts)).toBe(0);
    expect(mockPluginRemoval.runPluginVersionRemove).toHaveBeenCalledWith('cdr-source', '0.1.4', opts);
    expect(mockPacks.removal).not.toHaveBeenCalled();
  });
});
