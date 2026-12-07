// Adding and changing one facility: the code behind POST and PUT /api/facilities and the CLI's
// `facilities add` and `facilities set`. It moved here from apps/server/src/facilities-routes.ts so
// both doors run the same checks, the same projection and the same queued work. Each caller writes
// its own audit entry with `facilityWriteAudit`.
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { validateAnswers } from '@openldr/forms';
import { idFor } from '@openldr/terminology';
import {
  splitFacilityAnswers, CORE_FACILITY_KEYS, resolveFacilityRegisterForImport,
  type FacilityRecord, type FacilityRegisterSourceStore, type FacilityPatch,
} from '@openldr/db';
import { CONTROLLED_FIELDS, resolveControlledFields } from './facility-controlled-fields';
import { projectRegistryRows } from './facility-reconcile';
import type { AppContext } from './index';

/** What a client sends: form answers keyed by field id, and the form they came from. Never an id:
 *  the server derives it. */
export const facilitySubmitSchema = z.object({
  answers: z.record(z.unknown()),
  formSchemaId: z.string().nullish(),
  formVersion: z.number().nullish(),
});
export type FacilitySubmit = z.infer<typeof facilitySubmitSchema>;

export type FacilityWriteCtx = Pick<AppContext, 'facilityRegistry' | 'forms' | 'facilityJobs' | 'internalDb' | 'logger'> & {
  terminology: Pick<AppContext['terminology'], 'admin'>;
};

export interface FacilityWriteDeps {
  ctx: FacilityWriteCtx;
  registerSources: Pick<FacilityRegisterSourceStore, 'getByUrl'>;
  /** Recorded on any job the write queues. */
  requestedBy?: string | null;
}

export type FacilityWriteOutcome =
  | { ok: true; before: FacilityRecord | null; facility: FacilityRecord; projection: 'ok' | 'queued-for-retry' }
  | { ok: false; status: 400 | 404 | 409; error: string };

type Refusal = Extract<FacilityWriteOutcome, { ok: false }>;
const refuse = (status: Refusal['status'], error: string): Refusal => ({ ok: false, status, error });

export type FacilityFormField = { id: string; apiProperty?: string | null; fieldType?: string; label?: string };
type ResolvedForm = { fields: FacilityFormField[]; targetPages: unknown; schema: unknown };

/** The form a submission names. An empty field list means it could not be resolved, and callers
 *  refuse to write rather than treat every answer as an extra. */
export async function resolveFacilityForm(ctx: Pick<FacilityWriteCtx, 'forms'>, formSchemaId: string | null | undefined): Promise<ResolvedForm> {
  if (!formSchemaId) return { fields: [], targetPages: null, schema: null };
  const def = await ctx.forms.get(formSchemaId);
  if (!def) return { fields: [], targetPages: null, schema: null };
  const schema = def.schema as { fields?: FacilityFormField[] } | undefined;
  return { fields: schema?.fields ?? [], targetPages: def.targetPages ?? null, schema: schema ?? null };
}

/** The form must declare the facilities page as its target, and map at least one field onto a
 *  facility column. A Patient form that happens to share a key like `name` passes neither. */
function formRefusal(form: ResolvedForm): Refusal | undefined {
  if (form.fields.length === 0) return refuse(400, 'the submitted form could not be resolved');
  if (!targetsFacilitiesPage(form.targetPages)) {
    return refuse(400, 'the submitted form does not target the facility registry (targetPages must include "facilities")');
  }
  if (!form.fields.some((f) => CORE_FACILITY_KEYS.has(f.apiProperty ?? ''))) return refuse(400, 'the submitted form has no facility fields');
  return undefined;
}

function targetsFacilitiesPage(targetPages: unknown): boolean {
  let arr = targetPages;
  if (typeof targetPages === 'string') {
    try { arr = JSON.parse(targetPages); } catch { arr = undefined; }
  }
  return Array.isArray(arr) && arr.includes('facilities');
}

/** Core columns the answers blanked on purpose: the form maps the column, the answer is present,
 *  and the splitter dropped it as empty. */
function clearedCoreKeys(fields: FacilityFormField[], answers: Record<string, unknown>, record: Record<string, unknown>): Set<string> {
  const cleared = new Set<string>();
  for (const field of fields) {
    const key = field.apiProperty ?? '';
    if (!CORE_FACILITY_KEYS.has(key)) continue;
    if (!Object.hasOwn(answers, field.id)) continue;
    if (key in record) continue;
    cleared.add(key);
  }
  return cleared;
}

