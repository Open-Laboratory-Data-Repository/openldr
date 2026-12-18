import { createHash } from 'node:crypto';
import AdmZip from 'adm-zip';
import { redact } from '@openldr/core';
import { toQuestionnaire } from '@openldr/forms';
import { FormCreateInputSchema } from '@openldr/forms/pure';
import { z } from 'zod';
import type { AppContext } from './index';
import type { AuditDetails } from './record-audit';

// The form writes and exports the Forms page runs, shared by the routes in forms-routes.ts and the
// `openldr forms` commands, so both give the same statuses, bodies and audit rows. Each returns the
// status and body the route sends, and the audit row the caller records: the route with the request's
// actor, the CLI with cliActor(). The capability is checked before these run (the route's preHandler,
// or command-meta.ts for a served command).

type Ctx = Pick<AppContext, 'forms'>;
// FHIR types as @openldr/forms writes them; this package has no @types/fhir of its own.
type Questionnaire = ReturnType<typeof toQuestionnaire>;
type QuestionnaireItem = NonNullable<Questionnaire['item']>[number];
type Contained = NonNullable<Questionnaire['contained']>[number];

export interface FormAdminResult {
  status: number;
  body: unknown;
  /** Set only when something changed: the row the caller records in the audit log. */
  audit?: AuditDetails;
}

const NOT_FOUND: FormAdminResult = { status: 404, body: { error: 'not found' } };

/** POST /api/forms: a new draft form from a create body. */
export async function createFormDefinition(ctx: Ctx, body: unknown): Promise<FormAdminResult> {
  const p = FormCreateInputSchema.safeParse(body);
  if (!p.success) return { status: 400, body: { error: p.error.message } };
  try {
    const f = await ctx.forms.create(p.data as never);
    return { status: 201, body: f, audit: { action: 'form.create', entityType: 'form', entityId: f.id, before: null, after: f } };
  } catch (e) {
    return { status: 409, body: { error: redact(e instanceof Error ? e.message : String(e)) } };
  }
}

/** POST /api/forms/:id/status: draft, published or archived. Archiving a form takes it off synced labs. */
export async function setFormDefinitionStatus(ctx: Ctx, id: string, body: unknown): Promise<FormAdminResult> {
  const status = (body as { status?: string } | null | undefined)?.status;
  if (status !== 'draft' && status !== 'published' && status !== 'archived') {
    return { status: 400, body: { error: 'status must be draft|published|archived' } };
  }
  const before = await ctx.forms.get(id);
  if (!before) return NOT_FOUND;
  const after = await ctx.forms.setStatus(id, status);
  return {
    status: 200, body: after,
    audit: { action: status === 'published' ? 'form.publish' : 'form.status', entityType: 'form', entityId: id, before, after },
  };
}

const publishInput = z.object({ versionLabel: z.string().nullish() });

/** POST /api/forms/:id/publish: a new published version, with an optional label. */
export async function publishFormDefinition(ctx: Ctx, id: string, body: unknown, actorId: string | null): Promise<FormAdminResult> {
  const p = publishInput.safeParse(body ?? {});
  if (!p.success) return { status: 400, body: { error: p.error.message } };
  const before = await ctx.forms.get(id);
  if (!before) return NOT_FOUND;
  const after = await ctx.forms.publish(id, { versionLabel: p.data.versionLabel ?? null, actorId });
  return { status: 200, body: after, audit: { action: 'form.publish', entityType: 'form', entityId: id, before, after } };
}

/** POST /api/forms/:id/duplicate: a draft copy under a new id. */
export async function duplicateFormDefinition(ctx: Ctx, id: string): Promise<FormAdminResult> {
  if (!(await ctx.forms.get(id))) return NOT_FOUND;
  const copy = await ctx.forms.duplicate(id);
  return {
    status: 201, body: copy,
    audit: { action: 'form.duplicate', entityType: 'form', entityId: copy.id, before: null, after: copy, metadata: { sourceFormId: id } },
  };
}

/** DELETE /api/forms/:id. */
export async function deleteFormDefinition(ctx: Ctx, id: string): Promise<FormAdminResult> {
  const before = await ctx.forms.get(id);
  if (!before) return NOT_FOUND;
  await ctx.forms.delete(id);
  return { status: 204, body: null, audit: { action: 'form.delete', entityType: 'form', entityId: id, before, after: null } };
}

/** GET /api/forms/:id/questionnaire: the form as a FHIR Questionnaire, for someone who may open it. */
export async function formQuestionnaire(
  ctx: Pick<AppContext, 'forms' | 'terminology'>, id: string, mayOpen: (formId: string) => Promise<boolean>,
): Promise<FormAdminResult> {
  const f = await ctx.forms.get(id);
  if (!f || !(await mayOpen(f.id))) return NOT_FOUND;
  try {
    // Studio's Export and `openldr forms export` both write each list's codes into the file.
    return { status: 200, body: await withListCodes(toQuestionnaire(f.schema), valueSetListCodes(ctx.terminology.admin)) };
  } catch (e) {
    return { status: 500, body: { error: redact(e instanceof Error ? e.message : String(e)) } };
  }
}

