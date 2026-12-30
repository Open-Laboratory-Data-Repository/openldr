import { readFile } from 'node:fs/promises';
import {
  createAppContext,
  enrollSite,
  listSites,
  listSiteHealth,
  getSiteHealth,
  getSitePlan,
  saveSitePlan,
  copySitePlan,
  rotateSite,
  revokeSite,
  exportPushBundle,
  importPushBundle,
  exportPullBundle,
  importPullBundle,
  mergePatients,
  recordAuditEvent,
} from '@openldr/bootstrap';
import { unpackBundle } from '@openldr/sync';
import type { AppContext, SyncDirectionStatus, TickResult } from '@openldr/bootstrap';
import { loadConfig } from '@openldr/config';
import { redactError } from './redact-error';
import { cliActor, servedCaller } from './cli-actor';

// `openldr sync status|now` — surfaces the live SyncHandle (status + runNow) that the server
// exposes under /api/settings/sync/*. Distinct from `openldr settings sync …`, which edits the stored
// config. Both build a full AppContext so the handle sees the same workers/cursors the server would.
//
// `openldr sync enroll|list|rotate|revoke` — central-side lab enrollment (Sync S4d). These call the
// same enrollment orchestrator the HTTP settings endpoints use; the client secret is printed ONCE at
// enroll/rotate and is NEVER stored, so `sync list` can only ever show metadata.

interface JsonOpt { json: boolean }

function emit(json: boolean, payload: unknown, human: string): void {
  process.stdout.write(json ? JSON.stringify(payload, null, 2) + '\n' : human + '\n');
}

// Report a handled failure: JSON mode → a machine-readable {error} on stdout, text mode → stderr.
// Returns 1 so callers can `return fail(...)` and set the exit code in one line.
function fail(json: boolean, message: string): number {
  if (json) process.stdout.write(JSON.stringify({ error: message }, null, 2) + '\n');
  else process.stderr.write(message + '\n');
  return 1;
}

/** Fills in what the server last recorded for a direction. This command runs in its own process, so
 *  the times and errors that the server keeps in memory are empty here. The server also stores each
 *  sync that moved records and each failure, and those rows are read instead. */
async function withStored(ctx: AppContext, name: 'push' | 'pull', d: SyncDirectionStatus | null): Promise<SyncDirectionStatus | null> {
  if (!d) return d;
  const rows = await ctx.syncActivity.list({ direction: name, limit: 200 }); // newest first
  const failed = rows.find((r) => r.event === 'failed');
  const synced = rows.find((r) => r.event === 'synced');
  return {
    ...d,
    lastSuccessAt: d.lastSuccessAt ?? synced?.occurredAt ?? null,
    ...(d.lastErrorAt === null && failed ? { lastErrorAt: failed.occurredAt, lastError: failed.error ?? 'sync failed' } : {}),
  };
}

/** The last failure, unless records moved after it. A check that found nothing to move is not
 *  stored, so the line says when it failed and not that it still fails. */
function errorLines(name: string, d: SyncDirectionStatus | null): string[] {
  if (!d?.lastErrorAt || (d.lastSuccessAt && d.lastSuccessAt > d.lastErrorAt)) return [];
  return [`${name} last error = ${d.lastErrorAt} · ${safe(d.lastError ?? '')}`];
}

export async function runSyncStatus(opts: JsonOpt): Promise<number> {
  const ctx = await createAppContext(loadConfig());
  try {
    const live = await ctx.sync.status();
    const [push, pull] = await Promise.all([withStored(ctx, 'push', live.push), withStored(ctx, 'pull', live.pull)]);
    const s = { ...live, push, pull };
    emit(opts.json, s, [
      `enabled = ${s.enabled}`,
      `mode = ${s.mode}`,
      `central = ${s.centralUrl || '-'}`,
      `site = ${s.siteId || '-'}`,
      `push = ${s.push ? `${s.push.running ? 'running' : 'idle'} · seq ${s.push.lastSeq}${s.push.lastSyncedAt ? ` · ${s.push.lastSyncedAt}` : ''}` : 'not started'}`,
      `pull = ${s.pull ? `${s.pull.running ? 'running' : 'idle'} · seq ${s.pull.lastSeq}${s.pull.lastSyncedAt ? ` · ${s.pull.lastSyncedAt}` : ''}` : 'not started'}`,
      `pendingPush = ${s.pendingPush}`,
      ...errorLines('push', push),
      ...errorLines('pull', pull),
    ].join('\n'));
    return 0;
  } finally {
    await ctx.close();
  }
}