/** The `extras` keys a form's fields own, answered or not. A non-core field owns
 *  `apiProperty || id`, the key `splitFacilityAnswers` writes it under. */
function mappedExtrasKeys(fields: FacilityFormField[]): Set<string> {
  const keys = new Set<string>();
  for (const field of fields) {
    const key = field.apiProperty ?? '';
    if (CORE_FACILITY_KEYS.has(key)) continue;
    keys.add(key || field.id);
  }
  return keys;
}

/** A database error an operator's input can cause, as a refusal. Anything else is thrown on. */
export function facilityDbRefusal(err: unknown): Refusal {
  const code = typeof err === 'object' && err !== null ? (err as { code?: unknown }).code : undefined;
  if (code === '23505') return refuse(409, 'a facility with that local code (or national code) already exists');
  if (code === '23514') return refuse(400, 'a facility must have a local code or a national code');
  throw err;
}

/** A name that is present but not text is a type error, not a missing name. */
function nameTypeRefusal(name: unknown): Refusal | undefined {
  return name !== undefined && typeof name !== 'string' ? refuse(400, 'name must be text') : undefined;
}

/** Core columns whose answer differs from what is stored. Blank and null count as the same. */
function changedCoreKeys(record: Partial<FacilityRecord>, before: FacilityRecord): Set<string> {
  const norm = (v: unknown) => (v === null || v === undefined || v === '' ? null : v);
  const stored = before as unknown as Record<string, unknown>;
  const changed = new Set<string>();
  for (const [key, value] of Object.entries(record)) {
    if (!CORE_FACILITY_KEYS.has(key) || value === undefined) continue;
    if (norm(value) !== norm(stored[key])) changed.add(key);
  }
  return changed;
}

/** Required fields the answers leave empty. `fieldIds` null checks the whole form (an add); a set
 *  checks only those fields, so a facility with an old gap stays editable. */
function requiredRefusal(formSchema: unknown, answers: Record<string, unknown>, fieldIds: Set<string> | null): Refusal | undefined {
  const errors = validateAnswers(formSchema as never, answers as never)
    .filter((e) => e.reason === 'required')
    .filter((e) => fieldIds === null || fieldIds.has(e.fieldId));
  if (errors.length === 0) return undefined;
  return refuse(400, `${errors.map((e) => e.label).join(', ')} ${errors.length === 1 ? 'is' : 'are'} required`);
}

/** The register gate, phrased for one facility rather than for a file import. */
async function registerRefusal(deps: FacilityWriteDeps, system: string): Promise<Refusal | undefined> {
  const gate = await resolveFacilityRegisterForImport(deps.registerSources, system);
  if (gate.ok) return undefined;
  return refuse(400, gate.reason === 'unknown-register'
    ? `"${system}" is not a known facility register on this install. Add it under Facilities → Import facilities before assigning a facility to it.`
    : `"${system}" names a facility register that has been deactivated; a facility cannot be assigned to it.`);
}

/** A level, status or country must already be a canonical code. A value set not seeded on this
 *  install is not checked. With `before`, only values this write changed are checked. */
async function controlledRefusal(ctx: FacilityWriteCtx, record: Partial<FacilityRecord>, before?: FacilityRecord): Promise<Refusal | undefined> {
  const changed = before ? changedCoreKeys(record, before) : null;
  const named = CONTROLLED_FIELDS.filter(
    (field) => typeof record[field] === 'string' && (record[field] as string).length > 0 && (changed === null || changed.has(field)),
  );
  if (named.length === 0) return undefined;
  const nationalSystem = typeof record.facilitySystem === 'string' ? record.facilitySystem : '';
  const res = await resolveControlledFields(ctx.terminology.admin, nationalSystem, [record as FacilityRecord]);
  const bad = named.find((field) => res.mapped[field].size > 0 || res.unmapped[field].length > 0);
  return bad ? refuse(400, `${bad} '${String(record[bad])}' is not a recognised canonical ${bad} value`) : undefined;
}

/** After a write: project the facility so it can be a mapping target at once, and queue the
 *  dimension rebuild. Neither can fail a write that already committed; a failure is logged and,
 *  for the projection, queued for retry. */
