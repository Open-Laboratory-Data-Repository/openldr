import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { generatePublisherKeypair, packBundle } from '@openldr/marketplace';
import { makeMigratedDb } from '@openldr/db/testing';
import { createMarketplaceRegistries, createRegistry, updateRegistry, RegistryInputError, UnknownRegistryError } from './marketplace-registries';

// market add (CLI) and Browse (studio) read registries through this one helper. These are the
// answers a person gets when they name a bundle by id.

let root: string;
const kp = generatePublisherKeypair();

async function bundle(dir: string, ref: string, id: string, version: string, ceVersion = '*') {
  await packBundle({
    manifest: {
      schemaVersion: 1, type: 'plugin', id, version,
      publisher: { id: 'acme', name: 'Acme', keyFingerprint: '0'.repeat(64) },
      compatibility: { ceVersion },
      capabilities: [{ kind: 'emit-fhir', resourceTypes: ['Patient'] }],
      payload: { kind: 'plugin', wasmSha256: '0'.repeat(64) },
    },
    payload: new Uint8Array([1, 2, 3]), outDir: join(dir, ref),
    privateKeyDer: kp.privateKeyDer, publicKeyDer: kp.publicKeyDer,
  });
}

beforeAll(async () => {
  root = await mkdtemp(join(tmpdir(), 'mkt-regs-'));
  await bundle(join(root, 'a'), 'lab-1', 'lab', '1.0.0');
  await bundle(join(root, 'a'), 'lab-2', 'lab', '2.0.0');
  await bundle(join(root, 'a'), 'later-1', 'later', '1.0.0', '>=999.0.0');
  await bundle(join(root, 'b'), 'lab-3', 'lab', '3.0.0');
  // Codex slice 2 Task 5 finding 2: compatibility belongs to the version asked for.
  await bundle(join(root, 'a'), 'mixed-1', 'mixed', '1.0.0', '*');
  await bundle(join(root, 'a'), 'mixed-2', 'mixed', '2.0.0', '>=999.0.0');
  await bundle(join(root, 'a'), 'old-1', 'old', '1.0.0', '>=999.0.0');
  await bundle(join(root, 'a'), 'old-2', 'old', '2.0.0', '*');
});
afterAll(async () => { await rm(root, { recursive: true, force: true }); });

async function regs(names: Array<'a' | 'b'>) {
  const db = await makeMigratedDb();
  const r = createMarketplaceRegistries({ internalDb: db, localRoot: '', maxPayloadBytes: async () => 64 * 1024 * 1024 });
  for (const n of names) await r.store.create({ id: `reg-${n}`, name: `Reg ${n.toUpperCase()}`, kind: 'local', location: join(root, n) });
  return r;
}

describe('createMarketplaceRegistries.findBundle', () => {
  it('finds the newest version, or the one asked for', async () => {
    const r = await regs(['a']);
    expect((await r.findBundle({ id: 'lab' }, '0.1.13')).bundle.manifest.version).toBe('2.0.0');
    expect((await r.findBundle({ id: 'lab', version: '1.0.0' }, '0.1.13')).bundle.manifest.version).toBe('1.0.0');
  });

  it('says when no enabled registry has it', async () => {
    const r = await regs(['a']);
    await expect(r.findBundle({ id: 'nope' }, '0.1.13')).rejects.toThrow('nope was not found in any enabled registry');
    await expect(r.findBundle({ id: 'lab', version: '9.9.9' }, '0.1.13')).rejects.toThrow('lab@9.9.9 was not found');
  });

  it('asks for --registry when two registries have it, and takes the named one', async () => {
    const r = await regs(['a', 'b']);
    await expect(r.findBundle({ id: 'lab' }, '0.1.13')).rejects.toThrow(/more than one registry: "Reg A" \(2\.0\.0\), "Reg B" \(3\.0\.0\)\. Choose one with --registry/);
    expect((await r.findBundle({ id: 'lab', registryName: 'reg b' }, '0.1.13')).bundle.manifest.version).toBe('3.0.0');
  });

  it('refuses a bundle this CE cannot run before downloading it', async () => {
    const r = await regs(['a']);
    await expect(r.findBundle({ id: 'later' }, '0.1.13')).rejects.toThrow('later 1.0.0 needs CE >=999.0.0; this CE is 0.1.13');
  });

  it('an incompatible newest version does not hide a compatible one asked for', async () => {
    const r = await regs(['a']);
    expect((await r.findBundle({ id: 'mixed', version: '1.0.0' }, '0.1.13')).bundle.manifest.version).toBe('1.0.0');
    await expect(r.findBundle({ id: 'mixed' }, '0.1.13')).rejects.toThrow('mixed 2.0.0 needs CE >=999.0.0; this CE is 0.1.13');
  });

  it('refuses an older version asked for whose own range rules this CE out', async () => {
    const r = await regs(['a']);
    await expect(r.findBundle({ id: 'old', version: '1.0.0' }, '0.1.13')).rejects.toThrow('old 1.0.0 needs CE >=999.0.0; this CE is 0.1.13');
    expect((await r.findBundle({ id: 'old' }, '0.1.13')).bundle.manifest.version).toBe('2.0.0');
  });

  it('lists each bundle with whether this CE can run it', async () => {
    const r = await regs(['a']);
    const { listings } = await r.listAvailable('0.1.13');
    expect(listings.find((l) => l.id === 'later')).toMatchObject({ ceVersion: '>=999.0.0', compatible: false });
    expect(listings.find((l) => l.id === 'lab')).toMatchObject({ version: '2.0.0', compatible: true });
  });
});

