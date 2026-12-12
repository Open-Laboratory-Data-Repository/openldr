import type { ColumnType, Generated, JSONColumnType } from 'kysely';
import type { FhirResource } from '@openldr/fhir';

/** The current version of each record: one narrow row, with no document (migration 130). The
 *  document is the history row of `version`. Every write of a current record goes here. */
export interface FhirCurrentTable {
  resource_type: string;
  id: string;
  version: Generated<number>;
  version_id: string | null;
  source_system: string | null;
  plugin_id: string | null;
  plugin_version: string | null;
  batch_id: string | null;
  created_at: Generated<Date>;
  updated_at: Generated<Date>;
}

/** Since migration 130 a VIEW, for reading only: `fhir_current` joined to the history row of the
 *  current version. It has the columns the table it replaced had. Write to `fhir.fhir_current`. */
export interface FhirResourcesTable {
  resource_type: string;
  id: string;
  version: Generated<number>; // monotonic integer version (distinct from version_id, the FHIR meta.versionId string mirror)
  version_id: string | null;
  resource: JSONColumnType<FhirResource>;
  source_system: string | null;
  plugin_id: string | null;
  plugin_version: string | null;
  batch_id: string | null;
  created_at: Generated<Date>;
  updated_at: Generated<Date>;
}

export interface ResourceHistoryTable {
  resource_type: string;
  id: string;
  version: number;
  op: string; // 'upsert' | 'delete'
  resource: JSONColumnType<FhirResource> | null; // null for delete tombstones
  /** sha256 of the record before the server stamps `meta`, as `fhir.change_log` has it. Set by
   *  `saveMany` only; null on a tombstone, an amendment, a version from sync, and older rows. */
  content_hash: string | null;
  recorded_at: Generated<Date>;
}

export interface ChangeLogTable {
  seq: Generated<number>;
  resource_type: string;
  resource_id: string;
  version: number;
  op: string; // 'upsert' | 'delete'
  content_hash: string | null;
  site_id: string | null;
  recorded_at: Generated<Date>;
}

export interface ChangeCursorsTable {
  consumer: string;
  last_seq: Generated<number>;
  updated_at: Generated<Date>;
}

// Distributed sync S2: append-only reference-data change-capture log (public schema).
// Mirrors ChangeLogTable's cursor shape for config entities (form/dashboard/report/setting).
export interface ReferenceChangeLogTable {
  seq: Generated<number>;
  entity_type: string;
  entity_id: string;
  op: string; // 'upsert' | 'delete'
  content_hash: string | null;
  recorded_at: Generated<Date>;
}

// Distributed sync S6a: central-side amendment outbox (public schema). One row per central-authored
// resource version routed to the owning lab (site_id). Pointer only — the serve reads the live body
// from fhir.resource_history at `version`. `seq` (bigserial) is this stream's pull-cursor axis.
export interface SyncAmendmentsTable {
  seq: Generated<number>;
  site_id: string;
  resource_type: string;
  resource_id: string;
  version: number;
  recorded_at: Generated<Date>;
}

// Distributed sync S7-A: lab-side poison-bulk quarantine (public schema). One row per failing bulk entity
// (terminology system / concept map). `status` is 'holding' (below threshold, cursor still holds) or
// 'quarantined' (crossed → runner advances past). PK (entity_type, entity_id).
export interface SyncQuarantineTable {
  entity_type: string;
  entity_id: string;
  attempts: Generated<number>;
  status: string;
  last_error: string | null;
  last_seq: number | null;
  last_body: unknown | null;
  first_failed_at: Generated<Date>;
  updated_at: Generated<Date>;
  quarantined_at: Date | null;
}

// Distributed sync S7: same-version divergence record (see migration 056). Nullable hash/body columns
// mean "tombstone" — a delete-vs-edit collision at the same version is a real divergence.
export interface SyncDivergencesTable {
  resource_type: string;
  resource_id: string;
  version: number;
  local_hash: string | null;
  incoming_hash: string | null;
  incoming_body: unknown | null;
  incoming_site_id: string;
  detected_at: Generated<Date>;
}

// Distributed sync S7 (A1): each site's REPORTED consumed position per stream (migration 057).
// See the migration comment: `seq` is NEVER clamped to max — it is a safety floor, not a counter.
export interface SyncSiteCursorsTable {
  site_id: string;
  consumer: string;
  seq: number;
  reported_at: Generated<Date>;
}

// Central management slice 1: each site's latest report (migration 147). Written as a JSON string,
// read back as parsed JSON (real pg) or a string (pg-mem); the store handles both.
export interface SyncSiteReportsTable {
  site_id: string;
  report: ColumnType<unknown, string, string>;
  received_at: Generated<Date>;
}

// Central management slice 2 (migration 148). JSON columns are written as strings and read back
// as parsed JSON (real pg) or a string (pg-mem); the stores handle both.
export interface SitePlansTable {
  site_id: string;
  revision: number;
  plan: ColumnType<unknown, string, string>;
  saved_at: Generated<Date>;
  saved_by: string | null;
}
export interface SitePlanResultsTable {
  site_id: string;
  revision: number;
  result: ColumnType<unknown, string, string>;
  received_at: Generated<Date>;
}
export interface ReceivedPlanTable {
  id: string;
  revision: number;
  plan: ColumnType<unknown, string, string>;
  received_at: Generated<Date>;
  state: string;
  result: ColumnType<unknown | null, string | null, string | null>;
  result_at: string | null;
  result_sent: Generated<boolean>;
}

