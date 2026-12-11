import { describe, it, expect, vi } from 'vitest';
import Fastify from 'fastify';
import { modelsForClient, joinableTablesForClient } from '@openldr/dashboards';
import { checkedWidgetSqlToRun, dashboardAccess } from '@openldr/bootstrap';
import { registerDashboardRoutes } from './dashboards-routes';
import './auth-plugin';

function fakeCtx(cfg: { DASHBOARD_SQL_ENABLED?: boolean } = {}) {
  const data: any[] = [];
  const auditEvents: any[] = [];
  const sqlEnabled = cfg.DASHBOARD_SQL_ENABLED ?? false;
  // No dashboard is shared with anyone, so every dashboards.view holder sees each one (roles part 2).
  const noLists = {
    get: async () => [], set: async () => ({ before: [], after: [] }),
    forDashboards: async () => new Map(), removeRole: async () => {},
  };
  return {
    dashboardAccessStore: noLists,
    dashboardAccess: dashboardAccess({ access: noLists }),
    dashboards: {
      store: {
        list: async () => data,
        get: async (id: string) => data.find((d) => d.id === id),
        create: async (d: any) => { data.push(d); return d; },
        update: async (_id: string, d: any) => d,
        remove: async (id: string) => { const i = data.findIndex((x) => x.id === id); if (i >= 0) data.splice(i, 1); },
      },
      models: () => modelsForClient(),
      joinableTables: () => joinableTablesForClient(),
      datasets: async (scope?: any) => (scope?.limited ? [] : DATASETS),
      query: async (q: any) => {
        if (q.mode === 'sql') { const e: any = new Error('raw SQL widgets are disabled'); e.name = 'DashboardQueryError'; throw e; }
        return { columns: [], rows: [], chart: { type: 'stat', value: '0', label: 'x' }, meta: { generatedAt: 'now', rowCount: 0 } };
      },
      compileSql: async (q: any) => `select count(*) as value from lab_requests where status = 'active' -- model:${q.model}`,
      columnPolicy: {
        listHidden: async () => ({ patients: ['national_id'], facility_map: ['id', 'registry_id'] }),
        replaceTable: vi.fn(async () => {}),
      },
      reloadColumnPolicy: vi.fn(async () => {}),
    },
    audit: { record: async (e: any) => { auditEvents.push(e); return e; } },
    logger: { error() {}, warn() {}, info() {} },
    featureFlags: { get: async (_id: string) => sqlEnabled },
    cfg: {},
    __auditEvents: auditEvents,
  } as any;
}

const DATASETS = [{ name: 'q_by_priority', columns: [{ name: 'priority', type: 'text' }, { name: 'count', type: 'bigint' }] }];
const datasetQuery = { mode: 'dataset', dataset: 'q_by_priority', label: 'priority', values: ['count'] };
const datasetWidget = { id: 'w2', type: 'bar-chart', title: 'By priority', refreshIntervalSec: 0, visual: {}, query: datasetQuery };

const sqlWidget = { id: 'w1', type: 'kpi', title: 'K', refreshIntervalSec: 0, visual: {}, query: { mode: 'sql', sql: 'select 1 as value' } };
const dashWithSql = { id: 'd1', name: 'M', layout: [], widgets: [sqlWidget], filters: [], refreshIntervalSec: 0, isDefault: false, ownerId: null };

// Dashboard routes are RBAC-gated (VIEW: reporting roles; MANAGE: admin/manager). Inject an authorized
// actor so tests exercise the handlers, not the role guard. `id:'admin1'` matches the audit assertion.
const ADMIN_CAPS = ['dashboards.view', 'dashboards.create', 'dashboards.edit', 'dashboards.delete'];
const ADMIN_CAPS_WITH_EXPOSURE = [...ADMIN_CAPS, 'data_exposure.manage'];
const WITH_QUERY_RUN = [...ADMIN_CAPS, 'query.run'];

