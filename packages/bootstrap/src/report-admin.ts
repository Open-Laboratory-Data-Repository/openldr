import { randomUUID } from 'node:crypto';
import { createCustomQueryStore, withAdvisoryLock } from '@openldr/db';
import { ReportDefSchema } from '@openldr/reporting';
import {
  ReportDesignSchema, findInvalidImageSources, findTransposedTotals, findUnsortedHeaderRows,
} from '@openldr/report-designer/pure';
import type { AppContext } from './index';
import type { AuditDetails } from './record-audit';

// The report library, report design and category writes that both the HTTP routes and the
// `openldr report-def` / `report-design` commands make. Each returns the status and body the
// route sends, and the audit row the caller records: the route with the request's actor, the CLI
// with its own. The capability is checked before these run (the route's preHandler, or
// command-meta.ts for a served command).

export interface ReportAdminResult {
  status: number;
  body: unknown;
  /** Set only when something changed: the row the caller records in the audit log. */
  audit?: AuditDetails;
}

const fail = (status: number, error: string, extra: Record<string, unknown> = {}): ReportAdminResult =>
  ({ status, body: { error, ...extra } });

/**
 * Runs `fn` while holding a lock on one report category. The CLI's report add and category remove
 * both take it, so a report cannot be added to a category in the moment it is being removed.
 */
export type CategoryLock = <T>(categoryId: string, fn: () => Promise<T>) => Promise<T>;

/** The category lock across processes: a Postgres advisory lock on the internal database. */
export function reportCategoryLock(cfg: Pick<AppContext['cfg'], 'INTERNAL_DATABASE_URL'>): CategoryLock {
  return (categoryId, fn) => withAdvisoryLock(cfg.INTERNAL_DATABASE_URL, `openldr.report-category.${categoryId}`, fn);
}

/** A new report id in the form Studio's New report sheet uses. */
export function newReportDefId(): string {
  return `r-${randomUUID()}`;
}

/** POST /api/report-defs: check the body, save it, and give back the stored report. */
export async function createReportDef(ctx: Pick<AppContext, 'reportDefs'>, body: unknown): Promise<ReportAdminResult> {
  const p = ReportDefSchema.safeParse(body);
  if (!p.success) return fail(400, p.error.message);
  const created = await ctx.reportDefs.create(p.data as never);
  return {
    status: 201, body: created,
    audit: { action: 'report-def.create', entityType: 'report-def', entityId: created.id, before: null, after: created },
  };
}

/**
 * Say which of a report's design, query and category this install does not have, or null when
 * all three are there. Studio only offers existing ones, so the route does not check this; the
 * CLI takes typed ids and checks before it saves.
 */
export async function missingReportDefReferences(
  ctx: Pick<AppContext, 'reportDesigns' | 'reportCategories' | 'internalDb'>,
  ref: { designId: string; primaryQueryId: string; category: string },
): Promise<string | null> {
  const missing: string[] = [];
  if (!(await ctx.reportDesigns.get(ref.designId))) missing.push(`design ${ref.designId}`);
  if (!(await createCustomQueryStore(ctx.internalDb).get(ref.primaryQueryId))) missing.push(`query ${ref.primaryQueryId}`);
  if (!(await ctx.reportCategories.list()).some((c) => c.id === ref.category)) missing.push(`category ${ref.category}`);
  return missing.length ? `not found: ${missing.join(', ')}` : null;
}

/**
 * Add a report from typed ids, as `openldr report-def add` does: check the design, query and
 * category exist, then save, both under the category lock.
 */
export async function addReportDefChecked(
  ctx: Pick<AppContext, 'reportDefs' | 'reportDesigns' | 'reportCategories' | 'internalDb'>,
  input: { name: string; description: string; category: string; designId: string; primaryQueryId: string; status: 'draft' | 'published' },
  lock: CategoryLock,
): Promise<ReportAdminResult> {
  return lock(input.category, async () => {
    const missing = await missingReportDefReferences(ctx, input);
    if (missing) return fail(400, missing);
    return createReportDef(ctx, { id: newReportDefId(), ...input });
  });
}

/**
 * Publish or unpublish a library report. Only the status column changes, so an edit someone saves
 * at the same time keeps its other fields. The same status again changes nothing and is not audited.
 */
export async function setReportDefStatus(
  ctx: Pick<AppContext, 'reportDefs'>, id: string, status: string,
): Promise<ReportAdminResult> {
  if (status !== 'draft' && status !== 'published') return fail(400, 'status must be draft or published');
  // The store reads `before` under the same row lock as the write, so another edit saved at the
  // same time is never shown as part of this change.
  const changed = await ctx.reportDefs.setStatus(id, status);
  if (!changed) return fail(404, 'not found');
  const { before, after } = changed;
  if (before.status === after.status) return { status: 200, body: after };
  return {
    status: 200, body: after,
    audit: { action: 'report-def.update', entityType: 'report-def', entityId: id, before, after },
  };
}

/**
 * The checks a design must pass before it is saved: the schema, then a sorted header row, no
 * total on a transposed table, and valid image sources. They run on save, not in the schema,
 * because stored designs are read through the same schema and must stay openable. Returns the
 * refusal, or the parsed design.
 */