// Central management slice 3 (migration 149). JSON columns as in slice 2.
export interface SiteJobsTable {
  id: string;
  site_id: string;
  kind: string;
  job: ColumnType<unknown, string, string>;
  requested_by_id: string | null;
  requested_by_name: string;
  requested_by_key: string;
  created_at: Generated<Date>;
  state: string;
  result: ColumnType<unknown | null, string | null, string | null>;
  result_at: Date | null;
}
export interface SiteJobSecretsTable {
  job_id: string;
  site_id: string;
  secret: string;
  requester_key: string;
  until: Date;
}
export interface ReceivedJobsTable {
  id: string;
  job: ColumnType<unknown, string, string>;
  received_at: Generated<Date>;
  state: string;
  result: ColumnType<unknown | null, string | null, string | null>;
  result_at: string | null;
  result_sent: Generated<boolean>;
  secret: string | null;
}

export interface OutboxEventsTable {
  claim_token: string | null;
  id: string;
  type: string;
  payload: JSONColumnType<Record<string, unknown>>;
  status: Generated<string>;
  attempts: Generated<number>;
  max_attempts: Generated<number>;
  last_error: string | null;
  batch_id: string | null;
  available_at: Generated<Date>;
  created_at: Generated<Date>;
  updated_at: Generated<Date>;
}

export interface IngestBatchesTable {
  batch_id: string;
  source: string | null;
  blob_key: string;
  content_type: string | null;
  converter: string;
  status: Generated<string>;
  resource_count: Generated<number>;
  attempts: Generated<number>;
  last_error: string | null;
  config: JSONColumnType<Record<string, string>> | null;
  created_at: Generated<Date>;
  updated_at: Generated<Date>;
}

export interface PluginsTable {
  id: string;
  version: string;
  sha256: string;
  manifest: JSONColumnType<Record<string, unknown>>;
  status: Generated<string>;
  installed_at: Generated<Date>;
  enabled: Generated<boolean>;
  active: Generated<boolean>;
  approved_by: string | null;
  granted_at: Date | null;
  /** The verified publisher key fingerprint, or null for an unsigned install (migration 142). */
  publisher: string | null;
}

export interface AuditEventsTable {
  id: string;
  occurred_at: Generated<Date>;
  actor_type: string;
  actor_id: string | null;
  actor_name: string;
  action: string;
  entity_type: string;
  entity_id: string;
  before: JSONColumnType<Record<string, unknown>> | null;
  after: JSONColumnType<Record<string, unknown>> | null;
  metadata: JSONColumnType<Record<string, unknown>> | null;
}

export interface SyncActivityTable {
  id: string;
  occurred_at: Generated<Date>;
  direction: string;
  event: string;
  records: Generated<number>;
  error: string | null;
  metadata: JSONColumnType<Record<string, unknown>> | null;
}

export interface NotificationReadsTable {
  user_id: string;
  notification_id: string;
  read_at: Generated<Date>;
}

export interface NotificationPrefsTable {
  user_id: string;
  type: string;
  enabled: boolean | null;
  value: string | null;
}

export interface UsersTable {
  id: string;
  subject: string | null;
  username: string;
  display_name: string | null;
  email: string | null;
  roles: JSONColumnType<string[]>;
  status: Generated<string>;
  created_at: Generated<Date>;
  updated_at: Generated<Date>;
  last_login_at: Date | null;
  rbac_initialized: Generated<boolean>;
  // Migration 116. Kept here, not on local_credentials, so an account with no password keeps them.
  first_name: string | null;
  last_name: string | null;
}

// Local sign-in (migration 116). Used only when AUTH_ADAPTER=local.
export interface LocalCredentialsTable {
  user_id: string;
  password_hash: string;
  must_change: Generated<boolean>;
  failed_count: Generated<number>;
  locked_until: Date | null;
  password_changed_at: Generated<Date>;
}
export interface AuthSessionsTable {
  id: string;
  user_id: string;
  secret_hash: string;
  created_at: Generated<Date>;
  last_used_at: Generated<Date>;
  expires_at: Date;
  ip: string | null;
  user_agent: string | null;
}
export interface AuthSigningKeysTable {
  id: number; // always 1
  kid: string;
  sealed_private_jwk: string;
  public_jwk: JSONColumnType<Record<string, unknown>>;
  created_at: Generated<Date>;
}
export interface AuthSetupCodeTable {
  id: number;
  code_hash: string;
  expires_at: Date;
}
// Access keys (migration 117). Only the hash of a key is kept, never the key.
export interface AccessKeysTable {
  id: string;
  user_id: string;
  name: string;
  key_hash: string;
  prefix: string;
  created_by: string | null;
  created_at: Generated<Date>;
  expires_at: Date | null;
  revoked_at: Date | null;
  last_used_at: Date | null;
}

export interface RolesTable {
  id: string;
  slug: string;
  name: string;
  description: string | null;
  is_system: Generated<boolean>;
  created_at: Generated<Date>;
  updated_at: Generated<Date>;
}
export interface RoleCapabilitiesTable {
  role_id: string;
  capability: string;
}
export interface UserRolesTable {
  user_id: string; // Keycloak subject (directory id), NOT local users.id
  role_id: string;
  /** The role's place in the person's list. Studio shows place 0; the CLI adds at the end (154). */
  position: ColumnType<number, number | undefined, number>;
}

export interface DashboardsTable {
  id: string;
  owner_id: string | null;
  name: string;
  layout: JSONColumnType<unknown[]>;
  widgets: JSONColumnType<unknown[]>;
  filters: JSONColumnType<unknown[]>;
  refresh_interval_sec: Generated<number>;
  is_default: Generated<boolean>;
  managed_origin: string | null;
  created_at: Generated<Date>;
  updated_at: Generated<Date>;
}

