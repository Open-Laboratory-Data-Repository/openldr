import { createHash } from 'node:crypto';
import {
  canonicalJSON, evaluateTrust, isCompatible, keyFingerprint, parseContentPack, summarizeContentPack, verifyBundle,
  type Bundle, type ContentPack, type ContentPackStep, type TrustStore,
} from '@openldr/marketplace';
import type { MarketplaceInstallStore, MarketplaceInstallRow } from '@openldr/db';
import { safeRecord, type AuditEventInput, type AuditStore } from '@openldr/audit';
import { redact, type Logger } from '@openldr/core';
import type { MapLevel, PackMappingInput, PackMappingPlan } from './test-mapping';
import type { PackDataset } from './warehouse-datasets';
import {
  checkProfileSteps, dropLeftOut, previewRemoval, removeProfileItems, runProfileStep,
  type InstallerCapabilities, type ProfileDeps, type Removed,
} from './content-pack-profile';
import type { AuditActor } from './record-audit';

type Actor = { id: string | null; name: string };
/** Who the audit rows name. Absent means a user with the actor's id and name, as the routes record. */
type Audited = AuditActor | undefined;
type StepOutcome = { ok: true } | { ok: false; error: string };

/** One custom query a pack created or replaced, with its row before and after. */
export interface PackQueryChange {
  id: string;
  outcome: 'created' | 'replaced';
  before: unknown;
  after: unknown;
}

/** What link-matching would do for one register. `wouldLink` is null when the register is not loaded yet. */
export interface LinkPreview { registerUrl: string; wouldLink: number | null }

export interface ContentPackDeps {
  installStore: MarketplaceInstallStore;
  trustStore: TrustStore;
  audit: Pick<AuditStore, 'record'>;
  logger: Logger;
  /** The running CE version. A pack whose `compatibility.ceVersion` range excludes it is refused. */
  ceVersion: string;
  /** Loads a terminology resource as installed by the pack `packId` (its source shows as that pack). */
  loadResource(json: unknown, packId: string): Promise<{ resourceUrl: string }>;
  /** Throws when the resource would not load. Writes nothing. */
  checkResource(json: unknown): void;
  /** Throws when the query file would not import. Writes nothing. */
  checkQueries(file: unknown): void;
  /** Imports with replace, and records each created or replaced query as the pack `packId`'s. Returns
   *  each created or replaced query with its row before and after. */
  importQueries(file: unknown, packId: string): Promise<{ changes: PackQueryChange[] }>;
  register(input: { url: string; name: string; code: string; csv: string; extraColumns?: string[]; apply: boolean; actor: Actor }): Promise<StepOutcome>;
  linkMatching(registerUrl: string, actor: Actor): Promise<{ ok: true; counts: Record<string, number> } | { ok: false; error: string }>;
  /** Link-matching with `apply: false`. Writes nothing. */
  previewLinkMatching(registerUrl: string): Promise<
    | { ok: true; wouldLink: number }
    | { ok: false; reason: 'unknown-register' | 'deactivated-register'; error: string }
  >;
  /** Throws when the pack's datasets would not install: a warehouse that is not PostgreSQL, SQL that is
   *  not one read-only SELECT, a name another pack owns. Writes nothing. `ownerPack` is the pack's id. */
  checkDatasets(ownerPack: string, tables: PackDataset[]): Promise<void>;
  /** Saves the datasets and builds each in the warehouse. Throws at the first build that fails. */
  installDatasets(ownerPack: string, tables: PackDataset[]): Promise<void>;
  /** Resolve a pack's test or result mappings by LOINC, writing nothing (mapping specs 4.7). */
  planTestMappings(mappings: PackMappingInput[], level: MapLevel): Promise<PackMappingPlan>;
  /** Write the resolvable ones and rebuild test_map once. Existing mappings are kept. */
  applyTestMappings(mappings: PackMappingInput[], level: MapLevel): Promise<PackMappingPlan>;
  /** What the needs, role, layout and form steps read and write. */
  profile: ProfileDeps;
}

export interface ContentPackInstallOptions {
  /** `capabilities` absent means 'all': nothing limits what the installer may grant. */
  actor: { id?: string | null; name: string; capabilities?: InstallerCapabilities };
  /** Who the audit rows name, as cliActor() gives it: type cli, or the signed-in user in served mode.
   *  Absent means a user with `actor`'s id and name. */
  auditActor?: AuditActor;
  sourceRef?: string;
}

