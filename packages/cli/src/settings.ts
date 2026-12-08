import { stampEarlierRecords } from '@openldr/db';
import { announceSyncConfigChange, createAppContext, dangerResetDashboards, dangerFactoryReset, dangerClearAudit, getSyncConfig, setSyncConfig, recordAuditEvent, setUpdateCheckEnabled, CE_VERSION } from '@openldr/bootstrap';
import { loadConfig, LAB_COUNTRY_VALUE_SET, LAB_LOGO_MIME, type SyncConfigView, type SyncConfigInput } from '@openldr/config';
import { callerName, cliActor } from './cli-actor';

interface JsonOpt { json: boolean }

function emit(json: boolean, payload: unknown, human: string): void {
  process.stdout.write(json ? JSON.stringify(payload, null, 2) + '\n' : human + '\n');
}

export async function runSettingsFlagsList(opts: JsonOpt): Promise<number> {
  const ctx = await createAppContext(loadConfig());
  try {
    const flags = await ctx.featureFlags.all();
    emit(opts.json, flags, flags.map((f) => `${f.value ? 'on ' : 'off'}  ${f.id}`).join('\n') || '(no flags)');
    return 0;
  } finally {
    await ctx.close();
  }
}

export async function runSettingsFlagsSet(key: string, value: string, opts: JsonOpt): Promise<number> {
  if (value !== 'true' && value !== 'false') {
    process.stderr.write(`value must be "true" or "false" (got "${value}")\n`);
    return 1;
  }
  const ctx = await createAppContext(loadConfig());
  try {
    const before = await ctx.featureFlags.get(key);
    await ctx.featureFlags.set(key, value === 'true', callerName());
    await recordAuditEvent(ctx, cliActor(), { action: 'settings.flag.update', entityType: 'app_setting', entityId: key, metadata: { key, before, after: value === 'true' } });
    emit(opts.json, { ok: true, key, value: value === 'true' }, `set ${key} = ${value}`);
    return 0;
  } finally {
    await ctx.close();
  }
}

export async function runSettingsNumbersList(opts: JsonOpt): Promise<number> {
  const ctx = await createAppContext(loadConfig());
  try {
    const nums = await ctx.numberSettings.all();
    emit(opts.json, nums, nums.map((n) => `${n.id} = ${n.value}  [${n.min}..${n.max}]`).join('\n') || '(none)');
    return 0;
  } finally {
    await ctx.close();
  }
}

export async function runSettingsNumbersSet(key: string, value: string, opts: JsonOpt): Promise<number> {
  const n = Number(value);
  if (!Number.isFinite(n)) {
    process.stderr.write(`value must be a number (got "${value}")\n`);
    return 1;
  }
  const ctx = await createAppContext(loadConfig());
  try {
    const before = await ctx.numberSettings.get(key).catch(() => null);
    let after: number;
    try {
      after = await ctx.numberSettings.set(key, n, callerName());
    } catch (e) {
      process.stderr.write(`${e instanceof Error ? e.message : String(e)}\n`);
      return 1;
    }
    await recordAuditEvent(ctx, cliActor(), { action: 'settings.number.update', entityType: 'app_setting', entityId: key, metadata: { key, before, after } });
    emit(opts.json, { ok: true, key, value: after }, `set ${key} = ${after}`);
    return 0;
  } finally {
    await ctx.close();
  }
}

// `clientSecret` + `signingPrivateKey` are WRITE-ONLY: the view exposes only a *Set boolean, so
// `set` masks them and `viewToInput` drops them (preserving the stored encrypted value on patch).
const SYNC_FIELDS = ['enabled', 'mode', 'centralUrl', 'siteId', 'oidcIssuer', 'clientId', 'clientSecret', 'intervalMinutes', 'liveLink', 'signingPrivateKey', 'centralPublicKey'] as const;
type SyncField = (typeof SYNC_FIELDS)[number];

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function coerceSyncField(field: SyncField, value: string): any {
  if (field === 'enabled' || field === 'liveLink') return value === 'true' || value === '1';
  if (field === 'intervalMinutes') return Number(value);
  return value; // string passthrough, incl. clientSecret
}

