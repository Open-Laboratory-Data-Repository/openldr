import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  termCtx: {
    ops: {},
    admin: {
      publishers: { create: vi.fn(), list: vi.fn() },
      codingSystems: { create: vi.fn(), list: vi.fn() },
      terms: { search: vi.fn() },
      valueSets: { list: vi.fn() },
    },
    ontology: {
      unlink: vi.fn(),
      build: vi.fn(),
      rebuild: vi.fn(),
      getDistribution: vi.fn(),
      listDistributions: vi.fn(),
    },
    loaders: {
      loinc: vi.fn(),
      amr: vi.fn(),
      resource: vi.fn(),
    },
    audit: {},
    logger: {},
    close: vi.fn(),
  },
  createTerminologyContext: vi.fn(),
  recordAuditEvent: vi.fn(),
  readFileSync: vi.fn(),
  appCtx: { testMapping: { rebuildNow: vi.fn() }, close: vi.fn() },
  createAppContext: vi.fn(),
}));

vi.mock('@openldr/config', () => ({
  loadConfig: vi.fn(() => ({ config: true })),
}));

vi.mock('@openldr/bootstrap', () => ({
  createTerminologyContext: mocks.createTerminologyContext,
  createAppContext: mocks.createAppContext,
  recordAuditEvent: mocks.recordAuditEvent,
}));

vi.mock('node:fs', () => ({
  readFileSync: mocks.readFileSync,
}));

import {
  runTerminologyImport,
  runPublisherCreate,
  runSystemCreate,
  runSystemList,
  runOntologyUnlink,
  runOntologyBuild,
  runTerminologyValidate,
} from './terminology';