/** The codes of one value set, by its url, or null when it is not on this install. */
export type ListCodes = (url: string) => Promise<Array<{ system: string; code: string; display: string | null }> | null>;

/** The codes a value set holds, without writing anything: its stored codes when it has some, else
 *  the codes worked out in memory. An export is a read, so it never calls `expand`, which rewrites
 *  the stored codes. */
export function valueSetListCodes(admin: AppContext['terminology']['admin']): ListCodes {
  return async (url) => {
    const vs = await admin.valueSets.getByUrl(url);
    if (!vs) return null;
    if (vs.codeCount > 0) return admin.valueSets.storedCodes(vs.id);
    return (await admin.valueSets.expandUnsaved(vs.id)).codes;
  };
}

/**
 * The Questionnaire with every list field's codes in it, so a caller can fill the form without
 * looking up each list. Each value set on this install becomes a contained ValueSet with its
 * expansion, and the items that use it point at it with "#id", as FHIR asks for a contained
 * resource. answerOption is not used: FHIR forbids it beside answerValueSet (que-4), and on import
 * it would turn the field into a fixed list. Import reads "#id" back as the list's url
 * (fromQuestionnaire), so the form imports as it did before. A list not on this install, or one
 * that fails to expand, keeps its plain url. A field bound to a whole code system is not expanded
 * (LOINC is far too big); its system stays in the field's extras extension.
 */
export async function withListCodes(q: Questionnaire, listCodes: ListCodes): Promise<Questionnaire> {
  const idByUrl = new Map<string, string | null>();
  const contained: Contained[] = [];
  const timestamp = new Date().toISOString();
  const visit = async (items: QuestionnaireItem[] | undefined): Promise<QuestionnaireItem[] | undefined> => {
    if (!items) return items;
    const out: QuestionnaireItem[] = [];
    for (const item of items) {
      const next: QuestionnaireItem = { ...item };
      const url = item.answerValueSet;
      if (url && !url.startsWith('#')) {
        if (!idByUrl.has(url)) {
          // A list that cannot be expanded keeps its plain url; it must not stop the download.
          const codes = await listCodes(url).catch(() => null);
          if (codes) {
            const vsId = `vs-${contained.length + 1}`;
            const valueSet = {
              resourceType: 'ValueSet', id: vsId, url, status: 'active',
              expansion: {
                timestamp, total: codes.length,
                contains: codes.map((c) => ({ system: c.system, code: c.code, ...(c.display ? { display: c.display } : {}) })),
              },
            };
            contained.push(valueSet);
            idByUrl.set(url, vsId);
          } else {
            idByUrl.set(url, null);
          }
        }
        const vsId = idByUrl.get(url);
        if (vsId) next.answerValueSet = `#${vsId}`;
      }
      if (item.item) next.item = await visit(item.item);
      out.push(next);
    }
    return out;
  };
  const item = await visit(q.item);
  if (!contained.length) return q;
  return { ...q, contained: [...(q.contained ?? []), ...contained], ...(item ? { item } : {}) };
}

function slug(s: string): string {
  return s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'form';
}

/** The artifact manifest needs strict semver; a form's version label is free text ('v1'). */
const SEMVER = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/;

export type FormBundleResult =
  | { status: 200; fileName: string; bytes: Buffer }
  | { status: 404; body: { error: string } };

/** GET /api/forms/:id/export-bundle: the latest published version as a form-template zip. */
export async function formBundle(ctx: Ctx, id: string): Promise<FormBundleResult> {
  const form = await ctx.forms.get(id);
  if (!form) return { status: 404, body: { error: 'form not found' } };
  const versions = await ctx.forms.listVersions(id);
  if (!versions.length) return { status: 404, body: { error: 'form has no published version to export' } };
  const latest = await ctx.forms.getVersion(id, versions[0]!.version);
  if (!latest) return { status: 404, body: { error: 'published version not found' } };

  const questionnaireBytes = Buffer.from(JSON.stringify(latest.questionnaire, null, 2), 'utf8');
  const questionnaireSha256 = createHash('sha256').update(questionnaireBytes).digest('hex');
  const artifactId = slug(form.name);
  const version = form.versionLabel && SEMVER.test(form.versionLabel) ? form.versionLabel : '1.0.0';
  const manifest = {
    schemaVersion: 1,
    type: 'form-template',
    id: artifactId,
    version,
    description: form.name,
    license: 'UNLICENSED',
    compatibility: { ceVersion: '*' },
    capabilities: [],
    payload: { kind: 'form-template', questionnaireSha256 },
  };
  const zip = new AdmZip();
  zip.addFile('manifest.json', Buffer.from(JSON.stringify(manifest, null, 2), 'utf8'));
  zip.addFile('questionnaire.json', questionnaireBytes);
  return { status: 200, fileName: `${artifactId}-${version}.zip`, bytes: zip.toBuffer() };
}