export async function runSyncNow(opts: JsonOpt): Promise<number> {
  const ctx = await createAppContext(loadConfig());
  try {
    const s = await ctx.sync.status();
    if (!s.enabled) {
      emit(opts.json, { triggered: false, reason: 'disabled' }, 'sync is disabled — nothing to trigger');
      return 1;
    }
    await recordAuditEvent(ctx, cliActor(), {
      action: 'settings.sync.now',
      entityType: 'app_settings',
      entityId: 'sync',
      metadata: {},
    });
    // Wait for the cycles. This command runs in its own process and closes its database when it ends,
    // so a cycle it only triggered failed afterwards, while the command had already said it worked.
    const r = await ctx.sync.runNow();
    const line = (d: TickResult | null): string => {
      if (!d) return 'not run on this node';
      if (d.outcome === 'failed') return `failed: ${d.error ?? 'see the server log'}`;
      if (d.outcome === 'busy') return 'already running; try again when it ends';
      // A drain stops at its time limit with work left; the next run or the schedule sends the rest.
      if (d.outcome === 'progressed') return `stopped at the time limit, ${d.applied} applied, more waiting`;
      return `done, ${d.applied} applied`;
    };
    const ok = [r.push, r.pull].every((d) => !d || d.outcome === 'drained' || d.outcome === 'progressed');
    emit(opts.json, { ok, push: r.push, pull: r.pull }, [`push = ${line(r.push)}`, `pull = ${line(r.pull)}`].join('\n'));
    return ok ? 0 : 1;
  } finally {
    await ctx.close();
  }
}

// `openldr sync quarantine list|retry` — inspect + retry poison-bulk quarantine (Sync S7-A). Runs on the lab.
export async function runSyncQuarantineList(opts: JsonOpt): Promise<number> {
  const ctx = await createAppContext(loadConfig());
  try {
    const rows = await ctx.sync.listQuarantine();
    if (opts.json) {
      emit(true, rows, '');
      return 0;
    }
    if (rows.length === 0) {
      process.stdout.write('no quarantined records\n');
      return 0;
    }
    for (const r of rows) {
      process.stdout.write(`${r.status.padEnd(11)} ${r.entityType}  ${r.entityId}  attempts=${r.attempts}  ${r.lastError ?? ''}\n`);
    }
    return 0;
  } finally {
    await ctx.close();
  }
}

export async function runSyncQuarantineRetry(entityType: string, entityId: string, opts: JsonOpt): Promise<number> {
  const ctx = await createAppContext(loadConfig());
  try {
    const result = await ctx.sync.retryQuarantine(entityType, entityId);
    emit(opts.json, result, result.ok ? `retried ${entityType} ${entityId}` : `retry failed: ${result.error ?? 'unknown'}`);
    return result.ok ? 0 : 1;
  } finally {
    await ctx.close();
  }
}

// `openldr sync divergence list|show|clear` — inspect + close same-version divergences (Sync S7).
// Runs on BOTH central and a lab: each side records what IT dropped, so each has its own rows.
//
// `list` is PHI-FREE (no bodies). `show` prints the dropped content — that is the point of it: on
// these links the peer holding the other copy may be unreachable for days, so the divergence must be
// diffable locally and offline.
export async function runSyncDivergenceList(opts: JsonOpt): Promise<number> {
  const ctx = await createAppContext(loadConfig());
  try {
    const rows = await ctx.sync.listDivergences();
    if (opts.json) {
      emit(true, rows, '');
      return 0;
    }
    if (rows.length === 0) {
      process.stdout.write('no divergences\n');
      return 0;
    }
    for (const r of rows) {
      process.stdout.write(
        `${r.resourceType}/${r.resourceId}  v${r.version}  site=${r.incomingSiteId}  local=${(r.localHash ?? 'tombstone').slice(0, 12)}  incoming=${(r.incomingHash ?? 'tombstone').slice(0, 12)}  ${r.detectedAt.toISOString()}\n`,
      );
    }
    return 0;
  } finally {
    await ctx.close();
  }
}

