import { readUpdaterHeartbeat } from './update-files';
import type { SitePlan } from '@openldr/sync';
import { capabilityLabel } from '@openldr/marketplace';
import { createMarketplaceRegistries } from './marketplace-registries';
import { getSyncConfig } from './sync-settings';
import { CE_VERSION } from './plugin-registry';
// Type-only: index.ts re-exports this module, so a value import of AppContext would make a cycle.
import type { AppContext } from './index';

// Central management slice 2, site side: what a plan from central would change here. Worked out
// fresh whenever someone looks and again at approval, so it always matches what the site has.
// It never removes anything: a plugin or pack the plan does not name is left alone (plan call 2).

export type PlanStep =
  | {
      kind: 'plugin' | 'pack';
      id: string;
      from: string | null;
      to: string;
      /** A plugin's capabilities, acknowledged on approval. Empty for a pack. */
      capabilities: string[];
      /** Why this step may fail, read from the site's registries; null when nothing is known. */
      problem: string | null;
      /** Slice 4: only the plan's newer OpenLDR can have this bundle, so it runs after the update. */
      afterUpdate?: true;
    }
  | { kind: 'setting'; id: 'syncIntervalMinutes' | 'updateCheckEnabled'; from: string; to: string; problem: null }
  /** Slice 4: update OpenLDR itself. Last, unless a bundle in the same plan needs it first. */
  | { kind: 'openldr'; id: 'openldr'; from: string; to: string; first: boolean; problem: string | null };

export interface PlanDifferenceDeps {
  listPlugins(): Promise<{ id: string; version: string; active: boolean }[]>;
  listPacks(): Promise<{ artifactId: string; version: string; status: string }[]>;
  syncIntervalMinutes(): Promise<number>;
  updateCheckEnabled(): Promise<boolean>;
  /** The OpenLDR version this site runs. */
  runningVersion: string;
  /** Why this install cannot update itself, or null when it can (slice 4). */
  updateSupport(): string | null;
  /** The bundle in the site's enabled registries, as an OpenLDR of `ceVersion` (the running one when
   *  left out) would see it. Throws with the reason when it cannot be had. */
  findBundle(spec: { id: string; version: string }, ceVersion?: string): Promise<{ manifest: { type?: unknown; capabilities?: unknown; compatibility?: unknown } }>;
}

/** Throws when the bundle is not the kind the plan names. The installer goes by the bundle's own
 *  type, so a pack listed as a plugin would otherwise preview as one thing and install as another.
 *  Shared by the preview and the apply. */
export function checkBundleKind(kind: 'plugin' | 'pack', id: string, manifest: { type?: unknown }): void {
  const type = typeof manifest.type === 'string' ? manifest.type : 'plugin';
  if (kind === 'pack' && type !== 'content-pack') throw new Error(`${id} is a ${type}, not a content pack`);
  if (kind === 'plugin' && (type === 'content-pack' || type === 'form-template')) throw new Error(`${id} is a ${type}, not a plugin`);
}

const onOff = (b: boolean): string => (b ? 'on' : 'off');
const messageOf = (e: unknown): string => (e instanceof Error ? e.message : String(e));

const PLAIN = /^(\d{1,9})\.(\d{1,9})\.(\d{1,9})$/;
/** Negative, zero or positive, as a against b. Null when either is not a plain X.Y.Z. */
function comparePlain(a: string, b: string): number | null {
  const x = PLAIN.exec(a);
  const y = PLAIN.exec(b);
  if (!x || !y) return null;
  for (let i = 1; i <= 3; i++) {
    const d = Number(x[i]) - Number(y[i]);
    if (d !== 0) return d;
  }
  return 0;
}

/** Steps in apply order: plugins, then packs, then settings, each in plan order. An OpenLDR update
 *  goes last, or first when a bundle in the plan can only be had after it (spec, "my call"). */
