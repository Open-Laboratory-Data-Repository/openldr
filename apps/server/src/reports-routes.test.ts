import { describe, it, expect, vi } from 'vitest';
import Fastify from 'fastify';
import { registerReportRoutes } from './reports-routes';
import { registerErrorHandler } from './error-handler';
import { ReportNotFoundError, createReportScheduleService, createReportScheduler } from '@openldr/bootstrap';
import { makeMigratedDb } from '@openldr/db/testing';
import { createReportScheduleStore } from '@openldr/db';

// These routes were previously mostly UNGATED. Tests below cover route BEHAVIOR, not RBAC, so
// grant every reports.* capability by default — RBAC itself is covered by the dedicated 403 tests
// further down that pass an explicit (possibly empty) capabilities set.
const ALL_REPORTS_CAPS = ['reports.view', 'reports.run', 'reports.export', 'reports.edit_templates'];

function withAuth(app: ReturnType<typeof Fastify>, capabilities: string[] = ALL_REPORTS_CAPS) {
  app.addHook('onRequest', async (req: { user?: unknown }) => {
    req.user = { id: 'u1', username: 'ada', displayName: 'Ada', roles: ['lab_admin'], capabilities, status: 'active' };
  });
  return app;
}

function appWith(reporting: unknown) {
  const app = Fastify();
  registerErrorHandler(app);
  withAuth(app);
  registerReportRoutes(app, { reporting } as never);
  return app;
}

function appWithCtx(ctx: unknown) {
  const app = Fastify();
  registerErrorHandler(app);
  withAuth(app);
  registerReportRoutes(app, ctx as never);
  return app;
}

const okResult = {
  columns: [{ key: 'antibiotic', label: 'Antibiotic', kind: 'string' }, { key: 'percentR', label: '%R', kind: 'percent' }],
  rows: [{ antibiotic: 'AMP', percentR: 72 }],
  chart: { type: 'bar', x: 'antibiotic', y: 'percentR' },
  meta: { generatedAt: '2026-01-01T00:00:00Z', rowCount: 1 },
};