export async function runSyncDivergenceShow(resourceType: string, resourceId: string, version: number, opts: JsonOpt): Promise<number> {
  if (!Number.isInteger(version) || version < 1) return fail(opts.json, 'version must be a positive integer');
  const ctx = await createAppContext(loadConfig());
  try {
    const row = await ctx.sync.getDivergence(resourceType, resourceId, version);
    if (!row) {
      emit(opts.json, { ok: false, error: 'not found' }, `no divergence for ${resourceType}/${resourceId} v${version}`);
      return 1;
    }
    emit(opts.json, row, JSON.stringify(row, null, 2));
    return 0;
  } finally {
    await ctx.close();
  }
}

export async function runSyncDivergenceClear(resourceType: string, resourceId: string, version: number, opts: JsonOpt): Promise<number> {
  if (!Number.isInteger(version) || version < 1) return fail(opts.json, 'version must be a positive integer');
  const ctx = await createAppContext(loadConfig());
  try {
    // Mirror the endpoint: a double-clear reports honestly instead of silently succeeding.
    const row = await ctx.sync.getDivergence(resourceType, resourceId, version);
    if (!row) {
      emit(opts.json, { ok: false, error: 'not found' }, `no divergence for ${resourceType}/${resourceId} v${version}`);
      return 1;
    }
    await ctx.sync.clearDivergence(resourceType, resourceId, version);
    emit(opts.json, { ok: true }, `cleared ${resourceType}/${resourceId} v${version}`);
    return 0;
  } finally {
    await ctx.close();
  }
}

const SECRET_WARNING = '⚠ Store the client secret AND signing private key now — they will not be shown again.';

export async function runSyncEnroll(
  siteId: string,
  opts: { name?: string; centralUrl?: string; json?: boolean },
): Promise<number> {
  const json = opts.json ?? false;
  const centralUrl = opts.centralUrl;
  if (!centralUrl) return fail(json, 'central URL required (use --central-url)');

  const ctx = await createAppContext(loadConfig());
  try {
    // enrolledBy takes the account id, as the route passes it. Null outside served mode, as before.
    const result = await enrollSite(ctx, { siteId, name: opts.name ?? null, centralUrl, actor: servedCaller()?.id ?? null });
    await recordAuditEvent(ctx, cliActor(), {
      action: 'settings.sync.enroll',
      entityType: 'sync_site',
      entityId: siteId,
      metadata: { clientId: result.clientId },
    });
    emit(json, result, [
      SECRET_WARNING,
      '',
      `clientId          = ${result.clientId}`,
      `clientSecret      = ${result.clientSecret}`,
      `siteId            = ${result.siteId}`,
      `centralUrl        = ${result.centralUrl}`,
      `oidcIssuer        = ${result.oidcIssuer}`,
      `signingPrivateKey = ${result.signingPrivateKey}`,
      `centralPublicKey  = ${result.centralPublicKey}`,
    ].join('\n'));
    return 0;
  } catch (err) {
    switch (err instanceof Error ? err.name : '') {
      case 'AlreadyEnrolledError':
        return fail(json, 'site already enrolled — use `openldr sync rotate <siteId>` to issue a new secret');
      case 'InvalidSiteIdError':
        return fail(json, 'invalid site id (must match [a-z0-9][a-z0-9-]{0,62})');
      case 'MissingCentralUrlError':
        return fail(json, 'central URL required (use --central-url)');
      case 'IdentityAdminNotConfiguredError':
        return fail(json, 'Keycloak admin not configured — enrollment runs on the central instance');
      default:
        return fail(json, `sync enroll failed: ${redactError(err)}`);
    }
  } finally {
    await ctx.close();
  }
}

