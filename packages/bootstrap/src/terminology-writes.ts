// Term and value set writes that the Terminology routes and `openldr terminology term ...` /
// `openldr terminology valueset import` share: the system lookup, the input schema, the audit entries,
// the import rows' default status, and the value set file import.
import { z } from 'zod';
import { isFhirValueSetCatalog, type Term, type TerminologyAdminStore } from '@openldr/db';
import type { AuditDetails } from './record-audit';

export const TERM_STATUSES = ['ACTIVE', 'DRAFT', 'DEPRECATED', 'DISABLED'] as const;

/** The body of a whole term, as the Terminology page sends it. */
export const termInputSchema = z.object({
  code: z.string().min(1), display: z.string().min(1),
  status: z.enum(TERM_STATUSES),
  shortName: z.string().nullish(), class: z.string().nullish(), unit: z.string().nullish(),
  replacedBy: z.string().nullish(), metadata: z.record(z.unknown()).nullish(),
});

/**
 * A coding system by its id (`cs-url-LOINC`) or its canonical url (`http://loinc.org`). The
 * Terminology page lists systems by id, while a form field's Codes binding names the url, so both are
 * accepted. A system with no url cannot hold terms here, so it is refused as not found.
 */
export async function resolveCodingSystem(
  admin: Pick<TerminologyAdminStore, 'codingSystems'>, idOrUrl: string,
): Promise<{ url: string; systemCode: string }> {
  const sys = (await admin.codingSystems.list()).find((s) => s.id === idOrUrl || s.url === idOrUrl);
  if (!sys || !sys.url) {
    throw Object.assign(
      new Error(`coding system has no url: ${idOrUrl}. Open Edit on the code system and save it; a blank Canonical URL fills in by itself.`),
      { name: 'TerminologyAdminError', kind: 'not-found' as const },
    );
  }
  return { url: sys.url, systemCode: sys.systemCode };
}

export function termCreateAudit(systemUrl: string, term: Term): AuditDetails {
  return { action: 'term.create', entityType: 'term', entityId: term.code, before: null, after: term, metadata: { system: systemUrl } };
}

export function termUpdateAudit(systemUrl: string, code: string, term: Term): AuditDetails {
  return { action: 'term.update', entityType: 'term', entityId: code, before: null, after: term, metadata: { system: systemUrl } };
}

export function termImportAudit(systemUrl: string, systemId: string, result: { imported: number }): AuditDetails {
  return { action: 'term.import', entityType: 'term', entityId: systemUrl, before: null, after: null, metadata: { systemId, result } };
}

type ImportRow = Parameters<TerminologyAdminStore['terms']['importRows']>[0][number];

/** A parsed import row with no status is ACTIVE. The whole list goes to one importRows call, which
 *  batches inside and signals sync once per system. */
export function shapeTermRows(rows: (Omit<ImportRow, 'status'> & { status?: string | null })[]): ImportRow[] {
  return rows.map((r) => ({ ...r, status: r.status ?? 'ACTIVE' }));
}

export class ValueSetExistsError extends Error {
  constructor(readonly url: string) {
    super(`a value set with url ${url} is already here`);
    this.name = 'ValueSetExistsError';
  }
}

export type ValueSetFileResult =
  | { kind: 'catalog'; result: Awaited<ReturnType<TerminologyAdminStore['valueSets']['importFhirCatalog']>> }
  | { kind: 'single'; saved: Awaited<ReturnType<TerminologyAdminStore['valueSets']['importFhir']>>; replaced: boolean };

/**
 * Import a FHIR value set file into the value set table the Terminology page lists. A catalog
 * (`{ valueSets: [...] }`) skips each value set already here. A single ValueSet with a url already
 * here replaces it (an immutable one is refused by the store), so that needs `replace: true`. The
 * route passes it, as it always has; the CLI passes it only with --force.
 */
export async function importValueSetFile(
  admin: Pick<TerminologyAdminStore, 'valueSets'>, resource: unknown, opts: { publisherId?: string; replace?: boolean },
): Promise<ValueSetFileResult> {
  const valueSets = admin.valueSets;
  if (isFhirValueSetCatalog(resource)) {
    return { kind: 'catalog', result: await valueSets.importFhirCatalog(resource) };
  }
  const url = typeof (resource as { url?: unknown } | null)?.url === 'string' ? (resource as { url: string }).url.trim() : '';
  const held = url ? await valueSets.getByUrl(url) : null;
  if (held && !opts.replace) throw new ValueSetExistsError(url);
  const saved = await valueSets.importFhir(resource, opts.publisherId ? { publisherId: opts.publisherId } : undefined);
  return { kind: 'single', saved, replaced: held !== null };
}

/** The audit entry for a value set file import: the catalog's counts, or the one value set. */
export function valueSetImportAudit(out: ValueSetFileResult): AuditDetails {
  return out.kind === 'catalog'
    ? { action: 'value_set.import', entityType: 'value_set', entityId: 'catalog', before: null, after: null, metadata: { imported: out.result.imported, skipped: out.result.skipped } }
    : { action: 'value_set.import', entityType: 'value_set', entityId: out.saved.id, before: null, after: null, metadata: { id: out.saved.id, url: out.saved.url } };
}