describe('report routes', () => {
  it('GET /api/reports lists', async () => {
    const app = appWith({ list: () => [{ id: 'amr-resistance', name: 'AMR', description: 'd' }], listAll: async () => [{ id: 'amr-resistance', name: 'AMR', description: 'd' }], run: vi.fn() });
    const res = await app.inject({ method: 'GET', url: '/api/reports' });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toHaveLength(1);
  });

  it('GET /api/reports lists via listAll (includes data-driven reports)', async () => {
    const app = appWithCtx({ reporting: { listAll: async () => [
      { id: 'amr', name: 'AMR', description: 'd', source: 'catalog' },
      { id: 'rt-1', name: 'Design', description: 'c', source: 'design' },
    ] } });
    const res = await app.inject({ method: 'GET', url: '/api/reports' });
    expect(res.statusCode).toBe(200);
    expect(res.json().map((r: { id: string }) => r.id)).toContain('rt-1');
  });

  it('records a run beacon for a report id (existence via findSummary)', async () => {
    const record = vi.fn(async () => {});
    const app = appWithCtx({
      reporting: { findSummary: async (id: string) => (id === 'rt-1' ? { id: 'rt-1', name: 'Design', source: 'design' } : undefined) },
      reportRuns: { record },
    });
    const res = await app.inject({ method: 'POST', url: '/api/reports/rt-1/runs', payload: { format: 'pdf' } });
    expect(res.statusCode).toBe(201);
    expect(record).toHaveBeenCalled();
  });

  it('GET /api/reports/:id returns result', async () => {
    const app = appWith({ list: vi.fn(), run: vi.fn(async () => okResult) });
    const res = await app.inject({ method: 'GET', url: '/api/reports/amr-resistance?from=2026-01-01' });
    expect(res.statusCode).toBe(200);
    expect(res.json().rows[0].antibiotic).toBe('AMP');
  });

  it('404 on unknown report', async () => {
    const app = appWith({ list: vi.fn(), run: vi.fn(async () => { throw new ReportNotFoundError('nope'); }) });
    const res = await app.inject({ method: 'GET', url: '/api/reports/nope' });
    expect(res.statusCode).toBe(404);
    expect(res.json().code).toBe('RP0002');
  });

  it('400 on invalid params (ZodError) surfaces code + offending field', async () => {
    const { ZodError } = await import('zod');
    const issue = { code: 'custom' as const, path: ['from'], message: 'Required' };
    const app = appWith({ list: vi.fn(), run: vi.fn(async () => { throw new ZodError([issue]); }) });
    const res = await app.inject({ method: 'GET', url: '/api/reports/amr-resistance' });
    expect(res.statusCode).toBe(400);
    expect(res.json().code).toBe('RP0004');
    expect(res.json().error).toContain('from');
  });

  // `substituteParams` (packages/dashboards/src/custom-query-run.ts) throws plain Errors for the
  // three ways a caller can supply bad run values. They are CLIENT mistakes, but they used to fall
  // through to the SY0500 catch-all, so Studio could only ever say "failed: 500" — no indication
  // that a date range was simply not picked.
  it('400 + RP0001 when a required date bound is missing', async () => {
    const app = appWith({ list: vi.fn(), run: vi.fn(async () => { throw new Error('required parameter: from'); }) });
    const res = await app.inject({ method: 'GET', url: '/api/reports/amr-antibiogram' });
    expect(res.statusCode).toBe(400);
    expect(res.json().code).toBe('RP0001');
    expect(res.json().error).toContain('from');
  });

  it('400 + RP0004 when a required non-date parameter is missing', async () => {
    const app = appWith({ list: vi.fn(), run: vi.fn(async () => { throw new Error('required parameter: facility'); }) });
    const res = await app.inject({ method: 'GET', url: '/api/reports/amr-resistance' });
    expect(res.statusCode).toBe(400);
    expect(res.json().code).toBe('RP0004');
    expect(res.json().error).toContain('facility');
  });

  it('400 + RP0004 on an unbound parameter token', async () => {
    const app = appWith({ list: vi.fn(), run: vi.fn(async () => { throw new Error('unbound parameter: region'); }) });
    const res = await app.inject({ method: 'GET', url: '/api/reports/amr-resistance' });
    expect(res.statusCode).toBe(400);
    expect(res.json().code).toBe('RP0004');
    expect(res.json().error).toContain('region');
  });

  it('400 + RP0004 on a malformed date value', async () => {
    const app = appWith({ list: vi.fn(), run: vi.fn(async () => { throw new Error('invalid date: 08/02/2026'); }) });
    const res = await app.inject({ method: 'GET', url: '/api/reports/amr-resistance?from=08/02/2026' });
    expect(res.statusCode).toBe(400);
    expect(res.json().code).toBe('RP0004');
    expect(res.json().error).toContain('08/02/2026');
  });

  // A parameter that declares a `format` (packages/core/src/param-format.ts) is checked before the
  // query is built, and reports the violation the same way — a plain Error with an anchored
  // prefix. A `+3` time zone is the case that matters: Postgres reads it POSIX-style as UTC−3, so
  // it is silently six hours out in the WRONG direction, and a 500 would tell the operator nothing
  // about which box to fix.
  it('400 + RP0004 on a value that violates its declared format', async () => {
    const msg = 'invalid parameter: tz (expected a named time zone, for example Africa/Nairobi or UTC. '
      + 'A signed offset such as +3, +03:00 or Etc/GMT+3 is not accepted: the database reads its sign '
      + 'the other way round, so the report comes out shifted with no error to show it; got "+3")';
    const app = appWith({ list: vi.fn(), run: vi.fn(async () => { throw new Error(msg); }) });
    const res = await app.inject({ method: 'GET', url: '/api/reports/r-transmission-grid?tz=%2B3' });
    expect(res.statusCode).toBe(400);
    expect(res.json().code).toBe('RP0004');
    expect(res.json().error).toContain('tz');
    expect(res.json().error).toContain('Africa/Nairobi');
  });

  it('400 + RP0004 on a malformed month, not the 500 the engine used to raise', async () => {
    const msg = 'invalid parameter: month (expected a calendar month as YYYY-MM, for example 2026-08; got "1")';
    const app = appWith({ list: vi.fn(), run: vi.fn(async () => { throw new Error(msg); }) });
    const res = await app.inject({ method: 'GET', url: '/api/reports/r-transmission-grid?month=1' });
    expect(res.statusCode).toBe(400);
    expect(res.json().code).toBe('RP0004');
    expect(res.json().error).toContain('YYYY-MM');
  });

  // Guard against over-matching: a genuine server fault whose message merely mentions a parameter
  // must stay a 500, not get downgraded to a client error.
  it('does not downgrade an unrelated failure that mentions parameters', async () => {
    const app = appWith({ list: vi.fn(), run: vi.fn(async () => { throw new Error('relation "parameters" does not exist'); }) });
    const res = await app.inject({ method: 'GET', url: '/api/reports/amr-resistance' });
    expect(res.statusCode).toBe(500);
  });

  it('503 on connection failure', async () => {
    const app = appWith({ list: vi.fn(), run: vi.fn(async () => { throw new Error('connect ECONNREFUSED'); }) });
    const res = await app.inject({ method: 'GET', url: '/api/reports/amr-resistance' });
    expect(res.statusCode).toBe(503);
  });

  it('CSV export sets content-type and hits the csv handler', async () => {
    const app = appWith({ list: vi.fn(), run: vi.fn(async () => okResult) });
    const res = await app.inject({ method: 'GET', url: '/api/reports/amr-resistance.csv' });
    expect(res.statusCode).toBe(200);
    expect(res.headers['content-type']).toContain('text/csv');
    expect(res.body).toContain('Antibiotic,%R');
  });

  // Regression (Slice S5 cutover): the WHO GLASS RIS CSV export MUST resolve the data-driven
  // report id `r-amr-glass-ris` (the hardcoded catalog `amr-glass-ris` was retired). This route
  // hardcodes the id server-side, so a wrong literal would 404/500 at runtime with no type error —
  // exactly how the break slipped the gate. Assert it calls run() with the r-<id> and 200s.
  it('GET /api/reports/glass/ris.csv resolves the data-driven r-amr-glass-ris id', async () => {
    const run = vi.fn(async (_id: string, _params?: unknown) => okResult);
    const app = appWith({ list: vi.fn(), run });
    const res = await app.inject({ method: 'GET', url: '/api/reports/glass/ris.csv?country=ZM&year=2026' });
    expect(res.statusCode).toBe(200);
    expect(res.headers['content-type']).toContain('text/csv');
    expect(res.headers['content-disposition']).toContain('glass-ris.csv');
    expect(run).toHaveBeenCalledTimes(1);
    expect(run).toHaveBeenCalledWith('r-amr-glass-ris', expect.anything());
  });

  it('a report with no data is a coded 404, not a 500 and not a PDF', async () => {
    // The refusal is only useful if it reaches the operator as a real message. A 500 would read as
    // a bug in the server rather than a request that does not exist.
    const { appError } = await import('@openldr/core');
    const app = appWith({ renderPdf: async () => { throw appError('RP0005'); } });
    const res = await app.inject({ method: 'GET', url: '/api/reports/r-clinical-micro.pdf?request=nope' });
    expect(res.statusCode).toBe(404);
    expect(res.headers['content-type']).not.toContain('application/pdf');
    expect(res.json().code).toBe('RP0005');
  });

  it('⛔ the GLASS submission CSV emits the pinned columns, never the extra ones', async () => {
    const app = appWith({
      run: async () => ({
          columns: [
            { key: 'Iso3Country', label: 'Iso3Country' }, { key: 'Year', label: 'Year' },
            { key: 'Specimen', label: 'Specimen' }, { key: 'SpecimenName', label: 'Specimen name' },
            { key: 'PathogenCode', label: 'PathogenCode' }, { key: 'Pathogen', label: 'Pathogen' },
            { key: 'AntibioticCode', label: 'AntibioticCode' }, { key: 'Gender', label: 'Gender' },
            { key: 'AgeGroup', label: 'AgeGroup' }, { key: 'Origin', label: 'Origin' },
            { key: 'Resistant', label: 'Resistant' }, { key: 'Intermediate', label: 'Intermediate' },
            { key: 'Susceptible', label: 'Susceptible' }, { key: 'Total', label: 'Total' },
          ],
          rows: [{
            Iso3Country: 'ZMB', Year: 2026, Specimen: 'BLD', SpecimenName: 'Blood',
            PathogenCode: 'ECOLI', Pathogen: 'Escherichia coli', AntibioticCode: 'Ciprofloxacin',
            Gender: 'male', AgeGroup: '25-34', Origin: 'inpatient',
            Resistant: 1, Intermediate: 0, Susceptible: 0, Total: 1,
          }],
      }),
    });
    const res = await app.inject({ method: 'GET', url: '/api/reports/glass/ris.csv' });
    expect(res.statusCode).toBe(200);
    const [header, first] = res.body.trim().split('\n');
    expect(header).toBe('Iso3Country,Year,Specimen,PathogenCode,AntibioticCode,Gender,AgeGroup,Origin,Resistant,Intermediate,Susceptible,Total');
    expect(header).not.toContain('SpecimenName');
    expect(header).not.toContain('Pathogen,');
    expect(first).toBe('ZMB,2026,BLD,ECOLI,Ciprofloxacin,male,25-34,inpatient,1,0,0,1');
  });
});