function appWith(ctx: any = fakeCtx(), roles: string[] = ['lab_admin'], capabilities: string[] = ADMIN_CAPS) {
  const app = Fastify();
  app.addHook('onRequest', async (req: any) => { req.user = { id: 'admin1', username: 'admin', displayName: null, roles, capabilities }; });
  registerDashboardRoutes(app, ctx);
  return app;
}

describe('dashboard routes', () => {
  // One zod copy for the whole server: a schema from @openldr/dashboards must raise the ZodError
  // the route checks for, or a bad body becomes a 500 with the raw issue list.
  it('answers a create body that fails the schema with 400 invalid payload', async () => {
    const res = await appWith(fakeCtx()).inject({ method: 'POST', url: '/api/dashboards', payload: {} });
    expect(res.statusCode).toBe(400);
    expect(res.json()).toEqual({ error: 'invalid payload' });
  });
  it('lists models', async () => {
    const app = appWith(fakeCtx());
    const res = await app.inject({ method: 'GET', url: '/api/dashboards/models' });
    expect(res.statusCode).toBe(200);
    expect(res.json()[0].id).toBe('service_requests');
  });
  it('GET /api/dashboards/models returns optionalJoins with denylist-filtered columns and no raw joins', async () => {
    const app = appWith(fakeCtx());
    const res = await app.inject({ method: 'GET', url: '/api/dashboards/models' });
    expect(res.statusCode).toBe(200);
    const models = res.json() as Array<Record<string, any>>;
    const sr = models.find((m) => m.id === 'service_requests')!;
    expect(sr.joins).toBeUndefined();
    const jp = sr.optionalJoins.find((j: any) => j.alias === 'jp');
    expect(jp.label).toBe('Patient');
    expect(jp.exposableColumns).toContain('managing_organization');
    expect(jp.exposableColumns).not.toContain('surname');
  });
  it('GET /api/dashboards/joinable-tables returns the joinable-table universe and never leaks denyColumns', async () => {
    const app = appWith(fakeCtx());
    const res = await app.inject({ method: 'GET', url: '/api/dashboards/joinable-tables' });
    expect(res.statusCode).toBe(200);
    const tables = res.json() as Array<Record<string, any>>;
    expect(tables.length).toBeGreaterThan(0);
    expect(tables.every((t) => !('denyColumns' in t))).toBe(true);
    const patients = tables.find((t) => t.table === 'patients');
    expect(patients?.columns).toBeDefined();
    expect(patients?.primaryKeys).toBeDefined();
    expect(patients?.allColumns).toBeDefined();
  });
  it('runs a builder query', async () => {
    const app = appWith(fakeCtx());
    const res = await app.inject({ method: 'POST', url: '/api/dashboards/query', payload: { mode: 'builder', model: 'service_requests', metric: { key: 'count', agg: 'count' }, filters: [] } });
    expect(res.statusCode).toBe(200);
  });
  it('rejects a disabled sql query with 400', async () => {
    const app = appWith(fakeCtx());
    const res = await app.inject({ method: 'POST', url: '/api/dashboards/query', payload: { mode: 'sql', sql: 'select 1' } });
    expect(res.statusCode).toBe(400);
  });
  it('answers a template with a token inside quotes with 400 and the fixed sentence', async () => {
    const ctx = fakeCtx();
    // The query goes through the same fill and check that `runDashboardQuery` uses.
    ctx.dashboards.query = async (q: any) => { checkedWidgetSqlToRun(q, 'postgres'); throw new Error('the database was reached'); };
    const res = await appWith(ctx).inject({
      method: 'POST', url: '/api/dashboards/query',
      payload: { mode: 'sql', sql: "select '{{ward}}' as w", values: { ward: 'SECRETVALUE' } },
    });
    expect(res.statusCode).toBe(400);
    expect(res.json()).toEqual({ error: 'a {{ward}} sits inside quotes, a comment or a quoted name: remove the quotes; the value is quoted for you' });
  });

  it('compile-sql returns SQL text for a builder query', async () => {
    const app = appWith(fakeCtx());
    const res = await app.inject({
      method: 'POST',
      url: '/api/dashboards/compile-sql',
      payload: { mode: 'builder', model: 'service_requests', metric: { key: 'count', agg: 'count' }, filters: [] },
    });
    expect(res.statusCode).toBe(200);
    expect(res.json().sql).toMatch(/select count\(\*\)/i);
  });

  it('compile-sql rejects a sql-mode body', async () => {
    const app = appWith(fakeCtx());
    const res = await app.inject({ method: 'POST', url: '/api/dashboards/compile-sql', payload: { mode: 'sql', sql: 'select 1' } });
    expect(res.statusCode).toBe(400);
    expect(res.json().error).toMatch(/builder-mode/i);
  });
  it('creates and lists a dashboard', async () => {
    const app = appWith(fakeCtx());
    await app.inject({ method: 'POST', url: '/api/dashboards', payload: { id: 'd1', name: 'M', layout: [], widgets: [], filters: [], refreshIntervalSec: 0, isDefault: false, ownerId: null } });
    const res = await app.inject({ method: 'GET', url: '/api/dashboards' });
    expect(res.json().length).toBe(1);
  });

  it('authoring gate: rejects creating a dashboard with an sql widget when the flag is off', async () => {
    const app = appWith(fakeCtx({ DASHBOARD_SQL_ENABLED: false }));
    const res = await app.inject({ method: 'POST', url: '/api/dashboards', payload: dashWithSql });
    expect(res.statusCode).toBe(400);
    expect(res.json().error).toMatch(/raw SQL widgets are disabled/);
  });

  it('authoring gate: rejects updating a dashboard to add a NEW sql widget when the flag is off', async () => {
    const ctx = fakeCtx({ DASHBOARD_SQL_ENABLED: false });
    // The dashboard exists without SQL; updating a missing one is 404 since roles part 2.
    await ctx.dashboards.store.create({ ...dashWithSql, widgets: [] });
    const app = appWith(ctx);
    const res = await app.inject({ method: 'PUT', url: '/api/dashboards/d1', payload: dashWithSql });
    expect(res.statusCode).toBe(400);
  });

  it('authoring gate: new or changed filter options SQL is refused when the flag is off, unchanged is kept (review DS4)', async () => {
    const withOptions = (sql: string) => ({ ...dashWithSql, widgets: [], filters: [{ id: 'f1', label: 'F', type: 'text', optionsSql: sql }] });
    const ctx = fakeCtx({ DASHBOARD_SQL_ENABLED: false });
    const app = appWith(ctx);
    expect((await app.inject({ method: 'POST', url: '/api/dashboards', payload: withOptions('select 42') })).statusCode).toBe(400);
    await ctx.dashboards.store.create(withOptions('select 1'));
    expect((await app.inject({ method: 'PUT', url: '/api/dashboards/d1', payload: withOptions('select 2') })).statusCode).toBe(400);
    expect((await app.inject({ method: 'PUT', url: '/api/dashboards/d1', payload: { ...withOptions('select 1'), name: 'Renamed' } })).statusCode).toBe(200);
  });

  it('authoring gate: allows updating an existing all-SQL dashboard with UNCHANGED sql (layout/chart edit) when the flag is off', async () => {
    const ctx = fakeCtx({ DASHBOARD_SQL_ENABLED: false });
    // Seed the store directly (bypasses the authoring route, like the server-seeded sample).
    await ctx.dashboards.store.create(dashWithSql);
    const app = appWith(ctx);
    // Same SQL, but the widget's chart type changed and layout was edited — must save.
    const edited = { ...dashWithSql, layout: [{ i: 'w1', x: 1, y: 1, w: 4, h: 3 }], widgets: [{ ...sqlWidget, type: 'bar-chart', visual: { xAxisKey: 'a' } }] };
    const res = await app.inject({ method: 'PUT', url: '/api/dashboards/d1', payload: edited });
    expect(res.statusCode).toBe(200);
  });

  it('authoring gate: rejects updating an existing sql dashboard when a widget’s sql is CHANGED when the flag is off', async () => {
    const ctx = fakeCtx({ DASHBOARD_SQL_ENABLED: false });
    await ctx.dashboards.store.create(dashWithSql);
    const app = appWith(ctx);
    const changed = { ...dashWithSql, widgets: [{ ...sqlWidget, query: { mode: 'sql', sql: 'select 2 as value' } }] };
    const res = await app.inject({ method: 'PUT', url: '/api/dashboards/d1', payload: changed });
    expect(res.statusCode).toBe(400);
    expect(res.json().error).toMatch(/raw SQL widgets are disabled/);
  });

  it('authoring gate: allows persisting an sql widget when the flag is on', async () => {
    const app = appWith(fakeCtx({ DASHBOARD_SQL_ENABLED: true }));
    const res = await app.inject({ method: 'POST', url: '/api/dashboards', payload: dashWithSql });
    expect(res.statusCode).toBe(200);
  });

  it('RBAC: a lab_technician cannot author dashboards; a data_analyst may view but not run a free-form query', async () => {
    // Writes are MANAGE (admin/manager); a technician is rejected.
    const tech = appWith(fakeCtx(), ['lab_technician'], []);
    expect((await tech.inject({ method: 'POST', url: '/api/dashboards', payload: { id: 'd1', name: 'M', layout: [], widgets: [], filters: [], refreshIntervalSec: 0, isDefault: false, ownerId: null } })).statusCode).toBe(403);
    expect((await tech.inject({ method: 'GET', url: '/api/dashboards' })).statusCode).toBe(403);
    // Reads require dashboards.view. A free-form query needs dashboards.edit since roles part 2: a
    // viewer runs the saved widgets of dashboards shared with them (operator: "Also lock the data").
    const analyst = appWith(fakeCtx(), ['data_analyst'], ['dashboards.view']);
    expect((await analyst.inject({ method: 'GET', url: '/api/dashboards' })).statusCode).toBe(200);
    expect((await analyst.inject({ method: 'POST', url: '/api/dashboards/query', payload: { mode: 'builder', model: 'service_requests', metric: { key: 'count', agg: 'count' }, filters: [] } })).statusCode).toBe(403);
  });

  it('audits create/update/delete with the request actor', async () => {
    const ctx = fakeCtx();
    const app = appWith(ctx);
    const d = { id: 'd1', name: 'M', layout: [], widgets: [], filters: [], refreshIntervalSec: 0, isDefault: false, ownerId: null };
    await app.inject({ method: 'POST', url: '/api/dashboards', payload: d });
    await app.inject({ method: 'PUT', url: '/api/dashboards/d1', payload: d });
    await app.inject({ method: 'DELETE', url: '/api/dashboards/d1' });
    const events = (ctx as any).__auditEvents as Array<{ action: string; entityType: string; actorId: string }>;
    expect(events.map((e) => e.action)).toEqual(['dashboard.create', 'dashboard.update', 'dashboard.delete']);
    expect(events.every((e) => e.entityType === 'dashboard' && e.actorId === 'admin1')).toBe(true);

    // no-op delete (non-existent id) must not emit an extra audit event
    const before = events.length;
    await app.inject({ method: 'DELETE', url: '/api/dashboards/does-not-exist' });
    expect(events.length).toBe(before);
  });

  it('GET /api/dashboards/column-policy returns per-column hidden+pii flags', async () => {
    const app = appWith(fakeCtx(), ['lab_admin'], ADMIN_CAPS_WITH_EXPOSURE);
    const res = await app.inject({ method: 'GET', url: '/api/dashboards/column-policy' });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    const patients = body.tables.find((t: any) => t.table === 'patients');
    expect(patients.label).toBe('Patient');
    const natId = patients.columns.find((c: any) => c.name === 'national_id');
    expect(natId).toMatchObject({ hidden: true, pii: true });
    const facilityId = patients.columns.find((c: any) => c.name === 'facility_id');
    expect(facilityId).toBeUndefined(); // sanity: not a real patients column
    const specimens = body.tables.find((t: any) => t.table === 'specimens');
    const accession = specimens.columns.find((c: any) => c.name === 'accession');
    expect(accession).toMatchObject({ hidden: false, pii: false });
  });

  it('PUT /api/dashboards/column-policy replaces + reloads + audits, dropping unknown columns', async () => {
    const ctx = fakeCtx();
    const app = appWith(ctx, ['lab_admin'], ADMIN_CAPS_WITH_EXPOSURE);
    const res = await app.inject({
      method: 'PUT',
      url: '/api/dashboards/column-policy',
      payload: { patients: ['national_id', 'not_a_real_column'], not_governed_table: ['whatever'] },
    });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ ok: true });
    expect(ctx.dashboards.columnPolicy.replaceTable).toHaveBeenCalledWith('patients', ['national_id'], 'admin');
    // Only GOVERNED tables are writable; an ungoverned key must not reach replaceTable.
    expect(ctx.dashboards.columnPolicy.replaceTable).not.toHaveBeenCalledWith('not_governed_table', expect.anything(), expect.anything());
    expect(ctx.dashboards.reloadColumnPolicy).toHaveBeenCalled();
    const events = ctx.__auditEvents as Array<{ action: string; entityType: string; entityId: string }>;
    const auditEvent = events.find((e) => e.action === 'data_exposure.policy.updated');
    expect(auditEvent).toMatchObject({ entityType: 'column_exposure_policy', entityId: 'global' });
  });

  // FAC-P1-17: facility_map is the warehouse reporting dimension. These pin the WIRE, not the
  // constants: the expected table/label/column names are literals, so they still fail if
  // GOVERNED changes shape. typecheck cannot catch a route dropping this table (AGENTS §7).
  it('GET /api/dashboards/column-policy carries facility_map with its columns and no PII flags', async () => {
    const app = appWith(fakeCtx(), ['lab_admin'], ADMIN_CAPS_WITH_EXPOSURE);
    const res = await app.inject({ method: 'GET', url: '/api/dashboards/column-policy' });
    expect(res.statusCode).toBe(200);
    const fm = res.json().tables.find((t: any) => t.table === 'facility_map');
    expect(fm.label).toBe('Facility Map');
    expect(fm.columns.map((c: any) => c.name)).toEqual([
      'id', 'source_system', 'performer_system', 'source_code', 'registry_id', 'local_code',
      'name', 'level', 'status', 'region', 'district', 'council', 'national_system',
      'national_code', 'resolved_via', 'updated_at',
    ]);
    // No facility_map column is patient data, so none carries the PII badge.
    expect(fm.columns.every((c: any) => c.pii === false)).toBe(true);
  });

  it('GET /api/dashboards/column-policy reports the stored facility_map hidden flags', async () => {
    // The fake store hides id + registry_id; the route must project that per column.
    const app = appWith(fakeCtx(), ['lab_admin'], ADMIN_CAPS_WITH_EXPOSURE);
    const res = await app.inject({ method: 'GET', url: '/api/dashboards/column-policy' });
    const fm = res.json().tables.find((t: any) => t.table === 'facility_map');
    const hiddenNames = fm.columns.filter((c: any) => c.hidden).map((c: any) => c.name);
    expect(hiddenNames).toEqual(['id', 'registry_id']);
    // The three columns the seeded reports join on must stay shown.
    for (const name of ['source_system', 'performer_system', 'source_code']) {
      expect(fm.columns.find((c: any) => c.name === name)).toMatchObject({ hidden: false });
    }
  });

  it('PUT /api/dashboards/column-policy accepts facility_map and drops unknown columns', async () => {
    const ctx = fakeCtx();
    const app = appWith(ctx, ['lab_admin'], ADMIN_CAPS_WITH_EXPOSURE);
    const res = await app.inject({
      method: 'PUT',
      url: '/api/dashboards/column-policy',
      payload: { facility_map: ['registry_id', 'not_a_real_column'] },
    });
    expect(res.statusCode).toBe(200);
    expect(ctx.dashboards.columnPolicy.replaceTable).toHaveBeenCalledWith('facility_map', ['registry_id'], 'admin');
  });

  it('column-policy routes are gated by data_exposure.manage', async () => {
    const app = appWith(fakeCtx(), ['lab_admin'], ADMIN_CAPS); // ADMIN_CAPS lacks data_exposure.manage
    const getRes = await app.inject({ method: 'GET', url: '/api/dashboards/column-policy' });
    expect(getRes.statusCode).toBe(403);
    const putRes = await app.inject({ method: 'PUT', url: '/api/dashboards/column-policy', payload: { patients: [] } });
    expect(putRes.statusCode).toBe(403);
  });

  // Y2 (2026-12-11): a widget from a saved dataset. Picking one needs query.run as well, the
  // capability the Query page already asks to list datasets.
  it('GET /api/dashboards/datasets answers 403 without query.run', async () => {
    const res = await appWith(fakeCtx()).inject({ method: 'GET', url: '/api/dashboards/datasets' });
    expect(res.statusCode).toBe(403);
  });

  it('GET /api/dashboards/datasets lists names and columns', async () => {
    const res = await appWith(fakeCtx(), ['lab_admin'], [...ADMIN_CAPS, 'query.run']).inject({ method: 'GET', url: '/api/dashboards/datasets' });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual(DATASETS);
  });

  it('POST /api/dashboards/query runs a dataset widget with raw SQL off', async () => {
    const res = await appWith(fakeCtx({ DASHBOARD_SQL_ENABLED: false }), ['lab_admin'], WITH_QUERY_RUN).inject({ method: 'POST', url: '/api/dashboards/query', payload: datasetQuery });
    expect(res.statusCode).toBe(200);
  });

  it('saving a dashboard with a dataset widget is allowed with raw SQL off', async () => {
    const dash = { id: 'd2', name: 'D', layout: [], widgets: [datasetWidget], filters: [], refreshIntervalSec: 0, isDefault: false, ownerId: null };
    const res = await appWith(fakeCtx({ DASHBOARD_SQL_ENABLED: false }), ['lab_admin'], WITH_QUERY_RUN).inject({ method: 'POST', url: '/api/dashboards', payload: dash });
    expect(res.statusCode).toBeLessThan(300);
  });

  // Without query.run an editor cannot read a dataset another way: not by a live query, and not by
  // saving a new or changed dataset widget and then running it (spec 2026-12-11, anti-goal).
  it('POST /api/dashboards/query refuses a dataset widget without query.run', async () => {
    const res = await appWith(fakeCtx()).inject({ method: 'POST', url: '/api/dashboards/query', payload: datasetQuery });
    expect(res.statusCode).toBe(403);
  });

  it('creating a dashboard with a dataset widget needs query.run', async () => {
    const dash = { id: 'd3', name: 'D', layout: [], widgets: [datasetWidget], filters: [], refreshIntervalSec: 0, isDefault: false, ownerId: null };
    const res = await appWith(fakeCtx()).inject({ method: 'POST', url: '/api/dashboards', payload: dash });
    expect(res.statusCode).toBe(403);
  });

  it('an editor without query.run keeps an unchanged dataset widget but cannot change it', async () => {
    const ctx = fakeCtx();
    const dash = { id: 'd4', name: 'D', layout: [], widgets: [datasetWidget], filters: [], refreshIntervalSec: 0, isDefault: false, ownerId: null };
    await ctx.dashboards.store.create(dash);
    const app = appWith(ctx);
    const same = await app.inject({ method: 'PUT', url: '/api/dashboards/d4', payload: { ...dash, name: 'Renamed' } });
    expect(same.statusCode).toBeLessThan(300);
    const changed = { ...dash, widgets: [{ ...datasetWidget, query: { ...datasetQuery, dataset: 'q_other' } }] };
    const res = await app.inject({ method: 'PUT', url: '/api/dashboards/d4', payload: changed });
    expect(res.statusCode).toBe(403);
  });
});
