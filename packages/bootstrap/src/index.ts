import { randomUUID } from 'node:crypto';
import { tmpdir } from 'node:os';
import * as XLSX from 'xlsx';
import pg from 'pg';
import { Kysely, sql } from 'kysely';
import { createAuth, createLocalAuth, LOCAL_ISSUER, type LocalSignIn } from '@openldr/adapter-auth';
import { ontologySystemId } from './ontology-system-id';
import { bindAuthIssuer } from './auth-issuer-binding';
import { createEventBus } from '@openldr/adapter-event-bus';
import { createBlobFromConfig } from './s3-config';
import { requireOidcIssuer, type Config } from '@openldr/config';
import { createLogger, HealthRegistry, open, seal, parseSecretKey, redact, appError, paramFormatMessage, type Logger } from '@openldr/core';
import { codeSystemProjection } from './code-system-projection';
import { createInternalDb, createFhirStore, createRelationalWriter, createWarehouseDatasetStore, createExplorerGroupStore, type ExplorerGroupStore, persistResources, persistRequests, createTerminologyStore, createTerminologyAdminStore, LOCAL_MAP_URL, createOntologyStore, createReportRunStore, createReportScheduleStore, createMarketplaceInstallStore, createRegistryStore, createAppSettingsStore, deriveSystemCode, resolveSeedPublisherId, createProjectionRunner, fetchSafeChangeRows, readCursor as readChangeCursor, advanceCursor as advanceChangeCursor, createReferenceApplier, referenceCapture, markTerminologyChanged, createRoleStore, createPackItemStore, type PackItemStore, createFacilityRegistryStore, createLocalAuthStore, createAccessKeyStore, type AccessKeyStore, type TerminologyAdminStore, type OntologyStore, type FhirStore, type ReportRunStore, type ReportScheduleStore, type AppSettingStore, type RoleStore, type FacilityRegistryStore } from '@openldr/db';
import type { ExternalSchema, InternalSchema, Provenance, SyncActivityStore, TargetEngine, CapabilityReconciliation } from '@openldr/db';
import type { AuthPort, BlobStoragePort, EventingPort, TargetStorePort } from '@openldr/ports';
import { createAuditStore, safeRecord, type AuditStore } from '@openldr/audit';
import { createUserStore, type UserStore, createUserProfileStore, type UserProfileStore } from '@openldr/users';
import { formAccess, type FormAccessCheck } from './form-access';
import { createFormEntriesService, type FormEntriesService } from './form-entries';
import { dashboardAccess, type DashboardAccessCheck } from './dashboard-access';
import { createFormStore, createStarterPackStore, seededStarterPacks, type FormStore, type StarterPackStore } from '@openldr/forms';
import { getEventSource, eventSourceCatalog, toCsv, DESIGNS_REQUIRING_DATA, type ReportResult, type ReportSummary, type ReportParamMeta, type ReportMetricMeta } from '@openldr/reporting';
import { createDashboardStore, getModel, runBuilderQuery, runSqlQuery, validateSelectSql, applyTemplate, resolveValues, collectVettedSqlTemplates, isSqlExecutionAllowed, seedDefaultDashboard, StoredQueryRowLimitError, compileBuilderQuery, formatSql, modelsForClient, joinableTablesForClient, NO_SCOPE_LINK, createColumnPolicyStore, seedColumnExposurePolicy, type DashboardStore, type WidgetQuery, type RunStoredQueryDeps, type SqlDialect, type ClientQueryModel, type ClientJoinableTable, type ColumnPolicyStore, type ColumnPolicy } from '@openldr/dashboards';
import { facilityIdsInScope, readScopeRegistryRows, resolveDataScope } from './data-scope';
import { runReportStoredQuery } from './report-query';
import { createReportDesignStore, renderReportDesignPdf, resolveDesignTables, type ReportDesignStore } from '@openldr/report-designer';
import {
  createWorkflowStore, type WorkflowStore,
  createWorkflowRunStore, type WorkflowRunStore,
  createWorkflowScheduleStore, type WorkflowScheduleStore,
  createSharedWebhookResolver, type SharedWebhookResolver,
  createWorkflowTriggerRunner, type WorkflowTriggerRunner,
  executeWorkflowRun, type WorkflowReceiptService,
  createWorkflowDatasetStore, type WorkflowDatasetStore,
  runWorkflow, WorkflowDefinitionSchema, assertSubWorkflowAllowed, extractTerminalItems,
  guardedFetch, type WorkflowServices,
} from '@openldr/workflows';
import { renderReportPdf } from '@openldr/report-pdf';
import { createWebhookReceiptService } from './workflow-receipts';
import { createDbContext } from './db-context';
import { seedDatabase } from './seed';
import { resetInternalData, clearAuditAndRunHistory } from './danger';
import type { SampleDataDeps } from './sample-data';
import { createReportScheduler, type ReportScheduler } from './report-scheduler';
import { createReportScheduleService, type ReportScheduleService } from './report-schedules';
import { createPluginScheduleApi, createPluginScheduleRunner, type PluginScheduleRunner } from './plugin-schedule';
import { createFormArtifactInstaller, type FormArtifactInstaller } from './form-artifact-install';
import { createTrustStore } from '@openldr/marketplace';
import { createContentPackInstaller, type ContentPackInstaller, type PackQueryChange } from './content-pack-install';
import { importPackQueries } from './pack-query-import';
import { installedBundleVersion, packFormDeps, roleMemberNames } from './content-pack-profile-deps';
import { listLayouts, saveLayout, deleteLayout } from './layout-presets';
import { withRegisteredResourceId } from './content-pack-terminology';
import { checkCustomQueryFile, importCustomQueries } from './custom-query-transfer';
import { importFacilityRegisterCsv } from './facility-register-file';
import { linkMatchingFacilityCodes } from './facility-link-matching';
import { canRunOffThread, createPluginStore, type PluginHost, type PluginRuntime } from '@openldr/plugins';
import { createPluginHost } from './plugin-host';
import { loadPluginPatientRefKey } from './plugin-patient-ref';
import { createConnectorStore, createPluginDataStore, createPluginRequests, pluginDataRoleStatus, createPluginSchemas, type PluginDataStore, type ConnectorStore, createReportStore, type ReportStore, type ReportRecord, createCustomQueryStore, createCustomQueryGroupStore, withAdvisoryLocks, queryLockKey, createSyncSiteStore, type SyncSiteStore, createWorkflowSecretStore, type WorkflowSecretStore, createSyncQuarantineStore, createSyncDivergenceStore, createSyncSiteCursorStore, type SyncSiteCursorStore, createSyncSiteReportStore, type SyncSiteReportStore, createSitePlanStore, type SitePlanStore, createReceivedPlanStore, type ReceivedPlanStore, createSiteJobStore, type SiteJobStore, createReceivedJobStore, type ReceivedJobStore, createSyncActivityStore, createTerminologyIngestJobStore, type TerminologyIngestJobStore, createFacilityJobStore, type FacilityJobStore, createJobInterruptionStore, type JobInterruptionStore, createFacilityImportRunStore, type FacilityImportRunStore, createImportCopyStore, createImportCheckHeldStore, createImportCheckCorrectionStore, createFormAccessStore, type FormAccessStore, createDashboardAccessStore, type DashboardAccessStore, createUserDataScopeStore, type UserDataScopeStore, type DataScope, FACILITY_REGISTRY_SYSTEM, createFormEntryStore, type FormEntryStore } from '@openldr/db';
import type { ReportDesign } from '@openldr/report-designer/pure';
import { createBatchStore } from '@openldr/ingest';
import { createSyncPushRunner, createSyncPullRunner, createAmendmentPullRunner, createSyncTokenProvider, createTerminologyBulkSync, readSyncConfig, combineCycleResults, type PushBatch, type PushResponse, type SyncConfig } from '@openldr/sync';
import { createSyncPushWorker } from './sync-push-worker';
import { createSyncPullWorker } from './sync-pull-worker';
import { createSyncHandle, type SyncHandle } from './sync-handle';
import { createSyncRuntime, type SyncRuntime, type BuiltPush, type BuiltPull, type RuntimeWorker } from './sync-runtime';
import { createDrainWorker, SYNC_PUSH_LOCK, SYNC_PULL_LOCK, type DrainWorkerDeps } from './drain-worker';
import { buildSiteReport, createSiteReportRunner, siteReportSourcesFrom, siteReportBuilderFor } from './site-report-sender';
import { createSitePlanRunner } from './site-plan-runner';
import { createSiteJobRunner, readJobResultAnswer } from './site-job-runner';
import { planApplyLock, recoverInterruptedApply } from './apply-site-plan';
import { sweepJobSecrets } from './site-jobs';
import { createSiteSignal, type SiteSignal } from './site-signal';
import { listenForSiteChanges, listenForSiteDecisions, listenForSyncConfigChanges } from './site-change';
import { createLiveLink, createPlanWorker, createWakeableRunner } from './live-link';
import { jobRunLock, recoverInterruptedJobs } from './run-site-job';
import { statfs } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { createRetryQuarantine } from './sync-retry-quarantine';
import { createSyncActivityTracker, withCompletion } from './sync-activity-tracker';
import { createWarehouseStatusReader, readWarehouseReading, type WarehouseStatusReader } from './warehouse-status';
import { createWarehouseDatasetService, createDatasetRefresher, withDatasetMessage, type WarehouseDatasetService } from './warehouse-datasets';
import { encodePushBody, advertisesGzip } from './sync-gzip';
import { migrateWorkflowSecrets } from './workflow-secret-migrate';
import { createResourceLoader } from './reexpand-value-sets';

import { checkForActivity, copyForActivity, createActivityService, type ActivityCheckRun, type ActivityCopyRun, type ActivityService } from './activity-service';
import { createFeatureFlags, type FeatureFlags } from './feature-flags';
import { createNumberSettings, type NumberSettings } from './number-settings';
import { createValidationStrictness, type ValidationStrictness } from './validation-settings';
import { countryCodes, createLabIdentity, labCountry, labTimeZone, type LabIdentityService } from './lab-identity';
export { createValidationStrictness, VALIDATION_STRICTNESS_KEY, type ValidationStrictness } from './validation-settings';
import { createUpdateCheck, type UpdateCheck } from './update-check';
export * from './update-check';
export * from './backups';
export { isBackupDue, watchBackups, startBackupWatch } from './backup-schedule';
export { createBackupIo, type ExecFileFn } from './backup-io';
export { createMapToFhirApi, MAP_TEST_MAX_ITEMS, MapConfigError, type MapToFhirApi, type MapTestResult } from './map-to-fhir-api';
import { createReportCategoriesService, type ReportCategoriesService } from './report-categories';
import { captureObservedFacilityFromProjection, captureObservedFacilitiesFromProjection, publishFacilityMap, projectRegistryRows } from './facility-reconcile';
import { withRequisitionIndex } from './lab-requisition-hooks';
import { createWorkflowSql } from './workflow-sql';
import { createFacilityJobWorkerIfEnabled } from './facility-job-worker';
import { createFacilityImportWorkerIfEnabled } from './facility-import-worker';
import { createFacilityJobRunners } from './facility-job-runners';
import { createTestCatalog, withLabTestsList, type TestCatalog } from './test-catalog';
import { catalogStoredExpansion } from './register-fhir-catalog';
import { createTestMapping, isTestMapRelevantRecord, type TestMapping } from './test-mapping';
import { createResultFields, type ResultFields } from './result-fields';
import { createLoincHints, type LoincHintsService } from './loinc-hints';
import { createPatientIdentifierSystems, type PatientIdentifierSystems } from './patient-identifier-systems';
import { createPatientIndex, type PatientIndex } from './patient-index';
import { createPatientDuplicates, type PatientDuplicates } from './patient-duplicates';
import { createPluginBroker, type PluginBroker } from './plugin-broker';
import { brokerAccessDetails } from './check-read-audit';
import { createImportService, type ImportAuditEvent, type ImportRun, type ImportService } from './import-run';
import { createPluginConnectorAccess, type PluginConnectorAccess } from './plugin-connector-access';
import { createWorkflowHosts, type WorkflowHosts } from './workflow-hosts';
import { createTrustService, readLoadedTrust, readPeerCertificate, TrustRefused, type TrustService } from './network-trust';
import { runExclusive, ExclusiveBusy, tryWithAdvisoryLock, DATASET_SCHEMA } from '@openldr/db';
import { createResultsRead, type ResultsQuery } from './results-read';
import { createPluginRemoval, type PluginRemoval } from './plugin-removal';
import { createImportCopyService, type ImportCopyService } from './import-copy';
import { createImportCheckService, deleteCheckRecord, liveCheckStatus, type ImportCheckService } from './import-check';
import { startImportDriver } from './import-driver';
import { diagnoseConnector } from './connector-diagnose';
import { policyFromConfig } from './policy';
import { createPluginTarget } from './connector-target';
import { createPluginNodeService } from './plugin-node-service';
import { createFormValidateService } from './form-validate-service';
import { createMapToFhirService, codingFromMapRows, loadStoredPacks, type MapToFhirService } from './map-to-fhir-service';
import { createMapToFhirApi, type MapToFhirApi } from './map-to-fhir-api';
import { validateBatch } from '@openldr/fhir';
import { createPersistStoreService } from './persist-store-service';
import { createConnectorDialectLookup, createConnectorSqlRunner } from './connector-sql-service';
import { createConnectorMongoRunner } from './connector-mongo-service';
import { createConnectorRedisRunner } from './connector-redis-service';
import { createConnectorEmailRunner } from './connector-email-service';
import { createConnectorSftpRunner } from './connector-sftp-service';
import { createHostFileService } from './host-file-service';
import { createWorkflowListenerManager } from './workflow-listeners';
import { createPostgresListenerDriver } from './listener-postgres';
import { createEmailListenerDriver } from './listener-email';
import { createDhis2Orchestration } from './dhis2-orchestration';
import { selectTargetStore } from './target-store';
import { createPluginRegistry, CE_VERSION } from './plugin-registry';
import { createCapabilityCatalog, createPluginPermissionSync, warnPluginOwnedCeGroups, type CapabilityCatalog } from './capability-catalog';
import { createProjectionWorker } from './projection-worker';
import { buildOntologyDistribution, canonicalSystemUrl, createOperations, importTerminologyResource, checkTerminologyResource, loadLoinc, loadWhonetAmr, stalenessReason, type LoaderStore, type ImportOrigin, type LoadResult, type OntologyBuildProgress, type OntologyManifest, type OntologyType, type Operations } from '@openldr/terminology';
import { createTerminologyIngestWorkerIfEnabled } from './terminology-ingest-worker';
import { createRunIngest } from './terminology-ingest-shared';
import { recordAuditEvent, type AuditDetails } from './record-audit';
import { createBackupService, unavailableBackups, backupsAvailable, BackupBusyError, BACKUP_LOCK, BACKUP_ROOT, type BackupService } from './backups';
import { createBackupIo } from './backup-io';


/** Params used ONLY to probe a report for its column list (see `reporting.columns` below).
 *  Deliberately wide so a required date-range parameter is always satisfied — the rows the probe
 *  returns are thrown away, so the range never influences anything a user sees or saves. Both the
 *  `from`/`to` and `dateFrom`/`dateTo` spellings are supplied because report definitions use
 *  either. */
export const COLUMN_PROBE_PARAMS = {
  from: '1900-01-01', to: '2999-12-31',
  dateFrom: '1900-01-01', dateTo: '2999-12-31',
} as const;

/** Discover a report's column list by executing it and discarding the rows. Extracted so the
 *  "probe with real params, never `{}`" contract is testable — see column-probe.test.ts. */
export async function discoverReportColumns(
  run: (id: string, params: Record<string, unknown>) => Promise<unknown>,
  id: string,
): Promise<unknown> {
  const r = await run(id, { ...COLUMN_PROBE_PARAMS });
  return (r as { columns: unknown }).columns;
}

export class ReportNotFoundError extends Error {
  constructor(public readonly id: string) {
    super(`unknown report: ${id}`);
    this.name = 'ReportNotFoundError';
  }
}

import { DashboardQueryError } from './dashboard-query-error';
import { runDatasetWidget, type DatasetColumn } from './dashboard-dataset-query';
export { DashboardQueryError };

export interface DashboardsApi {
  store: DashboardStore;
  /** The models a person may build on. A limited user is not offered a model with no facility link. */
  models(scope?: DataScope): ClientQueryModel[];
  /** The admin-governed universe of joinable tables (global; not per-model), browser-safe. */
  joinableTables(): ClientJoinableTable[];
  /** Built datasets and their columns, for a widget from a dataset (Y2). None for a limited user, as a
   *  dataset cannot be cut to one facility, and none on a warehouse other than PostgreSQL. */
  datasets(scope?: DataScope): Promise<{ name: string; columns: DatasetColumn[] }[]>;
  /** Runs a widget query. With a limited data scope (roles part 3), a builder query counts only
   *  in-scope rows, and SQL and models with no facility link are refused with NO_SCOPE_LINK. */
  query(q: WidgetQuery, scope?: DataScope): Promise<ReportResult>;
  /** Builder→SQL eject: compile a builder-mode query to its SQL text (parameters inlined as
   *  readable literals). Display-only — the returned text is never executed. */
  compileSql(q: Extract<WidgetQuery, { mode: 'builder' }>): Promise<string>;
  /** Data Exposure Task 5: the column_exposure_policy store handle (admin CRUD — Settings→Data
   *  Exposure reads/writes through this). Distinct from the in-memory cache the hot path reads. */
  columnPolicy: ColumnPolicyStore;
  /** Re-read the column policy from the DB into the in-memory cache that models()/joinableTables()/
   *  query()/compileSql() read. Call after any columnPolicy write so the change takes effect without
   *  a restart (mirrors syncRuntime.reconcile()'s no-restart-required pattern). Propagates errors
   *  unwrapped — callers must handle failures. */
  reloadColumnPolicy(): Promise<void>;
}

/** One choice in a report parameter's select. `value` is what the query filters on; `label` is
 *  what the operator reads. They differ deliberately — see the "Aga Khan" constraint: five DISA
 *  facility codes all display as "Aga Khan" in different districts, so a name-valued dropdown
 *  would silently merge distinct laboratories. */
export interface ReportParamOption { value: string; label: string; }

export interface ReportingApi {
  list(): ReportSummary[];
  listAll(): Promise<ReportSummary[]>;
  findSummary(id: string): Promise<ReportSummary | undefined>;
  run(id: string, rawParams: unknown): Promise<ReportResult>;
  runEventSource(id: string, window: { from: string; to: string }): Promise<{ rows: Record<string, unknown>[] }>;
  eventSources(): { id: string; name: string; columns: { key: string; label: string }[] }[];
  renderPdf(id: string, rawParams: unknown): Promise<Buffer>;
  options(id: string): Promise<Record<string, ReportParamOption[]>>;
}

export function reportDefToSummary(def: ReportRecord, design: ReportDesign): ReportSummary {
  const parameters: ReportParamMeta[] = design.parameters.map((p) => {
    const type = (p.type ?? 'text') as ReportParamMeta['type'];
    const base: ReportParamMeta = { id: p.key, label: p.label, type, required: Boolean(p.required) };
    if (type === 'select' && def.paramOptions?.[p.key]) base.optionsKey = p.key;
    if (p.help) base.help = p.help;
    // Only SET when declared. A parameter authored before these existed must publish the exact
    // same object it published before — an explicit `format: undefined` key would still change the
    // wire shape for every client that enumerates keys.
    if (p.format) base.format = p.format;
    if (p.placeholder) base.placeholder = p.placeholder;
    return base;
  });
  return {
    id: def.id, name: def.name, description: def.description,
    category: def.category as ReportSummary['category'],
    parameters,
    summaryMetrics: (def.summaryMetrics ?? undefined) as ReportMetricMeta[] | undefined,
    source: 'design',
    designId: def.designId,
  };
}

/** Deps for the data-driven ("reports" table) branch of the reporting service — the third
 *  report source alongside the hardcoded catalog and published builder templates. Factored out
 *  as a standalone, dependency-injected unit so it can be unit-tested without a real DB/connector
 *  (see `buildReportingForTest`); production wires it with the real stores in `createAppContext`. */
export interface ReportingDataDrivenDeps {
  reportDefs: Pick<ReportStore, 'list' | 'get'>;
  reportDesigns: Pick<ReportDesignStore, 'get'>;
  runStoredQuery: (queryId: string, values: Record<string, unknown>) => Promise<{ columns: { key: string; label: string }[]; rows: Record<string, unknown>[] }>;
  resolveDesignTables: typeof resolveDesignTables;
  renderReportDesignPdf: typeof renderReportDesignPdf;
  /** The issuing lab's letterhead identity, resolved fresh per render so a Settings edit applies
   *  without a restart. Optional so `buildReportingForTest` need not stub it. */
  labIdentity?: { tokens(): Promise<Record<string, string>> };
}

/** A data-driven report's `/reports` filter bar omits an optional select filter's key when the
 *  user never touches it (see `ReportParametersBar`), but `substituteParams` throws on any
 *  `{{param.X}}` token missing from `values`. Fall back to the design's own param defaults so an
 *  untouched optional filter still resolves — incoming values always win. Only string defaults are
 *  applied: a daterange param's `{from,to}` object value doesn't map to the flat `from`/`to` keys
 *  the queries use, and daterange filters are required anyway (so there's nothing to default). */
function designDefaults(design: ReportDesign): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const p of design.parameters) if (typeof p.value === 'string') out[p.key] = p.value;
  return out;
}

/**
 * Statically-declared columns of the design's table bound to `queryId`.
 *
 * The SQL runners derive a result's column list from the FIRST ROW
 * (`rows[0] ? Object.keys(rows[0]) : []`), so a query that legitimately matches nothing reports
 * ZERO columns. Downstream that is indistinguishable from "this report has no columns": the DHIS2
 * mapping screen's Org-unit/Period pickers come up empty and no mapping can be authored against
 * the report — including `AMR Resistance by Facility`, whose whole purpose is the DHIS2 aggregate
 * push. A design already declares its bound columns, so an empty result can borrow that shape.
 */
export function designBoundColumns(design: ReportDesign, queryId: string): { key: string; label: string }[] {
  for (const page of design.pages ?? []) {
    for (const el of page.elements ?? []) {
      const e = el as { kind?: string; dataSource?: { queryId?: string }; boundColumns?: { key: string; label: string }[] };
      if (e.kind === 'table' && e.dataSource?.queryId === queryId && e.boundColumns?.length) return e.boundColumns;
    }
  }
  return [];
}