describe('GET /api/reports/:id/options', () => {
  // `ReportingApi.options()` returns `Record<string, ReportParamOption[]>` — {value,label} pairs,
  // not bare strings. This fixture used to be `{ facility: ['F1', 'F2'] }`, which only passed
  // because `appWith` casts the context to `never`, erasing the type check that would otherwise
  // have caught the mismatch. Match the real contract so the HTTP seam actually exercises it.
  const reporting = {
    list: vi.fn(),
    run: vi.fn(),
    options: async (id: string) =>
      (id === 'amr-resistance' ? { facility: [{ value: 'F1', label: 'Facility One' }, { value: 'F2', label: 'Facility Two' }] } : {}),
  };

  it('returns the option map for a report', async () => {
    const app = appWith(reporting);
    const res = await app.inject({ method: 'GET', url: '/api/reports/amr-resistance/options' });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ facility: [{ value: 'F1', label: 'Facility One' }, { value: 'F2', label: 'Facility Two' }] });
  });

  it('returns {} for reports without options', async () => {
    const app = appWith(reporting);
    const res = await app.inject({ method: 'GET', url: '/api/reports/amr-antibiogram/options' });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({});
  });
});

describe('report run history routes', () => {
  function appWithRuns() {
    const recorded: unknown[] = [];
    const ctx = {
      reporting: {
        list: () => [{ id: 'amr-resistance', name: 'AMR Resistance Rate', description: '', category: 'amr', parameters: [] }],
        findSummary: async (id: string) => (id === 'amr-resistance' ? { id: 'amr-resistance', name: 'AMR Resistance Rate', description: '', source: 'catalog' } : undefined),
        run: async () => ({ columns: [], rows: [], chart: { type: 'stat', value: '0', label: 'x' }, meta: { generatedAt: '', rowCount: 0 } }),
        renderPdf: async () => Buffer.from(''),
        options: async () => ({}),
      },
      reportRuns: {
        record: async (r: unknown) => { recorded.push(r); },
        list: async () => ({ runs: [{ id: 'r1', reportId: 'amr-resistance', reportName: 'AMR Resistance Rate', format: 'preview', params: {}, rowCount: 1, userName: 'ada', createdAt: new Date('2026-01-01') }], total: 1 }),
      },
    } as unknown as Parameters<typeof registerReportRoutes>[1];

    const app = Fastify();
    registerErrorHandler(app);
    withAuth(app, ['reports.view', 'reports.run']);
    registerReportRoutes(app, ctx);
    return { app, recorded };
  }

  it('POST /api/reports/:id/runs records with the stamped user + resolved name', async () => {
    const { app, recorded } = appWithRuns();
    await app.ready();
    const res = await app.inject({
      method: 'POST', url: '/api/reports/amr-resistance/runs',
      payload: { format: 'preview', rowCount: 3, params: { from: '2026-01-01' } },
    });
    expect(res.statusCode).toBe(201);
    expect(recorded).toHaveLength(1);
    expect(recorded[0]).toMatchObject({
      reportId: 'amr-resistance', reportName: 'AMR Resistance Rate',
      format: 'preview', rowCount: 3, userId: 'u1', userName: 'ada',
    });
    await app.close();
  });

  it('POST rejects an invalid format with 400', async () => {
    const { app } = appWithRuns();
    await app.ready();
    const res = await app.inject({ method: 'POST', url: '/api/reports/amr-resistance/runs', payload: { format: 'nope' } });
    expect(res.statusCode).toBe(400);
    await app.close();
  });

  it('POST unknown report id → 404', async () => {
    const { app } = appWithRuns();
    await app.ready();
    const res = await app.inject({ method: 'POST', url: '/api/reports/does-not-exist/runs', payload: { format: 'preview' } });
    expect(res.statusCode).toBe(404);
    await app.close();
  });

  it('GET /api/reports/runs returns { runs, total }', async () => {
    const { app } = appWithRuns();
    await app.ready();
    const res = await app.inject({ method: 'GET', url: '/api/reports/runs?reportId=amr-resistance&limit=10' });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ total: 1 });
    expect(res.json().runs).toHaveLength(1);
    await app.close();
  });
});

