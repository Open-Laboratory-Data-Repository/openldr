import { randomUUID } from 'node:crypto';
import { type Kysely, sql } from 'kysely';
import { canonicalHash, canonicalJson } from '@openldr/core';
import type { InternalSchema } from './schema/internal';
import type { ReferenceCapture } from './reference-capture';
import { fhirValueSetCatalogToInputs, fhirValueSetToInput, valueSetToFhirResource } from './fhir-value-set';
import { expandCompose, type ExpandedConcept, type ExpandDeps, type VsCompose } from './value-set-expander';
import { markTerminologyChanged } from './terminology-sync';
import { FACILITY_REGISTER_KIND } from './migrations/internal/081_facility_source_and_register_state';

export type PublisherRole = 'local' | 'standard' | 'external';

export interface Publisher {
  id: string;
  name: string;
  role: PublisherRole;
  icon: string | null;
  seeded: boolean;
  sortOrder: number;
}
export interface PublisherInput { name: string; role: PublisherRole; icon?: string | null }

export interface CodingSystem {
  id: string;
  systemCode: string;
  systemName: string;
  url: string | null;
  systemVersion: string | null;
  description: string | null;
  active: boolean;
  publisherId: string | null;
  seeded: boolean;
  /** Where the system came from. Stored as `origin`; rows written before migration 109 fall back
   *  to 'register' (a facility register), 'core' (seeded) or 'user' (created by an admin). */
  source: CodingSystemSource;
  /** The pack id when `source` is 'pack'. */
  sourceRef: string | null;
}
/** The values `coding_systems.origin` may hold. */
export type CodingSystemOrigin = 'core' | 'ingest' | 'import' | 'pack';
export type CodingSystemSource = CodingSystemOrigin | 'register' | 'user';
const ORIGINS: readonly string[] = ['core', 'ingest', 'import', 'pack'];
export interface CodingSystemInput {
  systemCode: string;
  systemName: string;
  url?: string | null;
  systemVersion?: string | null;
  description?: string | null;
  active: boolean;
  publisherId?: string | null;
}

export type MapType = 'SAME-AS' | 'NARROWER-THAN' | 'BROADER-THAN' | 'RELATED-TO' | 'UNMAPPED-FROM';
export interface TermMapping {
  id: string; fromSystem: string; fromCode: string; toSystem: string; toCode: string;
  toDisplay: string | null; mapType: MapType; relationship: string | null; owner: string | null; isActive: boolean;
}
export interface TermMappingInput {
  fromSystem: string; fromCode: string; toSystem: string; toCode: string; toDisplay: string | null;
  mapType: MapType; relationship?: string | null; owner?: string | null; isActive: boolean;
}

export type TermStatus = 'ACTIVE' | 'DRAFT' | 'DEPRECATED' | 'DISABLED';
/** The fields `terms.patch` may change. Left out keeps; null clears. */
export interface TermPatch {
  display?: string; status?: TermStatus;
  shortName?: string | null; class?: string | null; unit?: string | null; replacedBy?: string | null;
}
export interface Term {
  system: string; code: string; display: string | null; status: string;
  shortName: string | null; class: string | null; unit: string | null;
  replacedBy: string | null; metadata: Record<string, unknown> | null; mappingCount: number;
}
export interface TermInput {
  system: string; code: string; display: string; status: TermStatus;
  shortName?: string | null; class?: string | null; unit?: string | null;
  replacedBy?: string | null; metadata?: Record<string, unknown> | null;
}

export type { ExpandedConcept, VsCompose } from './value-set-expander';
export interface ValueSet {
  id: string; url: string; version: string | null; name: string | null; title: string | null;
  status: string; experimental: boolean; description: string | null; compose: VsCompose;
  immutable: boolean; category: string | null; publisherId: string | null;
}
export interface ValueSetSummary {
  id: string; url: string; name: string | null; title: string | null; version: string | null;
  status: string; immutable: boolean; publisherId: string | null; category: string | null;
  codeCount: number; primarySystem: string | null;
}
export interface ValueSetInput {
  url: string; version?: string | null; name?: string | null; title?: string | null;
  status: string; experimental?: boolean; description?: string | null; compose: VsCompose;
  publisherId?: string | null; category?: string | null;
}
export interface ValueSetProjection {
  saveValueSetResource(resource: Record<string, unknown>): Promise<string>;
  registerSystem(url: string, version: string | null, kind: string, resourceId: string): Promise<void>;
  // `id` is the FHIR ValueSet resource id (== value_sets.id — valueSetToFhirResource builds the
  // resource with `id: vs.id`, so the two always match). The implementation MUST delete the
  // canonical `fhir.fhir_resources` row for ('ValueSet', id), not just the terminology_systems
  // registration by url: only a real fhirStore.delete() writes an op:'delete' change_log row, which
  // is what makes the projection cycle's applyProjection() call relationalWriter.deleteById and
  // actually clear the value set's terminology_codes rows. Deleting only by url leaves the
  // canonical row (and therefore the projected codes) behind forever, and a later reprojectAll
  // would resurrect them.
  deleteValueSetResource(url: string, id: string): Promise<void>;
}

export class TerminologyAdminError extends Error {
  constructor(message: string, public readonly kind: 'not-found' | 'conflict') {
    super(message);
    this.name = 'TerminologyAdminError';
  }
}

function newId(prefix: string): string {
  return `${prefix}-${randomUUID()}`;
}

// The lab's own curated concept map. Sync S3: this map is lab-LOCAL curation and must NEVER be
// signalled as a pullable concept_map change — upsertMapElements guards on this exact url, and the
// termMappings.* writers (which write LOCAL_MAP_URL rows directly) intentionally emit no map signal.
export const LOCAL_MAP_URL = 'urn:openldr:terminology:local-map';

// Reference-change content hashes (distributed sync S3): computed over the PERSISTED row's
// content fields (NOT id/seeded), stable against jsonb key reordering (canonicalHash sorts keys)
// so a lab pulling the change consumes exactly what the center serves.
function pubContentHash(r: { name: string; role: string; icon: string | null; match_prefixes: unknown; sort_order: number }): string {
  const mp = typeof r.match_prefixes === 'string' ? JSON.parse(r.match_prefixes) : (r.match_prefixes ?? []);
  return canonicalHash({ name: r.name, role: r.role, icon: r.icon, matchPrefixes: mp, sortOrder: r.sort_order });
}
/**
 * A code system with no canonical URL cannot hold terms: every term is stored under the system's url,
 * and the term routes refuse a system that has none. The Terminology guide lets a custom list leave
 * the URL blank, so a blank URL gets this default from the system code. `urn:openldr:cs:` is the
 * same prefix the shipped custom code systems use.
 */
export function defaultSystemUrl(systemCode: string): string {
  const slug = systemCode.trim().toLowerCase().replace(/[^a-z0-9._-]+/g, '-').replace(/^-+|-+$/g, '');
  return `urn:openldr:cs:${slug || 'custom'}`;
}

function csContentHash(r: { system_code: string; system_name: string; url: string | null; system_version: string | null; description: string | null; active: boolean; publisher_id: string | null }): string {
  return canonicalHash({
    systemCode: r.system_code, systemName: r.system_name, url: r.url, systemVersion: r.system_version,
    description: r.description, active: r.active, publisherId: r.publisher_id,
  });
}
function tmContentHash(r: { from_system: string; from_code: string; to_system: string; to_code: string; to_display: string | null; map_type: string; relationship: string | null; is_active: boolean }): string {
  return canonicalHash({
    fromSystem: r.from_system, fromCode: r.from_code, toSystem: r.to_system, toCode: r.to_code,
    toDisplay: r.to_display, mapType: r.map_type, relationship: r.relationship, isActive: r.is_active,
  });
}

