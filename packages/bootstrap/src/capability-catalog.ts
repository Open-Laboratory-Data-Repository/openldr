import type { Kysely } from 'kysely';
import type { CapabilityReconciliation, InternalSchema } from '@openldr/db';
import type { AuditDetails } from './record-audit';
import { CAPABILITY_GROUPS, CAPABILITY_KEYS, permissionGroup, reservedPermissionGroups, type CapabilityGroup, type CapabilityMeta } from '@openldr/rbac';
import { storedNavLabel, storedPermissions, type PluginRow, type StoredPermission } from '@openldr/plugins';

/** A plugin permission as the Roles page shows it. `labels` carries the French and Portuguese text
 *  when the plugin gives it; the page falls back to English. */
export interface PluginCapabilityMeta extends CapabilityMeta {
  labels?: StoredPermission['labels'];
}

/** A catalog group. A plugin's group names the plugin it came from. */
export interface CatalogGroup extends CapabilityGroup {
  plugin?: string;
  capabilities: PluginCapabilityMeta[];
}

export interface CapabilityCatalog {
  /** CE's static keys plus the keys of active, enabled plugins. */
  keys(): Promise<string[]>;
  /** CE's static groups plus one group per active, enabled plugin that declares permissions. */
  groups(): Promise<CatalogGroup[]>;
  isKnown(key: string): Promise<boolean>;
  /** The keys active, enabled plugins add. Never a CE key. */
  pluginKeys(): Promise<string[]>;
  /** Drop the cache. Called after a plugin is installed, enabled, disabled, removed or rolled back. */
  invalidate(): void;
}

export interface CapabilityCatalogDeps {
  plugins: { list(): Promise<PluginRow[]> };
  logger?: { warn: (obj: Record<string, unknown>, msg: string) => void };
  /** How long a read of the plugin rows is reused. Default 5 seconds, so a second server process
   *  sees another's install soon enough. This process invalidates on every change. */
  ttlMs?: number;
  now?: () => number;
  /** CE's static keys. Tests pass a list to act as a later CE release. */
  ceKeys?: readonly string[];
  ceGroups?: CapabilityGroup[];
}

interface Snapshot {
  at: number;
  groups: CatalogGroup[];
  pluginKeys: string[];
}

/** The capability catalog (plan 2026-11-23-plugin-host-2b, ruling 3). Role validation, the Roles
 *  page catalog, the CLI role commands and profile pack role steps read it. The 067 ledger does not:
 *  it records CE keys only. */
export function createCapabilityCatalog(deps: CapabilityCatalogDeps): CapabilityCatalog {
  const ttl = deps.ttlMs ?? 5_000;
  const now = deps.now ?? Date.now;
  const ce = new Set(deps.ceKeys ?? CAPABILITY_KEYS);
  const ceGroups = deps.ceGroups ?? CAPABILITY_GROUPS;
  // Each clash is logged once per process, not on every refresh.
  const warned = new Set<string>();
  let snap: Snapshot | null = null;
  let loading: Promise<Snapshot> | null = null;

  function warnOnce(tag: string, obj: Record<string, unknown>, msg: string): void {
    if (warned.has(tag)) return;
    warned.add(tag);
    deps.logger?.warn(obj, msg);
  }

  async function load(): Promise<Snapshot> {
    let all: PluginRow[];
    try {
      all = await deps.plugins.list();
    } catch (err) {
      // No plugins table yet, or the database is away. CE's own keys still work, and a save keeps
      // a stored plugin key as an unlisted one, so nothing is lost.
      deps.logger?.warn({ err }, 'the capability catalog could not read the installed plugins; it lists CE capabilities only for now');
      return { at: now(), groups: [], pluginKeys: [] };
    }
    const rows = all.filter((r) => r.active && r.enabled);
    rows.sort((a, b) => a.id.localeCompare(b.id));
    const claimed = new Map<string, string>();
    const groups: CatalogGroup[] = [];
    for (const row of rows) {
      const caps: PluginCapabilityMeta[] = [];
      for (const p of storedPermissions(row.manifest)) {
        // A later CE release added this key. CE owns it; the plugin's declaration is ignored.
        if (ce.has(p.key)) {
          warnOnce(`ce:${row.id}:${p.key}`, { plugin: row.id, key: p.key },
            'a plugin declares a permission that is now a CE capability; CE owns the key and the plugin declaration is ignored');
          continue;
        }
        const owner = claimed.get(p.key);
        if (owner) {
          // The group rule makes this unreachable for installs since migration 142. Kept as a
          // defensive path for rows written before it.
          warnOnce(`dup:${row.id}:${p.key}`, { plugin: row.id, key: p.key, owner },
            'two installed plugins declare the same permission; the first keeps it');
          continue;
        }
        claimed.set(p.key, row.id);
        caps.push({ key: p.key, group: `plugin:${row.id}`, label: p.label, description: p.description, ...(p.labels ? { labels: p.labels } : {}) });
      }
      if (caps.length) groups.push({ key: `plugin:${row.id}`, label: storedNavLabel(row.manifest) ?? row.id, plugin: row.id, capabilities: caps });
    }
    return { at: now(), groups, pluginKeys: [...claimed.keys()] };
  }

  async function current(): Promise<Snapshot> {
    if (snap && now() - snap.at < ttl) return snap;
    if (!loading) {
      const p = load();
      loading = p;
      p.then((s) => { if (loading === p) snap = s; }, () => {}).finally(() => { if (loading === p) loading = null; });
    }
    return loading;
  }

  return {
    async keys() {
      return [...ce, ...(await current()).pluginKeys];
    },
    async groups() {
      return [...ceGroups, ...(await current()).groups];
    },
    async isKnown(key) {
      return ce.has(key) || (await current()).pluginKeys.includes(key);
    },
    async pluginKeys() {
      return [...(await current()).pluginKeys];
    },
    invalidate() {
      snap = null;
      loading = null;
    },
  };
}

