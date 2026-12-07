import type { Kysely } from 'kysely';
import {
  HttpRegistrySource,
  LocalRegistrySource,
  isCompatible,
  type Bundle,
  type RegistryListing,
  type RegistrySource,
} from '@openldr/marketplace';
import { createRegistryStore, type InternalSchema, type RegistryRecord } from '@openldr/db';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import type { AuditStore } from '@openldr/audit';
import type { Logger } from '@openldr/core';
import { recordAuditEvent, type AuditActor } from './record-audit';

// The marketplace registries, read the same way by the server's Browse routes and the CLI's
// `market browse` and `market add`. One place chooses a registry's source and reads its list, so the
// two cannot drift apart.

export interface MarketplaceRegistriesDeps {
  internalDb: Kysely<InternalSchema>;
  /** MARKETPLACE_LOCAL_REGISTRY_ROOT: a local registry must sit inside it when it is set. */
  localRoot: string;
  /** The download cap, read on each use so a changed setting needs no restart. */
  maxPayloadBytes: () => Promise<number>;
  fetchImpl?: typeof fetch;
}

/** One bundle in one registry, with whether this CE can run it when the list knows. */
export interface AvailableListing extends RegistryListing {
  registry: RegistryRecord;
  /** Set only when the listing carries the bundle's CE range. */
  compatible?: boolean;
}

export function createMarketplaceRegistries(deps: MarketplaceRegistriesDeps) {
  const store = createRegistryStore(deps.internalDb);

  async function sourceFor(reg: RegistryRecord): Promise<RegistrySource> {
    return reg.kind === 'http'
      ? new HttpRegistrySource(reg.location, deps.fetchImpl ?? fetch, undefined, await deps.maxPayloadBytes())
      : new LocalRegistrySource(reg.location, deps.localRoot);
  }

  async function enabled(): Promise<RegistryRecord[]> {
    return (await store.list()).filter((r) => r.enabled);
  }

  /** Every enabled registry's bundles. A registry that cannot be read is skipped, and the first such
   *  failure is returned with the registry's name in front, so a reader can tell which one broke. */
  async function listAvailable(ceVersion: string): Promise<{ registries: RegistryRecord[]; listings: AvailableListing[]; firstError?: string }> {
    const registries = await enabled();
    const listings: AvailableListing[] = [];
    let firstError: string | undefined;
    for (const reg of registries) {
      try {
        for (const l of await (await sourceFor(reg)).list()) {
          listings.push({ ...l, registry: reg, ...(l.ceVersion ? { compatible: isCompatible(l.ceVersion, ceVersion) } : {}) });
        }
      } catch (e) {
        firstError = firstError ?? `${reg.name}: ${e instanceof Error ? e.message : 'registry unreachable'}`;
      }
    }
    return { registries, listings, ...(firstError ? { firstError } : {}) };
  }

  /** The bundle a person names by id, optional version and optional registry name. Refuses with a
   *  plain reason when none or more than one registry has it, or when this CE cannot run it. */
  async function findBundle(
    spec: { id: string; version?: string; registryName?: string },
    ceVersion: string,
  ): Promise<{ bundle: Bundle; listing: AvailableListing }> {
    const { listings, firstError } = await listAvailable(ceVersion);
    const wanted = spec.registryName?.toLowerCase();
    const matches = listings.filter((l) => {
      if (l.id !== spec.id) return false;
      if (wanted && l.registry.name.toLowerCase() !== wanted) return false;
      if (!spec.version) return true;
      return l.version === spec.version || (l.versions ?? []).some((v) => v.version === spec.version);
    });
    const name = spec.version ? `${spec.id}@${spec.version}` : spec.id;
    if (matches.length === 0) {
      const where = spec.registryName ? ` in registry "${spec.registryName}"` : ' in any enabled registry';
      throw new Error(`${name} was not found${where}${firstError ? ` (one registry could not be read: ${firstError})` : ''}`);
    }
    if (matches.length > 1) {
      const names = matches.map((m) => `"${m.registry.name}" (${m.version})`).join(', ');
      throw new Error(`${name} is in more than one registry: ${names}. Choose one with --registry <name>.`);
    }
    const listing = matches[0];
    const chosen = spec.version ?? listing.version;
    // The listing's range describes its newest version only, so it decides only when that is the one
    // wanted: an incompatible newest version must not hide a compatible older one asked for.
    if (chosen === listing.version && listing.compatible === false) {
      throw new Error(`${listing.id} ${listing.version} needs CE ${listing.ceVersion}; this CE is ${ceVersion}`);
    }
    const ref = chosen !== listing.version
      ? (listing.versions ?? []).find((v) => v.version === chosen)!.ref
      : listing.ref;
    const bundle = await (await sourceFor(listing.registry)).getBundle(ref);
    // The downloaded manifest is what will be installed: it must be the bundle asked for, and its own
    // range must include this CE (a listing may carry no range, and an older version has its own).
    const m = bundle.manifest as { id?: unknown; version?: unknown; compatibility?: { ceVersion?: unknown } };
    if (m.id !== spec.id || m.version !== chosen) {
      throw new Error(`the registry gave ${String(m.id)}@${String(m.version)} for ${spec.id}@${chosen}`);
    }
    const range = m.compatibility?.ceVersion;
    if (typeof range === 'string' && !isCompatible(range, ceVersion)) {
      throw new Error(`${spec.id} ${chosen} needs CE ${range}; this CE is ${ceVersion}`);
    }
    return { bundle, listing };
  }

  return { store, sourceFor, enabled, listAvailable, findBundle };
}

