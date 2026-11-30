import { CE_VERSION, createMarketplaceRegistries, createAppContext, createIngestContext, installMarketplaceBundle, PackRemovalError, type AppContext, type InstallerCapabilities } from '@openldr/bootstrap';
import { loadConfig } from '@openldr/config';
import { createInternalDb, createMarketplaceInstallStore } from '@openldr/db';
import { readBundle, verifyBundle, requiredNewerCe, UnreadableManifestError, type Bundle } from '@openldr/marketplace';
import { isNewerVersion } from '@openldr/core';
import { redactError } from './redact-error';
import { callerName, cliActor, servedCaller } from './cli-actor';
import { servedCaller as servedCallerOf } from './served-caller';
import { runPluginVersionRemove, runWholePluginRemove } from './plugin-removal';

interface JsonOpt {
  json: boolean;
}

function emit(json: boolean, payload: unknown, human: string): void {
  process.stdout.write(json ? JSON.stringify(payload, null, 2) + '\n' : human + '\n');
}

/** Who did it, for the plugin and marketplace stores: the signed-in account with its id in served
 *  mode, the name 'cli' otherwise. */
const actor = (): { id?: string; name: string } => servedCaller() ?? { name: 'cli' };

/** Why a bundle could not be read. A bundle this CE cannot parse names the CE range it asks for.
 *  With `ceVersion` (an install) it says so only when that range rules this CE out, the same check
 *  as the studio's Browse detail. Without it (verify, which reads a bundle with no CE) it states the
 *  range the bundle asks for. */
function unreadableReason(err: unknown, ceVersion?: string): string {
  if (!(err instanceof UnreadableManifestError)) return redactError(err);
  const { id, version, compatibility } = err.parts.raw as { id?: unknown; version?: unknown; compatibility?: { ceVersion?: unknown } };
  const name = `${String(id)} ${String(version)}`;
  if (ceVersion !== undefined) {
    const need = requiredNewerCe(err, ceVersion);
    return need ? `${name} needs CE ${need}; this CE is ${ceVersion}` : redactError(err);
  }
  const range = compatibility?.ceVersion;
  return typeof range === 'string' ? `${name} cannot be read by this CLI; it asks for CE ${range}` : redactError(err);
}

// ---------------------------------------------------------------------------
// verify
// ---------------------------------------------------------------------------

export async function runMarketVerify(dir: string, opts: JsonOpt): Promise<number> {
  try {
    const bundle = await readBundle(dir);
    const result = verifyBundle(bundle);
    const { manifest } = bundle;
    const payload = {
      id: manifest.id,
      version: manifest.version,
      publisher: manifest.publisher,
      capabilities: manifest.capabilities,
      compatibility: manifest.compatibility,
      fingerprint: result.fingerprint,
      valid: result.valid,
    };
    emit(
      opts.json,
      payload,
      `${manifest.id}@${manifest.version}  valid=${result.valid}  publisher=${manifest.publisher?.id ?? '(none)'}`,
    );
    return result.valid ? 0 : 1;
  } catch (err) {
    process.stderr.write(`market verify failed: ${unreadableReason(err)}\n`);
    return 1;
  }
}

// ---------------------------------------------------------------------------
// install / update. One path; `update` differs only for content packs, where it installs a newer
// version without --force and refuses the same or an older one.
// ---------------------------------------------------------------------------

type InstallOpts = JsonOpt & { approve?: boolean; approvedBy?: string; dryRun?: boolean; force?: boolean };
type Mode = 'install' | 'update' | 'add';

export async function runMarketInstall(dir: string, opts: InstallOpts): Promise<number> {
  return installOrUpdate(dir, opts, 'install');
}

export async function runMarketUpdate(dir: string, opts: InstallOpts): Promise<number> {
  return installOrUpdate(dir, opts, 'update');
}

async function installOrUpdate(dir: string, opts: InstallOpts, mode: Mode): Promise<number> {
  let bundle: Bundle;
  try {
    bundle = await readBundle(dir);
  } catch (err) {
    process.stderr.write(`market ${mode} failed: ${unreadableReason(err, CE_VERSION)}\n`);
    return 1;
  }
  return installBundle(bundle, opts, mode);
}