describe('report schedule routes', () => {
  // The routes call the shared schedule service (schedule hour plan, Task 4). It runs here for real, on
  // the schedule store over pg-mem, so the wire shape and the status codes are pinned against what the
  // service actually does. Time is fixed so the due times are known.
  async function appWithSchedules(capabilities = ['reports.view', 'reports.edit_templates']) {
    const db = await makeMigratedDb();
    const store = createReportScheduleStore(db);
    const published: unknown[] = [];
    const eventing = { publish: async (e: { payload: unknown }) => { published.push(e.payload); }, subscribe: async () => {}, healthCheck: async () => ({}) } as any;
    const reporting = {
      list: () => [],
      findSummary: async (id: string) => (id === 'amr-resistance' ? { id: 'amr-resistance', name: 'AMR Resistance Rate', description: '', source: 'catalog', parameters: [] } : undefined),
      run: async () => ({ columns: [], rows: [], meta: { rowCount: 0 } }),
      renderPdf: async () => Buffer.from(''),
    };
    const now = () => new Date('2026-06-01T10:00:00Z');
    const scheduler = createReportScheduler({ reporting, blob: { put: async () => {} }, schedules: store, logger: { error: () => {} }, now, renewEveryMs: 0 });
    const audits: Record<string, unknown>[] = [];
    const reportScheduleService = createReportScheduleService({
      schedules: store, reporting, eventing, scheduler, now,
      audit: async (actor, d) => { audits.push({ ...actor, ...d }); },
    });
    const ctx = { reporting, eventing, reportSchedules: store, reportScheduleService } as unknown as Parameters<typeof registerReportRoutes>[1];
    const app = Fastify();
    registerErrorHandler(app);
    withAuth(app, capabilities);
    registerReportRoutes(app, ctx);
    await app.ready();
    return { app, db, store, published, audits };
  }
  const post = (app: any, payload: unknown, report = 'amr-resistance') =>
    app.inject({ method: 'POST', url: `/api/reports/${report}/schedules`, payload });

  it('post_with_runHour_7_and_Africa_Maputo_returns_them_and_next_due_is_05_utc_tomorrow', async () => {
    const { app, db } = await appWithSchedules();
    const res = await post(app, { frequency: 'daily', outputFormat: 'csv', runHour: 7, timeZone: 'Africa/Maputo' });
    expect(res.statusCode).toBe(201);
    expect(res.json()).toMatchObject({ reportId: 'amr-resistance', runHour: 7, timeZone: 'Africa/Maputo', createdBy: 'u1', nextDueAt: '2026-06-02T05:00:00.000Z' });
    await app.close(); await db.destroy();
  });

  it('post_without_the_new_fields_stores_6_and_UTC', async () => {
    const { app, db } = await appWithSchedules();
    const res = await post(app, { frequency: 'weekly', dayOfWeek: 1, outputFormat: 'pdf' });
    expect(res.statusCode).toBe(201);
    expect(res.json()).toMatchObject({ runHour: 6, timeZone: 'UTC', nextDueAt: '2026-06-08T06:00:00.000Z' });
    await app.close(); await db.destroy();
  });

  it('post_refuses_runHour_24_and_timeZone_plus_03_00_with_400', async () => {
    const { app, db, store } = await appWithSchedules();
    expect((await post(app, { frequency: 'daily', outputFormat: 'csv', runHour: 24 })).statusCode).toBe(400);
    const bad = await post(app, { frequency: 'daily', outputFormat: 'csv', timeZone: '+03:00' });
    expect(bad.statusCode).toBe(400);
    expect(bad.json().error?.message ?? bad.body).toContain('timezone');
    expect(await store.list({})).toEqual([]);
    await app.close(); await db.destroy();
  });

  it('post_for_an_unknown_report_is_RP0002_404', async () => {
    const { app, db } = await appWithSchedules();
    const res = await post(app, { frequency: 'daily', outputFormat: 'csv' }, 'nope');
    expect(res.statusCode).toBe(404);
    expect(res.body).toContain('RP0002');
    await app.close(); await db.destroy();
  });

  it('patch_of_an_unknown_schedule_is_RP0002_404', async () => {
    const { app, db } = await appWithSchedules();
    const res = await app.inject({ method: 'PATCH', url: '/api/reports/schedules/nope', payload: { runHour: 3 } });
    expect(res.statusCode).toBe(404);
    expect(res.body).toContain('RP0002');
    await app.close(); await db.destroy();
  });

  it('patch_runHour_returns_the_new_next_due', async () => {
    const { app, db } = await appWithSchedules();
    const sid = (await post(app, { frequency: 'daily', outputFormat: 'csv' })).json().id;
    const res = await app.inject({ method: 'PATCH', url: `/api/reports/schedules/${sid}`, payload: { runHour: 8, timeZone: 'Africa/Dar_es_Salaam' } });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ runHour: 8, timeZone: 'Africa/Dar_es_Salaam', nextDueAt: '2026-06-02T05:00:00.000Z' });
    expect((await app.inject({ method: 'PATCH', url: `/api/reports/schedules/${sid}`, payload: { runHour: -1 } })).statusCode).toBe(400);
    await app.close(); await db.destroy();
  });

  it('GET lists schedules for a report with runHour and timeZone', async () => {
    const { app, db } = await appWithSchedules();
    await post(app, { frequency: 'daily', outputFormat: 'csv', runHour: 7, timeZone: 'Africa/Maputo' });
    const res = await app.inject({ method: 'GET', url: '/api/reports/amr-resistance/schedules' });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ total: 1 });
    expect(res.json().schedules[0]).toMatchObject({ runHour: 7, timeZone: 'Africa/Maputo' });
    await app.close(); await db.destroy();
  });

  it('forbids creation for a non-manager (403)', async () => {
    const { app, db } = await appWithSchedules([]);
    expect((await post(app, { frequency: 'daily', outputFormat: 'csv' })).statusCode).toBe(403);
    await app.close(); await db.destroy();
  });

  it('run_route_still_answers_202_and_404', async () => {
    const { app, db } = await appWithSchedules();
    const sid = (await post(app, { frequency: 'daily', outputFormat: 'csv' })).json().id;
    expect((await app.inject({ method: 'POST', url: `/api/reports/schedules/${sid}/run` })).statusCode).toBe(202);
    const missing = await app.inject({ method: 'POST', url: '/api/reports/schedules/nope/run' });
    expect(missing.statusCode).toBe(404);
    expect(missing.json()).toEqual({ error: 'schedule not found: nope' });
    await app.close(); await db.destroy();
  });

  it('DELETE removes the schedule and answers ok', async () => {
    const { app, db, store } = await appWithSchedules();
    const sid = (await post(app, { frequency: 'daily', outputFormat: 'csv' })).json().id;
    expect((await app.inject({ method: 'DELETE', url: `/api/reports/schedules/${sid}` })).json()).toEqual({ ok: true });
    expect(await store.get(sid)).toBeNull();
    await app.close(); await db.destroy();
  });

  it('schedule_mutations_write_audit_rows_with_the_request_actor', async () => {
    const { app, db, audits } = await appWithSchedules();
    const sid = (await post(app, { frequency: 'daily', outputFormat: 'csv' })).json().id;
    await app.inject({ method: 'PATCH', url: `/api/reports/schedules/${sid}`, payload: { enabled: false } });
    await app.inject({ method: 'POST', url: `/api/reports/schedules/${sid}/run` });
    await app.inject({ method: 'DELETE', url: `/api/reports/schedules/${sid}` });
    expect(audits.map((a) => a.action)).toEqual(['report.schedule.create', 'report.schedule.update', 'report.schedule.run', 'report.schedule.delete']);
    expect(audits.every((a) => a.actorId === 'u1' && a.actorName === 'ada')).toBe(true);
    await app.close(); await db.destroy();
  });
});