export interface TerminologyAdminStore {
  publishers: {
    list(): Promise<Publisher[]>;
    create(input: PublisherInput): Promise<Publisher>;
    update(id: string, input: PublisherInput): Promise<Publisher>;
    delete(id: string): Promise<void>;
    deletionImpact(id: string): Promise<{ systemCount: number; termCount: number }>;
  };
  codingSystems: {
    list(publisherId?: string): Promise<CodingSystem[]>;
    create(input: CodingSystemInput): Promise<CodingSystem>;
    update(id: string, input: CodingSystemInput): Promise<CodingSystem>;
    /** Switches a code system on and changes nothing else. A distribution import calls it when it
     *  finishes, because the FHIR catalog seeds systems such as SNOMED CT switched off, and a
     *  mapping only offers active systems (F14, 0.1.19 rerun). */
    activate(id: string): Promise<void>;
    delete(id: string, opts?: { cascade?: boolean }): Promise<void>;
    /** `facilityCount` is the `facility_registry` rows filed under this system's url, and is non-zero
     *  ONLY for a facility register. It is what makes the preview honest for one: a register normally
     *  has no `terminology_concepts` and no `concept_map_elements` of its own, so the other two
     *  counts read 0 immediately before a delete that would orphan thousands of facilities. */
    /** `valueSetsIncludingIt` and `activeMappingsIntoIt` are what the delete now REFUSES on, so a
     *  caller can warn before the click instead of surfacing a 409 after it. */
    deletionImpact(id: string): Promise<{
      termCount: number; mappingCount: number; facilityCount: number;
      valueSetsIncludingIt: string[]; activeMappingsIntoIt: number;
    }>;
    /** ⛔ `seeded` DEFAULTS TO TRUE, and that default is load-bearing for every caller that omits it:
     *  a seeded system with no ingest job is protected from deletion (see `delete`). Pass `false`
     *  when a FEATURE conjured the system on an operator's behalf rather than an install seeding it,
     *  so the operator can delete it again. Only affects a fresh insert; the ON CONFLICT update
     *  never rewrites the flag on a row that already exists. */
    upsertByUrl(input: {
      url: string; systemCode: string; systemName: string; systemVersion?: string | null; publisherId: string | null; seeded?: boolean;
      /** Written only when given, so a later caller that does not know it keeps the stored value. */
      description?: string | null;
      /** Written only when given, with `originRef`. */
      origin?: CodingSystemOrigin; originRef?: string | null;
    }): Promise<void>;
    getByUrl(url: string): Promise<CodingSystem | null>;
  };
  terms: {
    search(systemUrl: string, q: { query?: string; statuses?: string[]; limit: number; offset: number }): Promise<{ rows: Term[]; total: number }>;
    create(input: TermInput): Promise<Term>;
    update(system: string, code: string, input: TermInput): Promise<Term>;
    /**
     * Change only the fields given. A field left out keeps its stored value; null clears an optional
     * one. The row is locked for the read and the write, so a concurrent edit to another field is
     * not lost. Property keys the edit does not manage stay. `openldr terminology term set` calls it.
     */
    patch(system: string, code: string, fields: TermPatch): Promise<Term>;
    delete(system: string, code: string): Promise<void>;
    importRows(rows: { system: string; code: string; display: string | null; status: string; properties: Record<string, unknown> | null }[]): Promise<{ imported: number }>;
    /** The pairs from `pairs` that CE holds as terms. For the builder's suggested codes. */
    existing(pairs: { system: string; code: string }[]): Promise<{ system: string; code: string }[]>;
    /**
     * Insert a term only when `(system, code)` is absent, and return null when it was already
     * there, without touching that row. `create` is an upsert and would overwrite a curated
     * display, status and properties; the builder's suggested-code import must not.
     */
    createIfAbsent(input: TermInput): Promise<Term | null>;
    /**
     * Delete a term only when its metadata says `addedBy === tag`, and return whether it did. The
     * builder's Undo uses it, so Undo can never remove a term someone else curated.
     */
    deleteIfAddedBy(system: string, code: string, tag: string): Promise<boolean>;
  };
  termMappings: {
    listOutgoing(system: string, code: string): Promise<TermMapping[]>;
    listReverse(system: string, code: string): Promise<TermMapping[]>;
    create(input: TermMappingInput): Promise<{ mapping: TermMapping; draftCreated: boolean }>;
    update(id: string, input: TermMappingInput, opts?: { trx?: Kysely<InternalSchema> }): Promise<TermMapping>;
    delete(id: string): Promise<void>;
    /**
     * Write `input` as the ONE active mapping for its `(fromSystem, fromCode)` within the
     * `(toSystem, mapType)` scope, deactivating every other row already active in that exact scope
     * — supersede and write together, in a SINGLE transaction.
     *
     * Scope predicate, stated exactly because the partial unique index added in facilities-phase-0
     * Task 12 has to agree with it: `is_active = true AND to_system = input.toSystem AND
     * map_type = input.mapType`, keyed on `(from_system, from_code)`. Rows outside that scope — a
     * different target system, a different map type, or an already-inactive row — are never touched.
     *
     * Which row `input` lands in, in order:
     *   1. `opts.id`, when given (the caller is editing a specific mapping; throws `not-found` if
     *      it does not exist). On this path the EXISTING row's `from_system`/`from_code` win and
     *      `input`'s are ignored — the same contract as `update`, whose `set` clause touches no
     *      `from_*` column. An edit retargets what a term maps TO; it never moves which term is
     *      being mapped. The scope below is read against that existing source term, not the
     *      submitted one.
     *   2. An in-scope ACTIVE row that already names `input.toCode` — a re-save of the same target
     *      rewrites that row rather than superseding it into a second one. `term_mappings` would
     *      happily hold both and they would resolve identically, but the uniqueness above is keyed
     *      on `(from_system, from_code)` alone, so a duplicate is still a violation.
     *   3. Otherwise a new row.
     *
     * `input.isActive: false` supersedes NOTHING: the scope is active-only, so a row written
     * inactive cannot displace the one active row that satisfies it.
     *
     * `superseded` lists the ids that were deactivated, for the caller's audit entry.
     *
     * ⚠ NOT facility-specific. The method is generic over `(toSystem, mapType)`; today its only
     * caller is the terminology mapping routes, and only for `toSystem = FACILITY_REGISTRY_SYSTEM`
     * (apps/server/src/terminology-admin-routes.ts). `create`/`update` remain the writers for every
     * other coding system, where multiple active mappings are legitimate.
     *
     * `opts.trx`: run on the caller's transaction and open none, so the write commits or fails with
     * the rest of the caller's work (the test catalog import). Without it, this opens its own.
     */
    saveExclusive(
      input: TermMappingInput,
      opts?: { id?: string; trx?: Kysely<InternalSchema> },
    ): Promise<{ mapping: TermMapping; draftCreated: boolean; superseded: string[] }>;
  };
  valueSets: {
    list(publisherId?: string): Promise<ValueSetSummary[]>;
    get(id: string): Promise<ValueSet>;
    getByUrl(url: string): Promise<ValueSetSummary | null>;
    /**
     * A set's stored active codes, ordered by code then system, which is unique within a set.
     * Reads `valueset_expansions` as they are. `expand` recomputes and overwrites them; this never does.
     */
    storedCodes(id: string): Promise<ExpandedConcept[]>;
    save(input: ValueSetInput): Promise<ValueSet>;
    duplicate(id: string): Promise<ValueSet>;
    delete(id: string): Promise<void>;
    expand(id: string, activeOnly?: boolean): Promise<{ codes: ExpandedConcept[]; total: number }>;
    /** The same codes `expand` works out, computed in memory. Writes nothing: for readers such as
     *  a form export, which must not change stored data. */
    expandUnsaved(id: string, activeOnly?: boolean): Promise<{ codes: ExpandedConcept[]; total: number }>;
    /** Imports one FHIR ValueSet. `publisherId` places it under that publisher, so studio lists it
     *  there; without one it keeps the resource's own (usually none). */
    importFhir(resource: unknown, opts?: { publisherId?: string | null }): Promise<ValueSet>;
    importFhirCatalog(resource: unknown): Promise<{ imported: number; skipped: number; valueSet: ValueSet | null }>;
    exportFhir(id: string): Promise<Record<string, unknown>>;
  };
}