/**
 * Reject a run value that violates the format its parameter DECLARES, before any SQL is built.
 *
 * ⛔ Here, not in the studio's filter bar. `reporting.run`/`reporting.renderPdf` is also what the
 * report scheduler (`./report-scheduler.ts:60,62`) and the CLI (`packages/cli/src/report.ts:40,46`)
 * call, and neither opens a browser. The transmission grid's `tz` help text says in so many words
 * that a scheduled run supplies the zone itself, so the headless path is the one that can be wrong
 * for a month before anyone notices.
 *
 * Shaped after `substituteParams`'s existing `required parameter: <id>` throw
 * (`packages/dashboards/src/custom-query-run.ts:33`) — a plain Error with an anchored message —
 * because `apps/server/src/reports-routes.ts` already turns that shape into a 400 that names the
 * field, and a second error style would just need a second mapping.
 *
 * A parameter with no `format` is untouched, which is every parameter of every design stored
 * before this existed.
 */
function assertParamFormats(design: ReportDesign, values: Record<string, unknown>): void {
  for (const p of design.parameters) {
    if (!p.format) continue;
    const raw = values[p.key];
    // Only a scalar the operator could have typed is judged. A daterange's `{from,to}` object has
    // no format to violate, and `null`/`undefined` is the required check's business, not this one.
    const value = typeof raw === 'string' ? raw : typeof raw === 'number' ? String(raw) : null;
    if (value === null) continue;
    const message = paramFormatMessage(p.key, p.format, value);
    if (message) throw new Error(message);
  }
}

function createDataDrivenReporting(deps: ReportingDataDrivenDeps) {
  const valuesOf = (rawParams: unknown) => (rawParams ?? {}) as Record<string, unknown>;

  /** The run's PRINT LANGUAGE, split off the raw query before anything binds.
   *
   *  `lang` is RESERVED, not a report parameter. It is removed from `values` so it can never
   *  reach a stored query as a filter, and so a design that happens to declare its own `lang`
   *  parameter keeps binding its own value. An absent or non-string `lang` prints the authored
   *  text, which is what every existing caller (the scheduler, the CLI, an old bookmark) does. */
  const splitLang = (design: ReportDesign, rawParams: unknown): { lang?: string; rest: Record<string, unknown> } => {
    const all = valuesOf(rawParams);
    // A design that DECLARES a parameter named `lang` keeps it: its query filters on it, and
    // silently eating that value would render the report with no filter at all. Such a design
    // simply cannot be translated per run, which is the safe half of the collision.
    if (design.parameters.some((prm) => prm.key === 'lang')) return { rest: all };
    const { lang, ...rest } = all;
    return { lang: typeof lang === 'string' && lang.trim() ? lang.trim() : undefined, rest };
  };

  async function runDataDriven(id: string, rawParams: unknown): Promise<ReportResult> {
    const def = (await deps.reportDefs.get(id))!;
    const design = await deps.reportDesigns.get(def.designId);
    if (!design) throw new ReportNotFoundError(def.designId);
    const values = { ...designDefaults(design), ...valuesOf(rawParams) };
    assertParamFormats(design, values);
    const { columns, rows } = await deps.runStoredQuery(def.primaryQueryId, values);
    // An empty result set carries no column metadata (see `designBoundColumns`), so fall back to
    // the design's declared shape rather than reporting a report with no columns at all.
    const effective = columns.length > 0 ? columns : designBoundColumns(design, def.primaryQueryId);
    const chart = (def.chart ?? { type: 'stat', value: String(rows.length), label: 'rows' }) as ReportResult['chart'];
    const cols = effective.map((c) => ({ key: c.key, label: c.label, kind: 'string' as const }));
    return { columns: cols, rows, chart, meta: { generatedAt: new Date().toISOString(), rowCount: rows.length } };
  }

  async function renderDataDriven(id: string, rawParams: unknown): Promise<Buffer> {
    const def = (await deps.reportDefs.get(id))!;
    const design = await deps.reportDesigns.get(def.designId);
    if (!design) throw new ReportNotFoundError(def.designId);
    const { lang, rest } = splitLang(design, rawParams);
    const values = { ...designDefaults(design), ...rest };
    assertParamFormats(design, values);
    // ⛔ resolveDesignTables MUST see the RAW (coded) values — the design's bound queries filter
    // on the code (e.g. `dr.performer = {{param.facility}}`). If a resolved display label ever
    // reached this call instead, the filter would match nothing and the report would silently
    // render empty. Any "Name (CODE)" substitution for the scope panel happens strictly AFTER
    // this call returns, on a SEPARATE copy — see `withDisplayLabels` — and that copy must never
    // be fed back into resolveDesignTables.
    // Preview keeps per-element errors. Published exports must refuse overflow entirely.
    let overflow: StoredQueryRowLimitError | undefined;
    const resolved = await deps.resolveDesignTables(design, values, async (queryId, queryValues) => {
      try {
        return await deps.runStoredQuery(queryId, queryValues);
      } catch (err) {
        if (err instanceof StoredQueryRowLimitError) overflow = err;
        throw err;
      }
    });
    if (overflow) throw overflow;
    // ⛔ Refuse rather than render. DESIGNS_REQUIRING_DATA names the bound element whose row IS this
    // report's subject, so zero rows means the subject does not exist — for the clinical report,
    // no such request. `keyValuePairs` renders zero rows as labels with EMPTY values
    // (packages/report-designer/src/render/draw.ts:340), which is the page the 2026-08-07 audit
    // photographed and read as ready for sign-off.
    // Other query errors retain the existing visible error placeholder.
    const requiredElement = DESIGNS_REQUIRING_DATA[design.id];
    if (requiredElement) {
      const subject = resolved.get(requiredElement);
      if (!subject || (!('error' in subject) && subject.rows.length === 0)) {
        throw appError('RP0005', { details: { reportId: id, element: requiredElement } });
      }
    }
    const identity = await deps.labIdentity?.tokens();
    const displayValues = await withDisplayLabels(id, def, design, values);
    return deps.renderReportDesignPdf(design, resolved, { identity, values: displayValues, lang });
  }

  /** Scope-panel display copy of `values`: each `paramOptions`-backed select parameter's raw code
   *  is replaced with "Name (CODE)" — both parts, because e.g. five DISA facility codes all share
   *  the display "Aga Khan" and a bare name would be ambiguous (see `ReportParamOption`'s doc
   *  comment). Falls back to printing the raw value when the code has no matching option (a
   *  facility that has since disappeared from the picker), rather than going blank. Only looks up
   *  options for a select parameter that actually has a non-empty value, so an untouched filter
   *  never triggers the options query for nothing.
   *  ⛔ The result must NEVER be passed to resolveDesignTables — see the caller. */
  async function withDisplayLabels(
    id: string, def: ReportRecord, design: ReportDesign, values: Record<string, unknown>,
  ): Promise<Record<string, unknown>> {
    const targets = design.parameters.filter((p) =>
      p.type === 'select' && def.paramOptions?.[p.key] && typeof values[p.key] === 'string' && values[p.key] !== '');
    if (targets.length === 0) return values;
    const options = await optionsDataDriven(id);
    const out = { ...values };
    for (const p of targets) {
      const raw = values[p.key] as string;
      const match = options[p.key]?.find((o) => o.value === raw);
      out[p.key] = match ? `${match.label} (${match.value})` : raw;
    }
    return out;
  }

  async function optionsDataDriven(id: string): Promise<Record<string, ReportParamOption[]>> {
    const def = (await deps.reportDefs.get(id))!;
    const out: Record<string, ReportParamOption[]> = {};
    for (const [paramKey, queryId] of Object.entries(def.paramOptions ?? {})) {
      const { columns, rows } = await deps.runStoredQuery(queryId, {});
      const valueCol = columns[0]?.key;
      // Column 1 is the human label when the query supplies one. A ONE-COLUMN options query still
      // works, with label = value — that is what keeps this widening additive.
      const labelCol = columns[1]?.key ?? valueCol;
      if (!valueCol) { out[paramKey] = []; continue; }
      out[paramKey] = rows
        .map((r) => ({ value: String(r[valueCol]), label: String(r[labelCol!] ?? r[valueCol]) }))
        .filter((o) => o.value !== 'null' && o.value !== '');
    }
    return out;
  }

  async function listAllDataDriven(): Promise<ReportSummary[]> {
    const defs = await deps.reportDefs.list();
    const summaries = await Promise.all(
      defs.filter((d) => d.status === 'published').map(async (d) => {
        const design = await deps.reportDesigns.get(d.designId);
        return design ? reportDefToSummary(d, design) : null;
      }),
    );
    return summaries.filter((s): s is ReportSummary => s !== null);
  }

  async function findSummaryDataDriven(id: string): Promise<ReportSummary | undefined> {
    const def = await deps.reportDefs.get(id);
    if (!def) return undefined;
    const design = await deps.reportDesigns.get(def.designId);
    return design ? reportDefToSummary(def, design) : undefined;
  }

  return { runDataDriven, renderDataDriven, optionsDataDriven, listAllDataDriven, findSummaryDataDriven };
}

/** Test seam for the data-driven reporting branch (Task 2.3): builds just the
 *  listAll/findSummary/run/renderPdf/options surface backed by injected fakes, so
 *  `reporting-data-driven.test.ts` can assert all five behaviors without a real DB/connector.
 *  Production (`createAppContext`) wires the same `createDataDrivenReporting` factory with the
 *  real `reportDefStore`/`reportDesignStore`/`runReportQuery` and folds it into the full
 *  `ReportingApi` alongside the catalog + builder-template branches. */
export function buildReportingForTest(
  deps: ReportingDataDrivenDeps,
): Pick<ReportingApi, 'listAll' | 'findSummary' | 'run' | 'renderPdf' | 'options'> {
  const dd = createDataDrivenReporting(deps);
  return {
    listAll: () => dd.listAllDataDriven(),
    findSummary: (id) => dd.findSummaryDataDriven(id),
    run: (id, rawParams) => dd.runDataDriven(id, rawParams),
    renderPdf: (id, rawParams) => dd.renderDataDriven(id, rawParams),
    options: (id) => dd.optionsDataDriven(id),
  };
}

/** Map a dataset name to a safe `wf_ds_<...>` table identifier. */
function datasetTableName(name: string): string {
  const safe = name.toLowerCase().replace(/[^a-z0-9_]/g, '_').replace(/^_+|_+$/g, '').slice(0, 48) || 'ds';
  return `wf_ds_${safe}`;
}

function createOntologyApi(ontologyStore: OntologyStore, db: Kysely<InternalSchema>) {
  // A system may be named by its id or its URL. An index already stored under the exact key given
  // (an old build by URL) is still found, so it can be rebuilt or unlinked (ontology-system-id.ts).
  const keyOf = async (given: string): Promise<string> =>
    (await ontologyStore.get(given)) ? given : ontologySystemId(db, given);
  return {
    listDistributions: () => ontologyStore.list(),
    async getDistribution(systemId: string) {
      const key = await keyOf(systemId).catch(() => systemId);
      const distribution = await ontologyStore.get(key);
      return distribution ? { ...distribution, stale: stalenessReason(distribution.manifest as OntologyManifest | null) !== null } : null;
    },
    build: async (systemId: string, sourcePath: string, onProgress: (progress: OntologyBuildProgress) => void) =>
      buildOntologyDistribution(await ontologySystemId(db, systemId), sourcePath, ontologyStore, onProgress),
    async rebuild(systemId: string, onProgress: (progress: OntologyBuildProgress) => void) {
      const key = await keyOf(systemId);
      const distribution = await ontologyStore.get(key);
      if (!distribution) throw new Error('No distribution linked.');
      return buildOntologyDistribution(key, distribution.sourcePath, ontologyStore, onProgress);
    },
    unlink: async (systemId: string) => ontologyStore.unlink(await keyOf(systemId)),
    roots: (systemId: string) => ontologyStore.roots(systemId),
    children: (systemId: string, parent: string) => ontologyStore.children(systemId, parent),
    node: (systemId: string, code: string) => ontologyStore.node(systemId, code),
    search: (systemId: string, query: string) => ontologyStore.search(systemId, query),
    path: (systemId: string, code: string) => ontologyStore.path(systemId, code),
    panelMembers: (systemId: string, panel: string) => ontologyStore.panelMembers(systemId, panel),
    answerOptions: (systemId: string, loinc: string) => ontologyStore.answerOptions(systemId, loinc),
    specimenCodes: (systemId: string, loinc: string) => ontologyStore.specimenCodes(systemId, loinc),
  };
}

export interface AppContext {
  logger: Logger;
  auth: AuthPort;
  /** Sign-in, sessions and first-admin setup. Set only when AUTH_ADAPTER=local. */
  localSignIn?: LocalSignIn;
  /** Access keys, on every sign-in adapter. Use the functions in `access-keys.ts`, not the store. */
  accessKeys: AccessKeyStore;
  blob: BlobStoragePort;
  eventing: EventingPort;
  store: TargetStorePort;
  /** Which relational engine `store` talks to (postgres/mssql/mysql). Threaded through from
   *  `selectTargetStore(cfg)` rather than assumed, so callers that need to dispatch on engine
   *  (e.g. the reference-search entity resolvers) never silently default to postgres. */
  targetEngine: TargetEngine;
  internalDb: Kysely<InternalSchema>;
  fhirStore: FhirStore;
  audit: AuditStore;
  reportRuns: ReportRunStore;
  reportSchedules: ReportScheduleStore;
  reportScheduler: ReportScheduler;
  /** Create, change, remove and run report schedules: one code path for the routes and the CLI. */
  reportScheduleService: ReportScheduleService;
  pluginScheduleRunner: PluginScheduleRunner;
  users: UserStore;
  /** Capability-based roles (RBAC Task 4): system + custom roles, capability grants, and
   *  user↔role assignment. Seeded with the system roles on every `createAppContext` boot —
   *  see the `seedSystemRoles()` call beside its construction below. */
  roles: RoleStore;
  /** CE's capabilities plus those of active, enabled plugins. The Roles page and CLI read it. */
  capabilityCatalog: CapabilityCatalog;
  userProfiles: UserProfileStore;
  forms: FormStore;
  /** Which roles may open and submit each form (design 2026-11-18-roles-scope, part 1). */
  formAccessStore: FormAccessStore;
  /** The one check of who may open and submit a form. */
  formAccess: FormAccessCheck;
  /** One row per saved form submission (design 2026-11-22-form-entries). */
  formEntryStore: FormEntryStore;
  /** Records an entry when a form saves, with the site rules and the repeat refusal. */
  formEntries: FormEntriesService;
  /** Which roles may see each dashboard (design 2026-11-18-roles-scope, part 2). */
  dashboardAccessStore: DashboardAccessStore;
  /** Each user's data limit, by role subject (roles part 3). */
  dataScopes: UserDataScopeStore;
  /** The one check of who may see and share a dashboard. */
  dashboardAccess: DashboardAccessCheck;
  /** Read-only starter packs for the form builder. Rewritten from source on every boot. */
  starterPacks: StarterPackStore;
  marketplaceForms: FormArtifactInstaller;
  /** Content packs: signed bundles of terminology, a facility register, link-matching and custom queries. */
  marketplacePacks: ContentPackInstaller;
  /** Which content pack made each role, layout and form (profile packs design 5.2). */
  packItems: PackItemStore;
  reporting: ReportingApi;
  health: HealthRegistry;
  terminology: {
    ops: Operations;
    admin: TerminologyAdminStore;
    ontology: ReturnType<typeof createOntologyApi>;
    loaders: {
      loinc(dir: string, acceptLicense: boolean): Promise<LoadResult>;
      amr(sqlitePath: string): Promise<LoadResult[]>;
      resource(json: unknown, from?: ImportOrigin): Promise<LoadResult>;
    };
    ingestOntologyWithConcepts(systemType: string, systemId: string, dir: string, onProgress: (p: { phase: string; processed: number; total: number | null }) => void): Promise<{ conceptsLoaded: number }>;
  };
  dashboards: DashboardsApi;
  reportDesigns: ReportDesignStore;
  reportDefs: ReportStore;
  reportCategories: ReportCategoriesService;
  /** Sync S4d: central-side registry of enrolled labs (site_id → client_id, status, who/when).
   *  Never stores the client secret. The enrollment orchestrator writes here + ctx.auth.clients. */
  syncSites: SyncSiteStore;
  /** Sync S7 (A1): what each lab reports it has consumed of the two central-side logs it pulls
   *  (reference_change_log, sync_amendments). Built unconditionally (see the construction site,
   *  beside the quarantine/divergence stores) — a later retention slice reads these on any node,
   *  regardless of which sync workers this boot started. Nothing trims against them yet. */
  syncSiteCursors: SyncSiteCursorStore;
  /** Central management slice 1: the latest report each enrolled site sent (migration 147). */
  syncSiteReports: SyncSiteReportStore;
  /** Central management slice 2, central side: the plan per site and its last result (migration 148). */
  sitePlans: SitePlanStore;
  /** Central management slice 2, site side: the plan this site last received (migration 148). */
  receivedPlan: ReceivedPlanStore;
  /** Central management slice 3, central side: user jobs for each site. */
  siteJobs: SiteJobStore;
  /** Central management slice 6, central side: sites holding a live plan call open. In memory only. */
  siteSignal: SiteSignal;
  /** Central management slice 3, site side: the jobs this site received. */
  receivedJobs: ReceivedJobStore;
  workflows: {
    store: WorkflowStore;
    runs: WorkflowRunStore;
    /** `register` subscribes the dispatch handler. The server calls it with the bus it drains
     *  (apps/server/src/register-event-handlers.ts), never this context's own bus. */
    receipts: WorkflowReceiptService & { register(eventing: EventingPort): Promise<void> };
    schedules: WorkflowScheduleStore;
    webhooks: SharedWebhookResolver;
    runner: WorkflowTriggerRunner;
    services: WorkflowServices;
    datasets: WorkflowDatasetStore;
    listeners: { reconcile(): Promise<void>; stopAll(): Promise<void> };
    /** The mapping sheet's calls and the CLI's: targets, suggestions, a test run, code lists. */
    mapToFhir: MapToFhirApi;
    /** SEC-06: encrypted store for secrets extracted from workflow definitions. */
    secretStore: WorkflowSecretStore;
  };
  plugins: PluginRuntime;
  pluginData: PluginDataStore;
  pluginBroker: PluginBroker;
  /** CE host functions for a plugin's server code: its own tables, CE reads and FHIR emit
   *  (plugin-host.ts). The broker passes it with the caller on each invoke. */
  pluginHost: PluginHost;
  /** Plugin-driven imports from a host database connector (import-run.ts). */
  imports: ImportService;
  /** Which plugins may use which connector (plugin-connector-access.ts). The route and the CLI
   *  both switch a plugin on or off through it. */
  connectorAccess: PluginConnectorAccess;
  /** Trusted certificates for this install's outgoing HTTPS calls (network-trust.ts). */
  trust: TrustService;
  /** The hosts a workflow HTTP step may call (workflow-hosts.ts). */
  workflowHosts: WorkflowHosts;
  /** Copies of a source database's rows to CE's own disk (import-copy.ts). Only a context built
   *  with `runImportDriver` drives them. Any context may start, stop or delete one. */
  importCopies: ImportCopyService;
  /** Checks of a finished copy (import-check.ts). The CLI reaches the service through here. Only a
   *  context built with `runImportDriver` drives them. */
  importChecks: ImportCheckService;
  /** Removes a plugin without leaving its reads or checks running (design 2026-11-20). */
  pluginRemoval: PluginRemoval;
  connectors: ConnectorStore;
  appSettings: AppSettingStore;
  /** `openldr backup` and Settings > Backups (design 2026-12-11-openldr-backup). */
  backups: BackupService;
  featureFlags: FeatureFlags;
  numberSettings: NumberSettings;
  /** The issuing lab's letterhead identity (Settings ▸ Laboratory). Read per render. */
  labIdentity: LabIdentityService;
  /** Cached answer to "is a newer OpenLDR published?", plus the operator's on/off switch. Reads the
   *  `update.*` app_settings keys; the poller that fills them is armed by the API server process. */
  updateCheck: UpdateCheck;
  /** Curated facility records (slice 1's registry). Capture-aware: registry writes land in
   *  reference_change_log ready for the eventual central→lab down-sync. */
  facilityRegistry: FacilityRegistryStore;
  /** The national test catalog (test catalog S1): the catalog code system, its LOINC links and this
   *  install's own settings for each test. The test catalog routes and CLI share it. */
  testCatalog: TestCatalog;
  /** Lab test codes mapped to catalog tests, and the warehouse copy test_map. */
  testMapping: TestMapping;
  /** The result dictionary and its LOINC links (result field mapping spec 4.5). */
  resultFields: ResultFields;
  /** Hints from a LOINC code for the test sheet, and result fields made from LOINC (test catalog hints spec). */
  loincHints: LoincHintsService;
  /** Labels and flags for patient identifier systems (patient index spec, section 1). */
  patientIdentifierSystems: PatientIdentifierSystems;
  /** The read-only patient index and its masking (patient index spec, section 2). */
  patientIndex: PatientIndex;
  /** Likely duplicate patients and their dismissals (patient duplicates spec). */
  patientDuplicates: PatientDuplicates;
  /** Gates persistResources() strictness for the webhook (Persist Store node) and ingest paths
   *  (Task 8). Reads the level fresh per persist call so runtime setting changes apply immediately. */
  validationStrictness: ValidationStrictness;
  activity: ActivityService;
  /** How far the warehouse is behind the records saved, and how fast the gap closes. */
  warehouseStatus: WarehouseStatusReader;
  /** Datasets a content pack defines: list, rebuild, remove. */
  warehouseDatasets: WarehouseDatasetService;
  /** Groups of the Query page's Connectors and Datasets branches. */
  explorerGroups: ExplorerGroupStore;
  /** Seal a plaintext secret for at-rest storage (AES-256-GCM under SECRETS_ENCRYPTION_KEY).
   *  Symmetric with {@link decryptSecret}; used by the sync settings route/CLI to write-encrypt
   *  the client secret. */
  encryptSecret(plain: string): string;
  /** Inverse of {@link encryptSecret}. Mirrors the internal `syncDecrypt`. */
  decryptSecret(blob: string): string;
  /** Sync status + trigger surface (Task 5). ALWAYS present: when sync is disabled, status()
   *  reports `enabled:false` with null directions and triggerNow() is a no-op. */
  sync: SyncHandle;
  /** Track A: bounded, high-signal sync outcome feed. The `/api/settings/sync/activity` endpoint reads
   *  it; the runners write it (via the in-memory tracker). */
  syncActivity: SyncActivityStore;
  /** Task 6: terminology distribution ingest job queue (upload → claim → ingest → audit →
   *  retain-latest). The worker built alongside it (see `terminologyIngestWorker` in
   *  `createAppContext`) polls this store; Task 7's routes read/enqueue against it. */
  terminologyJobs: TerminologyIngestJobStore;
  /** Each long job's recorded interruptions (design 2026-11-18-interrupted-jobs). */
  jobInterruptions: JobInterruptionStore;
  /** Facility durable-updates (Task 4): queue/claim/progress store for facility-map rebuilds and
   *  per-registry-row projections. The polling worker that drains it (`facilityJobWorker`, built
   *  alongside it in `createAppContext`) is not exposed here — only the store is, since routes and
   *  the CLI (Tasks 5-11) only ever enqueue against it and read its state, never drive it directly. */
  facilityJobs: FacilityJobStore;
  /** The re-runnable sync worker lifecycle. reconcile() re-reads config and rebuilds the workers,
   *  which is how a Settings toggle takes effect without a restart (Task 4 calls it). */
  syncRuntime: SyncRuntime;
  cfg: Config;
  close(): Promise<void>;
}