describe('report schedule-run routes', () => {
  function appWithRuns() {
    const ctx = {
      reportSchedules: {
        listRuns: async () => ({ runs: [{ id: 'run1', scheduleId: 's1', reportId: 'amr-resistance', reportName: 'AMR', runAt: new Date('2026-03-16T06:05:00Z'), periodStart: null, periodEnd: null, outputFormat: 'csv', objectKey: 'report-schedules/s1/run1.csv', byteSize: 4, rowCount: 1, status: 'success', errorMessage: null }], total: 1 }),
        getRun: async (id: string) => (id === 'run1' ? { id: 'run1', scheduleId: 's1', reportId: 'amr-resistance', reportName: 'AMR', runAt: new Date(), periodStart: null, periodEnd: null, outputFormat: 'csv', objectKey: 'report-schedules/s1/run1.csv', byteSize: 4, rowCount: 1, status: 'success', errorMessage: null } : id === 'failed' ? { id: 'failed', objectKey: null, outputFormat: 'csv' } : null),
      },
      blob: { get: async () => new TextEncoder().encode('a,b\n1,2') },
    } as unknown as Parameters<typeof registerReportRoutes>[1];
    const app = Fastify();
    registerErrorHandler(app);
    withAuth(app, ['reports.view', 'reports.export']);
    registerReportRoutes(app, ctx);
    return { app };
  }

  it('GET schedule-runs returns { runs, total }', async () => {
    const { app } = appWithRuns();
    await app.ready();
    const res = await app.inject({ method: 'GET', url: '/api/reports/schedule-runs?reportId=amr-resistance&limit=5' });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ total: 1 });
    await app.close();
  });

  it('download streams the blob with a content-type', async () => {
    const { app } = appWithRuns();
    await app.ready();
    const res = await app.inject({ method: 'GET', url: '/api/reports/schedule-runs/run1/download' });
    expect(res.statusCode).toBe(200);
    expect(res.headers['content-type']).toContain('text/csv');
    expect(res.body).toContain('a,b');
    await app.close();
  });

  it('download 404 for a failed run with no object_key', async () => {
    const { app } = appWithRuns();
    await app.ready();
    expect((await app.inject({ method: 'GET', url: '/api/reports/schedule-runs/failed/download' })).statusCode).toBe(404);
    await app.close();
  });
});