export interface ColumnExposurePolicyTable {
  table_name: string;
  column_name: string;
  hidden: Generated<boolean>;
  updated_at: Generated<Date>;
  updated_by: string | null;
}

/** Curated facility record — what we KNOW. Distinct from the analytics `facilities` table, which is
 *  the uncurated projection of ingested Organization/Location resources. */
export interface FacilityRegistryTable {
  id: string;
  /** The register this facility is listed in, by canonical URI. NULL for a facility in no register
   *  at all — CE ships no default one (migration 086). Unique WITH `facility_code`. */
  facility_system: string | null;
  /** The code that register carries for this facility. NOT NULL since migration 088. */
  facility_code: string;
  name: string;
  level: string | null;
  ownership: string | null;
  status: string | null;
  country: string | null;
  zone: string | null;
  region: string | null;
  district: string | null;
  council: string | null;
  ward: string | null;
  village: string | null;
  address_text: string | null;
  phone: string | null;
  latitude: number | null;
  longitude: number | null;
  extras: unknown;
  /** NULL = lab-local, 'central' = central-managed (migration 048 convention). */
  managed_origin: string | null;
  source: string;
  /** Registry MEMBERSHIP, distinct from `status` (operational, HL7 location-status). One of
   *  `in_register` / `dropped` / `not_registered` — see migration 081's FACILITY_REGISTER_STATE_VS. */
  register_state: Generated<string>;
  created_at: string;
  updated_at: string;
}

/** The durable answer to "what code does this `facility_registry` row currently project as?" —
 *  read/written by the mapping-migration layer (task 7), never by the projection itself. Deliberately
 *  a table, not a concept `properties` key: `terms.update` rewrites `properties` wholesale and would
 *  silently destroy this link (see migration 077). */
export interface FacilityConceptProjectionTable {
  registry_id: string;
  concept_code: string;
  updated_at: Generated<Date>;
}

/** Durable work items for the facility subsystem: rebuilding the report-facing `facility_map`
 *  (`kind: 'facility-map-rebuild'`) and retrying a concept projection that failed inline
 *  (`kind: 'registry-projection'`). See migration 079 for why `active_key` is a plain (not
 *  partial) unique index and its asymmetric queued-coalesces/running-doesn't-swallow contract. */
export interface FacilityJobsTable {
  id: string;
  kind: string;
  status: string;
  attempts: number;
  last_error: string | null;
  /** Which facility a 'registry-projection' retry is for. NULL for a whole-dimension rebuild. */
  registry_id: string | null;
  /** Rows written by the last successful rebuild. NULL for a projection-kind job. */
  result_count: number | null;
  requested_by: string | null;
  requested_at: Generated<Date>;
  started_at: Date | null;
  heartbeat_at: Date | null;
  finished_at: Date | null;
  active_key: string | null;
}

/** One durable record per facility import (FAC-P1-03). Also the job row a background import is
 *  claimed from in A2b. ⛔ `active_key` holds `national_system` while a run is active and is NULL
 *  once terminal — see migration 080 for why it is a plain, not partial, unique index, and why this
 *  deliberately does NOT copy `facility_jobs`' coalesce-on-kind identity. */
export interface FacilityImportRunsTable {
  id: string;
  national_system: string;
  source_format: string;
  blob_key: string | null;
  file_hash: string;
  byte_size: number;
  release_version: string | null;
  release_published_at: Date | null;
  declared_row_count: number | null;
  declared_deletion_count: number | null;
  status: string;
  phase: string | null;
  processed: Generated<number>;
  total: number | null;
  /** ⛔ The conflict watermark. `timestamptz` — the driver returns a `Date`. Never compare as a
   *  string; see `facility-job-store.ts`, which normalises every read through `new Date(...)`. */
  previewed_at: Date | null;
  summary: unknown;
  result_blob_key: string | null;
  options: unknown;
  error: string | null;
  cancel_requested: Generated<boolean>;
  requested_by: string | null;
  created_at: Generated<Date>;
  started_at: Date | null;
  finished_at: Date | null;
  active_key: string | null;
}

/** Pre-existing violations of "one active SAME-AS resolution per observed facility key", recorded by
 *  migration 078 when it closed that invariant at the database, for an operator to settle.
 *
 *  `kind: 'duplicate'` — a set of active SAME-AS mappings on one observed key naming DIFFERENT
 *  facilities. Every member was deactivated (the migration refuses to pick a winner), so the observed
 *  string now falls back to the raw performer text until someone chooses.
 *  `kind: 'unsupported_map_type'` — one mapping whose `map_type` is not `SAME-AS`. It was left exactly
 *  as it was; the resolver already refuses to resolve through it, and this row only explains why. */
export interface FacilityMappingConflictsTable {
  id: Generated<number>;
  from_system: string;
  from_code: string;
  kind: string;
  /** Every mapping id in the recorded set, oldest first. */
  mapping_ids: JSONColumnType<string[]>;
  /** Shape depends on `kind`: an array of `{ id, toCode, createdAt }` for 'duplicate', a single
   *  `{ mapType, toCode }` for 'unsupported_map_type'. */
  detail: JSONColumnType<Record<string, unknown> | unknown[]> | null;
  detected_at: Generated<Date>;
  /** Set when an operator settles the set; NULL while it still needs review. */
  resolved_at: Date | null;
}

export interface TerminologyConceptsTable {
  system: string;
  code: string;
  display: string | null;
  status: string | null;
  properties: JSONColumnType<Record<string, unknown>> | null;
}