async function afterWrite(deps: FacilityWriteDeps, facility: FacilityRecord): Promise<'ok' | 'queued-for-retry'> {
  const { ctx } = deps;
  const projected = await projectRegistryRows({ internalDb: ctx.internalDb, admin: ctx.terminology.admin }, [{ id: facility.id, name: facility.name }]);
  let projection: 'ok' | 'queued-for-retry' = 'ok';
  if (!projected) {
    projection = 'queued-for-retry';
    try {
      await ctx.facilityJobs.enqueue({ kind: 'registry-projection', registryId: facility.id, requestedBy: deps.requestedBy });
    } catch (err) {
      ctx.logger.error({ err, facilityId: facility.id }, 'failed to enqueue a registry-projection retry after a failed facility projection');
    }
  }
  try {
    await ctx.facilityJobs.enqueue({ kind: 'facility-map-rebuild', requestedBy: deps.requestedBy });
  } catch (err) {
    ctx.logger.error({ err, facilityId: facility.id }, 'failed to enqueue a facility-map-rebuild job after a facility write');
  }
  return projection;
}

/** Adds a facility from a complete set of answers. It never overwrites one: a clash on the id or
 *  on the register and code is a 409, decided by the insert itself. */
export async function createFacility(deps: FacilityWriteDeps, input: FacilitySubmit): Promise<FacilityWriteOutcome> {
  const { ctx } = deps;
  const form = await resolveFacilityForm(ctx, input.formSchemaId);
  const formErr = formRefusal(form);
  if (formErr) return formErr;

  const { record, extras } = splitFacilityAnswers(form.fields, input.answers);
  const nameErr = nameTypeRefusal(record.name);
  if (nameErr) return nameErr;
  const name = typeof record.name === 'string' ? record.name : '';
  if (!name) return refuse(400, 'name is required');
  if (record.facilityCode == null || String(record.facilityCode).trim() === '') return refuse(400, 'a facility must have a facility code');

  const requiredErr = requiredRefusal(form.schema, input.answers, null);
  if (requiredErr) return requiredErr;
  const controlledErr = await controlledRefusal(ctx, record);
  if (controlledErr) return controlledErr;

  // A facility named by register and code gets the same id the importer gives it, so the two
  // doors never file one facility twice. Without both there is nothing to derive from.
  const str = (v: unknown) => (typeof v === 'string' ? v.trim() : '');
  const system = str(record.facilitySystem);
  const code = str(record.facilityCode);
  let id: string = randomUUID();
  if (system && code) {
    const regErr = await registerRefusal(deps, system);
    if (regErr) return regErr;
    id = idFor(system, code);
  }

  let created: FacilityRecord | null;
  try {
    created = await ctx.facilityRegistry.insert({ ...record, id, name, extras, source: 'manual' } as FacilityRecord);
  } catch (err) {
    return facilityDbRefusal(err);
  }
  if (!created) {
    return system && code
      ? refuse(409, 'a facility with that national code already exists in this register')
      : refuse(409, 'a facility with that local code (or national code) already exists');
  }
  return { ok: true, before: null, facility: created, projection: await afterWrite(deps, created) };
}

/** Changes a facility from the Edit sheet's answers, which carry every field it seeded. Form-owned
 *  extras are replaced by the answers; extras no field owns are kept. Checks are scoped to what
 *  the answers changed. */
export async function updateFacility(deps: FacilityWriteDeps, id: string, input: FacilitySubmit): Promise<FacilityWriteOutcome> {
  const { ctx } = deps;
  const before = await ctx.facilityRegistry.get(id);
  if (!before) return refuse(404, 'not found');
  const form = await resolveFacilityForm(ctx, input.formSchemaId);
  const formErr = formRefusal(form);
  if (formErr) return formErr;

  const { record, extras } = splitFacilityAnswers(form.fields, input.answers);
  const cleared = clearedCoreKeys(form.fields, input.answers, record as Record<string, unknown>);
  const owned = mappedExtrasKeys(form.fields);
  const mergedExtras: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(before.extras ?? {})) if (!owned.has(key)) mergedExtras[key] = value;
  Object.assign(mergedExtras, extras);

  if (cleared.has('name')) return refuse(400, 'name is required');
  const nameErr = nameTypeRefusal(record.name);
  if (nameErr) return nameErr;
  const nulls: Record<string, null> = {};
  for (const key of cleared) nulls[key] = null;
  const effectiveCode = cleared.has('facilityCode') ? null : (record.facilityCode ?? before.facilityCode);
  if (effectiveCode == null || String(effectiveCode).trim() === '') return refuse(400, 'a facility must have a facility code');

  // A changed register must be a known, active one. Gated on a change, not on presence: the sheet
  // resends every field, and an old system value must not block an unrelated edit.
  const changed = changedCoreKeys(record, before);
  if (changed.has('facilitySystem') && typeof record.facilitySystem === 'string' && record.facilitySystem !== '') {
    const regErr = await registerRefusal(deps, record.facilitySystem);
    if (regErr) return regErr;
  }
  const changedFieldIds = new Set(form.fields.filter((f) => changed.has(f.apiProperty ?? '') || cleared.has(f.apiProperty ?? '')).map((f) => f.id));
  const requiredErr = requiredRefusal(form.schema, input.answers, changedFieldIds);
  if (requiredErr) return requiredErr;
  const controlledErr = await controlledRefusal(ctx, record, before);
  if (controlledErr) return controlledErr;

  let after: FacilityRecord;
  try {
    after = await ctx.facilityRegistry.upsert({
      ...before, ...record, ...nulls, id, name: record.name ?? before.name, extras: mergedExtras,
      managedOrigin: before.managedOrigin, source: before.source,
    } as FacilityRecord);
  } catch (err) {
    return facilityDbRefusal(err);
  }
  return { ok: true, before, facility: after, projection: await afterWrite(deps, after) };
}