/** Map a secret-free view back to a setSyncConfig input. Deliberately DROPS the write-only secrets
 *  (`clientSecret`, `signingPrivateKey`): omitting them means setSyncConfig preserves the stored
 *  encrypted values when a non-secret field is patched. `centralPublicKey` is readable and carried. */
function viewToInput(v: SyncConfigView): SyncConfigInput {
  return {
    enabled: v.enabled,
    mode: v.mode,
    centralUrl: v.centralUrl,
    siteId: v.siteId,
    oidcIssuer: v.oidcIssuer,
    clientId: v.clientId,
    intervalMinutes: v.intervalMinutes,
    liveLink: v.liveLink,
    centralPublicKey: v.centralPublicKey,
  };
}

export async function runSettingsSyncShow(opts: JsonOpt): Promise<number> {
  const ctx = await createAppContext(loadConfig());
  try {
    const cfg = await getSyncConfig(ctx.appSettings);
    const lines = [
      `enabled = ${cfg.enabled}`,
      `mode = ${cfg.mode}`,
      `centralUrl = ${cfg.centralUrl}`,
      `siteId = ${cfg.siteId}`,
      `oidcIssuer = ${cfg.oidcIssuer}`,
      `clientId = ${cfg.clientId}`,
      `clientSecret = ${cfg.clientSecretSet ? '<set>' : '<unset>'}`,
      `intervalMinutes = ${cfg.intervalMinutes}`,
      `liveLink = ${cfg.liveLink}`,
      `signingPrivateKey = ${cfg.signingKeySet ? '<set>' : '<unset>'}`,
      `centralPublicKey = ${cfg.centralPublicKey}`,
    ];
    emit(opts.json, cfg, lines.join('\n'));
    return 0;
  } finally {
    await ctx.close();
  }
}

export async function runSettingsSyncSet(field: string, value: string, opts: JsonOpt): Promise<number> {
  if (!SYNC_FIELDS.includes(field as SyncField)) {
    process.stderr.write(`unknown field "${field}" (expected: ${SYNC_FIELDS.join(' | ')})\n`);
    return 1;
  }
  const f = field as SyncField;
  const ctx = await createAppContext(loadConfig());
  try {
    const current = await getSyncConfig(ctx.appSettings);
    // Build the input from the current view (secret dropped), then apply the single-field patch.
    // Only when the patched field IS clientSecret do we add it to the input — so patching any other
    // field leaves the stored encrypted secret untouched.
    const input: SyncConfigInput = { ...viewToInput(current), [f]: coerceSyncField(f, value) };
    let saved: SyncConfigView;
    try {
      saved = await setSyncConfig(ctx.appSettings, input, callerName(), ctx.encryptSecret, {
        stampEarlierRecords: (siteId) => stampEarlierRecords(ctx.internalDb, siteId),
      });
    } catch (e) {
      process.stderr.write(`invalid value: ${e instanceof Error ? e.message : String(e)}\n`);
      return 1;
    }
    await recordAuditEvent(ctx, cliActor(), { action: 'settings.sync.update', entityType: 'app_setting', entityId: 'sync.*', metadata: { before: current, after: saved } });
    // The server runs in another process: tell it, so it rebuilds its sync workers as a Studio save
    // does (R11). With no server to hear it, the saved settings apply at its next start.
    try { await announceSyncConfigChange(ctx); } catch { /* it never throws; belt and braces */ }
    const shown = f === 'clientSecret'
      ? (saved.clientSecretSet ? '<set>' : '<unset>')
      : f === 'signingPrivateKey'
        ? (saved.signingKeySet ? '<set>' : '<unset>')
        : String((saved as unknown as Record<string, unknown>)[f]);
    const { stampedEarlierRecords: stamped, stampFailed } = saved as { stampedEarlierRecords?: number; stampFailed?: true };
    if (stampFailed) process.stderr.write('Saved, but the earlier records could not be given this site id, so they will not be sent yet. Save the setting again to retry.\n');
    emit(opts.json, saved, `set ${f} = ${shown}${stamped ? `\n${stamped} earlier records now carry this site id and will be sent` : ''}`);
    return 0;
  } finally {
    await ctx.close();
  }
}

