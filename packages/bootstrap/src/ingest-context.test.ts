import { describe, it, expect, vi, beforeEach } from 'vitest';

// The CLI installs, updates, enables and rolls back plugins through the ingest context. V84 O3
// (2026-12-21): `openldr market install <dir> --approve` installed lab-bench, but the
// Administrator never got its permissions, so the plugin's page stayed hidden from the admin
// until the server next booted. The ingest context's plugin registry must grant them, as the app
// context's does.

const grantAdministrator = vi.fn(async (keys: string[]) =>
  keys.map((capability) => ({ slug: 'lab_admin', roleId: 'role-admin', capability })));
const record = vi.fn(async () => undefined);
const registryDeps: Array<Record<string, unknown>> = [];

vi.mock('@openldr/adapter-event-bus', () => ({
  createEventBus: () => ({
    subscribe: vi.fn(async () => undefined), publish: vi.fn(async () => undefined),
    drain: vi.fn(async () => ({ processed: 0, failed: 0 })), startWorker: () => ({ stop: async () => undefined }),
    close: vi.fn(async () => undefined),
  }),
}));
vi.mock('@openldr/db', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@openldr/db')>()),
  createInternalDb: () => ({ db: {}, close: vi.fn(async () => undefined) }),
  createRoleStore: () => ({ grantAdministrator }),
}));
vi.mock('./target-store', () => ({ selectTargetStore: () => ({ store: { db: {} }, engine: 'postgres' }) }));
vi.mock('./s3-config', () => ({ createBlobFromConfig: () => ({}) }));
vi.mock('./record-audit', () => ({ recordAuditEvent: record }));
vi.mock('./capability-catalog', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./capability-catalog')>()),
  createCapabilityCatalog: () => ({
    keys: async () => [], groups: async () => [], isKnown: async () => false,
    pluginKeys: async () => ['bench.operate', 'bench.intake'], invalidate: vi.fn(),
  }),
}));
vi.mock('./plugin-registry', () => ({
  createPluginRegistry: (deps: Record<string, unknown>) => {
    registryDeps.push(deps);
    return { load: vi.fn(async () => undefined) };
  },
}));

const { createIngestContext } = await import('./ingest-context');
const cfg = { LOG_LEVEL: 'silent', INTERNAL_DATABASE_URL: 'postgres://unused/db', MARKETPLACE_DEV_ALLOW_UNSIGNED: false } as never;

beforeEach(() => {
  registryDeps.length = 0;
  grantAdministrator.mockClear();
  record.mockClear();
});

describe('createIngestContext plugin registry', () => {
  it('grants the Administrator an installed plugin’s permissions and records it', async () => {
    await createIngestContext(cfg);
    const onChange = registryDeps[0]?.onChange as ((e: { id: string; action: string }) => Promise<void>) | undefined;
    expect(onChange).toBeTypeOf('function');
    await onChange!({ id: 'lab-bench', action: 'install' });
    expect(grantAdministrator).toHaveBeenCalledWith(['bench.operate', 'bench.intake']);
    expect(record).toHaveBeenCalledTimes(1);
    const [, actor, details] = record.mock.calls[0] as unknown as [unknown, { actorType: string; actorName: string }, { action: string; metadata: { slug: string; capabilities: string[] } }];
    expect(actor).toMatchObject({ actorType: 'system', actorName: 'plugin-install' });
    expect(details).toMatchObject({ action: 'role.capability.backfill', metadata: { slug: 'lab_admin', capabilities: ['bench.operate', 'bench.intake'] } });
  });

  it('enable and rollback grant too; disable and remove keep the grants and grant nothing', async () => {
    await createIngestContext(cfg);
    const onChange = registryDeps[0]!.onChange as (e: { id: string; action: string }) => Promise<void>;
    for (const action of ['enable', 'rollback']) await onChange({ id: 'lab-bench', action });
    expect(grantAdministrator).toHaveBeenCalledTimes(2);
    grantAdministrator.mockClear();
    for (const action of ['disable', 'remove']) await onChange({ id: 'lab-bench', action });
    expect(grantAdministrator).not.toHaveBeenCalled();
  });
});
