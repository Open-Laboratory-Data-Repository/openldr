// `openldr facilities add` and `openldr facilities set`: the CLI doors to the Facilities page's Add
// and Edit sheets. The checks, the write, the projection and the queued work are the ones the routes
// run (bootstrap facility-writes.ts). Values are given by the facility form's field id or its
// apiProperty, read from the one published form that targets the Facilities page, as the sheet does.
import { loadConfig } from '@openldr/config';
import {
  changeFacilityFields, createAppContext, createFacility, facilityWriteAudit, recordAuditEvent, resolveCodingSystem,
  type FacilityFormField, type FacilityWriteOutcome,
} from '@openldr/bootstrap';
import { CORE_FACILITY_KEYS, createFacilityRegisterSourceStore } from '@openldr/db';
import { FormSchema, isReferenceFieldType, resolveReferenceSource, validateAnswers, type FormField } from '@openldr/forms';
import { cliActor } from './cli-actor';
import { redactError } from './redact-error';

type Ctx = Awaited<ReturnType<typeof createAppContext>>;

export interface FacilityWriteOpts {
  set: string[];
  clear?: string[];
  force?: boolean;
  json: boolean;
}

/** Columns stored as numbers whatever the field's type says. The answer splitter turns a value that
 *  is not a number into an empty column, so a typo would quietly clear a coordinate. */
const NUMBER_COLUMNS = new Set(['latitude', 'longitude']);

/** Older form properties the splitter still accepts but the store no longer writes
 *  (`facilityCode` and `facilitySystem` replaced them). A value set through one would be dropped. */
const RETIRED_COLUMNS: Record<string, string> = { localCode: 'facilityCode', nationalCode: 'facilityCode', nationalSystem: 'facilitySystem' };

/** One `--set` value, typed by its field: a number field gets a number, a yes/no field a boolean,
 *  a multi-pick field a list split on commas. Anything else stays text. */
export function typedValue(field: FacilityFormField, raw: string): { ok: true; value: unknown } | { ok: false; error: string } {
  const name = field.apiProperty || field.id;
  const type = NUMBER_COLUMNS.has(field.apiProperty ?? '') ? 'number' : field.fieldType;
  switch (type) {
    case 'number': {
      const n = Number(raw.trim());
      return raw.trim() !== '' && Number.isFinite(n) ? { ok: true, value: n } : { ok: false, error: `${name} needs a number, not "${raw}"` };
    }
    case 'boolean': {
      const v = raw.trim().toLowerCase();
      if (['true', 'yes'].includes(v)) return { ok: true, value: true };
      if (['false', 'no'].includes(v)) return { ok: true, value: false };
      return { ok: false, error: `${name} needs true or false, not "${raw}"` };
    }
    case 'multiselect':
      return { ok: true, value: raw.split(',').map((s) => s.trim()).filter((s) => s !== '') };
    default:
      return { ok: true, value: raw };
  }
}

/** The field a key names, by field id or by apiProperty. A key that names two different fields is
 *  refused rather than guessed. */
export function fieldFor(fields: FacilityFormField[], key: string): { ok: true; field: FacilityFormField } | { ok: false; error: string } {
  const hits = fields.filter((f) => f.id === key || f.apiProperty === key);
  if (hits.length === 1) {
    const retired = RETIRED_COLUMNS[hits[0].apiProperty ?? ''];
    if (retired) {
      return { ok: false, error: `the facility form's field "${hits[0].id}" maps to ${hits[0].apiProperty ?? ''}, which is no longer stored. Map it to ${retired} in the form builder` };
    }
    return { ok: true, field: hits[0] };
  }
  if (hits.length === 0) return { ok: false, error: `the facility form has no field "${key}"` };
  return { ok: false, error: `"${key}" names more than one field on the facility form (${hits.map((f) => f.id).join(', ')}); use the field id` };
}

/** Where a field's value is stored: its facility column, or its key in `extras`. Two form fields
 *  can share one, and the answer splitter lets the later field win. */
function storageKey(field: FacilityFormField): string {
  const ap = field.apiProperty ?? '';
  return CORE_FACILITY_KEYS.has(ap) ? ap : `extras.${ap || field.id}`;
}

/** Turns `--set key=value` and `--clear key` into answers and clears keyed by field id. Two flags
 *  that land on the same stored value are refused, whichever field ids they name. */
