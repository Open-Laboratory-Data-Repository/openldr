import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  ctx: {
    internalDb: { marker: 'internalDb' },
    connectors: { list: vi.fn() },
    cfg: { INTERNAL_DATABASE_URL: 'postgres://x/y', TARGET_STORE_ADAPTER: 'pg' },
    warehouseDatasets: { saveForQuery: vi.fn() },
    close: vi.fn(),
  },
  store: { getByName: vi.fn(), get: vi.fn() },
  createAppContext: vi.fn(),
  loadQueryDatasetContext: vi.fn(),
  recordAuditEvent: vi.fn(),
  servedCaller: vi.fn(async (): Promise<unknown> => 'local'),
  locks: [] as string[],
}));

vi.mock('@openldr/config', () => ({ loadConfig: vi.fn(() => ({ config: true })) }));
vi.mock('./served-caller', () => ({ servedCaller: mocks.servedCaller }));
vi.mock('@openldr/bootstrap', async () => {
  const actual = await vi.importActual<typeof import('@openldr/bootstrap')>('@openldr/bootstrap');
  return {
    createAppContext: mocks.createAppContext,
    loadQueryDatasetContext: mocks.loadQueryDatasetContext,
    queryDatasetEligibility: actual.queryDatasetEligibility,
    QueryDatasetRuleError: actual.QueryDatasetRuleError,
    recordAuditEvent: mocks.recordAuditEvent,
  };
});
vi.mock('@openldr/db', () => ({
  createCustomQueryStore: () => mocks.store,
  referenceCapture: {},
  queryLockKey: (id: string) => `openldr.query.${id}`,
  withAdvisoryLock: async (_url: string, key: string, fn: () => Promise<unknown>) => { mocks.locks.push(key); return fn(); },
}));

import { runQueryDataset } from './query-dataset';

let out: string[];
let err: string[];
const query = { id: 'cq_1', name: 'Monthly Orders', connectorId: 'wh', sql: 'select 1', params: [] };

beforeEach(() => {
  vi.clearAllMocks();
  mocks.locks.length = 0;
  mocks.createAppContext.mockResolvedValue(mocks.ctx);
  mocks.store.getByName.mockResolvedValue(query);
  mocks.store.get.mockResolvedValue(query);
  mocks.loadQueryDatasetContext.mockResolvedValue({ warehouseConnectorId: 'wh', engine: 'postgres', packQueryIds: new Set(), centralQueryIds: new Set(), builtinQueryIds: new Set() });
  mocks.ctx.warehouseDatasets.saveForQuery.mockResolvedValue({ name: 'q_orders', ok: true, rows: 12, ms: 40 });
  out = [];
  err = [];
  vi.spyOn(process.stdout, 'write').mockImplementation((s) => { out.push(String(s)); return true; });
  vi.spyOn(process.stderr, 'write').mockImplementation((s) => { err.push(String(s)); return true; });
});

describe('openldr query dataset', () => {
  it('saves the query as a dataset under its lock, audits it and prints the build', async () => {
    expect(await runQueryDataset('Monthly Orders', { name: 'orders', json: false })).toBe(0);
    expect(mocks.locks).toEqual(['openldr.query.cq_1']);
    expect(mocks.ctx.warehouseDatasets.saveForQuery).toHaveBeenCalledWith('cq_1', 'select 1', 'orders');
    expect(mocks.recordAuditEvent).toHaveBeenCalledWith(mocks.ctx, expect.objectContaining({ actorType: 'cli' }), expect.objectContaining({ action: 'dataset.createFromQuery', entityType: 'dataset', entityId: 'q_orders' }));
    expect(out.join('')).toContain('dataset q_orders: built (12 rows, 40 ms)');
    expect(mocks.ctx.close).toHaveBeenCalled();
  });

  it('prints JSON with --json', async () => {
    await runQueryDataset('Monthly Orders', { name: 'orders', json: true });
    expect(JSON.parse(out.join(''))).toEqual({ name: 'q_orders', ok: true, rows: 12, ms: 40 });
  });

  it('refuses an unknown query, a query that may not become a dataset, and a caller without query.manage', async () => {
    mocks.store.getByName.mockResolvedValueOnce(null);
    expect(await runQueryDataset('Nope', { name: 'x_y', json: false })).toBe(1);
    expect(err.join('')).toContain('no saved query named Nope');

    mocks.store.get.mockResolvedValueOnce({ ...query, params: [{ id: 'from', label: 'From', type: 'daterange', required: true }] });
    expect(await runQueryDataset('Monthly Orders', { name: 'orders', json: false })).toBe(1);
    expect(err.join('')).toContain('this query cannot be saved as a dataset: parameters');

    mocks.servedCaller.mockResolvedValueOnce({ capabilities: ['query.run'] });
    expect(await runQueryDataset('Monthly Orders', { name: 'orders', json: false })).toBe(1);
    expect(err.join('')).toContain('needs query.run and query.manage');
    expect(mocks.ctx.warehouseDatasets.saveForQuery).not.toHaveBeenCalled();
  });

  it('reports a taken name and a failed first build', async () => {
    mocks.ctx.warehouseDatasets.saveForQuery.mockRejectedValueOnce(new Error('dataset q_orders belongs to reports-zm'));
    expect(await runQueryDataset('Monthly Orders', { name: 'orders', json: false })).toBe(1);
    expect(err.join('')).toContain('dataset q_orders belongs to reports-zm');
    mocks.ctx.warehouseDatasets.saveForQuery.mockResolvedValueOnce({ name: 'q_orders', ok: false, error: 'relation "x" does not exist' });
    expect(await runQueryDataset('Monthly Orders', { name: 'orders', json: false })).toBe(1);
    expect(err.join('')).toContain('dataset q_orders: saved, but its first build failed: relation "x" does not exist');
  });
});

describe('openldr query dataset: JSON and keys (Codex review of Task 7)', () => {
  it('a failed first build with --json prints one JSON object and exits 1', async () => {
    mocks.ctx.warehouseDatasets.saveForQuery.mockResolvedValueOnce({ name: 'q_orders', ok: false, error: 'relation "x" does not exist' });
    expect(await runQueryDataset('Monthly Orders', { name: 'orders', json: true })).toBe(1);
    expect(JSON.parse(out.join(''))).toEqual({ name: 'q_orders', ok: false, error: 'relation "x" does not exist' });
  });

  it('a served caller needs query.run as well as query.manage, as the route does', async () => {
    mocks.servedCaller.mockResolvedValueOnce({ capabilities: ['query.manage'] });
    expect(await runQueryDataset('Monthly Orders', { name: 'orders', json: false })).toBe(1);
    expect(err.join('')).toContain('needs query.run and query.manage');
    mocks.servedCaller.mockResolvedValueOnce({ capabilities: ['query.run', 'query.manage'] });
    expect(await runQueryDataset('Monthly Orders', { name: 'orders', json: false })).toBe(0);
  });
});