it.each(['', '.csv', '.pdf'])('refuses oversized stored query output on /api/reports/r%s', async (suffix) => {
  const { runStoredQuery } = await import('@openldr/dashboards');
  const { buildReportingForTest } = await import('@openldr/bootstrap');
  const { resolveDesignTables } = await import('@openldr/report-designer');
  const render = vi.fn(async () => Buffer.from('%PDF'));
  const reporting = buildReportingForTest({
    reportDefs: { get: async () => ({ id: 'r', designId: 'd', primaryQueryId: 'q' }) as any, list: async () => [] },
    reportDesigns: { get: async () => ({ id: 'd', parameters: [], pages: [{ elements: [{ id: 't', dataSource: { queryId: 'q' } }] }] }) as any },
    runStoredQuery: (id, values) => runStoredQuery({
      customQueries: { get: async () => ({ connectorId: 'c', sql: 'select a from rows', params: [] }) as any },
      connectorDialect: async () => 'postgres' as const,
      runConnectorSql: async ({ rowCap }) => ({ columns: [], rows: Array.from({ length: rowCap! }, (_, a) => ({ a })) }),
    }, id, values),
    resolveDesignTables, renderReportDesignPdf: render,
  });
  const app = appWith(reporting);
  const res = await app.inject({ method: 'GET', url: `/api/reports/r${suffix}` });
  expect(res.statusCode).toBe(422);
  expect(res.headers['content-type']).toContain('application/json');
  expect(res.headers['content-disposition']).toBeUndefined();
  expect(res.json().error).toContain('1000');
  expect(res.json()).not.toHaveProperty('rows');
  expect(render).not.toHaveBeenCalled();
  await app.close();
});