export function answersFrom(fields: FacilityFormField[], set: string[], clear: string[]):
  { ok: true; answers: Record<string, unknown>; clear: string[] } | { ok: false; error: string } {
  const answers: Record<string, unknown> = {};
  const claimed = new Map<string, string>();
  const claim = (key: string, field: FacilityFormField, what: string): string | undefined => {
    const where = storageKey(field);
    const prior = claimed.get(where);
    if (prior !== undefined) {
      return prior === key ? `${key} is ${what}` : `${prior} and ${key} both change ${where}; give only one`;
    }
    claimed.set(where, key);
    return undefined;
  };
  for (const pair of set) {
    const at = pair.indexOf('=');
    if (at <= 0) return { ok: false, error: `--set needs <field>=<value>, not "${pair}"` };
    const key = pair.slice(0, at).trim();
    const found = fieldFor(fields, key);
    if (!found.ok) return found;
    const clash = claim(key, found.field, 'given twice');
    if (clash) return { ok: false, error: clash };
    const typed = typedValue(found.field, pair.slice(at + 1));
    if (!typed.ok) return typed;
    answers[found.field.id] = typed.value;
  }
  const clearIds: string[] = [];
  for (const key of clear) {
    const found = fieldFor(fields, key);
    if (!found.ok) return found;
    const clash = claim(key, found.field, 'both set and cleared');
    if (clash) return { ok: false, error: clash };
    clearIds.push(found.field.id);
  }
  return { ok: true, answers, clear: clearIds };
}

/** A typed code for a picker field becomes the coding the sheet's picker sends: looked up in the
 *  field's value set or code system, and refused when it is not there. A list that holds the code
 *  under more than one system needs `<system>|<code>`. A field that points at a record needs the
 *  sheet's record lookup, so it is refused here. Other answers pass through. */
export async function resolvePickedAnswers(
  admin: Ctx['terminology']['admin'], fields: FormField[], answers: Record<string, unknown>,
): Promise<{ ok: true; answers: Record<string, unknown> } | { ok: false; error: string }> {
  const out: Record<string, unknown> = { ...answers };
  for (const field of fields) {
    if (!Object.hasOwn(answers, field.id) || !isReferenceFieldType(field.fieldType)) continue;
    const src = resolveReferenceSource(field);
    if (!src.ok) continue;
    const raw = answers[field.id];
    const values = (Array.isArray(raw) ? raw : [raw]).map((v) => String(v));
    const picked: unknown[] = [];
    if (src.source.kind === 'entity') {
      return { ok: false, error: `${field.displayLabel} points at a record, which the CLI cannot look up. Set it on the Facilities page in Studio` };
    } else if (src.source.mode === 'valueset') {
      const vs = await admin.valueSets.getByUrl(src.source.url);
      if (!vs) return { ok: false, error: `the list for ${field.displayLabel} (${src.source.url}) is not on this install` };
      const { codes } = await admin.valueSets.expand(vs.id);
      for (const v of values) {
        const bar = v.lastIndexOf('|');
        const hits = bar > 0
          ? codes.filter((c) => c.system === v.slice(0, bar) && c.code === v.slice(bar + 1))
          : codes.filter((c) => c.code === v);
        if (hits.length === 0) {
          return { ok: false, error: `'${v}' is not in the ${field.displayLabel} list. List its codes with: openldr terminology expand ${src.source.url}` };
        }
        if (hits.length > 1) {
          return { ok: false, error: `'${v}' is in the ${field.displayLabel} list under more than one system (${hits.map((c) => c.system).join(', ')}); give <system>|<code>` };
        }
        picked.push({ system: hits[0].system, code: hits[0].code, display: hits[0].display });
      }
    } else {
      const { url } = await resolveCodingSystem(admin, src.source.system);
      const held = await admin.terms.existing(values.map((code) => ({ system: url, code })));
      for (const v of values) {
        if (!held.some((t) => t.code === v)) return { ok: false, error: `'${v}' is not a code in the ${field.displayLabel} list` };
        picked.push({ system: url, code: v, display: null });
      }
    }
    out[field.id] = Array.isArray(raw) ? picked : picked[0];
  }
  return { ok: true, answers: out };
}

/** The form's own checks (allowed options, number limits, text length, picked values) for the
 *  fields this command touches, as the sheet runs them before it saves. Required fields are checked
 *  by the shared write, scoped the same way the routes scope them. */
export function formCheckError(schema: FormSchema, answers: Record<string, unknown>, touched: Set<string>): string | undefined {
  const errors = validateAnswers(schema, answers as never).filter((e) => e.reason !== 'required' && touched.has(e.fieldId));
  return errors.length === 0 ? undefined : errors.map((e) => `${e.label} ${e.reason}`).join('; ');
}

/** The one published form that targets the Facilities page. None, or more than one, is refused:
 *  the sheet refuses the same way rather than pick one. */
async function facilityForm(ctx: Ctx): Promise<{ ok: true; id: string; schema: FormSchema; fields: FacilityFormField[] } | { ok: false; error: string }> {
  const published = await ctx.forms.listPublished('facilities');
  if (published.length === 0) return { ok: false, error: 'no published form targets the Facilities page' };
  if (published.length > 1) {
    return { ok: false, error: `more than one published form targets the Facilities page (${published.map((s) => s.name).sort().join(', ')}); unpublish all but one` };
  }
  const def = await ctx.forms.get(published[0].id);
  // Parsed as the sheet parses it, so a form the sheet cannot show is refused here too.
  const parsed = FormSchema.safeParse(def?.schema);
  if (!parsed.success) return { ok: false, error: `the published facility form is not valid: ${parsed.error.issues[0]?.message ?? 'unknown'}` };
  return { ok: true, id: published[0].id, schema: parsed.data, fields: parsed.data.fields };
}