export interface TerminologySystemsTable {
  url: string;
  version: string | null;
  kind: string;
  resource_id: string;
  // Sync S3: bump-once-per-import bulk change signal. `bigint DEFAULT 0` reads back as a string on
  // real PG (number under pg-mem); Generated<> keeps it optional on insert so saveSystem (which does
  // not set it) still typechecks. The mark* helpers set it explicitly and Number()-coerce on read.
  generation: Generated<number | string>;
  managed_origin: string | null;
}

export interface ConceptMapElementsTable {
  map_url: string;
  source_system: string;
  source_code: string;
  target_system: string;
  target_code: string;
  equivalence: string | null;
}

// Sync S3: per-concept-map generation registry (concept_map_elements has no PK/metadata row of its
// own, so the bulk change signal for maps lives here, keyed by map_url). Mirrors the terminology_systems
// generation/managed_origin columns.
export interface ConceptMapStateTable {
  map_url: string;
  generation: Generated<number | string>;
  managed_origin: string | null;
}

export interface PublishersTable {
  id: string;
  name: string;
  role: string; // 'local' | 'standard' | 'external'
  icon: string | null;
  match_prefixes: JSONColumnType<string[]>;
  seeded: Generated<boolean>;
  sort_order: Generated<number>;
  managed_origin: string | null;
}

export interface CodingSystemsTable {
  id: string;
  system_code: string;
  system_name: string;
  url: string | null;
  system_version: string | null;
  description: string | null;
  active: Generated<boolean>;
  publisher_id: string | null;
  seeded: Generated<boolean>;
  managed_origin: string | null;
  /** Marks a row as a facility register (`FACILITY_REGISTER_KIND` in migration 081) or other kind of
   *  source. A REAL COLUMN, deliberately — never a URL-prefix convention. */
  kind: string | null;
  jurisdiction: string | null;
  contact: string | null;
  /** Where the row came from: core, ingest, import or pack (migration 109). Null on older rows. */
  origin: string | null;
  /** The pack id when origin is 'pack'. */
  origin_ref: string | null;
}

export interface TermMappingsTable {
  id: string;
  from_system: string;
  from_code: string;
  to_system: string;
  to_code: string;
  to_display: string | null;
  map_type: string;
  relationship: string | null;
  owner: string | null;
  is_active: Generated<boolean>;
  created_at: Generated<Date>;
  updated_at: Generated<Date>;
  managed_origin: string | null;
}

export interface ValueSetsTable {
  id: string;
  url: string;
  version: string | null;
  name: string | null;
  title: string | null;
  status: Generated<string>;
  experimental: Generated<boolean>;
  description: string | null;
  compose: JSONColumnType<Record<string, unknown>>;
  source_json: JSONColumnType<Record<string, unknown>> | null;
  immutable: Generated<boolean>;
  category: string | null;
  publisher_id: string | null;
  expanded_at: Date | null;
  created_at: Generated<Date>;
  updated_at: Generated<Date>;
}

export interface ValuesetExpansionsTable {
  value_set_id: string;
  system_url: string;
  code: string;
  display: string | null;
  inactive: Generated<boolean>;
}

export interface OntologyDistributionsTable {
  coding_system_id: string;
  ontology_type: string;
  source_path: string;
  index_status: string;
  index_error: string | null;
  node_count: number | null;
  edge_count: number | null;
  manifest: unknown | null;
  built_at: string | null;
  updated_at: string;
}

export interface OntologyNodesTable {
  coding_system_id: string;
  code: string;
  display: string;
  kind: string | null;
  extra: unknown | null;
}

export interface OntologyEdgesTable {
  coding_system_id: string;
  parent_code: string;
  child_code: string;
  seq: number;
  label: string | null;
}

export interface OntologyPanelMembersTable {
  coding_system_id: string;
  panel_loinc: string;
  member_loinc: string;
  member_name: string;
  display_name: string;
  sequence: number;
  required: boolean;
}

export interface OntologyAnswerOptionsTable {
  coding_system_id: string;
  loinc: string;
  seq: number;
  value: string;
  label: string;
}

export interface OntologySpecimenMapTable {
  coding_system_id: string;
  loinc: string;
  snomed_code: string;
  equivalence: string;
}

export interface Dhis2OrgUnitMapTable {
  facility_id: string;
  orgunit_id: string;
  orgunit_name: string | null;
}

export interface Dhis2MappingsTable {
  id: string;
  name: string;
  definition: JSONColumnType<Record<string, unknown>>;
  created_at: Generated<Date>;
  updated_at: Generated<Date>;
}

export interface Dhis2SchedulesTable {
  id: string;
  mapping_id: string;
  mode: string;
  period_type: string;
  event_driven: Generated<boolean>;
  enabled: Generated<boolean>;
  last_run_at: Date | null;
  next_due_at: Date | null;
  created_at: Generated<Date>;
  updated_at: Generated<Date>;
}

export interface Dhis2MetadataCacheTable {
  id: string;
  metadata: JSONColumnType<import('@openldr/ports').TargetMetadata>;
  pulled_at: Generated<Date>;
}

export interface FormDefinitionsTable {
  id: string;
  name: string;
  version_label: string | null;
  fhir_resource_type: string | null;
  fhir_version: string | null;
  fhir_profile_url: string | null;
  facility_id: string | null;
  status: string;
  active: boolean;
  schema: unknown;
  target_pages: unknown | null;
  managed_origin: string | null;
  created_at: string;
  updated_at: string;
}

export interface StarterPacksTable {
  id: string;
  resource_type: string;
  name: string;
  version: string;
  seeded: Generated<boolean>;
  created_at: Generated<Date>;
  updated_at: Generated<Date>;
}

