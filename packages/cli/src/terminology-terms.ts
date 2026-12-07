// `openldr terminology term add | set | import` and `openldr terminology valueset import`: the CLI
// doors to the Terminology page's term and value set writes. The system lookup, the input schema,
// the import rows' default status, the value set file import and the audit entries are the ones the
// routes use (bootstrap terminology-writes.ts).
import { createReadStream, readFileSync } from 'node:fs';
import { loadConfig } from '@openldr/config';
import {
  createTerminologyContext, importValueSetFile, recordAuditEvent, resolveCodingSystem, shapeTermRows, termCreateAudit,
  termImportAudit, termInputSchema, termUpdateAudit, TERM_STATUSES, ValueSetExistsError, valueSetImportAudit,
} from '@openldr/bootstrap';
import { isFhirValueSetCatalog } from '@openldr/db';
import { parseTerminologyTermsStream } from '@openldr/terminology';
import { cliActor } from './cli-actor';
import { redactError } from './redact-error';

function emit(json: boolean, payload: unknown, human: string): void {
  process.stdout.write(json ? JSON.stringify(payload, null, 2) + '\n' : human + '\n');
}

export interface TermAddOpts {
  display: string;
  status?: string;
  shortName?: string;
  class?: string;
  unit?: string;
  replacedBy?: string;
  json: boolean;
}

/** Adds a term only when the system does not hold the code yet. It never overwrites one: changing a
 *  term is `term set`. <system> is the coding system's id or its canonical url. */
export async function runTermAdd(system: string, code: string, opts: TermAddOpts): Promise<number> {
  const parsed = termInputSchema.safeParse({
    code, display: opts.display, status: (opts.status ?? 'ACTIVE').toUpperCase(),
    shortName: opts.shortName ?? null, class: opts.class ?? null, unit: opts.unit ?? null, replacedBy: opts.replacedBy ?? null,
  });
  if (!parsed.success) {
    process.stderr.write(`terminology term add refused: ${parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ')}\n`);
    return 1;
  }
  const ctx = await createTerminologyContext(loadConfig());
  try {
    const { url } = await resolveCodingSystem(ctx.admin, system);
    const d = parsed.data;
    const created = await ctx.admin.terms.createIfAbsent({
      system: url, code: d.code, display: d.display, status: d.status,
      shortName: d.shortName ?? null, class: d.class ?? null, unit: d.unit ?? null, replacedBy: d.replacedBy ?? null, metadata: null,
    });
    if (!created) {
      process.stderr.write(`terminology term add refused: ${url}|${code} is already here. Change it with "openldr terminology term set".\n`);
      return 1;
    }
    await recordAuditEvent(ctx, cliActor(), termCreateAudit(url, created));
    emit(opts.json, created, `added term ${url}|${created.code} (${created.display})`);
    return 0;
  } catch (err) {
    process.stderr.write(`terminology term add failed: ${redactError(err)}\n`);
    return 1;
  } finally {
    await ctx.close();
  }
}

export interface TermSetOpts {
  display?: string;
  status?: string;
  shortName?: string;
  class?: string;
  unit?: string;
  replacedBy?: string;
  force?: boolean;
  json: boolean;
}

/** Changes only the fields given, in one locked write, so a field left out or changed meanwhile by
 *  someone else stays. `none` clears an optional field. It changes stored data, so it needs --force. */
