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
    }
  | { kind: 'setting'; id: 'syncIntervalMinutes' | 'updateCheckEnabled'; from: string; to: string; problem: null };

export interface PlanDifferenceDeps {
  listPlugins(): Promise<{ id: string; version: string; active: boolean }[]>;
  listPacks(): Promise<{ artifactId: string; version: string; status: string }[]>;
  syncIntervalMinutes(): Promise<number>;
  updateCheckEnabled(): Promise<boolean>;
  /** The bundle in the site's enabled registries. Throws with the reason when it cannot be had. */
  findBundle(spec: { id: string; version: string }): Promise<{ manifest: { type?: unknown; capabilities?: unknown } }>;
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

/** Steps in apply order: plugins, then packs, then settings, each in plan order. */
export async function planDifference(deps: PlanDifferenceDeps, plan: SitePlan): Promise<PlanStep[]> {
  const [plugins, packs, interval, updateCheck] = await Promise.all([
    deps.listPlugins(), deps.listPacks(), deps.syncIntervalMinutes(), deps.updateCheckEnabled(),
  ]);
  const activePlugin = new Map(plugins.filter((p) => p.active).map((p) => [p.id, p.version]));
  const pack = new Map(packs.map((p) => [p.artifactId, p]));

  const bundleStep = async (kind: 'plugin' | 'pack', id: string, from: string | null, to: string): Promise<PlanStep> => {
    try {
      const b = await deps.findBundle({ id, version: to });
      checkBundleKind(kind, id, b.manifest);
      // Manifest capabilities are objects ({ kind: 'host:db' }); the site admin is shown one line each.
      const caps = kind === 'plugin' && Array.isArray(b.manifest.capabilities)
        ? b.manifest.capabilities.map(capabilityLabel)
        : [];
      return { kind, id, from, to, capabilities: caps, problem: null };
    } catch (e) {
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
    findBundle: async (spec) => (await registries.findBundle(spec, CE_VERSION)).bundle,
  };
}