export interface StarterPackEntriesTable {
  pack_id: string;
  ord: number;
  fhir_path: string | null;
  label: string;
  api_property: Generated<string | null>;
  field_type: Generated<string | null>;
  fhir_value_field: Generated<string | null>;
  required: Generated<boolean>;
  locked: Generated<boolean>;
  default_on: Generated<boolean>;
  discriminator: Generated<unknown | null>;
  bound_value_set: Generated<string | null>;
  reference_target: Generated<string | null>;
  reference_multiple: Generated<boolean>;
  rationale: string;
}

export interface UserProfilesTable {
  user_id: string;
  form_schema_id: string | null;
  form_version: number | null;
  extras: unknown;
  updated_at: Date;
}

export interface ReportRunsTable {
  id: string;
  report_id: string;
  report_name: string;
  format: string;
  params: JSONColumnType<Record<string, unknown>>;
  row_count: number | null;
  user_id: string | null;
  user_name: string | null;
  created_at: Generated<Date>;
}

export interface ReportSchedulesTable {
  id: string;
  report_id: string;
  params: JSONColumnType<Record<string, unknown>>;
  frequency: string;
  day_of_week: number | null;
  day_of_month: number | null;
  output_format: string;
  enabled: Generated<boolean>;
  last_run_at: Date | null;
  next_due_at: Date | null;
  created_by: string | null;
  created_at: Generated<Date>;
  updated_at: Generated<Date>;
  /** Local hour 0 to 23 in `timezone` (migration 152). */
  run_hour: Generated<number>;
  /** IANA zone name (migration 152). */
  timezone: Generated<string>;
}

export interface ReportScheduleRunsTable {
  id: string;
  schedule_id: string;
  report_id: string;
  report_name: string;
  run_at: Generated<Date>;
  period_start: Date | null;
  period_end: Date | null;
  output_format: string;
  object_key: string | null;
  byte_size: number | null;
  row_count: number | null;
  status: string;
  error_message: string | null;
  created_at: Generated<Date>;
  /** The due time a scheduled run claimed; NULL for a manual run (migration 152). */
  due_at: Date | null;
  attempt_token: string | null;
  lease_until: Date | null;
  /** Report parameters the run was claimed with (migration 152). */
  params: JSONColumnType<Record<string, unknown>> | null;
  /** How many times recovery took the run over (migration 152). */
  takeovers: Generated<number>;
}

export interface FormVersionsTable {
  id: string;
  form_id: string;
  version: number;
  version_label: string | null;
  name: string;
  fhir_resource_type: string | null;
  fhir_version: string | null;
  fhir_profile_url: string | null;
  facility_id: string | null;
  schema: JSONColumnType<Record<string, unknown>>;
  target_pages: JSONColumnType<string[]> | null;
  questionnaire: JSONColumnType<Record<string, unknown>>;
  published_at: Generated<Date>;
  published_by: string | null;
}

export interface MarketplacePublishersTable {
  publisher_id: string;
  key_fingerprint: string;
  publisher_name: Generated<string>;
  pinned_at: Generated<Date>;
  approved_by: string | null;
}

export interface MarketplaceInstallsTable {
  artifact_id: string;
  version: string;
  kind: string;
  target_form_id: string | null;
  payload_sha256: string;
  publisher_name: string | null;
  source_ref: string | null;
  installed_by: string | null;
  status: Generated<'installed' | 'failed'>;
  failed_step: number | null;
  error: string | null;
  installed_at: Generated<Date>;
  updated_at: Generated<Date>;
}

export interface WorkflowsTable {
  id: string;
  name: string;
  description: string | null;
  definition: JSONColumnType<{ nodes: unknown[]; edges: unknown[] }>;
  enabled: Generated<boolean>;
  created_by: string | null;
  created_at: Generated<Date>;
  updated_at: Generated<Date>;
  /** Raised by every update. A save writes only if the version it read is still stored. */
  version: Generated<number>;
}

export interface JobInterruptionsTable {
  id: string;
  job_kind: string;
  job_id: string;
  phase: string | null;
  at: Date;
  cause: string;
  resumed_at: Date | null;
  resumed_by: string | null;
  continued_as: string | null;
  created_at: Generated<Date>;
}

export interface WorkflowWebhookReceiptsTable {
  id: string;
  workflow_id: string;
  event_id: string;
  run_id: string;
  idempotency_key: string | null;
  input_digest: string;
  definition_digest: string;
  input: JSONColumnType<object | null>;
  files: JSONColumnType<Record<string, unknown>>;
  status: Generated<string>;
  claim_token: string | null;
  created_at: Generated<Date>;
  started_at: Date | null;
  finished_at: Date | null;
  reason: string | null;
  outcome: JSONColumnType<Record<string, unknown>> | null;
}

export interface WorkflowRunsTable {
  id: string;
  workflow_id: string;
  trigger_source: string;
  status: string;
  started_at: Date;
  finished_at: Date;
  result: JSONColumnType<Record<string, unknown>>;
  error: string | null;
  correlation_id: string | null;
}

export interface WorkflowSchedulesTable {
  workflow_id: string;
  node_id: string;
  cron: string;
  tz: string | null;
  enabled: Generated<boolean>;
  next_due_at: Date | null;
}

export interface WorkflowDatasetsTable {
  id: string;
  name: string;
  columns: JSONColumnType<{ key: string; label: string }[]>;
  rows: JSONColumnType<Record<string, unknown>[]>;
  row_count: Generated<number>;
  workflow_id: string | null;
  published_table: string | null;
  created_at: Generated<Date>;
  updated_at: Generated<Date>;
}

/** A dataset a content pack defines (migration 131), or one a saved query owns (migration 150). Its
 *  built table is `dataset.<name>` in the warehouse. Exactly one of `owner_pack` and
 *  `source_query_id` is set. */