describe('terminology CLI audit', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.spyOn(process.stdout, 'write').mockImplementation(() => true);
    vi.spyOn(process.stderr, 'write').mockImplementation(() => true);
    mocks.createTerminologyContext.mockResolvedValue(mocks.termCtx);
    mocks.termCtx.close.mockResolvedValue(undefined);
    mocks.createAppContext.mockResolvedValue(mocks.appCtx);
    mocks.appCtx.close.mockResolvedValue(undefined);
    mocks.appCtx.testMapping.rebuildNow.mockResolvedValue({ ok: true, result: { written: 2 } });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('terminology import loinc audits coding_system.import (entityId "loinc"), matching the HTTP route', async () => {
    const result = { conceptsLoaded: 5 };
    mocks.termCtx.loaders.loinc.mockResolvedValue(result);

    const code = await runTerminologyImport('loinc', '/some/dir', { acceptLicense: true, json: true });

    expect(code).toBe(0);
    expect(mocks.recordAuditEvent).toHaveBeenCalledWith(
      mocks.termCtx,
      expect.objectContaining({ actorType: 'cli' }),
      expect.objectContaining({
        action: 'coding_system.import',
        entityType: 'coding_system',
        entityId: 'loinc',
        metadata: { source: 'loinc', result },
      }),
    );
  });

  it('terminology import resource audits term.import (entityId = imported system url)', async () => {
    const result = { system: 'http://example.org/CodeSystem/x', conceptsLoaded: 3, resourceUrl: 'http://example.org/CodeSystem/x' };
    mocks.termCtx.loaders.resource.mockResolvedValue(result);
    // readFileSync(path) is invoked inside runTerminologyImport to build the resource JSON argument
    // before loaders.resource (mocked above) is called.
    mocks.readFileSync.mockReturnValue('{}');

    const code = await runTerminologyImport('resource', '/some/file.json', { json: true });

    expect(code).toBe(0);
    expect(mocks.recordAuditEvent).toHaveBeenCalledWith(
      mocks.termCtx,
      expect.objectContaining({ actorType: 'cli' }),
      expect.objectContaining({
        action: 'term.import',
        entityType: 'term',
        entityId: 'http://example.org/CodeSystem/x',
        metadata: { result },
      }),
    );
  });

  it('terminology import amr audits coding_system.import (entityId "amr") — no HTTP twin, flagged', async () => {
    const result = [{ system: 'whonet-organism', conceptsLoaded: 2, resourceUrl: 'whonet-organism' }];
    mocks.termCtx.loaders.amr.mockResolvedValue(result);

    const code = await runTerminologyImport('amr', '/some/amr.sqlite', { json: true });

    expect(code).toBe(0);
    expect(mocks.recordAuditEvent).toHaveBeenCalledWith(
      mocks.termCtx,
      expect.objectContaining({ actorType: 'cli' }),
      expect.objectContaining({
        action: 'coding_system.import',
        entityType: 'coding_system',
        entityId: 'amr',
        metadata: { source: 'amr', result },
      }),
    );
  });

  it('a resource import of the lab result codes rebuilds test_map', async () => {
    const result = { system: 'urn:openldr:default_result', conceptsLoaded: 2, resourceUrl: 'urn:openldr:default_result' };
    mocks.termCtx.loaders.resource.mockResolvedValue(result);
    mocks.readFileSync.mockReturnValue('{}');

    const code = await runTerminologyImport('resource', '/some/file.json', { json: true });

    expect(code).toBe(0);
    expect(mocks.recordAuditEvent).toHaveBeenCalledWith(
      mocks.termCtx,
      expect.objectContaining({ actorType: 'cli' }),
      expect.objectContaining({ action: 'term.import', entityType: 'term', entityId: 'urn:openldr:default_result' }),
    );
    // The import runs through a context with no warehouse, so the CLI rebuilds test_map itself.
    expect(mocks.appCtx.testMapping.rebuildNow).toHaveBeenCalledTimes(1);
    expect(mocks.appCtx.close).toHaveBeenCalledTimes(1);
  });

  it('a resource import of any other system does not rebuild test_map', async () => {
    mocks.termCtx.loaders.resource.mockResolvedValue({ system: 'urn:test', conceptsLoaded: 2, resourceUrl: 'urn:test' });
    mocks.readFileSync.mockReturnValue('{}');

    const code = await runTerminologyImport('resource', '/some/file.json', { json: true });

    expect(code).toBe(0);
    expect(mocks.createAppContext).not.toHaveBeenCalled();
  });

  describe('result codes import when the test_map rebuild goes wrong', () => {
    const stale = (reason: string) => `the warehouse copy test_map is out of date: ${reason}. Run openldr test-catalog map rebuild --apply.\n`;
    const loaded = { system: 'urn:openldr:default_result', conceptsLoaded: 2, resourceUrl: 'urn:openldr:default_result' };

    it('warns and still exits 0 when the rebuild reports a failure', async () => {
      mocks.termCtx.loaders.resource.mockResolvedValue(loaded);
      mocks.readFileSync.mockReturnValue('{}');
      mocks.appCtx.testMapping.rebuildNow.mockResolvedValue({ ok: false, error: 'boom' });

      const code = await runTerminologyImport('resource', '/some/file.json', { json: true });

      expect(code).toBe(0);
      expect(process.stderr.write).toHaveBeenCalledWith(stale('boom'));
      expect(mocks.appCtx.close).toHaveBeenCalledTimes(1);
    });

    it('warns and still exits 0 when the app context cannot be opened', async () => {
      mocks.termCtx.loaders.resource.mockResolvedValue(loaded);
      mocks.readFileSync.mockReturnValue('{}');
      mocks.createAppContext.mockRejectedValue(new Error('no warehouse'));

      const code = await runTerminologyImport('resource', '/some/file.json', { json: true });

      expect(code).toBe(0);
      expect(process.stderr.write).toHaveBeenCalledWith(stale('no warehouse'));
      expect(mocks.appCtx.close).not.toHaveBeenCalled();
    });
  });

  it('still rejects an unknown import kind', async () => {
    const code = await runTerminologyImport('nonsense', '/some/file.json', { json: false });

    expect(code).toBe(1);
    expect(mocks.recordAuditEvent).not.toHaveBeenCalled();
  });

  it('does not audit a failed import', async () => {
    mocks.termCtx.loaders.loinc.mockRejectedValue(new Error('boom'));

    const code = await runTerminologyImport('loinc', '/some/dir', { json: true });

    expect(code).toBe(1);
    expect(mocks.recordAuditEvent).not.toHaveBeenCalled();
  });

  it('publisher create audits publisher.create', async () => {
    const created = { id: 'pub1', name: 'Acme', role: 'local', seeded: false };
    mocks.termCtx.admin.publishers.create.mockResolvedValue(created);

    const code = await runPublisherCreate('Acme', { json: true });

    expect(code).toBe(0);
    expect(mocks.recordAuditEvent).toHaveBeenCalledWith(
      mocks.termCtx,
      expect.objectContaining({ actorType: 'cli' }),
      expect.objectContaining({
        action: 'publisher.create',
        entityType: 'publisher',
        entityId: 'pub1',
        metadata: { name: 'Acme' },
      }),
    );
  });

  it('system create audits coding_system.create', async () => {
    const created = { id: 'sys1', systemCode: 'LOINC', systemName: 'LOINC' };
    mocks.termCtx.admin.codingSystems.create.mockResolvedValue(created);

    const code = await runSystemCreate('LOINC', 'LOINC', { json: true });

    expect(code).toBe(0);
    expect(mocks.recordAuditEvent).toHaveBeenCalledWith(
      mocks.termCtx,
      expect.objectContaining({ actorType: 'cli' }),
      expect.objectContaining({
        action: 'coding_system.create',
        entityType: 'coding_system',
        entityId: 'sys1',
        metadata: { systemCode: 'LOINC' },
      }),
    );
  });

  it('ontology unlink audits ontology_distribution.delete', async () => {
    mocks.termCtx.ontology.unlink.mockResolvedValue(undefined);

    const code = await runOntologyUnlink('sys1', { json: true });

    expect(code).toBe(0);
    expect(mocks.recordAuditEvent).toHaveBeenCalledWith(
      mocks.termCtx,
      expect.objectContaining({ actorType: 'cli' }),
      expect.objectContaining({
        action: 'ontology_distribution.delete',
        entityType: 'ontology_distribution',
        entityId: 'sys1',
        metadata: {},
      }),
    );
  });

  it('does not audit ontology build (no HTTP audit twin)', async () => {
    mocks.termCtx.ontology.build.mockResolvedValue(undefined);
    mocks.termCtx.ontology.getDistribution.mockResolvedValue({ ontologyType: 'tree', nodeCount: 1, edgeCount: 0 });

    const code = await runOntologyBuild('sys1', '/some/dir', { json: true });

    expect(code).toBe(0);
    expect(mocks.recordAuditEvent).not.toHaveBeenCalled();
  });
});

