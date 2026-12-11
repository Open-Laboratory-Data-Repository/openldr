export * from './table-query-sql';
export * from './provenance';
export * from './schema/internal';
export * from './schema/external';
export * from './engine';
export * from './migrations/internal/index';
export * from './migrations/external/index';
export * from './migrator';
export * from './internal-db';
export * from './fhir-store';
export * from './batch-upsert';
export * from './relational-writer';
export * from './relational';
export * from './persist';
export * from './export-data';
export * from './terminology-store';
export * from './terminology-admin-store';
export * from './ontology-store';
export * from './value-set-expander';
export { fhirValueSetCatalogToInputs, fhirValueSetToInput, isFhirValueSetCatalog, valueSetToFhirResource } from './fhir-value-set';
export type { FhirValueSetCatalogInput, FhirValueSetInput, ValueSetCore, ValueSetStatus } from './fhir-value-set';
export { BUNDLED_TERMINOLOGY, readBundledTerminology } from './bundled-terminology';
export * from './resolve-publisher';
export * from './seed-publishers';
export * from './report-run-store';
export * from './report-store';
export * from './sync-site-store';
export * from './sync-quarantine-store';
export * from './sync-divergence-store';
export * from './sync-activity-store';
export * from './sync-site-cursor-store';
export * from './sync-site-report-store';
export * from './site-plan-store';
export * from './received-plan-store';
export * from './site-job-store';
export * from './received-job-store';
export * from './divergence-hash';
export * from './marketplace-install-store';
export * from './connector-store';
export * from './workflow-secret-store';
export * from './custom-query-store';
export * from './custom-query-origin-store';
export * from './custom-query-group-store';
export * from './registry-store';
export * from './plugin-data-store';
export {
  createPluginSchemas, PluginShapeError, pluginSchemaName, columnDefault, indexName,
  SHAPES_TABLE, FACILITY_POLICY, FACILITIES_SETTING,
  type PluginSchemas, type ShapePlan, type PluginShapeErrorReason,
} from './plugin-schema';
export * from './plugin-data-requests';
export * from './import-copy-store';
export * from './import-check-held-store';
export * from './import-check-correction-store';
export * from './form-access-store';
export * from './dashboard-access-store';
export * from './user-data-scope-store';
export * from './app-settings-store';
export * from './exclusive';
export * from './reference-change-log';
export * from './terminology-sync';
export * from './reference-capture';
export * from './reference-apply';
export {
  createReportScheduleStore,
  type ScheduleFrequency,
  type ScheduleOutputFormat,
  type ScheduleRecord as ReportScheduleRecord,
  type NewSchedule as NewReportSchedule,
  type SchedulePatch as ReportSchedulePatch,
  type ScheduleRunRecord,
  type NewScheduleRun,
  type NewRunningRun as NewRunningReportRun,
  type RunResult as ReportRunResult,
  type RunLease as ReportRunLease,
  type ExpiredRun as ExpiredReportRun,
  type ReportScheduleStore,
} from './report-schedule-store';
export * from './projection';
export * from './terminology-ingest-job-store';
export { createFacilityJobStore } from './facility-job-store';
export { createJobInterruptionStore } from './job-interruption-store';
export type { JobKind, InterruptionCause, JobInterruption, JobInterruptionStore } from './job-interruption-store';
export type { FacilityJob, FacilityJobKind, FacilityJobStatus, FacilityJobStore } from './facility-job-store';
export { createFacilityImportRunStore, type FacilityImportRun, type FacilityImportRunStore } from './facility-import-run-store';
export { createFacilityRegisterSourceStore, resolveFacilityRegisterForImport } from './facility-register-sources';
export type { FacilityRegisterSource, FacilityRegisterSourceStore, FacilityRegisterImportGate } from './facility-register-sources';
// `FacilityImportRunStatus` comes from HERE, not from the store — the store re-exports this same
// type. Exporting it from both places would be a duplicate export, which is the compiler telling
// the truth: there is one definition of the lifecycle and this module owns it.
export {
  ALL_RUN_STATES, TERMINAL_RUN_STATES, SUPERSEDABLE_RUN_STATES, RUNNING_RUN_STATES, isApplicable,
  VALIDATE_PHASE, APPLY_PHASE,
  type FacilityImportRunStatus,
} from './facility-import-run-states';
export { createRoleStore } from './role-store';
export { createLocalAuthStore } from './local-auth-store';
export { createAccessKeyStore, type AccessKeyStore, type AccessKeyRecord } from './access-key-store';
export type { RoleStore, RoleRecord, CreateRoleInput, UpdateRoleInput, CapabilityReconciliation, CapabilityDiagnosis } from './role-store';
export * from './reference-search';
export { createFacilityRegistryStore, FACILITY_ADMIN_LEVELS, DEFAULT_LIST_LIMIT, FACILITY_HEALTH_VALUES, toRow as facilityRecordToRow, toRecord as facilityRowToRecord } from './facility-registry-store';
export type {
  FacilityRecord,
  FacilityListOptions,
  FacilityRegistryStore,
  FacilityAdminLevel,
  FacilityAdminValueCount,
  // Task 3: reachable from `@openldr/db` so `GET /api/facilities`'s health whitelist (and any
  // future caller) can type against the store's own union instead of restating the three literals.
  // `FacilityListRow` is deliberately NOT re-exported here — nothing in this task's route handler
  // names it (the handler destructures `{ rows, total }` and lets it infer), so exporting it now
  // would be speculative; add it when an actual caller (e.g. the studio client) needs it.
  FacilityHealth,
  FacilityPatch,
  FacilityPatchable,
} from './facility-registry-store';
export { splitFacilityAnswers, CORE_FACILITY_KEYS } from './facility-answers';
export type { AnswerField, FacilityAnswerSplit } from './facility-answers';
export { DEFAULT_OBSERVED_FACILITY_SYSTEM, FACILITY_REGISTRY_SYSTEM, FACILITY_REGISTRY_SYSTEM_CODE, FACILITY_REGISTRY_SYSTEM_NAME, observedFacilityConceptRow, registryConceptRows, registryPreferredCode, registryRowIdsWithSupersededIdConcept, facilityMapId, observedSystemForFeed } from './facility-observed';
export type { ObservedFacilityInput, ObservedFacilityProperties, ConceptRowInput, RegistryRowForConcept } from './facility-observed';
export { testMapId } from './test-map';
export type { TestMapLevel } from './test-map';
// Re-exported (not reachable via `export * from './migrations/internal/index'` above — that module
// only exports the aggregated `internalMigrations` map, not individual migrations' constants) so
// @openldr/forms can pin migration 071's frozen NEW_FIELDS snapshot against the CURRENT shipped
// sample. packages/db must not depend on @openldr/forms (forms already depends on db), so the
// comparison has to run from the forms side — see packages/forms/src/samples/forms.test.ts.
export { NEW_FIELDS_SNAPSHOT as FACILITY_FORM_MIGRATION_NEW_FIELDS } from './migrations/internal/071_facility_form_target';
// Same reasoning as the 071 re-export above. Repointed from 072 to 073: migration 073's
// BOUND_FIELDS_SNAPSHOT is now the frozen snapshot of the country/admin-chain-bound Facility fields
// it writes into already-migrated installs (072's own snapshot is still reachable directly from
// './migrations/internal/072_facility_level_status_valuesets' — e.g. 073's own test file imports it
// as PREV_BOUND_FIELDS_SNAPSHOT — this re-export just tracks whichever migration is CURRENT), and
// packages/forms/src/samples/forms.test.ts pins the CURRENT sample against it from the forms side.
// Repointed from 089 to 100: 100 is now the migration that writes the CURRENT Facility shape (089's,
// with a value field on the code). 089's PREV snapshots below stay on 089, whose guard test uses them.
export { FACILITY_BOUND_FIELDS_SNAPSHOT as FACILITY_FORM_MIGRATION_BOUND_FIELDS } from './migrations/internal/100_sample_form_slots';
export { FACILITY_PREV_FIELDS_SNAPSHOT as FACILITY_FORM_MIGRATION_PREV_SLOTLESS } from './migrations/internal/100_sample_form_slots';
export { PATIENT_BOUND_FIELDS_SNAPSHOT as PATIENT_FORM_MIGRATION_BOUND_FIELDS } from './migrations/internal/100_sample_form_slots';
export { PATIENT_PREV_FIELDS_SNAPSHOT as PATIENT_FORM_MIGRATION_PREV_FIELDS } from './migrations/internal/100_sample_form_slots';
export { USERS_BOUND_FIELDS_SNAPSHOT as USERS_FORM_MIGRATION_BOUND_FIELDS } from './migrations/internal/101_users_form_slots';
export { USERS_PREV_FIELDS_SNAPSHOT as USERS_FORM_MIGRATION_PREV_FIELDS } from './migrations/internal/101_users_form_slots';
export { USERS_PREV_CANONICALISED_SNAPSHOT as USERS_FORM_MIGRATION_PREV_CANONICALISED } from './migrations/internal/101_users_form_slots';
// Repointed from 102 to 103: 103 writes the CURRENT Lab order shape. 102's PREV stays on 102.
export { LAB_ORDER_BOUND_FIELDS_SNAPSHOT as LAB_ORDER_FORM_MIGRATION_BOUND_FIELDS } from './migrations/internal/103_lab_order_requisition_slot';
export { LAB_ORDER_PREV_FIELDS_SNAPSHOT as LAB_ORDER_FORM_MIGRATION_PREV_REQUISITION } from './migrations/internal/103_lab_order_requisition_slot';
export { LAB_ORDER_PREV_FIELDS_SNAPSHOT as LAB_ORDER_FORM_MIGRATION_PREV_FIELDS } from './migrations/internal/102_lab_order_notes_ward_paths';
export { LAB_ORDER_CATALOG_FIELDS_SNAPSHOT as LAB_ORDER_FORM_MIGRATION_CATALOG_FIELDS } from './migrations/internal/105_lab_order_test_catalog';
export { LAB_ORDER_RESULTS_FIELDS_SNAPSHOT as LAB_ORDER_FORM_MIGRATION_RESULT_FIELDS } from './migrations/internal/106_result_entry';
export { LAB_ORDER_NO_ORDER_SPECIMEN_SNAPSHOT as LAB_ORDER_FORM_MIGRATION_NO_ORDER_SPECIMEN } from './migrations/internal/107_lab_order_drop_specimen';
export { LAB_ORDER_REJECTION_FIELDS_SNAPSHOT as LAB_ORDER_FORM_MIGRATION_ORDER_REJECTION } from './migrations/internal/110_lab_order_rejection';
export { LAB_ORDER_REQUESTER_FIELDS_SNAPSHOT as LAB_ORDER_FORM_MIGRATION_REQUESTER } from './migrations/internal/115_lab_order_requester';
export { LAB_ORDER_ORDERS_ONLY_FIELDS_SNAPSHOT as LAB_ORDER_FORM_MIGRATION_ORDERS_ONLY } from './migrations/internal/138_lab_order_form_orders_only';
export { LAB_ORDER_NO_REJECTION_FIELDS_SNAPSHOT as LAB_ORDER_FORM_MIGRATION_NO_REJECTION } from './migrations/internal/140_lab_rejection';
export { LAB_ORDER_RESULTS_BACK_FIELDS_SNAPSHOT as LAB_ORDER_FORM_MIGRATION_RESULTS_BACK } from './migrations/internal/141_lab_order_form_results_back';
export { PREV_BOUND_FIELDS_SNAPSHOT as FACILITY_FORM_MIGRATION_PREV_BOUND_FIELDS } from './migrations/internal/089_facility_form_canonical_paths';
export { PREV_CANONICALISED_SNAPSHOT as FACILITY_FORM_MIGRATION_PREV_CANONICALISED } from './migrations/internal/089_facility_form_canonical_paths';
// Same reasoning as the two re-exports above: `export * from './migrations/internal/index'` only
// surfaces the aggregated migration map, not a migration's own named constants. These three are the
// one spelling of `facility_registry.register_state`'s codes (migration 081) — a consumer outside
// this package (packages/bootstrap's retirement write, Task 5 of the facility-canonical-identity
// slice) reaches them from here rather than spelling the bare string `'dropped'`.
export {
  FACILITY_REGISTER_STATE_IN_REGISTER, FACILITY_REGISTER_STATE_DROPPED, FACILITY_REGISTER_STATE_NOT_REGISTERED,
} from './migrations/internal/081_facility_source_and_register_state';
export { ISO3166_COUNTRIES } from './iso3166';
export { createWarehouseDatasetStore, type WarehouseDataset, type WarehouseDatasetDef, type WarehouseDatasetStore } from './warehouse-dataset-store';
export { buildWarehouseDataset, dropWarehouseDataset, DATASET_SCHEMA, assertName as assertDatasetName, DatasetSupersededError } from './warehouse-dataset-build';
export { createExplorerGroupStore, EXPLORER_GROUP_KINDS, type ExplorerGroupKind, type ExplorerGroupStore } from './explorer-group-store';
export { createPackItemStore, type PackItem, type PackItemKind, type PackItemStore } from './pack-item-store';
export {
  createFormEntryStore, FormEntryRepeat, type FormEntry, type FormEntryFilter, type FormEntrySaved, type FormEntryStatus,
  type FormEntryStore, type NewFormEntry,
} from './form-entry-store';
export {
  findByRequisition, indexRequisitions, rebuildRequisitions, requisitionRowOf, type RequisitionRow,
} from './lab-requisitions';
export { requesterFacility, requesterPractitionerDisplay, type RequesterFacility } from './relational/requester';
export {
  COLUMN_TYPES, PLUGIN_IDENTIFIER, CE_MANAGED_COLUMNS, MAX_PLUGIN_TABLES, MAX_PLUGIN_COLUMNS, MAX_PLUGIN_INDEXES, MAX_INDEX_COLUMNS,
  columnShapeSchema, tableShapeSchema, tableShapesSchema,
  type ColumnType, type ColumnShape, type TableShape,
} from './plugin-table-shape';
export * from './change-log-site';

export { withAdvisoryLock, withAdvisoryLocks, tryWithAdvisoryLock, queryLockKey, type LockClient } from './advisory-lock';