export interface ContentPackInstallResult {
  id: string;
  version: string;
  status: 'installed' | 'failed';
  failedStep?: number;
  error?: string;
}

const messageOf = (err: unknown): string => (err instanceof Error ? err.message : String(err));

export function createContentPackInstaller(deps: ContentPackDeps) {
  const { installStore, trustStore } = deps;

  /** Best effort. A failed audit write is logged and never fails a step that already wrote. */
  const record = (e: AuditEventInput): Promise<void> => safeRecord(deps.audit as AuditStore, deps.logger, e);
  const who = (actor: Actor, audited: Audited): AuditActor =>
    audited ?? { actorType: 'user', actorId: actor.id, actorName: actor.name };
  /** Audits one role or layout a pack update or removal deleted, the way the roles and layouts routes audit a delete. */
  const recordRemoved = (actor: Actor, audited: Audited, pack: string) => (r: Removed): Promise<void> => record({
    ...who(actor, audited), action: `${r.kind}.delete`, entityType: r.kind, entityId: r.itemId,
    before: r.before, after: null, metadata: { source: 'content-pack', pack, key: r.key, name: r.name },
  });

  /**
   * Pass 1. Everything that can be checked without writing. Throws on the first problem.
   * Returns the parsed pack, its step summary and what link-matching would link.
   */
  async function verify(bundle: Bundle, actor: Actor, caps: InstallerCapabilities) {
    if (bundle.manifest.type !== 'content-pack' || bundle.manifest.payload.kind !== 'content-pack') {
      throw new Error(`not a content-pack: ${bundle.manifest.type}`);
    }
    if ((bundle.manifest.capabilities ?? []).length > 0) throw new Error('a content pack declares no capabilities');
    const range = bundle.manifest.compatibility.ceVersion;
    if (!isCompatible(range, deps.ceVersion)) {
      throw new Error(`${bundle.manifest.id}@${bundle.manifest.version} needs CE ${range}; this is CE ${deps.ceVersion}`);
    }

    const publisher = bundle.manifest.publisher;
    if (!publisher) throw new Error('a content pack must be signed by a publisher');
    if (!verifyBundle(bundle).valid) throw new Error('bundle failed verification');
    // The signature only covers bundle.raw. Reject a parsed manifest that diverges from it.
    if (bundle.manifest.id !== bundle.raw.id || bundle.manifest.version !== bundle.raw.version) {
      throw new Error('manifest does not match signed payload');
    }
    const decision = evaluateTrust(publisher.id, keyFingerprint(bundle.publicKeyDer), await trustStore.get(publisher.id));
    if (decision.decision === 'key-mismatch') throw new Error('publisher key does not match the pinned key');

    const payload = bundle.manifest.payload;
    if (createHash('sha256').update(bundle.wasm).digest('hex') !== payload.packSha256) {
      throw new Error('pack.json does not match the signed hash');
    }
    const pack: ContentPack = parseContentPack(JSON.parse(new TextDecoder().decode(bundle.wasm)));
    const steps = summarizeContentPack(pack);
    if (canonicalJSON(payload.steps) !== canonicalJSON(steps)) throw new Error('step list does not match pack.json');

    const linkPreview: LinkPreview[] = [];
    const testMapPreview: Array<PackMappingPlan & { level: MapLevel }> = [];
    const packRegisters = new Set<string>();
    for (const step of pack.steps) {
      switch (step.kind) {
        case 'code-system':
        case 'value-set':
          deps.checkResource(step.resource);
          break;
        case 'custom-queries':
          deps.checkQueries(step.file);
          break;
        case 'datasets':
          await deps.checkDatasets(bundle.manifest.id, step.tables);
          break;
        case 'facility-register': {
          const out = await deps.register({ url: step.url, name: step.name, code: step.code, csv: step.csv, extraColumns: step.extraColumns, apply: false, actor });
          if (!out.ok) throw new Error(out.error);
          packRegisters.add(step.url);
          break;
        }
        case 'link-matching': {
          const out = await deps.previewLinkMatching(step.registerUrl);
          if (out.ok) {
            linkPreview.push({ registerUrl: step.registerUrl, wouldLink: out.wouldLink });
          } else if (out.reason === 'unknown-register' && packRegisters.has(step.registerUrl)) {
            // An earlier step of this pack creates the register. Its rows cannot be counted before they load.
            linkPreview.push({ registerUrl: step.registerUrl, wouldLink: null });
          } else {
            throw new Error(out.error);
          }
          break;
        }
        case 'test-mappings':
        case 'result-mappings': {
          const level: MapLevel = step.kind === 'test-mappings' ? 'test' : 'result';
          testMapPreview.push({ level, ...(await deps.planTestMappings(step.mappings, level)) });
          break;
        }
        case 'needs':
        case 'role':
        case 'layout':
        case 'form':
          // Checked together below: they read each other (a layout names a role an earlier step makes).
          break;
      }
    }
    await checkProfileSteps(deps.profile, bundle.manifest.id, pack.steps, caps);
    return { pack, steps, linkPreview, testMapPreview };
  }

  async function runStep(
    step: ContentPackStep, actor: Actor, audited: Audited, at: { pack: string; step: number; packId: string; version: string },
  ): Promise<void> {
    const source = { source: 'content-pack', pack: at.pack, step: at.step };
    switch (step.kind) {
      case 'code-system':
      case 'value-set': {
        const result = await deps.loadResource(step.resource, at.pack);
        await record({
          ...who(actor, audited), action: 'term.import', entityType: 'term', entityId: result.resourceUrl,
          metadata: { ...source, result },
        });
        return;
      }
      case 'facility-register': {
        // The register helper writes its own `facility.import` audit.
        const out = await deps.register({ url: step.url, name: step.name, code: step.code, csv: step.csv, extraColumns: step.extraColumns, apply: true, actor });
        if (!out.ok) throw new Error(out.error);
        return;
      }
      case 'link-matching': {
        const out = await deps.linkMatching(step.registerUrl, actor);
        if (!out.ok) throw new Error(out.error);
        await record({
          ...who(actor, audited), action: 'facility.link-matching', entityType: 'facility',
          entityId: `facility-register:${step.registerUrl}`, before: null, after: null,
          metadata: { ...source, registerUrl: step.registerUrl, counts: out.counts },
        });
        return;
      }
      case 'custom-queries': {
        // A pack's queries sit in a Query page group named for the pack, so a reader can tell where
        // each came from. A query the pack already placed in a group keeps that group.
        const { changes } = await deps.importQueries({
          ...step.file,
          queries: step.file.queries.map((q) => ((q as { group?: unknown }).group ? q : { ...q, group: at.packId })),
        }, at.packId);
        for (const c of changes) {
          // A pack replaces a query by name, so the before row keeps the SQL it overwrote.
          await record({
            ...who(actor, audited), action: c.outcome === 'created' ? 'customQuery.create' : 'customQuery.update',
            entityType: 'customQuery', entityId: c.id,
            before: c.outcome === 'created' ? null : c.before, after: c.after, metadata: source,
          });
        }
        return;
      }
      case 'datasets': {
        // Owned by the pack's id, without its version, so the next version replaces its own datasets.
        await deps.installDatasets(at.packId, step.tables);
        await record({
          ...who(actor, audited), action: 'dataset.install', entityType: 'dataset', entityId: at.packId,
          before: null, after: null,
          metadata: { ...source, names: step.tables.map((t) => t.name) },
        });
        return;
      }
      case 'test-mappings':
      case 'result-mappings': {
        const level: MapLevel = step.kind === 'test-mappings' ? 'test' : 'result';
        const plan = await deps.applyTestMappings(step.mappings, level);
        await record({
          ...who(actor, audited), action: 'test_mapping.pack', entityType: 'test_mapping', entityId: `pack:${at.pack}`,
          before: null, after: null,
          metadata: {
            ...source,
            level,
            mapped: plan.mapped.map((m) => ({ system: m.system, code: m.code, catalogCode: m.catalogCode })),
            kept: plan.kept, skipped: plan.skipped,
            mappedCount: plan.mapped.length, keptCount: plan.kept.length, skippedCount: plan.skipped.length,
          },
        });
        return;
      }
      case 'needs':
      case 'role':
      case 'layout':
      case 'form': {
        // Owned by the pack's id, without its version, so a second run updates what the first made.
        const out = await runProfileStep(deps.profile, at.packId, at.version, step, actor.id);
        if (out) await record({ ...who(actor, audited), ...out, metadata: source });
        return;
      }
    }
  }

  async function check(bundle: Bundle): Promise<{ steps: { kind: string; label: string; count: number }[]; linkPreview: LinkPreview[]; testMapPreview: Array<PackMappingPlan & { level: MapLevel }> }> {
    const { steps, linkPreview, testMapPreview } = await verify(bundle, { id: null, name: 'check' }, 'all');
    return { steps, linkPreview, testMapPreview };
  }

  async function install(bundle: Bundle, opts: ContentPackInstallOptions): Promise<ContentPackInstallResult> {
    const actor: Actor = { id: opts.actor.id ?? null, name: opts.actor.name };
    const { pack } = await verify(bundle, actor, opts.actor.capabilities ?? 'all');

    const artifactId = bundle.manifest.id;
    const version = bundle.manifest.version;
    // Pass 1 refused a bundle with no publisher.
    const publisher = bundle.manifest.publisher!;
    // Pin on first use. A repeat install of the same key is a harmless rewrite.
    await trustStore.pin({
      publisherId: publisher.id, keyFingerprint: keyFingerprint(bundle.publicKeyDer),
      publisherName: publisher.name, approvedBy: actor.id ?? actor.name,
    });

    let failedStep: number | undefined;
    let error: string | undefined;
    for (let i = 0; i < pack.steps.length; i++) {
      try {
        await runStep(pack.steps[i], actor, opts.auditActor, { pack: `${artifactId}@${version}`, step: i + 1, packId: artifactId, version });
      } catch (err) {
        failedStep = i + 1;
        // The text reaches the install row, the audit and the UI. Mask secrets a driver error may echo.
        error = redact(messageOf(err));
        break;
      }
    }

    if (failedStep === undefined) {
      // Only after every step wrote: a failed run must not delete what the next run would update.
      try {
        // Audited one by one inside dropLeftOut.
        await dropLeftOut(deps.profile, artifactId, pack.steps, recordRemoved(actor, opts.auditActor, `${artifactId}@${version}`));
      } catch (err) {
        error = redact(messageOf(err));
      }
    }

    const status: 'installed' | 'failed' = failedStep === undefined && error === undefined ? 'installed' : 'failed';
    await installStore.upsert({
      artifactId, version, kind: 'content-pack', targetFormId: null,
      payloadSha256: payloadHash(bundle),
      publisherName: publisher.name, sourceRef: opts.sourceRef ?? null,
      installedBy: actor.id ?? actor.name,
      status, failedStep: failedStep ?? null, error: error ?? null,
    });
    await record({
      ...who(actor, opts.auditActor),
      action: 'marketplace.install', entityType: 'marketplace.artifact', entityId: `${artifactId}@${version}`,
      metadata: { type: 'content-pack', status, steps: pack.steps.length, ...(status === 'failed' ? { failedStep, error } : {}) },
    });

    return status === 'installed'
      ? { id: artifactId, version, status }
      : { id: artifactId, version, status, failedStep, error };
  }

  async function installedPack(artifactId: string): Promise<MarketplaceInstallRow> {
    const row = await installStore.get(artifactId);
    if (!row || row.kind !== 'content-pack') throw new Error('not installed');
    return row;
  }

  /** Removes the roles and layouts the pack made, then its install record. Refuses when the pack owns
   *  a role and the caller lacks roles.manage, and with PackRemovalError while a user holds one of its
   *  roles. Its forms stay published (design 5.3). `capabilities` absent means 'all', as on install. */
  async function detach(
    artifactId: string,
    opts: { actor: { id?: string | null; name: string; capabilities?: InstallerCapabilities }; auditActor?: AuditActor },
  ): Promise<void> {
    const row = await installedPack(artifactId);
    const actor: Actor = { id: opts.actor.id ?? null, name: opts.actor.name };
    const removed = await removeProfileItems(
      deps.profile, artifactId, recordRemoved(actor, opts.auditActor, `${artifactId}@${row.version}`), opts.actor.capabilities ?? 'all',
    );
    await installStore.remove(artifactId);
    await record({
      ...who(actor, opts.auditActor),
      action: 'marketplace.detach', entityType: 'marketplace.artifact', entityId: artifactId,
      metadata: { type: 'content-pack', ...removed },
    });
  }

  /** What detach would remove, and who still holds the pack's roles. Writes nothing. */
  async function removal(artifactId: string) {
    await installedPack(artifactId);
    return previewRemoval(deps.profile, artifactId);
  }

  async function list(): Promise<MarketplaceInstallRow[]> {
    return (await installStore.list()).filter((r) => r.kind === 'content-pack');
  }

  return { check, install, detach, removal, list };
}

/** The signed hash of pack.json. Pass 1 already proved it equals the bytes. */
function payloadHash(bundle: Bundle): string {
  return (bundle.manifest.payload as { packSha256: string }).packSha256;
}

export type ContentPackInstaller = ReturnType<typeof createContentPackInstaller>;
