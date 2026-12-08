import type { Kysely } from 'kysely';
import { canonicalHash } from '@openldr/core';
import type { InternalSchema } from './schema/internal';
import type { ReferenceCapture } from './reference-capture';

// Structural mirror of @openldr/reporting ReportDef (db must not depend on reporting; custom-query-store precedent).
export interface ReportRecord {
  id: string;
  name: string;
  description: string;
  category: string;
  designId: string;
  primaryQueryId: string;
  summaryMetrics: unknown[] | null;
  chart: unknown | null;
  paramOptions: Record<string, string> | null;
  status: string;
}

function toRow(r: ReportRecord) {
  return {
    id: r.id, name: r.name, description: r.description, category: r.category,
    design_id: r.designId, primary_query_id: r.primaryQueryId,
    summary_metrics: r.summaryMetrics == null ? null : JSON.stringify(r.summaryMetrics),
    chart: r.chart == null ? null : JSON.stringify(r.chart),
    param_options: r.paramOptions == null ? null : JSON.stringify(r.paramOptions),
    status: r.status,
  };
}
function parse<T>(v: unknown): T | null { return v == null ? null : (typeof v === 'string' ? JSON.parse(v) : v) as T; }
function fromRow(r: Record<string, unknown>): ReportRecord {
  return {
    id: r.id as string, name: r.name as string, description: (r.description as string) ?? '',
    category: r.category as string, designId: r.design_id as string, primaryQueryId: r.primary_query_id as string,
    summaryMetrics: parse<unknown[]>(r.summary_metrics), chart: parse<unknown>(r.chart),
    paramOptions: parse<Record<string, string>>(r.param_options), status: r.status as string,
  };
}

export interface ReportStore {
  list(): Promise<ReportRecord[]>;
  get(id: string): Promise<ReportRecord | undefined>;
  create(r: ReportRecord): Promise<ReportRecord>;
  update(id: string, r: ReportRecord): Promise<ReportRecord>;
  /** Change only the status column, so an edit saved at the same time keeps its other fields. The
   *  row is locked while it is read and written, so `before` and `after` differ only in what this
   *  call changed. The same status again writes nothing. Undefined when no report has this id. */
  setStatus(id: string, status: string): Promise<{ before: ReportRecord; after: ReportRecord } | undefined>;
  remove(id: string): Promise<void>;
}

// Hash over the seed-relevant fields (NOT id) so the reference-change content hash is stable
// against jsonb key reordering (canonicalHash sorts keys) and matches what a lab consumes.
function hashOf(r: ReportRecord): string {
  return canonicalHash({
    name: r.name, description: r.description, category: r.category,
    designId: r.designId, primaryQueryId: r.primaryQueryId,
    summaryMetrics: r.summaryMetrics, chart: r.chart, paramOptions: r.paramOptions,
    status: r.status,
  });
}

export function createReportStore(db: Kysely<InternalSchema>, capture?: ReferenceCapture): ReportStore {
  const store: ReportStore = {
    async list() {
      const rows = await db.selectFrom('reports').selectAll().orderBy('name').execute();
      return rows.map((r) => fromRow(r as Record<string, unknown>));
    },
    async get(id) {
      const r = await db.selectFrom('reports').selectAll().where('id', '=', id).executeTakeFirst();
      return r ? fromRow(r as Record<string, unknown>) : undefined;
    },
    async create(r) {
      return db.transaction().execute(async (trx) => {
        const inserted = await trx.insertInto('reports').values(toRow(r) as never)
          .onConflict((oc) => oc.column('id').doNothing()).returningAll().executeTakeFirst();
        // Hash the row that ACTUALLY persists: on a losing ON CONFLICT DO NOTHING the existing row
        // wins, so the captured hash must reflect the stored/served body, not the rejected input.
        const persisted = inserted
          ? fromRow(inserted as Record<string, unknown>)
          : fromRow((await trx.selectFrom('reports').selectAll().where('id', '=', r.id).executeTakeFirst()) as Record<string, unknown>);
        if (capture) await capture.record(trx, 'report', r.id, 'upsert', hashOf(persisted));
        return persisted;
      });
    },
    async update(id, r) {
      return db.transaction().execute(async (trx) => {
        await trx.updateTable('reports').set({ ...toRow({ ...r, id }) } as never).where('id', '=', id).execute();
        // Hash the read-back (persisted) row, not the input, so the log never diverges from storage.
        const persisted = fromRow((await trx.selectFrom('reports').selectAll().where('id', '=', id).executeTakeFirst()) as Record<string, unknown>);
        if (capture) await capture.record(trx, 'report', id, 'upsert', hashOf(persisted));
        return persisted;
      });
    },
    async setStatus(id, status) {
      return db.transaction().execute(async (trx) => {
        const row = await trx.selectFrom('reports').selectAll().where('id', '=', id).forUpdate().executeTakeFirst();
        if (!row) return undefined;
        const before = fromRow(row as Record<string, unknown>);
        if (before.status === status) return { before, after: before };
        await trx.updateTable('reports').set({ status } as never).where('id', '=', id).execute();
        const after = fromRow((await trx.selectFrom('reports').selectAll().where('id', '=', id).executeTakeFirst()) as Record<string, unknown>);
        if (capture) await capture.record(trx, 'report', id, 'upsert', hashOf(after));
        return { before, after };
      });
    },
    async remove(id) {
      await db.transaction().execute(async (trx) => {
        await trx.deleteFrom('reports').where('id', '=', id).execute();
        if (capture) await capture.record(trx, 'report', id, 'delete', null);
      });
    },
  };
  return store;
}
