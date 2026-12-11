// `openldr dashboards list`, `dashboards export` and `dashboards import`. List gives the ids that
// `dashboards share` and `dashboards export` take. Export and import read and write the same JSON
// file as the dashboard page's Export and Import (@openldr/dashboards transfer.ts), and import saves
// through the same createDashboard the create route calls.
import { randomUUID } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { loadConfig } from '@openldr/config';
import { createAppContext, createDashboard, recordAuditEvent } from '@openldr/bootstrap';
import { DashboardSchema, dashboardFileProblem, exportDashboard, importDashboard, type Dashboard } from '@openldr/dashboards';
import { cliActor } from './cli-actor';
import { redactError } from './redact-error';
import { servedCaller } from './served-caller';

type AppCtx = Awaited<ReturnType<typeof createAppContext>>;
type Caller = Awaited<ReturnType<typeof servedCaller>>;

const refOf = (d: Dashboard) => ({ id: d.id, ownerId: d.ownerId ?? null });

/** The dashboards the caller may see, as GET /api/dashboards lists them. A local run sees all. */
async function visibleTo(ctx: AppCtx, caller: Caller): Promise<Dashboard[]> {
  const all = await ctx.dashboards.store.list();
  if (caller === 'local') return all;
  if (!caller) return [];
  const shown = new Set((await ctx.dashboardAccess.visible(caller, all.map(refOf))).map((d) => d.id));
  return all.filter((d) => shown.has(d.id));
}

export async function runDashboardsList(opts: { json: boolean }): Promise<number> {
  const ctx = await createAppContext(loadConfig());
  try {
    const list = await visibleTo(ctx, await servedCaller(ctx));
    const rows = list.map((d) => ({ id: d.id, name: d.name, isDefault: d.isDefault, ownerId: d.ownerId ?? null, widgets: d.widgets.length }));
    if (opts.json) process.stdout.write(JSON.stringify(rows, null, 2) + '\n');
    else if (rows.length === 0) process.stdout.write('(no dashboards)\n');
    else {
      const width = Math.max(...rows.map((r) => r.id.length));
      const lines = rows.map((r) => `${r.id.padEnd(width)}  ${r.name}${r.isDefault ? ' (default)' : ''}  ${r.widgets} ${r.widgets === 1 ? 'widget' : 'widgets'}`);
      process.stdout.write(lines.join('\n') + '\n');
    }
    return 0;
  } finally {
    await ctx.close();
  }
}

export async function runDashboardsExport(id: string, opts: { out: string; json: boolean }): Promise<number> {
  const ctx = await createAppContext(loadConfig());
  try {
    const caller = await servedCaller(ctx);
    const d = await ctx.dashboards.store.get(id);
    // A dashboard the caller may not see is missing to them, as on every dashboard route.
    const seen = d && (caller === 'local' || (caller !== null && (await ctx.dashboardAccess.maySee(caller, refOf(d)))));
    if (!d || !seen) {
      process.stderr.write(`dashboards export refused: no dashboard with id ${id}\n`);
      return 1;
    }
    writeFileSync(opts.out, exportDashboard(d) + '\n', 'utf8');
    if (opts.json) process.stdout.write(JSON.stringify({ out: opts.out, id: d.id, name: d.name }) + '\n');
    else process.stdout.write(`exported "${d.name}" to ${opts.out}\n`);
    return 0;
  } finally {
    await ctx.close();
  }
}

export async function runDashboardsImport(file: string, opts: { json: boolean }): Promise<number> {
  const refuse = (msg: string): number => { process.stderr.write(`dashboards import refused: ${msg}\n`); return 1; };
  let raw: unknown;
  try {
    raw = JSON.parse(readFileSync(file, 'utf8'));
  } catch (err) {
    return refuse(err instanceof SyntaxError ? `${file} is not valid JSON` : `cannot read ${file}: ${redactError(err)}`);
  }
  const problem = dashboardFileProblem(raw);
  if (problem) return refuse(`${file} is not a dashboard export: ${problem}`);

  const ctx = await createAppContext(loadConfig());
  try {
    const caller = await servedCaller(ctx);
    if (caller === null) return refuse('the signed-in account was not found');
    // A new dashboard with a fresh id and a name no dashboard the caller sees has, as Import does in
    // Studio. The caller owns it, as the create route sets it; a local run owns none.
    const names = (await visibleTo(ctx, caller)).map((d) => d.name);
    const shaped = { ...importDashboard(raw, names, randomUUID), ownerId: caller === 'local' ? null : caller.id };
    const parsed = DashboardSchema.safeParse(shaped);
    if (!parsed.success) {
      const issue = parsed.error.issues[0];
      return refuse(`${file} is not a dashboard file: ${issue?.path.join('.') || 'file'}: ${issue?.message ?? 'invalid'}`);
    }
    const out = await createDashboard({
      store: ctx.dashboards.store,
      rawSqlEnabled: () => ctx.featureFlags.get('dashboard.raw_sql'),
      mayChartDatasets: caller === 'local' || caller.capabilities.includes('query.run'),
    }, parsed.data);
    if (!out.ok) return refuse(out.error);
    await recordAuditEvent(ctx, cliActor(), { action: 'dashboard.create', entityType: 'dashboard', entityId: out.dashboard.id, before: null, after: out.dashboard });
    if (opts.json) process.stdout.write(JSON.stringify({ id: out.dashboard.id, name: out.dashboard.name }) + '\n');
    else process.stdout.write(`imported "${out.dashboard.name}" as ${out.dashboard.id}\n`);
    return 0;
  } finally {
    await ctx.close();
  }
}