export async function planDifference(deps: PlanDifferenceDeps, plan: SitePlan): Promise<PlanStep[]> {
  const [plugins, packs, interval, updateCheck] = await Promise.all([
    deps.listPlugins(), deps.listPacks(), deps.syncIntervalMinutes(), deps.updateCheckEnabled(),
  ]);
  const activePlugin = new Map(plugins.filter((p) => p.active).map((p) => [p.id, p.version]));
  const pack = new Map(packs.map((p) => [p.artifactId, p]));

  const running = deps.runningVersion;
  const target = plan.openldrVersion;
  // The plan moves OpenLDR forward: a bundle that only the target can have waits for the update.
  const forward = target !== undefined && (comparePlain(target, running) ?? 0) > 0;

  const bundleStep = async (kind: 'plugin' | 'pack', id: string, from: string | null, to: string): Promise<PlanStep> => {
    const describe = (b: { manifest: { type?: unknown; capabilities?: unknown } }, afterUpdate: boolean): PlanStep => {
      checkBundleKind(kind, id, b.manifest);
      // Manifest capabilities are objects ({ kind: 'host:db' }); the site admin is shown one line each.
      const caps = kind === 'plugin' && Array.isArray(b.manifest.capabilities)
        ? b.manifest.capabilities.map(capabilityLabel)
        : [];
      return { kind, id, from, to, capabilities: caps, problem: null, ...(afterUpdate ? { afterUpdate: true as const } : {}) };
    };
    try {
      // The registry refuses a bundle whose range leaves out the OpenLDR it is asked for
      // (marketplace-registries.ts), with the reason the admin then sees.
      return describe(await deps.findBundle({ id, version: to }), false);
    } catch (e) {
      if (forward) {
        try {
          return describe(await deps.findBundle({ id, version: to }, target), true);
        } catch {
          // Not to be had after the update either: the first reason is the one to show.
        }
      }
      return { kind, id, from, to, capabilities: [], problem: messageOf(e) };
    }
  };

  const steps: PlanStep[] = [];
  for (const p of plan.plugins) {
    const from = activePlugin.get(p.id) ?? null;
    if (from !== p.version) steps.push(await bundleStep('plugin', p.id, from, p.version));
  }
  for (const p of plan.packs) {
    const have = pack.get(p.id);
    if (!have || have.version !== p.version || have.status === 'failed') {
      steps.push(await bundleStep('pack', p.id, have?.version ?? null, p.version));
    }
  }
  const s = plan.settings;
  if (s.syncIntervalMinutes !== undefined && s.syncIntervalMinutes !== interval) {
    steps.push({ kind: 'setting', id: 'syncIntervalMinutes', from: String(interval), to: String(s.syncIntervalMinutes), problem: null });
  }
  if (s.updateCheckEnabled !== undefined && s.updateCheckEnabled !== updateCheck) {
    steps.push({ kind: 'setting', id: 'updateCheckEnabled', from: onOff(updateCheck), to: onOff(s.updateCheckEnabled), problem: null });
  }
  if (target !== undefined && target !== running) {
    const order = comparePlain(target, running);
    const problem = order === null ? 'This copy runs from source code. Update it with git.'
      : order < 0 ? `A plan never moves OpenLDR back: this site runs ${running} and the plan names ${target}.`
      : deps.updateSupport();
    const first = steps.some((x) => (x.kind === 'plugin' || x.kind === 'pack') && x.afterUpdate === true);
    const update: PlanStep = { kind: 'openldr', id: 'openldr', from: running, to: target, first, problem };
    if (first) steps.unshift(update);
    else steps.push(update);
  }
  return steps;
}

/** The difference against this install. */
export function planDifferenceDeps(ctx: AppContext): PlanDifferenceDeps {
  const registries = createMarketplaceRegistries({
    internalDb: ctx.internalDb,
    localRoot: ctx.cfg.MARKETPLACE_LOCAL_REGISTRY_ROOT ?? '',
    maxPayloadBytes: () => ctx.numberSettings.get('marketplace.max_payload_bytes'),
  });
  return {
    listPlugins: () => ctx.plugins.list(),
    listPacks: () => ctx.marketplacePacks.list(),
    syncIntervalMinutes: async () => (await getSyncConfig(ctx.appSettings)).intervalMinutes,
    updateCheckEnabled: async () => (await ctx.updateCheck.read(CE_VERSION)).enabled,
    runningVersion: CE_VERSION,
    updateSupport: () => updateSupport(ctx.cfg),
    findBundle: async (spec, ce = CE_VERSION) => (await registries.findBundle(spec, ce)).bundle,
  };
}

/** A Docker server's helper counts as running while its heartbeat is this fresh (slice 5). */
const HEARTBEAT_FRESH_MS = 3 * 60_000;

/** Why this install cannot update OpenLDR itself, or null. The desktop app and the launcher,
 *  running from a release, can: they outlive the server and swap the release folder (slice 4). A
 *  Docker server can while its self-update helper beats (slice 5). */
export function updateSupport(cfg: Pick<AppContext['cfg'], 'OPENLDR_INSTALL_KIND' | 'OPENLDR_DATA_DIR' | 'OPENLDR_RELEASE_DIR'>, now: Date = new Date()): string | null {
  if (cfg.OPENLDR_INSTALL_KIND === 'server') {
    const beat = cfg.OPENLDR_DATA_DIR ? readUpdaterHeartbeat(cfg.OPENLDR_DATA_DIR) : null;
    if (!beat) return 'Self-update is off on this server. Turn it on with install.sh --self-update, or update by hand as the upgrading guide says.';
    const age = now.getTime() - Date.parse(beat.at);
    // A clock a little ahead (age just below 0) still counts: the helper and the api share a host.
    return age <= HEARTBEAT_FRESH_MS && age >= -60_000 ? null : 'The self-update helper on this server is not running.';
  }
  if (!cfg.OPENLDR_RELEASE_DIR) return 'This copy runs from source code. Update it with git.';
  if (!cfg.OPENLDR_DATA_DIR) return 'This server cannot restart itself.';
  return null;
}