// `openldr sync amend` — central-side result amendment (Sync S6a). Writes a new version of a lab-owned
// resource + a Provenance + the amendment outbox rows; the owning lab pulls it down. Runs on central.
export async function runSyncAmend(opts: {
  resourceType?: string;
  id?: string;
  status?: string;
  reason?: string;
  patch?: string;
  agent?: string;
  activity?: string;
  json?: boolean;
}): Promise<number> {
  const json = opts.json ?? false;
  if (!opts.resourceType || !opts.id || !opts.status) {
    return fail(json, '--resource-type, --id and --status are required');
  }
  let patch: Record<string, unknown> | undefined;
  if (opts.patch) {
    try {
      patch = JSON.parse(opts.patch) as Record<string, unknown>;
    } catch {
      return fail(json, '--patch must be valid JSON');
    }
  }
  const ctx = await createAppContext(loadConfig());
  try {
    const result = await ctx.fhirStore.amend({
      resourceType: opts.resourceType,
      id: opts.id,
      status: opts.status,
      reason: opts.reason,
      patch,
      agent: opts.agent ?? 'central',
      activity: opts.activity,
    });
    await recordAuditEvent(ctx, cliActor(), {
      action: 'settings.sync.amend',
      entityType: opts.resourceType,
      entityId: opts.id,
      metadata: { version: result.version, provenanceId: result.provenanceId, siteId: result.siteId, activity: opts.activity ?? 'amend' },
    });
    emit(json, result, [
      `resource    = ${opts.resourceType}/${opts.id}`,
      `version     = ${result.version}`,
      `provenance  = ${result.provenanceId}`,
      `owningSite  = ${result.siteId}`,
    ].join('\n'));
    return 0;
  } catch (err) {
    switch (err instanceof Error ? err.name : '') {
      case 'ResourceNotFoundError':
        return fail(json, 'resource not found');
      case 'NotLabOwnedError':
        return fail(json, 'resource is not lab-owned (central can only amend synced-up results)');
      case 'UnsupportedResourceTypeError':
        return fail(json, 'only Observation, DiagnosticReport, ServiceRequest can be amended');
      default:
        return fail(json, `sync amend failed: ${redactError(err)}`);
    }
  } finally {
    await ctx.close();
  }
}

// `openldr sync merge-patient` — intra-lab patient merge (Sync S6b). Runs on central.
export async function runSyncMergePatient(opts: {
  survivor?: string;
  duplicate?: string;
  reason?: string;
  agent?: string;
  json?: boolean;
}): Promise<number> {
  const json = opts.json ?? false;
  if (!opts.survivor || !opts.duplicate) return fail(json, '--survivor and --duplicate are required');
  const ctx = await createAppContext(loadConfig());
  try {
    const result = await mergePatients(ctx, {
      survivorId: opts.survivor,
      duplicateId: opts.duplicate,
      reason: opts.reason,
      agent: opts.agent ?? 'central',
    });
    await recordAuditEvent(ctx, cliActor(), {
      action: 'settings.sync.merge',
      entityType: 'Patient',
      entityId: opts.duplicate,
      metadata: { survivorId: result.survivorId, duplicateId: result.duplicateId, repointed: result.repointed, provenanceId: result.provenanceId },
    });
    emit(json, result, [
      `survivor   = ${result.survivorId}`,
      `duplicate  = ${result.duplicateId}`,
      `repointed  = ${result.repointed}`,
      `provenance = ${result.provenanceId}`,
      `owningSite = ${result.siteId}`,
    ].join('\n'));
    return 0;
  } catch (err) {
    switch (err instanceof Error ? err.name : '') {
      case 'SamePatientError':
        return fail(json, 'survivor and duplicate are the same patient');
      case 'PatientNotFoundError':
        return fail(json, 'patient not found');
      case 'CrossSiteMergeError':
        return fail(json, 'patients are not owned by the same site (intra-lab merge only)');
      default:
        return fail(json, `sync merge-patient failed: ${redactError(err)}`);
    }
  } finally {
    await ctx.close();
  }
}