const VALIDATION_LEVELS = ['low', 'medium', 'high'] as const;
type ValidationLevel = (typeof VALIDATION_LEVELS)[number];

export async function runSettingsValidationShow(opts: JsonOpt): Promise<number> {
  const ctx = await createAppContext(loadConfig());
  try {
    const strictness = await ctx.validationStrictness.get();
    emit(opts.json, { strictness }, `strictness = ${strictness}`);
    return 0;
  } finally {
    await ctx.close();
  }
}

export async function runSettingsValidationSet(level: string, opts: JsonOpt): Promise<number> {
  if (!VALIDATION_LEVELS.includes(level as ValidationLevel)) {
    process.stderr.write(`level must be one of ${VALIDATION_LEVELS.join(' | ')} (got "${level}")\n`);
    return 1;
  }
  const ctx = await createAppContext(loadConfig());
  try {
    const before = await ctx.validationStrictness.get();
    const after = level as ValidationLevel;
    await ctx.validationStrictness.set(after, callerName());
    await recordAuditEvent(ctx, cliActor(), { action: 'settings.validation_strictness', entityType: 'app_setting', entityId: 'validation.strictness', before: { strictness: before }, after: { strictness: after } });
    emit(opts.json, { ok: true, strictness: after }, `set strictness = ${after}`);
    return 0;
  } finally {
    await ctx.close();
  }
}

/** Turns this install's automatic update check on or off, as Studio's Settings → General does
 *  (PUT /api/settings/update). Refuses anything but on or off before opening the database. */
export async function runSettingsUpdateCheck(state: string, opts: JsonOpt): Promise<number> {
  if (state !== 'on' && state !== 'off') {
    process.stderr.write(`state must be on or off (got "${state}")\n`);
    return 1;
  }
  const ctx = await createAppContext(loadConfig());
  try {
    const saved = await setUpdateCheckEnabled(ctx, cliActor(), state === 'on', CE_VERSION);
    emit(opts.json, saved, `automatic update check is ${saved.enabled ? 'on' : 'off'}`);
    return 0;
  } finally {
    await ctx.close();
  }
}

const DANGER: Record<string, { run: (ctx: Awaited<ReturnType<typeof createAppContext>>) => Promise<void>; label: string }> = {
  'reset-dashboards': { run: dangerResetDashboards, label: 'dashboards reset to the sample' },
  'clear-audit': { run: dangerClearAudit, label: 'audit log + run history cleared' },
  'factory-reset': { run: dangerFactoryReset, label: 'internal database wiped and reseeded' },
};

export async function runSettingsDanger(action: string, opts: JsonOpt & { force: boolean }): Promise<number> {
  const entry = DANGER[action];
  if (!entry) {
    process.stderr.write(`unknown action "${action}" (expected: ${Object.keys(DANGER).join(' | ')})\n`);
    return 1;
  }
  if (!opts.force) {
    process.stderr.write(`refusing to run "${action}" without --force (destructive, internal DB only)\n`);
    return 1;
  }
  const ctx = await createAppContext(loadConfig());
  try {
    await entry.run(ctx);
    await recordAuditEvent(ctx, cliActor(), { action: `settings.danger.${action}`, entityType: 'app_settings', entityId: 'internal-db', metadata: { action, ok: true } });
    emit(opts.json, { ok: true, action }, entry.label);
    return 0;
  } finally {
    await ctx.close();
  }
}

// ---------------------------------------------------------------------------------------------
// Lab identity (Settings ▸ Laboratory) — the letterhead printed on every report.
// Operator parity with the HTTP route, per the standing convention that new settings features
// must also be reachable from `openldr`.
// ---------------------------------------------------------------------------------------------

export async function runSettingsLabShow(opts: JsonOpt): Promise<number> {
  const ctx = await createAppContext(loadConfig());
  try {
    const all = await ctx.labIdentity.all();
    // ⚠ The logo is a data URI of up to ~350k characters. Printing it would flood a terminal and
    // makes `--json` output unusable in a pipeline, so summarise it; `--json` keeps the same shape.
    const shown = { ...all, ...(all['lab.logo'] ? { 'lab.logo': `<data URI, ${all['lab.logo'].length} chars>` } : {}) };
    emit(opts.json, shown, Object.entries(shown).map(([k, v]) => `${k} = ${v}`).join('\n') || '(no lab identity configured)');
    return 0;
  } finally {
    await ctx.close();
  }
}