/** The SQL a dashboard SQL widget runs: its stored template with the optional clauses resolved
 *  and the filter values filled for the target store's engine. The template is always applied,
 *  with no values when the widget sends none, so a raw `[[ ... ]]` never reaches the engine. */
export function widgetSqlToRun(q: { sql: string; values?: Record<string, unknown> }, engine: SqlDialect): string {
  return applyTemplate(q.sql, resolveValues(q.values ?? {}), engine);
}

/** `widgetSqlToRun`, then the SQL check with the same engine. A refusal from either is thrown
 *  again as a `DashboardQueryError` with the same fixed sentence, which the route answers with
 *  400. Nothing here reaches the database. */
export function checkedWidgetSqlToRun(q: { sql: string; values?: Record<string, unknown> }, engine: SqlDialect): string {
  try {
    const filled = widgetSqlToRun(q, engine);
    validateSelectSql(filled, engine);
    return filled;
  } catch (error) {
    throw new DashboardQueryError(error instanceof Error ? error.message : 'the widget query was refused');
  }
}

/** Group a reconciliation's grants into one audit event per role. Pure, so the grouping is
 *  testable without a live context. Empty in → empty out: a boot that changed nothing writes
 *  no events, which is what keeps the signal meaningful across ordinary restarts. */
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

/** Log a warning for each system slug that a lab's own custom role holds. The seed left that role
 *  alone and did not create the system role, so an operator needs to know why it is missing. */
export function warnBlockedSystemRoles(
  logger: { warn: (obj: Record<string, unknown>, msg: string) => void },
  blocked: CapabilityReconciliation['blocked'],
): void {
  for (const b of blocked) {
    logger.warn(
      { slug: b.slug, roleId: b.roleId, roleName: b.name },
      'a custom role holds a system role slug; the system role was not created and the custom role was left unchanged',
    );
  }
}

/** Everything about an `AppContext` that depends on WHICH PROCESS is building it, rather than on
 *  configuration. Optional in full, so every existing call site keeps its meaning. */
export interface AppContextOptions {
  /** Does this process drain the facility-import queue?
   *
   *  ⛔ Only the API server (`apps/server/src/index.ts`) sets it. Every `openldr` CLI command builds
   *  an `AppContext` too, and the import worker is not a passive object — constructing it sweeps
   *  stale runs and arms a poll timer against the SHARED database, which is how a CLI invocation
   *  could release a live server-side apply's `active_key` mid-write. See
   *  `createFacilityImportWorkerIfEnabled` for the full failure it closes. */
  runFacilityImportWorker?: boolean;
  /** Does this process drain the facility job queue (map rebuilds, registry projections)?
   *
   *  ⛔ Only the API server sets it. In a CLI process the worker's crash recovery failed the
   *  server's live rebuild, and the CLI's own worker could claim a rebuild and then close the DB
   *  under it on exit, leaving the row `running` for good. It also gates the boot rebuild enqueue,
   *  so a CLI command does not queue a full rebuild every time it runs. */
  runFacilityJobWorker?: boolean;
  /** Does this process drain the terminology import queue?
   *
   *  ⛔ Only the API server sets it. Building the worker fails every `running` import at once, so in
   *  a CLI process it failed the server's live terminology imports. See
   *  `createTerminologyIngestWorkerIfEnabled`. */
  runTerminologyIngestWorker?: boolean;
  /** Rebuild pack datasets when the warehouse has changed and caught up. Only the server asks for
   *  it. A CLI command builds an app context too, and a refresher there would build a dataset the
   *  server is also building, then be cut off when the command's database pools close. */
  runDatasetRefresher?: boolean;
  /** Does this process start sync while the context is built?
   *
   *  ⛔ Only the API server sets it. Without it nothing reads the sync settings and no push or pull
   *  worker is built here. Sync then starts the first time `ctx.sync.status()`, `triggerNow()` or
   *  `retryQuarantine()` is called, which is what `openldr sync status`, `sync now`,
   *  `sync quarantine retry` and `doctor` need. Every other `openldr` command used to start the
   *  workers for the life of the command, and their start-up log line (with the central address and
   *  site id on a site that has sync set up) reached the caller of a command sent through the app. */
  startSyncWorkers?: boolean;
  /** Does this process drive imports and copies of a source database?
   *
   *  Only the API server sets it. It starts the loop that takes every copy needing a driver and
   *  resumes every import a server started whose driver has gone (import-driver.ts). An `openldr`
   *  command builds a context too, in a child process of the server. If it drove, it would take a
   *  copy, then drop it when the command exits, and nobody would drive it for the next 2 minutes.
   *  It also records the services' runs as started by the server rather than by the CLI. */
  runImportDriver?: boolean;
}