/** Install one bundle read from a folder (market install, market update) or a registry (market add).
 *  The same checks either way: signature, CE range, and --approve for the capability grant. */
async function installBundle(bundle: Bundle, opts: InstallOpts, mode: Mode): Promise<number> {
  const approval =
    opts.approve
      ? {
          approvedBy: opts.approvedBy ?? callerName(),
          acknowledgedCapabilities: bundle.manifest.capabilities,
        }
      : undefined;

  if (bundle.manifest.type === 'content-pack') return installPack(bundle, opts, mode);
  if (bundle.manifest.type === 'form-template') return installForm(bundle, approval, opts, mode);

  const ctx = await createIngestContext(loadConfig());
  try {
    if (opts.dryRun) {
      const { id, version } = bundle.manifest;
      emit(opts.json, { id, version, dryRun: true }, `dry run: would install ${id}@${version}`);
      return 0;
    }
    const installed = await installMarketplaceBundle({ plugins: ctx.plugins }, bundle, { actor: actor(), approval });
    emit(
      opts.json,
      { id: installed.id, version: installed.version },
      `installed ${installed.id}@${installed.version}`,
    );
    return 0;
  } catch (err) {
    process.stderr.write(`market ${mode} failed: ${redactError(err)}\n`);
    return 1;
  } finally {
    await ctx.close();
  }
}

async function installForm(
  bundle: Bundle,
  approval: Parameters<AppContext['marketplaceForms']['install']>[1]['approval'],
  opts: JsonOpt & { dryRun?: boolean },
  mode: Mode,
): Promise<number> {
  const ctx = await createAppContext(loadConfig());
  try {
    const { id, version } = bundle.manifest;
    if (opts.dryRun) {
      emit(opts.json, { id, version, dryRun: true }, `dry run: would install ${id}@${version}`);
      return 0;
    }
    const installed = await installMarketplaceBundle({ marketplaceForms: ctx.marketplaceForms }, bundle, { actor: actor(), approval });
    emit(opts.json, { id: installed.id, version: installed.version }, `installed ${installed.id}@${installed.version}`);
    return 0;
  } catch (err) {
    process.stderr.write(`market ${mode} failed: ${redactError(err)}\n`);
    return 1;
  } finally {
    await ctx.close();
  }
}

async function installPack(
  bundle: Bundle,
  opts: JsonOpt & { dryRun?: boolean; force?: boolean },
  mode: Mode,
): Promise<number> {
  const ctx = await createAppContext(loadConfig());
  try {
    const { id, version } = bundle.manifest;
    if (opts.dryRun) {
      const { steps, linkPreview = [], testMapPreview = [] } = await ctx.marketplacePacks.check(bundle);
      emit(
        opts.json,
        { id, version, dryRun: true, steps, linkPreview, testMapPreview },
        [
          `dry run: ${id}@${version} would run ${steps.length} step(s)`,
          ...steps.map((s, i) => `  ${i + 1}. ${s.kind.padEnd(18)} ${s.label} (${s.count})`),
          ...linkPreview.map((p) => (p.wouldLink === null
            ? `would link codes to ${p.registerUrl} once this pack loads its register (not counted yet)`
            : `would link ${p.wouldLink} code(s) to ${p.registerUrl}`)),
          ...testMapPreview.flatMap((p) => [
            `${p.level === 'result' ? 'result' : 'test'} mappings: ${p.mapped.length} to map, ${p.kept.length} kept, ${p.skipped.length} skipped`,
            ...p.skipped.map((s) => `  skipped ${s.system} ${s.code}: ${s.reason}`),
          ]),
        ].join('\n'),
      );
      return 0;
    }
    // A failed row is finished by installing again, so only an installed row needs --force.
    const existing = (await ctx.marketplacePacks.list()).find((r) => r.artifactId === id);
    if (mode === 'update' && !existing && !opts.force) {
      process.stderr.write(`market update failed: ${id} is not installed; use market install\n`);
      return 1;
    }
    if (existing && existing.status !== 'failed' && !opts.force) {
      if (mode !== 'update') {
        process.stderr.write(`market ${mode} failed: ${id} is already installed; use --force to install again, or market update for a newer version\n`);
        return 1;
      }
      // An unreadable version is never treated as newer: refuse rather than guess.
      if (!isNewerVersion(version, existing.version)) {
        process.stderr.write(
          `market update failed: ${id} ${existing.version} is installed and this bundle is ${version}, not newer; use --force to install it anyway\n`,
        );
        return 1;
      }
    }
    const installed = await installMarketplaceBundle({ marketplacePacks: ctx.marketplacePacks }, bundle, {
      actor: servedCaller() ?? { id: null, name: 'cli' },
      installerCapabilities: await installerCapabilities(ctx),
      auditActor: cliActor(),
    });
    if (installed.kind !== 'content-pack') throw new Error(`${id} is not a content pack`);
    // The same JSON as before: the pack result without the shared call's `kind`.
    const { kind: _kind, ...result } = installed;
    if (result.status === 'failed') {
      if (opts.json) emit(true, result, '');
      else process.stderr.write(`failed at step ${result.failedStep}: ${redactError(result.error)}\n`);
      return 1;
    }
    emit(opts.json, result, `installed ${result.id}@${result.version}`);
    return 0;
  } catch (err) {
    process.stderr.write(`market ${mode} failed: ${redactError(err)}\n`);
    return 1;
  } finally {
    await ctx.close();
  }
}

