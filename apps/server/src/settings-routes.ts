import { stampEarlierRecords } from '@openldr/db';
import type { FastifyInstance, FastifyReply } from 'fastify';
import { z } from 'zod';
import { readFile } from 'node:fs/promises';
import type { AppContext } from '@openldr/bootstrap';
import { dangerResetDashboards, dangerFactoryReset, dangerClearAudit, getSyncConfig, setSyncConfig, enrollSite, listSites, rotateSite, revokeSite, mergePatients, listSiteHealth, getSiteHealth, getSitePlan, saveSitePlan, copySitePlan, addSiteJob, listSiteJobs, revealJobPassword, type JobRequester } from '@openldr/bootstrap';
import { LAB_IDENTITY_FIELDS, LAB_LOGO_MAX_BYTES, LAB_LOGO_MIME } from '@openldr/config';
import { requireCapability } from './rbac';
import { recordAudit, actorFromRequest } from './audit-helper';
import { readAppVersion } from './version';

// Sync routes: only status/activity/quarantine (read) map to sync.view per the mapping table;
// everything else — including the bare sync-config GET/PUT, divergence list/detail (detail
// carries PHI), the site list, and the central-certificate download — stays on sync.manage. These
// were previously uniformly lab_admin-only, so this is at most equally strict, never looser.
// Only declared identity keys are accepted; the service validates each VALUE (length, data-URI
// shape, image type). `.strict()` so a typo'd key is a 400 rather than a silently ignored write.
const LabIdentityPatchSchema = z.object({
  'lab.name': z.string().optional(),
  'lab.address': z.string().optional(),
  'lab.contact': z.string().optional(),
  'lab.logo': z.string().optional(),
  // The install's default facility register (canonical URI). See LAB_IDENTITY_FIELDS' entry for why
  // the studio renders it as a picker and never a text box.
  'lab.facilitySystem': z.string().optional(),
  // The civil timezone days are bucketed in for the monthly transmission grid. Rejected at write
  // time by validateLabIdentityValue when the runtime can't resolve it as an IANA zone.
  'lab.timezone': z.string().optional(),
  // The lab's country (ISO 3166-1 alpha-3). labIdentity.set refuses a code not in the country value set.
  'lab.country': z.string().optional(),
}).strict();

const FEATURE_FLAGS = { preHandler: requireCapability('settings.feature_flags') };
const EDIT_GENERAL = { preHandler: requireCapability('settings.edit_general') };
const DANGER_ZONE = { preHandler: requireCapability('settings.danger_zone') };
const SYNC_VIEW = { preHandler: requireCapability('sync.view') };
const CENTRAL_MANAGE = { preHandler: requireCapability('central.manage') };
const SYNC_MANAGE = { preHandler: requireCapability('sync.manage') };

// Duck-type by error name — robust across module/bundle boundaries and consistent with the
// `IdentityAdminNotConfiguredError` handling in users-routes (that class lives in @openldr/ports,
// which apps/server intentionally does not depend on, so name-based detection is the shared idiom).
function errName(e: unknown): string | null {
  return e instanceof Error ? e.name : null;
}

export interface DangerDeps {
  resetDashboards: (ctx: AppContext) => Promise<void>;
  factoryReset: (ctx: AppContext) => Promise<void>;
  clearAudit: (ctx: AppContext) => Promise<void>;
}

// Delegate to the shared bootstrap orchestrations so the CLI (`openldr settings danger …`) and
// the HTTP route run identical code. Injectable so settings-routes.test.ts can stub them.
const defaultDeps: DangerDeps = {
  resetDashboards: dangerResetDashboards,
  factoryReset: dangerFactoryReset,
  clearAudit: dangerClearAudit,
};

/** Which keys differ between two identity snapshots — audited instead of the values, so a
 *  256KB logo data URI never lands in an audit row. */
function changedKeys(a: Record<string, string>, b: Record<string, string>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) {
    if (a[k] !== b[k]) out[k] = k === 'lab.logo' ? `<${(a[k] ?? '').length} chars>` : (a[k] ?? '');
  }
  return out;
}