export async function runSyncList(opts: JsonOpt): Promise<number> {
  const ctx = await createAppContext(loadConfig());
  try {
    const sites = await listSites(ctx);
    if (opts.json) {
      emit(true, sites, '');
      return 0;
    }
    if (sites.length === 0) {
      process.stdout.write('no sites enrolled\n');
      return 0;
    }
    const rows = sites.map((s) => [s.siteId, s.name ?? '-', s.clientId, s.status, s.enrolledAt]);
    const headers = ['SITE ID', 'NAME', 'CLIENT ID', 'STATUS', 'ENROLLED AT'];
    const widths = headers.map((h, i) => Math.max(h.length, ...rows.map((r) => r[i].length)));
    const line = (cells: string[]): string => cells.map((c, i) => c.padEnd(widths[i])).join('  ').trimEnd();
    process.stdout.write([line(headers), ...rows.map(line)].join('\n') + '\n');
    return 0;
  } finally {
    await ctx.close();
  }
}

// `openldr sync health` and `openldr sync site <id>` — central management slice 1. IT at central
// reads each enrolled site's latest report and health. The same listSiteHealth / getSiteHealth the
// /api/settings/sync/site-health routes call, so the CLI and Studio agree.

// A report's strings come from the site. In plain text, show line breaks and terminal control
// characters as escapes, so a value can never start a new row or move the cursor. --json stays exact.
const CONTROL = /[\u0000-\u001f\u007f-\u009f\u2028\u2029\u202a-\u202e\u2066-\u2069]/g;
const NAMED: Record<string, string> = { '\n': '\\n', '\r': '\\r', '\t': '\\t' };
const safe = (v: string): string =>
  v.replace(CONTROL, (c) => NAMED[c] ?? `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`);

const table = (headers: string[], rawRows: string[][]): string => {
  const rows = rawRows.map((r) => r.map(safe));
  const widths = headers.map((h, i) => Math.max(h.length, ...rows.map((r) => r[i].length)));
  const line = (cells: string[]): string => cells.map((c, i) => c.padEnd(widths[i])).join('  ').trimEnd();
  return [line(headers), ...rows.map(line)].join('\n');
};

export async function runSyncHealth(opts: JsonOpt): Promise<number> {
  const ctx = await createAppContext(loadConfig());
  try {
    const rows = await listSiteHealth(ctx);
    if (opts.json) {
      emit(true, rows, '');
      return 0;
    }
    if (rows.length === 0) {
      process.stdout.write('no sites enrolled\n');
      return 0;
    }
    process.stdout.write(table(
      ['SITE ID', 'NAME', 'HEALTH', 'VERSION', 'KIND', 'LAST REPORT'],
      // A receive time with no readable report: central holds one it cannot read. JSON keeps the health as is.
      rows.map((r) => [r.siteId, r.name ?? '-', r.receivedAt && !r.report ? 'unreadable' : r.health, r.report?.version ?? '-', r.report?.installKind ?? '-', r.receivedAt ?? '-']),
    ) + '\n');
    return 0;
  } finally {
    await ctx.close();
  }
}

/** Bytes as GB with one decimal, counted the way Windows shows them (1 GB = 1024^3 bytes). */
const gb = (bytes: number | null): string => (bytes === null ? '-' : `${(bytes / 1024 ** 3).toFixed(1)} GB`);

type Direction = { lastErrorAt: string | null; lastError: string | null } | null;
type Outcome = { failed: boolean; workedAt: string | null } | null | undefined;
// Shows central's outcome for the direction (site-health.ts directionOutcome, the same rule as
// health), and takes only the error text and time from the report. No rule of its own here.
const direction = (d: Direction, o: Outcome): string => {
  if (!d || !o) return 'off';
  if (!o.failed) return o.workedAt ? `worked ${o.workedAt}` : 'not run yet';
  const failed = `failed ${d.lastErrorAt ?? '-'}: ${d.lastError ?? ''}`.trimEnd();
  return safe(o.workedAt ? `${failed}; last worked ${o.workedAt}` : failed);
};