export interface WarehouseDatasetsTable {
  name: string;
  owner_pack: string | null;
  source_query_id: string | null;
  /** Set while a delete drops the table (migration 150). */
  deleting: Generated<boolean>;
  sql: string;
  indexes: JSONColumnType<string[][]>;
  position: number;
  built_at_seq: number | null;
  built_at: Date | null;
  build_ms: number | null;
  row_count: number | null;
  last_error: string | null;
  /** The newest change number when the last build failed (migration 132). Null once a build works. */
  failed_at_seq: number | null;
  created_at: Generated<Date>;
  updated_at: Generated<Date>;
}

export interface CustomQueriesTable {
  id: string;
  name: string;
  connector_id: string;
  sql: string;
  params: unknown; // JSON: CustomQueryParam[]
  /** custom_query_groups.id, or null for no group. Local to this install, never synced. */
  group_id: string | null;
  created_at: Generated<Date>;
  updated_at: Generated<Date>;
}

/** Per-user studio preferences (migration 113). `prefs` is read through parseStoredPreferences. */
export interface UserPreferencesTable {
  user_id: string;
  prefs: unknown;
  updated_at: Generated<Date>;
}

/** Named studio layouts (migration 114). `pages` is a JSON array of studio paths. */
export interface LayoutPresetsTable {
  id: string;
  name: string;
  start_page: string | null;
  pages: unknown;
  updated_at: Generated<Date>;
  updated_by: string | null;
}

/** The default layout of a role (migration 114). At most one per role. */
export interface RoleLayoutDefaultsTable {
  role_id: string;
  layout_id: string;
}

export interface CustomQueryGroupsTable {
  id: string;
  name: string;
  created_at: Generated<Date>;
}

export interface ConnectorsTable {
  id: string;
  name: string;
  plugin_id: string | null;
  type: string | null;
  kind: string;
  config_encrypted: string;
  allowed_host: string | null;
  enabled: Generated<boolean>;
  created_at: Generated<Date>;
  updated_at: Generated<Date>;
}

export interface RegistriesTable {
  id: string;
  name: string;
  kind: string; // 'local' | 'http'
  location: string;
  enabled: Generated<boolean>;
  created_at: Generated<Date>;
  updated_at: Generated<Date>;
}

export interface PluginDataTable {
  plugin_id: string;
  collection: string;
  key: string;
  doc: JSONColumnType<Record<string, unknown>>;
  updated_at: Generated<Date>;
}

/** Rows copied from a source database. One row per source row (migration 118). */
export interface ImportCopyRowsTable {
  copy_id: string;
  set_name: string;
  detail_name: string;
  key: string;
  seq: number;
  row: JSONColumnType<Record<string, unknown>>;
  read_at: Generated<Date>;
}

/** A request a check run held back or could not decode (migration 119). */
export interface ImportCheckHeldTable {
  copy_id: string;
  key: string;
  run_id: string;
  reason: string;
  label: string | null;
  laboratory: string | null;
  error: string | null;
  findings: ColumnType<unknown, string, string>;
  check: ColumnType<unknown, string, string>;
  held_at: Generated<Date>;
  /** The values as read of the fields a plugin lets a person correct (migration 124). */
  fields: ColumnType<unknown, string | null | undefined, string | null>;
  /** The check pass that held the request (migration 124). */
  pass: ColumnType<string | null, string | null | undefined, string | null>;
}

export interface DashboardAccessTable {
  dashboard_id: string;
  role_id: string;
}

/** A user's data limit, by role subject (migration 127). */
export interface UserDataScopesTable {
  subject: string;
  limited: Generated<boolean>;
  updated_at: Generated<Date>;
}

/** One facility, district or region of a user's data limit (migration 127). */
export interface UserDataScopeItemsTable {
  subject: string;
  kind: string;
  region: Generated<string>;
  value: string;
}

export interface FormAccessTable {
  form_id: string;
  role_id: string;
  mode: string;
}

/** The finding codes of a held request (demo.4 item 10). */
export interface ImportCheckHeldCodesTable {
  copy_id: string;
  key: string;
  code: string;
}

export interface ImportCheckCorrectionsTable {
  copy_id: string;
  key: string;
  field: string;
  value: string | null;
  original: string | null;
  reason: string;
  corrected_by: string;
  corrected_at: ColumnType<Date, Date | undefined, Date>;
}

export interface AppSettingsTable {
  key: string;
  value: string;
  updated_at: Generated<Date>;
  updated_by: string | null;
}

/** Ledger of capability keys that have ever existed in the catalog (migration 067).
 *  Read by RoleStore.seedSystemRoles() to decide whether a preset capability is brand-new
 *  (safe to grant once) or has already had its one free grant (a later absence is a revoke). */
export interface CapabilityIntroductionsTable {
  capability: string;
  introduced_at: Generated<Date>;
}

/** Which plugin owns each permission group (migration 142). A row is never deleted. */
export interface PluginPermissionGroupsTable {
  group: string;
  plugin_id: string;
  /** The verified publisher key fingerprint of the claiming install, or null when it was unsigned. */
  publisher: string | null;
  claimed_at: Generated<Date>;
}

export interface ReportDesignsTable {
  id: string;
  name: string;
  paper: Generated<string>;
  orientation: Generated<string>;
  pages: unknown;
  parameters: unknown;
  margins: unknown | null;
  page_numbers: boolean | null;
  status: Generated<string>;
  created_at: Generated<Date>;
  updated_at: Generated<Date>;
}