/** What the person installing may grant. A local run is the operator on the box: everything. A
 *  served run is the signed-in caller: their capabilities, or none when they cannot be found. */
async function installerCapabilities(ctx: AppContext): Promise<InstallerCapabilities> {
  const caller = await servedCallerOf(ctx);
  if (caller === 'local') return 'all';
  return caller?.capabilities ?? [];
}

// ---------------------------------------------------------------------------
// list
// ---------------------------------------------------------------------------

export async function runMarketList(opts: JsonOpt): Promise<number> {
  const cfg = loadConfig();
  // The ingest context does not expose its internal database, so pack rows come
  // from a small second connection. The app context is not opened: it seeds data.
  const ctx = await createIngestContext(cfg);
  const internal = createInternalDb(cfg.INTERNAL_DATABASE_URL);
  try {
    const rows = await ctx.plugins.list();
    const packs = (await createMarketplaceInstallStore(internal.db).list()).filter(
      (r) => r.kind === 'content-pack',
    );
    const lines = [
      ...rows.map(
        (r) =>
          `  ${r.id.padEnd(22)} ${r.version.padEnd(10)} ${r.status.padEnd(12)} enabled=${r.enabled} active=${r.active}`,
      ),
      ...packs.map(
        (p) =>
          `  ${p.artifactId.padEnd(22)} ${p.version.padEnd(10)} ${p.status.padEnd(12)} content-pack` +
          (p.status === 'failed' ? ` failed at step ${p.failedStep}: ${p.error}` : ''),
      ),
    ];
    emit(
      opts.json,
      [
        ...rows.map((r) => ({
          id: r.id,
          version: r.version,
          status: r.status,
          sha256: r.sha256,
          enabled: r.enabled,
          active: r.active,
          approvedBy: r.approvedBy,
        })),
        ...packs.map((p) => ({
          type: 'content-pack',
          id: p.artifactId,
          version: p.version,
          status: p.status,
          failedStep: p.failedStep,
          error: p.error,
        })),
      ],
      lines.join('\n') || '  (nothing installed)',
    );
    return 0;
  } catch (err) {
    process.stderr.write(`market list failed: ${redactError(err)}\n`);
    return 1;
  } finally {
    await internal.close();
    await ctx.close();
  }
}

// ---------------------------------------------------------------------------
// rollback
// ---------------------------------------------------------------------------

export async function runMarketRollback(
  id: string,
  version: string,
  opts: JsonOpt,
): Promise<number> {
  const ctx = await createIngestContext(loadConfig());
  try {
    await ctx.plugins.rollback(id, version, { actor: actor() });
    emit(opts.json, { id, version, rolledBack: true }, `rolled back ${id} to ${version}`);
    return 0;
  } catch (err) {
    process.stderr.write(`market rollback failed: ${redactError(err)}\n`);
    return 1;
  } finally {
    await ctx.close();
  }
}