export function createTerminologyAdminStore(db: Kysely<InternalSchema>, projection?: ValueSetProjection, capture?: ReferenceCapture): TerminologyAdminStore {
  const pubRow = (r: { id: string; name: string; role: string; icon: string | null; seeded: boolean; sort_order: number }): Publisher => ({
    id: r.id, name: r.name, role: r.role as PublisherRole, icon: r.icon, seeded: r.seeded, sortOrder: r.sort_order,
  });
  const csSource = (r: { origin?: string | null; kind?: string | null; seeded: boolean }): CodingSystemSource => {
    if (r.origin && ORIGINS.includes(r.origin)) return r.origin as CodingSystemOrigin;
    if (r.kind === FACILITY_REGISTER_KIND) return 'register';
    return r.seeded ? 'core' : 'user';
  };
  const csRow = (r: { id: string; system_code: string; system_name: string; url: string | null; system_version: string | null; description: string | null; active: boolean; publisher_id: string | null; seeded: boolean; origin?: string | null; origin_ref?: string | null; kind?: string | null }): CodingSystem => ({
    id: r.id, systemCode: r.system_code, systemName: r.system_name, url: r.url, systemVersion: r.system_version,
    description: r.description, active: r.active, publisherId: r.publisher_id, seeded: r.seeded,
    source: csSource(r), sourceRef: r.origin_ref ?? null,
  });

  function packProps(i: TermInput): Record<string, unknown> | null {
    const p: Record<string, unknown> = {};
    if (i.shortName) p.shortName = i.shortName;
    if (i.class) p.class = i.class;
    if (i.unit) p.unit = i.unit;
    if (i.replacedBy) p.replacedBy = i.replacedBy;
    if (i.metadata && Object.keys(i.metadata).length) p.meta = i.metadata;
    return Object.keys(p).length ? p : null;
  }
  /** The property keys `packProps` writes. Every other key belongs to whoever put it there (a
   *  loader, an ontology build, the facility scan) and an edit must keep it. */
  const MANAGED_PROPS: readonly string[] = ['shortName', 'class', 'unit', 'replacedBy', 'meta'];

  /**
   * The properties to store after an edit: every stored key the edit does not manage, kept as it
   * was, with the edit's managed fields written over them. A managed field the edit leaves empty is
   * dropped, so clearing Short name still clears it. Null when nothing is left.
   */
  function mergeProps(stored: unknown, i: TermInput): Record<string, unknown> | null {
    const parsed = typeof stored === 'string' ? (JSON.parse(stored) as unknown) : stored;
    const kept: Record<string, unknown> = {};
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      for (const [k, v] of Object.entries(parsed as Record<string, unknown>)) {
        if (!MANAGED_PROPS.includes(k)) kept[k] = v;
      }
    }
    const next = { ...kept, ...(packProps(i) ?? {}) };
    return Object.keys(next).length ? next : null;
  }
  /** One string per concept value, equal exactly when display, status and properties are equal.
   *  `canonicalJson` sorts object keys: Postgres re-sorts jsonb keys on read, so a plain stringify
   *  would count key order as a change. */
  function conceptValue(display: string | null, status: string | null, properties: unknown): string {
    const parsed = typeof properties === 'string' ? (JSON.parse(properties) as unknown) : properties;
    return canonicalJson([display ?? null, status ?? null, parsed ?? null]);
  }
  /** The rows of `rows` that are new, or whose display, status or properties differ from the stored
   *  concept. Read in batches of 1000, as `existing` does, to stay under a statement's parameter limit. */
  async function changedConceptRows<R extends { system: string; code: string; display: string | null; status: string; properties: Record<string, unknown> | null }>(rows: R[]): Promise<R[]> {
    const codesBySystem = new Map<string, Set<string>>();
    for (const r of rows) {
      const codes = codesBySystem.get(r.system) ?? new Set<string>();
      codes.add(r.code);
      codesBySystem.set(r.system, codes);
    }
    const stored = new Map<string, string>();
    for (const [system, codeSet] of codesBySystem) {
      const codes = [...codeSet];
      for (let i = 0; i < codes.length; i += 1000) {
        const found = await db.selectFrom('terminology_concepts').select(['code', 'display', 'status', 'properties'])
          .where('system', '=', system).where('code', 'in', codes.slice(i, i + 1000)).execute();
        for (const f of found) stored.set(`${system}\n${f.code}`, conceptValue(f.display, f.status, f.properties));
      }
    }
    return rows.filter((r) => stored.get(`${r.system}\n${r.code}`) !== conceptValue(r.display, r.status, r.properties));
  }
  function termRow(r: { system: string; code: string; display: string | null; status: string | null; properties: unknown }, mappingCount: number): Term {
    const p = (r.properties ?? {}) as Record<string, unknown>;
    // `openldr terminology import loinc` keeps LOINC's column names (loaders/loinc.ts), so a LOINC term
    // falls back to them. Only that loader writes these keys.
    return {
      system: r.system, code: r.code, display: r.display, status: r.status ?? 'ACTIVE',
      shortName: (p.shortName as string) ?? (p.SHORTNAME as string) ?? null, class: (p.class as string) ?? (p.CLASS as string) ?? null,
      unit: (p.unit as string) ?? (p.EXAMPLE_UCUM_UNITS as string) ?? null, replacedBy: (p.replacedBy as string) ?? null,
      metadata: (p.meta as Record<string, unknown>) ?? null, mappingCount,
    };
  }
  const tmRow = (r: { id: string; from_system: string; from_code: string; to_system: string; to_code: string; to_display: string | null; map_type: string; relationship: string | null; owner: string | null; is_active: boolean }): TermMapping => ({
    id: r.id, fromSystem: r.from_system, fromCode: r.from_code, toSystem: r.to_system, toCode: r.to_code,
    toDisplay: r.to_display, mapType: r.map_type as MapType, relationship: r.relationship, owner: r.owner, isActive: r.is_active,
  });

  /**
   * How many `facility_registry` rows are filed under this coding system, read as a facility register.
   *
   * ⛔ Returns 0 unless the row is marked `kind = FACILITY_REGISTER_KIND` (migration 081). A facility's
   * permanent id is `fac-` + sha256(`<register url>|<national code>`) (`idFor`,
   * packages/terminology/src/facility-csv.ts), and `resolveFacilityRegisterForImport`
   * (facility-register-sources.ts) resolves an import's register by that url scoped to that same
   * `kind`. So only a register's url is the string those ids were hashed from; an ordinary coding
   * system that happens to carry the same url protects nothing and must not inflate the preview.
   *
   * Its own SELECT, not a correlated subquery over `coding_systems`: pg-mem — which every test of this
   * store runs on — has no correlated-subquery support, so a correlated form would not run there at all.
   */
  async function facilitiesFiledUnder(row: { kind: string | null; url: string | null }): Promise<number> {
    if (row.kind !== FACILITY_REGISTER_KIND || !row.url) return 0;
    const r = await db.selectFrom('facility_registry').select((eb) => eb.fn.countAll<number>().as('n'))
      .where('facility_system', '=', row.url).executeTakeFirst();
    return Number(r?.n ?? 0);
  }

  /** Value sets whose compose still names this system, by url.
   *
   * ⛔ SCANNED IN JS, not with a JSONB predicate. `compose` is JSONB and pg-mem, which every test of
   * this store runs on, cannot plan a containment query over it. A delete is rare and the table
   * holds hundreds of rows, not millions, so reading them is the cheaper correctness. `exclude` is
   * scanned beside `include`: a set that excludes this system still breaks if it disappears.
   */
  async function valueSetsIncluding(url: string): Promise<string[]> {
    const rows = await db.selectFrom('value_sets').select(['url', 'compose']).execute();
    const named: string[] = [];
    for (const r of rows) {
      const compose = r.compose as { include?: unknown[]; exclude?: unknown[] } | null;
      const clauses = [...(compose?.include ?? []), ...(compose?.exclude ?? [])];
      if (clauses.some((c) => (c as { system?: string } | null)?.system === url)) named.push(r.url);
    }
    return named;
  }

  /** Active mappings resolving INTO this system. Its own SELECT for the same reason
   *  `facilitiesFiledUnder` has one: pg-mem has no correlated-subquery support. */
  async function activeMappingsInto(url: string): Promise<number> {
    const r = await db.selectFrom('term_mappings').select((eb) => eb.fn.countAll<number>().as('n'))
      .where('to_system', '=', url).where('is_active', '=', true).executeTakeFirst();
    return Number(r?.n ?? 0);
  }

  /** Noun AND verb together, so the refusal messages read "1 facility is filed" rather than
   *  "1 facility are filed". */
  function facilitiesAre(n: number): string {
    return n === 1 ? '1 facility is' : `${n} facilities are`;
  }

  async function mappingCountFor(system: string, code: string): Promise<number> {
    const r = await db.selectFrom('term_mappings').select((eb) => eb.fn.countAll<number>().as('n'))
      .where((eb) => eb.or([
        eb.and([eb('from_system', '=', system), eb('from_code', '=', code)]),
        eb.and([eb('to_system', '=', system), eb('to_code', '=', code)]),
      ])).executeTakeFirst();
    return Number(r?.n ?? 0);
  }

  const vsRow = (r: {
    id: string; url: string; version: string | null; name: string | null; title: string | null;
    status: string; experimental: boolean; description: string | null; compose: unknown;
    immutable: boolean; category: string | null; publisher_id: string | null;
  }): ValueSet => ({
    id: r.id, url: r.url, version: r.version, name: r.name, title: r.title, status: r.status,
    experimental: r.experimental, description: r.description,
    compose: (typeof r.compose === 'string' ? JSON.parse(r.compose) : (r.compose ?? { include: [] })) as VsCompose,
    immutable: r.immutable, category: r.category, publisherId: r.publisher_id,
  });

  const vsDeps: ExpandDeps = {
    async listSystemConcepts(systemUrl, activeOnly) {
      let qb = db.selectFrom('terminology_concepts').select(['system', 'code', 'display']).where('system', '=', systemUrl);
      // NULL status counts as active. termRow (above) already treats `status: null` as
      // `'ACTIVE'` for display purposes — every loader in @openldr/terminology (result-parameters,
      // organisms, whonet, the generic loader) deliberately writes `status: null` on import,
      // never an explicit 'ACTIVE'. Excluding NULL here would silently zero out any intensional
      // ValueSet expanded over a loader-fed system. Real non-active statuses (DEPRECATED,
      // DISABLED, DRAFT, DISCOURAGED, TRIAL) are unaffected — migration 068 upper-cases them so
      // they never collide with NULL or 'ACTIVE'.
      if (activeOnly) qb = qb.where((eb) => eb.or([eb('status', '=', 'ACTIVE'), eb('status', 'is', null)]));
      const rows = await qb.orderBy('code').limit(10_000).execute();
      return rows.map((r) => ({ system: r.system, code: r.code, display: r.display }));
    },
    async filterConcepts(systemUrl, filters, activeOnly) {
      let qb = db.selectFrom('terminology_concepts').select(['system', 'code', 'display']).where('system', '=', systemUrl);
      // See listSystemConcepts above: NULL status counts as active for the same reason.
      if (activeOnly) qb = qb.where((eb) => eb.or([eb('status', '=', 'ACTIVE'), eb('status', 'is', null)]));
      for (const f of filters) {
        if (f.property === 'status') qb = qb.where('status', '=', f.value);
        else qb = qb.where(sql`properties->>${f.property}`, '=', f.value);
      }
      const rows = await qb.orderBy('code').limit(10_000).execute();
      return rows.map((r) => ({ system: r.system, code: r.code, display: r.display }));
    },
    async resolveDisplay(systemUrl, code) {
      const r = await db.selectFrom('terminology_concepts').select(['display']).where('system', '=', systemUrl).where('code', '=', code).executeTakeFirst();
      return r?.display ?? null;
    },
    async resolveValueSetCompose(url) {
      const r = await db.selectFrom('value_sets').select(['compose']).where('url', '=', url).executeTakeFirst();
      if (!r) return null;
      return (typeof r.compose === 'string' ? JSON.parse(r.compose) : r.compose) as VsCompose;
    },
  };

  function primarySystemOf(compose: VsCompose): string | null {
    return compose.include?.find((i) => i.system)?.system ?? null;
  }

  function summarizeValueSet(vs: ValueSet, codeCount: number): ValueSetSummary {
    return {
      id: vs.id, url: vs.url, name: vs.name, title: vs.title, version: vs.version, status: vs.status,
      immutable: vs.immutable, publisherId: vs.publisherId, category: vs.category,
      codeCount, primarySystem: primarySystemOf(vs.compose),
    };
  }

  async function getValueSet(id: string): Promise<ValueSet> {
    const r = await db.selectFrom('value_sets').selectAll().where('id', '=', id).executeTakeFirst();
    if (!r) throw new TerminologyAdminError(`value set not found: ${id}`, 'not-found');
    return vsRow(r);
  }

  // ⛔ ATOMIC, AND CONFLICT-TOLERANT, because two expansions of one set can and do run at once.
  //
  // This was a bare `delete` then a plain `insert`, neither in a transaction and the insert with no
  // conflict clause, so two callers could interleave as delete/delete/insert/insert and the second
  // insert collided with the rows the first had just written:
  //
  //     duplicate key value violates unique constraint "valueset_expansions_pk"
  //
  // The facility import's value-mapping panel fetches its controlled fields in PARALLEL and each
  // request expands that field's bound value set, so an ordinary import hit it: one field came back
  // 500 and its picker rendered empty. Reproduced against real Postgres in
  // `valueset-expansion-live.test.ts`; pg-mem CANNOT show this, because it runs statements serially
  // and delete-then-insert is perfectly safe when nothing runs in between.
  //
  // The transaction makes the pair atomic. `insertExpansionRows` is reused rather than re-rolling
  // the insert: it already batches at 1000 (a large set would otherwise blow the parameter limit)
  // and already carries the `onConflict...doNothing()` this one was missing.
  async function writeExpansionCache(id: string, codes: ExpandedConcept[]): Promise<void> {
    await db.transaction().execute(async (trx) => {
      await trx.deleteFrom('valueset_expansions').where('value_set_id', '=', id).execute();
      await insertExpansionRows(trx, id, codes);
      await trx.updateTable('value_sets').set({ expanded_at: sql`now()` }).where('id', '=', id).execute();
    });
  }

  async function insertExpansionRows(dbLike: Kysely<InternalSchema>, id: string, codes: ExpandedConcept[]): Promise<void> {
    const batchSize = 1000;
    for (let i = 0; i < codes.length; i += batchSize) {
      const batch = codes.slice(i, i + batchSize).map((c) => ({
        value_set_id: id, system_url: c.system, code: c.code, display: c.display, inactive: false,
      }));
      if (batch.length) {
        await dbLike.insertInto('valueset_expansions').values(batch as never)
          .onConflict((oc) => oc.columns(['value_set_id', 'system_url', 'code']).doNothing())
          .execute();
      }
    }
  }

  async function refreshCacheAndProject(vs: ValueSet): Promise<void> {
    const { codes } = await expandCompose(vs.compose, vsDeps, { seedUrls: [vs.url] });
    await writeExpansionCache(vs.id, codes);
    if (projection) {
      const resource = valueSetToFhirResource(
        { id: vs.id, url: vs.url, status: vs.status as never, experimental: vs.experimental, version: vs.version, name: vs.name, title: vs.title, description: vs.description, compose: vs.compose },
        codes,
      );
      const resourceId = await projection.saveValueSetResource(resource);
      await projection.registerSystem(vs.url, vs.version, 'ValueSet', resourceId);
    }
  }

  async function saveValueSet(input: ValueSetInput): Promise<ValueSet> {
    const url = input.url.trim();
    if (!url) throw new TerminologyAdminError('value set url required', 'conflict');
    const existing = await db.selectFrom('value_sets').select(['id', 'immutable']).where('url', '=', url).executeTakeFirst();
    if (existing?.immutable) throw new TerminologyAdminError('this value set is immutable - duplicate it to make changes', 'conflict');
    const id = existing?.id ?? newId('vs');
    const composeJson = JSON.stringify(input.compose ?? { include: [] });
    if (existing) {
      await db.updateTable('value_sets').set({
        version: input.version ?? null, name: input.name ?? null, title: input.title ?? null,
        status: input.status, experimental: input.experimental ?? false, description: input.description ?? null,
        compose: composeJson as never, category: input.category ?? null, publisher_id: input.publisherId ?? null,
        updated_at: sql`now()`,
      }).where('id', '=', id).execute();
    } else {
      await db.insertInto('value_sets').values({
        id, url, version: input.version ?? null, name: input.name ?? null, title: input.title ?? null,
        status: input.status, experimental: input.experimental ?? false, description: input.description ?? null,
        compose: composeJson as never, immutable: false, category: input.category ?? null, publisher_id: input.publisherId ?? null,
      } as never).execute();
    }
    const vs = await getValueSet(id);
    await refreshCacheAndProject(vs);
    return vs;
  }

  return {
    publishers: {
      async list() {
        const rows = await db.selectFrom('publishers').selectAll().orderBy('sort_order').orderBy('name').execute();
        return rows.map(pubRow);
      },
      async create(input) {
        const id = newId('pub');
        return db.transaction().execute(async (trx) => {
          await trx.insertInto('publishers').values({
            id, name: input.name, role: input.role, icon: input.icon ?? null,
            // pg-mem needs a JSON string for jsonb; real PG accepts the sql`` fragment.
            // Use JSON.stringify so pg-mem in tests accepts the value.
            match_prefixes: JSON.stringify([]) as never,
            seeded: false, sort_order: 100,
          }).execute();
          const row = await trx.selectFrom('publishers').selectAll().where('id', '=', id).executeTakeFirstOrThrow();
          if (capture) await capture.record(trx, 'publisher', id, 'upsert', pubContentHash(row));
          return pubRow(row);
        });
      },
      async update(id, input) {
        const existing = await db.selectFrom('publishers').select(['seeded']).where('id', '=', id).executeTakeFirst();
        if (!existing) throw new TerminologyAdminError(`publisher not found: ${id}`, 'not-found');
        return db.transaction().execute(async (trx) => {
          await trx.updateTable('publishers').set({ name: input.name, role: input.role, icon: input.icon ?? null }).where('id', '=', id).execute();
          const row = await trx.selectFrom('publishers').selectAll().where('id', '=', id).executeTakeFirstOrThrow();
          if (capture) await capture.record(trx, 'publisher', id, 'upsert', pubContentHash(row));
          return pubRow(row);
        });
      },
      async delete(id) {
        const row = await db.selectFrom('publishers').select(['seeded']).where('id', '=', id).executeTakeFirst();
        if (!row) throw new TerminologyAdminError(`publisher not found: ${id}`, 'not-found');
        if (row.seeded) throw new TerminologyAdminError('cannot delete a seeded publisher', 'conflict');
        await db.transaction().execute(async (trx) => {
          await trx.deleteFrom('publishers').where('id', '=', id).execute();
          if (capture) await capture.record(trx, 'publisher', id, 'delete', null);
        });
      },
      async deletionImpact(id) {
        const systems = await db.selectFrom('coding_systems').select(['url']).where('publisher_id', '=', id).execute();
        const urls = systems.map((s) => s.url).filter((u): u is string => !!u);
        let termCount = 0;
        if (urls.length) {
          const r = await db.selectFrom('terminology_concepts').select((eb) => eb.fn.countAll<number>().as('n')).where('system', 'in', urls).executeTakeFirst();
          termCount = Number(r?.n ?? 0);
        }
        return { systemCount: systems.length, termCount };
      },
    },
    codingSystems: {
      async list(publisherId) {
        let qb = db.selectFrom('coding_systems').selectAll().orderBy('system_code');
        if (publisherId) qb = qb.where('publisher_id', '=', publisherId);
        return (await qb.execute()).map(csRow);
      },
      async create(input) {
        const id = newId('cs');
        return db.transaction().execute(async (trx) => {
          try {
            await trx.insertInto('coding_systems').values({
              id, system_code: input.systemCode, system_name: input.systemName,
              url: input.url?.trim() || defaultSystemUrl(input.systemCode),
              system_version: input.systemVersion ?? null, description: input.description ?? null,
              active: input.active, publisher_id: input.publisherId ?? null, seeded: false,
            }).execute();
          } catch (err) {
            const e = err as { code?: string; message?: string };
            const isUnique = e.code === '23505' || /unique|duplicate/i.test(e.message ?? '');
            if (isUnique) throw new TerminologyAdminError(`duplicate code system url: ${input.url?.trim() || defaultSystemUrl(input.systemCode)}`, 'conflict');
            throw err;
          }
          const row = await trx.selectFrom('coding_systems').selectAll().where('id', '=', id).executeTakeFirstOrThrow();
          if (capture) await capture.record(trx, 'coding_system', id, 'upsert', csContentHash(row));
          return csRow(row);
        });
      },
      async update(id, input) {
        const existing = await db.selectFrom('coding_systems').select(['id', 'url', 'kind', 'system_code']).where('id', '=', id).executeTakeFirst();
        if (!existing) throw new TerminologyAdminError(`coding system not found: ${id}`, 'not-found');
        // ⛔ Only a URL CHANGE is refused, and only when facilities are already filed under the old
        // url. Name, version, description, contact, jurisdiction, publisher and active stay editable
        // on a register that has facilities — the url is the only field their permanent ids were
        // hashed from, so it is the only one whose edit orphans them. Checked here, before the
        // transaction opens, because pg-mem does not roll back on a thrown error. It carries the
        // same unclosed race window described on `delete` below.
        // A blank URL keeps the system's current one, or fills the default when it has none.
        const nextUrl = input.url?.trim() || existing.url || defaultSystemUrl(existing.system_code);
        if (nextUrl !== existing.url) {
          const facilityCount = await facilitiesFiledUnder(existing);
          if (facilityCount > 0) {
            throw new TerminologyAdminError(
              `Cannot change this facility register's URL: ${facilitiesAre(facilityCount)} filed under `
              + `"${existing.url}". Their permanent ids were derived from that URL, so changing it would `
              + 'orphan every one of them and stop imports resolving against this register.',
              'conflict',
            );
          }
        }
        return db.transaction().execute(async (trx) => {
          // system_code is immutable on update (the UI disables it).
          await trx.updateTable('coding_systems').set({
            system_name: input.systemName, url: nextUrl, system_version: input.systemVersion ?? null,
            description: input.description ?? null, active: input.active, publisher_id: input.publisherId ?? null,
          }).where('id', '=', id).execute();
          const row = await trx.selectFrom('coding_systems').selectAll().where('id', '=', id).executeTakeFirstOrThrow();
          if (capture) await capture.record(trx, 'coding_system', id, 'upsert', csContentHash(row));
          return csRow(row);
        });
      },
      async activate(id) {
        const existing = await db.selectFrom('coding_systems').select(['id', 'active']).where('id', '=', id).executeTakeFirst();
        if (!existing) throw new TerminologyAdminError(`coding system not found: ${id}`, 'not-found');
        if (existing.active) return;
        await db.transaction().execute(async (trx) => {
          await trx.updateTable('coding_systems').set({ active: true }).where('id', '=', id).execute();
          const row = await trx.selectFrom('coding_systems').selectAll().where('id', '=', id).executeTakeFirstOrThrow();
          if (capture) await capture.record(trx, 'coding_system', id, 'upsert', csContentHash(row));
        });
      },
      async delete(id, opts) {
        const row = await db.selectFrom('coding_systems').select(['seeded', 'url', 'kind']).where('id', '=', id).executeTakeFirst();
        if (!row) throw new TerminologyAdminError(`coding system not found: ${id}`, 'not-found');
        // ⛔ The seeded refusal below CANNOT cover a facility register: both writers that mint one
        // (`createFacilityRegisterSourceStore.create`, facility-register-sources.ts, and migration
        // 082's minting step) write `seeded: false`, so every register reaches this method deletable.
        // A register with no facilities under it is still deletable — one created by mistake must
        // stay removable — but one with facilities is not.
        //
        // Raised before the first write because pg-mem — which every test of this store runs on —
        // does not roll back on a thrown error, so a guard placed after the cascade would leave the
        // concepts already deleted.
        //
        // ⚠ NOT race-free, and moving it would not make it so. The count is read outside the
        // transaction, so on real Postgres a facility import that commits between this count and the
        // delete below is not seen and its rows are orphaned. Running the count inside the
        // transaction would only shorten that window, not close it: under read-committed the count
        // takes no lock on `facility_registry`, so an import can still commit between the count
        // statement and the delete statement. Closing it needs a lock or a constraint, and
        // `facility_registry.national_system` has no foreign key to `coding_systems.url`. Left open.
        const facilityCount = await facilitiesFiledUnder(row);
        if (facilityCount > 0) {
          throw new TerminologyAdminError(
            `Cannot delete this facility register: ${facilitiesAre(facilityCount)} filed under it. `
            + 'Their permanent ids were derived from its URL, so deleting it would orphan every one of '
            + 'them and refuse every future import against this register.',
            'conflict',
          );
        }
        // ⛔ REFUSE A HALF-REMOVED VOCABULARY. THE SURVIVING VALUE SET IS THE HAZARD, not the
        // concepts. The cascade below deletes every concept keyed on this url, and `cascade: true` is
        // the only mode the route ever passes (apps/server/src/terminology-admin-routes.ts), so the
        // concepts do go. `value_sets` is never touched, and a set that outlives the system is what
        // poisons the next write: `addRegisterFacilityType` (packages/bootstrap) creates a register's
        // system only when that register's value set is ABSENT, so a surviving set makes it skip
        // `upsertByUrl` and call `terms.create` anyway. Nothing refuses that, because
        // `terminology_concepts.system` is bare text with no foreign key to `coding_systems.url`.
        // A live incident ran exactly that course: the audit trail for 2026-09-10 04:37:44Z shows the
        // delete, then twelve `facility.type-added` events over the next 80 seconds, leaving 12
        // concepts and a working value set under a system row nobody could see or restore. Every code
        // it minted was a bare slug with no `-2` suffix, which is the proof the list really was empty
        // when they were written. Refusing costs one extra step; that state had no exit.
        if (row.url) {
          const named = await valueSetsIncluding(row.url);
          if (named.length > 0) {
            throw new TerminologyAdminError(
              `Cannot delete this coding system: the value set ${named[0]} still includes it. `
              + 'Remove it from that value set first, or the set keeps expanding over a system '
              + 'nothing can recreate.',
              'conflict',
            );
          }
          const into = await activeMappingsInto(row.url);
          if (into > 0) {
            throw new TerminologyAdminError(
              `Cannot delete this coding system: ${into === 1 ? '1 active mapping resolves' : `${into} active mappings resolve`} into it. `
              + 'Deactivate or delete them first.',
              'conflict',
            );
          }
        }
        const jobCount = Number(
          (await db.selectFrom('terminology_ingest_jobs').select((eb) => eb.fn.countAll<number>().as('n'))
            .where('coding_system_id', '=', id).executeTakeFirst())?.n ?? 0,
        );
        // A true system seed (seeded, no uploaded distribution) is never deletable. An upload-created
        // system (seeded but with an ingest job) is deletable via cascade.
        if (row.seeded && jobCount === 0) {
          throw new TerminologyAdminError('This is a system-managed coding system and cannot be deleted.', 'conflict');
        }
        await db.transaction().execute(async (trx) => {
          if (opts?.cascade) {
            if (row.url) await trx.deleteFrom('terminology_concepts').where('system', '=', row.url).execute();
            await trx.deleteFrom('terminology_ingest_jobs').where('coding_system_id', '=', id).execute();
          }
          await trx.deleteFrom('coding_systems').where('id', '=', id).execute();
          if (capture) await capture.record(trx, 'coding_system', id, 'delete', null);
        });
      },
      // ⚠ `mappingCount` deliberately counts `concept_map_elements` ONLY, not `term_mappings`.
      // `term_mappings` has exactly two writers, both in this file (`termMappings.create` and
      // `saveExclusive`), and each mirrors its row into `concept_map_elements` under LOCAL_MAP_URL —
      // so a mapping naming this url is already one row here, and adding a `term_mappings` count on
      // top would report it twice. The register's CONTROLLED-FIELD mappings are a different case: they
      // are keyed on `observedFieldSystem`'s slugified url (`<prefix><slug(url)>`, migration 082 step
      // 7), not on the url itself, so no predicate over this url finds them — and deriving that slug
      // needs `@openldr/bootstrap`, which depends on this package, so it cannot be imported here.
      async deletionImpact(id) {
        const sys = await db.selectFrom('coding_systems').select(['url', 'kind']).where('id', '=', id).executeTakeFirst();
        if (!sys) throw new TerminologyAdminError(`coding system not found: ${id}`, 'not-found');
        const url = sys.url;
        const facilityCount = await facilitiesFiledUnder(sys);
        if (!url) return { termCount: 0, mappingCount: 0, facilityCount, valueSetsIncludingIt: [], activeMappingsIntoIt: 0 };
        const t = await db.selectFrom('terminology_concepts').select((eb) => eb.fn.countAll<number>().as('n')).where('system', '=', url).executeTakeFirst();
        const m = await db.selectFrom('concept_map_elements').select((eb) => eb.fn.countAll<number>().as('n'))
          .where((eb) => eb.or([eb('source_system', '=', url), eb('target_system', '=', url)])).executeTakeFirst();
        return {
          termCount: Number(t?.n ?? 0), mappingCount: Number(m?.n ?? 0), facilityCount,
          valueSetsIncludingIt: await valueSetsIncluding(url),
          activeMappingsIntoIt: await activeMappingsInto(url),
        };
      },
      async upsertByUrl(input) {
        // Idempotency key is `url` (ON CONFLICT), not id: a row seeded by the migration
        // backfill (id `cs-<CODE>-<pub>`) is updated in place here; only when upsertByUrl
        // inserts first does the `cs-url-<code>` id appear. Either way one row per url.
        await db.transaction().execute(async (trx) => {
          await trx.insertInto('coding_systems').values({
            id: `cs-url-${input.systemCode}`, system_code: input.systemCode, system_name: input.systemName,
            url: input.url, system_version: input.systemVersion ?? null, active: true, publisher_id: input.publisherId,
            seeded: input.seeded ?? true,
            description: input.description ?? null,
            origin: input.origin ?? null, origin_ref: input.origin ? (input.originRef ?? null) : null,
          }).onConflict((oc) => oc.column('url').doUpdateSet({
            system_name: input.systemName, system_version: input.systemVersion ?? null, publisher_id: input.publisherId,
            ...(input.description === undefined ? {} : { description: input.description }),
            ...(input.origin === undefined ? {} : { origin: input.origin, origin_ref: input.originRef ?? null }),
            // ⛔ ONLY WHEN THE CALLER SAID SO. An omitted `seeded` leaves the stored flag untouched,
            // which is what keeps a genuine install seed protected from any caller that does not
            // mention it. An EXPLICIT one rewrites it, so a row an earlier version inserted as
            // seeded stops being undeletable forever: without this the repair would need a
            // migration, and the install that found this bug still has such a row.
            ...(input.seeded === undefined ? {} : { seeded: input.seeded }),
          })).execute();
          // Idempotency key is `url`; read the resulting row to key the capture by its real id
          // (an ON CONFLICT update keeps the pre-existing id, so hash the persisted row).
          const row = await trx.selectFrom('coding_systems').selectAll().where('url', '=', input.url).executeTakeFirstOrThrow();
          if (capture) await capture.record(trx, 'coding_system', row.id, 'upsert', csContentHash(row));
        });
      },
      async getByUrl(url) {
        const r = await db.selectFrom('coding_systems').selectAll().where('url', '=', url).executeTakeFirst();
        return r ? csRow(r) : null;
      },
    },
    terms: {
      async search(systemUrl, q) {
        let base = db.selectFrom('terminology_concepts').where('system', '=', systemUrl);
        if (q.query && q.query.trim()) {
          const like = `%${q.query.trim().toLowerCase()}%`;
          base = base.where((eb) => eb.or([
            eb(sql`lower(code)`, 'like', like),
            eb(sql`lower(display)`, 'like', like),
          ]));
        }
        if (q.statuses && q.statuses.length) {
          // NULL status counts as ACTIVE — the same rule as `listSystemConcepts` at :303, for the
          // same reason: every loader in @openldr/terminology (organisms, whonet, result-parameters,
          // the generic loader) deliberately writes `status: null` on import, never an explicit
          // 'ACTIVE', and the column is nullable with no default (migration 007_terminology.ts).
          // SQL `IN` never matches NULL, so a bare `status in ('ACTIVE',…)` would drop every
          // loader-fed concept — the organism dictionary and the LOINC corpus included — from the
          // mapping picker that sends this filter.
          //
          // The converse holds too: a caller asking for DEPRECATED alone must NOT be handed the
          // NULL rows, because NULL means active here. So NULL joins in only when 'ACTIVE' is one
          // of the statuses asked for.
          const statuses = q.statuses;
          base = statuses.includes('ACTIVE')
            ? base.where((eb) => eb.or([eb('status', 'in', statuses), eb('status', 'is', null)]))
            : base.where('status', 'in', statuses);
        }
        const rows = await base.selectAll().orderBy('code').limit(q.limit).offset(q.offset).execute();
        const totalRow = await base.select((eb) => eb.fn.countAll<number>().as('n')).executeTakeFirst();
        // N+1 count per row (parallel, fine for a ~25-row page). TODO: lateral join if page sizes grow.
        const out = await Promise.all(rows.map(async (r) => termRow(r, await mappingCountFor(r.system, r.code))));
        return { rows: out, total: Number(totalRow?.n ?? 0) };
      },
      async create(input) {
        // An upsert. On an existing entry, keep the keys this edit does not manage, as `update`
        // does; the conflict branch below writes `excluded.properties`, which is this value.
        const held = await db.selectFrom('terminology_concepts').select(['properties'])
          .where('system', '=', input.system).where('code', '=', input.code).executeTakeFirst();
        const props = held ? mergeProps(held.properties, input) : packProps(input);
        await db.insertInto('terminology_concepts').values({
          system: input.system, code: input.code, display: input.display, status: input.status,
          properties: props === null ? null : (JSON.stringify(props) as never),
        }).onConflict((oc) => oc.columns(['system', 'code']).doUpdateSet((eb) => ({
          display: eb.ref('excluded.display'), status: eb.ref('excluded.status'), properties: eb.ref('excluded.properties'),
        }))).execute();
        const row = await db.selectFrom('terminology_concepts').selectAll()
          .where('system', '=', input.system).where('code', '=', input.code).executeTakeFirstOrThrow();
        // Sync S3: one terminology_system signal per concept edit (post-write, own txn).
        await markTerminologyChanged(db, input.system);
        return termRow(row, await mappingCountFor(input.system, input.code));
      },
      async update(system, code, input) {
        const existing = await db.selectFrom('terminology_concepts').select(['code', 'properties'])
          .where('system', '=', system).where('code', '=', code).executeTakeFirst();
        if (!existing) throw new TerminologyAdminError(`term not found: ${system}|${code}`, 'not-found');
        // Keep the keys this edit does not manage (LOINC parts, organism_type, the facility scan's
        // firstSeen). Replacing the whole blob dropped them.
        const props = mergeProps(existing.properties, input);
        await db.updateTable('terminology_concepts').set({
          display: input.display, status: input.status,
          properties: props === null ? null : (JSON.stringify(props) as never),
        }).where('system', '=', system).where('code', '=', code).execute();
        const row = await db.selectFrom('terminology_concepts').selectAll()
          .where('system', '=', system).where('code', '=', code).executeTakeFirstOrThrow();
        // Sync S3: one terminology_system signal per concept edit (post-write, own txn).
        await markTerminologyChanged(db, system);
        return termRow(row, await mappingCountFor(system, code));
      },
      async patch(system, code, fields) {
        const keys = (['shortName', 'class', 'unit', 'replacedBy'] as const).filter((k) => fields[k] !== undefined);
        if (fields.display === undefined && fields.status === undefined && keys.length === 0) {
          throw new TerminologyAdminError('give at least one field to change', 'conflict');
        }
        await db.transaction().execute(async (trx) => {
          const held = await trx.selectFrom('terminology_concepts').select(['properties'])
            .where('system', '=', system).where('code', '=', code).forUpdate().executeTakeFirst();
          if (!held) throw new TerminologyAdminError(`term not found: ${system}|${code}`, 'not-found');
          const parsed = typeof held.properties === 'string' ? (JSON.parse(held.properties) as unknown) : held.properties;
          const props: Record<string, unknown> = parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? { ...(parsed as Record<string, unknown>) } : {};
          for (const k of keys) {
            const v = fields[k];
            if (v === null || v === '') delete props[k]; else props[k] = v;
          }
          await trx.updateTable('terminology_concepts').set({
            ...(fields.display !== undefined ? { display: fields.display } : {}),
            ...(fields.status !== undefined ? { status: fields.status } : {}),
            properties: Object.keys(props).length ? (JSON.stringify(props) as never) : null,
          }).where('system', '=', system).where('code', '=', code).execute();
        });
        const row = await db.selectFrom('terminology_concepts').selectAll()
          .where('system', '=', system).where('code', '=', code).executeTakeFirstOrThrow();
        // Sync S3: one terminology_system signal per concept edit (post-write, own txn).
        await markTerminologyChanged(db, system);
        return termRow(row, await mappingCountFor(system, code));
      },
      async delete(system, code) {
        const existing = await db.selectFrom('terminology_concepts').select(['code'])
          .where('system', '=', system).where('code', '=', code).executeTakeFirst();
        if (!existing) throw new TerminologyAdminError(`term not found: ${system}|${code}`, 'not-found');
        await db.deleteFrom('terminology_concepts').where('system', '=', system).where('code', '=', code).execute();
        // Sync S3: one terminology_system signal per concept edit (post-delete, own txn).
        await markTerminologyChanged(db, system);
      },
      async importRows(rows) {
        if (!rows.length) return { imported: 0 };
        // Batch the insert INTERNALLY (large imports can exceed statement/parameter limits) so this
        // method is the single import-OPERATION choke point. Sync S3: the per-system signal is emitted
        // ONCE here after all rows land — NOT per batch — so a multi-batch import produces one signal
        // per distinct system, not N. (Callers must pass the whole import in one call, not per-batch.)
        //
        // ⛔ Only rows that are new or differ from the stored concept are written, and only their
        // systems are signalled. A lab re-downloads the WHOLE system for every signal, and the facility
        // projection re-imports the full registry every time an app context starts (every CLI command
        // included), so an unconditional signal made every lab re-pull the registry for nothing.
        // `imported` still counts every row handed in: the import route reports it to the operator.
        const changed = await changedConceptRows(rows);
        const batchSize = 1000;
        for (let i = 0; i < changed.length; i += batchSize) {
          const batch = changed.slice(i, i + batchSize);
          await db.insertInto('terminology_concepts').values(batch.map((r) => ({
            system: r.system, code: r.code, display: r.display, status: r.status,
            properties: r.properties === null ? null : (JSON.stringify(r.properties) as never),
          }))).onConflict((oc) => oc.columns(['system', 'code']).doUpdateSet((eb) => ({
            display: eb.ref('excluded.display'), status: eb.ref('excluded.status'), properties: eb.ref('excluded.properties'),
          }))).execute();
        }
        // One signal per DISTINCT changed system, after the whole import commits (each mark opens its own txn).
        for (const system of new Set(changed.map((r) => r.system))) {
          await markTerminologyChanged(db, system);
        }
        return { imported: rows.length };
      },
      async existing(pairs) {
        const bySystem = new Map<string, string[]>();
        for (const p of pairs) {
          const codes = bySystem.get(p.system) ?? [];
          codes.push(p.code);
          bySystem.set(p.system, codes);
        }
        const found: { system: string; code: string }[] = [];
        for (const [system, codes] of bySystem) {
          // Batched: a bound set can hold thousands of codes, past a statement's parameter limit.
          for (let i = 0; i < codes.length; i += 1000) {
            const rows = await db.selectFrom('terminology_concepts').select(['system', 'code'])
              .where('system', '=', system).where('code', 'in', codes.slice(i, i + 1000)).execute();
            found.push(...rows);
          }
        }
        return found;
      },
      async createIfAbsent(input) {
        // Look first. pg-mem answers a losing `DO NOTHING ... RETURNING` with the existing row,
        // where Postgres answers with none, so `inserted` alone cannot tell the two apart in tests.
        // On Postgres a racing insert still lands in the conflict clause and returns no row.
        const held = await db.selectFrom('terminology_concepts').select(['code'])
          .where('system', '=', input.system).where('code', '=', input.code).executeTakeFirst();
        if (held) return null;
        const props = packProps(input);
        const inserted = await db.insertInto('terminology_concepts').values({
          system: input.system, code: input.code, display: input.display, status: input.status,
          properties: props === null ? null : (JSON.stringify(props) as never),
        }).onConflict((oc) => oc.columns(['system', 'code']).doNothing()).returningAll().executeTakeFirst();
        if (!inserted) return null;
        // Sync S3: one terminology_system signal per concept edit, as `create` does.
        await markTerminologyChanged(db, input.system);
        return termRow(inserted, await mappingCountFor(input.system, input.code));
      },
      async deleteIfAddedBy(system, code, tag) {
        const row = await db.selectFrom('terminology_concepts').select(['properties'])
          .where('system', '=', system).where('code', '=', code).executeTakeFirst();
        if (!row) return false;
        const raw = row.properties as unknown;
        const props = (typeof raw === 'string' ? JSON.parse(raw) : raw) as { meta?: { addedBy?: unknown } } | null;
        if (props?.meta?.addedBy !== tag) return false;
        await db.deleteFrom('terminology_concepts').where('system', '=', system).where('code', '=', code).execute();
        await markTerminologyChanged(db, system);
        return true;
      },
    },
    termMappings: {
      async listOutgoing(system, code) {
        const rows = await db.selectFrom('term_mappings').selectAll().where('from_system', '=', system).where('from_code', '=', code).orderBy('created_at').execute();
        return rows.map(tmRow);
      },
      async listReverse(system, code) {
        const rows = await db.selectFrom('term_mappings').selectAll().where('to_system', '=', system).where('to_code', '=', code).orderBy('created_at').execute();
        return rows.map(tmRow);
      },
      async create(input) {
        const id = newId('tm');
        let draftCreated = false;
        await db.transaction().execute(async (trx) => {
          await trx.insertInto('term_mappings').values({
            id, from_system: input.fromSystem, from_code: input.fromCode, to_system: input.toSystem, to_code: input.toCode,
            to_display: input.toDisplay, map_type: input.mapType, relationship: input.relationship ?? null, owner: input.owner ?? null, is_active: input.isActive,
          }).execute();
          await trx.deleteFrom('concept_map_elements')
            .where('map_url', '=', LOCAL_MAP_URL).where('source_system', '=', input.fromSystem).where('source_code', '=', input.fromCode)
            .where('target_system', '=', input.toSystem).where('target_code', '=', input.toCode).execute();
          await trx.insertInto('concept_map_elements').values({
            map_url: LOCAL_MAP_URL, source_system: input.fromSystem, source_code: input.fromCode,
            target_system: input.toSystem, target_code: input.toCode, equivalence: input.mapType,
          }).execute();
          const existing = await trx.selectFrom('terminology_concepts').select(['code']).where('system', '=', input.toSystem).where('code', '=', input.toCode).executeTakeFirst();
          if (!existing) {
            await trx.insertInto('terminology_concepts').values({ system: input.toSystem, code: input.toCode, display: input.toDisplay, status: 'DRAFT', properties: null }).execute();
            draftCreated = true;
          }
          const persisted = await trx.selectFrom('term_mappings').selectAll().where('id', '=', id).executeTakeFirstOrThrow();
          if (capture) await capture.record(trx, 'term_mapping', id, 'upsert', tmContentHash(persisted));
        });
        const row = await db.selectFrom('term_mappings').selectAll().where('id', '=', id).executeTakeFirstOrThrow();
        return { mapping: tmRow(row), draftCreated };
      },
      async update(id, input, opts) {
        // A caller that already holds a transaction passes it, so this write joins the caller's work.
        const exec = opts?.trx ?? db;
        const existing = await exec.selectFrom('term_mappings').selectAll().where('id', '=', id).executeTakeFirst();
        if (!existing) throw new TerminologyAdminError(`mapping not found: ${id}`, 'not-found');
        const run = async (trx: Kysely<InternalSchema>): Promise<void> => {
          await trx.deleteFrom('concept_map_elements').where('map_url', '=', LOCAL_MAP_URL)
            .where('source_system', '=', existing.from_system).where('source_code', '=', existing.from_code)
            .where('target_system', '=', existing.to_system).where('target_code', '=', existing.to_code).execute();
          await trx.updateTable('term_mappings').set({
            to_system: input.toSystem, to_code: input.toCode, to_display: input.toDisplay, map_type: input.mapType,
            relationship: input.relationship ?? null, owner: input.owner ?? null, is_active: input.isActive,
            updated_at: sql`now()`,
          }).where('id', '=', id).execute();
          // ⛔ A deactivated mapping must not go on being published. `sync-serve.ts` exports
          // `concept_map_elements` as the local FHIR ConceptMap, so re-inserting the mirror here
          // would tell every reader the mapping is live after the operator switched it off. The
          // delete above stays unconditional; only the re-insert is skipped. `saveExclusive`'s
          // supersede path already behaves this way, and migration 078 exists to clear the drift
          // this guard stops from accumulating again.
          if (input.isActive) {
            await trx.insertInto('concept_map_elements').values({
              map_url: LOCAL_MAP_URL, source_system: input.fromSystem, source_code: input.fromCode,
              target_system: input.toSystem, target_code: input.toCode, equivalence: input.mapType,
            }).execute();
          }
          const persisted = await trx.selectFrom('term_mappings').selectAll().where('id', '=', id).executeTakeFirstOrThrow();
          if (capture) await capture.record(trx, 'term_mapping', id, 'upsert', tmContentHash(persisted));
        };
        if (opts?.trx) await run(opts.trx);
        else await db.transaction().execute(run);
        const row = await exec.selectFrom('term_mappings').selectAll().where('id', '=', id).executeTakeFirstOrThrow();
        return tmRow(row);
      },
      async delete(id) {
        const existing = await db.selectFrom('term_mappings').selectAll().where('id', '=', id).executeTakeFirst();
        if (!existing) throw new TerminologyAdminError(`mapping not found: ${id}`, 'not-found');
        await db.transaction().execute(async (trx) => {
          await trx.deleteFrom('concept_map_elements').where('map_url', '=', LOCAL_MAP_URL)
            .where('source_system', '=', existing.from_system).where('source_code', '=', existing.from_code)
            .where('target_system', '=', existing.to_system).where('target_code', '=', existing.to_code).execute();
          await trx.deleteFrom('term_mappings').where('id', '=', id).execute();
          if (capture) await capture.record(trx, 'term_mapping', id, 'delete', null);
        });
      },
      // See the doc comment on TerminologyAdminStore.termMappings.saveExclusive for the contract.
      async saveExclusive(input, opts) {
        const superseded: string[] = [];
        let draftCreated = false;
        let id = opts?.id ?? '';
        const run = async (trx: Kysely<InternalSchema>): Promise<void> => {
          // The row `input` is being written INTO, resolved before anything is superseded so it can
          // be excluded from the supersede set (a row must never deactivate itself).
          let previous: { from_system: string; from_code: string; to_system: string; to_code: string } | undefined;
          if (id) {
            previous = await trx.selectFrom('term_mappings').selectAll().where('id', '=', id).executeTakeFirst();
            if (!previous) throw new TerminologyAdminError(`mapping not found: ${id}`, 'not-found');
          }

          // ⛔ On the `opts.id` path the EXISTING row's source term wins and the input's is ignored
          // — exactly what `update()` above does (its `set` clause touches no `from_*` column). A
          // mapping edit retargets what a term maps TO; it never moves which term is being mapped.
          const fromSystem = previous?.from_system ?? input.fromSystem;
          const fromCode = previous?.from_code ?? input.fromCode;

          // The scope, matching Task 12's partial unique index exactly: active rows for this
          // (from_system, from_code) whose target system AND map type are the ones being written.
          // `is_active` is part of the predicate, so an already-inactive row is invisible here and
          // is neither re-deactivated nor captured a second time.
          const inScope = await trx.selectFrom('term_mappings').selectAll()
            .where('from_system', '=', fromSystem).where('from_code', '=', fromCode)
            .where('to_system', '=', input.toSystem).where('map_type', '=', input.mapType)
            .where('is_active', '=', true).execute();

          // Step 2 of the resolution order: reuse an in-scope active row that already names this
          // exact target, so a re-save of the SAME target rewrites one row instead of leaving a
          // duplicate behind it.
          if (!id) {
            const sameTarget = inScope.find((r) => r.to_code === input.toCode);
            if (sameTarget) { id = sameTarget.id; previous = sameTarget; }
          }
          if (!id) id = newId('tm');

          // ⛔ Only an ACTIVE write claims the scope. Writing `isActive: false` cannot displace the
          // one active row, because the invariant is about active rows only.
          if (input.isActive) {
            for (const row of inScope) {
              if (row.id === id) continue;
              // Not a raw UPDATE bypassing the store: the capture below still fires, so the
              // deactivation reaches `reference_change_log` like any other edit.
              await trx.updateTable('term_mappings').set({ is_active: false, updated_at: sql`now()` })
                .where('id', '=', row.id).execute();
              // ⛔ The superseded row's `concept_map_elements` mirror goes with it. `sync-serve.ts`
              // exports that mirror as the FHIR ConceptMap, so leaving it would publish the observed
              // string as resolving to BOTH facilities — the exact ambiguity this writer removes —
              // and would re-accumulate the drift migration 078 cleared out of existing installs.
              // Safe to delete here even when the row being written lands on these same coordinates:
              // the new row's mirror is deleted-and-reinserted further down, after this loop.
              await trx.deleteFrom('concept_map_elements').where('map_url', '=', LOCAL_MAP_URL)
                .where('source_system', '=', row.from_system).where('source_code', '=', row.from_code)
                .where('target_system', '=', row.to_system).where('target_code', '=', row.to_code).execute();
              if (capture) {
                const persisted = await trx.selectFrom('term_mappings').selectAll().where('id', '=', row.id).executeTakeFirstOrThrow();
                await capture.record(trx, 'term_mapping', row.id, 'upsert', tmContentHash(persisted));
              }
              superseded.push(row.id);
            }
          }

          // The mirror row for whatever this mapping USED to point at, cleared before the new one
          // is inserted (same delete-then-insert shape as create/update above).
          if (previous) {
            await trx.deleteFrom('concept_map_elements').where('map_url', '=', LOCAL_MAP_URL)
              .where('source_system', '=', previous.from_system).where('source_code', '=', previous.from_code)
              .where('target_system', '=', previous.to_system).where('target_code', '=', previous.to_code).execute();
            await trx.updateTable('term_mappings').set({
              to_system: input.toSystem, to_code: input.toCode, to_display: input.toDisplay, map_type: input.mapType,
              relationship: input.relationship ?? null, owner: input.owner ?? null, is_active: input.isActive,
              updated_at: sql`now()`,
            }).where('id', '=', id).execute();
          } else {
            await trx.insertInto('term_mappings').values({
              id, from_system: fromSystem, from_code: fromCode, to_system: input.toSystem, to_code: input.toCode,
              to_display: input.toDisplay, map_type: input.mapType, relationship: input.relationship ?? null,
              owner: input.owner ?? null, is_active: input.isActive,
            }).execute();
          }
          await trx.deleteFrom('concept_map_elements')
            .where('map_url', '=', LOCAL_MAP_URL).where('source_system', '=', fromSystem).where('source_code', '=', fromCode)
            .where('target_system', '=', input.toSystem).where('target_code', '=', input.toCode).execute();
          await trx.insertInto('concept_map_elements').values({
            map_url: LOCAL_MAP_URL, source_system: fromSystem, source_code: fromCode,
            target_system: input.toSystem, target_code: input.toCode, equivalence: input.mapType,
          }).execute();

          // Same auto-DRAFT as `create`: a target concept that does not exist yet is stubbed so the
          // mapping never points at nothing. (A facility-registry target always already exists —
          // `projectRegistryRows` writes it — so this is a no-op for today's only caller.)
          const existingConcept = await trx.selectFrom('terminology_concepts').select(['code'])
            .where('system', '=', input.toSystem).where('code', '=', input.toCode).executeTakeFirst();
          if (!existingConcept) {
            await trx.insertInto('terminology_concepts').values({ system: input.toSystem, code: input.toCode, display: input.toDisplay, status: 'DRAFT', properties: null }).execute();
            draftCreated = true;
          }

          const persisted = await trx.selectFrom('term_mappings').selectAll().where('id', '=', id).executeTakeFirstOrThrow();
          if (capture) await capture.record(trx, 'term_mapping', id, 'upsert', tmContentHash(persisted));
        };
        // A caller that already holds a transaction (the test catalog import) passes it, so this
        // write commits or fails with the rest of its work. Otherwise it opens its own.
        if (opts?.trx) await run(opts.trx);
        else await db.transaction().execute(run);
        const row = await (opts?.trx ?? db).selectFrom('term_mappings').selectAll().where('id', '=', id).executeTakeFirstOrThrow();
        return { mapping: tmRow(row), draftCreated, superseded };
      },
    },
    valueSets: {
      async list(publisherId) {
        let qb = db.selectFrom('value_sets').selectAll();
        if (publisherId) qb = qb.where('publisher_id', '=', publisherId);
        const rows = await qb.orderBy('title').orderBy('url').execute();
        const counts = await db.selectFrom('valueset_expansions')
          .select((eb) => ['value_set_id', eb.fn.countAll<number>().as('n')])
          .groupBy('value_set_id').execute();
        const byId = new Map(counts.map((c) => [c.value_set_id, Number(c.n)]));
        return rows.map((r) => summarizeValueSet(vsRow(r), byId.get(r.id) ?? 0));
      },
      get: getValueSet,
      async getByUrl(url) {
        const r = await db.selectFrom('value_sets').selectAll().where('url', '=', url).executeTakeFirst();
        if (!r) return null;
        const vs = vsRow(r);
        const c = await db.selectFrom('valueset_expansions').select((eb) => eb.fn.countAll<number>().as('n')).where('value_set_id', '=', vs.id).executeTakeFirst();
        return summarizeValueSet(vs, Number(c?.n ?? 0));
      },
      async storedCodes(id) {
        const rows = await db.selectFrom('valueset_expansions').select(['system_url', 'code', 'display'])
          .where('value_set_id', '=', id).where('inactive', '=', false)
          .orderBy('code').orderBy('system_url').execute();
        return rows.map((r) => ({ system: r.system_url, code: r.code, display: r.display }));
      },
      save: saveValueSet,
      async duplicate(id) {
        const src = await getValueSet(id);
        let url = `${src.url}-copy`;
        let n = 2;
        while (await db.selectFrom('value_sets').select('id').where('url', '=', url).executeTakeFirst()) {
          url = `${src.url}-copy-${n++}`;
        }
        return saveValueSet({
          url, version: src.version, name: src.name, title: src.title ? `${src.title} (copy)` : null,
          status: 'draft', experimental: src.experimental, description: src.description, compose: src.compose,
          publisherId: src.publisherId, category: src.category,
        });
      },
      async delete(id) {
        const r = await db.selectFrom('value_sets').select(['url']).where('id', '=', id).executeTakeFirst();
        if (!r) throw new TerminologyAdminError(`value set not found: ${id}`, 'not-found');
        await db.deleteFrom('valueset_expansions').where('value_set_id', '=', id).execute();
        await db.deleteFrom('value_sets').where('id', '=', id).execute();
        if (projection) await projection.deleteValueSetResource(r.url, id);
      },
      async expand(id, activeOnly = true) {
        const vs = await getValueSet(id);
        const result = await expandCompose(vs.compose, vsDeps, { activeOnly, seedUrls: [vs.url] });
        await writeExpansionCache(id, result.codes);
        return result;
      },
      async expandUnsaved(id, activeOnly = true) {
        const vs = await getValueSet(id);
        return expandCompose(vs.compose, vsDeps, { activeOnly, seedUrls: [vs.url] });
      },
      async importFhir(resource, opts) {
        const input = fhirValueSetToInput(resource);
        if (opts?.publisherId) input.publisherId = opts.publisherId;
        const saved = await saveValueSet(input);
        await db.updateTable('value_sets').set({ source_json: JSON.stringify(resource) as never }).where('id', '=', saved.id).execute();
        return saved;
      },
      async importFhirCatalog(resource) {
        const catalog = fhirValueSetCatalogToInputs(resource);
        let imported = 0;
        let skipped = 0;
        let lastId: string | null = null;
        await db.transaction().execute(async (trx) => {
          for (const vs of catalog.valueSets) {
            const existing = await trx.selectFrom('value_sets').select(['id']).where('url', '=', vs.url).executeTakeFirst();
            if (existing) {
              skipped += 1;
              continue;
            }
            const id = newId('vs');
            await trx.insertInto('value_sets').values({
              id, url: vs.url, version: vs.version, name: vs.name, title: vs.title, status: vs.status,
              experimental: vs.experimental, description: vs.description,
              compose: JSON.stringify(vs.compose) as never,
              source_json: JSON.stringify(vs.sourceJson) as never,
              immutable: vs.immutable, category: vs.category ?? null, publisher_id: vs.publisherId ?? null,
              expanded_at: vs.expansion.length ? sql`now()` : null,
            } as never).execute();
            await insertExpansionRows(trx, id, vs.expansion);
            imported += 1;
            lastId = id;
          }
          for (const cs of catalog.codeSystems) {
            const existing = await trx.selectFrom('coding_systems').select(['id'])
              .where((eb) => eb.or([eb('url', '=', cs.url), eb('system_code', '=', cs.systemCode)]))
              .executeTakeFirst();
            if (existing) continue;
            await trx.insertInto('coding_systems').values({
              id: newId('cs'), system_code: cs.systemCode, system_name: cs.systemName,
              url: cs.url, system_version: `FHIR ${catalog.version}`,
              description: `FHIR ${catalog.version} reference system`, active: false,
              publisher_id: 'pub-hl7-fhir', seeded: true,
            } as never).execute();
          }
        });
        return { imported, skipped, valueSet: lastId ? await getValueSet(lastId) : null };
      },
      async exportFhir(id) {
        const vs = await getValueSet(id);
        const rows = await db.selectFrom('valueset_expansions').select(['system_url', 'code', 'display']).where('value_set_id', '=', id).execute();
        const codes: ExpandedConcept[] = rows.map((r) => ({ system: r.system_url, code: r.code, display: r.display }));
        return valueSetToFhirResource({ id: vs.id, url: vs.url, status: vs.status as never, experimental: vs.experimental, version: vs.version, name: vs.name, title: vs.title, description: vs.description, compose: vs.compose }, codes);
      },
    },
  };
}