export interface ReportDesignVersionsTable {
  id: string;
  design_id: string;
  version: number;
  name: string;
  paper: Generated<string>;
  orientation: Generated<string>;
  pages: unknown;
  parameters: unknown;
  margins: unknown | null;
  page_numbers: boolean | null;
  published_at: Generated<Date>;
  published_by: string | null;
}

export interface ReportsTable {
  id: string;
  name: string;
  description: string;
  category: string;
  design_id: string;
  primary_query_id: string;
  summary_metrics: unknown | null;
  chart: unknown | null;
  param_options: unknown | null;
  status: string;
  managed_origin: string | null;
  created_at: Generated<Date>;
  updated_at: Generated<Date>;
}

// Distributed sync S4d: central-side registry of enrolled labs (one row per site). Never stores the
// client secret — the secret is minted once and returned, never persisted. `status` is 'active'|'revoked'.
export interface SyncSitesTable {
  site_id: string;
  name: string | null;
  client_id: string;
  enrolled_at: Generated<Date>;
  enrolled_by: string | null;
  status: Generated<string>;
  // Sync S5: the site's ed25519 SPKI DER public key (hex) — central verifies the lab's push
  // bundles with it. The site's PRIVATE key is never persisted centrally.
  signing_public_key: string | null;
}

// Workflow secret store (SEC-06): encrypted at-rest store for secrets extracted from workflow
// definitions. `sealed_value` is the AES-256-GCM blob (never plaintext); rows are grouped by
// `workflow_id` for GC / cascade-delete.
export interface WorkflowSecretsTable {
  id: string;
  workflow_id: string;
  sealed_value: string;
  created_at: Generated<Date>;
}

// Terminology distribution ingest jobs: background jobs that stream a blob upload
// (loaded via Task 1's streaming blob methods) into a coding system's concepts.
// At most one active (queued|running) job per system_type is enforced by a unique
// index on `active_key` in the migration, plus a store-level `hasActive` guard in `enqueue`.
export interface TerminologyIngestJobsTable {
  id: string;
  system_type: string;
  coding_system_id: string;
  blob_key: string;
  version: string | null;
  status: string;
  phase: string | null;
  processed: Generated<string>; // bigint → string on read
  total: string | null;
  error: string | null;
  created_by: string | null;
  created_at: Generated<Date>;
  started_at: Date | null;
  heartbeat_at: Date | null;
  finished_at: Date | null;
  // Mirrors `system_type` while the job is queued|running, NULL once finished; backs the
  // "one active job per system" unique index. See the 061 migration for why.
  active_key: string | null;
}

export interface ProjectionRetriesTable {
  resource_type: string;
  resource_id: string;
  attempts: number;
  next_attempt_at: Date;
}

// Test catalog S1 (migration 104): this install's own settings for a catalog test. Sync never writes it.
export interface TestCatalogLabSettingsTable {
  code: string;
  enabled: Generated<boolean>;
  // jsonb: a list of { system, code } specimen codings, or null for "use the catalog's own list".
  specimen_types: unknown | null;
  local_display: string | null;
  // Migration 137: a code from the lab's own section list (urn:openldr:cs:lab-section), or null.
  section: string | null;
  // Migration 137: whether results of this test need review. True unless the lab says otherwise.
  needs_review: Generated<boolean>;
  updated_at: Generated<Date>;
}

/** One saved form submission (migration 136). `facility_id` is the facility register's row id.
 *  `entry_key` is the requisition number. `saved` holds the ids of the records the save made. */
export interface FormEntriesTable {
  id: string;
  form_id: string;
  facility_id: string | null;
  facility_code: string | null;
  facility_name: string | null;
  entry_key: string | null;
  /** `value` is true or false for a yes/no answer. Entries saved before hold the text "true" or "false". */
  summary: JSONColumnType<{ label: string; value: string | boolean }[]>;
  entered_by: string;
  entered_by_name: string;
  entered_at: Generated<Date>;
  status: Generated<string>;
  status_by: string | null;
  status_at: Date | null;
  status_reason: string | null;
  saved: JSONColumnType<{ responseId: string | null; resources: { resourceType: string; id: string }[] }> | null;
}

/** One row per ServiceRequest that has a requisition number (migration 139). `requisition` is the
 *  trimmed number, `facility` the requesting facility's code, or null. */
export interface LabRequisitionsTable {
  service_request_id: string;
  requisition: string;
  facility: string | null;
  updated_at: Generated<Date>;
}