export async function runTermSet(system: string, code: string, opts: TermSetOpts): Promise<number> {
  const refuse = (msg: string): number => { process.stderr.write(`terminology term set refused: ${msg}\n`); return 1; };
  const fields: Record<string, string | null> = {};
  if (opts.display !== undefined) {
    if (!opts.display.trim()) return refuse('--display needs a name');
    fields.display = opts.display;
  }
  if (opts.status !== undefined) {
    const status = opts.status.toUpperCase();
    if (!(TERM_STATUSES as readonly string[]).includes(status)) return refuse(`--status must be ${TERM_STATUSES.slice(0, -1).join(', ')} or ${TERM_STATUSES.at(-1)}`);
    fields.status = status;
  }
  for (const key of ['shortName', 'class', 'unit', 'replacedBy'] as const) {
    const v = opts[key];
    if (v !== undefined) fields[key] = v.trim().toLowerCase() === 'none' ? null : v;
  }
  if (Object.keys(fields).length === 0) return refuse('give at least one of --display, --status, --short-name, --class, --unit or --replaced-by');
  if (!opts.force) return refuse('it changes a stored term. Run it again with --force.');
  const ctx = await createTerminologyContext(loadConfig());
  try {
    const { url } = await resolveCodingSystem(ctx.admin, system);
    const updated = await ctx.admin.terms.patch(url, code, fields as never);
    await recordAuditEvent(ctx, cliActor(), termUpdateAudit(url, code, updated));
    emit(opts.json, updated, `changed term ${url}|${code}`);
    return 0;
  } catch (err) {
    process.stderr.write(`terminology term set failed: ${redactError(err)}\n`);
    return 1;
  } finally {
    await ctx.close();
  }
}

/** Imports terms from a file the Terminology page's import reads (CSV, or the LOINC, SNOMED and
 *  RxNorm layouts it knows). A row adds a term or replaces the term with its code, so it needs --force.
 *  The file is read as a stream and sent in one call, as the route does. */
export async function runTermImport(system: string, path: string, opts: { force?: boolean; json: boolean }): Promise<number> {
  if (!opts.force) {
    process.stderr.write('terminology term import refused: an import adds terms and replaces the ones it names. Run it again with --force.\n');
    return 1;
  }
  const ctx = await createTerminologyContext(loadConfig());
  try {
    const sys = await resolveCodingSystem(ctx.admin, system);
    const rows = await parseTerminologyTermsStream(createReadStream(path), sys.url, sys.systemCode);
    const result = await ctx.admin.terms.importRows(shapeTermRows(rows));
    await recordAuditEvent(ctx, cliActor(), termImportAudit(sys.url, system, result));
    emit(opts.json, result, `imported ${result.imported} terms into ${sys.url}`);
    return 0;
  } catch (err) {
    process.stderr.write(`terminology term import failed: ${redactError(err)}\n`);
    return 1;
  } finally {
    await ctx.close();
  }
}

/** Imports a FHIR ValueSet, or a catalog of them, into the value sets the Terminology page lists.
 *  A single value set needs --force, as it replaces one with the same url. A catalog skips the ones
 *  already here and needs none. */
export async function runValueSetImport(path: string, opts: { publisher?: string; force?: boolean; json: boolean }): Promise<number> {
  const refuse = (msg: string): number => { process.stderr.write(`terminology valueset import refused: ${msg}\n`); return 1; };
  let resource: unknown;
  try { resource = JSON.parse(readFileSync(path, 'utf8')); } catch { return refuse(`${path} is not a JSON file`); }
  // A single value set replaces the one with the same url inside the store's own write, so a check
  // here could go stale. Every single import needs --force. A catalog only skips existing sets.
  if (!isFhirValueSetCatalog(resource) && !opts.force) {
    return refuse('a value set replaces the one with the same url, if there is one. Run it again with --force.');
  }
  const ctx = await createTerminologyContext(loadConfig());
  try {
    let out;
    try {
      out = await importValueSetFile(ctx.admin, resource, { replace: !!opts.force, ...(opts.publisher ? { publisherId: opts.publisher } : {}) });
    } catch (err) {
      if (err instanceof ValueSetExistsError) return refuse(`${err.message}. Run it again with --force to replace it.`);
      throw err;
    }
    await recordAuditEvent(ctx, cliActor(), valueSetImportAudit(out));
    if (out.kind === 'catalog') emit(opts.json, out.result, `imported ${out.result.imported} value sets, skipped ${out.result.skipped} already here`);
    else emit(opts.json, out.saved, `${out.replaced ? 'replaced' : 'imported'} value set ${out.saved.id} (${out.saved.url})`);
    return 0;
  } catch (err) {
    process.stderr.write(`terminology valueset import failed: ${redactError(err)}\n`);
    return 1;
  } finally {
    await ctx.close();
  }
}
