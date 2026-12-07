// `openldr facilities add` and `openldr facilities set`: the CLI doors to the Facilities page's Add
// and Edit sheets. The checks, the write, the projection and the queued work are the ones the routes
// run (bootstrap facility-writes.ts). Values are given by the facility form's field id or its
// apiProperty, read from the one published form that targets the Facilities page, as the sheet does.
import { loadConfig } from '@openldr/config';
import {
  changeFacilityFields, createAppContext, createFacility, facilityWriteAudit, recordAuditEvent,
  type FacilityFormField, type FacilityWriteOutcome,
} from '@openldr/bootstrap';
import { createFacilityRegisterSourceStore } from '@openldr/db';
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

/** Turns `--set key=value` and `--clear key` into answers and clears keyed by field id. */
export function answersFrom(fields: FacilityFormField[], set: string[], clear: string[]):
  { ok: true; answers: Record<string, unknown>; clear: string[] } | { ok: false; error: string } {
  const answers: Record<string, unknown> = {};
  for (const pair of set) {
    const at = pair.indexOf('=');
    if (at <= 0) return { ok: false, error: `--set needs <field>=<value>, not "${pair}"` };
    const found = fieldFor(fields, pair.slice(0, at).trim());
    if (!found.ok) return found;
    if (Object.hasOwn(answers, found.field.id)) return { ok: false, error: `${pair.slice(0, at).trim()} is given twice` };
    const typed = typedValue(found.field, pair.slice(at + 1));
    if (!typed.ok) return typed;
    answers[found.field.id] = typed.value;
  }
  const clearIds: string[] = [];
  for (const key of clear) {
    const found = fieldFor(fields, key);
    if (!found.ok) return found;
    if (Object.hasOwn(answers, found.field.id)) return { ok: false, error: `${key} is both set and cleared` };
    clearIds.push(found.field.id);
  }
  return { ok: true, answers, clear: clearIds };
}

/** The one published form that targets the Facilities page. None, or more than one, is refused:
 *  the sheet refuses the same way rather than pick one. */
async function facilityForm(ctx: Ctx): Promise<{ ok: true; id: string; fields: FacilityFormField[] } | { ok: false; error: string }> {
  const published = await ctx.forms.listPublished('facilities');
  if (published.length === 0) return { ok: false, error: 'no published form targets the Facilities page' };
  if (published.length > 1) {
    return { ok: false, error: `more than one published form targets the Facilities page (${published.map((s) => s.name).sort().join(', ')}); unpublish all but one` };
  }
  const def = await ctx.forms.get(published[0].id);
  const fields = (def?.schema as { fields?: FacilityFormField[] } | undefined)?.fields ?? [];
  return { ok: true, id: published[0].id, fields };
}

function report(cmd: string, out: FacilityWriteOutcome & { ok: true }, verb: string, json: boolean): void {
  const f = out.facility;
  process.stdout.write(json ? JSON.stringify({ ...f, projection: out.projection }, null, 2) + '\n' : `${verb} facility ${f.id} (${f.name})\n`);
  if (out.projection === 'queued-for-retry') {
    process.stderr.write(`${cmd}: the facility was saved, but it is not a mapping target yet. A retry is queued.\n`);
  }
}

async function withContext(cmd: string, run: (ctx: Ctx, form: { id: string; fields: FacilityFormField[] }) => Promise<number>): Promise<number> {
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
    const actor = cliActor();
    const out = await createFacility(
      { ctx, registerSources: createFacilityRegisterSourceStore(ctx.internalDb), requestedBy: actor.actorName },
      { answers: parsed.answers, formSchemaId: form.id },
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
    const actor = cliActor();
    const out = await changeFacilityFields(
      { ctx, registerSources: createFacilityRegisterSourceStore(ctx.internalDb), requestedBy: actor.actorName },
      id, { answers: parsed.answers, clear: parsed.clear, formSchemaId: form.id },
    );
    if (!out.ok) { process.stderr.write(`${cmd} refused: ${out.error}\n`); return 1; }
    await recordAuditEvent(ctx, actor, facilityWriteAudit('facility.update', out.before, out.facility));
    report(cmd, out, 'changed', opts.json);
    return 0;
  });
}