export function checkReportDesign(body: unknown):
  | { ok: false; result: ReportAdminResult }
  | { ok: true; design: ReturnType<typeof ReportDesignSchema.parse> } {
  const p = ReportDesignSchema.safeParse(body);
  if (!p.success) return { ok: false, result: fail(400, p.error.message) };
  // A table that lifts its first data row into the header prints whatever row the query happened
  // to return first unless `sortBy` says which row that is.
  const unsorted = findUnsortedHeaderRows(p.data);
  if (unsorted.length > 0) {
    return { ok: false, result: fail(400, `a header row needs sortBy: ${unsorted.map((u) => u.elementId).join(', ')}`, { unsortedHeaderRows: unsorted }) };
  }
  // Summing across a transposed table adds organisms together.
  const transposedTotals = findTransposedTotals(p.data);
  if (transposedTotals.length > 0) {
    return { ok: false, result: fail(400, `a transposed table cannot total: ${transposedTotals.map((u) => u.elementId).join(', ')}`, { transposedTotals }) };
  }
  // Name the offending elements in the string: Studio shows only `body.error` in its toast.
  const invalidImages = findInvalidImageSources(p.data);
  if (invalidImages.length > 0) {
    return { ok: false, result: fail(400, `invalid image source: ${invalidImages.map((i) => `${i.elementId} (${i.reason})`).join(', ')}`, { invalidImages }) };
  }
  return { ok: true, design: p.data };
}

/** POST /api/report-designs: run the save checks, then store the design. The store saves it as a draft. */
export async function createReportDesign(ctx: Pick<AppContext, 'reportDesigns'>, body: unknown): Promise<ReportAdminResult> {
  const checked = checkReportDesign(body);
  if (!checked.ok) return checked.result;
  const created = await ctx.reportDesigns.create(checked.design);
  return {
    status: 201, body: created,
    audit: { action: 'report-design.create', entityType: 'report-design', entityId: created.id, before: null, after: created },
  };
}

/**
 * Copy a design under a new id as a draft, the way Studio's Duplicate does. The copy goes
 * through the same save checks as any new design.
 */
export async function copyReportDesign(
  ctx: Pick<AppContext, 'reportDesigns'>, id: string, name?: string,
): Promise<ReportAdminResult> {
  const source = await ctx.reportDesigns.get(id);
  if (!source) return fail(404, 'not found');
  const copy = {
    ...structuredClone(source),
    id: `rt-${randomUUID()}`,
    name: name?.trim() || `Copy of ${source.name}`,
    status: 'draft' as const,
  };
  return createReportDesign(ctx, copy);
}

class CategoryRefused extends Error {
  constructor(readonly status: number, message: string) { super(message); }
}

/** Add one category at the end of the list. Other changes saved at the same time are kept. */
export async function addReportCategory(
  ctx: Pick<AppContext, 'reportCategories'>, id: string, label: string, actor: string | null = null,
): Promise<ReportAdminResult> {
  const cid = id.trim();
  const clabel = label.trim();
  if (!cid || !clabel) return fail(400, 'a category needs an id and a label');
  try {
    const { before, after } = await ctx.reportCategories.change((list) => {
      if (list.some((c) => c.id === cid)) throw new CategoryRefused(409, `category ${cid} already exists`);
      const order = list.reduce((max, c) => Math.max(max, c.order), -1) + 1;
      return [...list, { id: cid, label: clabel, order }];
    }, actor);
    return {
      status: 200, body: after,
      audit: { action: 'report-category.update', entityType: 'report-category', entityId: 'global', before: { categories: before }, after: { categories: after } },
    };
  } catch (err) {
    if (err instanceof CategoryRefused) return fail(err.status, err.message);
    throw err;
  }
}

/**
 * Remove one category. Refused while a library report still uses it, because that report would
 * fall under Uncategorized on the Reports page. The check and the write run under the category
 * lock that report add takes. Other changes to the list saved at the same time are kept. Studio's
 * whole-list PUT does not take the lock.
 */
export async function removeReportCategory(
  ctx: Pick<AppContext, 'reportCategories' | 'reportDefs'>, id: string, actor: string | null, lock: CategoryLock,
): Promise<ReportAdminResult> {
  return lock(id, async () => {
    const users = (await ctx.reportDefs.list()).filter((r) => r.category === id);
    if (users.length > 0) {
      return fail(409, `category ${id} is used by ${users.length} report(s): ${users.map((r) => r.id).join(', ')}`);
    }
    try {
      const { before, after } = await ctx.reportCategories.change((list) => {
        if (!list.some((c) => c.id === id)) throw new CategoryRefused(404, `category ${id} not found`);
        return list.filter((c) => c.id !== id);
      }, actor);
      return {
        status: 200, body: after,
        audit: { action: 'report-category.update', entityType: 'report-category', entityId: 'global', before: { categories: before }, after: { categories: after } },
      };
    } catch (err) {
      if (err instanceof CategoryRefused) return fail(err.status, err.message);
      throw err;
    }
  });
}