function report(cmd: string, out: FacilityWriteOutcome & { ok: true }, verb: string, json: boolean): void {
  const f = out.facility;
  process.stdout.write(json ? JSON.stringify({ ...f, projection: out.projection }, null, 2) + '\n' : `${verb} facility ${f.id} (${f.name})\n`);
  if (out.projection === 'queued-for-retry') {
    process.stderr.write(`${cmd}: the facility was saved, but it is not a mapping target yet. A retry is queued.\n`);
  }
}

type Form = { id: string; schema: FormSchema; fields: FacilityFormField[] };

/** Answers ready for the shared write: picked codes resolved, and the form's own checks passed for
 *  the touched fields. */
async function checkedAnswers(ctx: Ctx, form: Form, answers: Record<string, unknown>, clear: string[]):
  Promise<{ ok: true; answers: Record<string, unknown> } | { ok: false; error: string }> {
  const picked = await resolvePickedAnswers(ctx.terminology.admin, form.schema.fields, answers);
  if (!picked.ok) return picked;
  const touched = new Set([...Object.keys(answers), ...clear]);
  const bad = formCheckError(form.schema, picked.answers, touched);
  return bad ? { ok: false, error: bad } : picked;
}

async function withContext(cmd: string, run: (ctx: Ctx, form: Form) => Promise<number>): Promise<number> {
  const ctx = await createAppContext(loadConfig());
  try {
    const form = await facilityForm(ctx);
    if (!form.ok) { process.stderr.write(`${cmd} refused: ${form.error}\n`); return 1; }
    return await run(ctx, form);
  } catch (err) {
    process.stderr.write(`${cmd} failed: ${redactError(err)}\n`);
    return 1;
  } finally {
    await ctx.close();
  }
}

/** Adds a facility. Every required field on the form must be given. It never replaces a facility
 *  already here, so it needs no --force. */
export async function runFacilityAdd(opts: FacilityWriteOpts): Promise<number> {
  const cmd = 'facilities add';
  if (opts.set.length === 0) { process.stderr.write(`${cmd} refused: give the facility's fields with --set <field>=<value>\n`); return 1; }
  return withContext(cmd, async (ctx, form) => {
    const parsed = answersFrom(form.fields, opts.set, []);
    if (!parsed.ok) { process.stderr.write(`${cmd} refused: ${parsed.error}\n`); return 1; }
    const checked = await checkedAnswers(ctx, form, parsed.answers, []);
    if (!checked.ok) { process.stderr.write(`${cmd} refused: ${checked.error}\n`); return 1; }
    const actor = cliActor();
    const out = await createFacility(
      { ctx, registerSources: createFacilityRegisterSourceStore(ctx.internalDb), requestedBy: actor.actorName },
      { answers: checked.answers, formSchemaId: form.id },
    );
    if (!out.ok) { process.stderr.write(`${cmd} refused: ${out.error}\n`); return 1; }
    await recordAuditEvent(ctx, actor, facilityWriteAudit('facility.create', null, out.facility));
    report(cmd, out, 'added', opts.json);
    return 0;
  });
}

/** Changes only the fields named with --set and --clear. Other fields stay as stored. It changes a
 *  stored facility, so it needs --force. */
export async function runFacilitySet(id: string, opts: FacilityWriteOpts): Promise<number> {
  const cmd = 'facilities set';
  const clear = opts.clear ?? [];
  if (opts.set.length === 0 && clear.length === 0) {
    process.stderr.write(`${cmd} refused: give at least one --set <field>=<value> or --clear <field>\n`);
    return 1;
  }
  if (!opts.force) { process.stderr.write(`${cmd} refused: it changes a stored facility. Run it again with --force.\n`); return 1; }
  return withContext(cmd, async (ctx, form) => {
    const parsed = answersFrom(form.fields, opts.set, clear);
    if (!parsed.ok) { process.stderr.write(`${cmd} refused: ${parsed.error}\n`); return 1; }
    const checked = await checkedAnswers(ctx, form, parsed.answers, parsed.clear);
    if (!checked.ok) { process.stderr.write(`${cmd} refused: ${checked.error}\n`); return 1; }
    const actor = cliActor();
    const out = await changeFacilityFields(
      { ctx, registerSources: createFacilityRegisterSourceStore(ctx.internalDb), requestedBy: actor.actorName },
      id, { answers: checked.answers, clear: parsed.clear, formSchemaId: form.id },
    );
    if (!out.ok) { process.stderr.write(`${cmd} refused: ${out.error}\n`); return 1; }
    await recordAuditEvent(ctx, actor, facilityWriteAudit('facility.update', out.before, out.facility));
    report(cmd, out, 'changed', opts.json);
    return 0;
  });
}