describe('createRegistry and updateRegistry (pg-mem)', () => {
  const actor = { actorType: 'cli' as const, actorId: null, actorName: 'cli' };
  async function setup() {
    const db = await makeMigratedDb();
    const events: Array<Record<string, unknown>> = [];
    const ctx = {
      internalDb: db,
      audit: { record: async (e: Record<string, unknown>) => { events.push(e); return e; } },
      logger: { error() {}, warn() {}, info() {} },
    };
    return { db, ctx, events };
  }

  it('creates a registry, keeps a relative local location as typed, and audits it', async () => {
    const { db, ctx, events } = await setup();
    try {
      const reg = await createRegistry(ctx as never, actor, { name: 'Lab packs', kind: 'local', location: 'packs/lab' });
      expect(reg).toMatchObject({ name: 'Lab packs', kind: 'local', location: 'packs/lab', enabled: true });
      expect(events).toEqual([expect.objectContaining({
        action: 'marketplace.registry.create', entityType: 'marketplace.registry', entityId: reg.id,
        metadata: { name: 'Lab packs', kind: 'local', location: 'packs/lab', enabled: true },
      })]);
    } finally { await db.destroy(); }
  });

  it('refuses a bad registry and writes nothing', async () => {
    const { db, ctx, events } = await setup();
    try {
      await expect(createRegistry(ctx as never, actor, { name: '', kind: 'ftp', location: '' })).rejects.toBeInstanceOf(RegistryInputError);
      expect(await db.selectFrom('registries').selectAll().execute()).toEqual([]);
      expect(events).toHaveLength(0);
    } finally { await db.destroy(); }
  });

  it('changes only the fields given, and audits which ones', async () => {
    const { db, ctx, events } = await setup();
    try {
      const reg = await createRegistry(ctx as never, actor, { name: 'Public', kind: 'http', location: 'https://example.org/reg' });
      const after = await updateRegistry(ctx as never, actor, reg.id, { enabled: false });
      expect(after).toMatchObject({ name: 'Public', kind: 'http', location: 'https://example.org/reg', enabled: false });
      expect(events[1]).toMatchObject({
        action: 'marketplace.registry.update', entityId: reg.id, metadata: { fields: ['enabled'], enabled: false },
      });
    } finally { await db.destroy(); }
  });

  it('refuses an unknown registry and a bad patch', async () => {
    const { db, ctx, events } = await setup();
    try {
      await expect(updateRegistry(ctx as never, actor, 'nope', { enabled: false })).rejects.toBeInstanceOf(UnknownRegistryError);
      const reg = await createRegistry(ctx as never, actor, { name: 'Public', kind: 'http', location: 'https://example.org/reg' });
      await expect(updateRegistry(ctx as never, actor, reg.id, { kind: 'ftp' })).rejects.toBeInstanceOf(RegistryInputError);
      expect(events).toHaveLength(1);
    } finally { await db.destroy(); }
  });
});