export interface FacilityFieldChange {
  /** Answers for the fields to change, keyed by field id. */
  answers: Record<string, unknown>;
  /** Field ids to clear. */
  clear: string[];
  formSchemaId: string;
}

/** Changes only the named fields of a facility, in one locked write. A field not named stays as
 *  stored, even if someone changed it meanwhile, which a resent full answer set could undo. */
export async function changeFacilityFields(deps: FacilityWriteDeps, id: string, change: FacilityFieldChange): Promise<FacilityWriteOutcome> {
  const { ctx } = deps;
  const form = await resolveFacilityForm(ctx, change.formSchemaId);
  const formErr = formRefusal(form);
  if (formErr) return formErr;
  const byId = new Map(form.fields.map((f) => [f.id, f]));
  for (const fieldId of [...Object.keys(change.answers), ...change.clear]) {
    if (!byId.has(fieldId)) return refuse(400, `the facility form has no field "${fieldId}"`);
  }
  if (Object.keys(change.answers).length + change.clear.length === 0) return refuse(400, 'nothing to change');

  const { record, extras } = splitFacilityAnswers(form.fields, change.answers);
  // An answer the splitter dropped as blank is a clear, the same as a named one.
  const blanked = Object.keys(change.answers).filter((fid) => {
    const key = byId.get(fid)!.apiProperty ?? '';
    return CORE_FACILITY_KEYS.has(key) ? !(key in record) : !Object.hasOwn(extras, key || fid);
  });
  const clearIds = [...new Set([...change.clear, ...blanked])];
  const set: Record<string, unknown> = { ...record };
  const extrasUnset: string[] = [];
  for (const fid of clearIds) {
    const key = byId.get(fid)!.apiProperty ?? '';
    if (CORE_FACILITY_KEYS.has(key)) set[key] = null; else extrasUnset.push(key || fid);
  }

  if (set.name === null) return refuse(400, 'name is required');
  const nameErr = nameTypeRefusal(set.name);
  if (nameErr) return nameErr;
  if (set.facilityCode === null) return refuse(400, 'a facility must have a facility code');

  const touched = new Set([...Object.keys(change.answers), ...clearIds]);
  const answersForCheck = { ...change.answers, ...Object.fromEntries(clearIds.map((fid) => [fid, ''])) };
  const requiredErr = requiredRefusal(form.schema, answersForCheck, touched);
  if (requiredErr) return requiredErr;
  if (typeof record.facilitySystem === 'string' && record.facilitySystem !== '') {
    const regErr = await registerRefusal(deps, record.facilitySystem);
    if (regErr) return regErr;
  }
  const controlledErr = await controlledRefusal(ctx, record);
  if (controlledErr) return controlledErr;

  let out: { before: FacilityRecord; after: FacilityRecord } | undefined;
  try {
    out = await ctx.facilityRegistry.patch(id, { set: set as FacilityPatch['set'], extrasSet: extras, extrasUnset });
  } catch (err) {
    return facilityDbRefusal(err);
  }
  if (!out) return refuse(404, 'not found');
  return { ok: true, before: out.before, facility: out.after, projection: await afterWrite(deps, out.after) };
}

/** The audit entry for a facility write. */
export function facilityWriteAudit(action: 'facility.create' | 'facility.update', before: FacilityRecord | null, after: FacilityRecord) {
  return { action, entityType: 'facility', entityId: after.id, before, after };
}