/** Group a reconciliation's grants into one audit event per role. Pure, so the grouping is
 *  testable without a live context. Empty in → empty out: a boot that changed nothing writes
 *  no events, which is what keeps the signal meaningful across ordinary restarts. Here, not in
 *  index.ts, so the ingest context can record its grants without importing index.ts. */
export function capabilityBackfillEvents(
  granted: CapabilityReconciliation['granted'],
): AuditDetails[] {
  const byRole = new Map<string, { slug: string; capabilities: string[] }>();
  for (const g of granted) {
    const entry = byRole.get(g.roleId) ?? { slug: g.slug, capabilities: [] };
    entry.capabilities.push(g.capability);
    byRole.set(g.roleId, entry);
  }
  return [...byRole].map(([roleId, { slug, capabilities }]) => ({
    action: 'role.capability.backfill',
    entityType: 'role',
    entityId: roleId,
    metadata: { slug, capabilities },
  }));
}

export interface PluginPermissionSyncDeps {
  catalog: CapabilityCatalog;
  roles: { grantAdministrator(keys: string[]): Promise<Array<{ slug: string; roleId: string; capability: string }>> };
  /** Records what was granted, one call per role. */
  record?: (actorName: string, granted: Array<{ slug: string; roleId: string; capability: string }>) => Promise<void>;
}

/** Keeps the catalog and the Administrator in step with the installed plugins (rulings 3 and 4).
 *  `onChange` goes to the plugin runtime. `grantAll` runs at boot, for a plugin installed before
 *  this. Install, enable and rollback grant; disable and removal keep the grants (kept). */
export function createPluginPermissionSync(deps: PluginPermissionSyncDeps) {
  async function grantAll(actorName: string): Promise<void> {
    const granted = await deps.roles.grantAdministrator(await deps.catalog.pluginKeys());
    if (granted.length && deps.record) await deps.record(actorName, granted);
  }
  return {
    grantAll,
    async onChange(e: { id: string; action: 'install' | 'enable' | 'disable' | 'remove' | 'rollback' }): Promise<void> {
      deps.catalog.invalidate();
      if (e.action === 'install' || e.action === 'enable' || e.action === 'rollback') await grantAll('plugin-install');
    },
  };
}

/** At boot: a permission group a plugin owns that CE now keeps for itself, because a CE release
 *  added a capability in it. CE wins (the catalog ignores a plugin key equal to a CE key). Log a
 *  warning naming the plugin and the roles holding the plugin's keys in that group, so an operator
 *  can review them. Returns what it warned about. */
export async function warnPluginOwnedCeGroups(deps: {
  db: Kysely<InternalSchema>;
  logger: { warn: (obj: Record<string, unknown>, msg: string) => void };
  ceKeys?: readonly string[];
  ceGroups?: readonly { key: string }[];
}): Promise<Array<{ group: string; plugin: string; roles: string[] }>> {
  const ceKeys = deps.ceKeys ?? CAPABILITY_KEYS;
  const reserved = [...reservedPermissionGroups(ceKeys, deps.ceGroups ?? CAPABILITY_GROUPS)];
  const owned = await deps.db.selectFrom('plugin_permission_groups').select(['group', 'plugin_id']).where('group', 'in', reserved).execute();
  const ce = new Set(ceKeys);
  const out: Array<{ group: string; plugin: string; roles: string[] }> = [];
  if (owned.length === 0) return out;
  // Matched by the key's group in code, not with LIKE, where `_` and `%` in a group are wildcards.
  const held = await deps.db
    .selectFrom('role_capabilities')
    .innerJoin('roles', 'roles.id', 'role_capabilities.role_id')
    .select(['roles.slug as slug', 'role_capabilities.capability as capability'])
    .execute();
  for (const o of owned) {
    const rows = held.filter((r) => r.capability.includes('.') && permissionGroup(r.capability) === o.group);
    const roles = [...new Set(rows.filter((r) => !ce.has(r.capability)).map((r) => r.slug))].sort();
    out.push({ group: o.group, plugin: o.plugin_id, roles });
    deps.logger.warn({ group: o.group, plugin: o.plugin_id, roles },
      `CE now has capabilities in the permission group '${o.group}', which the plugin ${o.plugin_id} owns; CE wins, review the roles holding the plugin's keys in it`);
  }
  return out;
}
