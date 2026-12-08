import {
  addReportCategory, copyReportDesign, createAppContext, createReportDef, missingReportDefReferences, newReportDefId,
  recordAuditEvent, removeReportCategory, setReportDefStatus, type ReportAdminResult,
} from '@openldr/bootstrap';
import { loadConfig } from '@openldr/config';
import { callerName, cliNamedActor } from './cli-actor';

// `openldr report-def add, set-status, categories` and `openldr report-design copy`: the Reports
// page and Report Designer actions from the command line. Each write calls the same
// @openldr/bootstrap function as its route or Studio action (report-admin.ts), so the checks, the
// stored row and the audit row match. The capability is checked by the server for a served run
// (command-meta.ts); a local run is the operator on the box.

type AppCtx = Awaited<ReturnType<typeof createAppContext>>;
type Report = { id: string; name: string; category: string; status: string };
type Category = { id: string; label: string; order: number };

const refuse = (command: string, msg: string): number => { process.stderr.write(`${command} refused: ${msg}\n`); return 1; };

/** Open the app, run one shared function, record its audit row, and print the result or refusal. */
async function runAdmin(
  command: string,
  opts: { json: boolean },
  run: (ctx: AppCtx) => Promise<ReportAdminResult>,
  done: (body: unknown) => string,
): Promise<number> {
  const ctx = await createAppContext(loadConfig());
  try {
    const r = await run(ctx);
    if (r.audit) await recordAuditEvent(ctx, cliNamedActor(), r.audit);
    if (r.status >= 300) {
      const error = (r.body as { error?: unknown } | null)?.error;
      return refuse(command, typeof error === 'string' ? error : `status ${r.status}`);
    }
    if (opts.json) process.stdout.write(JSON.stringify(r.body ?? {}, null, 2) + '\n');
    else process.stdout.write(done(r.body) + '\n');
    return 0;
  } finally {
    await ctx.close();
  }
}

/**
 * Add a report to the library, as the New report sheet does. The design, query and category must
 * exist on this install. Published at once, as in Studio, unless --draft.
 */
export async function runReportDefAdd(opts: {
  name: string; design: string; query: string; category: string; description?: string; draft: boolean; json: boolean;
}): Promise<number> {
  const name = opts.name.trim();
  if (!name) return refuse('report-def add', '--name is empty');
  return runAdmin('report-def add', opts, async (ctx) => {
    const missing = await missingReportDefReferences(ctx, { designId: opts.design, primaryQueryId: opts.query, category: opts.category });
    if (missing) return { status: 400, body: { error: missing } };
    return createReportDef(ctx, {
      id: newReportDefId(), name, description: (opts.description ?? '').trim(), category: opts.category,
      designId: opts.design, primaryQueryId: opts.query, status: opts.draft ? 'draft' : 'published',
    });
  }, (b) => { const r = b as Report; return `added ${r.id} (${r.name}), ${r.status}`; });
}

/** Publish or unpublish a library report. Only its status changes. */
export async function runReportDefSetStatus(id: string, status: string, opts: { json: boolean }): Promise<number> {
  return runAdmin('report-def set-status', opts, (ctx) => setReportDefStatus(ctx, id, status),
    (b) => `${id} is ${(b as Report).status}`);
}

/** Copy a design as a draft under a new id, as the designer's Duplicate does. */
export async function runReportDesignCopy(id: string, opts: { name?: string; json: boolean }): Promise<number> {
  return runAdmin('report-design copy', opts, (ctx) => copyReportDesign(ctx, id, opts.name),
    (b) => { const d = b as { id: string; name: string }; return `copied ${id} to ${d.id} (${d.name}), draft`; });
}

const categoryLines = (list: Category[]): string =>
  list.length ? [...list].sort((a, b) => a.order - b.order).map((c) => `${c.id}\t${c.label}`).join('\n') : '(no categories)';

/** The report categories, in the order the Reports page groups them. */
export async function runReportCategoriesList(opts: { json: boolean }): Promise<number> {
  const ctx = await createAppContext(loadConfig());
  try {
    const list = await ctx.reportCategories.list();
    process.stdout.write((opts.json ? JSON.stringify(list, null, 2) : categoryLines(list)) + '\n');
    return 0;
  } finally {
    await ctx.close();
  }
}

/** Add a category at the end of the list. */
export async function runReportCategoriesAdd(id: string, label: string, opts: { json: boolean }): Promise<number> {
  return runAdmin('report-def categories add', opts, (ctx) => addReportCategory(ctx, id, label, callerName()),
    () => `added category ${id.trim()}`);
}

/** Remove a category. Refuses without --force, and while a report uses it. */
export async function runReportCategoriesRemove(id: string, opts: { force: boolean; json: boolean }): Promise<number> {
  if (!opts.force) return refuse('report-def categories remove', `this removes category ${id}; re-run with --force`);
  return runAdmin('report-def categories remove', opts, (ctx) => removeReportCategory(ctx, id, callerName()),
    () => `removed category ${id}`);
}
