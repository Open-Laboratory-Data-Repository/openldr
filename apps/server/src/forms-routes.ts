import type { FastifyInstance, FastifyRequest } from 'fastify';
import {
  FormAccessError, createFormDefinition, deleteFormDefinition, drivesAppPage, duplicateFormDefinition, formBundle, formOpenRule,
  formQuestionnaire, publishFormDefinition, setFormAccess, setFormDefinitionStatus, submitFormEntry, type AppContext,
} from '@openldr/bootstrap';
import { EVERYTHING } from '@openldr/rbac';
import { FormCreateInputSchema } from '@openldr/forms/pure';
import { z } from 'zod';
import { recordAudit } from './audit-helper';
import { requireCapability } from './rbac';

// These routes were previously UNGATED (no requireRole at all — any authenticated user could hit
// them). Task 8 adds capability gates per the mapping table: read/fill routes require forms.view
// (held by every system-role preset, including lab_technician — so no preset loses access);
// create/edit/delete/export routes require forms.edit; publish-adjacent routes require
// forms.publish. NOTE: POST /:id/status can transition a form to 'published' (and audits as
// 'form.publish' when it does) — it is therefore gated on forms.publish rather than forms.edit,
// even though a plain draft<->archived toggle is arguably a lesser action. This avoids a custom
// role holding forms.edit-without-forms.publish being able to publish via this side door; no
// system-role preset is harmed since every preset that holds forms.edit also holds forms.publish.
//
// SUBMIT (forms.submit) is separate from VIEW on purpose. POST /:id/responses was a read-only
// echo when the gates above were written — it validated, built a QuestionnaireResponse and
// returned it, storing nothing — so gating it on forms.view cost nothing. It now runs the
// submission through the ingest pipeline and WRITES clinical records to fhir_resources and the
// flat read model, and forms.view is held by every preset including system_auditor
// ("Read-only oversight plus the audit log") and data_analyst. Data entry therefore gets its
// own capability; every other forms route keeps the gate it had.
const VIEW = { preHandler: requireCapability('forms.view') };
const SUBMIT = { preHandler: requireCapability('forms.submit') };
const EDIT = { preHandler: requireCapability('forms.edit') };
const PUBLISH = { preHandler: requireCapability('forms.publish') };

/** A `:version` path segment is a positive 32-bit integer or it is a 400, never a cast. */
function parseVersionParam(raw: string): number | null {
  if (!/^[1-9]\d*$/.test(raw)) return null;
  const parsed = Number(raw);
  if (!Number.isSafeInteger(parsed) || parsed > 2147483647) return null;
  return parsed;
}

const formAccessInput = z.object({
  open: z.array(z.string().min(1).max(100)).max(200),
  submit: z.array(z.string().min(1).max(100)).max(200),
});

/** Per-form access (design 2026-11-18-roles-scope, part 1), by the rule the entries routes and the
 *  CLI share (formOpenRule in @openldr/bootstrap): an editor sees every form, anyone else only the
 *  forms their roles may open. */
export function formOpenRules(ctx: Pick<AppContext, 'formAccess'>) {
  const rule = formOpenRule(ctx.formAccess);
  const formUser = (req: FastifyRequest) => ({ roleIds: req.user?.roleIds ?? [], capabilities: req.user?.capabilities ?? [] });
  const isEditor = (req: FastifyRequest) => rule.isEditor(formUser(req));
  const mayOpen = async (req: FastifyRequest, id: string) => rule.mayOpen(formUser(req), id);
  async function openable<T extends { id: string }>(req: FastifyRequest, forms: T[]): Promise<T[]> {
    if (isEditor(req)) return forms;
    const seen = await rule.openable(formUser(req), forms.map((f) => f.id));
    return forms.filter((f) => seen.has(f.id));
  }
  return { formUser, isEditor, mayOpen, openable };
}