export interface LabSetOpts extends JsonOpt {
  name?: string;
  address?: string;
  contact?: string;
  /** IANA zone name, e.g. "Africa/Dar_es_Salaam"; empty string clears it. Validated by
   *  `ctx.labIdentity.set` against the runtime's own zone database. A fixed offset is rejected in
   *  every spelling — "+03:00" because it cannot express daylight saving, and "Etc/GMT+3" because
   *  it resolves fine and means UTC−3, the opposite of how it reads. */
  timezone?: string;
  /** ISO 3166-1 alpha-3 code from the country value set, e.g. "TZA"; empty string clears it.
   *  Trimmed and put in capitals here; `ctx.labIdentity.set` refuses a code not in the list. */
  country?: string;
  /** Path to a PNG/JPEG file; read and stored as a data URI. */
  logoFile?: string;
}

export async function runSettingsLabSet(opts: LabSetOpts): Promise<number> {
  const patch: Record<string, string> = {};
  if (opts.name !== undefined) patch['lab.name'] = opts.name;
  if (opts.address !== undefined) patch['lab.address'] = opts.address;
  if (opts.contact !== undefined) patch['lab.contact'] = opts.contact;
  if (opts.timezone !== undefined) patch['lab.timezone'] = opts.timezone;
  if (opts.country !== undefined) patch['lab.country'] = opts.country.trim().toUpperCase();

  if (opts.logoFile !== undefined) {
    if (opts.logoFile === '') {
      patch['lab.logo'] = ''; // explicit clear
    } else {
      const { readFile } = await import('node:fs/promises');
      const { extname } = await import('node:path');
      const mime = ({ '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg' } as Record<string, string>)[extname(opts.logoFile).toLowerCase()];
      // Cross-check against the shared allowlist rather than trusting this table alone: pdfkit
      // (which renders the letterhead) only draws what LAB_LOGO_MIME accepts, so an extension
      // added here without a matching entry there must fail loudly, not print a blank logo later.
      if (!mime || !(LAB_LOGO_MIME as readonly string[]).includes(mime)) {
        process.stderr.write(`unsupported logo type "${extname(opts.logoFile)}" — use .png or .jpg\n`);
        return 1;
      }
      let bytes: Buffer;
      try { bytes = await readFile(opts.logoFile); }
      catch { process.stderr.write(`cannot read ${opts.logoFile}\n`); return 1; }
      patch['lab.logo'] = `data:${mime};base64,${bytes.toString('base64')}`;
    }
  }

  if (Object.keys(patch).length === 0) {
    process.stderr.write('nothing to set: pass at least one of --name, --address, --contact, --timezone, --country, --logo-file\n');
    return 1;
  }

  const ctx = await createAppContext(loadConfig());
  try {
    const errors = await ctx.labIdentity.set(patch, callerName());
    if (errors.length) {
      for (const e of errors) {
        process.stderr.write(`${e.key}: ${e.reason}\n`);
        // `invalid-timezone` is the one reason code that does not explain itself. `too-long` and
        // `unsupported-image-type` say what is wrong; `invalid-timezone` leaves an operator who
        // typed "Etc/GMT+3" — a zone name the runtime resolves — with no idea why it was refused.
        if (e.reason === 'invalid-timezone') {
          process.stderr.write(
            '  use a named zone such as Africa/Dar_es_Salaam. A fixed offset is refused in every '
            + 'spelling: Etc/GMT+3 means UTC-3, the opposite of how it reads.\n');
        }
        if (e.reason === 'invalid-country') {
          process.stderr.write(`  use a three-letter code from ${LAB_COUNTRY_VALUE_SET}, such as TZA.\n`);
        }
      }
      return 1;
    }
    const after = await ctx.labIdentity.all();
    const shown = { ...after, ...(after['lab.logo'] ? { 'lab.logo': `<data URI, ${after['lab.logo'].length} chars>` } : {}) };
    emit(opts.json, shown, `updated ${Object.keys(patch).join(', ')}`);
    return 0;
  } finally {
    await ctx.close();
  }
}