// ---------------------------------------------------------------------------
// enable / disable
// ---------------------------------------------------------------------------

export async function runMarketEnable(id: string, opts: JsonOpt): Promise<number> {
  const ctx = await createIngestContext(loadConfig());
  try {
    await ctx.plugins.setEnabled(id, true, { actor: actor() });
    emit(opts.json, { id, enabled: true }, `enabled ${id}`);
    return 0;
  } catch (err) {
    process.stderr.write(`market enable failed: ${redactError(err)}\n`);
    return 1;
  } finally {
    await ctx.close();
  }
}

export async function runMarketDisable(id: string, opts: JsonOpt): Promise<number> {
  const ctx = await createIngestContext(loadConfig());
  try {
    await ctx.plugins.setEnabled(id, false, { actor: actor() });
    emit(opts.json, { id, enabled: false }, `disabled ${id}`);
    return 0;
  } catch (err) {
    process.stderr.write(`market disable failed: ${redactError(err)}\n`);
    return 1;
  } finally {
    await ctx.close();
  }
}

// ---------------------------------------------------------------------------
// remove
// ---------------------------------------------------------------------------

export async function runMarketRemove(
  id: string,
  version: string | undefined,
  opts: JsonOpt,
): Promise<number> {
  const ctx = await createIngestContext(loadConfig());
  try {
    await ctx.plugins.remove(id, version, { actor: actor() });
    emit(
      opts.json,
      { removed: id, version: version ?? 'all' },
      `removed ${id}${version ? '@' + version : ' (all versions)'}`,
    );
    return 0;
  } catch (err) {
    process.stderr.write(`market remove failed: ${redactError(err)}\n`);
    return 1;
  } finally {
    await ctx.close();
  }
}

// ---------------------------------------------------------------------------
// `market remove <id> [version]`: a content pack when the id is an installed pack, else a plugin.
// ---------------------------------------------------------------------------

type RemoveOpts = JsonOpt & { keep?: string; force: boolean };

export async function runMarketRemoveCommand(id: string, version: string | undefined, opts: RemoveOpts): Promise<number> {
  const ctx = await createAppContext(loadConfig());
  try {
    if ((await ctx.marketplacePacks.list()).some((r) => r.artifactId === id)) return await removePack(ctx, id, version, opts);
  } catch (err) {
    process.stderr.write(`market remove failed: ${redactError(err)}\n`);
    return 1;
  } finally {
    await ctx.close();
  }
  return version ? runPluginVersionRemove(id, version, opts) : runWholePluginRemove(id, opts);
}

const holderLines = (holders: { role: string; users: string[] }[]): string[] =>
  holders.map((h) => `  ${h.role}: ${h.users.join(', ')}`);

/** Detaches a content pack: removes the roles and layouts it made and keeps its forms. Destructive,
 *  so without --force it prints what would go and changes nothing. Refuses while a user holds one
 *  of the pack's roles. */
async function removePack(ctx: AppContext, id: string, version: string | undefined, opts: RemoveOpts): Promise<number> {
  if (version) {
    process.stderr.write('market remove failed: a content pack is removed whole, without a version\n');
    return 1;
  }
  const plan = await ctx.marketplacePacks.removal(id);
  const list = (items: string[]): string => (items.length > 0 ? items.join(', ') : '(none)');
  const held = plan.holders.length > 0
    ? ['users still hold a role this pack made; take the role away from them first:', ...holderLines(plan.holders)]
    : [];
  if (!opts.force) {
    process.stderr.write([
      `removing ${id} removes:`,
      `  roles: ${list(plan.roles)}`,
      `  layouts: ${list(plan.layouts)}`,
      `forms kept: ${list(plan.formsKept)}`,
      // Deleting a role takes it off every form's access list, and an empty list lets in anyone
      // who may view forms.
      ...(plan.roles.length > 0 && plan.formsKept.length > 0
        ? ["  If these forms were limited to the pack's roles, anyone who may view forms can open them after removal."]
        : []),
      ...held,
      'use --force to remove it',
    ].join('\n') + '\n');
    return 1;
  }
  if (held.length > 0) {
    process.stderr.write(`market remove failed: ${held.join('\n')}\n`);
    return 1;
  }
  const a = cliActor();
  try {
    await ctx.marketplacePacks.detach(id, {
      actor: { id: a.actorId ?? null, name: a.actorName, capabilities: await installerCapabilities(ctx) },
      auditActor: a,
    });
  } catch (err) {
    // A user was given one of the roles after the check above.
    if (err instanceof PackRemovalError) {
      process.stderr.write(`market remove failed: users still hold a role this pack made:\n${holderLines(err.holders).join('\n')}\n`);
      return 1;
    }
    throw err;
  }
  emit(opts.json, { removed: id, roles: plan.roles, layouts: plan.layouts, formsKept: plan.formsKept }, `removed ${id}`);
  return 0;
}