export function registerFormsRoutes(app: FastifyInstance<any, any, any, any>, ctx: AppContext): void {
  const { formUser, isEditor, mayOpen, openable } = formOpenRules(ctx);

  // A form that drives an app page (Users, Facility) is left out of the Forms list for anyone who
  // cannot edit forms; its page loads it through /published?targetPage= (design 2026-11-22-form-entries
  // 5.6). Same rule as the studio's isStandalone: no target page, or the generic 'forms' page.
  app.get('/api/forms', VIEW, async (req) => {
    const forms = await openable(req, await ctx.forms.list());
    return isEditor(req) ? forms : forms.filter((f) => !drivesAppPage(f.targetPages));
  });

  app.get('/api/forms/published', VIEW, async (req) => {
    const query = req.query as Record<string, string | undefined>;
    return openable(req, await ctx.forms.listPublished(query.targetPage || undefined));
  });

  // Who may open and submit this form. Empty lists: every role with the permission.
  app.get('/api/forms/:id/access', EDIT, async (req, reply) => {
    const id = (req.params as { id: string }).id;
    if (!(await ctx.forms.get(id))) { reply.code(404); return { error: 'not found' }; }
    // The role names come with the lists, so an editor without roles.view (Lab Manager) can pick
    // roles in the Access sheet (Codex FR2). Names and slugs only, no capabilities.
    const roles = (await ctx.roles.list()).map((r) => ({ id: r.id, slug: r.slug, name: r.name }));
    return { ...(await ctx.formAccessStore.get(id)), roles };
  });

  app.put('/api/forms/:id/access', EDIT, async (req, reply) => {
    const id = (req.params as { id: string }).id;
    const p = formAccessInput.safeParse(req.body);
    if (!p.success) { reply.code(400); return { error: p.error.message }; }
    let changed;
    try {
      changed = await setFormAccess({ access: ctx.formAccessStore, forms: ctx.forms, roles: ctx.roles }, id, p.data);
    } catch (err) {
      if (!(err instanceof FormAccessError)) throw err;
      reply.code(err.reason === 'no-form' ? 404 : 400);
      return { error: err.reason === 'no-form' ? 'not found' : err.message };
    }
    const { before, after } = changed;
    await recordAudit(ctx, req, { action: 'form.access.set', entityType: 'form', entityId: id, before, after });
    return after;
  });

  // Starter packs: read-only seeded data for the builder (spec S5). Static segments, so find-my-way
  // matches them before `GET /api/forms/:id`, as it does `/api/forms/published`.
  app.get('/api/forms/starter-packs', VIEW, async (req, reply) => {
    const resourceType = (req.query as { resourceType?: string }).resourceType?.trim();
    if (!resourceType) {
      reply.code(400);
      return { error: 'resourceType is required' };
    }
    return ctx.starterPacks.listForResource(resourceType);
  });

  app.get('/api/forms/starter-packs/:id', VIEW, async (req, reply) => {
    const pack = await ctx.starterPacks.get((req.params as { id: string }).id);
    if (!pack) {
      reply.code(404);
      return { error: 'not found' };
    }
    return pack;
  });

  app.get('/api/forms/:id', VIEW, async (req, reply) => {
    const f = await ctx.forms.get((req.params as { id: string }).id);
    if (!f || !(await mayOpen(req, f.id))) {
      reply.code(404);
      return { error: 'not found' };
    }
    return f;
  });

  app.post('/api/forms', EDIT, async (req, reply) => {
    const r = await createFormDefinition(ctx, req.body);
    if (r.audit) await recordAudit(ctx, req, r.audit);
    reply.code(r.status);
    return r.body;
  });

  app.put('/api/forms/:id', EDIT, async (req, reply) => {
    const p = FormCreateInputSchema.safeParse(req.body);
    if (!p.success) {
      reply.code(400);
      return { error: p.error.message };
    }
    const id = (req.params as { id: string }).id;
    const before = await ctx.forms.get(id);
    if (!before) {
      reply.code(404);
      return { error: 'not found' };
    }
    const after = await ctx.forms.update(id, p.data as never);
    await recordAudit(ctx, req, { action: 'form.update', entityType: 'form', entityId: id, before, after });
    return after;
  });

  app.post('/api/forms/:id/status', PUBLISH, async (req, reply) => {
    const r = await setFormDefinitionStatus(ctx, (req.params as { id: string }).id, req.body);
    if (r.audit) await recordAudit(ctx, req, r.audit);
    reply.code(r.status);
    return r.body;
  });

  app.post('/api/forms/:id/publish', PUBLISH, async (req, reply) => {
    const r = await publishFormDefinition(ctx, (req.params as { id: string }).id, req.body, req.user?.id ?? null);
    if (r.audit) await recordAudit(ctx, req, r.audit);
    reply.code(r.status);
    return r.body;
  });

  app.post('/api/forms/:id/duplicate', EDIT, async (req, reply) => {
    const r = await duplicateFormDefinition(ctx, (req.params as { id: string }).id);
    if (r.audit) await recordAudit(ctx, req, r.audit);
    reply.code(r.status);
    return r.body;
  });

  app.get('/api/forms/:id/versions', VIEW, async (req, reply) => {
    const id = (req.params as { id: string }).id;
    if (!(await ctx.forms.get(id)) || !(await mayOpen(req, id))) {
      reply.code(404);
      return { error: 'not found' };
    }
    return ctx.forms.listVersions(id);
  });

  app.get('/api/forms/:id/versions/:version', VIEW, async (req, reply) => {
    const { id, version } = req.params as { id: string; version: string };
    const parsedVersion = parseVersionParam(version);
    if (parsedVersion === null) {
      reply.code(400);
      return { error: 'version must be a positive integer' };
    }
    if (!(await ctx.forms.get(id)) || !(await mayOpen(req, id))) {
      reply.code(404);
      return { error: 'not found' };
    }
    const snapshot = await ctx.forms.getVersion(id, parsedVersion);
    if (!snapshot) {
      reply.code(404);
      return { error: 'not found' };
    }
    return snapshot;
  });

  // EDIT, not PUBLISH. Restore writes a draft; it releases nothing. The operator publishes
  // afterwards through the normal gate if they want the restored content live.
  app.post('/api/forms/:id/restore/:version', EDIT, async (req, reply) => {
    const { id, version } = req.params as { id: string; version: string };
    const parsedVersion = parseVersionParam(version);
    if (parsedVersion === null) {
      reply.code(400);
      return { error: 'version must be a positive integer' };
    }
    const before = await ctx.forms.get(id);
    if (!before) {
      reply.code(404);
      return { error: 'not found' };
    }
    if (!(await ctx.forms.getVersion(id, parsedVersion))) {
      reply.code(404);
      return { error: 'version not found' };
    }
    const after = await ctx.forms.restore(id, parsedVersion);
    await recordAudit(ctx, req, {
      action: 'form.restore', entityType: 'form', entityId: id,
      before, after, metadata: { sourceVersion: parsedVersion },
    });
    return after;
  });

  app.delete('/api/forms/:id', EDIT, async (req, reply) => {
    const r = await deleteFormDefinition(ctx, (req.params as { id: string }).id);
    if (r.audit) await recordAudit(ctx, req, r.audit);
    reply.code(r.status);
    return r.body;
  });

  app.get('/api/forms/:id/questionnaire', VIEW, async (req, reply) => {
    const r = await formQuestionnaire(ctx, (req.params as { id: string }).id, (id) => mayOpen(req, id));
    reply.code(r.status);
    return r.body;
  });

  app.get('/api/forms/:id/export-bundle', EDIT, async (req, reply) => {
    const r = await formBundle(ctx, (req.params as { id: string }).id);
    if (r.status !== 200) {
      reply.code(r.status);
      return r.body;
    }
    reply.header('Content-Type', 'application/zip');
    reply.header('Content-Disposition', `attachment; filename="${r.fileName}"`);
    return reply.send(r.bytes);
  });

  app.post('/api/forms/:id/responses', SUBMIT, async (req, reply) => {
    const formId = (req.params as { id: string }).id;
    const actor = req.user?.username ?? 'unknown';
    const result = await submitFormEntry(ctx, {
      formId,
      body: req.body,
      submitter: {
        id: req.user?.id ?? actor,
        name: req.user?.displayName || actor,
        authorDisplay: actor,
        // The dev-bypass and admin users carry EVERYTHING; a missing limit is no limit, as on dashboards.
        dataScope: req.user?.dataScope ?? EVERYTHING,
        access: formUser(req),
      },
      log: req.log,
    });
    if (result.audit) {
      await recordAudit(ctx, req, {
        action: 'form.response.submit', entityType: 'form', entityId: result.audit.formId,
        before: null, after: result.audit.response, metadata: { formId: result.audit.formId, runId: result.audit.runId },
      });
    }
    reply.code(result.status);
    return result.body;
  });
}