export async function runSyncSite(siteId: string, opts: JsonOpt): Promise<number> {
  const ctx = await createAppContext(loadConfig());
  try {
    const row = await getSiteHealth(ctx, siteId);
    if (!row) return fail(opts.json, `site not found: ${siteId}`);
    if (opts.json) {
      emit(true, row, '');
      return 0;
    }
    const head = [
      `site        = ${safe(row.siteId)}${row.name ? ` (${safe(row.name)})` : ''}`,
      `status      = ${row.status}`,
      `health      = ${row.health}`,
      `last report = ${row.receivedAt ?? '-'}`,
    ];
    const r = row.report;
    if (!r) {
      // A receive time with no report means central holds one it can no longer read (for example
      // from an older or newer site). The next report replaces it.
      const why = row.receivedAt
        ? 'the last report could not be read; the next one replaces it'
        : 'this site has not reported yet';
      process.stdout.write([...head, '', why].join('\n') + '\n');
      return 0;
    }
    const body = [
      `version     = ${safe(r.version)}`,
      `kind        = ${r.installKind}`,
      `sync mode   = ${r.sync.mode}, every ${r.intervalMinutes} min`,
      `push        = ${direction(r.sync.push, row.directions?.push)}`,
      `pull        = ${direction(r.sync.pull, row.directions?.pull)}`,
      `waiting     = ${r.sync.pendingPush}${r.sync.oldestPendingAt ? ` (oldest ${r.sync.oldestPendingAt})` : ''}`,
      `quarantined = ${r.sync.quarantined}`,
      `divergences = ${r.sync.divergences}`,
      `free disk   = ${gb(r.diskFreeBytes)}`,
    ];
    const bundles = r.bundles.length === 0
      ? 'no plugins or packs installed'
      : table(['ID', 'VERSION', 'TYPE', 'STATUS'], r.bundles.map((b) => [b.id, b.version, b.type, b.status]));
    process.stdout.write([...head, ...body, '', bundles].join('\n') + '\n');
    return 0;
  } finally {
    await ctx.close();
  }
}

// `openldr sync plan show|set|copy` — central management slice 2. The plan IT keeps for each site:
// the same getSitePlan / saveSitePlan / copySitePlan the settings routes call. `set` replaces the
// whole plan; a site applies it only after its own administrator approves.

const planError = (json: boolean, e: unknown): number => {
  const name = e instanceof Error ? e.name : '';
  if (name === 'InvalidPlanError') return fail(json, 'that plan is not valid');
  // The message names a site id the caller typed: escaped for a terminal, exact in --json.
  if (name === 'SiteNotFoundError' || name === 'NoPlanError') return fail(json, json ? (e as Error).message : safe((e as Error).message));
  throw e;
};

export async function runSyncPlanShow(siteId: string, opts: JsonOpt): Promise<number> {
  const ctx = await createAppContext(loadConfig());
  try {
    const v = await getSitePlan(ctx, siteId);
    if (opts.json) { emit(true, v, ''); return 0; }
    if (!v.plan) { process.stdout.write(`no plan for ${safe(siteId)}\n`); return 0; }
    const p = v.plan;
    const lines = [
      `site ${safe(siteId)}, revision ${v.revision}, saved ${v.savedAt ?? '-'} by ${safe(v.savedBy ?? '-')}`,
      ...(p.openldrVersion !== undefined ? [`  OpenLDR ${safe(p.openldrVersion)}`] : []),
      ...p.plugins.map((b) => `  plugin ${safe(b.id)} ${safe(b.version)}`),
      ...p.packs.map((b) => `  pack ${safe(b.id)} ${safe(b.version)}`),
      ...(p.settings.syncIntervalMinutes !== undefined ? [`  sync interval ${p.settings.syncIntervalMinutes} min`] : []),
      ...(p.settings.updateCheckEnabled !== undefined ? [`  update check ${p.settings.updateCheckEnabled ? 'on' : 'off'}`] : []),
    ];
    const r = v.result;
    if (r) {
      lines.push(`last result: revision ${r.revision} ${r.outcome} by ${safe(r.by)} at ${r.at}`);
      for (const st of r.steps.filter((x) => !x.ok)) lines.push(`  ${safe(`${st.kind === 'openldr' ? `OpenLDR ${st.to}` : `${st.kind} ${st.id} ${st.to}`}: ${st.error ?? ''}`)}`);
    } else {
      lines.push('last result: none yet');
    }
    process.stdout.write(lines.join('\n') + '\n');
    return 0;
  } catch (e) {
    return planError(opts.json, e);
  } finally {
    await ctx.close();
  }
}