export function registerSettingsRoutes(app: FastifyInstance<any, any, any, any>, ctx: AppContext, deps: DangerDeps = defaultDeps): void {
  app.get('/api/settings/flags', FEATURE_FLAGS, async () => ctx.featureFlags.all());

  // The issuing laboratory's letterhead identity. NOT secrets, so unlike the `sync.*` keys these
  // are returned in full — the logo data URI included, because the designer canvas renders it.
  // Read is gated on `reports.view` rather than `settings.edit_general`: every report author needs
  // the letterhead to preview a design, and it is printed on documents that leave the building.
  // Returns the field DEFINITIONS alongside the values, exactly as the feature-flag route does:
  // `@openldr/config` re-exports an env loader that reads process.env, so it is not browser-safe
  // and studio must not import the registry directly. The logo limits ride along for the same
  // reason — the client validates the upload before sending, from ONE source of truth.
  app.get('/api/settings/lab', { preHandler: requireCapability('reports.view') }, async () => ({
    // `source` rides along so the studio knows which fields must be PICKED rather than typed —
    // omitted (not `null`) when absent, so the client's optional property stays optional.
    fields: LAB_IDENTITY_FIELDS.map((f) => ({
      id: f.id, labelKey: f.labelKey, multiline: f.multiline ?? false,
      ...(f.source ? { source: f.source } : {}),
      ...(f.valueSetUrl ? { valueSetUrl: f.valueSetUrl } : {}),
    })),
    values: await ctx.labIdentity.all(),
    logo: { maxBytes: LAB_LOGO_MAX_BYTES, mimeTypes: LAB_LOGO_MIME },
  }));

  app.put('/api/settings/lab', EDIT_GENERAL, async (req, reply) => {
    const p = LabIdentityPatchSchema.safeParse(req.body);
    if (!p.success) { reply.code(400); return { error: p.error.message }; }
    const before = await ctx.labIdentity.all();
    const errors = await ctx.labIdentity.set(p.data, req.user?.id ?? null);
    if (errors.length) { reply.code(400); return { error: 'invalid lab identity', details: errors }; }
    const after = await ctx.labIdentity.all();
    // The logo is a multi-hundred-KB data URI; auditing the VALUE would bloat every audit row and
    // tell a reader nothing. Record which keys changed instead.
    await recordAudit(ctx, req, {
      action: 'settings.lab.update', entityType: 'settings', entityId: 'lab',
      before: changedKeys(before, after), after: changedKeys(after, before),
    });
    return after;
  });

  // Lab⇄central sync config — writes the discrete `sync.*` app_settings keys the sync workers read
  // (client secret encrypted + write-only). Admin-only + audited, mirrored by `openldr settings sync …`.
  app.get('/api/settings/sync', SYNC_MANAGE, async () =>
    getSyncConfig(ctx.appSettings),
  );

  app.put('/api/settings/sync', SYNC_MANAGE, async (req, reply) => {
    const before = await getSyncConfig(ctx.appSettings);
    let after;
    try {
      after = await setSyncConfig(ctx.appSettings, req.body, req.user?.id ?? null, ctx.encryptSecret, {
        stampEarlierRecords: (siteId) => stampEarlierRecords(ctx.internalDb, siteId),
      });
    } catch (e) {
      reply.code(400);
      return { error: e instanceof Error ? e.message : 'invalid sync config' };
    }
    await recordAudit(ctx, req, {
      action: 'settings.sync.update', entityType: 'app_setting', entityId: 'sync.*',
      metadata: { before, after },
    });
    // Apply the new config to the live workers so enable/disable/reconfigure takes effect without a
    // restart. Best-effort: a reconcile failure must not fail the save (the config IS persisted; the
    // next boot / next save reconciles). Logged for visibility.
    try { await ctx.syncRuntime.reconcile(); }
    catch (err) { ctx.logger.warn({ err }, 'sync: reconcile after settings save failed'); }
    return after;
  });

  // Live sync status + manual trigger (T6). User-authed under /api/settings/* (admin-only) — NOT under
  // /api/sync/* (that surface is machine-cred and skips the user auth gate). status() is always present
  // on ctx.sync even when sync is disabled; `now` refuses (409) when disabled so it never no-ops silently.
  app.get('/api/settings/sync/status', SYNC_VIEW, async () => ctx.sync.status());

  app.post('/api/settings/sync/now', SYNC_MANAGE, async (req, reply) => {
    const s = await ctx.sync.status();
    if (!s.enabled) { reply.code(409); return { triggered: false, reason: 'disabled' }; }
    ctx.sync.triggerNow();
    await recordAudit(ctx, req, { action: 'settings.sync.now', entityType: 'app_settings', entityId: 'sync', metadata: {} });
    return { triggered: true };
  });

  // Track A: recent sync activity feed (bounded, high-signal). Admin-only, user-authed. Optional
  // ?direction=push|pull|amend filter. Populated by the sync runners, not by routes.
  app.get('/api/settings/sync/activity', SYNC_VIEW, async (req) => {
    const q = req.query as { direction?: string };
    const direction =
      q.direction === 'push' || q.direction === 'pull' || q.direction === 'amend' ? q.direction : undefined;
    return ctx.syncActivity.list({ direction, limit: 50 });
  });

  // Sync S7-A: list quarantined poison-bulk records (lab_admin, user-authed).
  app.get('/api/settings/sync/quarantine', SYNC_VIEW, async () => ctx.sync.listQuarantine());

  // Sync S7-A: manually retry a quarantined bulk entity — clears + re-syncs it by url.
  app.post('/api/settings/sync/quarantine/retry', SYNC_MANAGE, async (req, reply) => {
    const b = (req.body ?? {}) as { entityType?: unknown; entityId?: unknown };
    if (typeof b.entityType !== 'string' || !b.entityType || typeof b.entityId !== 'string' || !b.entityId) {
      return reply.code(400).send({ error: 'entityType and entityId are required' });
    }
    const result = await ctx.sync.retryQuarantine(b.entityType, b.entityId);
    await recordAudit(ctx, req, { action: 'settings.sync.quarantine.retry', entityType: b.entityType, entityId: b.entityId, metadata: { ok: result.ok } });
    // The `return` on each send is load-bearing, not style — see the comment block in sync-routes.ts.
    // With compression registered globally, a bare `reply.send(x)` in an async handler resolves to
    // undefined before an async (gzipped) send has written, so Fastify re-sends undefined and clobbers
    // the body. These payloads are under the 1KB threshold today, but that's an assumption that drifts.
    if (!result.ok && (result.error ?? '').includes('not enabled')) return reply.code(409).send(result);
    return reply.code(200).send(result);
  });

  // Sync S7: same-version divergence — applyRemote found a history row at this version whose content
  // DIFFERS from the incoming record, kept the local copy, and recorded what it dropped. Detect-and-
  // surface only: an operator inspects, decides, and (if central should win) re-authors at max+1 via
  // POST /api/settings/sync/amend, then clears. lab_admin + user-authed, deliberately NOT under
  // /api/sync/* (that surface is machine-cred).
  //
  // LIST is PHI-FREE (the store does not select incoming_body). This is the surface a UI lands on;
  // reading the dropped result content requires the explicit detail call below, which is audited.
  app.get('/api/settings/sync/divergences', SYNC_MANAGE, async () =>
    ctx.sync.listDivergences(),
  );

  // DETAIL returns incomingBody = the dropped content = PHI. Audited for that reason, even though the
  // audit row itself carries only the key.
  app.get('/api/settings/sync/divergences/:resourceType/:resourceId/:version', SYNC_MANAGE, async (req, reply) => {
    const p = req.params as { resourceType: string; resourceId: string; version: string };
    const version = Number(p.version);
    if (!Number.isInteger(version) || version < 1) {
      return reply.code(400).send({ error: 'version must be a positive integer' });
    }
    const row = await ctx.sync.getDivergence(p.resourceType, p.resourceId, version);
    if (!row) return reply.code(404).send({ error: 'divergence not found' });
    await recordAudit(ctx, req, {
      action: 'settings.sync.divergence.view',
      entityType: p.resourceType,
      entityId: p.resourceId,
      metadata: { version },
    });
    // The `return` on each send is load-bearing, not style — see the comment block in sync-routes.ts.
    // This payload carries a full FHIR body and WILL cross the 1KB compress threshold.
    return reply.code(200).send(row);
  });

  // Clearing is the ONLY lifecycle a divergence has (spec decision 3): nothing auto-resolves it. A
  // later higher version arriving would tell you the disagreement ENDED, not that the RIGHT content
  // won — auto-closing on that would reintroduce the silent loss this slice exists to eliminate.
  app.post('/api/settings/sync/divergences/:resourceType/:resourceId/:version/clear', SYNC_MANAGE, async (req, reply) => {
    const p = req.params as { resourceType: string; resourceId: string; version: string };
    const version = Number(p.version);
    if (!Number.isInteger(version) || version < 1) {
      return reply.code(400).send({ error: 'version must be a positive integer' });
    }
    // 404 rather than a silent success: a double-clear should tell the operator the row is already gone.
    const row = await ctx.sync.getDivergence(p.resourceType, p.resourceId, version);
    if (!row) return reply.code(404).send({ error: 'divergence not found' });

    await ctx.sync.clearDivergence(p.resourceType, p.resourceId, version);
    // Audit AFTER the clear commits (S4d precedent): a recordAudit throw must not fail an operation
    // that already succeeded. PHI-free — the key only, never the body we just discarded.
    await recordAudit(ctx, req, {
      action: 'settings.sync.divergence.clear',
      entityType: p.resourceType,
      entityId: p.resourceId,
      metadata: { version },
    });
    return reply.code(204).send();
  });

  // POST /api/settings/sync/amend — a central operator amends a lab-owned result (Sync S6a). User-authed
  // + lab_admin (this is a central-side authoring action), deliberately NOT under /api/sync/* (that
  // surface is machine-cred). fhirStore.amend does the transactional version-bump + Provenance + outbox
  // write, keeping the owning lab's site_id; the amendment then flows down that lab's pull-amendments
  // stream. Audited SECRET/PHI-free: resource reference + new version only.
  app.post('/api/settings/sync/amend', SYNC_MANAGE, async (req, reply) => {
    const b = (req.body ?? {}) as { resourceType?: unknown; id?: unknown; status?: unknown; reason?: unknown; patch?: unknown; agent?: unknown; activity?: unknown };
    if (typeof b.resourceType !== 'string' || !b.resourceType || typeof b.id !== 'string' || !b.id || typeof b.status !== 'string' || !b.status) {
      return reply.code(400).send({ error: 'resourceType, id and status are required' });
    }
    try {
      const result = await ctx.fhirStore.amend({
        resourceType: b.resourceType,
        id: b.id,
        status: b.status,
        reason: typeof b.reason === 'string' ? b.reason : undefined,
        patch: b.patch && typeof b.patch === 'object' ? (b.patch as Record<string, unknown>) : undefined,
        agent: typeof b.agent === 'string' && b.agent ? b.agent : 'central',
        activity: typeof b.activity === 'string' && b.activity ? b.activity : undefined,
      });
      await recordAudit(ctx, req, {
        action: 'settings.sync.amend',
        entityType: b.resourceType,
        entityId: b.id,
        metadata: { version: result.version, provenanceId: result.provenanceId, siteId: result.siteId, activity: typeof b.activity === 'string' && b.activity ? b.activity : 'amend' },
      });
      return reply.code(200).send(result); // `return` is load-bearing — see sync-routes.ts's comment block
    } catch (e) {
      const name = e instanceof Error ? e.name : '';
      if (name === 'ResourceNotFoundError') return reply.code(404).send({ error: 'resource not found' });
      if (name === 'NotLabOwnedError') return reply.code(409).send({ error: 'resource is not lab-owned' });
      if (name === 'UnsupportedResourceTypeError') return reply.code(400).send({ error: 'resource type is not amendable' });
      throw e; // unknown → 500 via the global handler
    }
  });

  // POST /api/settings/sync/merge-patient — intra-lab patient merge (Sync S6b). lab_admin, user-authed.
  // Delegates to the bootstrap orchestrator (enumerate refs + atomic cascade); the merge then flows down
  // the owning lab's amendment stream. Audited PHI-free: patient ids + counts only.
  app.post('/api/settings/sync/merge-patient', SYNC_MANAGE, async (req, reply) => {
    const b = (req.body ?? {}) as { survivorId?: unknown; duplicateId?: unknown; reason?: unknown; agent?: unknown };
    if (typeof b.survivorId !== 'string' || !b.survivorId || typeof b.duplicateId !== 'string' || !b.duplicateId) {
      return reply.code(400).send({ error: 'survivorId and duplicateId are required' });
    }
    try {
      const result = await mergePatients(ctx, {
        survivorId: b.survivorId, duplicateId: b.duplicateId,
        reason: typeof b.reason === 'string' ? b.reason : undefined,
        agent: typeof b.agent === 'string' && b.agent ? b.agent : 'central',
      });
      await recordAudit(ctx, req, {
        action: 'settings.sync.merge', entityType: 'Patient', entityId: b.duplicateId,
        metadata: { survivorId: result.survivorId, duplicateId: result.duplicateId, repointed: result.repointed, provenanceId: result.provenanceId },
      });
      return reply.code(200).send(result); // `return` is load-bearing — see sync-routes.ts's comment block
    } catch (e) {
      const name = e instanceof Error ? e.name : '';
      if (name === 'SamePatientError') return reply.code(400).send({ error: 'survivor and duplicate are the same patient' });
      if (name === 'PatientNotFoundError') return reply.code(404).send({ error: 'patient not found' });
      if (name === 'CrossSiteMergeError') return reply.code(409).send({ error: 'patients are not owned by the same site' });
      throw e; // unknown → 500 via the global handler
    }
  });

  // ------------------------------------------------------------------
  // Sync S4d enrollment (central mints lab clients). Admin-only + audited, under /api/settings/*
  // (user-authed) — deliberately NOT under /api/sync/* (that surface is machine-cred + skips the
  // user auth gate). The client secret is returned ONCE in the enroll/rotate response body (over
  // HTTPS); no GET ever returns it and it is never written to the audit log.
  // ------------------------------------------------------------------
  app.post('/api/settings/sync/enroll', SYNC_MANAGE, async (req, reply) => {
    const body = (req.body ?? {}) as { siteId?: string; name?: string | null; centralUrl?: string };
    if (!body.siteId) { reply.code(400); return { error: 'siteId required' }; }
    if (!body.centralUrl) { reply.code(400); return { error: 'centralUrl required' }; }
    // Wrap ONLY the orchestrator + error→status mapping in the try. Audit runs after the try
    // succeeds so an audit failure can never turn a completed enrollment into a 500 — that would
    // lose the one-time client secret to the caller and a retry would hit AlreadyEnrolledError.
    let r;
    try {
      r = await enrollSite(ctx, {
        siteId: body.siteId,
        name: body.name || null,
        centralUrl: body.centralUrl,
        actor: req.user?.id ?? null,
      });
    } catch (e) {
      switch (errName(e)) {
        case 'AlreadyEnrolledError': reply.code(409); return { error: e instanceof Error ? e.message : 'already enrolled' };
        case 'InvalidSiteIdError': reply.code(400); return { error: e instanceof Error ? e.message : 'invalid site id' };
        case 'MissingCentralUrlError': reply.code(400); return { error: 'centralUrl required' };
        case 'IdentityAdminNotConfiguredError': reply.code(503); return { error: 'identity provider admin client is not configured' };
        default: throw e;
      }
    }
    await recordAudit(ctx, req, {
      action: 'settings.sync.enroll', entityType: 'sync_site', entityId: body.siteId,
      metadata: { clientId: r.clientId },
    });
    return r;
  });

  app.get('/api/settings/sync/sites', SYNC_MANAGE, async () => listSites(ctx));

  // Central management slice 1: each enrolled site's latest report and health, for IT at central.
  app.get('/api/settings/sync/site-health', CENTRAL_MANAGE, async () => listSiteHealth(ctx));
  app.get('/api/settings/sync/site-health/:siteId', CENTRAL_MANAGE, async (req, reply) => {
    const { siteId } = req.params as { siteId: string };
    const row = await getSiteHealth(ctx, siteId);
    if (!row) return reply.code(404).send({ error: `site not found: ${siteId}` });
    return row;
  });

  // Central management slice 2: the plan IT keeps for each site.
  const planError = (e: unknown, reply: FastifyReply) => {
    const name = e instanceof Error ? e.name : '';
    if (name === 'InvalidPlanError') return reply.code(400).send({ error: 'invalid plan' });
    if (name === 'SiteNotFoundError' || name === 'NoPlanError') return reply.code(404).send({ error: (e as Error).message });
    throw e;
  };
  app.get('/api/settings/sync/sites/:siteId/plan', CENTRAL_MANAGE, async (req, reply) => {
    const { siteId } = req.params as { siteId: string };
    try { return await getSitePlan(ctx, siteId); } catch (e) { return planError(e, reply); }
  });
  app.put('/api/settings/sync/sites/:siteId/plan', CENTRAL_MANAGE, async (req, reply) => {
    const { siteId } = req.params as { siteId: string };
    try { return await saveSitePlan(ctx, siteId, req.body, actorFromRequest(req)); } catch (e) { return planError(e, reply); }
  });
  app.post('/api/settings/sync/sites/:siteId/plan/copy-from/:fromSiteId', CENTRAL_MANAGE, async (req, reply) => {
    const { siteId, fromSiteId } = req.params as { siteId: string; fromSiteId: string };
    try { return await copySitePlan(ctx, fromSiteId, siteId, actorFromRequest(req)); } catch (e) { return planError(e, reply); }
  });

  // Central management slice 3: user jobs for a site. A password is read once, by the user who
  // asked, and never cached.
  const requesterOf = (req: { user?: { id: string; username: string } }, audit: ReturnType<typeof actorFromRequest>): JobRequester => ({
    key: `user:${req.user!.id}`, id: req.user!.id, name: req.user!.username, audit,
  });
  const jobError = (e: unknown, reply: FastifyReply) => {
    const name = e instanceof Error ? e.name : '';
    if (name === 'InvalidJobError') return reply.code(400).send({ error: 'invalid job' });
    if (name === 'SiteNotFoundError' || name === 'JobNotFoundError') return reply.code(404).send({ error: (e as Error).message });
    if (name === 'TooManyJobsError') return reply.code(409).send({ error: (e as Error).message });
    if (name === 'NotYourPasswordError') return reply.code(403).send({ error: (e as Error).message });
    if (name === 'PasswordGoneError') return reply.code(410).send({ error: (e as Error).message });
    throw e;
  };
  const JOB_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  // A small whole number from the query, or the default when absent; null when it is anything else.
  const wholeIn = (raw: string | undefined, dflt: number, min: number, max: number): number | null => {
    if (raw === undefined) return dflt;
    if (!/^\d{1,6}$/.test(raw)) return null;
    const n = Number(raw);
    return n >= min && n <= max ? n : null;
  };
  app.get('/api/settings/sync/sites/:siteId/jobs', CENTRAL_MANAGE, async (req, reply) => {
    const { siteId } = req.params as { siteId: string };
    const q = req.query as { page?: string; pageSize?: string };
    const pageSize = wholeIn(q.pageSize, 25, 1, 100);
    const page = wholeIn(q.page, 0, 0, 10_000);
    if (pageSize === null || page === null) return reply.code(400).send({ error: 'page and pageSize must be small whole numbers' });
    try { return await listSiteJobs(ctx, siteId, { offset: page * pageSize, limit: pageSize }, new Date(), `user:${req.user!.id}`); } catch (e) { return jobError(e, reply); }
  });
  app.post('/api/settings/sync/sites/:siteId/jobs', CENTRAL_MANAGE, async (req, reply) => {
    const { siteId } = req.params as { siteId: string };
    try { return reply.code(201).send(await addSiteJob(ctx, siteId, req.body, requesterOf(req, actorFromRequest(req)))); } catch (e) { return jobError(e, reply); }
  });
  app.post('/api/settings/sync/sites/:siteId/jobs/:jobId/password', CENTRAL_MANAGE, async (req, reply) => {
    const { siteId, jobId } = req.params as { siteId: string; jobId: string };
    reply.header('cache-control', 'no-store');
    if (!JOB_ID.test(jobId)) return reply.code(400).send({ error: 'invalid job id' });
    try {
      const temporaryPassword = await revealJobPassword(ctx, siteId, jobId, requesterOf(req, actorFromRequest(req)));
      return reply.code(200).send({ temporaryPassword });
    } catch (e) { return jobError(e, reply); }
  });

  // Serve this server's public TLS cert (PEM) so a remote lab can trust a self-signed central. The
  // cert is public (presented in every TLS handshake) but the route is lab_admin like the rest of
  // /api/settings/*. Path = TLS_CERT_PATH (installer-mounted fullchain.pem). No AppError/appError
  // here: this file's own convention (see the divergence/enroll/danger routes above) is a plain
  // reply.code(status).send({ error }) body, not the catalog — mirrored rather than introduced.
  app.get('/api/settings/sync/central-certificate', SYNC_MANAGE, async (_req, reply) => {
    const path = ctx.cfg.TLS_CERT_PATH;
    if (!path) return reply.code(404).send({ error: 'no TLS certificate is configured (set TLS_CERT_PATH / mount the cert)' });
    let pem: string;
    try {
      pem = await readFile(path, 'utf8');
    } catch {
      return reply.code(404).send({ error: 'configured TLS certificate file was not found' });
    }
    reply.header('content-type', 'application/x-pem-file');
    reply.header('content-disposition', 'attachment; filename="central-certificate.pem"');
    // The `return` on the send is load-bearing, not style — see the comment block in sync-routes.ts:
    // with compression registered globally, a bare `reply.send(x)` in an async handler resolves to
    // undefined before an async (gzipped) send has written, so Fastify re-sends undefined and
    // clobbers the body.
    return reply.send(pem);
  });

  app.post('/api/settings/sync/sites/:siteId/rotate', SYNC_MANAGE, async (req, reply) => {
    const { siteId } = req.params as { siteId: string };
    // Audit after the try (see enroll) so an audit failure never masks a successful rotation and
    // loses the one-time regenerated secret.
    let r;
    try {
      r = await rotateSite(ctx, siteId);
    } catch (e) {
      switch (errName(e)) {
        case 'SiteNotFoundError': reply.code(404); return { error: e instanceof Error ? e.message : 'site not found' };
        case 'IdentityAdminNotConfiguredError': reply.code(503); return { error: 'identity provider admin client is not configured' };
        default: throw e;
      }
    }
    await recordAudit(ctx, req, {
      action: 'settings.sync.rotate', entityType: 'sync_site', entityId: siteId,
      metadata: { clientId: r.clientId },
    });
    return r;
  });

  app.post('/api/settings/sync/sites/:siteId/revoke', SYNC_MANAGE, async (req, reply) => {
    const { siteId } = req.params as { siteId: string };
    try {
      await revokeSite(ctx, siteId);
    } catch (e) {
      if (errName(e) === 'IdentityAdminNotConfiguredError') { reply.code(503); return { error: 'identity provider admin client is not configured' }; }
      throw e;
    }
    await recordAudit(ctx, req, { action: 'settings.sync.revoke', entityType: 'sync_site', entityId: siteId, metadata: {} });
    return { revoked: true };
  });

  app.put('/api/settings/flags/:key', FEATURE_FLAGS, async (req, reply) => {
    const { key } = req.params as { key: string };
    const { value } = req.body as { value: boolean };
    const after = Boolean(value);
    const before = await ctx.featureFlags.get(key);
    await ctx.featureFlags.set(key, after, req.user?.id ?? null);
    await recordAudit(ctx, req, {
      action: 'settings.flag.update', entityType: 'app_setting', entityId: key,
      metadata: { key, before, after },
    });
    reply.code(200);
    return { key, value: after };
  });

  // Admin-tunable number settings (operational limits). Admin-only + audited, mirrored by
  // `openldr settings numbers …`.
  app.get('/api/settings/numbers', EDIT_GENERAL, async () =>
    ctx.numberSettings.all(),
  );

  app.put('/api/settings/numbers/:key', EDIT_GENERAL, async (req, reply) => {
    const { key } = req.params as { key: string };
    const { value } = req.body as { value: number };
    const before = await ctx.numberSettings.get(key).catch(() => null);
    let after: number;
    try {
      after = await ctx.numberSettings.set(key, Number(value), req.user?.id ?? null);
    } catch (e) {
      reply.code(400);
      return { error: e instanceof Error ? e.message : 'invalid number setting' };
    }
    await recordAudit(ctx, req, {
      action: 'settings.number.update', entityType: 'app_setting', entityId: key,
      metadata: { key, before, after },
    });
    return { key, value: after };
  });

  // FHIR validation strictness (Task 9) — admin-tunable gate level read by createValidationStrictness.
  // Admin-only + audited, same shape as the flags/numbers routes above.
  app.get('/api/settings/validation', EDIT_GENERAL, async () =>
    ({ strictness: await ctx.validationStrictness.get() }),
  );

  app.put('/api/settings/validation', EDIT_GENERAL, async (req, reply) => {
    const body = req.body as { strictness?: string };
    const levels = ['low', 'medium', 'high'];
    if (!body?.strictness || !levels.includes(body.strictness)) {
      reply.code(400);
      return { error: 'invalid strictness' };
    }
    const before = await ctx.validationStrictness.get();
    const level = body.strictness as 'low' | 'medium' | 'high';
    await ctx.validationStrictness.set(level, req.user?.id ?? null);
    await recordAudit(ctx, req, {
      action: 'settings.validation_strictness', entityType: 'app_setting', entityId: 'validation.strictness',
      before: { strictness: before }, after: { strictness: level },
    });
    return { strictness: level };
  });

  // ------------------------------------------------------------------
  // Update notice. The READ sits at /api/update rather than under /api/settings/* and carries no
  // capability guard, exactly like /api/config: the version line and the bell entry are for every
  // signed-in user, and gating it on settings.edit_general would blank both for everyone else. It
  // returns cached state only — nothing here fetches, pulls an image, or restarts anything.
  //
  // Its own catch, same shape as the bell's in notification-routes.ts: a store blip must degrade
  // to "cannot tell" rather than 500. The studio's catch turns a 500 into `update = null`, which
  // silently omits the whole check-state block — the operator would see nothing at all.
  app.get('/api/update', async () => {
    const running = readAppVersion();
    try {
      return await ctx.updateCheck.read(running);
    } catch (err) {
      ctx.logger.error({ err }, 'update state read failed');
      return {
        // `enabled: true` is what the store itself defaults to when the key is absent; the switch
        // stays visible so an admin can still act. Everything else says "unknown", and lastError
        // is what makes the card admit that rather than imply the install is current.
        enabled: true,
        running,
        latestVersion: null,
        releasedAt: null,
        notesUrl: null,
        firstSeenAt: null,
        lastCheckedAt: null,
        lastError: 'update state could not be read',
        updateAvailable: false,
      };
    }
  });

  // The SWITCH is admin-only and audited, same shape as the validation/number settings above.
  app.put('/api/settings/update', EDIT_GENERAL, async (req, reply) => {
    const body = (req.body ?? {}) as { enabled?: unknown };
    // Strict boolean: a string 'false' would otherwise be truthy and turn the check ON while the
    // operator believed they had turned it off.
    if (typeof body.enabled !== 'boolean') {
      return reply.code(400).send({ error: 'enabled must be a boolean' });
    }
    const before = (await ctx.updateCheck.read(readAppVersion())).enabled;
    await ctx.updateCheck.setEnabled(body.enabled, req.user?.id ?? null);
    await recordAudit(ctx, req, {
      action: 'settings.update_check', entityType: 'app_setting', entityId: 'update.enabled',
      before: { enabled: before }, after: { enabled: body.enabled },
    });
    // The `return` on the send is load-bearing, not style — see the comment block in sync-routes.ts.
    return reply.send({ enabled: body.enabled });
  });

  const DANGER: Record<string, keyof DangerDeps> = {
    'reset-dashboards': 'resetDashboards',
    'factory-reset': 'factoryReset',
    'clear-audit': 'clearAudit',
  };

  app.post('/api/settings/danger/:action', DANGER_ZONE, async (req, reply) => {
    const { action } = req.params as { action: string };
    const fn = DANGER[action];
    if (!fn) { reply.code(404); return { error: 'unknown action' }; }
    let ok = true;
    try {
      await deps[fn](ctx);
    } catch (e) {
      ok = false;
      throw e;
    } finally {
      // Record the attempt regardless of outcome — a partial factory-reset (tables wiped, reseed
      // errors) must still leave an audit trace. `ok` distinguishes success from failure.
      await recordAudit(ctx, req, {
        action: `settings.danger.${action}`, entityType: 'app_settings', entityId: 'internal-db',
        metadata: { action, ok },
      });
    }
    reply.code(200);
    return { ok: true, action };
  });
}
