import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ createAppContext: vi.fn(), recordAuditEvent: vi.fn(), servedCaller: vi.fn() }));

vi.mock('@openldr/config', () => ({ loadConfig: vi.fn(() => ({})) }));
// createDashboard is the real one the create route calls; only the context and audit are faked.
vi.mock('@openldr/bootstrap', async () => ({
  ...(await import('../../bootstrap/src/dashboard-writes')),
  createAppContext: mocks.createAppContext,
  recordAuditEvent: mocks.recordAuditEvent,
}));
vi.mock('./served-caller', () => ({ servedCaller: mocks.servedCaller }));

import { runDashboardsExport, runDashboardsImport, runDashboardsList } from './dashboards-transfer';

const widget = (id: string, sql: string) => ({ id, type: 'kpi', title: `W ${id}`, query: { mode: 'sql', sql }, refreshIntervalSec: 0, visual: {} });
const dash = (id: string, name: string, ownerId: string | null, extra: Record<string, unknown> = {}) => ({
  id, ownerId, name, layout: [{ i: 'w1', x: 0, y: 0, w: 3, h: 2 }], widgets: [widget('w1', 'select 1 as value')],
  filters: [], refreshIntervalSec: 0, isDefault: false, ...extra,
});

describe('dashboards list, export and import', () => {
  let out: string;
  let err: string;
  let rows: Map<string, ReturnType<typeof dash>>;
  let rawSql: boolean;
  let dir: string;
  const close = vi.fn();
  const ADA = { id: 'u-ada', roleIds: ['r1'], capabilities: ['dashboards.view', 'dashboards.create'], dataScope: {} };

  beforeEach(() => {
    vi.clearAllMocks();
    out = '';
    err = '';
    rawSql = true;
    dir = mkdtempSync(join(tmpdir(), 'dash-cli-'));
    rows = new Map([
      ['default', dash('default', 'General', null, { isDefault: true })],
      ['d-ada', dash('d-ada', 'Ada TB', 'u-ada')],
      ['d-hidden', dash('d-hidden', 'Hidden', 'u-other')],
    ]);
    mocks.servedCaller.mockResolvedValue('local');
    mocks.createAppContext.mockImplementation(async () => ({
      dashboards: {
        store: {
          list: async () => [...rows.values()],
          get: async (id: string) => rows.get(id),
          create: async (d: ReturnType<typeof dash>) => { rows.set(d.id, d); return d; },
        },
      },
      // The caller sees dashboards they own and the default, never d-hidden.
      dashboardAccess: {
        maySee: async (_u: unknown, d: { id: string }) => d.id !== 'd-hidden',
        visible: async (_u: unknown, ds: { id: string }[]) => ds.filter((d) => d.id !== 'd-hidden'),
      },
      featureFlags: { get: async () => rawSql },
      close,
    }));
    vi.spyOn(process.stdout, 'write').mockImplementation((s) => { out += String(s); return true; });
    vi.spyOn(process.stderr, 'write').mockImplementation((s) => { err += String(s); return true; });
  });
  afterEach(() => { vi.restoreAllMocks(); });

  it('lists every dashboard to a local run, with the id share and export take', async () => {
    expect(await runDashboardsList({ json: false })).toBe(0);
    expect(out).toBe('default   General (default)  1 widget\nd-ada     Ada TB  1 widget\nd-hidden  Hidden  1 widget\n');
    out = '';
    expect(await runDashboardsList({ json: true })).toBe(0);
    expect(JSON.parse(out)[1]).toEqual({ id: 'd-ada', name: 'Ada TB', isDefault: false, ownerId: 'u-ada', widgets: 1 });
    expect(close).toHaveBeenCalledTimes(2);
  });

  it('lists to a signed-in caller only the dashboards they may see', async () => {
    mocks.servedCaller.mockResolvedValue(ADA);
    expect(await runDashboardsList({ json: true })).toBe(0);
    expect(JSON.parse(out).map((r: { id: string }) => r.id)).toEqual(['default', 'd-ada']);
  });

  it('exports the portable fields the page exports, and a dashboard the caller may not see is missing', async () => {
    const file = join(dir, 'ada.json');
    expect(await runDashboardsExport('d-ada', { out: file, json: false })).toBe(0);
    expect(out).toBe(`exported "Ada TB" to ${file}\n`);
    const written = JSON.parse(readFileSync(file, 'utf8'));
    expect(Object.keys(written)).toEqual(['name', 'layout', 'widgets', 'filters', 'refreshIntervalSec']);
    expect(written.widgets[0].query.sql).toBe('select 1 as value');

    mocks.servedCaller.mockResolvedValue(ADA);
    expect(await runDashboardsExport('d-hidden', { out: join(dir, 'h.json'), json: false })).toBe(1);
    expect(await runDashboardsExport('nope', { out: join(dir, 'n.json'), json: false })).toBe(1);
    expect(err).toBe('dashboards export refused: no dashboard with id d-hidden\ndashboards export refused: no dashboard with id nope\n');
  });

  it('imports an exported file as a new dashboard the caller owns, with a fresh id and a unique name, and audits it', async () => {
    const file = join(dir, 'general.json');
    await runDashboardsExport('default', { out: file, json: false });
    mocks.servedCaller.mockResolvedValue(ADA);
    out = '';
    expect(await runDashboardsImport(file, { json: true })).toBe(0);
    const { id, name } = JSON.parse(out);
    expect(name).toBe('General (2)');
    expect(id).not.toBe('default');
    const saved = rows.get(id)!;
    expect(saved).toMatchObject({ ownerId: 'u-ada', isDefault: false, widgets: rows.get('default')!.widgets, layout: rows.get('default')!.layout });
    expect(rows.get('default')!.name).toBe('General');
    expect(mocks.recordAuditEvent).toHaveBeenCalledWith(expect.anything(), expect.anything(), expect.objectContaining({ action: 'dashboard.create', entityId: id, before: null }));
  });

  it('turns a corlix widget into a SQL widget, as the page does', async () => {
    const file = join(dir, 'corlix.json');
    writeFileSync(file, JSON.stringify({ name: 'Corlix', widgets: [{ id: 'c1', type: 'kpi', title: 'Orders', dataSourceId: 'custom-sql', params: { sql: 'select 2 as value' } }] }));
    expect(await runDashboardsImport(file, { json: true })).toBe(0);
    const saved = rows.get(JSON.parse(out).id)!;
    expect(saved.widgets[0]).toMatchObject({ id: 'c1', query: { mode: 'sql', sql: 'select 2 as value' } });
    expect(saved.ownerId).toBeNull();
  });

  it('refuses SQL widgets while raw SQL is off, and saves nothing', async () => {
    rawSql = false;
    const file = join(dir, 'sql.json');
    writeFileSync(file, JSON.stringify({ name: 'S', widgets: [widget('w1', 'select 3 as value')] }));
    expect(await runDashboardsImport(file, { json: false })).toBe(1);
    expect(err).toBe('dashboards import refused: raw SQL widgets are disabled\n');
    expect(rows.size).toBe(3);
    expect(mocks.recordAuditEvent).not.toHaveBeenCalled();
  });

  // Y2 (2026-12-11): a widget from a dataset needs query.run, here as on the create route.
  const datasetFile = () => {
    const file = join(dir, 'ds.json');
    writeFileSync(file, JSON.stringify({ name: 'DS', widgets: [{ id: 'd1', type: 'bar-chart', title: 'P', refreshIntervalSec: 0, visual: {},
      query: { mode: 'dataset', dataset: 'q_by_priority', label: 'priority', values: ['count'] } }] }));
    return file;
  };

  it('refuses a dataset widget from a signed-in caller without query.run, and saves nothing', async () => {
    mocks.servedCaller.mockResolvedValue(ADA);
    expect(await runDashboardsImport(datasetFile(), { json: false })).toBe(1);
    expect(err).toBe('dashboards import refused: charting a dataset needs the query.run capability\n');
    expect(rows.size).toBe(3);
    expect(mocks.recordAuditEvent).not.toHaveBeenCalled();
  });

  it('imports a dataset widget for a caller with query.run, and for a local run', async () => {
    mocks.servedCaller.mockResolvedValue({ ...ADA, capabilities: [...ADA.capabilities, 'query.run'] });
    expect(await runDashboardsImport(datasetFile(), { json: true })).toBe(0);
    mocks.servedCaller.mockResolvedValue('local');
    expect(await runDashboardsImport(datasetFile(), { json: true })).toBe(0);
  });

  it('refuses any other JSON object, and writes and audits nothing', async () => {
    const cases: [unknown, string][] = [
      [{ queries: [{ name: 'q' }] }, 'name: a dashboard export has a text name'],
      [{ name: 'N' }, 'widgets: a dashboard export has a list of widgets'],
      [{ name: 'N', widgets: [{ id: 'w' }, 'x'] }, 'widgets.1: each widget is an object'],
      [{ name: 'N', widgets: [], layout: {} }, 'layout: must be a list'],
    ];
    for (const [body, why] of cases) {
      const f = join(dir, 'other.json');
      writeFileSync(f, JSON.stringify(body));
      err = '';
      expect(await runDashboardsImport(f, { json: false })).toBe(1);
      expect(err).toBe(`dashboards import refused: ${f} is not a dashboard export: ${why}\n`);
    }
    expect(mocks.createAppContext).not.toHaveBeenCalled();
    expect(rows.size).toBe(3);
    expect(mocks.recordAuditEvent).not.toHaveBeenCalled();
  });

  it('imports an exported dashboard with no widgets', async () => {
    const f = join(dir, 'empty.json');
    writeFileSync(f, JSON.stringify({ name: 'Empty', layout: [], widgets: [], filters: [], refreshIntervalSec: 0 }));
    expect(await runDashboardsImport(f, { json: true })).toBe(0);
    expect(rows.get(JSON.parse(out).id)).toMatchObject({ name: 'Empty', widgets: [] });
  });

  it('refuses a file that is not one dashboard, the bad ones before opening the database', async () => {
    const bad = join(dir, 'bad.json');
    writeFileSync(bad, '{not json');
    const list = join(dir, 'list.json');
    writeFileSync(list, '[]');
    const wrongType = join(dir, 'wrong.json');
    writeFileSync(wrongType, JSON.stringify({ name: 'W', widgets: [{ ...widget('w1', 'select 1'), type: 'hologram' }] }));
    expect(await runDashboardsImport(bad, { json: false })).toBe(1);
    expect(await runDashboardsImport(list, { json: false })).toBe(1);
    expect(mocks.createAppContext).not.toHaveBeenCalled();
    expect(await runDashboardsImport(wrongType, { json: false })).toBe(1);
    expect(err.split('\n')).toEqual([
      `dashboards import refused: ${bad} is not valid JSON`,
      `dashboards import refused: ${list} is not a dashboard export: it does not hold one dashboard`,
      expect.stringMatching(new RegExp(`^dashboards import refused: ${wrongType} is not a dashboard file: widgets\\.0\\.type: `)),
      '',
    ]);
    expect(rows.size).toBe(3);
  });
});