describe('terminology system list', () => {
  let err: string;

  beforeEach(() => {
    vi.clearAllMocks();
    err = '';
    vi.spyOn(process.stdout, 'write').mockImplementation(() => true);
    vi.spyOn(process.stderr, 'write').mockImplementation((chunk) => {
      err += String(chunk);
      return true;
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('system list prints where each system came from', async () => {
    mocks.createTerminologyContext.mockResolvedValue(mocks.termCtx);
    mocks.termCtx.close.mockResolvedValue(undefined);
    mocks.termCtx.admin.codingSystems.list.mockResolvedValueOnce([
      { systemCode: 'A', systemName: 'Alpha', url: 'urn:a', source: 'pack', sourceRef: 'p@1.0.0' },
      { systemCode: 'B', systemName: 'Beta', url: null, source: 'core', sourceRef: null },
    ]);
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    await expect(runSystemList({})).resolves.toBe(0);
    expect(log.mock.calls.map((c) => c[0])).toEqual(["A\tAlpha\turn:a\tpack (p@1.0.0)", "B\tBeta\t\u2014\tcore"]);
    log.mockRestore();
  });
});

// Codex #826: with --valueset, a given --system must reach the validator, or a code from the
// wrong system passes.
describe('terminology validate-code with a value set', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.spyOn(process.stdout, 'write').mockImplementation(() => true);
    mocks.createTerminologyContext.mockResolvedValue(mocks.termCtx);
  });
  afterEach(() => { vi.restoreAllMocks(); });

  it('passes --system to the validator along with --valueset', async () => {
    const validateCode = vi.fn(async () => ({ result: false, message: 'm not in vs' }));
    (mocks.termCtx.ops as Record<string, unknown>).validateCode = validateCode;
    const code = await runTerminologyValidate({ valueset: 'http://x/vs', system: 'urn:other', code: 'm', json: false });
    expect(validateCode).toHaveBeenCalledWith({ valueSetUrl: 'http://x/vs', code: 'm', system: 'urn:other' });
    expect(code).toBe(1);
  });

  it('leaves system out when only --valueset is given', async () => {
    const validateCode = vi.fn(async () => ({ result: true, message: 'm is in vs' }));
    (mocks.termCtx.ops as Record<string, unknown>).validateCode = validateCode;
    await runTerminologyValidate({ valueset: 'http://x/vs', code: 'm', json: false });
    expect(validateCode).toHaveBeenCalledWith({ valueSetUrl: 'http://x/vs', code: 'm' });
  });
});