const SPEC = /^([a-z0-9][a-z0-9._-]*)@(\S+)$/;
export async function runSyncPlanSet(
  siteId: string,
  opts: JsonOpt & { plugin?: string[]; pack?: string[]; syncInterval?: string; updateCheck?: string; openldr?: string },
): Promise<number> {
  const bundles = (specs: string[] | undefined): { id: string; version: string }[] | string => {
    const out: { id: string; version: string }[] = [];
    for (const spec of specs ?? []) {
      const m = SPEC.exec(spec);
      if (!m) return spec;
      out.push({ id: m[1], version: m[2] });
    }
    return out;
  };
  const plugins = bundles(opts.plugin);
  if (typeof plugins === 'string') return fail(opts.json, `"${safe(plugins)}" is not <id>@<version>`);
  const packs = bundles(opts.pack);
  if (typeof packs === 'string') return fail(opts.json, `"${safe(packs)}" is not <id>@<version>`);
  const settings: { syncIntervalMinutes?: number; updateCheckEnabled?: boolean } = {};
  if (opts.syncInterval !== undefined) {
    if (!/^\d+$/.test(opts.syncInterval)) return fail(opts.json, '--sync-interval takes a number of minutes');
    settings.syncIntervalMinutes = Number(opts.syncInterval);
  }
  if (opts.updateCheck !== undefined) {
    if (opts.updateCheck !== 'on' && opts.updateCheck !== 'off') return fail(opts.json, '--update-check takes on or off');
    settings.updateCheckEnabled = opts.updateCheck === 'on';
  }
  if (opts.openldr !== undefined && !/^\d{1,9}\.\d{1,9}\.\d{1,9}$/.test(opts.openldr)) return fail(opts.json, '--openldr takes a version such as 0.1.16');
  const ctx = await createAppContext(loadConfig());
  try {
    const plan = { plugins, packs, settings, ...(opts.openldr !== undefined ? { openldrVersion: opts.openldr } : {}) };
    const v = await saveSitePlan(ctx, siteId, plan, cliActor());
    emit(opts.json, v, `saved revision ${v.revision} for ${safe(siteId)}; it waits there for a site administrator`);
    return 0;
  } catch (e) {
    return planError(opts.json, e);
  } finally {
    await ctx.close();
  }
}

export async function runSyncPlanCopy(fromSiteId: string, toSiteId: string, opts: JsonOpt): Promise<number> {
  const ctx = await createAppContext(loadConfig());
  try {
    const v = await copySitePlan(ctx, fromSiteId, toSiteId, cliActor());
    emit(opts.json, v, `${safe(toSiteId)} now has revision ${v.revision}, copied from ${safe(fromSiteId)}`);
    return 0;
  } catch (e) {
    return planError(opts.json, e);
  } finally {
    await ctx.close();
  }
}

export async function runSyncRotate(siteId: string, opts: JsonOpt): Promise<number> {
  const ctx = await createAppContext(loadConfig());
  try {
    const result = await rotateSite(ctx, siteId);
    await recordAuditEvent(ctx, cliActor(), {
      action: 'settings.sync.rotate',
      entityType: 'sync_site',
      entityId: siteId,
      metadata: { clientId: result.clientId },
    });
    emit(opts.json, result, [
      SECRET_WARNING,
      '',
      `clientId          = ${result.clientId}`,
      `clientSecret      = ${result.clientSecret}`,
      `signingPrivateKey = ${result.signingPrivateKey}`,
      `centralPublicKey  = ${result.centralPublicKey}`,
    ].join('\n'));
    return 0;
  } catch (err) {
    if (err instanceof Error && err.name === 'SiteNotFoundError') return fail(opts.json, 'site not found');
    if (err instanceof Error && err.name === 'IdentityAdminNotConfiguredError') {
      return fail(opts.json, 'Keycloak admin not configured — enrollment runs on the central instance');
    }
    return fail(opts.json, `sync rotate failed: ${redactError(err)}`);
  } finally {
    await ctx.close();
  }
}