// ---------------------------------------------------------------------------
// browse / add: the enabled registries, read the same way as the studio's Browse tab
// ---------------------------------------------------------------------------

function registriesOf(ctx: AppContext) {
  return createMarketplaceRegistries({
    internalDb: ctx.internalDb,
    localRoot: ctx.cfg.MARKETPLACE_LOCAL_REGISTRY_ROOT ?? '',
    maxPayloadBytes: () => ctx.numberSettings.get('marketplace.max_payload_bytes'),
  });
}

export async function runMarketBrowse(opts: JsonOpt): Promise<number> {
  const ctx = await createAppContext(loadConfig());
  try {
    const { registries, listings, firstError } = await registriesOf(ctx).listAvailable(CE_VERSION);
    const rows = listings.map((l) => ({
      id: l.id, version: l.version, type: l.type, registry: l.registry.name,
      ...(l.ceVersion ? { ceVersion: l.ceVersion } : {}),
      ...(l.compatible === false ? { needsCe: l.ceVersion } : {}),
    }));
    if (opts.json) {
      emit(true, { registries: registries.map((r) => r.name), bundles: rows, ...(firstError ? { error: firstError } : {}) }, '');
    } else if (registries.length === 0) {
      process.stdout.write('no marketplace registry is enabled\n');
    } else {
      const lines = rows.map((r) => `${r.id.padEnd(24)} ${r.version.padEnd(12)} ${r.type.padEnd(14)} ${r.registry}${r.needsCe ? `  (needs CE ${r.needsCe})` : ''}`);
      process.stdout.write(`${lines.length ? lines.join('\n') : 'no bundles'}\n`);
    }
    if (firstError) process.stderr.write(`could not read ${firstError}\n`);
    return firstError && rows.length === 0 ? 1 : 0;
  } finally {
    await ctx.close();
  }
}

/** `<id>` or `<id>@<version>`. */
export function parseBundleSpec(spec: string): { id: string; version?: string } | null {
  const m = /^([a-z0-9][a-z0-9._-]*)(?:@([0-9A-Za-z.+-]+))?$/.exec(spec.trim());
  return m ? { id: m[1], ...(m[2] ? { version: m[2] } : {}) } : null;
}

export async function runMarketAdd(spec: string, opts: InstallOpts & { registry?: string }): Promise<number> {
  const parsed = parseBundleSpec(spec);
  if (!parsed) {
    process.stderr.write(`market add failed: "${spec}" is not <id> or <id>@<version>\n`);
    return 1;
  }
  const ctx = await createAppContext(loadConfig());
  let bundle: Bundle;
  try {
    ({ bundle } = await registriesOf(ctx).findBundle({ ...parsed, ...(opts.registry ? { registryName: opts.registry } : {}) }, CE_VERSION));
  } catch (err) {
    process.stderr.write(`market add failed: ${unreadableReason(err, CE_VERSION)}\n`);
    return 1;
  } finally {
    await ctx.close();
  }
  const code = await installBundle(bundle, opts, 'add');
  // installBundle treats anything that is not a content pack or a form as a plugin.
  const plugin = bundle.manifest.type !== 'content-pack' && bundle.manifest.type !== 'form-template';
  if (code === 0 && !opts.dryRun && !opts.json && plugin) {
    process.stdout.write('a running server loads this plugin after a restart\n');
  }
  return code;
}