export interface InternalSchema {
  auth_issuer_binding: { id: number; issuer: string };
  'fhir.projection_retries': ProjectionRetriesTable;
  'fhir.fhir_resources': FhirResourcesTable;
  'fhir.fhir_current': FhirCurrentTable;
  issued_report_editions: {
    plugin_id: string;
    edition_id: string;
    content_hash: string;
    report_id: string;
    versions: JSONColumnType<Array<{ resourceType: string; id: string; version: number }>>;
  };
  'fhir.resource_history': ResourceHistoryTable;
  'fhir.change_log': ChangeLogTable;
  'fhir.change_cursors': ChangeCursorsTable;
  reference_change_log: ReferenceChangeLogTable;
  sync_amendments: SyncAmendmentsTable;
  sync_quarantine: SyncQuarantineTable;
  sync_divergences: SyncDivergencesTable;
  sync_site_cursors: SyncSiteCursorsTable;
  sync_site_reports: SyncSiteReportsTable;
  site_plans: SitePlansTable;
  site_plan_results: SitePlanResultsTable;
  received_plan: ReceivedPlanTable;
  site_jobs: SiteJobsTable;
  site_job_secrets: SiteJobSecretsTable;
  received_jobs: ReceivedJobsTable;
  outbox_events: OutboxEventsTable;
  ingest_batches: IngestBatchesTable;
  plugins: PluginsTable;
  audit_events: AuditEventsTable;
  sync_activity: SyncActivityTable;
  notification_reads: NotificationReadsTable;
  notification_prefs: NotificationPrefsTable;
  users: UsersTable;
  local_credentials: LocalCredentialsTable;
  auth_sessions: AuthSessionsTable;
  auth_signing_keys: AuthSigningKeysTable;
  auth_setup_code: AuthSetupCodeTable;
  access_keys: AccessKeysTable;
  account_access_blocks: { subject: string };
  /** Pairs of patients marked "not duplicates" (migration 111). patient_a < patient_b. */
  patient_duplicate_dismissals: {
    patient_a: string; patient_b: string; reason: string | null; dismissed_by: string; dismissed_at: Generated<Date>;
  };
  terminology_concepts: TerminologyConceptsTable;
  terminology_systems: TerminologySystemsTable;
  test_catalog_lab_settings: TestCatalogLabSettingsTable;
  concept_map_elements: ConceptMapElementsTable;
  concept_map_state: ConceptMapStateTable;
  publishers: PublishersTable;
  coding_systems: CodingSystemsTable;
  term_mappings: TermMappingsTable;
  value_sets: ValueSetsTable;
  valueset_expansions: ValuesetExpansionsTable;
  ontology_distributions: OntologyDistributionsTable;
  ontology_nodes: OntologyNodesTable;
  ontology_edges: OntologyEdgesTable;
  ontology_panel_members: OntologyPanelMembersTable;
  ontology_answer_options: OntologyAnswerOptionsTable;
  ontology_specimen_map: OntologySpecimenMapTable;
  dhis2_orgunit_map: Dhis2OrgUnitMapTable;
  dhis2_mappings: Dhis2MappingsTable;
  dhis2_schedules: Dhis2SchedulesTable;
  dhis2_metadata_cache: Dhis2MetadataCacheTable;
  dashboards: DashboardsTable;
  column_exposure_policy: ColumnExposurePolicyTable;
  facility_registry: FacilityRegistryTable;
  facility_concept_projection: FacilityConceptProjectionTable;
  facility_mapping_conflicts: FacilityMappingConflictsTable;
  facility_jobs: FacilityJobsTable;
  facility_import_runs: FacilityImportRunsTable;
  form_definitions: FormDefinitionsTable;
  form_versions: FormVersionsTable;
  starter_packs: StarterPacksTable;
  starter_pack_entries: StarterPackEntriesTable;
  user_profiles: UserProfilesTable;
  marketplace_publishers: MarketplacePublishersTable;
  marketplace_installs: MarketplaceInstallsTable;
  report_runs: ReportRunsTable;
  report_schedules: ReportSchedulesTable;
  report_schedule_runs: ReportScheduleRunsTable;
  workflows: WorkflowsTable;
  workflow_webhook_paths: { workflow_id: string; path: string };
  /** One row per webhook path an ENABLED workflow uses. The path is the key, so two cannot both hold it. */
  workflow_webhook_claims: { path: string; workflow_id: string };
  workflow_runs: WorkflowRunsTable;
  workflow_webhook_receipts: WorkflowWebhookReceiptsTable;
  job_interruptions: JobInterruptionsTable;
  workflow_schedules: WorkflowSchedulesTable;
  workflow_datasets: WorkflowDatasetsTable;
  warehouse_datasets: WarehouseDatasetsTable;
  /** Groups of the Query page's Connectors and Datasets branches (migration 133). */
  explorer_groups: { kind: string; name: string; created_at: Generated<Date> };
  explorer_group_items: { kind: string; item_id: string; group_name: string | null; updated_at: Generated<Date> };
  custom_queries: CustomQueriesTable;
  custom_query_groups: CustomQueryGroupsTable;
  /** Which saved queries a content pack put here (migration 151). */
  custom_query_packs: { query_id: string; pack_id: string; created_at: Generated<Date> };
  user_preferences: UserPreferencesTable;
  layout_presets: LayoutPresetsTable;
  role_layout_defaults: RoleLayoutDefaultsTable;
  /** Which content pack made which role, layout or form (migration 135). */
  content_pack_items: { pack_id: string; kind: string; key: string; item_id: string };
  /** One row per saved form submission (migration 136). */
  form_entries: FormEntriesTable;
  /** Finds a ServiceRequest by its requisition number (migration 139). */
  lab_requisitions: LabRequisitionsTable;
  connectors: ConnectorsTable;
  registries: RegistriesTable;
  plugin_data: PluginDataTable;
  import_copy_rows: ImportCopyRowsTable;
  import_check_held: ImportCheckHeldTable;
  import_check_corrections: ImportCheckCorrectionsTable;
  import_check_held_codes: ImportCheckHeldCodesTable;
  form_access: FormAccessTable;
  dashboard_access: DashboardAccessTable;
  user_data_scopes: UserDataScopesTable;
  user_data_scope_items: UserDataScopeItemsTable;
  app_settings: AppSettingsTable;
  report_designs: ReportDesignsTable;
  report_design_versions: ReportDesignVersionsTable;
  reports: ReportsTable;
  sync_sites: SyncSitesTable;
  workflow_secrets: WorkflowSecretsTable;
  terminology_ingest_jobs: TerminologyIngestJobsTable;
  roles: RolesTable;
  role_capabilities: RoleCapabilitiesTable;
  capability_introductions: CapabilityIntroductionsTable;
  plugin_permission_groups: PluginPermissionGroupsTable;
  user_roles: UserRolesTable;
}