export type MarketplaceRegistries = ReturnType<typeof createMarketplaceRegistries>;

// ── Adding and changing a registry ──
// Studio's POST and PUT /api/marketplace/registries and `openldr market registry add | set` call
// these. A registry is a source of installable code, so each change is audited. A local registry's
// location is stored as typed: the server resolves a relative one against
// MARKETPLACE_LOCAL_REGISTRY_ROOT when it reads it, never against where the CLI runs.

export const registryInputSchema = z.object({
  name: z.string().min(1), kind: z.enum(['local', 'http']), location: z.string().min(1), enabled: z.boolean().optional(),
});
export const registryPatchSchema = z.object({
  name: z.string().min(1).optional(), kind: z.enum(['local', 'http']).optional(),
  location: z.string().min(1).optional(), enabled: z.boolean().optional(),
});

export class RegistryInputError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'RegistryInputError';
  }
}

export class UnknownRegistryError extends Error {
  constructor(readonly id: string) {
    super('registry not found');
    this.name = 'UnknownRegistryError';
  }
}

interface RegistryWriteContext { internalDb: Kysely<InternalSchema>; audit: AuditStore; logger: Logger }

function issues(error: z.ZodError): string {
  return error.issues.map((i) => `${i.path.join('.') || 'input'}: ${i.message}`).join('; ');
}

export async function createRegistry(ctx: RegistryWriteContext, actor: AuditActor, body: unknown): Promise<RegistryRecord> {
  const p = registryInputSchema.safeParse(body);
  if (!p.success) throw new RegistryInputError(issues(p.error));
  const store = createRegistryStore(ctx.internalDb);
  const id = randomUUID();
  await store.create({ id, ...p.data });
  await recordAuditEvent(ctx, actor, {
    action: 'marketplace.registry.create', entityType: 'marketplace.registry', entityId: id,
    metadata: { name: p.data.name, kind: p.data.kind, location: p.data.location, enabled: p.data.enabled ?? true },
  });
  const created = await store.get(id);
  if (!created) throw new Error('the registry was created but cannot be read back');
  return created;
}

export async function updateRegistry(ctx: RegistryWriteContext, actor: AuditActor, id: string, body: unknown): Promise<RegistryRecord> {
  const p = registryPatchSchema.safeParse(body);
  if (!p.success) throw new RegistryInputError(issues(p.error));
  const store = createRegistryStore(ctx.internalDb);
  if (!(await store.get(id))) throw new UnknownRegistryError(id);
  await store.update(id, p.data);
  await recordAuditEvent(ctx, actor, {
    action: 'marketplace.registry.update', entityType: 'marketplace.registry', entityId: id,
    metadata: { fields: Object.keys(p.data), ...p.data },
  });
  const updated = await store.get(id);
  if (!updated) throw new UnknownRegistryError(id);
  return updated;
}