export async function createAppContext(cfg: Config, opts: AppContextOptions = {}): Promise<AppContext> {
  const logger = createLogger({ level: cfg.LOG_LEVEL });

  // The internal database comes first, because local sign-in keeps its accounts, sessions and
  // signing key there. Creating the pool opens no connection.
  //
  // A database connection that dies while nothing is using it (Postgres restarted) is logged and
  // nothing else: each pool opens a new one for the next query. With no listener, the `error` it
  // emits ended this process, so any Postgres restart took the server down with it.
  const onDbConnectionLost = (what: string) => (err: Error): void => {
    logger.warn({ err }, `${what}: a database connection was lost; a new one is opened on the next use`);
  };
  const internal = createInternalDb(cfg.INTERNAL_DATABASE_URL, { onConnectionError: onDbConnectionLost('internal database') });
  const users = createUserStore(internal.db, { withSubjectLock: internal.withAccountStatusLock });
  // The capability catalog: CE's capabilities plus the permissions of active, enabled plugins
  // (plan 2026-11-23-plugin-host-2b, ruling 3). Role saves validate against it. The ledger does not.
  const capabilityCatalog = createCapabilityCatalog({ plugins: createPluginStore(internal.db), logger });
  const roles = createRoleStore(internal.db, { catalogKeys: () => capabilityCatalog.keys() });
  const accessKeys = createAccessKeyStore(internal.db);
  let auth: AuthPort;
  let localSignIn: LocalSignIn | undefined;
  try {
    if (cfg.AUTH_ADAPTER === 'local') {
      // Bind first, so a database bound to another issuer is refused before anything is written.
      if (!cfg.AUTH_DEV_BYPASS) await bindAuthIssuer(internal.db, LOCAL_ISSUER);
      const local = await createLocalAuth({
        store: createLocalAuthStore(internal.db),
        users,
        roles,
        secretKey: parseSecretKey(cfg.SECRETS_ENCRYPTION_KEY ?? ''),
        ping: async () => { await sql`select 1`.execute(internal.db); },
      });
      auth = local.auth;
      localSignIn = local.signIn;
    } else {
      // The schema already refuses this pair. The check narrows the type for createAuth.
      const identityAdminAdapter = cfg.IDENTITY_ADMIN_ADAPTER;
      if (identityAdminAdapter === 'local') throw new Error('Local account administration requires AUTH_ADAPTER=local');
      auth = createAuth({
        mode: cfg.AUTH_ADAPTER,
        identityAdminAdapter,
        issuerUrl: requireOidcIssuer(cfg),
        audience: cfg.OIDC_AUDIENCE,
        internalJwksUrl: cfg.OIDC_INTERNAL_JWKS_URL,
        internalIssuerUrl: cfg.OIDC_INTERNAL_ISSUER_URL,
        adminClientId: cfg.KEYCLOAK_ADMIN_CLIENT_ID,
        adminClientSecret: cfg.KEYCLOAK_ADMIN_CLIENT_SECRET,
      });
      if (!cfg.AUTH_DEV_BYPASS) await bindAuthIssuer(internal.db, requireOidcIssuer(cfg));
    }
  } catch (error) {
    await internal.close();
    throw error;
  }
  const blob = createBlobFromConfig(cfg);
  const eventing = createEventBus({ url: cfg.INTERNAL_DATABASE_URL }, { onConnectionError: onDbConnectionLost('event bus') });
  const selectedTarget = selectTargetStore(cfg, undefined, { onConnectionError: onDbConnectionLost('target database') });
  const { store, engine } = selectedTarget;
  const externalDb = store.db as unknown as Kysely<ExternalSchema>;
  const audit = createAuditStore(internal.db);
  const reportRuns = createReportRunStore(internal.db);
  const reportSchedules = createReportScheduleStore(internal.db);
  // The Administrator holds every permission of an installed plugin, as it holds every CE
  // capability (ruling 4). Granted at install, enable and rollback, and at boot for a plugin
  // installed before this. Removal and disable keep the grants (kept).
  const permissionSync = createPluginPermissionSync({
    catalog: capabilityCatalog,
    roles,
    record: async (actorName, granted) => {
      for (const details of capabilityBackfillEvents(granted)) {
        await recordAuditEvent({ audit, logger }, { actorType: 'system', actorId: null, actorName }, details);
      }
    },
  });
  const plugins = createPluginRegistry({
    blob, internalDb: internal.db, logger, audit, devAllowUnsigned: cfg.MARKETPLACE_DEV_ALLOW_UNSIGNED,
    onChange: permissionSync.onChange,
  });
  // RBAC Task 4: seed the system roles (lab_admin/lab_manager/data_analyst/system_auditor/
  // lab_technician) on every boot. This is deliberately unconditional. It is NOT routed through
  // seedDatabase()/SEED_ON_START (apps/server/src/index.ts), because that flag defaults to false and only guards
  // optional demo/sample data (see seed.ts); a real production install would never seed roles if
  // this depended on it. seedSystemRoles() is idempotent (safe to call on every boot) so this
  // covers a fresh install AND an existing-DB upgrade to this feature identically. Mirrors the
  // migrateWorkflowSecrets best-effort shim further below: wrapped so a
  // pre-migration DB or a transient connection failure logs a warning and never aborts boot.
  const reconciliation = await roles.seedSystemRoles().catch((err) => {
    logger.warn({ err }, 'system-role seed failed');
    return { created: [], granted: [], blocked: [] } as CapabilityReconciliation;
  });
  warnBlockedSystemRoles(logger, reconciliation.blocked);
  // Reconciliation can GRANT a capability without an operator asking — the mechanism that repairs
  // a capability added to the catalog after this install's roles were created. Record it, so the
  // change is traceable rather than appearing as if by magic after an upgrade. recordAuditEvent is
  // already best-effort (safeRecord logs and never throws), so no extra guard is needed.
  for (const details of capabilityBackfillEvents(reconciliation.granted)) {
    await recordAuditEvent({ audit, logger }, { actorType: 'system', actorId: null, actorName: 'boot' }, details);
  }
  // Reading the catalog here also logs, once, any plugin key a newer CE now owns.
  await permissionSync.grantAll('boot').catch((err) => {
    logger.warn({ err }, 'granting installed plugin permissions to the Administrator failed');
  });
  await warnPluginOwnedCeGroups({ db: internal.db, logger }).catch((err) => {
    logger.warn({ err }, 'checking plugin permission groups against CE failed');
  });
  // Data Exposure Task 5: seed column_exposure_policy from HARDCODED_DENY_UNION on every boot —
  // UNCONDITIONAL and best-effort, mirroring the role seed immediately above (NOT routed through
  // seedEssentials()/seedDatabase(), which take a forms/workflows surface with no db handle and are
  // gated behind SEED_ON_START for optional demo data; this is neither). A failure here must never
  // abort boot: the in-memory policy cache built below (`columnPolicy`/`policyCache`) falls back to
  // the same HARDCODED_DENY_UNION per table when a row is missing (registry.ts's `hiddenFor`), so an
  // unseeded or partially-seeded table still denies known PII. seedColumnExposurePolicy is idempotent
  // (ON CONFLICT DO NOTHING), so re-running on every boot is safe.
  await seedColumnExposurePolicy(internal.db).catch((err) => {
    logger.warn({ err }, 'column-exposure-policy seed failed');
  });
  const userProfiles = createUserProfileStore(internal.db);
  // Sync S2: pass referenceCapture so central config authoring lands rows in reference_change_log
  // (the pull endpoint's source). Safe on every node: a lab serves no pull so its log is inert, and
  // the apply path writes tables directly (capture-free) → no re-origination loop.
  const forms = createFormStore(internal.db, referenceCapture);
  const formAccessStore = createFormAccessStore(internal.db as unknown as Kysely<InternalSchema>);
  const formAccessCheck = formAccess({ access: formAccessStore });
  const formEntryStore = createFormEntryStore(internal.db as unknown as Kysely<InternalSchema>);
  const formEntries = createFormEntriesService({
    store: formEntryStore,
    registryRows: () => readScopeRegistryRows(internal.db as unknown as Kysely<InternalSchema>),
    // The FHIR store and the workflow runner are made further down. These run only on a request.
    fhir: { get: (type, id) => canonicalFhirStore.get(type, id) as Promise<Record<string, unknown> | null> },
    runner: { runAndRecord: (...args) => workflowRunner.runAndRecord(...args) },
    audit: (actor, details) => recordAuditEvent({ audit, logger }, actor, details),
    logger,
    users,
  });
  const dashboardAccessStore = createDashboardAccessStore(internal.db as unknown as Kysely<InternalSchema>);
  const dashboardAccessCheck = dashboardAccess({ access: dashboardAccessStore });
  const dataScopes = createUserDataScopeStore(internal.db as unknown as Kysely<InternalSchema>);
  const starterPacks = createStarterPackStore(internal.db);
  // Starter packs are read-only seeded data, rewritten on every boot from
  // `packages/forms/src/samples/starter-packs.ts` so a release that changes one reaches every
  // install. Unconditional and best-effort, like the column-exposure seed above. A failure leaves the
  // builder with no pack to offer, never an install that will not boot. The try also covers
  // `seededStarterPacks()` itself, which throws on a sample field with no rationale.
  try {
    await starterPacks.replaceSeeded(seededStarterPacks());
  } catch (err) {
    logger.warn({ err }, 'starter-pack seed failed');
  }
  const marketplaceInstalls = createMarketplaceInstallStore(internal.db);

  // Canonical persist for the Persist Store workflow node — same wiring as ingest-context.
  const canonicalFhirStore = createFhirStore(internal.db);
  const workflowRelationalWriter = createRelationalWriter(externalDb, engine);
  // Datasets a content pack defines, kept as tables in the warehouse's `dataset` schema.
  const explorerGroups = createExplorerGroupStore(internal.db);
  const warehouseDatasets = createWarehouseDatasetService({
    store: createWarehouseDatasetStore(internal.db), groups: explorerGroups, internalDb: internal.db, warehouseDb: externalDb as unknown as Kysely<any>, engine, logger,
  });
  // Gate enforcement is wired via `validationStrictness`, defined below alongside the rest of the
  // app-settings-backed services — this closure isn't invoked until after bootstrap() returns, so
  // the forward reference resolves by the time a caller actually persists.
  const workflowPersist = async (resources: unknown[], prov: Provenance, extra: { ownedBy?: string } = {}) =>
    persistResources({ fhirStore: canonicalFhirStore, logger }, resources, prov, {
      level: await validationStrictness.get(),
      resolveServiceRequest: (id: string) => canonicalFhirStore.exists('ServiceRequest', id),
      ...(extra.ownedBy !== undefined ? { ownedBy: extra.ownedBy } : {}),
    });
  // The import check's saves. The same path, but a record whose content is already the latest stored
  // version is not written again (item 16): the plugin sends the same Organization with every
  // request, and a check run again over a loaded source would otherwise double the history. No other
  // save skips, so a laboratory that sends the same result twice still records two arrivals.
  const importCheckPersist = async (resources: unknown[], prov: Provenance) =>
    persistResources({ fhirStore: canonicalFhirStore, logger }, resources, prov, {
      level: await validationStrictness.get(),
      resolveServiceRequest: (id: string) => canonicalFhirStore.exists('ServiceRequest', id),
      skipUnchanged: true,
    });
  // A whole page of the import check: each request checked on its own, in order, then one save.
  const importCheckPersistPage = async (requests: Array<{ key: string; resources: unknown[] }>, prov: Provenance) =>
    persistRequests({ fhirStore: canonicalFhirStore, logger }, requests, prov, {
      level: await validationStrictness.get(),
      resolveServiceRequest: (id: string) => canonicalFhirStore.exists('ServiceRequest', id),
      skipUnchanged: true,
    });
  const marketplaceForms = createFormArtifactInstaller({ forms, installStore: marketplaceInstalls, audit });

  // Seed a default marketplace registry from the legacy env vars the first time (table empty),
  // so existing deployments keep working without manual setup. No-op once any row exists.
  try {
    const registriesSeedStore = createRegistryStore(internal.db as unknown as Kysely<InternalSchema>);
    if ((await registriesSeedStore.list()).length === 0) {
      if (cfg.MARKETPLACE_REGISTRY_URL) {
        await registriesSeedStore.create({ id: 'env-http', name: 'Default registry', kind: 'http', location: cfg.MARKETPLACE_REGISTRY_URL });
      } else if (cfg.MARKETPLACE_REGISTRY_DIR) {
        await registriesSeedStore.create({ id: 'env-local', name: 'Local registry', kind: 'local', location: cfg.MARKETPLACE_REGISTRY_DIR });
      }
    }
  } catch (e) {
    logger.warn({ err: e }, 'bootstrap: registry seed skipped (internal DB not ready)');
  }

  const reportingDb = store.db as unknown as Kysely<ExternalSchema>;

  // Reports are now fully data-driven ("reports" table: a design + a bound primary query) — the
  // hardcoded catalog (`@openldr/reporting`'s `catalog.ts`, `getReport`/`reportSummaries`/
  // `ReportDefinition`) was retired in Slice S6 of
  // docs/superpowers/plans/2026-07-09-reports-template-linking.md once its last report
  // (`amr-antibiogram`) was migrated to a fixed-panel data-driven report, and the deprecated
  // `@openldr/report-builder` (PDF-only templates, `source:'builder'`) was retired entirely once
  // Report Designer superseded it. Declared above the `reporting` object so its branch closures
  // (via `dataDrivenReporting`, below) can reference them. `reportRenderDeps.runConnectorSql` reads
  // `workflowServices` lazily at call time (it is declared further down this function) — mirrors
  // the same lazy-read pattern in apps/server/app.ts.
  // referenceCapture: designs are part of the central→lab reference-sync set (a report definition
  // points at one via reports.design_id), so authoring one on central must land a change-log row.
  const reportDesignStore = createReportDesignStore(internal.db, referenceCapture);
  const reportDefStore = createReportStore(internal.db, referenceCapture);
  const syncSites = createSyncSiteStore(internal.db);
  const reportRenderDeps: RunStoredQueryDeps = {
    customQueries: createCustomQueryStore(internal.db),
    // LAZY like runConnectorSql below: `connectorStore` is declared further down this function.
    connectorDialect: (connectorId) => createConnectorDialectLookup(connectorStore)(connectorId),
    runConnectorSql: (input) => {
      const run = workflowServices.runConnectorSql;
      if (!run) throw new Error('connector SQL runner unavailable');
      return run(input);
    },
  };
  const runReportQuery = (queryId: string, values: Record<string, unknown>) =>
    runReportStoredQuery(reportRenderDeps, queryId, values);
  const dataDrivenReporting = createDataDrivenReporting({
    reportDefs: reportDefStore,
    reportDesigns: reportDesignStore,
    runStoredQuery: runReportQuery,
    resolveDesignTables,
    renderReportDesignPdf,
    // ⚠ LAZY on purpose: `labIdentity` is constructed further down this same function (it needs
    // `appSettings`), so naming it directly here is a temporal-dead-zone throw at boot. The arrow
    // is only invoked during a render, long after createAppContext has returned.
    labIdentity: { tokens: () => labIdentity.tokens() },
  });


const reporting: ReportingApi = {
    // Catalog-only, synchronous by design (see the 2026-07-05 phase4 spec's "Sync `list()`
    // untouched" note — report-scheduler.ts/plugin-broker.ts/CLI `report list` are its only
    // consumers). Now that the catalog is empty, this always returns []; those consumers already
    // tolerate a missing definition (falling back to the raw id/no date-range default). `listAll()`
    // (async) is what /api/reports and the Reports page use.
    list: () => [],
    listAll: () => dataDrivenReporting.listAllDataDriven(),
    findSummary: (id) => dataDrivenReporting.findSummaryDataDriven(id),
    eventSources: () => eventSourceCatalog().map((s) => ({ id: s.id, name: s.name, columns: s.columns })),
    async run(id, rawParams) {
      if (await reportDefStore.get(id)) return dataDrivenReporting.runDataDriven(id, rawParams);
      throw new ReportNotFoundError(id);
    },
    async runEventSource(id, window) {
      const src = getEventSource(id);
      if (!src) throw new ReportNotFoundError(id);
      return src.run(reportingDb, window);
    },
    async renderPdf(id, rawParams) {
      if (await reportDefStore.get(id)) return dataDrivenReporting.renderDataDriven(id, rawParams);
      throw new ReportNotFoundError(id);
    },
    async options(id) {
      if (await reportDefStore.get(id)) return dataDrivenReporting.optionsDataDriven(id);
      throw new ReportNotFoundError(id);
    },
  };

  const reportScheduler = createReportScheduler({
    reporting,
    blob,
    schedules: reportSchedules,
    logger,
  });
  const reportScheduleService = createReportScheduleService({
    schedules: reportSchedules, reporting, eventing, scheduler: reportScheduler, logger,
    audit: (actor, details) => recordAuditEvent({ audit, logger }, actor, details),
  });

  const dashboardStore = createDashboardStore(internal.db, referenceCapture);
  // Data Exposure Task 5: the column_exposure_policy store + an in-memory cache of it, loaded ONCE
  // here (after the unconditional seed above, so a fresh/upgraded install's seeded rows are already
  // reflected in the first load) and re-read only on explicit reloadColumnPolicy() calls (e.g. after
  // the Settings→Data Exposure save route writes through `columnPolicy`). The hot path — models(),
  // joinableTables(), query(), compileSql() — reads `policyCache` only, never the DB, per request.
  // The initial load is wrapped best-effort like the seed above: a transient DB failure (or, in this
  // package's own health-check test, a deliberately unreachable INTERNAL_DATABASE_URL) must not abort
  // boot — an empty cache still falls back to HARDCODED_DENY_UNION per table (registry.ts's
  // `hiddenFor`), so known PII stays denied either way.
  const columnPolicy = createColumnPolicyStore(internal.db);
  let policyCache: ColumnPolicy = new Map();
  const reloadColumnPolicy = async (): Promise<void> => {
    policyCache = await columnPolicy.load();
  };
  await reloadColumnPolicy().catch((err) => {
    logger.warn({ err }, 'column-exposure-policy cache load failed; falling back to HARDCODED_DENY_UNION per table');
  });
  // The register rows a data limit is resolved against (roles part 3).
  const scopeRegistryRows = () => readScopeRegistryRows(internal.db as unknown as Kysely<InternalSchema>);
  // The register codes studio orders and reports carry in the warehouse (review E1).
  const scopeUsedRegistryCodes = async (): Promise<string[]> => {
    const requests = await reportingDb.selectFrom('lab_requests').select('requester_code as code').distinct()
      .where('requester_system', '=', FACILITY_REGISTRY_SYSTEM).where('requester_code', 'is not', null).execute();
    const labs = await reportingDb.selectFrom('diagnostic_reports').select('performer as code').distinct()
      .where('performer_system', '=', FACILITY_REGISTRY_SYSTEM).where('performer', 'is not', null).execute();
    return [...new Set([...requests, ...labs].map((r) => String(r.code)))];
  };
  // A dataset's columns, read from the warehouse catalog. Null when there is no such dataset.
  const readDatasetColumns = async (name: string): Promise<DatasetColumn[] | null> => {
    const r = await sql<{ name: string; type: string }>`select column_name as name, data_type as type from information_schema.columns where table_schema = ${DATASET_SCHEMA} and table_name = ${name} order by ordinal_position`.execute(reportingDb);
    return r.rows.length ? r.rows : null;
  };
  const runDashboardQuery = async (q: WidgetQuery, scope?: DataScope): Promise<ReportResult> => {
    let data;
    // A limited user never runs SQL: a placeholder cannot guarantee the limit (roles part 3).
    if (scope?.limited && q.mode !== 'builder') throw new DashboardQueryError(NO_SCOPE_LINK);
    if (q.mode === 'builder') {
      const model = getModel(q.model);
      if (!model) throw new DashboardQueryError(`unknown model: ${q.model}`);
      if (scope?.limited && !model.scopeLink) throw new DashboardQueryError(NO_SCOPE_LINK);
      const limit = scope ? await resolveDataScope({ registryRows: scopeRegistryRows, usedRegistryCodes: scopeUsedRegistryCodes }, scope) : undefined;
      data = await runBuilderQuery(reportingDb, model, q, policyCache, {
        timeoutMs: await numberSettings.get('dashboard.sql_timeout_ms'),
        rowCap: await numberSettings.get('dashboard.sql_row_cap'),
        withDeadline: selectedTarget.withQueryTimeout,
      }, cfg.TARGET_STORE_ADAPTER === 'mssql' ? 'mssql' : cfg.TARGET_STORE_ADAPTER === 'mysql' ? 'mysql' : 'postgres', limit);
    } else if (q.mode === 'dataset') {
      // A saved dataset charted as it is (Y2). Datasets are built on a PostgreSQL warehouse only.
      if (cfg.TARGET_STORE_ADAPTER !== 'pg') throw new DashboardQueryError('datasets need a PostgreSQL warehouse');
      const rowCap = await numberSettings.get('dashboard.sql_row_cap');
      const timeoutMs = await numberSettings.get('dashboard.sql_timeout_ms');
      data = await runDatasetWidget({
        columns: readDatasetColumns,
        run: (sql) => runSqlQuery(reportingDb, sql, { timeoutMs, rowCap, withDeadline: selectedTarget.withQueryTimeout }, 'postgres'),
      }, q, rowCap);
    } else {
      // `q.sql` is the STORED template verbatim (the client sends resolved filter `values`
      // separately and the server applies the substitution). Vet the untouched template against
      // the SQL persisted on stored dashboards so filtered widgets still match. Execution is
      // allowed only when the flag is on OR the template is vetted (first-party/admin-authored).
      const vetted = collectVettedSqlTemplates(await dashboardStore.list());
      const sqlEnabled = await featureFlags.get('dashboard.raw_sql');
      if (!isSqlExecutionAllowed(sqlEnabled, q.sql, vetted)) {
        throw new DashboardQueryError('raw SQL widgets are disabled');
      }
      const engine: SqlDialect = cfg.TARGET_STORE_ADAPTER === 'mssql' ? 'mssql' : cfg.TARGET_STORE_ADAPTER === 'mysql' ? 'mysql' : 'postgres';
      // A refused template or statement answers 400. An error from the database stays as it is.
      data = await runSqlQuery(reportingDb, checkedWidgetSqlToRun(q, engine), {
        timeoutMs: await numberSettings.get('dashboard.sql_timeout_ms'),
        rowCap: await numberSettings.get('dashboard.sql_row_cap'),
        withDeadline: selectedTarget.withQueryTimeout,
      }, engine);
    }
    return { ...data, meta: { generatedAt: new Date().toISOString(), rowCount: data.rows.length } };
  };
  // Builder→SQL eject: compile the builder query the same way `runDashboardQuery` does, but
  // return the SQL text (parameters inlined as readable literals) instead of running it.
  const compileDashboardSql = async (q: Extract<WidgetQuery, { mode: 'builder' }>): Promise<string> => {
    const model = getModel(q.model);
    if (!model) throw new DashboardQueryError(`unknown model: ${q.model}`);
    const { sql: compiledSql, parameters } = compileBuilderQuery(reportingDb, model, q, policyCache).compile();
    return formatSql(compiledSql, parameters);
  };
  const dashboards: DashboardsApi = {
    store: dashboardStore,
    models: (scope?: DataScope) => {
      const all = modelsForClient(undefined, policyCache);
      return scope?.limited ? all.filter((m) => getModel(m.id)?.scopeLink) : all;
    },
    joinableTables: () => joinableTablesForClient(policyCache),
    datasets: async (scope?: DataScope) => {
      if (scope?.limited || cfg.TARGET_STORE_ADAPTER !== 'pg') return [];
      const out: { name: string; columns: DatasetColumn[] }[] = [];
      for (const d of await warehouseDatasets.list()) {
        if (d.deleting || d.builtAt === null) continue;
        const columns = await readDatasetColumns(d.name);
        if (columns) out.push({ name: d.name, columns });
      }
      return out;
    },
    query: runDashboardQuery,
    compileSql: compileDashboardSql,
    columnPolicy,
    reloadColumnPolicy,
  };
  const workflowStore = createWorkflowStore(internal.db);
  const workflowRuns = createWorkflowRunStore(internal.db);
  const workflowSchedules = createWorkflowScheduleStore(internal.db);
  // Resolve webhook paths and credentials from shared state on every request.
  const workflowSecrets = createWorkflowSecretStore(internal.db);
  const workflowWebhooks = createSharedWebhookResolver({
    findByPath: (path) => workflowStore.findByWebhookPath(path),
    resolveRef: (ref) => workflowSecrets.resolveIfAvailable(ref, cfg.SECRETS_ENCRYPTION_KEY),
  });
  const workflowDatasets = createWorkflowDatasetStore(internal.db);

  const ingestBatches = createBatchStore(internal.db);
  const persistedEvent = async (correlationId: string) => {
    const row = await internal.db.selectFrom('outbox_events')
      .select(['payload', 'created_at'])
      .where('batch_id', '=', correlationId)
      .where('type', '=', 'data.persisted')
      .orderBy('created_at', 'asc')
      .executeTakeFirst();
    if (!row) return null;
    const p = (typeof row.payload === 'string' ? JSON.parse(row.payload) : row.payload) as { count?: number; resourceTypes?: string[] };
    return { at: String(row.created_at), count: p.count ?? 0, resourceTypes: p.resourceTypes ?? [] };
  };
  const activity = createActivityService({
    runs: workflowRuns, batches: ingestBatches, persistedEvent,
    // An import saves records without a workflow run, so Activity reads the import runs too.
    // `imports` is created further down; this only runs once a request asks for the list.
    importRuns: async () => {
      const out: ImportRun[] = [];
      for (const p of await imports.importers()) out.push(...await imports.list(p.id));
      return out;
    },
    // A copy stores source rows and starts no workflow run either. Counts and states only: a set's
    // cursor is a source key, and copyForActivity leaves it out.
    importCopies: async () => {
      const out: ActivityCopyRun[] = [];
      for (const p of await importCopies.copiers()) out.push(...(await importCopies.list(p.id)).map(copyForActivity));
      return out;
    },
    // A check run saves records and starts no workflow run. Counts and states only.
    importChecks: async () => {
      const out: ActivityCheckRun[] = [];
      for (const p of await importChecks.checkers()) out.push(...(await importChecks.list(p.id)).map(checkForActivity));
      return out;
    },
    // `openldr ingest` saves a batch with no workflow run (bug 14). The newest 100, newest first.
    ingestBatches: () => ingestBatches.list(),
  });

  const health = new HealthRegistry();
  health.register({ name: 'auth', check: () => auth.healthCheck() });
  health.register({ name: 'blob', check: () => blob.healthCheck() });
  health.register({ name: 'eventing', check: () => eventing.healthCheck() });
  health.register({ name: 'target-store', check: () => store.healthCheck() });

  const termDb = internal.db as unknown as Kysely<InternalSchema>;
  const termFhirStore = createFhirStore(termDb);
  const termStore = createTerminologyStore(termDb, termFhirStore);
  const termProjection = {
    async saveValueSetResource(resource: Record<string, unknown>): Promise<string> {
      const saved = await termFhirStore.save(resource as never);
      return (saved as { id?: string })?.id ?? String((resource as { id?: string }).id ?? '');
    },
    async registerSystem(url: string, version: string | null, kind: string, resourceId: string): Promise<void> {
      await termStore.saveSystem(url, version, kind, resourceId);
    },
    async deleteValueSetResource(url: string, id: string): Promise<void> {
      // Delete the canonical FHIR resource FIRST: fhirStore.delete() writes an op:'delete'
      // change_log row, which is what makes the projection cycle actually clear this value
      // set's terminology_codes rows (applyProjection -> relationalWriter.deleteById on a
      // getWithProvenance miss). Deleting only terminology_systems (as this used to) left the
      // canonical fhir.fhir_resources row — and therefore the projected codes — orphaned
      // forever, and a later reprojectAll would resurrect them.
      // NOTE: keep this in lockstep with the twin implementation in
      // packages/bootstrap/src/terminology-context.ts — a previous slice in this repo was
      // bitten by exactly these two drifting apart.
      await termFhirStore.delete('ValueSet', id);
      await termDb.deleteFrom('terminology_systems').where('url', '=', url).execute();
    },
  };
  // Sync S3: pass referenceCapture so central terminology-metadata authoring (publishers /
  // coding_systems / term_mappings) lands rows in reference_change_log for labs to pull.
  const termAdmin = createTerminologyAdminStore(termDb, termProjection, referenceCapture);
  const termOntologyStore = createOntologyStore(termDb);
  const termOntology = createOntologyApi(termOntologyStore, termDb);
  const loaderStore: LoaderStore = {
    upsertConcepts: (r) => termStore.upsertConcepts(r),
    upsertMapElements: (r) => termStore.upsertMapElements(r),
    // Sync S3: loaders call this once at import completion; wire it to the bulk change signal.
    markSystemChanged: (url) => markTerminologyChanged(termDb, url),
    saveResource: (res) => termFhirStore.save(res as never),
    saveSystem: async (url, version, kind, id, meta) => {
      await termStore.saveSystem(url, version, kind, id);
      if (kind === 'CodeSystem') {
        try {
          await termAdmin.codingSystems.upsertByUrl(codeSystemProjection(url, version, meta));
        } catch (e) {
          console.warn('[terminology] coding_systems projection failed:', redact(e instanceof Error ? e.message : String(e)));
        }
      }
    },
  };
  const terminology: AppContext['terminology'] = {
    ops: createOperations({
      getConcept: (s, c) => termStore.getConcept(s, c),
      findConcepts: (q) => termStore.findConcepts(q),
      countConcepts: (q) => termStore.countConcepts(q),
      getResourceByUrl: withLabTestsList(termDb, (u) => termStore.getResourceByUrl(u)),
      translate: (q) => termStore.translate(q),
      // The bundled FHIR catalog's codes are stored, not loaded as concepts (register-fhir-catalog.ts).
      storedExpansion: catalogStoredExpansion(termAdmin),
    }),
    admin: termAdmin,
    ontology: termOntology,
    loaders: {
      loinc: (dir, acceptLicense) => loadLoinc(dir, { acceptLicense }, loaderStore),
      amr: (p) => loadWhonetAmr(p, loaderStore),
      // A CodeSystem import re-expands the ValueSets built on its system (reexpand-value-sets.ts).
      resource: createResourceLoader(termAdmin, loaderStore),
    },
    async ingestOntologyWithConcepts(systemType, systemId, dir, onProgress) {
      const url = canonicalSystemUrl(systemType);
      if (!url) throw new Error(`unsupported system type: ${systemType}`);
      let conceptsLoaded = 0;
      const conceptSink = async (rows: Parameters<LoaderStore['upsertConcepts']>[0]) => {
        await loaderStore.upsertConcepts(rows);
        conceptsLoaded += rows.length;
      };
      await buildOntologyDistribution(
        systemId, dir, termOntologyStore,
        (p) => onProgress({ phase: p.phase, processed: p.processed, total: p.total }),
        { conceptSink, expectedType: systemType as OntologyType },
      );
      // Registration tail — same as loadLoinc: make the terms queryable + fire the sync signal.
      const ref = await loaderStore.saveResource({ resourceType: 'CodeSystem', url, name: deriveSystemCode(url), status: 'active', content: 'not-present' });
      await loaderStore.saveSystem(url, null, 'CodeSystem', ref.id);
      await loaderStore.markSystemChanged(url);
      return { conceptsLoaded };
    },
  };

  // Built before the catalog, so a catalog change can ask for a test_map rebuild (test mapping spec 4.3).
  const testMapping = createTestMapping({ internalDb: termDb, externalDb, admin: termAdmin, logger });
  const testCatalog = createTestCatalog({
    db: termDb, admin: termAdmin, ops: terminology.ops,
    onChanged: () => { void testMapping.requestRebuild(); },
    // LAZY on purpose: `labIdentity` is built further down this function. The arrow runs only when a
    // bench asks for parameters, after createAppContext has returned.
    labCountry: () => labCountry(labIdentity),
  });
  // A changed LOINC link changes the loinc column of test_map's result rows.
  const resultFields = createResultFields({ db: termDb, admin: termAdmin, onChanged: () => { void testMapping.requestRebuild(); } });
  const loincHints = createLoincHints({ db: termDb, admin: termAdmin, ops: terminology.ops, ontology: termOntologyStore, resultFields });
  const patientIdentifierSystems = createPatientIdentifierSystems({ internalDb: termDb, externalDb, admin: termAdmin });
  const patientIndex = createPatientIndex({
    externalDb, systems: patientIdentifierSystems, engine,
    registerFacilityNames: async (ids) => {
      const rows = await termDb.selectFrom('facility_registry').select(['id', 'name']).where('id', 'in', ids).execute();
      return new Map(rows.map((r) => [r.id, r.name]));
    },
  });
  const patientDuplicates = createPatientDuplicates({ internalDb: termDb, externalDb, index: patientIndex, systems: patientIdentifierSystems });

  // Task 6: terminology distribution ingest — job store (queue/claim/progress/retain-latest) +
  // the polling worker that drains it. `runIngest` streams+extracts the uploaded zip to a fresh
  // scratch dir per job (cleaned up unconditionally, including on a mid-extract throw — see
  // `downloadAndExtract`'s own note on why its returned `cleanup()` can't be relied on for that
  // case) and hands the extracted dir to the orchestrator, which loads flat concepts before
  // building the ontology tree over the same `terminology` context used by the admin routes.
  const terminologyJobs = createTerminologyIngestJobStore(internal.db);
  const terminologyWorkDirBase = cfg.TERMINOLOGY_WORK_DIR ?? tmpdir();
  // ⛔ Built only where it drains the queue. See `AppContextOptions.runTerminologyIngestWorker`.
  const jobInterruptions = createJobInterruptionStore(internal.db);
  // When this process started: a job silent since before then was cut by a restart.
  const processStartedAt = new Date();
  const interruptionDeps = { store: jobInterruptions, now: () => new Date() };
  const terminologyIngestWorker = createTerminologyIngestWorkerIfEnabled(opts.runTerminologyIngestWorker === true, {
    jobs: terminologyJobs,
    interruptions: interruptionDeps,
    processStartedAt,
    blob,
    audit,
    codingSystems: terminology.admin.codingSystems,
    workDirBase: terminologyWorkDirBase,
    logger,
    runIngest: createRunIngest({ blob, terminology, workDirBase: terminologyWorkDirBase }),
  });

  // Task 4 (facility durable updates): job store (queue/claim/progress) + the polling worker that
  // drains it, wired to the SAME ReconcileDeps shape the facilities routes/CLI already build (see
  // `reconcileDeps(ctx)` in apps/server/src/facilities-routes.ts) rather than a second one. The two
  // runner closures themselves live in `createFacilityJobRunners` (facility-job-runners.ts), not
  // inline here, so they are unit-testable independent of standing up this whole app context.
  const facilityJobs = createFacilityJobStore(internal.db);
  // ⛔ Built only where it drains the queue. See `AppContextOptions.runFacilityJobWorker`.
  const facilityJobWorker = createFacilityJobWorkerIfEnabled(opts.runFacilityJobWorker === true, {
    jobs: facilityJobs,
    interruptions: interruptionDeps,
    processStartedAt,
    ...createFacilityJobRunners({
      internalDb: internal.db, externalDb, admin: termAdmin,
      publishFacilityMap, projectRegistryRows,
    }),
    logger,
  });

  // A2b Task 4: the background facility import. The upload route streams a national register into
  // blob storage and mints a `queued` run; this worker claims it, reads the file back, and validates
  // it through the SAME `importFacilities` the inline route calls — `importDeps` is deliberately the
  // shape that route builds (see `deps` in apps/server/src/facilities-routes.ts's import handler), so
  // an uploaded register and a pasted one cannot disagree about what a file means.
  //
  // ⚠ The run store is built here rather than taken from `AppContext`: the routes and the CLI each
  // construct their own over the same `internal.db` (a stateless wrapper), and the worker is the only
  // consumer inside this package.
  //
  // ⛔ AND IT IS BUILT ONLY IN A PROCESS THAT DRAINS THE QUEUE. Constructing this worker sweeps
  // stale runs and arms a poll timer; every `openldr` CLI command builds an `AppContext`, so an
  // unconditional construction here put that sweep in every CLI process — against the same database
  // a live server is mid-apply on. See `createFacilityImportWorkerIfEnabled`. The facility job
  // worker above is gated the same way (`runFacilityJobWorker`), and so is the terminology worker
  // (`runTerminologyIngestWorker`).
  const facilityImportRuns: FacilityImportRunStore = createFacilityImportRunStore(internal.db);
  const facilityImportWorker = createFacilityImportWorkerIfEnabled(opts.runFacilityImportWorker === true, {
    interruptions: interruptionDeps,
    processStartedAt,
    runs: facilityImportRuns,
    blob,
    // ⛔ `audit` belongs on BOTH this literal and the worker's own `audit` below, and they are not the
    // same event (whole-branch Critical 2). This one reaches `importFacilities`' Task 7 per-facility
    // `facility.import.row` writes — the events `GET /api/facilities/:id/history` reads back; the one
    // below records the register-scoped `facility.import` summary for the run as a whole. Omitting it
    // here left the background upload door — the door most national registers actually come through —
    // writing no per-row history at all, while `importFacilities` logged that the write was unaudited.
    importDeps: { db: internal.db, capture: referenceCapture, admin: termAdmin, facilityJobs, audit, logger },
    // The SAME value the upload route enforces on the transfer, so a file this server accepted is
    // always one the worker can read back. Wired rather than left to the worker's own default
    // precisely so an operator who tunes the cap moves both ceilings at once.
    maxBufferBytes: cfg.FACILITY_IMPORT_MAX_UPLOAD_BYTES,
    // A2b Task 5: an APPLIED import is an actor-attributable rewrite of a national register, so it
    // records the same `facility.import` entry the inline route and the CLI write. Without this the
    // background path would be the one door an import can come through unaudited.
    audit,
    logger,
  });

  // FAC-P0-07: `facility_map` is keyed on the raw observed wire tuple
  // (source_system, performer_system, source_code) as of migration 015. That migration relabels the
  // rows it finds but CANNOT create the ones a namespace split needs — `facilityMapId` returns the
  // readable `feed|namespace|code` string while it fits `MAX_ID_LENGTH` and a djb2 hash once it does
  // not, and neither that length branch nor the hash is expressible in portable SQL — so the fan-out
  // has to come from a real rebuild.
  //
  // Unconditional and best-effort on every boot, mirroring `seedColumnExposurePolicy` above rather
  // than `seedEssentials`, which is a forms/workflows surface with no db handle and is gated behind
  // SEED_ON_START. Costs at most one job per boot: a rebuild that is still queued absorbs this one.
  //
  // It also keeps the Facilities chip honest across an upgrade. `facilityHealth` derives `stale`
  // from `facility_registry`/`term_mappings` mutation times, and a schema change touches neither —
  // so without this an upgraded install would read "Current" over a dimension of obsolete grain.
  // A pending rebuild makes it read "Updating", which is true.
  //
  // Server boot only: a CLI command is not an upgrade, and enqueueing here made every CLI
  // invocation queue a full rebuild for the server to run.
  if (opts.runFacilityJobWorker === true) {
    await facilityJobs.enqueue({ kind: 'facility-map-rebuild', requestedBy: 'boot' }).catch((err) => {
      logger.warn({ err }, 'boot facility-map-rebuild enqueue failed');
    });
    // Fills test_map once after an upgrade, and repairs it after a failed rebuild. Inline and cheap:
    // a few thousand rows at most. Server boot only, for the same reason as the facility rebuild.
    void testMapping.requestRebuild();
  }

  const connectorStore = createConnectorStore(internal.db);
  const packItems = createPackItemStore(internal.db);
  // Read only, for a pack's needs step. The plugin runtime keeps its own store over the same table.
  const pluginRows = createPluginStore(internal.db);
  // Built here, not beside `marketplaceForms`: it needs the terminology loaders, `facilityJobs` and `connectorStore`.
  const marketplacePacks = createContentPackInstaller({
    installStore: marketplaceInstalls,
    trustStore: createTrustStore(internal.db),
    audit,
    logger,
    ceVersion: CE_VERSION,
    // Reuse the id registered for the URL, so a reinstall replaces the resource and its codes.
    loadResource: async (json, packId) => terminology.loaders.resource(await withRegisteredResourceId(termDb, json), { origin: 'pack', originRef: packId }),
    checkResource: (json) => { checkTerminologyResource(json); },
    checkQueries: checkCustomQueryFile,
    checkDatasets: (ownerPack, tables) => warehouseDatasets.check(ownerPack, tables),
    installDatasets: (ownerPack, tables) => warehouseDatasets.install(ownerPack, tables),
    importQueries: (file, packId) => importPackQueries({
      db: internal.db, connectors: connectorStore,
      // The locks a dataset save takes, so a pack never replaces a query whose dataset is being saved.
      lockQueries: (ids, fn) => withAdvisoryLocks(cfg.INTERNAL_DATABASE_URL, ids.map(queryLockKey), fn),
    }, file, packId),
    register: (input) => importFacilityRegisterCsv(
      { db: internal.db, capture: referenceCapture, admin: termAdmin, facilityJobs, audit, logger }, input),
    previewLinkMatching: async (registerUrl) => {
      const out = await linkMatchingFacilityCodes(
        { internalDb: internal.db, externalDb, admin: termAdmin }, { registerUrl, apply: false });
      if (!out.ok) return { ok: false, reason: out.reason, error: out.error };
      return { ok: true, wouldLink: out.result.counts.linked };
    },
    linkMatching: async (registerUrl) => {
      const out = await linkMatchingFacilityCodes(
        { internalDb: internal.db, externalDb, admin: termAdmin }, { registerUrl, apply: true });
      if (!out.ok) return { ok: false, error: out.error };
      if (out.result.applied && out.result.counts.linked > 0) {
        // The mappings are saved. A lost enqueue must not fail the step: a re-run would find every pair
        // linked and enqueue nothing. Logged, because a lost enqueue leaves the report dimension stale.
        try {
          await facilityJobs.enqueue({ kind: 'facility-map-rebuild', requestedBy: 'content-pack' });
        } catch (err) {
          logger.error({ err, registerUrl }, 'failed to enqueue a facility-map-rebuild job after a content pack linked facility codes');
        }
      }
      return { ok: true, counts: out.result.counts };
    },
    planTestMappings: (mappings, level) => testMapping.planPack(mappings, level),
    applyTestMappings: (mappings, level) => testMapping.applyPack(mappings, level),
    profile: {
      packItems,
      roles,
      layouts: {
        list: () => listLayouts(internal.db),
        save: (id, input, actor) => saveLayout(internal.db, id, input, actor),
        remove: (id) => deleteLayout(internal.db, id),
      },
      capabilityKeys: () => capabilityCatalog.keys(),
      roleMembers: (roleId) => roleMemberNames(internal.db, roleId),
      forms: packFormDeps({ forms, access: formAccessStore, roles }),
      installedVersion: (bundleId) => installedBundleVersion({ plugins: pluginRows, installs: marketplaceInstalls }, bundleId),
    },
  });
  const appSettings = createAppSettingsStore(internal.db, referenceCapture);
  const featureFlags = createFeatureFlags(appSettings);
  const workflowHosts = createWorkflowHosts({
    appSettings,
    serverList: cfg.WORKFLOW_HTTP_ALLOWLIST,
    listenHost: cfg.LISTEN_HOST,
    port: cfg.PORT,
    audit: async (action, actor, detail) => {
      try {
        await audit.record({ ...actor, action, entityType: 'workflow_http_host', entityId: detail, metadata: {} });
      } catch (err) {
        // The setting is already changed. This line is the durable record of who changed what.
        logger.error(
          { action, detail, actorType: actor.actorType, actorId: actor.actorId, actorName: actor.actorName, error: err instanceof Error ? err.message : String(err) },
          'workflow hosts changed, but the audit record failed',
        );
        throw err;
      }
    },
  });
  const numberSettings = createNumberSettings(appSettings);
  const validationStrictness: ValidationStrictness = createValidationStrictness(appSettings);
  // The country list is read on each save that sets a country, so a list loaded later counts.
  const labIdentity = createLabIdentity(appSettings, { countries: () => countryCodes(terminology.ops) });
  // Reads/writes the discrete `update.*` keys. Built on every context — the CLI reads the same
  // state — but NOTHING polls from here; the API server process arms the timer (see
  // apps/server/src/index.ts), the way every other background runner is armed.
  const updateCheck = createUpdateCheck(appSettings);
  // Backups write into the api's own `backups` volume and read the mounted .env. A process without
  // both (dev, tests, the CLI's local mode, an install on an older docker-compose.yml) gets a service
  // that says backups need this release's compose file.
  const backups: BackupService = backupsAvailable()
    ? createBackupService({
      root: BACKUP_ROOT,
      io: createBackupIo(cfg),
      settings: appSettings,
      audit: (actor, details) => recordAuditEvent({ audit, logger }, actor, details),
      lock: (fn) => internal.db.connection().execute(async (conn) => {
        const got = await sql<{ ok: boolean }>`select pg_try_advisory_lock(${BACKUP_LOCK}) as ok`.execute(conn);
        if (!got.rows[0]?.ok) throw new BackupBusyError();
        try { return await fn(); } finally { await sql`select pg_advisory_unlock(${BACKUP_LOCK})`.execute(conn); }
      }),
      // A bigint advisory key is stored as classid (high 32 bits) and objid (low 32), objsubid 1.
      lockHeld: async () => {
        const r = await sql<{ held: boolean }>`select exists (select 1 from pg_locks where locktype = 'advisory' and granted and objsubid = 1 and (classid::bigint << 32) + objid::bigint = ${BACKUP_LOCK}) as held`.execute(internal.db);
        return Boolean(r.rows[0]?.held);
      },
      runningKey: cfg.SECRETS_ENCRYPTION_KEY,
      cfg,
      logger,
    })
    : unavailableBackups();
  const facilityRegistry = createFacilityRegistryStore(internal.db, referenceCapture);
  const reportCategories = createReportCategoriesService(appSettings);
  const connectorSqlRunner = createConnectorSqlRunner({ connectors: connectorStore, secretsKey: cfg.SECRETS_ENCRYPTION_KEY });
  const connectorMongoRunner = createConnectorMongoRunner({ connectors: connectorStore, secretsKey: cfg.SECRETS_ENCRYPTION_KEY });
  const connectorRedisRunner = createConnectorRedisRunner({ connectors: connectorStore, secretsKey: cfg.SECRETS_ENCRYPTION_KEY });
  const connectorEmailRunner = createConnectorEmailRunner({ connectors: connectorStore, secretsKey: cfg.SECRETS_ENCRYPTION_KEY });
  const connectorSftpRunner = createConnectorSftpRunner({ connectors: connectorStore, secretsKey: cfg.SECRETS_ENCRYPTION_KEY });

  const workflowServices: WorkflowServices = {
    // Bug 12: not through dashboards.query, whose Dashboard raw SQL switch blocked this node while
    // the Postgres node ran the same SELECT through the default warehouse connector. The dashboard
    // SQL bounds still apply. See workflow-sql.ts.
    runSql: createWorkflowSql({
      db: reportingDb,
      bounds: async () => ({
        timeoutMs: await numberSettings.get('dashboard.sql_timeout_ms'),
        rowCap: await numberSettings.get('dashboard.sql_row_cap'),
      }),
      withDeadline: selectedTarget.withQueryTimeout,
      engine: cfg.TARGET_STORE_ADAPTER === 'mssql' ? 'mssql' : cfg.TARGET_STORE_ADAPTER === 'mysql' ? 'mysql' : 'postgres',
    }),
    fhirQuery: async (resourceType, limit) => ({
      resources: (await termFhirStore.listByType(resourceType, limit)).map((x) => x.resource),
    }),
    // The rule is read on every call, so a host an administrator removes is refused at once.
    httpFetch: async (req) => guardedFetch(req, await workflowHosts.rule()),
    materializeDataset: async (name, columns, rows, workflowId) => {
      await workflowDatasets.upsertByName({ name, columns, rows, rowCount: rows.length, workflowId });
      if ((await featureFlags.get('workflow.dataset_publish_enabled')) && cfg.TARGET_STORE_ADAPTER === 'pg') {
        const table = datasetTableName(name);
        const ident = sql.table(table);
        await store.transaction(async (trx) => {
          await sql`drop table if exists ${ident}`.execute(trx);
          await sql`create table ${ident} (data jsonb not null)`.execute(trx);
          if (rows.length) {
            // Bound-parameter form: Kysely sends the JSON string as a parameter (no sql.lit).
            await sql`insert into ${ident} (data) select * from jsonb_array_elements(${JSON.stringify(rows)}::jsonb)`.execute(trx);
          }
        });
        await workflowDatasets.markPublished(name, table);
        return { dataset: name, rowCount: rows.length };
      }
      return { dataset: name, rowCount: rows.length };
    },
    loadDataset: async (name) => {
      const d = await workflowDatasets.getByName(name);
      if (!d) throw new Error(`Dataset not found: ${name}`);
      return { columns: d.columns, rows: d.rows };
    },
    exportArtifact: async ({ format, filename, title, columns, rows }) => {
      let bytes: Buffer;
      let contentType: string;
      const ext = format;
      if (format === 'pdf') {
        bytes = await renderReportPdf({ title: title ?? 'Workflow Export', generatedAt: new Date().toISOString(), params: {}, columns, rows });
        contentType = 'application/pdf';
      } else if (format === 'xlsx') {
        const data = rows.map((r) => Object.fromEntries(columns.map((c) => [c.label, r[c.key] ?? ''])));
        const ws = XLSX.utils.json_to_sheet(data);
        const wb = XLSX.utils.book_new();
        XLSX.utils.book_append_sheet(wb, ws, 'Export');
        bytes = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }) as Buffer;
        contentType = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
      } else {
        bytes = Buffer.from(toCsv(columns, rows), 'utf8');
        contentType = 'text/csv';
      }
      const objectKey = `workflow-artifacts/${randomUUID()}/${filename ?? `export.${ext}`}`;
      await blob.put(objectKey, bytes, contentType);
      return { objectKey, format, byteSize: bytes.length };
    },
    readBinary: async (objectKey) => blob.get(objectKey),
    writeBinary: async ({ bytes, fileName, contentType }) => {
      if (bytes.byteLength > cfg.WORKFLOW_FILE_MAX_BYTES) {
        throw new Error(`file exceeds the ${cfg.WORKFLOW_FILE_MAX_BYTES}-byte limit`);
      }
      const safe = (fileName.split(/[\\/]/).pop() ?? 'output').replace(/[^A-Za-z0-9._-]/g, '_').slice(0, 128) || 'output';
      const objectKey = `workflow-artifacts/${randomUUID()}/${safe}`;
      await blob.put(objectKey, bytes, contentType);
      return { objectKey, contentType, fileName: safe, byteSize: bytes.byteLength };
    },
    // One place for every report, dashboard and Query page run: a dataset that is not built yet
    // reads as a plain sentence, not as PostgreSQL's missing-relation error.
    runConnectorSql: (input) => withDatasetMessage(() => connectorSqlRunner(input)),
    runConnectorMongo: (input) => connectorMongoRunner(input),
    runConnectorRedis: (input) => connectorRedisRunner(input),
    runConnectorEmail: (input) => connectorEmailRunner(input),
    runConnectorSftp: (input) => connectorSftpRunner(input),
    resolveSecret: async ({ connectorId, key }) => {
      const config = await connectorStore.getDecryptedConfig(connectorId, cfg.SECRETS_ENCRYPTION_KEY);
      return config[key];
    },
    // SEC-06: open a sealed workflow-secret ref → plaintext (used by the HTTP node for a
    // ref-valued config.headers blob). Throws on unknown id / unset key (fail-closed).
    resolveWorkflowSecret: (ref) => workflowSecrets.resolve(ref, cfg.SECRETS_ENCRYPTION_KEY),
  };
  const workflowRunner = createWorkflowTriggerRunner({
    store: workflowStore, runs: workflowRuns, schedules: workflowSchedules,
    webhooks: workflowWebhooks, runWorkflow, logger,
    codeLimits: { timeoutMs: cfg.WORKFLOW_CODE_TIMEOUT_MS, memoryMb: cfg.WORKFLOW_CODE_MEMORY_MB, enabled: cfg.WORKFLOW_CODE_ENABLED },
    loopMaxItems: cfg.WORKFLOW_LOOP_MAX_ITEMS,
    services: workflowServices,
  });
  const workflowReceipts = createWebhookReceiptService({
    db: internal.db,
    readBinary: key => blob.get(key),
    execute: (definition, runId, workflowId, input, files) => executeWorkflowRun({
      runWorkflow, services: workflowServices,
      codeLimits: { timeoutMs: cfg.WORKFLOW_CODE_TIMEOUT_MS, memoryMb: cfg.WORKFLOW_CODE_MEMORY_MB, enabled: cfg.WORKFLOW_CODE_ENABLED },
      loopMaxItems: cfg.WORKFLOW_LOOP_MAX_ITEMS,
    }, definition, { id: runId, workflowId, source: 'webhook', input, files }),
  });
  // The dispatch handler is NOT registered here. This context's bus is never drained; the server
  // registers it on the bus it drains (apps/server/src/register-event-handlers.ts). Registering it
  // here left every workflow webhook `queued` forever.
  const workflowListeners = createWorkflowListenerManager({
    store: { list: () => workflowStore.list() },
    runAndRecord: (id, source, input, files) => workflowRunner.runAndRecord(id, source, input, files),
    logger,
    isEnabled: () => featureFlags.get('workflow.listeners_enabled'),
    drivers: {
      postgres: createPostgresListenerDriver({ connectors: connectorStore, secretsKey: cfg.SECRETS_ENCRYPTION_KEY, logger }),
      email: createEmailListenerDriver({
        connectors: connectorStore,
        secretsKey: cfg.SECRETS_ENCRYPTION_KEY,
        writeBinary: (i) => workflowServices.writeBinary!(i),
        logger,
        cfg,
      }),
    },
  });
  // The stored Lab result packs: one reader for the node's service and for the mapping api.
  const readStoredMapPacks = () => loadStoredPacks(starterPacks, seededStarterPacks().map((p) => p.id));
  // listByType defaults to 500 and sets no ceiling. The newest maps come first, so above this the oldest are left out.
  const STORED_CONCEPT_MAP_LIMIT = 10_000;
  // Set below with the other workflow services. The api calls it directly, so a Test's cache reaches it.
  let mapToFhirService: MapToFhirService | null = null;
  const mapToFhirApi = createMapToFhirApi({
    mapToFhir: (input, cache) => {
      if (!mapToFhirService) throw new Error('Map to FHIR service is not set');
      return mapToFhirService(input, cache);
    },
    packs: readStoredMapPacks,
    conceptMaps: async () => (await canonicalFhirStore.listByType('ConceptMap', STORED_CONCEPT_MAP_LIMIT)).map((r) => r.resource as { url?: string; name?: string; title?: string }),
    localSourceSystems: () => termStore.mapSourceSystems(LOCAL_MAP_URL),
  });
  const workflows = { mapToFhir: mapToFhirApi, store: workflowStore, runs: workflowRuns, receipts: workflowReceipts, schedules: workflowSchedules, webhooks: workflowWebhooks, runner: workflowRunner, services: workflowServices, datasets: workflowDatasets, listeners: workflowListeners, secretStore: workflowSecrets };

  // Seal legacy plaintext definitions before serving requests. The shared webhook
  // resolver reads the saved references. Migration stays best-effort per workflow.
  await migrateWorkflowSecrets({
    store: workflowStore,
    secretStore: workflowSecrets,
    key: cfg.SECRETS_ENCRYPTION_KEY,
    logger,
  }).catch((err) => logger.warn({ err }, 'SEC-06 workflow-secret migration failed'));

  // Restructure R2: async projection worker keeps the flat (external) store in sync with the
  // canonical FHIR store. A dedicated LISTEN client gives near-instant wakeups on `fhir_changes`
  // (emitted best-effort by fhirStore.save); interval polling is the correctness-bearing fallback
  // if the LISTEN connection can't be established (e.g. pooled/serverless PG), so a failure here
  // must never abort boot.
  const projectionListenClient = new pg.Client({ connectionString: cfg.INTERNAL_DATABASE_URL });
  // This connection dies when Postgres restarts. Unheard, the `error` it emits ended the process.
  // It is not reopened: the interval polling above is what the worker falls back to.
  projectionListenClient.on('error', (err: Error) => {
    logger.warn({ err }, 'projection worker: LISTEN connection lost; polling on the interval from here on');
  });
  let projectionListenConnected = true;
  try {
    await projectionListenClient.connect();
  } catch (e) {
    projectionListenConnected = false;
    logger.warn({ err: e }, 'projection worker: LISTEN client failed to connect; falling back to interval-only polling');
  }
  const projectionRunner = createProjectionRunner({
    internalDb: internal.db,
    fhirStore: canonicalFhirStore,
    relationalWriter: workflowRelationalWriter,
    logger,
    fetch: fetchSafeChangeRows,
    // Facility-reconciliation: capture a DiagnosticReport's performer the moment it is projected,
    // so a newly-seen facility string appears as a concept without waiting for the next
    // `scanObservedFacilities` scan. `onProjected` itself already wraps this call and swallows any
    // error (see `applyProjection` in `@openldr/db`'s cycle.ts) — never let a facility-capture
    // failure be mistaken for a failed clinical projection. The filter/extract/capture logic lives
    // in `captureObservedFacilityFromProjection` (facility-reconcile.ts), extracted specifically so
    // it is unit-testable without booting the full `AppContext` this closure's outer scope needs.
    //
    // Task 9b fix round 1 (Gap 1): `provenance.sourceSystem` is the SAME provenance
    // `applyProjection` just handed to `relationalWriter.write()` for this resource — i.e. the exact
    // value about to land in `diagnostic_reports.source_system` — passed through so the capture
    // lands in THAT feed's coding system rather than always the default one.
    //
    // Lab slices 1b and 2: `withRequisitionIndex` also keeps `lab_requisitions` current for every
    // projected ServiceRequest, from any source, before the facility capture runs. It catches and
    // logs its own failure (lab-requisition-hooks.ts).
    ...withRequisitionIndex({ internalDb: internal.db, logger }, {
      onProjected: (resourceType, resource, provenance) =>
        captureObservedFacilityFromProjection({ admin: termAdmin, internalDb: internal.db }, resourceType, resource, provenance.sourceSystem ?? null, new Date().toISOString()),
      // A batch that projected in bulk asks once for its distinct facilities (item 16).
      onProjectedMany: (items) =>
        captureObservedFacilitiesFromProjection({ admin: termAdmin, internalDb: internal.db }, items.map((it) => ({ resourceType: it.resourceType, resource: it.resource, sourceSystem: it.provenance.sourceSystem ?? null })), new Date().toISOString()),
    }),
  });
  const projectionWorker = createProjectionWorker({
    runCycle: () => projectionRunner.runCycle(),
    listenClient: projectionListenConnected ? projectionListenClient : undefined,
    logger,
  });
  // Rebuilds pack datasets once the warehouse has caught up with what was saved.
  const datasetRefresher = opts.runDatasetRefresher === true ? createDatasetRefresher({
    upToDate: async () => (await readWarehouseReading(internal.db)).behind === 0,
    refreshDue: () => warehouseDatasets.refreshDue(),
    logger,
  }) : undefined;

  // Sync S1: directional push (lab -> central). A SECOND consumer of fhir.change_log ('sync-push'),
  // config-gated. readSyncConfig returns null for any install that hasn't enabled + fully configured
  // sync (the default), in which case NOTHING here starts and boot is unaffected. The client secret is
  // decrypted with the same SECRETS_ENCRYPTION_KEY / open() scheme the connector store uses.
  // Sync S7-A: the quarantine store is built UNCONDITIONALLY — it only needs internal.db, and listing is
  // "just reads the table". A push-only node, a sync-disabled node, or a boot where readSyncConfig
  // degraded to disabled all still have durable quarantine rows from earlier boots, and an operator
  // looking for them must not be shown an empty list. Only the RETRY closure below is pull-gated (it
  // genuinely needs the terminology bulk-sync + a token provider).
  const syncQuarantine = createSyncQuarantineStore(internal.db);
  // Sync S7 (divergence detection): built UNCONDITIONALLY, like the quarantine store above.
  // applyRemote records a divergence row regardless of which workers started this boot, and an
  // operator on a push-only or sync-disabled node must still be able to list/clear them. (S7-A shipped
  // exactly this bug first: listQuarantine was hidden on non-pull nodes until the final review caught it.)
  const syncDivergences = createSyncDivergenceStore(internal.db);
  // S7 (A1): what each lab reports it has consumed. Built UNCONDITIONALLY, like the quarantine and
  // divergence stores beside it: the rows are durable and a later retention slice must read them on
  // any node. Nothing trims against them yet — this slice only records.
  const syncSiteCursors = createSyncSiteCursorStore(internal.db);
  const syncSiteReports = createSyncSiteReportStore(internal.db);
  const sitePlans = createSitePlanStore(internal.db);
  const receivedPlan = createReceivedPlanStore(internal.db);
  const siteJobs = createSiteJobStore(internal.db);
  const siteSignal = createSiteSignal();
  // Central management slice 6: a plan or job saved in another process (the CLI) wakes a site's call
  // held here through Postgres. Only the long-running server holds calls, so only it listens. Its own
  // client: the projection worker reacts to every notification on its client.
  let siteChangeListenClient: pg.Client | undefined;
  let syncConfigListener: { stop(): void } | undefined;
  if (opts.startSyncWorkers) {
    const client = new pg.Client({ connectionString: cfg.INTERNAL_DATABASE_URL });
    client.on('error', (err: Error) => {
      logger.warn({ err }, 'site change: LISTEN connection lost; sites get changes at their next cycle');
    });
    try {
      await client.connect();
      listenForSiteChanges(client, siteSignal, logger);
      // Codex #840: a site admin's decision made by the CLI (its own process) wakes this server's plan
      // worker, so the result goes to central at once. Read at call time: syncRuntime is made below.
      listenForSiteDecisions(client, siteSignal.origin, () => syncRuntime.planWorker()?.trigger(), logger);
      // R11 of the Dec 8 CLI run: sync settings saved by the CLI rebuild this server's workers, as a
      // save from Studio does. Read at call time, like the line above.
      syncConfigListener = listenForSyncConfigChanges(client, siteSignal.origin, () => {
        void syncRuntime.reconcile().catch((err: unknown) => logger.warn({ err }, 'sync: reconcile after a CLI settings change failed'));
      }, logger);
      siteChangeListenClient = client;
    } catch (e) {
      logger.warn({ err: e }, 'site change: LISTEN client failed to connect; sites get changes at their next cycle');
    }
  }
  const receivedJobs = createReceivedJobStore(internal.db);
  const QUARANTINE_THRESHOLD = 3; // Sync S7-A: consecutive bulk-apply failures before quarantine
  const syncDecrypt = (blob: string): string => open(blob, parseSecretKey(cfg.SECRETS_ENCRYPTION_KEY ?? ''));
  // Symmetric seal/open pair exposed on AppContext so the sync settings route + CLI can write-encrypt
  // the client secret with the SAME key scheme syncDecrypt reads (open(seal(x,key),key) === x).
  const encryptSecret = (plain: string): string => seal(plain, parseSecretKey(cfg.SECRETS_ENCRYPTION_KEY ?? ''));
  // Reading the sync config touches app_settings; a transient DB read failure here must degrade to
  // "sync disabled" rather than abort boot (mirrors the projection LISTEN fallback's boot-safety).
  // buildPush / buildPull (Task 3): construct — but do NOT start — the workers for a given config.
  // The SyncRuntime calls .start() after each builder returns and owns their stop()/listen-client
  // lifecycle, so these same closures rebuild the workers whenever reconcile() re-reads the config.
  //
  // makeShared builds the token provider + shared POST helper PER builder from the config. Two
  // provider instances (one per direction) is a benign change from the old single-shared instance:
  // each direction now caches its own client-credentials token instead of sharing one cache (both
  // still authenticate to the same central with the same client credentials).
  const makeShared = (syncCfg: SyncConfig) => {
    const tokenProvider = createSyncTokenProvider({
      issuerUrl: syncCfg.oidcIssuer,
      clientId: syncCfg.clientId,
      clientSecret: syncCfg.clientSecret,
    });
    // Shared POST helper: throws on non-2xx with the STATUS ONLY (never the bearer token).
    const postJson = async (url: string, body: unknown, token: string): Promise<unknown> => {
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify(body),
      });
      if (!res.ok) throw new Error(`central responded ${res.status}`); // status only — never the token
      return res.json();
    };
    return { tokenProvider, postJson };
  };

  // Track A — sync activity feed. A bounded, high-signal store of sync outcomes plus an in-memory
  // per-direction liveness tracker. Built ONCE, shared by both runners (via forDirection) and the
  // status handle (via summary). Emitting from the RUNNERS — not the routes — is the whole point.
  const syncActivity = createSyncActivityStore(internal.db, { retentionPerDirection: 200 });
  const syncActivityTracker = createSyncActivityTracker(syncActivity, logger);

  // PUSH direction (lab -> central). Runs for mode 'push' and 'bidirectional'.
  // One drain of a direction at a time across processes: the server's workers and the ones an
  // `openldr sync now` process starts take the same advisory lock (Codex review S2, 2026-12-11).
  // A session lock on a connection of its own, outside the pool and with an error listener: the drain
  // waits on the network while it is idle, and a dropped pool client with no listener could end the
  // process (Codex review S4). Postgres drops the lock if the process dies.
  const syncLock = (key: string): NonNullable<DrainWorkerDeps['lock']> => (fn) =>
    tryWithAdvisoryLock(cfg.INTERNAL_DATABASE_URL, key, fn);

  const buildPush = async (syncCfg: SyncConfig): Promise<BuiltPush> => {
    // Cadence is operator-configured (sync.interval_minutes); both directions share it.
    const intervalMs = syncCfg.intervalMinutes * 60_000;
    const { tokenProvider } = makeShared(syncCfg);
    // Sync S7-B: learned from central's RFC 7694 Accept-Encoding advert on each push response. Starts
    // false so the FIRST push is always plain — an old central never advertises and we never gzip it.
    // In-memory by design: it re-learns on the next response after a restart.
    let centralAcceptsGzip = false;
      const syncPushRunner = createSyncPushRunner({
        internalDb: internal.db,
        fetchSafeRows: fetchSafeChangeRows,
        // Upsert body for a specific origin version, read from the append-only history (the projection
        // safe-frontier has already confirmed this (type,id,version) committed + final before we push it).
        fetchContent: async (resourceType, id, version) => {
          const row = await internal.db
            .selectFrom('fhir.resource_history')
            .select('resource')
            .where('resource_type', '=', resourceType)
            .where('id', '=', id)
            .where('version', '=', version)
            .executeTakeFirst();
          return row?.resource ?? null;
        },
        postPush: async (batch: PushBatch, token: string): Promise<PushResponse> => {
          const json = JSON.stringify(batch);
          const { body, headers: encHeaders } = encodePushBody(json, centralAcceptsGzip);
          const res = await fetch(`${syncCfg.centralUrl}/api/sync/push`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}`, ...encHeaders },
            body,
          });
          // Learn central's capability from THIS response so subsequent pushes can compress.
          if (advertisesGzip(res.headers.get('accept-encoding'))) centralAcceptsGzip = true;
          // Throw (never leaking the token) so the runner leaves the cursor put and retries next cycle.
          if (!res.ok) throw new Error(`sync push POST /api/sync/push failed: central responded ${res.status}`);
          return (await res.json()) as PushResponse;
        },
        getToken: () => tokenProvider.getToken(),
        readCursor: () => readChangeCursor(internal.db, 'sync-push'),
        advanceCursor: (seq) => advanceChangeCursor(internal.db, 'sync-push', seq),
        logger,
        activity: syncActivityTracker.forDirection('push'),
      });
      // S7: a DEDICATED LISTEN client wakes the push drain the moment a resource is written, instead
      // of waiting up to sync.interval_minutes. Mirrors the projection worker's client (index.ts:704).
      // It must be its own connection — `pg` LISTEN on a pooled client is unreliable, and a missed
      // NOTIFY here degrades silently to interval-only (it still "works", just slowly).
      // Interval polling remains the correctness-bearing path: if this cannot connect (pooled or
      // serverless PG), push degrades to exactly the pre-S7 cadence rather than failing boot.
      const pushListenClient = new pg.Client({ connectionString: cfg.INTERNAL_DATABASE_URL });
      // As for the projection worker's LISTEN connection: log the loss, and fall back to polling.
      pushListenClient.on('error', (err: Error) => {
        logger.warn({ err }, 'sync push worker: LISTEN connection lost; polling on the interval from here on');
      });
      let pushListenConnected = true;
      try {
        await pushListenClient.connect();
      } catch (e) {
        pushListenConnected = false;
        logger.warn({ err: e }, 'sync push worker: LISTEN client failed to connect; falling back to interval-only polling');
      }
      const listenClient = pushListenConnected ? pushListenClient : undefined;
      const worker = createSyncPushWorker({
        lock: syncLock(SYNC_PUSH_LOCK),
        // A cycle that finishes without failing marks the direction completed (central management).
        runner: { runCycle: withCompletion(() => syncPushRunner.runCycle(), syncActivityTracker.forDirection('push')) },
        intervalMs,
        listenClient,
        logger,
      });
      // The runtime calls worker.start() — return it CONSTRUCTED-BUT-UNSTARTED.
      return { worker, listenClient };
  };

  // PULL direction (central -> lab reference config + terminology). Runs for mode 'pull' and
  // 'bidirectional'. A consumer of the change stream via its own 'sync-pull' cursor.
  const buildPull = async (syncCfg: SyncConfig): Promise<BuiltPull> => {
    const intervalMs = syncCfg.intervalMinutes * 60_000;
    const { tokenProvider, postJson } = makeShared(syncCfg);
      // S3 terminology bulk-sync: a signalled terminology_system/concept_map record triggers a whole-system /
      // whole-map keyset drain + reconcile (all-or-nothing; THROWS on any failure so the runner holds the cursor).
      const termBulk = createTerminologyBulkSync({
        labDb: internal.db,
        getToken: () => tokenProvider.getToken(),
        fetchConceptsPage: async (systemUrl, afterCode, token) =>
          (await postJson(
            `${syncCfg.centralUrl}/api/sync/terminology/concepts`,
            { systemUrl, afterCode: afterCode ?? undefined },
            token,
          )) as import('@openldr/sync').ConceptsPage,
        fetchMapElementsPage: async (mapUrl, afterKey, token) =>
          (await postJson(
            `${syncCfg.centralUrl}/api/sync/terminology/map-elements`,
            { mapUrl, afterSourceSystem: afterKey?.sourceSystem, afterSourceCode: afterKey?.sourceCode },
            token,
          )) as import('@openldr/sync').MapElementsPage,
        logger,
      });

      // Pull worker: mirror central's reference config down. Shares the token provider + internal db.
      // Dispatcher: terminology signals route to the bulk-sync (whole-system/map drain); every other kind is a
      // per-row reference apply. The runner's default isHoldRecord already holds the two terminology kinds.
      const referenceApplier = createReferenceApplier(internal.db);
      const applyRecord = async (rec: import('@openldr/sync').PullRecord): Promise<'applied' | 'skipped'> => {
        if (rec.entityType === 'terminology_system') {
          await termBulk.syncSystem(rec.entityId, rec.body);
          // The catalog's tests arrive here. Their names and LOINC links feed test_map.
          if (isTestMapRelevantRecord(rec)) void testMapping.requestRebuild();
          return 'applied';
        }
        if (rec.entityType === 'concept_map') {
          await termBulk.syncConceptMap(rec.entityId, rec.body);
          return 'applied';
        }
        const outcome = await referenceApplier(rec);
        // A synced test mapping must reach this lab's warehouse now, not at its next boot.
        if (outcome === 'applied' && isTestMapRelevantRecord(rec)) void testMapping.requestRebuild();
        return outcome;
      };
      const quarantine = syncQuarantine;
      // Sync S7-A: targeted re-sync of a quarantined bulk entity, independent of the advanced cursor.
      // See sync-retry-quarantine.ts for the (test-pinned) refuse-untracked / replay-descriptor /
      // clear-only-on-success contract. Rides on the PULL result (the runtime exposes it via retryQuarantine()).
      const retryQuarantine = createRetryQuarantine({ quarantine, termBulk, threshold: QUARANTINE_THRESHOLD });
      const syncPullRunner = createSyncPullRunner({
        getToken: () => tokenProvider.getToken(), // SHARE the token provider instance
        applyRecord,
        postPull: async (body, token) =>
          (await postJson(`${syncCfg.centralUrl}/api/sync/pull`, body, token)) as import('@openldr/sync').PullResponse,
        readCursor: () => readChangeCursor(internal.db, 'sync-pull'),
        advanceCursor: (seq) => advanceChangeCursor(internal.db, 'sync-pull', seq),
        holdFailure: (rec, err) =>
          quarantine
            .recordFailure(rec.entityType, rec.entityId, {
              seq: rec.seq,
              error: err.message,
              // Persist central's descriptor so a manual retry replays the REAL identity/generation.
              body: rec.body,
              threshold: QUARANTINE_THRESHOLD,
            })
            .then((r) => (r.status === 'quarantined' ? 'quarantine' : 'hold')),
        holdSuccess: (rec) => quarantine.clear(rec.entityType, rec.entityId),
        logger,
        activity: syncActivityTracker.forDirection('pull'),
      });
      // Sync S6a: the amendment pull runner — a SECOND stream drained in the same host loop, over its own
      // 'sync-amend-pull' cursor. Wire = SyncRecord (same as push), applied via applyRemote (higher
      // version wins, idempotent). canonicalFhirStore is the same store the server exposes as ctx.fhirStore.
      const amendmentPullRunner = createAmendmentPullRunner({
        getToken: () => tokenProvider.getToken(), // SHARE the token provider instance
        postPull: async (body, token) =>
          (await postJson(`${syncCfg.centralUrl}/api/sync/pull-amendments`, body, token)) as import('@openldr/sync').AmendmentPullResponse,
        applyRecord: (rec) => canonicalFhirStore.applyRemote(rec),
        readCursor: () => readChangeCursor(internal.db, 'sync-amend-pull'),
        advanceCursor: (seq) => advanceChangeCursor(internal.db, 'sync-amend-pull', seq),
        logger,
        activity: syncActivityTracker.forDirection('amend'),
      });
      // A pull cycle that finishes without failing marks pull completed (central management).
      const pullCycle = withCompletion(() => syncPullRunner.runCycle(), syncActivityTracker.forDirection('pull'));
      const worker = createSyncPullWorker({
        lock: syncLock(SYNC_PULL_LOCK),
        runner: {
          // One host loop drains BOTH downward streams per cycle: reference config first, then
          // amendments. Each runner owns its cursor + failure model. combineCycleResults (S7) folds
          // the two outcomes: 'progressed' wins so a healthy stream keeps draining while a sick one
          // only logs; 'failed' beats 'drained' so one sick stream never reads as caught up.
          runCycle: async () => {
            const ref = await pullCycle();
            const amend = await amendmentPullRunner.runCycle();
            return combineCycleResults(ref, amend);
          },
        },
        intervalMs,
        logger,
      });
      // The runtime calls worker.start() — return it CONSTRUCTED-BUT-UNSTARTED, with the retry
      // closure (the runtime exposes it via retryQuarantine()).
      return { worker, retryQuarantine };
  };

  // Central management slice 1: each site reports its version, install kind, plugins and sync
  // state to central on the sync timer, in every sync mode. Reads `sync` (the handle below) only
  // inside the cycle, after the handle exists. A failure here never touches sync.
  const buildReport = async (syncCfg: SyncConfig): Promise<{ worker: RuntimeWorker }> => {
    const { tokenProvider } = makeShared(syncCfg);
    const sources = siteReportSourcesFrom({
      version: CE_VERSION,
      installKind: cfg.OPENLDR_INSTALL_KIND,
      intervalMinutes: syncCfg.intervalMinutes,
      mode: syncCfg.mode,
      logger,
      plugins: { list: () => plugins.list() },
      forms: { list: () => marketplaceForms.list() },
      packs: { list: () => marketplacePacks.list() },
      sync: { status: () => sync.status(), listQuarantine: () => sync.listQuarantine(), listDivergences: () => sync.listDivergences() },
      oldestPending: async () => {
        const cursor = await readChangeCursor(internal.db, 'sync-push');
        const row = await internal.db
          .selectFrom('fhir.change_log')
          .select((eb) => eb.fn.min('recorded_at').as('m'))
          .where('seq', '>', cursor)
          .executeTakeFirst();
        return row?.m ? new Date(row.m as string | number | Date) : null;
      },
      diskFree: async () => {
        if (cfg.BLOB_ADAPTER !== 'fs' || !cfg.BLOB_DIR) return null; // no local data folder to measure
        const st = await statfs(cfg.BLOB_DIR);
        return Number(st.bavail) * Number(st.bsize);
      },
      now: () => new Date(),
    });
    const runner = createSiteReportRunner({
      build: () => buildSiteReport(sources, logger),
      getToken: () => tokenProvider.getToken(),
      // Its own fetch, not postJson: central answers 204 with no body, and the runner needs the status.
      post: async (report, token) => {
        const res = await fetch(`${syncCfg.centralUrl}/api/sync/report`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
          body: JSON.stringify(report),
        });
        if (!res.ok) throw Object.assign(new Error(`central responded ${res.status}`), { status: res.status });
      },
      logger,
    });
    const worker = createDrainWorker({ runner, intervalMs: syncCfg.intervalMinutes * 60_000, label: 'site report', logger });
    return { worker };
  };

  // Central management slice 2: each site sends central the plan result it is owed, then asks for a
  // newer plan, on the sync timer. A plan only waits here for a site admin; nothing is applied.
  const postSync = async (url: string, body: unknown, token: string): Promise<Response> => {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify(body),
    });
    if (!res.ok) throw Object.assign(new Error(`central responded ${res.status}`), { status: res.status });
    return res;
  };
  const buildPlan = async (syncCfg: SyncConfig): Promise<{ worker: RuntimeWorker }> => {
    const { tokenProvider } = makeShared(syncCfg);
    const runner = createSitePlanRunner({
      getToken: () => tokenProvider.getToken(),
      fetchPlan: async (haveRevision, token) =>
        (await (await postSync(`${syncCfg.centralUrl}/api/sync/plan`, { haveRevision }, token)).json()) as
          { revision: number; plan: unknown } | { unchanged: true },
      sendResult: async (result, token) => { await postSync(`${syncCfg.centralUrl}/api/sync/plan-result`, result, token); },
      store: receivedPlan,
      onNewPlan: (revision) => recordAuditEvent({ audit, logger }, { actorType: 'system', actorId: null, actorName: 'central' }, {
        action: 'central.plan.received', entityType: 'central_plan', entityId: String(revision), metadata: { revision },
      }),
      logger,
    });
    // Central management slice 3: in the same cycle, after the plan, the site sends its job results
    // and fetches its open jobs. A job only waits here for a site admin; nothing is run.
    const jobRunner = createSiteJobRunner({
      getToken: () => tokenProvider.getToken(),
      fetchJobs: async (token) => (await (await postSync(`${syncCfg.centralUrl}/api/sync/jobs`, {}, token)).json()) as { jobs: unknown[] },
      sendResult: async (result, token) => {
        const res = await postSync(`${syncCfg.centralUrl}/api/sync/job-result`, result, token);
        const body = res.status === 204 ? null : await res.json().catch(() => null);
        return readJobResultAnswer(res.status, body);
      },
      store: receivedJobs,
      unseal: (sealed) => syncDecrypt(sealed),
      onNewJobs: async (ids) => {
        for (const id of ids) {
          await recordAuditEvent({ audit, logger }, { actorType: 'system', actorId: null, actorName: 'central' }, {
            action: 'central.job.received', entityType: 'central_job', entityId: id, metadata: { jobId: id },
          });
        }
      },
      logger,
    });
    const both = {
      async runCycle() {
        await runner.runCycle();
        return jobRunner.runCycle();
      },
    };
    // Slice 6: a live-link wake during a running cycle runs one more (createWakeableRunner).
    const wakeable = createWakeableRunner(both);
    const worker = createDrainWorker({ runner: wakeable.runner, intervalMs: syncCfg.intervalMinutes * 60_000, label: 'site plan', logger });
    if (!syncCfg.liveLink) return { worker: createPlanWorker(worker, wakeable) };
    // Central management slice 6: with the live link on, the site holds the plan call open at central
    // and runs the cycle above as soon as central says something changed. The timer keeps running.
    const live = createLiveLink({
      getToken: () => tokenProvider.getToken(),
      haveRevision: async () => (await receivedPlan.get())?.revision ?? 0,
      call: async (haveRevision, token, signal) => {
        const res = await fetch(`${syncCfg.centralUrl}/api/sync/plan`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
          body: JSON.stringify({ haveRevision, wait: true }),
          signal,
        });
        if (!res.ok) throw Object.assign(new Error(`central responded ${res.status}`), { status: res.status });
        return res.json();
      },
      onWake: () => { wakeable.wake(); worker.trigger(); },
      sleep: (ms, signal) => new Promise<void>((resolve) => {
        const t = setTimeout(done, ms);
        function done(): void { clearTimeout(t); signal.removeEventListener('abort', done); resolve(); }
        signal.addEventListener('abort', done, { once: true });
      }),
      logger,
    });
    return { worker: createPlanWorker(worker, wakeable, live) };
  };

  // Sync (Task 3): the runtime drives worker construction from a freshly-read config on every
  // reconcile(). readConfig degrades a transient app_settings read failure to "sync disabled" rather
  // than aborting boot (preserving the pre-refactor try/catch); buildPush/buildPull do the mode-gated
  // construction the old inline `if (syncCfg)` block used to. reconcile() starts whichever workers the
  // mode calls for; stop() (in close() below) tears them down.
  const syncRuntime = createSyncRuntime({
    logger,
    readConfig: async () => {
      try {
        return await readSyncConfig(appSettings, syncDecrypt, logger);
      } catch (err) {
        logger.warn({ err }, 'sync push worker: could not read sync config; sync disabled this boot');
        return null;
      }
    },
    buildPush,
    buildPull,
    // Only the long-running server reports. See siteReportBuilderFor.
    buildReport: siteReportBuilderFor(opts.startSyncWorkers, buildReport),
    // The same rule for the plan worker: only the long-running server asks for plans.
    buildPlan: siteReportBuilderFor(opts.startSyncWorkers, buildPlan),
  });
  // The first start of sync, run at most once in this process. The server runs it here, so its
  // workers are up before it listens. Any other process (an `openldr` command) leaves it to the sync
  // handle, which runs it the first time something asks for what only a started sync holds. See
  // `AppContextOptions.startSyncWorkers`. A later settings change calls `syncRuntime.reconcile()`
  // directly and is not held back by this.
  let syncFirstStart: Promise<void> | undefined;
  const ensureSyncStarted = (): Promise<void> => (syncFirstStart ??= syncRuntime.reconcile());
  // Sync S4: expose a status/trigger handle over the runtime. Always present — a disabled node
  // reports enabled:false + null directions and triggerNow() is a no-op. Made before the first
  // start, because the site report worker reads it in its first cycle.
  const sync = createSyncHandle({
    db: internal.db,
    runtime: syncRuntime,
    quarantine: syncQuarantine,
    divergences: syncDivergences,
    activity: syncActivityTracker,
    ensureStarted: opts.startSyncWorkers ? undefined : ensureSyncStarted,
  });
  // Central management slice 2: a plan still marked applying while no process holds the apply lock
  // was cut short by a stop. It becomes failed, to be approved again. A CLI apply holds the lock.
  if (opts.startSyncWorkers) {
    await recoverInterruptedApply(receivedPlan, new Date(), planApplyLock(internal.db)).catch((err: unknown) => {
      logger.warn({ err }, 'central plan: could not recover an interrupted apply');
    });
  }
  // Slice 3: the same for a user job left running by a stop, under the job lock, so a job a CLI
  // command is running right now is left alone.
  if (opts.startSyncWorkers) {
    await recoverInterruptedJobs(receivedJobs, new Date(), jobRunLock(internal.db)).catch((err: unknown) => {
      logger.warn({ err }, 'central jobs: could not recover an interrupted job');
    });
  }
  if (opts.startSyncWorkers) await ensureSyncStarted();
  // Central management slice 3: a temporary password a site sent back is deleted 7 days after it
  // arrived even when nobody opens the jobs page. Hourly, in the long-running server only.
  const jobSecretSweep = opts.startSyncWorkers
    ? setInterval(() => {
        sweepJobSecrets({ siteJobs }).catch((err: unknown) => logger.warn({ err }, 'site jobs: could not delete expired passwords'));
      }, 3_600_000)
    : null;
  jobSecretSweep?.unref?.();


  const pluginData = createPluginDataStore(internal.db);
  // Generic, caller-driven DHIS2 push orchestration (mapping/orgUnitMap supplied by the
  // plugin UI through the broker). Mirrors the host dhis2-context runMapping behaviour.
  const dhis2Orch = createDhis2Orchestration({
    connectors: connectorStore,
    loadSink: (id, v) => plugins.loadSink(id, v),
    reporting: {
      run: (id, params) => reporting.run(id, params).then((r) => ({ rows: (r as { rows: Record<string, unknown>[] }).rows })),
      runEventSource: (id, w) => reporting.runEventSource(id, w).then((r) => ({ rows: (r as { rows: Record<string, unknown>[] }).rows })),
    },
    createTarget: createPluginTarget,
    secretsKey: cfg.SECRETS_ENCRYPTION_KEY,
    pluginData,
    audit,
    logger,
  });
  // Generic per-plugin schedule store + host runner (fires plugin schedules headlessly;
  // for DHIS2 it drives the orchestration push). Completes the broker's deferred `schedules` dep.
  const pluginScheduleRunner = createPluginScheduleRunner({
    pluginData, push: (input) => dhis2Orch.push(input), logger,
    isInstalled: async (pluginId) => (await plugins.list()).some((p) => p.id === pluginId),
  });

  // Generic plugin-node executor: resolves the node's plugin + connector, enforces capabilities,
  // and invokes the wasm {items,config} entrypoint. Mutates the same workflowServices object the
  // runner already references (set post-construction), so plugin-node handlers resolve it at run time.
  workflowServices.runPluginNode = createPluginNodeService({
    plugins,
    connectors: connectorStore,
    secretsKey: cfg.SECRETS_ENCRYPTION_KEY,
    policy: () => ({ egressEnabled: cfg.PLUGIN_EGRESS_ENABLED }),
    blob,
    maxFileBytes: cfg.WORKFLOW_FILE_MAX_BYTES,
  });
  workflowServices.validateForm = createFormValidateService({ forms });
  // Map to FHIR node: the same form-validate service, the stored Lab result packs, the code lists in
  // the terminology store, and the check persist runs, without storing anything.
  workflowServices.mapToFhir = mapToFhirService = createMapToFhirService({
    forms,
    validateForm: workflowServices.validateForm,
    packs: readStoredMapPacks,
    translateCode: async (mapUrl, code, system) => codingFromMapRows(await termStore.mapTargets({ mapUrl, code, system })),
    // An order that came in this run counts as found; otherwise the store is asked, as persist does.
    validate: async (resources, knownOrderIds) =>
      validateBatch(resources, {
        level: await validationStrictness.get(),
        resolveServiceRequest: async (id: string) => knownOrderIds.has(id) || canonicalFhirStore.exists('ServiceRequest', id),
      }),
  });
  workflowServices.persistStore = createPersistStoreService({
    persist: workflowPersist,
    publish: (event) => eventing.publish(event),
    newId: () => randomUUID(),
  });
  // Execute Workflow node: run another saved workflow as a sub-workflow. Re-enters the
  // runner with the recursion chain extended (cycle + depth guard) and returns the
  // sub-run's terminal (leaf-node) items so the parent flow can chain onward.
  workflowServices.runSubWorkflow = async ({ workflowId, input, callStack }) => {
    assertSubWorkflowAllowed(workflowId, callStack);
    const rec = await workflowStore.get(workflowId);
    if (!rec) throw new Error(`Execute Workflow: unknown workflow: ${workflowId}`);
    const def = WorkflowDefinitionSchema.parse(rec.definition);
    const result = await runWorkflow(def.nodes, def.edges, {
      input,
      services: workflowServices,
      codeLimits: { timeoutMs: cfg.WORKFLOW_CODE_TIMEOUT_MS, memoryMb: cfg.WORKFLOW_CODE_MEMORY_MB, enabled: cfg.WORKFLOW_CODE_ENABLED },
      loopMaxItems: cfg.WORKFLOW_LOOP_MAX_ITEMS,
      workflowId,
      callStack: [...callStack, workflowId],
    });
    if (result.status === 'failed') {
      const failed = result.results.find((r) => r.status === 'error');
      throw new Error(`Execute Workflow: sub-workflow ${workflowId} failed: ${failed?.error ?? 'unknown error'}`);
    }
    return { items: extractTerminalItems(def.edges, result.results), status: result.status };
  };
  const hostFiles = createHostFileService({
    enabled: cfg.WORKFLOW_FILE_ACCESS_ENABLED,
    root: cfg.WORKFLOW_FILE_ACCESS_ROOT,
    maxBytes: cfg.WORKFLOW_FILE_MAX_BYTES,
  });
  workflowServices.hostFileRead = hostFiles.hostFileRead;
  workflowServices.hostFileWrite = hostFiles.hostFileWrite;
  workflowServices.hostFileList = hostFiles.hostFileList;
  workflowServices.hostFileDelete = hostFiles.hostFileDelete;
  // Not safeRecord: this one must throw. The import and copy services refuse to allow, start or
  // resume when the row cannot be written. The failure is logged here, as safeRecord would.
  const importAudit = async (e: ImportAuditEvent): Promise<void> => {
    try {
      await audit.record({
        actorType: e.actor.type, actorId: e.actor.id, actorName: e.actor.name,
        action: e.action, entityType: 'plugin', entityId: e.pluginId,
        metadata: { ...(e.connectorId ? { connectorId: e.connectorId } : {}), ...(e.runId ? { runId: e.runId } : {}), ...(e.metadata ?? {}) },
      });
    } catch (err) {
      logger.error({ action: e.action, error: err instanceof Error ? err.message : String(err) }, 'audit record failed');
      throw err;
    }
  };
  // Imports driven by a plugin that declares an import source (import-run.ts). Shared by the
  // broker (studio) and the CLI. Saves through the same path as the workflow Persist Store node.
  // A run records whether a server or a CLI process started it. The server adopts only its own.
  const importOrigin = opts.runImportDriver === true ? 'server' : 'cli';
  const imports = createImportService({
    interruptions: { store: jobInterruptions, now: () => new Date(), processStartedAt },
    plugins,
    connectors: connectorStore,
    secretsKey: cfg.SECRETS_ENCRYPTION_KEY,
    pluginData,
    persist: workflowPersist,
    audit: importAudit,
    origin: importOrigin,
    logger,
  });
  const connectorAccess = createPluginConnectorAccess({ plugins, connectors: connectorStore, pluginData, imports, audit: importAudit });
  const trust = createTrustService({
    file: cfg.TRUSTED_CA_FILE,
    nodeExtraCaFile: process.env.NODE_EXTRA_CA_CERTS,
    loaded: () => readLoadedTrust(appSettings),
    readPeer: (host, port) => readPeerCertificate(host, port),
    // A database lock around each short step on the lock file. The server and a CLI command share
    // this database, and a process that stops loses the lock with its connection.
    transition: async (work) => {
      try {
        return await runExclusive(internal.db, 'openldr:network-trust-lock', 10_000, work);
      } catch (err) {
        if (err instanceof ExclusiveBusy) throw new TrustRefused('busy');
        throw err;
      }
    },
    // Not safeRecord: the file is already changed, so the caller must learn that the row failed.
    audit: async (action, actor, fingerprint, subject) => {
      try {
        await audit.record({ ...actor, action, entityType: 'trusted_certificate', entityId: fingerprint, metadata: { subject } });
      } catch (err) {
        // The file is already changed. This line is the durable record of who changed what.
        logger.error(
          { action, fingerprint, subject, actorType: actor.actorType, actorId: actor.actorId, actorName: actor.actorName, error: err instanceof Error ? err.message : String(err) },
          'trusted certificate changed, but the audit record failed',
        );
        throw err;
      }
    },
    now: () => new Date(),
  });
  // Copies of a source's rows (import-copy.ts). Every context can start, stop and delete one. Only
  // the driver below drives them, and the id here is what each drive writes on the copy it holds.
  const importCopyStore = createImportCopyStore(internal.db);
  const importHeld = createImportCheckHeldStore(internal.db);
  const importCorrections = createImportCheckCorrectionStore(internal.db);
  const importDriverId = randomUUID();
  const importCopies = createImportCopyService({
    interruptions: { store: jobInterruptions, now: () => new Date(), processStartedAt },
    plugins,
    connectors: connectorStore,
    secretsKey: cfg.SECRETS_ENCRYPTION_KEY,
    pluginData,
    store: importCopyStore,
    audit: importAudit,
    allowed: (pluginId) => imports.allowed(pluginId),
    driverId: importDriverId,
    // A copy that a live check reads, as its source or its reference, is not started again or
    // removed, and its held rows go with it. Given as two functions, so the copy service never
    // imports the check service.
    checks: {
      liveCheckStatus: (pluginId, copyId) => liveCheckStatus(pluginData, pluginId, copyId),
      // A copy's held requests and the corrections made to them go together (design 2026-11-18-held-corrections).
      deleteHeld: async (copyId, limit) => (await importHeld.deleteSome(copyId, limit)) + (await importCorrections.deleteSome(copyId, limit)),
      deleteCheck: (pluginId, copyId) => deleteCheckRecord(pluginData, pluginId, copyId),
    },
  });
  // Check runs over a finished copy (import-check.ts). They read the copy, never the source, so
  // they open no connector, but they ask the allow list as a copy does. Saves go through the same
  // path as an import.
  const importChecks = createImportCheckService({
    interruptions: { store: jobInterruptions, now: () => new Date(), processStartedAt },
    plugins,
    pluginData,
    audit: importAudit,
    persist: importCheckPersist,
    copyStore: importCopyStore,
    held: importHeld,
    corrections: importCorrections,
    copies: importCopies,
    // A check stops when the plugin may no longer read the connector of its source or reference.
    allowed: (pluginId) => imports.allowed(pluginId),
    driverId: importDriverId,
    // Decode runs on a worker thread, one page ahead of the saves (item 16), unless this process
    // was started with a loader flag, where a worker would crash it (apps/server/dev.mjs says why).
    decodeOffThread: canRunOffThread(),
    // Three pages decode ahead of the saves: a page takes about 1.3 s to decode on one core and
    // well under half a second to save, so three workers keep the saves fed (measured 2026-11-19).
    decodePagesAhead: 3,
    // The passing requests of a page go to the database in one call (item 16).
    persistPage: importCheckPersistPage,
  });
  const pluginRemoval = createPluginRemoval({
    plugins, importCopies, importChecks, imports, pluginData, audit: importAudit,
    pluginSchemas: createPluginSchemas(internal.db as unknown as Kysely<any>), logger,
  });
  // Say once when row-level security cannot guard plugin data (design 2026-11-25-plugin-data-rls-role):
  // the login bypasses it and migration 145 could not make the plugin data role.
  void pluginDataRoleStatus(internal.db as unknown as Kysely<any>).then((s) => {
    if (s === 'missing') {
      logger.warn({ role: 'openldr_plugin_data' }, 'CE logs in to Postgres with a login that bypasses row-level security, and the plugin data role is missing, so the facility policy does not guard plugin data. CE\'s own facility filter still does. Create the role (CREATE ROLE openldr_plugin_data NOLOGIN NOSUPERUSER NOBYPASSRLS) with a login that may, then restart CE: it grants the role the plugin schemas itself.');
    }
  });
  const pluginHost = createPluginHost({
    // Plugin tables live in the internal database, where install made them (plugin-registry.ts).
    requests: createPluginRequests(internal.db as unknown as Kysely<any>),
    patients: patientIndex,
    // A random key kept in app_settings, so a plugin's stored pluginRef works after a restart.
    pluginRefKey: () => loadPluginPatientRefKey(internal.db),
    testCatalog,
    terminology: terminology.ops,
    facilityRegistry,
    fhirGetWithProvenance: (resourceType, id) => canonicalFhirStore.getWithProvenance(resourceType, id),
    // A patient's age in days is counted from the lab's date, not UTC's.
    labTimeZone: () => labTimeZone(labIdentity),
    persist: workflowPersist,
    audit: (actor, details) => recordAuditEvent({ audit, logger }, actor, details),
    logger,
    results: (() => {
      const read = createResultsRead(reportingDb, cfg.TARGET_STORE_ADAPTER === 'mssql' ? 'mssql' : cfg.TARGET_STORE_ADAPTER === 'mysql' ? 'mysql' : 'postgres');
      // A plugin caller's facilities are lowercased register ids. The warehouse rule matches the
      // register's own ids, so map them back before building it, as dashboards do from a data limit.
      const scopeFor = async (facilities: string[] | '*') => {
        if (facilities === '*') return undefined;
        const rows = await scopeRegistryRows();
        const wanted = new Set(facilities);
        const ids = rows.filter((r) => wanted.has(r.id.toLowerCase())).map((r) => r.id);
        return resolveDataScope({ registryRows: async () => rows, usedRegistryCodes: scopeUsedRegistryCodes }, { limited: true, facilities: ids, regions: [], districts: [] });
      };
      return {
        list: async (q: ResultsQuery, facilities: string[] | '*') => read.list(q, await scopeFor(facilities)),
        get: async (id: string, facilities: string[] | '*') => read.get(id, await scopeFor(facilities)),
      };
    })(),
  });
  const pluginBroker = createPluginBroker({
    plugins,
    pluginData,
    host: pluginHost,
    // A connector's settings for a plugin's own code. The broker asks only after the admin's
    // approval check, and the page never sees them.
    connectorConfig: async (id) => {
      const c = await connectorStore.get(id);
      if (!c) return null;
      // A database connector is refused by the broker; its password is never decrypted for it.
      const config = c.kind === 'database' ? {} : await connectorStore.getDecryptedConfig(id, cfg.SECRETS_ENCRYPTION_KEY);
      return { enabled: c.enabled, kind: c.kind, allowedHost: c.allowedHost, config };
    },
    // Once per plugin call with host functions (ruling 5).
    resolveFacilities: async (scope) => facilityIdsInScope(await scopeRegistryRows(), scope),
    imports,
    copies: importCopies,
    checks: importChecks,
    jobInterruptions,
    // Step-by-step connection check for the import page. The broker only calls this for a
    // connector the admin allowed for the calling plugin.
    diagnoseConnector: async (id: string) => {
      const c = await connectorStore.get(id);
      if (!c || !c.type) throw new Error(`connector ${id} is not a host connector`);
      return diagnoseConnector(c.type, await connectorStore.getDecryptedConfig(id, cfg.SECRETS_ENCRYPTION_KEY));
    },
    schedules: createPluginScheduleApi(pluginData),
    reporting: {
      list: () => reporting.listAll(),
      // Column discovery EXECUTES the report purely to read back its column list — the rows are
      // discarded. Probing with `{}` therefore threw `required parameter: from` for every report
      // that declares a required parameter, which is all eight built-ins: the DHIS2 mapping
      // screen's "Org-unit column" / "Period column" pickers came up empty ("No matches") and no
      // mapping could be authored against a built-in report at all. Probe with a permissive window
      // instead; these values only ever shape the discarded result set, never the saved mapping.
      columns: (id) => discoverReportColumns((rid, p) => reporting.run(rid, p), id),
      run: (id, params) => reporting.run(id, params),
      eventSources: () => reporting.eventSources(),
    },
    connectors: connectorStore,
    connectorMetadata: (id) => dhis2Orch.metadata(id),
    connectorPush: (input) => dhis2Orch.push(input),
    connectorValidate: (input) => dhis2Orch.validate(input),
    // FHIR Location facilities for the org-unit mapping screen ({ id, name }[]).
    facilities: async () =>
      (await termFhirStore.listByType('Location')).map((l) => {
        const r = (l.resource ?? l) as { id?: string; name?: string };
        return { id: r.id, name: r.name ?? r.id };
      }),
    // Live connector test: decrypt config → load sink → health_check + pull_metadata.
    // Throws on any failure; the broker catches, logs detail server-side, and returns
    // a generic error to the (untrusted) plugin so credentials in errors never reach the iframe.
    testConnector: async (id: string) => {
      const c = await connectorStore.get(id);
      if (!c || !c.enabled) throw new Error(`connector ${id} not found or disabled`);
      const config = await connectorStore.getDecryptedConfig(id, cfg.SECRETS_ENCRYPTION_KEY);
      if (!c.pluginId) throw new Error(`connector ${id} is not a plugin connector`);
      const sink = await plugins.loadSink(c.pluginId);
      if (!sink) throw new Error(`sink plugin ${c.pluginId} is not installed`);
      const target = createPluginTarget(sink, config, c.allowedHost);
      const health = await target.healthCheck();
      if (health.status !== 'up') throw new Error(health.detail ?? 'unreachable');
      const md = await target.pullMetadata();
      return {
        ok: true,
        metadata: {
          dataElements: md.dataElements.length,
          orgUnits: md.orgUnits.length,
          categoryOptionCombos: md.categoryOptionCombos.length,
          programs: md.programs?.length ?? 0,
          programStages: md.programStages?.length ?? 0,
        },
      };
    },
    logger,
    maxDocBytes: cfg.PLUGIN_DATA_MAX_DOC_BYTES,
    policy: () => policyFromConfig(cfg),
    // Audit the broker's security boundary: every denial (capability/role/policy/egress gate or a
    // malformed op) and every completed sensitive op (wasm invoke / live egress). High-frequency
    // reads (storage/reports/fhir/list) are not emitted. safeRecord is best-effort (never throws).
    audit: (e) => safeRecord(audit, logger, {
      // A CLI call (openldr plugin call) names its own actor; the page's caller is a user.
      ...(e.principal.auditActor ?? { actorType: 'user', actorId: e.principal.id, actorName: e.principal.username ?? e.principal.id }),
      ...brokerAccessDetails({ pluginId: e.pluginId, op: e.op, outcome: e.outcome, roles: e.principal.roles, reason: e.reason }),
    }),
  });

  // Only a process that opted in drives. See `AppContextOptions.runImportDriver`. Started last,
  // so nothing after it can fail the build and leave it running. Only an error's code is logged: a
  // message from CE's own database can quote what it was asked to store.
  const importDriver = opts.runImportDriver === true
    ? startImportDriver({
      copies: importCopies,
      imports,
      checks: importChecks,
      onError: (err) => {
        const code = (err as { code?: unknown } | null)?.code;
        logger.warn({ code: typeof code === 'string' ? code.slice(0, 40) : null }, 'the import driver could not finish a turn; it tries again in 5 seconds');
      },
    })
    : null;

  let closePromise: Promise<void> | undefined;
  return {
    logger,
    auth,
    localSignIn,
    accessKeys,
    blob,
    eventing,
    store,
    targetEngine: engine,
    internalDb: internal.db,
    fhirStore: termFhirStore,
    audit,
    reportRuns,
    reportSchedules,
    reportScheduler,
    reportScheduleService,
    pluginScheduleRunner,
    users,
    roles,
    capabilityCatalog,
    userProfiles,
    forms,
    formAccessStore,
    formAccess: formAccessCheck,
    formEntryStore,
    formEntries,
    dashboardAccessStore,
    dataScopes,
    dashboardAccess: dashboardAccessCheck,
    starterPacks,
    marketplaceForms,
    marketplacePacks,
    packItems,
    reporting,
    health,
    terminology,
    dashboards,
    reportDesigns: reportDesignStore,
    reportDefs: reportDefStore,
    reportCategories,
    syncSites,
    syncSiteCursors,
    syncSiteReports,
    sitePlans,
    receivedPlan,
    siteJobs,
    siteSignal,
    receivedJobs,
    workflows,
    plugins,
    pluginData,
    pluginBroker,
    pluginHost,
    imports,
    connectorAccess,
    trust,
    workflowHosts,
    importCopies,
    importChecks,
    pluginRemoval,
    connectors: connectorStore,
    appSettings,
    backups,
    labIdentity,
    updateCheck,
    facilityRegistry,
    testCatalog,
    testMapping,
    resultFields,
    loincHints,
    patientIdentifierSystems,
    patientIndex,
    patientDuplicates,
    facilityJobs,
    featureFlags,
    numberSettings,
    validationStrictness,
    activity,
    warehouseStatus: createWarehouseStatusReader(internal.db),
    warehouseDatasets,
    explorerGroups,
    encryptSecret,
    decryptSecret: syncDecrypt,
    sync,
    syncActivity,
    syncRuntime,
    terminologyJobs,
    jobInterruptions,
    cfg,
    close() {
      closePromise ??= (async () => {
        // First, so no held live-link call keeps a site waiting on a closing central.
        siteSignal.closeAll();
        if (jobSecretSweep) clearInterval(jobSecretSweep);
        await workflowListeners.stopAll();
        // Before the runtime stops: a CLI sync save arriving now must not queue a reconcile that
        // restarts workers while the databases close (Codex review of R11).
        syncConfigListener?.stop();
        // The runtime stops both workers and ends the push LISTEN client it owns.
        await syncRuntime.stop();
        datasetRefresher?.stop();
        await projectionWorker.stop();
        // Only processes that opted in own these three workers. See
        // `AppContextOptions.runTerminologyIngestWorker`, `runFacilityJobWorker` and `runFacilityImportWorker`.
        await terminologyIngestWorker?.stop();
        await facilityJobWorker?.stop();
        await facilityImportWorker?.stop();
        // Before the databases close, so each copy drive here saves its position first.
        await importDriver?.stop();
        if (projectionListenConnected) await projectionListenClient.end().catch(() => undefined);
        await siteChangeListenClient?.end().catch(() => undefined);
        reportScheduler.stop();
        await eventing.close();
        // Last step before the databases close. The sync runtime and the workers are stopped by now, so
        // no pull can start a rebuild that the closing databases would cut off. settled() never rejects,
        // and the catch keeps any surprise from stopping the close.
        await testMapping.settled().catch(() => undefined);
        await Promise.allSettled([store.close(), internal.close()]);
      })();
      return closePromise;
    },
  };
}

export { createFeatureFlags } from './feature-flags';
export { createPluginConnectorAccess, declaresConnectors, type PluginConnectorAccess, type ConnectorPluginCandidate } from './plugin-connector-access';
export * from './network-trust';
export * from './workflow-hosts';
export { createCapabilityCatalog, createPluginPermissionSync, warnPluginOwnedCeGroups, type CapabilityCatalog, type CatalogGroup, type PluginCapabilityMeta } from './capability-catalog';
export { createConnectorDialectLookup, dialectFor } from './connector-sql-service';
export type { FeatureFlags, ResolvedFlag } from './feature-flags';
export { countryCodes, createLabIdentity, labCountry, labTimeZone, type LabIdentityOptions, type LabIdentityService } from './lab-identity';
export { createNumberSettings } from './number-settings';
export type { NumberSettings, ResolvedNumberSetting } from './number-settings';
export { createReportCategoriesService, REPORT_CATEGORIES_SETTING_KEY } from './report-categories';
export type { ReportCategoriesService } from './report-categories';
export {
  newReportDefId, createReportDef, addReportDefChecked, reportCategoryLock, type CategoryLock, missingReportDefReferences, setReportDefStatus, checkReportDesign,
  createReportDesign, copyReportDesign, addReportCategory, removeReportCategory, type ReportAdminResult,
} from './report-admin';
export { createActivityService } from './activity-service';
export { createWarehouseDatasetService, createDatasetRefresher, datasetNotBuiltMessage, withDatasetMessage, listDatasetsWithState, explorerGroupName, QueryDatasetRuleError, QUERY_DATASET_PREFIX, type WarehouseDatasetService, type PackDataset, type DatasetBuildResult, type DatasetListItem } from './warehouse-datasets';
export { queryDatasetEligibility, loadQueryDatasetContext, type QueryDatasetRefusal, type QueryDatasetContext } from './query-dataset-eligibility';
export { readWarehouseReading, withRate, createWarehouseStatusReader, type WarehouseReading, type WarehouseStatus, type WarehouseStatusReader } from './warehouse-status';
export type { ActivityService, ActivityImportRun, ActivityCopyRun, ActivityCheckRun, ActivityLifecycle, RecentPayload } from './activity-service';
export { getSyncConfig, setSyncConfig, readSigningKeys } from './sync-settings';
export {
  servePull,
  serveAmendments,
  serveConceptsPage,
  serveMapElementsPage,
  drainConcepts,
  drainMapElements,
} from './sync-serve';
export {
  exportPushBundle,
  importPushBundle,
  exportPullBundle,
  importPullBundle,
  BundleSignatureError,
  BundleGapError,
} from './sync-bundle';
export { createSyncHandle } from './sync-handle';
export type { SyncHandle, SyncStatus, SyncDirectionStatus, SyncMode, SyncRunResult } from './sync-handle';
export type { TickResult } from './drain-worker';
export { sealDefinitionSecrets, sealForSave, secretRefsOf, type SealedSave } from './workflow-secret-seal';
export { duplicateWorkflow, newWorkflowId } from './workflow-duplicate';
export { setWorkflowEnabled } from './workflow-enabled';
export { isProtectedWorkflowId, rebuildSystemWorkflow, PROTECTED_WORKFLOW_IDS } from './system-workflows';
export {
  redactWorkflowSecrets, stripWorkflowSecrets, listWorkflowsRedacted, workflowErrorResult, createWorkflow, updateWorkflow,
  setWorkflowWebhookSecret, duplicateWorkflowById, deleteWorkflowById, resetSystemWorkflow, runSavedWorkflow,
  type WorkflowAdminResult, type ManualRunOutcome,
} from './workflow-admin';
export { workflowCreateFromImport, dropSecretRefs, droppedSecretKinds, workflowImportWithoutSecrets, type WorkflowCreateInput } from '@openldr/workflows/import';
export { syncWorkflowSchedules } from './workflow-schedules';
export { migrateWorkflowSecrets } from './workflow-secret-migrate';
export { mergePatients } from './patient-merge';
export { importFacilities, resolveKnownNationalSystem } from './facility-import';
export {
  createTestCatalog, parseCatalogListQuery, catalogChangeAction, catalogImportAudit, catalogUpdateAudit, catalogCreateAudit, catalogLabSettingsAudit, readCatalogImportFile, TestCatalogError,
  newTestId, TEST_CATALOG_SYSTEM, TEST_CODE_SYSTEM, TEST_CATEGORY_SYSTEM, TEST_CATEGORY_VALUE_SET, SPECIMEN_TYPE_VALUE_SET,
  LAB_TESTS_VALUE_SET, labTestsCompose, withLabTestsList,
  type TestCatalog, type CatalogTest, type CatalogTestInput, type CatalogListQuery, type CatalogListResult,
  type LabSettingsInput, type LabFieldsInput, type SpecimenCoding, CODING_PURPOSES, type CodingPurpose, type TestCoding, type TestCodingInput,
  type CatalogOptions, type CatalogCategoryOption, type CatalogSpecimenOption, type CatalogResultParamOption,
  type CatalogImportFile, type CatalogImportInput, type CatalogImportReport, type CatalogImportRefusal, type CatalogImportNote,
  type CatalogUnmatchedValue,
} from './test-catalog';
export * from './test-mapping';
export * from './result-fields';
export * from './loinc-hints';
export * from './marketplace-registries';
export * from './term-mappings';
export * from './terminology-writes';
export * from './facility-writes';
export * from './job-continue';
export * from './form-access';
export * from './form-entries';
export * from './form-submit';
export * from './form-admin';
export * from './dashboard-access';
export * from './dashboard-writes';
export * from './data-scope';
export { MAX_SELF_RESUMES } from './job-interruptions';
export * from './patient-identifier-systems';
export * from './patient-index';
export * from './patient-duplicates';
export * from './patient-mask';
export {
  AGE_UNITS, BIRTHDATE_ESTIMATED_EXTENSION, RESULT_PARAM_VALUE_SET, SEX_OPTIONS, ageIn, bandFit, bandInCatalog, findCatalogBand, matchBand, parseResultParams, patientBandKey,
  ALL_TYPE_SETTINGS, BAND_PREGNANCIES, BAND_SCOPES, BAND_SOURCES, DATE_LIMITS, RESULT_TYPES, isIsoDate, needsValueSet, settingsOf,
  type AgeUnit, type BandFit, type BandPatient, type SexOption, type TestResultParam, type ResultBand, type ResultType,
  type BandPregnancy, type BandScope, type BandSource, type DateLimit, type TypeSetting,
} from './result-params';
export {
  CATALOG_IMPORT_FIELDS, CATALOG_IMPORT_MAX_BYTES, CATALOG_IMPORT_MAX_ROWS,
  catalogColumnMapSchema, catalogValueMapSchema, catalogImportInputSchema, readHoursCell,
  type CatalogImportField, type CatalogColumnMap, type CatalogValueMap, type CategoryAnswer, type SpecimenAnswer,
} from './test-catalog-import';
export type { TableFileFormat } from './table-file';
export { readTableFile, TableFileError } from './table-file';
export type {
  FacilityImportDeps, FacilityImportOptions, FacilityImportResult,
  // Reachable through `FacilityImportResult` — exported so a consumer can name the type of a
  // `samples` bucket (the route and the CLI both render them) instead of re-declaring its shape.
  FacilitySample, FacilityChangeSample, FacilityImportBlockedReason,
} from './facility-import';
export {
  readColumnValues, FacilityFileUnreadableError,
  type ColumnValues, type ReadColumnValuesOptions,
} from './facility-column-values';
export {
  facilityXlsxToCsv, facilityXlsxTooLarge, FacilityXlsxError, FACILITY_IMPORT_MAX_XLSX_BYTES,
  type FacilityXlsxCsv, type FacilityXlsxRefusal,
} from './facility-xlsx';
// FAC-P1-05: the source→canonical controlled-field layer `importFacilities` now runs over every
// parsed record. Exported because `FacilityImportResult.unmapped`/`notValidated` are keyed/typed by
// `ControlledField`, so the route and the CLI cannot name those types without it — and because an
// operator-facing mapping UI needs `observedFieldSystem`/`CONTROLLED_VALUE_SETS` to know which
// coding system a raw value was captured under.
export {
  CONTROLLED_FIELDS, CONTROLLED_VALUE_SETS, observedFieldSystem,
  resolveControlledFields, applyControlledFields,
  FACILITY_IGNORE_MAP_TYPE, registerSlug,
} from './facility-controlled-fields';
export type { ControlledField, ControlledResolution } from './facility-controlled-fields';
// Task 1 (facility-level add-type, slice B): a register's own facility-type vocabulary, scoped by
// the register it came from. `valueSetForField`/`registerValueSetUrl` are declared in
// `facility-controlled-fields.ts` (see that file) and re-exported from the vocabulary module; both
// are exported here from the same module so callers have one import path.
export {
  registerLocalSystem, registerValueSetUrl, valueSetForField, addRegisterFacilityType,
  FacilityTypeCollisionError,
} from './facility-register-vocabulary';
// Task 2 (facility import mapping): offline column/value suggestion engine. Task 4 (HTTP route) and
// Task 9 (CLI) both call it — shared here so neither consumer re-declares the SYNONYMS table.
export {
  normaliseLabel, similarity, suggestColumns, suggestValues,
} from './facility-mapping-suggest';
export type {
  Suggestion, SuggestionConfidence, ColumnSuggestion, ValueCandidate, ValueSuggestion,
} from './facility-mapping-suggest';
// Task 5 (facility import mapping): writes the operator's controlled-field value-mapping decisions
// so `resolveControlledFields` picks them up on the next parse. Exported for Task 6's route and
// Task 8's wizard wiring.
export { saveFacilityValueMappings, FACILITY_VALUE_MAP_TYPE } from './facility-value-mappings';
export { revalidateImportRun, type RevalidateOutcome, type RevalidateInput } from './facility-revalidate';
export type { ValueMappingEntry, SaveValueMappingsResult } from './facility-value-mappings';
export { scanObservedFacilities, resolveObservedFacilities, publishFacilityMap, registryConceptCodeById, projectRegistryRows, retireRegistryConcepts, reprojectAfterRegistryDelete, listFacilityMappingConflicts } from './facility-reconcile';
export type { ReconcileDeps, ScanResult, ScanOptions, ResolvedFacility, ResolvedVia, PublishResult, FacilityMappingConflict } from './facility-reconcile';
export { linkMatchingFacilityCodes } from './facility-link-matching';
export type { LinkOutcome, LinkMatchingPair, LinkMatchingResult, LinkMatchingOutcome } from './facility-link-matching';
// Task 10 (facility durable-updates): surfaces Task 9's dimension-state resolver to the HTTP route
// and the CLI (apps/server/src/facilities-routes.ts's `GET /api/facilities/health`, packages/cli/
// src/facilities.ts's `openldr facilities jobs`) — previously only reachable from inside this
// package's own tests.
export { facilityHealth } from './facility-health';
export type { FacilityHealth, FacilityDimensionState } from './facility-health';
export {
  enrollSite,
  listSites,
  rotateSite,
  revokeSite,
  ensureCentralKeypair,
  AlreadyEnrolledError,
  SiteNotFoundError,
  InvalidSiteIdError,
  MissingCentralUrlError,
} from './enrollment';
export type { EnrollResult } from './enrollment';
export { installMarketplaceBundle } from './marketplace-install';
export { getSitePlan, saveSitePlan, copySitePlan, servePlan, takePlanResult, InvalidPlanError, NoPlanError } from './site-plans';
export type { SitePlanView } from './site-plans';
export { createSiteSignal, LIVE_LINK_HOLD_MS } from './site-signal';
export { announceSiteChange, announceSiteDecision, announceSyncConfigChange, listenForSiteChanges, listenForSiteDecisions, listenForSyncConfigChanges, SITE_DECISION_CHANNEL, SITE_CHANGE_CHANNEL, SYNC_CONFIG_CHANNEL } from './site-change';
export { createLiveLink, createPlanWorker, createWakeableRunner, LIVE_LINK_MIN_GAP_MS, LIVE_LINK_BACKOFF_MS, LIVE_LINK_BACKOFF_MAX_MS } from './live-link';
export type { LiveLinkDeps } from './live-link';
export type { SiteSignal } from './site-signal';
export {
  addSiteJob, listSiteJobs, serveJobs, takeJobResult, revealJobPassword, sweepJobSecrets, JOB_PASSWORD_DAYS,
  InvalidJobError, TooManyJobsError, JobNotFoundError, NotYourPasswordError, PasswordGoneError,
} from './site-jobs';
export type { JobRequester, SiteJobView } from './site-jobs';
export {
  approveSiteJob, declineSiteJob, recoverInterruptedJobs, jobRunLock, jobDeps, StaleJobError, JobBusyError, JobNotAllowedError,
} from './run-site-job';
export type { JobApprover, JobDecliner, JobDeps, SiteAccount } from './run-site-job';
export { planDifference, planDifferenceDeps, updateSupport } from './plan-difference';
export { applySitePlan, continueAfterUpdate, declineSitePlan, applyDeps, StalePlanError, recoverInterruptedApply, ApplyBusyError, auditActorOf, planApplyLock } from './apply-site-plan';
export type { ReviewedCapabilities, UpdateStarted } from './apply-site-plan';
export * from './update-files';
export { finishUpdate, finishUpdateDeps, finishUpdateAtStart, pendingUpdateVersion, currentApproverOf, checkUpdateWhileRunning, watchUpdates, startUpdateWatch } from './finish-update';
export type { FinishUpdateDeps, FinishUpdateOutcome, FinishUpdatePhase, WatchUpdatesOptions } from './finish-update';
export type { ApplyDeps, Approver } from './apply-site-plan';
export { createSitePlanRunner } from './site-plan-runner';
export type { PlanStep, PlanDifferenceDeps } from './plan-difference';
export type { InstallStores, InstallBundleOptions, InstallBundleResult } from './marketplace-install';
export { siteHealth, listSiteHealth, getSiteHealth, directionOutcome, NOT_HEARD_FROM_INTERVALS } from './site-health';
export type { SiteHealth, SiteHealthRow, DirectionOutcome } from './site-health';
export { CE_VERSION } from './plugin-registry';
export * from './db-context';
export { readAuthIssuerBinding, rebindAuthIssuer } from './auth-issuer-binding';
export { createPluginTarget } from './connector-target';
export { createConnectorDb, splitMssqlHost, type ConnectorDb } from './connector-db';
export {
  diagnoseConnector, classifyConnectError, DIAGNOSE_HINT_TEXT,
  type DiagnoseResult, type DiagnoseStep, type DiagnoseStepId, type DiagnoseStatus, type DiagnoseHint, type DiagnoseDeps,
} from './connector-diagnose';
export { testConnector } from './connector-test';
export {
  createImportService,
  type ImportService, type ImportRun, type ImportStatus, type ImportActor, type ImportAuditEvent, type ImportStartInput,
} from './import-run';
export type { ImportCopyService, CopyRun, CopyStatus, CopySetProgress, CopyEstimate } from './import-copy';
export { checkIdOf, FINDING_CODE, isLiveCheck, LABORATORY_CODE } from './import-check';
export type { ImportCheckService, ImportCheckStartInput, HeldItemsFilter, CheckRun, CheckStatus, CheckCounts, CheckLaboratory } from './import-check';
export { CopySetChangedError, copyEstimate, formatTimeLeft } from './import-copy';
export { createPluginRemoval, PluginStillStopping, ActiveVersionRemoval, REMOVE_KEEPS, type PluginRemoval, type RemovalPlan, type RemoveKeep } from './plugin-removal';
export {
  runSetupChecks, setupCheckDeps, SETUP_CHECK_TITLE, SETUP_HINT_TEXT,
  type SetupCheck, type SetupCheckDeps, type SetupCheckId, type SetupHint, type SetupReport, type SetupStatus,
} from './setup-checks';
export {
  installHoldsLabData, loadSampleData, LAB_DATA_RESOURCE_TYPES,
  type SampleDataDeps, type SampleDataCounts,
} from './sample-data';
export {
  getUserPreferences, saveUserPreferences, parseStoredPreferences, userPreferencesPatchSchema, studioPathSchema,
  type UserPreferences, type UserPreferencesPatch,
} from './user-preferences';
export {
  listLayouts, saveLayout, deleteLayout, layoutInputSchema, LayoutError, layoutErrorFromDb,
  type LayoutPreset, type LayoutList, type LayoutInput,
} from './layout-presets';
export {
  SITES_OFF_KEY, getSitesOff, setSiteOn, visibleSites, declaredSites, readPluginSites, updatePluginSite, PluginSitesError,
  type PluginSitesState, type PluginSitesDeps,
} from './plugin-sites';
export * from './ingest-context';
export { ingestAndWait, type IngestWait, type IngestOutcome } from './ingest-and-wait';
export * from './target-store';
export * from './terminology-context';
export * from './s3-config';
export * from './terminology-ingest-shared';
export * from './terminology-ingest-worker';
export {
  createFacilityImportWorker, createFacilityImportWorkerIfEnabled, FACILITY_IMPORT_STALE_LEASE_MS,
} from './facility-import-worker';
export type { FacilityImportWorker, FacilityImportWorkerDeps } from './facility-import-worker';
export * from './seed';
export * from './plugin-broker';
export * from './crash-audit';
export * from './crash-loop';
export * from './policy';
export { wipeInternalDatabase, resetInternalData, rebuildInternalDatabase, clearAuditAndRunHistory, listInternalDataTables, buildTruncateSql } from './danger';
export { recordAuditEvent } from './record-audit';
export {
  createReportScheduleService, ScheduleRuleError, ScheduleNotFoundError,
  type ReportScheduleService, type ScheduleInput, type SchedulePatchInput,
} from './report-schedules';
export { REPORT_SCHEDULE_DUE, createReportScheduler, type ReportScheduler, type ManualRun } from './report-scheduler';
export { checkReadOp, recordCheckRead } from './check-read-audit';
export type { CheckReadKind } from './check-read-audit';
export type { AuditActor, AuditDetails } from './record-audit';
export { createPluginHost, CE_READ_OPS, MAX_PATIENT_SCOPE_FACILITIES, MAX_AUDITED_IDS, type PluginHostDeps, type HostResult } from './plugin-host';
export { copyStorage } from './storage-copy';
export type { StorageCopyReport } from './storage-copy';
export {
  listNotifications, markNotificationsRead, markAllNotificationsRead,
  getNotificationPrefs, saveNotificationPrefs,
  syncRowToNotification, auditRowToNotification, centralChangesToNotification, passesPrefs, PRIORITY_RANK,
} from './notifications';
export type { Notification, NotificationType, NotificationPriority, NotificationPreference, NotificationCtx } from './notifications';

/** Delete all dashboards and restore the built-in sample. Internal DB only. */
export async function dangerResetDashboards(ctx: AppContext): Promise<void> {
  for (const d of await ctx.dashboards.store.list()) await ctx.dashboards.store.remove(d.id);
  await seedDefaultDashboard(ctx.dashboards.store);
}

/** Empty the audit log + workflow run history. Internal DB only. */
export async function dangerClearAudit(ctx: AppContext): Promise<void> {
  await clearAuditAndRunHistory(ctx.internalDb);
}

/** Wipe ALL internal-DB data and reseed factory defaults. Never touches the external target
 *  store or Keycloak. Reseed uses a fresh DbContext exactly like the SEED_ON_START boot path. */
export async function dangerFactoryReset(ctx: AppContext): Promise<void> {
  // U4 of the Dec 8 CLI run: after the wipe, the migrations run down and up again, so the reference
  // rows they write (publishers, code systems, value sets) are back as on a fresh install.
  const wiped = await resetInternalData(ctx.internalDb);
  ctx.logger.warn({ tables: wiped.length }, 'factory reset: internal DB wiped and rebuilt from the migrations, reseeding');
  // Admin-lockout guard: wipeInternalDatabase() TRUNCATEs roles/role_capabilities/user_roles
  // along with everything else, and seedDatabase() deliberately does NOT reseed roles (that
  // seed is routed through createAppContext's unconditional boot-time call — see the comment
  // beside `const roles = createRoleStore(internal.db)` above). Without this call a live server
  // would be left with zero roles — and once RBAC enforcement lands, nobody holding
  // `roles.manage` — until the process restarts. seedSystemRoles() is idempotent, so calling it
  // here is safe even though createAppContext already seeded it once at boot.
  // It runs before seedDatabase(), as at boot, because the seed limits the new Lab order to
  // seeded roles (design 2026-11-22-form-entries 5.6).
  await ctx.roles.seedSystemRoles();
  const dbCtx = await createDbContext(ctx.cfg);
  try {
    await seedDatabase(dbCtx, ctx);
  } finally {
    await dbCtx.close();
  }
  // The wipe empties the starter pack tables too, and only boot writes them. Without this the
  // builder offers no pack until the process restarts. Best-effort, as at boot.
  await ctx.starterPacks.replaceSeeded(seededStarterPacks()).catch((err) => {
    ctx.logger.warn({ err }, 'starter-pack reseed after factory reset failed');
  });
  ctx.featureFlags.invalidate();
}

/** What sample data touches, taken from a running app context. The route uses this. */
export function sampleDataDeps(ctx: AppContext): SampleDataDeps {
  return {
    cfg: ctx.cfg,
    targetEngine: ctx.targetEngine,
    targetDb: ctx.store.db as unknown as SampleDataDeps['targetDb'],
    listByType: (type, limit) => ctx.fhirStore.listByType(type, limit),
    seedTarget: ctx,
  };
}
export { inspectConnectorConfig, updateConnectorConfig, hostConnectorPatchSchema, hostConnectorCreateSchema, createHostConnector, testHostConnector, removeConnector, type ConnectorConfigView, type HostConnectorInput } from './connector-config';

export { setAccountStatus, AccountNotFoundError } from './account-status';
export {
  createSetupCode, createLocalAccount, resetLocalPassword, endLocalSessions, generateTemporaryPassword,
  LocalSignInNotEnabledError, SetupAlreadyDoneError, UnknownUserError, UnknownRoleError,
} from './local-accounts';
export {
  createDirectoryAccount, RolesNeedIdentityAdminError, AccountLeftDisabledError, AccountStateUnknownError,
  type CreateDirectoryAccountInput, type CreatedDirectoryAccount,
} from './directory-accounts';
export { replaceUserRoles } from './user-roles';
export {
  ACCESS_KEY_PREFIX, generateAccessKey, hashAccessKey, looksLikeAccessKey,
  createAccessKey, listAccessKeys, revokeAccessKey, resolveAccessKey, checkAccessKeyInput,
  UnknownAccessKeyError, AccessKeyInputError, type KeyContext,
} from './access-keys';
export { SubjectLinkConflictError } from '@openldr/users';


export { listUserDirectory, directoryPageInput } from './user-directory';
export type { DirectoryPage, DirectorySummary } from './user-directory';

export { createWebhookReceiptService } from './workflow-receipts';
export type { WorkflowReceipt, WorkflowReceiptService } from '@openldr/workflows';
export * from './custom-query-transfer';
export * from './facility-register-file';
export * from './facility-register-source-input';
export * from './content-pack-install';
export * from './content-pack-profile';