// `openldr sync export|import` — offline bundle transfer for air-gapped sites (Sync S5). A lab exports
// its operational data as a signed PUSH bundle; central imports it. Reverse for reference/terminology
// config (a signed PULL bundle central exports per site). No secret is ever written or printed here —
// bundles carry no private key, and the signing key lives in config.

export async function runSyncExport(
  opts: { kind?: 'push' | 'pull'; site?: string; from?: string; out?: string; json?: boolean },
): Promise<number> {
  const json = opts.json ?? false;
  // A lab exports a push bundle; a central pull export targets one site — so an explicit --kind wins,
  // else infer from whether a --site was named.
  const kind: 'push' | 'pull' = opts.kind ?? (opts.site ? 'pull' : 'push');
  if (kind === 'pull' && !opts.site) return fail(json, '--site required for a pull export');

  const ctx = await createAppContext(loadConfig());
  try {
    const { path, manifest } =
      kind === 'pull'
        ? await exportPullBundle(ctx, { siteId: opts.site as string, out: opts.out })
        : await exportPushBundle(ctx, { from: opts.from ? Number(opts.from) : undefined, out: opts.out });
    emit(json, manifest, [
      `kind        = ${manifest.kind}`,
      `siteId      = ${manifest.siteId}`,
      `cursor      = ${manifest.fromCursor} → ${manifest.toCursor}`,
      `recordCount = ${manifest.recordCount}`,
      `path        = ${path}`,
    ].join('\n'));
    return 0;
  } catch (err) {
    return fail(json, `sync export failed: ${redactError(err)}`);
  } finally {
    await ctx.close();
  }
}

export async function runSyncImport(file: string, opts: JsonOpt): Promise<number> {
  const json = opts.json ?? false;
  const ctx = await createAppContext(loadConfig());
  try {
    const bytes = await readFile(file);
    // Read the (unverified) manifest kind to dispatch; each importer verifies before applying.
    const kind = unpackBundle(bytes).manifest.kind;
    if (kind === 'pull') {
      const { applied, toCursor } = await importPullBundle(ctx, bytes);
      emit(json, { applied, toCursor }, `imported pull bundle — applied ${applied}, cursor → ${toCursor}`);
    } else {
      const { applied, ackSeq, siteId } = await importPushBundle(ctx, bytes);
      emit(json, { applied, ackSeq, siteId }, `imported push bundle from ${siteId} — applied ${applied}, ack seq ${ackSeq}`);
    }
    return 0;
  } catch (err) {
    switch (err instanceof Error ? err.name : '') {
      case 'BundleSignatureError':
        return fail(json, 'bundle signature invalid — wrong key or tampered');
      case 'BundleGapError':
        return fail(json, 'bundle is out of order (missing an earlier bundle) — import the earlier bundle first');
      case 'BundleFormatError':
        return fail(json, 'not a valid bundle file');
      case 'SiteNotFoundError':
        return fail(json, 'unknown or revoked site');
      default:
        return fail(json, `sync import failed: ${redactError(err)}`);
    }
  } finally {
    await ctx.close();
  }
}

export async function runSyncRevoke(siteId: string, opts: JsonOpt): Promise<number> {
  const ctx = await createAppContext(loadConfig());
  try {
    await revokeSite(ctx, siteId);
    await recordAuditEvent(ctx, cliActor(), {
      action: 'settings.sync.revoke',
      entityType: 'sync_site',
      entityId: siteId,
      metadata: {},
    });
    emit(opts.json, { revoked: true, siteId }, `revoked ${siteId}`);
    return 0;
  } catch (err) {
    if (err instanceof Error && err.name === 'IdentityAdminNotConfiguredError') {
      return fail(opts.json, 'Keycloak admin not configured — enrollment runs on the central instance');
    }
    return fail(opts.json, `sync revoke failed: ${redactError(err)}`);
  } finally {
    await ctx.close();
  }
}
