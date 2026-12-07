import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { makeMigratedDb } from '../../db/src/migrations/internal/test-helpers';

const mocks = vi.hoisted(() => ({ createAppContext: vi.fn(), recordAuditEvent: vi.fn() }));

vi.mock('@openldr/config', async (importOriginal) => ({
  ...await importOriginal<typeof import('@openldr/config')>(),
  loadConfig: vi.fn(() => ({ config: true })),
}));
vi.mock('../../bootstrap/src/record-audit', () => ({ recordAuditEvent: mocks.recordAuditEvent }));
// The registry functions run for real against pg-mem. Only the app context is supplied.
vi.mock('@openldr/bootstrap', async () => ({
  ...await import('../../bootstrap/src/marketplace-registries'),
  createAppContext: mocks.createAppContext,
}));

import { runMarketRegistryList, runMarketRegistryAdd, runMarketRegistrySet } from './market-registry';

describe('market registry commands (pg-mem)', () => {
  let db: Awaited<ReturnType<typeof makeMigratedDb>>;
  let out: string;
  let err: string;
  const close = vi.fn();

  beforeEach(async () => {
    vi.clearAllMocks();
    db = await makeMigratedDb();
    mocks.createAppContext.mockResolvedValue({ internalDb: db, audit: {}, logger: { error: vi.fn(), warn: vi.fn(), info: vi.fn() }, close });
    out = '';
    err = '';
    vi.spyOn(process.stdout, 'write').mockImplementation((chunk) => { out += String(chunk); return true; });
    vi.spyOn(process.stderr, 'write').mockImplementation((chunk) => { err += String(chunk); return true; });
  });
  afterEach(async () => { vi.restoreAllMocks(); await db.destroy(); });

  it('adds a registry, lists it, and audits the add as the CLI actor', async () => {
    expect(await runMarketRegistryAdd({ name: 'Lab packs', kind: 'local', location: 'packs/lab', json: true })).toBe(0);
    const reg = JSON.parse(out) as { id: string };
    expect(reg).toMatchObject({ name: 'Lab packs', kind: 'local', location: 'packs/lab', enabled: true });
    expect(mocks.recordAuditEvent).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ actorType: 'cli' }),
      expect.objectContaining({ action: 'marketplace.registry.create', entityId: reg.id }),
    );

    out = '';
    expect(await runMarketRegistryList({ json: false })).toBe(0);
    expect(out).toBe(`${reg.id}\tLab packs\tlocal\tpacks/lab\ton\n`);
    expect(close).toHaveBeenCalled();
  });

  it('adds a registry switched off with --disabled', async () => {
    expect(await runMarketRegistryAdd({ name: 'Later', kind: 'http', location: 'https://example.org/reg', disabled: true, json: true })).toBe(0);
    expect(JSON.parse(out)).toMatchObject({ enabled: false });
  });

  it('changes only the options given', async () => {
    await runMarketRegistryAdd({ name: 'Public', kind: 'http', location: 'https://example.org/reg', json: true });
    const { id } = JSON.parse(out) as { id: string };
    out = '';

    expect(await runMarketRegistrySet(id, { enabled: 'false', json: false })).toBe(0);
    expect(out).toBe(`${id}\tPublic\thttp\thttps://example.org/reg\toff\n`);
    expect(mocks.recordAuditEvent).toHaveBeenLastCalledWith(
      expect.anything(),
      expect.anything(),
      expect.objectContaining({ action: 'marketplace.registry.update', metadata: { fields: ['enabled'], enabled: false } }),
    );
  });

  it('refuses a bad kind with the reason, and writes nothing', async () => {
    expect(await runMarketRegistryAdd({ name: 'Bad', kind: 'ftp', location: 'x', json: false })).toBe(1);
    expect(err).toMatch(/^market registry add refused: kind: /);
    expect(await db.selectFrom('registries').selectAll().execute()).toEqual([]);
  });

  it('refuses --enabled that is not true or false, before opening the database', async () => {
    expect(await runMarketRegistrySet('some-id', { enabled: 'yes', json: false })).toBe(1);
    expect(err).toBe('--enabled must be true or false (got "yes")\n');
    expect(mocks.createAppContext).not.toHaveBeenCalled();
  });

  it('refuses set with nothing to change, before opening the database', async () => {
    expect(await runMarketRegistrySet('some-id', { json: false })).toBe(1);
    expect(err).toBe('market registry set refused: give at least one of --name, --kind, --location or --enabled.\n');
    expect(mocks.createAppContext).not.toHaveBeenCalled();
  });

  it('says so for an unknown registry', async () => {
    expect(await runMarketRegistrySet('nope', { enabled: 'true', json: false })).toBe(1);
    expect(err).toBe('no registry with id nope. List them with "openldr market registry list".\n');
  });

  it('lists no registries as a plain line', async () => {
    expect(await runMarketRegistryList({ json: false })).toBe(0);
    expect(out).toBe('(no registries)\n');
  });
});
