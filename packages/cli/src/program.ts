import { runConnectorAllow, runConnectorPlugins, runConnectorRevoke } from './connector-access';
import { runHostsAdd, runHostsList, runHostsRemove, runHostsSelf, runTrustAdd, runTrustList, runTrustRemove, runTrustUnlock } from './network';
import { runPluginCall } from './plugin-call';
import { Command, Option, type ParseOptions } from 'commander';
import { loadConfig } from '@openldr/config';
import { createAppContext } from '@openldr/bootstrap';
import { exitCodeFor, formatHealthTable } from './format';
import { redactError } from './redact-error';
import { sendLogsToStderr } from '@openldr/core';
import { runFhirValidate, formatFhirValidate } from './fhir';
import { runDbMigrate, runDbReset, runDbSeed, runDbReproject, runDbWarehouseStatus, runDbDatasetsList, runDbDatasetsRebuild, runDbDatasetsDelete } from './db';
import { runAuthRebindIssuer, runAuthSetupCode } from './auth';
import { runDashboardsShare } from './dashboards';
import { runBackupExport, runBackupList, runBackupNow, runBackupSchedule, type BackupScheduleOpts } from './backup';
import { runDashboardsExport, runDashboardsImport, runDashboardsList } from './dashboards-transfer';
import { runUsersScope, type UsersScopeOpts } from './users-scope';
import { runFormsExtract, runFormsList, runFormsLint, runFormsVersions, runFormsRestore, runFormsAccess } from './forms';
import { runFormsEntries, runFormsVoidEntry } from './form-entries';
import { runFormsSubmit } from './forms-submit';
import { runFormsCopy, runFormsDelete, runFormsExport, runFormsExportBundle, runFormsImport, runFormsPublish, runFormsStatus } from './forms-admin';
import { runList as runReportDesignList, runDelete as runReportDesignDelete, runPublish as runReportDesignPublish, runVersions as runReportDesignVersions } from './report-design';
import { runList as runReportDefList, runDelete as runReportDefDelete } from './report-def';
import { runReportDefAdd, runReportDefSetStatus, runReportDesignCopy, runReportCategoriesList, runReportCategoriesAdd, runReportCategoriesRemove } from './report-admin';
import { runIngest, runPipelineStatus, runPipelineRetry, runPipelineLogs, runQueueStatus, runProvenanceAudit } from './ingest';
import { runPluginInstall, runPluginList, runPluginTest, runPluginRun, runPluginRemove } from './plugin';
import { runPluginVersionRemove, runWholePluginRemove } from './plugin-removal';
import { runReportList, runReportRun, runReportGlassExport } from './report';
import {
  runReportSchedulesAdd, runReportSchedulesChange, runReportSchedulesList, runReportSchedulesRemove, runReportSchedulesRun,
} from './report-schedules';
import { runAuditList } from './audit';
import { runWorkflowReceiptsList, runWorkflowReceiptShow, runWorkflowSetEnabled, runWorkflowRunContinue } from './workflows';
import {
  runWorkflowsCopy, runWorkflowsDelete, runWorkflowsExport, runWorkflowsImport, runWorkflowsList, runWorkflowsReset, runWorkflowsRun,
  runWorkflowsRunsList, runWorkflowsRunsShow, runWorkflowsSetSecret,
} from './workflows-admin';
import { runWorkflowMapTest } from './workflow-map';
import {
  runUserDirectoryList, runUserList, runUsersList, runUserShow, runUserCreate, runUserSetRole, runUserSetStatus, runUserPreferencesShow, runUserPreferencesSet,
  runUserResetPassword, runUserEndSessions, runUserKeyList, runUserKeyCreate, runUserKeyRevoke,
} from './user';
import { runExport } from './export';
import { runTargetStoreTest } from './target-store';
import { runStorageCopy } from './storage';
import { runTerminologyImport, runTerminologyLookup, runTerminologyValidate, runTerminologyExpand, runTerminologyTranslate, runPublisherList, runPublisherCreate, runSystemList, runSystemCreate, runTermList, runValueSetList, runOntologyBuild, runOntologyRebuild, runOntologyList, runOntologyUnlink, runDistributionImport, runDistributionPurge, runTerminologyJobStatus, runTerminologyJobContinue } from './terminology';
import { runMarketVerify, runMarketInstall, runMarketBrowse, runMarketAdd, runMarketUpdate, runMarketList, runMarketRollback, runMarketEnable, runMarketDisable, runMarketRemove, runMarketRemoveCommand } from './market';
import { runMarketSites } from './market-sites';
import { runLayoutsList, runLayoutsSet, runLayoutsDelete } from './layouts';
import { runArtifactKeygen, runArtifactNew, runArtifactBuild, runArtifactPack, runArtifactSign, runArtifactTest, runArtifactPublish } from './artifact';
import { runMarketRegistryList, runMarketRegistryAdd, runMarketRegistrySet } from './market-registry';
import { runTermMappingAdd, type TermMappingAddOpts } from './terminology-mapping';
import { runTermAdd, runTermImport, runTermSet, runValueSetImport, type TermAddOpts, type TermSetOpts } from './terminology-terms';
import { runSettingsFlagsList, runSettingsFlagsSet, runSettingsDanger, runSettingsSyncShow, runSettingsSyncSet, runSettingsNumbersList, runSettingsNumbersSet, runSettingsValidationShow, runSettingsValidationSet, runSettingsLabShow, runSettingsLabSet, runSettingsUpdateCheck } from './settings';
import { runRolesList, runRolesShow, runRolesCreate, runRolesEdit, runRolesDelete, runRolesGrant, runRolesRevoke, runRolesDoctor, runUserAssignRole, runUserUnassignRole } from './roles';
import { runDataExposureList, runDataExposureHide, runDataExposureShow } from './data-exposure';
import { runCentralChanges, runCentralApproveJob, runCentralDeclineJob, runCentralApprove, runCentralDecline } from './central';
import { runSyncJobList, runSyncJobAdd, runSyncJobDisable, runSyncJobReset, runSyncJobPassword } from './sync-jobs';
import { runSyncStatus, runSyncNow, runSyncEnroll, runSyncList, runSyncHealth, runSyncSite, runSyncPlanShow, runSyncPlanSet, runSyncPlanCopy, runSyncRotate, runSyncRevoke, runSyncAmend, runSyncMergePatient, runSyncExport, runSyncImport, runSyncQuarantineList, runSyncQuarantineRetry, runSyncDivergenceList, runSyncDivergenceShow, runSyncDivergenceClear } from './sync';
import { runErrorsList } from './errors';
import { runUpdateCheck, UPDATE_ERROR_EXIT } from './update';
import {
  runFacilitiesImport, runFacilitiesScanObserved, runFacilitiesPublish, runFacilitiesConflicts, runFacilitiesJobs,
  runFacilitiesImportRuns, runFacilitiesImportRun, runFacilitiesImportRunCancel, runFacilitiesImportRunContinue, runFacilitiesImportRunRevalidate,
  runFacilitiesImportSources, runFacilitiesRegisterSource,
  runFacilitiesSuggestMap, runFacilitiesSuggestValues, runFacilitiesList,
  runFacilitiesDelete, runFacilitiesAddType, runFacilitiesLinkMatching,
} from './facilities';
import { runFacilityAdd, runFacilitySet } from './facilities-write';
import {
  runTestCatalogList, runTestCatalogChange, runTestCatalogImport, runTestCatalogExport, runTestCatalogParams, runTestCatalogSet, runTestCatalogAdd, runTestCatalogLab, type TestCatalogAddOpts, type TestCatalogLabOpts,
  type TestCatalogListOpts, type TestCatalogImportOpts, type TestCatalogSetOpts,
} from './test-catalog';
import { runLabRequisitionsRebuild } from './requisitions';
import {
  runTestMappingList, runTestMappingSet, runTestMappingClear, runTestMappingExport, runTestMappingImport,
  runTestMappingRebuild, runTestMappingMatch, type TestMappingListOpts,
} from './test-mapping';
import {
  runResultFieldsList, runResultFieldsLink, runResultFieldsUnlink, runResultFieldsExport, runResultFieldsImport,
  runResultFieldsAdd, type ResultFieldsAddOpts, type ResultFieldsListOpts,
} from './result-fields';
import { runLoincHints, runResultFieldsFromLoinc } from './loinc-hints';
import {
  runDuplicatesDismiss, runDuplicatesExport, runDuplicatesList, runDuplicatesRestore, type DuplicatesListOpts,
  runIdentifierSystemsList, runIdentifierSystemsSet, runPatientsList, runPatientsShow,
  type IdentifierSystemsSetOpts, type PatientsListOpts,
} from './patients';
import { runQueryDataset } from './query-dataset';
import { runQueryRun } from './query-run';
import { runQueryExport, runQueryImport, runQueryGroupsList, runQueryGroupsCreate, runQueryGroupsRename, runQueryGroupsDelete, runQueryGroupsMove } from './query';
import { setActorOverride } from './cli-actor';
import { guardServed, NAME_OPTIONS, nameRefusalText } from './served';
import { commandPath, listCommands, runCommandsList } from './command-list';
import { COMMAND_META, type CommandKind } from './command-meta';
import { assertSafeUrl, CredentialError, findCredential, PlainHttpError, serverUrl } from './client/credentials';
import { NOT_PREPARED, runThroughApp, wordsAfterPath } from './client/run-through-app';
import { runLogin, runLogout, runWhoami, type LoginIo } from './client/session';
import { homeOf } from './client/session-file';

/** login, logout and whoami run in this process, on the real terminal and environment. */
function loginIo(): LoginIo {
  return {
    env: process.env, platform: process.platform, homedir: homeOf(process.env, process.platform),
    stdin: process.stdin, out: process.stdout, err: process.stderr,
  };
}

/** The server address for login, logout and whoami: the client program's root --server-url, then
 *  OPENLDR_URL, then the default. buildProgram() alone has no --server-url. */
function sessionServerUrl(program: { opts(): Record<string, unknown> }): string {
  return serverUrl({ url: program.opts().serverUrl as string | undefined, env: process.env });
}

// Builds a fresh, unstarted `openldr` Command tree. Extracted out of index.ts so that:
//  - index.ts needs no is-main-module guard. It builds the tree and parses either the real
//    process argv or, when the server started it, the argv the server handed over (served.ts).
//  - tests can construct their own fresh Command per test to exercise commander's own option
//    defaults (e.g. `facilities import`'s `--apply` default) without any shared state between
//    tests and without triggering a real parse of the test runner's own argv.
export function buildProgram(): Command {
  // Results go to stdout and `--json` output is piped into other tools, so logs go to stderr.
  // Set before any command builds a context, since each context makes its logger at that point.
  sendLogsToStderr();
  const program = new Command();
  program.name('openldr').description('OpenLDR CE operator CLI');
  program.option('--actor <name>', 'audit actor name for this invocation (defaults to the OS user)');

  const workflows = program.command('workflows').description('List, add, copy, run and remove workflows, and turn them on or off');
  const wfFail = (command: string) => (err: unknown) => { process.stderr.write(`workflows ${command} failed: ${redactError(err)}\n`); process.exitCode = 1; };
  workflows.command('list').description('List workflows with their state. Secrets are hidden, as in the studio list.')
    .option('--json', 'emit JSON', false)
    .action(async (opts: { json: boolean }) => { process.exitCode = await runWorkflowsList(opts).catch(wfFail('list')) ?? 1; });
  workflows.command('export <workflowId>').description('Write a workflow to a file that import reads. Secrets are left out.')
    .requiredOption('--out <file>', 'the file to write')
    .option('--json', 'emit JSON', false)
    .action(async (workflowId: string, opts: { out: string; json: boolean }) => { process.exitCode = await runWorkflowsExport(workflowId, opts).catch(wfFail('export')) ?? 1; });
  workflows.command('import <file>').description('Add a workflow from a file, as Import in the studio')
    .option('--json', 'emit JSON', false)
    .action(async (file: string, opts: { json: boolean }) => { process.exitCode = await runWorkflowsImport(file, opts).catch(wfFail('import')) ?? 1; });
  workflows.command('copy <workflowId>').description('Make a disabled copy with a new webhook secret, as Duplicate in the studio')
    .option('--json', 'emit JSON', false)
    .action(async (workflowId: string, opts: { json: boolean }) => { process.exitCode = await runWorkflowsCopy(workflowId, opts).catch(wfFail('copy')) ?? 1; });
  workflows.command('delete <workflowId>').description('Delete a workflow with its secrets and schedules. Refuses without --force.')
    .option('--force', 'delete it', false)
    .option('--json', 'emit JSON', false)
    .action(async (workflowId: string, opts: { force: boolean; json: boolean }) => { process.exitCode = await runWorkflowsDelete(workflowId, opts).catch(wfFail('delete')) ?? 1; });
  workflows.command('reset <workflowId>').description('Put a system workflow back to its default. Refuses without --force.')
    .option('--force', 'reset it', false)
    .option('--json', 'emit JSON', false)
    .action(async (workflowId: string, opts: { force: boolean; json: boolean }) => { process.exitCode = await runWorkflowsReset(workflowId, opts).catch(wfFail('reset')) ?? 1; });
  workflows.command('run <workflowId>').description('Run a saved workflow now, as Run in the studio. Its steps save and send as they always do.')
    .option('--input <file>', 'a JSON file to pass as the trigger input')
    .option('--json', 'emit JSON', false)
    .action(async (workflowId: string, opts: { input?: string; json: boolean }) => { process.exitCode = await runWorkflowsRun(workflowId, opts).catch(wfFail('run')) ?? 1; });
  workflows.command('set-secret <workflowId> <secretFile>')
    .description("Give a webhook trigger a new secret read from a file. Senders using the old one are refused. Refuses without --force.")
    .option('--node <nodeId>', 'the webhook trigger, when the workflow has more than one')
    .option('--force', 'set it', false)
    .option('--json', 'emit JSON', false)
    .action(async (workflowId: string, secretFile: string, opts: { node?: string; force: boolean; json: boolean }) => {
      process.exitCode = await runWorkflowsSetSecret(workflowId, secretFile, opts).catch(wfFail('set-secret')) ?? 1;
    });
  const wfRuns = workflows.command('runs').description('Recorded workflow runs');
  wfRuns.command('list <workflowId>').description('List a workflow\'s runs, newest first')
    .option('--limit <n>', 'page size, 1 to 100', '25')
    .option('--offset <n>', 'zero-based offset', '0')
    .option('--json', 'emit JSON', false)
    .action(async (workflowId: string, opts: { limit: string; offset: string; json: boolean }) => { process.exitCode = await runWorkflowsRunsList(workflowId, opts).catch(wfFail('runs list')) ?? 1; });
  wfRuns.command('show <runId>').description('Show one run with each step\'s result')
    .option('--json', 'emit JSON', false)
    .action(async (runId: string, opts: { json: boolean }) => { process.exitCode = await runWorkflowsRunsShow(runId, opts).catch(wfFail('runs show')) ?? 1; });
  workflows.command('map-test <workflowId> <nodeId> <file>')
    .description('Run a Map to FHIR node\'s saved mapping on a .json list or .csv file. Prints counts and reasons; with --json, each row\'s result including its records. A CSV cell is read as text with the spaces around it cut, and a blank cell is left out. Extract from File with \'Read every cell as text\' on gives the same rows but keeps those spaces.')
    .option('--json', 'emit the full per-row results, records included', false)
    .action(async (workflowId: string, nodeId: string, file: string, opts: { json: boolean }) => {
      try { process.exitCode = await runWorkflowMapTest(workflowId, nodeId, file, opts); }
      catch { process.stderr.write('Map test unavailable.\n'); process.exitCode = 1; }
    });
  workflows.command('run-continue <workflowId> <requestId>')
    .description('Continue an interrupted run: start a new run with its stored input')
    .option('--json', 'emit JSON', false)
    .action(async (workflowId: string, requestId: string, opts: { json: boolean }) => {
      process.exitCode = await runWorkflowRunContinue(workflowId, requestId, opts);
    });
  workflows.command('enable <workflowId>')
    .description('Turn a workflow on, as Enable in the studio. Refused when another enabled workflow uses its webhook path.')
    .action(async (workflowId: string) => { process.exitCode = await runWorkflowSetEnabled(workflowId, true); });
  workflows.command('disable <workflowId>')
    .description('Turn a workflow off, as Disable in the studio. Nothing else about it changes.')
    .action(async (workflowId: string) => { process.exitCode = await runWorkflowSetEnabled(workflowId, false); });
  const receipts = workflows
    .command('receipts').description('Inspect durable webhook requests');
  receipts.command('list <workflowId>').description('List webhook receipts for a workflow')
    .option('--limit <n>', 'page size, 1 to 100', '25')
    .option('--offset <n>', 'zero-based offset', '0')
    .option('--json', 'emit JSON', false)
    .action(async (workflowId: string, opts: { limit: string; offset: string; json: boolean }) => {
      try { process.exitCode = await runWorkflowReceiptsList(workflowId, opts); }
      catch { process.stderr.write('Workflow receipts unavailable.\n'); process.exitCode = 1; }
    });
  receipts.command('show <requestId>').description('Show receipt status and outcome')
    .option('--json', 'emit JSON', false)
    .action(async (requestId: string, opts: { json: boolean }) => {
      try { process.exitCode = await runWorkflowReceiptShow(requestId, opts); }
      catch { process.stderr.write('Workflow receipt unavailable.\n'); process.exitCode = 1; }
    });

  const workflowHosts = workflows.command('hosts').description('The hosts a workflow HTTP step may call');
  workflowHosts.command('list').description('List the allowed hosts, where each comes from, and whether a workflow may call this OpenLDR')
    .option('--json', 'emit JSON', false)
    .action(async (opts: { json: boolean }) => {
      try { process.exitCode = await runHostsList(opts); }
      catch (err) { process.stderr.write(`workflows hosts list failed: ${redactError(err)}\n`); process.exitCode = 1; }
    });
  workflowHosts.command('add <host>').description('Let a workflow call a host: a host name or an IP address, with no port and no path')
    .action(async (host: string) => {
      try { process.exitCode = await runHostsAdd(host); }
      catch (err) { process.stderr.write(`workflows hosts add failed: ${redactError(err)}\n`); process.exitCode = 1; }
    });
  workflowHosts.command('remove <host>').description('Stop workflows calling a host. Refuses without --force')
    .option('--force', 'confirm the removal', false)
    .action(async (host: string, opts: { force: boolean }) => {
      try { process.exitCode = await runHostsRemove(host, opts); }
      catch (err) { process.stderr.write(`workflows hosts remove failed: ${redactError(err)}\n`); process.exitCode = 1; }
    });
  workflowHosts.command('self <state>').description('Let a workflow call this OpenLDR itself, on its own address and port only. State is on or off')
    .action(async (value: string) => {
      try { process.exitCode = await runHostsSelf(value); }
      catch (err) { process.stderr.write(`workflows hosts self failed: ${redactError(err)}\n`); process.exitCode = 1; }
    });

  const trust = program.command('trust').description('The certificates this OpenLDR trusts for its own outgoing HTTPS calls');
  trust.command('list').description('List the trusted certificates and whether the running server uses each one')
    .option('--json', 'emit JSON', false)
    .action(async (opts: { json: boolean }) => {
      try { process.exitCode = await runTrustList(opts); }
      catch (err) { process.stderr.write(`trust list failed: ${redactError(err)}\n`); process.exitCode = 1; }
    });
  trust.command('add [file]').description('Trust a certificate from a PEM file, or from the server at --address. Asks first, unless --fingerprint is given and matches. Used after a restart')
    .option('--address <host:port>', 'read the certificate the server at this address shows. Needs --fingerprint')
    .option('--fingerprint <sha256>', 'the SHA-256 fingerprint the certificate must have')
    .action(async (file: string | undefined, opts: { address?: string; fingerprint?: string }) => {
      try { process.exitCode = await runTrustAdd({ file, from: opts.address, fingerprint: opts.fingerprint }); }
      catch (err) { process.stderr.write(`trust add failed: ${redactError(err)}\n`); process.exitCode = 1; }
    });
  trust.command('remove <fingerprint>').description('Stop trusting a certificate. Refuses without --force. Takes effect after a restart')
    .option('--force', 'confirm the removal', false)
    .action(async (fingerprint: string, opts: { force: boolean }) => {
      try { process.exitCode = await runTrustRemove(fingerprint, opts); }
      catch (err) { process.stderr.write(`trust remove failed: ${redactError(err)}\n`); process.exitCode = 1; }
    });
  trust.command('unlock').description('Remove a lock that an interrupted change left on the list. Refuses without --force, and refuses a lock younger than 30 seconds. That age does not prove the change stopped')
    .option('--force', 'confirm that no other change is running', false)
    .action(async (opts: { force: boolean }) => {
      try { process.exitCode = await runTrustUnlock(opts); }
      catch (err) { process.stderr.write(`trust unlock failed: ${redactError(err)}\n`); process.exitCode = 1; }
    });

  const connectors = program.command('connectors').description('Inspect and update host connector configuration');
  connectors.command('inspect <id>').description('Print ordinary configuration and secret presence as JSON')
    .action(async (id: string) => {
      try { process.exitCode = await runConnectorInspect(id); }
      catch { process.stderr.write('Connector configuration unavailable.\n'); process.exitCode = 1; }
    });
  connectors.command('update <id>').description('Change the settings of a connector from a JSON patch file').requiredOption('--file <path>', 'JSON patch; omitted or blank secrets remain stored')
    .action(async (id: string, opts: { file: string }) => {
      try { process.exitCode = await runConnectorUpdate(id, opts.file); }
      catch { process.stderr.write('Connector update failed. Check the connector ID and JSON patch.\n'); process.exitCode = 1; }
    });
  connectors.command('diagnose <id>').description('Check a host connector step by step: name, SQL Browser, port, login, version')
    .option('--json', 'emit JSON', false)
    .action(async (id: string, opts: { json: boolean }) => {
      try { process.exitCode = await runConnectorDiagnose(id, opts); }
      catch { process.stderr.write('Connector diagnosis unavailable. Check the connector ID; only host connectors can be diagnosed.\n'); process.exitCode = 1; }
    });
  connectors.command('list').description('List connectors: id, type or plugin, name, on or off. No settings or secrets')
    .option('--json', 'emit JSON', false)
    .action(async (opts: { json: boolean }) => {
      try { process.exitCode = await runConnectorList(opts); }
      catch { process.stderr.write('Connector list unavailable.\n'); process.exitCode = 1; }
    });
  connectors.command('plugins <id>').description('List the plugins that may use a connector, each on or off')
    .option('--json', 'emit JSON', false)
    .action(async (id: string, opts: { json: boolean }) => {
      try { process.exitCode = await runConnectorPlugins(id, opts); }
      catch (err) { process.stderr.write(`connectors plugins failed: ${redactError(err)}\n`); process.exitCode = 1; }
    });
  connectors.command('allow <id> <plugin>').description('Let a plugin use a connector. CE keeps its password; the plugin reaches only its address')
    .action(async (id: string, plugin: string) => {
      try { process.exitCode = await runConnectorAllow(id, plugin); }
      catch (err) { process.stderr.write(`connectors allow failed: ${redactError(err)}\n`); process.exitCode = 1; }
    });
  connectors.command('revoke <id> <plugin>').description('Stop a plugin using a connector')
    .action(async (id: string, plugin: string) => {
      try { process.exitCode = await runConnectorRevoke(id, plugin); }
      catch (err) { process.stderr.write(`connectors revoke failed: ${redactError(err)}\n`); process.exitCode = 1; }
    });
  connectors.command('add').description('Add a database connector from a JSON file: {"name", "type", "config"}. Prints the new id')
    .requiredOption('--file <path>', 'JSON file with name, type (postgres, mysql, microsoft-sql, ...) and config')
    .action(async (opts: { file: string }) => {
      try { process.exitCode = await runConnectorAdd(opts.file); }
      catch { process.stderr.write('Connector add failed. Check the type and the config fields in the JSON file.\n'); process.exitCode = 1; }
    });
  connectors.command('test <id>').description('Open a test connection to a database connector with its stored credentials')
    .action(async (id: string) => {
      try { process.exitCode = await runConnectorTest(id); }
      catch { process.stderr.write('Connector test unavailable. Check the connector ID; only database connectors can be tested here.\n'); process.exitCode = 1; }
    });
  connectors.command('remove <id>').description('Remove a connector. Refuses without --force')
    .option('--force', 'confirm the removal', false)
    .action(async (id: string, opts: { force: boolean }) => {
      try { process.exitCode = await runConnectorRemove(id, opts); }
      catch { process.stderr.write('Connector remove failed.\n'); process.exitCode = 1; }
    });

  const imports = program.command('import').description('Import from a database connector with a plugin that declares an import source');
  imports.command('allow <plugin> <connector>').description('Let a plugin read one database connector')
    .action(async (plugin: string, connector: string) => {
      try { process.exitCode = await runImportAllow(plugin, connector); } catch (err) { process.stderr.write(`import allow failed: ${redactError(err)}\n`); process.exitCode = 1; }
    });
  imports.command('revoke <plugin> <connector>').description('Stop a plugin reading a database connector')
    .action(async (plugin: string, connector: string) => {
      try { process.exitCode = await runImportRevoke(plugin, connector); } catch (err) { process.stderr.write(`import revoke failed: ${redactError(err)}\n`); process.exitCode = 1; }
    });
  imports.command('allowed <plugin>').description('List the connectors a plugin may read').option('--json', 'emit JSON', false)
    .action(async (plugin: string, opts: { json: boolean }) => {
      try { process.exitCode = await runImportAllowed(plugin, opts); } catch (err) { process.stderr.write(`import allowed failed: ${redactError(err)}\n`); process.exitCode = 1; }
    });
  imports.command('start').description('Start an import and wait for it. Ctrl+C stops it at the next page; it can be resumed')
    .requiredOption('--plugin <id>', 'the importing plugin')
    .requiredOption('--connector <id>', 'the database connector to read (must be allowed for the plugin)')
    .option('--option <name=value...>', 'a plugin option, repeatable (for example tz=+02:00)')
    .option('--limit <n>', 'stop after this many source records')
    .option('--page-size <n>', 'source records per page, 1 to 2000 (default 500)')
    .option('--dry-run', 'read and map, save nothing', false)
    .option('--json', 'emit JSON', false)
    .action(async (opts: { plugin: string; connector: string; option?: string[]; limit?: string; pageSize?: string; dryRun: boolean; json: boolean }) => {
      try { process.exitCode = await runImportStart(opts); } catch (err) { process.stderr.write(`import start failed: ${redactError(err)}\n`); process.exitCode = 1; }
    });
  imports.command('resume <plugin> <run>').description('Carry on a stopped, failed or interrupted import from where it stopped').option('--json', 'emit JSON', false)
    .action(async (plugin: string, run: string, opts: { json: boolean }) => {
      try { process.exitCode = await runImportResume(plugin, run, opts); } catch (err) { process.stderr.write(`import resume failed: ${redactError(err)}\n`); process.exitCode = 1; }
    });
  imports.command('status <plugin> [run]').description('Show one import run, or every run of a plugin').option('--json', 'emit JSON', false)
    .action(async (plugin: string, run: string | undefined, opts: { json: boolean }) => {
      try { process.exitCode = await runImportStatus(plugin, run, opts); } catch (err) { process.stderr.write(`import status failed: ${redactError(err)}\n`); process.exitCode = 1; }
    });
  imports.command('stop <plugin> <run>').description('Stop a running import at its next page')
    .action(async (plugin: string, run: string) => {
      try { process.exitCode = await runImportStop(plugin, run); } catch (err) { process.stderr.write(`import stop failed: ${redactError(err)}\n`); process.exitCode = 1; }
    });
  imports.command('failures <plugin> <run>').description('List the source records that failed, with an error code each').option('--json', 'emit JSON', false)
    .action(async (plugin: string, run: string, opts: { json: boolean }) => {
      try { process.exitCode = await runImportFailures(plugin, run, opts); } catch (err) { process.stderr.write(`import failures failed: ${redactError(err)}\n`); process.exitCode = 1; }
    });
  const copies = imports.command('copy').description('Copy the rows of a source database to OpenLDR\'s own disk. The server does the copying');
  copies.command('start').description('Ask for a copy, or for a stopped or finished one to carry on, and return. The server does the copying')
    .requiredOption('--plugin <id>', 'the plugin that names the rows to copy')
    .requiredOption('--connector <id>', 'the database connector to read (must be allowed for the plugin)')
    .option('--option <name=value...>', 'a plugin option, repeatable (for example tz=+02:00)')
    .option('--page-size <n>', 'source keys per page, 1 to 2000 (default 2000, or the page size of a copy that carries on)')
    .option('--reread', 'empty every set whose SQL changed and read it again from the start', false)
    .option('--json', 'emit JSON', false)
    .action(async (opts: { plugin: string; connector: string; option?: string[]; pageSize?: string; reread: boolean; json: boolean }) => {
      try { process.exitCode = await runImportCopyStart(opts); } catch (err) { process.stderr.write(`import copy start failed: ${redactError(err)}\n`); process.exitCode = 1; }
    });
  copies.command('status <plugin> [copy]').description('Show one copy, or every copy of a plugin').option('--json', 'emit JSON', false)
    .action(async (plugin: string, copy: string | undefined, opts: { json: boolean }) => {
      try { process.exitCode = await runImportCopyStatus(plugin, copy, opts); } catch (err) { process.stderr.write(`import copy status failed: ${redactError(err)}\n`); process.exitCode = 1; }
    });
  copies.command('stop <plugin> <copy>').description('Stop a copy at its next page. The rows copied so far stay')
    .action(async (plugin: string, copy: string) => {
      try { process.exitCode = await runImportCopyStop(plugin, copy); } catch (err) { process.stderr.write(`import copy stop failed: ${redactError(err)}\n`); process.exitCode = 1; }
    });
  copies.command('delete <plugin> <copy>').description('Delete a stopped or finished copy and every row it holds. Refuses without --force')
    .option('--force', 'confirm the delete', false)
    .action(async (plugin: string, copy: string, opts: { force: boolean }) => {
      try { process.exitCode = await runImportCopyDelete(plugin, copy, opts); } catch (err) { process.stderr.write(`import copy delete failed: ${redactError(err)}\n`); process.exitCode = 1; }
    });

  const checkRuns = imports.command('check').description('Check a finished copy with a plugin that decodes each request. The server does the checking');
  checkRuns.command('start').description('Ask for a check of a finished copy and return. A stopped or failed check carries on from where it stopped. The server does the checking')
    .requiredOption('--plugin <id>', 'the plugin that decodes the requests')
    .requiredOption('--copy <copy>', 'the finished copy to check')
    .option('--reference <copy>', 'a copy of reference records to compare with. With none, requests are saved as not compared')
    .option('--option <name=value...>', 'a plugin option, repeatable (for example tz=+02:00)')
    .option('--page-size <n>', 'requests per page, 1 to 2000 (default 500, or the page size of a check that carries on)')
    .option('--from-start', 'start again from the first request, with the counts at zero, even when the check could carry on', false)
    .option('--json', 'emit JSON', false)
    .action(async (opts: { plugin: string; copy: string; reference?: string; option?: string[]; pageSize?: string; fromStart: boolean; json: boolean }) => {
      try { process.exitCode = await runImportCheckStart(opts); } catch (err) { process.stderr.write(`import check start failed: ${redactError(err)}\n`); process.exitCode = 1; }
    });
  checkRuns.command('status <plugin> [run]').description('Show one check, or every check of a plugin')
    .option('--laboratories', 'add a line for each laboratory', false).option('--json', 'emit JSON', false)
    .action(async (plugin: string, run: string | undefined, opts: { laboratories: boolean; json: boolean }) => {
      try { process.exitCode = await runImportCheckStatus(plugin, run, opts); } catch (err) { process.stderr.write(`import check status failed: ${redactError(err)}\n`); process.exitCode = 1; }
    });
  checkRuns.command('stop <plugin> <run>').description('Stop a check at its next page. The requests saved so far stay').option('--json', 'emit JSON', false)
    .action(async (plugin: string, run: string, opts: { json: boolean }) => {
      try { process.exitCode = await runImportCheckStop(plugin, run, opts); } catch (err) { process.stderr.write(`import check stop failed: ${redactError(err)}\n`); process.exitCode = 1; }
    });
  checkRuns.command('correct <plugin> <copy> <key>').description('Correct fields of a held request. The source rows stay as they are')
    .option('--set <field=value>', 'a field and its corrected value; repeat for more; an empty value clears it', (v: string, all: string[]) => [...all, v], [] as string[])
    .option('--reason <text>', 'why the field is corrected (required)')
    .option('--json', 'emit JSON', false)
    .action(async (plugin: string, copy: string, key: string, opts: { set: string[]; reason?: string; json: boolean }) => {
      try { process.exitCode = await runImportCheckCorrect(plugin, copy, key, opts); } catch (err) { process.stderr.write(`import check correct failed: ${redactError(err)}\n`); process.exitCode = 1; }
    });
  checkRuns.command('choices <plugin> <copy>').description('List the values a held request\'s fields may be corrected to, such as the specimen codes of the source')
    .option('--field <name>', 'only this field')
    .option('--json', 'emit JSON', false)
    .action(async (plugin: string, copy: string, opts: { field?: string; json: boolean }) => {
      try { process.exitCode = await runImportCheckChoices(plugin, copy, opts); } catch (err) { process.stderr.write(`import check choices failed: ${redactError(err)}\n`); process.exitCode = 1; }
    });
  checkRuns.command('recheck <plugin> <copy> <key>').description('Check one corrected held request again, in the run that held it').option('--json', 'emit JSON', false)
    .action(async (plugin: string, copy: string, key: string, opts: { json: boolean }) => {
      try { process.exitCode = await runImportCheckRecheck(plugin, copy, key, opts); } catch (err) { process.stderr.write(`import check recheck failed: ${redactError(err)}\n`); process.exitCode = 1; }
    });
  checkRuns.command('held <plugin> <copy>').description('List the held and failed requests of a copy, without their findings. --export writes them with their findings to a file')
    .option('--label <label>', 'only requests held under this label')
    .option('--reason <reason>', 'only held or only error')
    .option('--laboratory <code>', 'only requests of this laboratory')
    .option('--finding <code>', 'only requests with this finding code; import check codes lists them')
    .option('--offset <n>', 'skip this many rows (default 0)')
    .option('--limit <n>', 'rows to list, 1 to 100 (default 50)')
    .option('--export <file>', 'write every matching row, with its findings, to this file, one JSON object per line. The file holds patient values')
    .option('--force', 'write over an existing --export file', false)
    .option('--json', 'emit JSON', false)
    .action(async (plugin: string, copy: string, opts: { label?: string; reason?: string; laboratory?: string; finding?: string; offset?: string; limit?: string; export?: string; force: boolean; json: boolean }) => {
      try { process.exitCode = await runImportCheckHeld(plugin, copy, opts); } catch (err) { process.stderr.write(`import check held failed: ${redactError(err)}\n`); process.exitCode = 1; }
    });
  checkRuns.command('codes <plugin> <copy>').description('List the finding codes of the held requests of a copy, each with how many requests carry it')
    .option('--label <label>', 'only requests held under this label')
    .option('--reason <reason>', 'only held or only error')
    .option('--laboratory <code>', 'only requests of this laboratory')
    .option('--json', 'emit JSON', false)
    .action(async (plugin: string, copy: string, opts: { label?: string; reason?: string; laboratory?: string; json: boolean }) => {
      try { process.exitCode = await runImportCheckCodes(plugin, copy, opts); } catch (err) { process.stderr.write(`import check codes failed: ${redactError(err)}\n`); process.exitCode = 1; }
    });

  program
    .command('doctor')
    .description('List what this install still needs before it is ready (the same checks as Settings, Setup checks)')
    .option('--json', 'emit JSON', false)
    .action(async (opts: { json: boolean }) => {
      try { process.exitCode = await runDoctor(opts); }
      catch (err) { process.stderr.write(`doctor failed: ${redactError(err)}\n`); process.exitCode = 1; }
    });

  program
    .command('health')
    .description('Probe every adapter (auth, blob, eventing, target-store)')
    .option('--json', 'emit machine-readable JSON', false)
    .action(async (opts: { json: boolean }) => {
      let ctx;
      try {
        const cfg = loadConfig();
        ctx = await createAppContext(cfg);
        const result = await ctx.health.runAll();
        if (opts.json) {
          process.stdout.write(JSON.stringify(result, null, 2) + '\n');
        } else {
          process.stdout.write(formatHealthTable(result) + '\n');
        }
        process.exitCode = exitCodeFor(result);
      } catch (err) {
        if (opts.json) {
          process.stdout.write(JSON.stringify({ status: 'down', error: redactError(err) }) + '\n');
        } else {
          process.stderr.write(`health failed: ${redactError(err)}\n`);
        }
        process.exitCode = 1;
      } finally {
        await ctx?.close();
      }
    });

  const errors = program.command('errors').description('Error-code catalog');
  errors
    .command('list')
    .description('List the OpenLDR CE error codes (code, http status, message)')
    .option('--json', 'emit machine-readable JSON', false)
    .action((opts: { json: boolean }) => { process.exitCode = runErrorsList(opts); });

  const update = program.command('update').description('Version and update checks');
  update
    .command('check')
    .description('Report whether a newer OpenLDR version has been published (exit 0 = up to date, 1 = an update is available, 2 = the check itself failed)')
    .option('--json', 'emit raw JSON', false)
    .action(async (opts: { json: boolean }) => {
      try {
        process.exitCode = await runUpdateCheck(opts);
      } catch (err) {
        // runUpdateCheck already handles its own failures; this is the belt-and-braces path.
        // 2, not 1 — 1 means "an update is available" and a script acts on it.
        process.stderr.write(`update check failed: ${redactError(err)}\n`);
        process.exitCode = UPDATE_ERROR_EXIT;
      }
    });

  const fhir = program.command('fhir').description('FHIR R4 utilities');
  fhir
    .command('validate <file>')
    .description('Validate a FHIR R4 resource or Bundle against the CE schemas')
    .option('--json', 'emit OperationOutcome JSON', false)
    .action((file: string, opts: { json: boolean }) => {
      try {
        const out = runFhirValidate(file);
        if (opts.json) {
          process.stdout.write(JSON.stringify(out, null, 2) + '\n');
        } else {
          process.stdout.write(formatFhirValidate(out) + '\n');
        }
        process.exitCode = out.allValid ? 0 : 1;
      } catch (err) {
        if (opts.json) {
          process.stdout.write(JSON.stringify({ error: redactError(err) }) + '\n');
        } else {
          process.stderr.write(`fhir validate failed: ${redactError(err)}\n`);
        }
        process.exitCode = 1;
      }
    });

  const db = program.command('db').description('Database migrations and seeding');
  db.command('migrate')
    .description('Run internal + external migrations to latest')
    .option('--json', 'emit JSON', false)
    .action(async (opts: { json: boolean }) => {
      try {
        process.exitCode = await runDbMigrate(opts);
      } catch (err) {
        process.stderr.write(`db migrate failed: ${redactError(err)}\n`);
        process.exitCode = 1;
      }
    });
  db.command('reset')
    .description('Drop and re-run all migrations (refuses in production without --force)')
    .option('--json', 'emit JSON', false)
    .option('--force', 'allow in production', false)
    .action(async (opts: { json: boolean; force: boolean }) => {
      try {
        process.exitCode = await runDbReset(opts);
      } catch (err) {
        process.stderr.write(`db reset failed: ${redactError(err)}\n`);
        process.exitCode = 1;
      }
    });
  db.command('seed')
    .description('Insert a small sample data set')
    .option('--json', 'emit JSON', false)
    .action(async (opts: { json: boolean }) => {
      try {
        process.exitCode = await runDbSeed(opts);
      } catch (err) {
        process.stderr.write(`db seed failed: ${redactError(err)}\n`);
        process.exitCode = 1;
      }
    });
  db.command('reproject')
    .description('Rebuild the warehouse read model from canonical FHIR, including the arrival ledger (refuses without --force)')
    .option('--json', 'emit JSON', false)
    .option('--force', 'confirm the rebuild — it rewrites every projected warehouse row', false)
    .action(async (opts: { json: boolean; force: boolean }) => {
      try {
        process.exitCode = await runDbReproject(opts);
      } catch (err) {
        process.stderr.write(`db reproject failed: ${redactError(err)}\n`);
        process.exitCode = 1;
      }
    });

  db.command('warehouse-status')
    .description('Show how far the warehouse is behind the records saved, and how long it needs to catch up')
    .option('--json', 'emit JSON', false)
    .option('--seconds <n>', 'seconds between the two readings that measure the rate; 0 reads once', '5')
    .action(async (opts: { json: boolean; seconds: string }) => {
      try {
        const seconds = Number(opts.seconds);
        if (!Number.isFinite(seconds) || seconds < 0 || seconds > 300) {
          process.stderr.write('db warehouse-status: --seconds must be a number from 0 to 300\n');
          process.exitCode = 1;
          return;
        }
        process.exitCode = await runDbWarehouseStatus({ json: opts.json, seconds });
      } catch (err) {
        process.stderr.write(`db warehouse-status failed: ${redactError(err)}\n`);
        process.exitCode = 1;
      }
    });

  const datasets = db.command('datasets').description('Datasets a content pack defines, kept as warehouse tables');
  datasets.command('list')
    .description('List each dataset: its pack, rows, when it was last built, and any build error')
    .option('--json', 'emit JSON', false)
    .action(async (opts: { json: boolean }) => {
      try {
        process.exitCode = await runDbDatasetsList(opts);
      } catch (err) {
        process.stderr.write(`db datasets list failed: ${redactError(err)}\n`);
        process.exitCode = 1;
      }
    });
  datasets.command('rebuild [name]')
    .description('Rebuild one dataset, or all of them, from the warehouse as it is now')
    .option('--json', 'emit JSON', false)
    .action(async (name: string | undefined, opts: { json: boolean }) => {
      try {
        process.exitCode = await runDbDatasetsRebuild(name, opts);
      } catch (err) {
        process.stderr.write(`db datasets rebuild failed: ${redactError(err)}\n`);
        process.exitCode = 1;
      }
    });
  datasets.command('delete <name>')
    .description('Remove a dataset and its warehouse table (refuses without --force)')
    .option('--json', 'emit JSON', false)
    .option('--force', 'confirm the removal: reports that read the dataset stop working', false)
    .action(async (name: string, opts: { json: boolean; force: boolean }) => {
      try {
        process.exitCode = await runDbDatasetsDelete(name, opts);
      } catch (err) {
        process.stderr.write(`db datasets delete failed: ${redactError(err)}\n`);
        process.exitCode = 1;
      }
    });

  const auth = program.command('auth').description('Authentication provider binding');
  auth.command('rebind-issuer')
    .description('Bind this database to the configured OIDC_ISSUER_URL after the same provider moved address (refuses without --force)')
    .option('--json', 'emit JSON', false)
    .option('--force', 'confirm the provider is the same and user IDs are unchanged', false)
    .action(async (opts: { json: boolean; force: boolean }) => {
      try {
        process.exitCode = await runAuthRebindIssuer(opts);
      } catch (err) {
        process.stderr.write(`auth rebind-issuer failed: ${redactError(err)}\n`);
        process.exitCode = 1;
      }
    });
  auth.command('setup-code')
    .description('Print a one-time code for creating the first admin in studio (local sign-in only; valid 30 minutes)')
    .option('--json', 'emit JSON', false)
    .action(async (opts: { json: boolean }) => {
      try {
        process.exitCode = await runAuthSetupCode(opts);
      } catch (err) {
        process.stderr.write(`auth setup-code failed: ${redactError(err)}\n`);
        process.exitCode = 1;
      }
    });

  const settings = program.command('settings').description('App settings — feature flags and danger-zone actions');
  const flags = settings.command('flags').description('Feature flags');
  flags.command('list').description('List all feature flags and their values').option('--json', 'emit JSON', false)
    .action(async (opts: { json: boolean }) => {
      try { process.exitCode = await runSettingsFlagsList(opts); } catch (err) { process.stderr.write(`settings flags list failed: ${redactError(err)}\n`); process.exitCode = 1; }
    });
  flags.command('set <key> <value>').description('Set a feature flag (value: true|false)').option('--json', 'emit JSON', false)
    .action(async (key: string, value: string, opts: { json: boolean }) => {
      try { process.exitCode = await runSettingsFlagsSet(key, value, opts); } catch (err) { process.stderr.write(`settings flags set failed: ${redactError(err)}\n`); process.exitCode = 1; }
    });
  const numbers = settings.command('numbers').description('Operational number settings (limits & tuning)');
  numbers.command('list').description('List number settings and their values').option('--json', 'emit JSON', false)
    .action(async (opts: { json: boolean }) => {
      try { process.exitCode = await runSettingsNumbersList(opts); } catch (err) { process.stderr.write(`settings numbers list failed: ${redactError(err)}\n`); process.exitCode = 1; }
    });
  numbers.command('set <key> <value>').description('Set a number setting (clamped into its range)').option('--json', 'emit JSON', false)
    .action(async (key: string, value: string, opts: { json: boolean }) => {
      try { process.exitCode = await runSettingsNumbersSet(key, value, opts); } catch (err) { process.stderr.write(`settings numbers set failed: ${redactError(err)}\n`); process.exitCode = 1; }
    });
  const lab = settings.command('lab').description("The issuing laboratory's identity — the report letterhead");
  lab.command('show').description('Show the configured lab identity').option('--json', 'emit JSON', false)
    .action(async (o) => { process.exitCode = await runSettingsLabShow(o); });
  lab.command('set').description('Set one or more lab identity fields')
    .option('--name <name>', 'laboratory name')
    .option('--address <address>', 'postal address (use \n for line breaks)')
    .option('--contact <contact>', 'phone / email / accreditation line')
    .option('--timezone <tz>', 'IANA zone, e.g. Africa/Dar_es_Salaam — days are bucketed in this zone (empty string clears)')
    .option('--country <code>', 'ISO 3166-1 alpha-3 code from the country value set, e.g. TZA (empty string clears)')
    .option('--logo-file <path>', 'PNG, JPEG or WebP file to store as the logo (empty string clears)')
    .option('--json', 'emit JSON', false)
    .action(async (o) => { process.exitCode = await runSettingsLabSet(o); });

  const sync = settings.command('sync').description('Lab⇄central sync config (writes the discrete sync.* keys the workers read)');
  sync.command('show').description('Show the current sync configuration').option('--json', 'emit JSON', false)
    .action(async (opts: { json: boolean }) => {
      try { process.exitCode = await runSettingsSyncShow(opts); } catch (err) { process.stderr.write(`settings sync show failed: ${redactError(err)}\n`); process.exitCode = 1; }
    });
  sync.command('set <field> <value>').description('Set a sync field: enabled|mode|centralUrl|siteId|oidcIssuer|clientId|clientSecret|intervalMinutes').option('--json', 'emit JSON', false)
    .action(async (field: string, value: string, opts: { json: boolean }) => {
      try { process.exitCode = await runSettingsSyncSet(field, value, opts); } catch (err) { process.stderr.write(`settings sync set failed: ${redactError(err)}\n`); process.exitCode = 1; }
    });
  const validation = settings.command('validation').description('FHIR validation strictness (low|medium|high)');
  validation.command('show').description('Show the current validation strictness level').option('--json', 'emit JSON', false)
    .action(async (opts: { json: boolean }) => {
      try { process.exitCode = await runSettingsValidationShow(opts); } catch (err) { process.stderr.write(`settings validation show failed: ${redactError(err)}\n`); process.exitCode = 1; }
    });
  validation.command('set <level>').description('Set the validation strictness level (low|medium|high)').option('--json', 'emit JSON', false)
    .action(async (level: string, opts: { json: boolean }) => {
      try { process.exitCode = await runSettingsValidationSet(level, opts); } catch (err) { process.stderr.write(`settings validation set failed: ${redactError(err)}\n`); process.exitCode = 1; }
    });
  settings.command('update-check <state>')
    .description('Turn this install\'s automatic update check on or off (state: on|off), as Studio\'s Settings → General does')
    .option('--json', 'emit JSON', false)
    .action(async (state: string, opts: { json: boolean }) => {
      try { process.exitCode = await runSettingsUpdateCheck(state, opts); } catch (err) { process.stderr.write(`settings update-check failed: ${redactError(err)}\n`); process.exitCode = 1; }
    });
  settings.command('danger <action>')
    .description('Run a danger-zone action: reset-dashboards | clear-audit | factory-reset (internal DB only)')
    .option('--force', 'required — confirms the destructive action', false)
    .option('--json', 'emit JSON', false)
    .action(async (action: string, opts: { force: boolean; json: boolean }) => {
      try { process.exitCode = await runSettingsDanger(action, opts); } catch (err) { process.stderr.write(`settings danger failed: ${redactError(err)}\n`); process.exitCode = 1; }
    });

  const rolesCmd = program.command('roles').description('Capability roles — CRUD + grant/revoke');
  rolesCmd.command('list').description('List all roles with their permissions and member counts').option('--json', 'emit JSON', false)
    .action(async (opts: { json: boolean }) => {
      try { process.exitCode = await runRolesList(opts); } catch (err) { process.stderr.write(`roles list failed: ${redactError(err)}\n`); process.exitCode = 1; }
    });
  rolesCmd.command('show <slug>').description('Inspect one role by slug. Shows its permissions and member count.').option('--json', 'emit JSON', false)
    .action(async (slug: string, opts: { json: boolean }) => {
      try { process.exitCode = await runRolesShow(slug, opts); } catch (err) { process.stderr.write(`roles show failed: ${redactError(err)}\n`); process.exitCode = 1; }
    });
  rolesCmd.command('create <name>').description('Create a new role')
    .option('--slug <slug>', 'role slug (default: slugified name)')
    .option('--desc <text>', 'role description')
    .option('--caps <list>', 'comma-separated capability keys')
    .option('--json', 'emit JSON', false)
    .action(async (name: string, opts: { slug?: string; desc?: string; caps?: string; json: boolean }) => {
      try { process.exitCode = await runRolesCreate(name, opts); } catch (err) { process.stderr.write(`roles create failed: ${redactError(err)}\n`); process.exitCode = 1; }
    });
  rolesCmd.command('edit <slug>').description('Edit a role\'s name, description, or capabilities')
    .option('--name <n>', 'new name')
    .option('--desc <text>', 'new description')
    .option('--caps <list>', 'comma-separated capability keys (replaces the current set)')
    .option('--json', 'emit JSON', false)
    .action(async (slug: string, opts: { name?: string; desc?: string; caps?: string; json: boolean }) => {
      try { process.exitCode = await runRolesEdit(slug, opts); } catch (err) { process.stderr.write(`roles edit failed: ${redactError(err)}\n`); process.exitCode = 1; }
    });
  rolesCmd.command('delete <slug>').description('Delete a role').option('--json', 'emit JSON', false)
    .action(async (slug: string, opts: { json: boolean }) => {
      try { process.exitCode = await runRolesDelete(slug, opts); } catch (err) { process.stderr.write(`roles delete failed: ${redactError(err)}\n`); process.exitCode = 1; }
    });
  rolesCmd.command('grant <slug> <capability>').description('Add one capability to a role').option('--json', 'emit JSON', false)
    .action(async (slug: string, capability: string, opts: { json: boolean }) => {
      try { process.exitCode = await runRolesGrant(slug, capability, opts); } catch (err) { process.stderr.write(`roles grant failed: ${redactError(err)}\n`); process.exitCode = 1; }
    });
  rolesCmd.command('revoke <slug> <capability>').description('Remove one capability from a role').option('--json', 'emit JSON', false)
    .action(async (slug: string, capability: string, opts: { json: boolean }) => {
      try { process.exitCode = await runRolesRevoke(slug, capability, opts); } catch (err) { process.stderr.write(`roles revoke failed: ${redactError(err)}\n`); process.exitCode = 1; }
    });
  rolesCmd.command('doctor').description('Report preset-capability drift and orphaned capability keys').option('--json', 'emit JSON', false)
    .action(async (opts: { json: boolean }) => {
      try { process.exitCode = await runRolesDoctor(opts); } catch (err) { process.stderr.write(`roles doctor failed: ${redactError(err)}\n`); process.exitCode = 1; }
    });

  const dataExposure = program.command('data-exposure').description('Column exposure policy for dashboards/queries/reports (a running server picks up CLI changes after its next in-app policy save or restart)');
  dataExposure.command('list').description('List hidden columns per table').option('--json', 'emit JSON', false)
    .action(async (opts: { json: boolean }) => {
      try { process.exitCode = await runDataExposureList(opts); } catch (err) { process.stderr.write(`data-exposure list failed: ${redactError(err)}\n`); process.exitCode = 1; }
    });
  dataExposure.command('hide <table> <columns...>').description('Hide columns from analytics').option('--json', 'emit JSON', false)
    .action(async (table: string, columns: string[], opts: { json: boolean }) => {
      try { process.exitCode = await runDataExposureHide(table, columns, opts); } catch (err) { process.stderr.write(`data-exposure hide failed: ${redactError(err)}\n`); process.exitCode = 1; }
    });
  dataExposure.command('show <table> <columns...>').description('Expose columns to analytics').option('--json', 'emit JSON', false)
    .action(async (table: string, columns: string[], opts: { json: boolean }) => {
      try { process.exitCode = await runDataExposureShow(table, columns, opts); } catch (err) { process.stderr.write(`data-exposure show failed: ${redactError(err)}\n`); process.exitCode = 1; }
    });

  // Test catalog S1: the list door for GET /api/test-catalog. runTestCatalogList catches its own
  // errors and returns a code, like `facilities list`.
  const testCatalog = program.command('test-catalog').description('National test catalog: the tests offered and which this lab runs');
  testCatalog
    .command('list')
    .description('List catalog tests. Retired tests are hidden unless --status says otherwise.')
    .option('--search <text>', 'match code, name, short name or local name')
    .option('--category <code>', 'only tests in this category')
    .option('--loinc <linked|none>', 'only tests with, or without, a LOINC code')
    .option('--enabled <on|off>', 'only tests this lab runs, or does not run')
    .option('--status <active|retired|all>', 'which tests to include (default: active)')
    .option('--limit <n>', 'rows per page, 1 to 200 (default: 25)')
    .option('--offset <n>', 'rows to skip (default: 0)')
    .option('--json', 'emit JSON', false)
    .action(async (opts: TestCatalogListOpts) => {
      process.exitCode = await runTestCatalogList(opts);
    });

  // Test catalog S2: the CLI doors for the page's row actions. Retire is reversible (restore undoes
  // it), so none of these takes --force.
  const testCatalogChanges = [
    ['enable', 'Switch a test on at this lab'],
    ['disable', 'Switch a test off at this lab'],
    ['retire', 'Retire a test (only where this install owns the catalog)'],
    ['restore', 'Undo a retire'],
  ] as const;
  for (const [change, description] of testCatalogChanges) {
    testCatalog
      .command(`${change} <code>`)
      .description(description)
      .option('--json', 'emit JSON', false)
      .action(async (code: string, opts: { json: boolean }) => {
        process.exitCode = await runTestCatalogChange(change, code, opts);
      });
  }
  // Test catalog S3: import and export. Import shows what would change unless --apply is given.
  testCatalog
    .command('import <file>')
    .description('Import tests from a CSV or Excel (.xlsx) file. Shows what would change unless --apply is given.')
    .option('--apply', 'write the changes', false)
    .option('--column-map <file>', 'JSON file naming the column for each field (default: matched by header)')
    .option('--value-map <file>', 'JSON file answering category and specimen text that matched nothing')
    .option('--json', 'emit JSON', false)
    .action(async (file: string, opts: TestCatalogImportOpts) => {
      process.exitCode = await runTestCatalogImport(file, opts);
    });
  testCatalog
    .command('export')
    .description('Write the active tests as CSV, in the layout import reads')
    .option('--out <file>', 'write to this file instead of standard output')
    .action(async (opts: { out?: string }) => {
      process.exitCode = await runTestCatalogExport(opts);
    });
  testCatalog
    .command('params <code>')
    .description("List a test's result parameters, or replace them from a JSON file. <code> is a Test code or an id")
    .option('--set <file>', 'a JSON list of result parameters to write')
    .option('--json', 'emit JSON', false)
    .action(async (code: string, opts: { set?: string; json: boolean }) => {
      process.exitCode = await runTestCatalogParams(code, opts);
    });
  testCatalog
    .command('loinc-hints <code>')
    .description('What a LOINC code suggests for a test: category, unit, specimens, answers and panel members')
    .option('--json', 'emit JSON', false)
    .action(async (code: string, opts: { json: boolean }) => {
      process.exitCode = await runLoincHints(code, opts);
    });
  testCatalog
    .command('add')
    .description('Add a test to the catalog (only where this install owns the catalog). Prints the new id')
    .requiredOption('--test-code <code>', 'the Test code, the national code')
    .requiredOption('--display <name>', "the test's name")
    .option('--short-name <text>', 'a short name for lists and labels')
    .option('--category <code>', 'a code from the test category list')
    .option('--loinc <code>', 'the LOINC code, where LOINC is loaded')
    .option('--specimens <codes>', 'comma-separated codes from the specimen type list (system|code where two share a code)')
    .option('--expected-tat <hours>', 'hours from receipt to release the lab aims for')
    .option('--critical-tat <hours>', 'hours after which the test is overdue')
    .option('--requires-verification <true|false>', 'whether a result needs a second person to verify it')
    .option('--json', 'emit JSON', false)
    .action(async (opts: TestCatalogAddOpts) => {
      process.exitCode = await runTestCatalogAdd(opts);
    });
  testCatalog
    .command('lab <code>')
    .description("Set this lab's local name for a test and which of its catalog specimens the lab takes. <code> is a Test code or an id")
    .option('--local-display <name>', 'the name this lab shows for the test, or none to clear it')
    .option('--specimens <codes>', 'comma-separated specimen codes from the catalog list (system|code where two share a code), catalog to follow the whole list, or none for no specimens')
    .option('--json', 'emit JSON', false)
    .action(async (code: string, opts: TestCatalogLabOpts) => {
      process.exitCode = await runTestCatalogLab(code, opts);
    });
  testCatalog
    .command('set <code>')
    .description("Set a test's Test code, turnaround times, whether its results need verification, and its additional codings (only where this install owns the catalog). <code> is a Test code or an id")
    .option('--test-code <code>', 'a new Test code, the national code (left out, the Test code stays)')
    .option('--expected-tat <hours>', 'hours from receipt to release the lab aims for, or none to clear')
    .option('--critical-tat <hours>', 'hours after which the test is overdue, or none to clear')
    .option('--requires-verification <true|false>', 'whether a result needs a second person to verify it')
    .option('--codings <file>', 'a JSON list of additional codings (system, code, purpose, note) that replaces the test list; [] clears it')
    .option('--json', 'emit JSON', false)
    .action(async (code: string, opts: TestCatalogSetOpts) => {
      process.exitCode = await runTestCatalogSet(code, opts);
    });

  // The index that finds an order by its requisition number (migration 139). Repair only, so it
  // needs settings.danger_zone in served mode.
  const labCmd = program.command('lab').description("This lab's own maintenance");
  labCmd.command('requisitions').description('The index that finds an order by its requisition number')
    .command('rebuild').description('Index every current order by its requisition number again. Refuses without --force')
    .option('--force', 'rebuild it', false)
    .option('--json', 'emit JSON', false)
    .action(async (opts: { force: boolean; json: boolean }) => { process.exitCode = await runLabRequisitionsRebuild(opts); });

  // Test mapping spec 4.6: lab test codes mapped to catalog tests. Clear and an applied import take --force.
  // With --level result the same commands map lab result codes to result dictionary fields.
  const testMap = testCatalog.command('map').description('Map lab test codes to catalog tests, and lab result codes to result fields');
  testMap.command('list')
    .description('List the lab codes seen in the warehouse, with their mapping (test codes, or result codes with --level result)')
    .option('--status <unmapped|mapped|ambiguous|all>', 'which codes to list (default: all)')
    .option('--search <text>', 'match code, description or catalog name')
    .option('--limit <n>', 'rows per page, 1 to 200 (default: 25)')
    .option('--offset <n>', 'rows to skip (default: 0)')
    .option('--level <test|result>', 'test codes or result codes (default: test)')
    .option('--json', 'emit JSON', false)
    .action(async (opts: TestMappingListOpts) => { process.exitCode = await runTestMappingList(opts); });
  testMap.command('set <system> <code> <target-code>')
    .description('Map a lab test code to a catalog test, or with --level result a lab result code to a result field')
    .option('--level <test|result>', 'test codes or result codes (default: test)')
    .option('--json', 'emit JSON', false)
    .action(async (system: string, code: string, targetCode: string, opts: { json: boolean; level?: string }) => {
      process.exitCode = await runTestMappingSet(system, code, targetCode, opts);
    });
  testMap.command('clear <system> <code>')
    .description('Remove a lab code\'s mapping (a catalog test, or a result field with --level result)')
    .option('--level <test|result>', 'test codes or result codes (default: test)')
    .option('--force', 'confirm the removal', false)
    .option('--json', 'emit JSON', false)
    .action(async (system: string, code: string, opts: { force: boolean; json: boolean; level?: string }) => {
      process.exitCode = await runTestMappingClear(system, code, opts);
    });
  testMap.command('export')
    .description('Write every observed code and its mapping as CSV, in the layout import reads')
    .option('--level <test|result>', 'test codes or result codes (default: test)')
    .option('--out <file>', 'write to this file instead of standard output')
    .action(async (opts: { out?: string; level?: string }) => { process.exitCode = await runTestMappingExport(opts); });
  testMap.command('import <file>')
    .description('Import mappings from CSV. Shows what would change unless --apply --force is given.')
    .option('--level <test|result>', 'test codes or result codes (default: test)')
    .option('--apply', 'write the changes', false)
    .option('--force', 'confirm the write', false)
    .option('--json', 'emit JSON', false)
    .action(async (file: string, opts: { apply: boolean; force: boolean; json: boolean; level?: string }) => {
      process.exitCode = await runTestMappingImport(file, opts);
    });
  testMap.command('rebuild')
    .description('Rebuild the warehouse copy test_map. Shows what it would write unless --apply is given.')
    .option('--apply', 'write test_map', false)
    .option('--json', 'emit JSON', false)
    .action(async (opts: { apply: boolean; json: boolean }) => { process.exitCode = await runTestMappingRebuild(opts); });
  testMap.command('match <system>')
    .description('Map each unmapped result code in one lab system to the result field with the same code. Shows the list unless --apply --force is given.')
    .option('--apply', 'write the mappings', false)
    .option('--force', 'confirm the write', false)
    .option('--json', 'emit JSON', false)
    .action(async (system: string, opts: { apply: boolean; force: boolean; json: boolean }) => {
      process.exitCode = await runTestMappingMatch(system, opts);
    });

  // Result field mapping spec 4.6: the result dictionary's LOINC links. Unlink and an applied import take --force.
  const resultFields = testCatalog.command('result-fields').description('The result dictionary and its LOINC links');
  resultFields.command('list')
    .description('List the result fields with their role, units and LOINC link')
    .option('--search <text>', 'match code, name or LOINC')
    .option('--loinc <linked|none|all>', 'which fields to list (default: all)')
    .option('--role <result|specimen|metadata|admin>', 'only fields with this role')
    .option('--limit <n>', 'rows per page, 1 to 200 (default: 25)')
    .option('--offset <n>', 'rows to skip (default: 0)')
    .option('--json', 'emit JSON', false)
    .action(async (opts: ResultFieldsListOpts) => { process.exitCode = await runResultFieldsList(opts); });
  resultFields.command('link <code> <loinc>')
    .description('Link a result field to a LOINC code')
    .option('--json', 'emit JSON', false)
    .action(async (code: string, loinc: string, opts: { json: boolean }) => { process.exitCode = await runResultFieldsLink(code, loinc, opts); });
  resultFields.command('unlink <code>')
    .description('Remove a result field\'s LOINC link')
    .option('--force', 'confirm the removal', false)
    .option('--json', 'emit JSON', false)
    .action(async (code: string, opts: { force: boolean; json: boolean }) => { process.exitCode = await runResultFieldsUnlink(code, opts); });
  resultFields.command('add')
    .description('Add one result field by hand. Without --code, the code is made from the name (HAEMOGLOBIN_A1C for "Haemoglobin A1c").')
    .requiredOption('--display <text>', 'the field\'s name')
    .option('--code <code>', 'the field\'s code: letters, digits, dot, dash or underscore, up to 64 characters')
    .option('--unit <ucum>', 'the field\'s unit, as a UCUM code')
    .option('--json', 'emit JSON', false)
    .action(async (opts: ResultFieldsAddOpts) => { process.exitCode = await runResultFieldsAdd(opts); });
  resultFields.command('from-loinc <code...>')
    .description('Make result fields from LOINC codes, or with --panel from each panel\'s members. Fields and answer sets already there are used as they are.')
    .option('--panel', 'treat each code as a panel and make a field for each member test', false)
    .option('--json', 'emit JSON', false)
    .action(async (codes: string[], opts: { panel: boolean; json: boolean }) => { process.exitCode = await runResultFieldsFromLoinc(codes, opts); });
  resultFields.command('export')
    .description('Write every result field and its LOINC link as CSV, in the layout import reads')
    .option('--out <file>', 'write to this file instead of standard output')
    .action(async (opts: { out?: string }) => { process.exitCode = await runResultFieldsExport(opts); });
  resultFields.command('import <file>')
    .description('Import LOINC links from CSV. Shows what would change unless --apply --force is given.')
    .option('--apply', 'write the changes', false)
    .option('--force', 'confirm the write', false)
    .option('--json', 'emit JSON', false)
    .action(async (file: string, opts: { apply: boolean; force: boolean; json: boolean }) => { process.exitCode = await runResultFieldsImport(file, opts); });

  // Patient index spec, section 5. Masked unless --identifiers, which is audited.
  const patients = program.command('patients').description('The patient index (read-only; the source system owns patients)');
  patients.command('list')
    .description('List patients; masked unless --identifiers')
    .option('--search <text>', 'masked: exact identifier; with --identifiers: also part of a name')
    .option('--status <active|merged|all>', 'which patients (default: active)')
    .option('--limit <n>', 'rows per page, 1 to 200 (default: 25)')
    .option('--offset <n>', 'rows to skip (default: 0)')
    .option('--identifiers', 'show names and identifiers in full (audited)', false)
    .option('--json', 'emit JSON', false)
    .action(async (opts: PatientsListOpts) => { process.exitCode = await runPatientsList(opts); });
  patients.command('show <id>')
    .description('Show one patient by id, with its requests')
    .option('--identifiers', 'show names and identifiers in full (audited)', false)
    .option('--json', 'emit JSON', false)
    .action(async (id: string, opts: { identifiers: boolean; json: boolean }) => { process.exitCode = await runPatientsShow(id, opts); });
  const idSystems = patients.command('identifier-systems').description('Labels for patient identifier systems');
  idSystems.command('list')
    .description('List identifier systems with label, patient count and flags')
    .option('--json', 'emit JSON', false)
    .action(async (opts: { json: boolean }) => { process.exitCode = await runIdentifierSystemsList(opts); });
  idSystems.command('set <system>')
    .description('Set a system\'s label, and whether it is listed and searched')
    .option('--label <text>', 'the label; an empty string clears it')
    .option('--list-column <on|off>', 'show this identifier in the list')
    .option('--searchable <on|off>', 'let search match this identifier')
    .option('--json', 'emit JSON', false)
    .action(async (system: string, opts: IdentifierSystemsSetOpts) => { process.exitCode = await runIdentifierSystemsSet(system, opts); });

  const dups = patients.command('duplicates').description('Likely duplicate patients (CE lists them; the source system fixes them)');
  dups.command('list')
    .description('List likely duplicate groups; masked unless --identifiers')
    .option('--status <open|dismissed|all>', 'which groups (default: open)')
    .option('--limit <n>', 'groups per page, 1 to 200 (default: 25)')
    .option('--offset <n>', 'groups to skip (default: 0)')
    .option('--identifiers', 'show names, identifiers and patient ids', false)
    .option('--json', 'emit JSON', false)
    .action(async (opts: DuplicatesListOpts) => { process.exitCode = await runDuplicatesList(opts); });
  dups.command('dismiss <idA> <idB>')
    .description('Mark two patients as different people')
    .option('--reason <text>', 'why they are not duplicates')
    .option('--json', 'emit JSON', false)
    .action(async (a: string, b: string, opts: { reason?: string; json: boolean }) => { process.exitCode = await runDuplicatesDismiss(a, b, opts); });
  dups.command('restore <idA> <idB>')
    .description('Undo a dismissal')
    .option('--json', 'emit JSON', false)
    .action(async (a: string, b: string, opts: { json: boolean }) => { process.exitCode = await runDuplicatesRestore(a, b, opts); });
  dups.command('export')
    .description('Write the open groups as CSV, unmasked (audited)')
    .option('--out <file>', 'write to a file instead of stdout')
    .action(async (opts: { out?: string }) => { process.exitCode = await runDuplicatesExport(opts); });

  const facilities = program.command('facilities').description('Facility registry (facility_registry)');
  // Task 4: CLI parity for Task 3's `GET /api/facilities` — the same `parseWhereFlags`/
  // `FACILITY_COLUMNS` grammar `audit list` (above) registers `--where`/`--sort` through, so a
  // bad column fails identically whether the operator used the studio or a headless shell.
  // `runFacilitiesList` catches its own errors and returns a code (see facilities.ts), so this
  // action needs no try/catch wrapper — matching every other read command in this group
  // (`conflicts`, `jobs`, `import-runs` below).
  facilities
    .command('list')
    .description('List facilities from the registry')
    .option('--where <rule...>', 'filter as column:operator:value (repeatable)')
    .option('--sort <column...>', 'sort by column; prefix with - for descending (repeatable)')
    .option('--limit <n>', 'maximum rows to return')
    .option('--json', 'emit JSON', false)
    .action(async (opts: { where?: string[]; sort?: string[]; limit?: string; json: boolean }) => {
      process.exitCode = await runFacilitiesList(opts);
    });
  facilities
    .command('import <path>')
    .description('Import a national facility register CSV, JSONL or Excel workbook (.xlsx, first sheet, up to 20 MB). DRY RUN BY DEFAULT. Pass --apply to write.')
    .requiredOption('--national-system <sys>', 'canonical URI of the national facility register the codes belong to (e.g. urn:tz:hfr)')
    .option('--apply', 'write the import (default: dry run — parse and report, write nothing)', false)
    .option('--allow-unknown-columns', 'import despite unrecognised CSV columns (carried into each row\'s extras)', false)
    .option('--allow-malformed-rows', 'import despite structurally malformed rows (quarantined rows are printed with their line number and skipped either way)', false)
    .option('--allow-invalid-coordinates', 'import a row whose latitude/longitude failed validation anyway, with BOTH coordinates written as null (the error is reported either way)', false)
    .option('--format <csv|jsonl|xlsx>', 'input file shape (default: csv, or xlsx for a path ending .xlsx). An Excel workbook\'s first sheet is converted to CSV')
    .option('--release-version <v>', 'publisher-supplied release version, recorded on the facility_import_runs row')
    .option('--complete-release', 'the file is a COMPLETE release of this register — only then can a row\'s absence from it mean anything (default: false, absent stays "not evaluated")', false)
    .option('--on-deleted <retire|report>', 'what to do with rows the publisher explicitly declared removed (JSONL only; default: retire)')
    .option('--on-absent <retire|report>', 'what to do with rows merely absent from a --complete-release file (default: report)')
    .option('--on-conflict <skip|overwrite>', 'what to do with a row touched since the preview watermark this apply is linked to (default: skip); currently has no effect on the CLI path because this command lacks a two-step preview/apply to establish a watermark')
    .option('--column-map <file.json>', 'path to a FacilityColumnMap JSON file mapping this file\'s headers onto the contract (see `facilities suggest-map` for a starting point)')
    .option('--value-map <file.json>', 'path to a JSON array of { field, rawValue, toCode } value-mapping entries (see `facilities suggest-values`); written ONLY with --apply, before the import. WARNING: --national-system is free text on this command (unlike the studio wizard) — a mistyped register writes mappings that will never resolve, silently; spell it exactly as `facilities import-sources` prints it')
    .option('--json', 'emit machine-readable JSON', false)
    .action(async (path: string, opts: {
      nationalSystem: string; apply: boolean; allowUnknownColumns: boolean; allowMalformedRows: boolean;
      allowInvalidCoordinates: boolean;
      format?: 'csv' | 'jsonl' | 'xlsx'; releaseVersion?: string; completeRelease: boolean;
      onDeleted?: 'retire' | 'report'; onAbsent?: 'retire' | 'report'; onConflict?: 'skip' | 'overwrite';
      columnMap?: string; valueMap?: string;
      json: boolean;
    }) => {
      process.exitCode = await runFacilitiesImport(path, opts);
    });
  // Task 9: CLI parity for `POST /api/facilities/import/suggest-map` — the SAME offline `suggestColumns`
  // (@openldr/bootstrap, Task 2) the route calls. No database, no --apply: read-only and pure.
  facilities
    .command('suggest-map <path>')
    .description('Print a FacilityColumnMap of ranked column suggestions for this file\'s header row, ready to review and feed back to `import --column-map`. A path ending .xlsx is read as an Excel workbook (first sheet).')
    .option('--json', 'emit machine-readable JSON', false)
    .action(async (path: string, opts: { json: boolean }) => {
      process.exitCode = await runFacilitiesSuggestMap(path, opts);
    });
  // Task 9: CLI parity for `POST /api/facilities/import/suggest-values`, extended to find the raw
  // values itself (the route takes them as input; this command parses the file to get them) — the
  // SAME `resolveControlledFields`/`suggestValues` (@openldr/bootstrap) `importFacilities` runs.
  facilities
    .command('suggest-values <path>')
    .description('Rank candidate canonical values for every level/status/country value this file carries with no mapping yet, ready to review and write with `import --value-map`. A path ending .xlsx is read as an Excel workbook (first sheet).')
    .requiredOption('--national-system <sys>', 'the register these raw values were captured under. WARNING: free text on this command — a mistyped register finds no existing mappings and every value looks unmapped, with no error; spell it exactly as `facilities import-sources` prints it')
    .option('--column-map <file.json>', 'the same FacilityColumnMap `import --column-map` takes, so the raw values come from this file\'s own headers rather than requiring them to already be named level/status/country')
    .option('--json', 'emit machine-readable JSON', false)
    .action(async (path: string, opts: { nationalSystem: string; columnMap?: string; json: boolean }) => {
      process.exitCode = await runFacilitiesSuggestValues(path, opts);
    });
  // CLI parity for `POST /api/facilities/import/facility-types`, calling the SAME
  // `addRegisterFacilityType` (@openldr/bootstrap) the route calls.
  facilities
    .command('add-type <display>')
    .description('Add a facility type to one register\'s own list. The shared list every other register sees is untouched.')
    .requiredOption('--national-system <uri>', 'the register this type belongs to; spell it exactly as `facilities import-sources` prints it. WARNING: free text on this command. A mistyped register creates a register-scoped list that nothing will ever read, silently, with no error anywhere')
    .option('--json', 'emit machine-readable JSON', false)
    .action(async (display: string, opts: { nationalSystem: string; json: boolean }) => {
      process.exitCode = await runFacilitiesAddType(display, opts);
    });
  // B1 Task 11: CLI parity for `GET /api/facilities/import/sources`. A SIBLING of `import`, never
  // `facilities sources list` — commander parses a parent's declared options before dispatching to a
  // subcommand, so a nested spelling has `--json` swallowed by the parent. Read-only, so no --apply.
  facilities
    .command('register-source')
    .description('Register a facility register, so `import --national-system <url>` may name it. Same check as the studio\'s "Register a source"')
    .requiredOption('--url <uri>', 'canonical URI of the register (e.g. urn:tz:hfr)')
    .requiredOption('--name <name>', 'display name')
    .requiredOption('--code <code>', 'short code')
    .option('--version <v>', 'release version')
    .option('--jurisdiction <j>', 'country or area the register covers')
    .option('--contact <c>', 'publisher contact')
    .option('--json', 'emit machine-readable JSON', false)
    .action(async (opts: { url: string; name: string; code: string; version?: string; jurisdiction?: string; contact?: string; json: boolean }) => {
      process.exitCode = await runFacilitiesRegisterSource(opts);
    });
  facilities
    .command('import-sources')
    .description('List the facility registers an import may name — the canonical URIs `import --national-system` accepts. Active registers only.')
    .option('--json', 'emit machine-readable JSON', false)
    .action(async (opts: { json: boolean }) => {
      process.exitCode = await runFacilitiesImportSources(opts);
    });
  // Task 12: CLI parity for Task 10's `GET /api/facilities/import/runs` and
  // `GET /api/facilities/import/runs/:id` — both read the same `facility_import_runs` table an
  // `--apply`'d `facilities import` above now writes to. Read-only, so no --apply here.
  facilities
    .command('import-runs')
    .description('List facility_import_runs rows — who imported which release and when, across the CLI and the browser.')
    .option('--national-system <sys>', 'scope to one national register')
    .option('--limit <n>', 'maximum rows to return (default: 50)', (v: string) => parseInt(v, 10))
    .option('--json', 'emit machine-readable JSON', false)
    .action(async (opts: { nationalSystem?: string; limit?: number; json: boolean }) => {
      process.exitCode = await runFacilitiesImportRuns(opts);
    });
  facilities
    .command('import-run <id>')
    .description('Show one facility_import_runs row in full, including its stored result summary.')
    .option('--json', 'emit machine-readable JSON', false)
    .action(async (id: string, opts: { json: boolean }) => {
      process.exitCode = await runFacilitiesImportRun(id, opts);
    });
  // A2b Task 9: CLI parity for `POST /api/facilities/import/runs/:id/cancel`.
  //
  // ⛔ A SIBLING of `import-run <id>`, not a `import-run cancel <id>` subcommand. MEASURED: commander
  // parses a parent's declared options before dispatching to a subcommand, and `import-run` declares
  // `--json`, so nesting this under it would have the parent swallow `--json` and hand the cancel
  // handler `json: false`. See `runFacilitiesImportRunCancel`'s doc comment.
  facilities
    .command('import-run-cancel <id>')
    .description('Ask a facility import run to stop. Reports what ACTUALLY happened — a run cancelled outright vs a cancellation merely requested of a running worker, which may still finish applied. Read which one from the message, or from --json\'s "outcome"; exit 0 = the request was accepted (either way), 1 = refused (no such run, or it had already finished).')
    .option('--json', 'emit machine-readable JSON', false)
    .action(async (id: string, opts: { json: boolean }) => {
      process.exitCode = await runFacilitiesImportRunCancel(id, opts);
    });
  facilities
    .command('import-run-continue <id>')
    .description('Continue a facility import that waits after being interrupted too many times. A cut apply applies again with no second confirm; a cut check stops at the usual confirm.')
    .option('--json', 'emit machine-readable JSON', false)
    .action(async (id: string, opts: { json: boolean }) => {
      process.exitCode = await runFacilitiesImportRunContinue(id, opts);
    });
  facilities
    .command('import-run-revalidate <id>')
    .description('Check an already-uploaded facility import again under a new column map, WITHOUT sending the file again. Only a run waiting for a decision can be re-checked. Exit 0 = queued for a fresh check, 1 = refused (no such run, wrong state, or nothing stored).')
    .option('--column-map <file>', 'JSON column map to check the stored file against')
    .option('--allow-unknown-columns', 'keep columns the contract does not name', false)
    .option('--allow-invalid-coordinates', 'keep rows whose coordinates could not be read', false)
    .option('--allow-malformed-rows', 'let the import proceed past rows that could not be read', false)
    .option('--json', 'emit machine-readable JSON', false)
    .action(async (id: string, opts: {
      columnMap?: string; allowUnknownColumns: boolean; allowInvalidCoordinates: boolean;
      allowMalformedRows: boolean; json: boolean;
    }) => {
      process.exitCode = await runFacilitiesImportRunRevalidate(id, opts);
    });
  facilities
    .command('scan-observed')
    .description('Discover new/changed observed-facility strings from diagnostic report feeds and record them as concepts. DRY RUN BY DEFAULT — pass --apply to write.')
    .option('--apply', 'write the scan (default: dry run — report counts, write nothing)', false)
    .option('--json', 'emit machine-readable JSON', false)
    .action(async (opts: { apply: boolean; json: boolean }) => {
      process.exitCode = await runFacilitiesScanObserved(opts);
    });
  facilities
    .command('publish')
    .description('Rebuild facility_map (the warehouse-side reporting dimension) from the current resolution. DRY RUN BY DEFAULT — pass --apply to write.')
    .option('--apply', 'write the publish (default: dry run — report counts, write nothing)', false)
    .option('--json', 'emit machine-readable JSON', false)
    .action(async (opts: { apply: boolean; json: boolean }) => {
      process.exitCode = await runFacilitiesPublish(opts);
    });
  facilities
    .command('link-matching')
    .description('Link observed facility codes to the rows in one register that have exactly the same code. Dry run by default. Pass --apply to write.')
    .requiredOption('--register <url>', 'canonical URI of the facility register to match against')
    .option('--apply', 'write the mappings (default: dry run, write nothing)', false)
    .option('--json', 'emit machine-readable JSON', false)
    .action(async (opts: { register: string; apply: boolean; json: boolean }) => {
      process.exitCode = await runFacilitiesLinkMatching(opts);
    });
  // CLI parity for POST /api/facilities/bulk-delete. Labs run headless, so the only way to undo a
  // bad import cannot be browser-only. Destructive: refuses without --force, and refuses an empty
  // selection unless --all says so deliberately.
  facilities
    .command('delete')
    .description('Delete facilities matching --where. DESTRUCTIVE — refuses without --force.')
    .option('--where <expr...>', 'filter, same grammar as `facilities list` (e.g. facilitySystem:eq:urn:zmb:mfl)')
    .option('--all', 'clear the ENTIRE registry — required when no --where is given', false)
    .option('--force', 'required — confirms the destructive action', false)
    .option('--json', 'emit machine-readable JSON', false)
    .action(async (opts: { where?: string[]; all: boolean; force: boolean; json: boolean }) => {
      process.exitCode = await runFacilitiesDelete(opts);
    });
  // CLI parity for POST and PUT /api/facilities: the Facilities page's Add and Edit sheets. Values
  // are keyed by the facility form's field id or apiProperty (facilities-write.ts).
  const collectValues = (v: string, prev: string[]) => [...prev, v];
  facilities
    .command('add')
    .description('Add one facility. Give every required field of the published facility form with --set. Never replaces a facility already here.')
    .option('--set <field=value>', 'a field and its value, by field id or apiProperty (repeat for each field)', collectValues, [])
    .option('--json', 'emit machine-readable JSON', false)
    .action(async (opts: { set: string[]; json: boolean }) => {
      process.exitCode = await runFacilityAdd(opts);
    });
  facilities
    .command('set <id>')
    .description('Change only the named fields of one facility. Other fields stay as stored. Refuses without --force.')
    .option('--set <field=value>', 'a field and its new value, by field id or apiProperty (repeat for each field)', collectValues, [])
    .option('--clear <field>', 'a field to empty (repeat for each field)', collectValues, [])
    .option('--force', 'write the change', false)
    .option('--json', 'emit machine-readable JSON', false)
    .action(async (id: string, opts: { set: string[]; clear: string[]; force: boolean; json: boolean }) => {
      process.exitCode = await runFacilitySet(id, opts);
    });
  // Task 13: CLI parity for `GET /api/facilities/mapping-conflicts`. Read-only, so no --apply.
  facilities
    .command('conflicts')
    .description('List unresolved facility mapping conflicts recorded when the one-active-resolution invariant was enforced (migration 078).')
    .option('--json', 'emit machine-readable JSON', false)
    .action(async (opts: { json: boolean }) => {
      process.exitCode = await runFacilitiesConflicts(opts);
    });
  // Task 10 (facility durable-updates): CLI parity for `GET /api/facilities/health` and
  // `POST /api/facilities/jobs/:id/retry`. `--retry` is the one write this command can perform —
  // there is no separate --apply split (see runFacilitiesJobs's doc comment).
  facilities
    .command('jobs')
    .description('Show whether the report-facing facility dimension is current, and optionally retry a failed rebuild.')
    .option('--retry <id>', 'retry a failed facility job (re-queues it; resets its retry budget)')
    .option('--json', 'emit machine-readable JSON', false)
    .action(async (opts: { retry?: string; json: boolean }) => {
      process.exitCode = await runFacilitiesJobs(opts);
    });

  const queryGroup = program.command('query').description('Custom queries (the SQL behind reports)');
  queryGroup
    .command('run <query>')
    .description('Run a saved query, by name or id, as the Query page runs it: read-only, up to 1000 rows a page.')
    .option('--param <id=value...>', 'a query parameter; a date range is <id>=<from>..<to> (repeatable)')
    .option('--limit <n>', 'rows to show, 1 to 1000 (default 1000)')
    .option('--offset <n>', 'rows to skip, for the next page')
    .option('--json', 'emit JSON', false)
    .option('--csv', 'emit CSV', false)
    .action(async (query: string, opts: { param?: string[]; limit?: string; offset?: string; json: boolean; csv: boolean }) => {
      process.exitCode = await runQueryRun(query, opts);
    });
  queryGroup
    .command('export')
    .description('Write custom queries to a JSON file. Exports every query unless --name is given.')
    .option('--name <name...>', 'export only the query with this name (repeat the flag for more)')
    .requiredOption('--out <file>', 'file to write (overwritten if it exists)')
    .option('--json', 'emit machine-readable JSON', false)
    .action(async (opts: { name?: string[]; out: string; json: boolean }) => {
      process.exitCode = await runQueryExport(opts);
    });
  queryGroup
    .command('import <file>')
    .description('Read custom queries from a JSON file. Queries whose name already exists are skipped.')
    .option('--connector <name>', 'connector for new queries (default: the default connector)')
    .option('--force', 'replace queries that already exist (overwrites their SQL and parameters)', false)
    .option('--json', 'emit machine-readable JSON', false)
    .action(async (file: string, opts: { connector?: string; force: boolean; json: boolean }) => {
      process.exitCode = await runQueryImport(file, opts);
    });
  queryGroup
    .command('dataset <query-name>')
    .description('Save a custom query as a dataset: its rows kept as the warehouse table dataset.q_<name>, rebuilt when the warehouse or the query changes. The query must have no parameters and read the warehouse.')
    .requiredOption('--name <name>', 'dataset name; the table is dataset.q_<name>')
    .option('--json', 'emit machine-readable JSON', false)
    .action(async (queryName: string, opts: { name: string; json: boolean }) => {
      process.exitCode = await runQueryDataset(queryName, opts);
    });

  // Groups of the Query page's Connectors and Datasets branches. `--kind` says which branch.
  const queryGroups = queryGroup.command('groups').description('Groups of the Query page\'s Connectors and Datasets lists');
  const kindOpt = '--kind <kind>';
  const kindText = 'the list the groups belong to: connector or dataset';
  queryGroups.command('list').description('List the groups of a list, and the group each placed item sits in')
    .requiredOption(kindOpt, kindText).option('--json', 'emit JSON', false)
    .action(async (opts: { kind: string; json: boolean }) => {
      try { process.exitCode = await runQueryGroupsList(opts); } catch (err) { process.stderr.write(`query groups list failed: ${redactError(err)}\n`); process.exitCode = 1; }
    });
  queryGroups.command('create <name>').description('Make an empty group')
    .requiredOption(kindOpt, kindText).option('--json', 'emit JSON', false)
    .action(async (name: string, opts: { kind: string; json: boolean }) => {
      try { process.exitCode = await runQueryGroupsCreate(name, opts); } catch (err) { process.stderr.write(`query groups create failed: ${redactError(err)}\n`); process.exitCode = 1; }
    });
  queryGroups.command('rename <name> <newName>').description('Rename a group; its items stay in it')
    .requiredOption(kindOpt, kindText).option('--json', 'emit JSON', false)
    .action(async (name: string, newName: string, opts: { kind: string; json: boolean }) => {
      try { process.exitCode = await runQueryGroupsRename(name, newName, opts); } catch (err) { process.stderr.write(`query groups rename failed: ${redactError(err)}\n`); process.exitCode = 1; }
    });
  queryGroups.command('delete <name>').description('Remove a group; its items are kept, in no group (refuses without --force)')
    .requiredOption(kindOpt, kindText).option('--force', 'confirm the removal', false).option('--json', 'emit JSON', false)
    .action(async (name: string, opts: { kind: string; force: boolean; json: boolean }) => {
      try { process.exitCode = await runQueryGroupsDelete(name, opts); } catch (err) { process.stderr.write(`query groups delete failed: ${redactError(err)}\n`); process.exitCode = 1; }
    });
  queryGroups.command('move <item>').description('Put an item in a group, or in none when --group is left out. An item is a connector id, a pack dataset name, or wf:<name> for a workflow dataset')
    .requiredOption(kindOpt, kindText).option('--group <group>', 'the group to move it to; a new name makes the group').option('--json', 'emit JSON', false)
    .action(async (item: string, opts: { kind: string; group?: string; json: boolean }) => {
      try { process.exitCode = await runQueryGroupsMove(item, opts); } catch (err) { process.stderr.write(`query groups move failed: ${redactError(err)}\n`); process.exitCode = 1; }
    });

  const syncGroup = program.command('sync').description('lab⇄central sync status + control');
  syncGroup.command('status').description('Show live sync status (workers, cursors, pending backlog)').option('--json', 'emit JSON', false)
    .action(async (opts: { json: boolean }) => {
      try { process.exitCode = await runSyncStatus(opts); } catch (err) { process.stderr.write(`sync status failed: ${redactError(err)}\n`); process.exitCode = 1; }
    });
  syncGroup.command('now').description('Trigger a sync pass now (fails if sync is disabled)').option('--json', 'emit JSON', false)
    .action(async (opts: { json: boolean }) => {
      try { process.exitCode = await runSyncNow(opts); } catch (err) { process.stderr.write(`sync now failed: ${redactError(err)}\n`); process.exitCode = 1; }
    });
  syncGroup.command('enroll <siteId>').description('Enroll a lab (central): mint a Keycloak client + registry row, print the secret once')
    .option('--name <name>', 'human-readable site name').option('--central-url <url>', 'central public base URL the lab will sync to (required)').option('--json', 'emit JSON', false)
    .action(async (siteId: string, opts: { name?: string; centralUrl?: string; json: boolean }) => {
      try { process.exitCode = await runSyncEnroll(siteId, opts); } catch (err) { process.stderr.write(`sync enroll failed: ${redactError(err)}\n`); process.exitCode = 1; }
    });
  syncGroup.command('list').description('List enrolled sites (never shows secrets)').option('--json', 'emit JSON', false)
    .action(async (opts: { json: boolean }) => {
      try { process.exitCode = await runSyncList(opts); } catch (err) { process.stderr.write(`sync list failed: ${redactError(err)}\n`); process.exitCode = 1; }
    });
  syncGroup.command('health').description('Central: each enrolled site with its health, version and last report').option('--json', 'emit JSON', false)
    .action(async (opts: { json: boolean }) => {
      try { process.exitCode = await runSyncHealth(opts); } catch (err) { process.stderr.write(`sync health failed: ${redactError(err)}\n`); process.exitCode = 1; }
    });
  syncGroup.command('site <siteId>').description("Central: one site's latest report (version, kind, sync state, plugins)").option('--json', 'emit JSON', false)
    .action(async (siteId: string, opts: { json: boolean }) => {
      try { process.exitCode = await runSyncSite(siteId, opts); } catch (err) { process.stderr.write(`sync site failed: ${redactError(err)}\n`); process.exitCode = 1; }
    });
  // Central management slice 2: the plan IT keeps for each site.
  const planGroup = syncGroup.command('plan').description("Central: a site's plan (plugins, packs, settings), applied there only after its admin approves");
  const collect = (v: string, prev: string[]) => [...prev, v];
  planGroup.command('show <siteId>').description("Show a site's plan and what the site last said about it").option('--json', 'emit JSON', false)
    .action(async (siteId: string, opts: { json: boolean }) => {
      try { process.exitCode = await runSyncPlanShow(siteId, opts); } catch (err) { process.stderr.write(`sync plan show failed: ${redactError(err)}\n`); process.exitCode = 1; }
    });
  planGroup.command('set <siteId>').description("Replace a site's whole plan")
    .option('--plugin <id@version>', 'a plugin the site should run (repeat)', collect, [])
    .option('--pack <id@version>', 'a content pack the site should have (repeat)', collect, [])
    .option('--sync-interval <minutes>', 'the sync interval, 1 to 1440 minutes')
    .option('--update-check <on|off>', 'whether the site checks for new OpenLDR versions')
    .option('--openldr <version>', 'the OpenLDR version the site should run, such as 0.1.16')
    .option('--json', 'emit JSON', false)
    .action(async (siteId: string, opts: { plugin: string[]; pack: string[]; syncInterval?: string; updateCheck?: string; openldr?: string; json: boolean }) => {
      try { process.exitCode = await runSyncPlanSet(siteId, opts); } catch (err) { process.stderr.write(`sync plan set failed: ${redactError(err)}\n`); process.exitCode = 1; }
    });
  planGroup.command('copy <fromSiteId> <toSiteId>').description("Give a site a copy of another site's plan").option('--json', 'emit JSON', false)
    .action(async (fromSiteId: string, toSiteId: string, opts: { json: boolean }) => {
      try { process.exitCode = await runSyncPlanCopy(fromSiteId, toSiteId, opts); } catch (err) { process.stderr.write(`sync plan copy failed: ${redactError(err)}\n`); process.exitCode = 1; }
    });
  // Central management slice 3: user jobs IT asks one site to run. Each waits for that site's admin.
  const jobGroup = syncGroup.command('job').description("Central: ask a site to add, disable or reset a user; its admin approves each one there");
  jobGroup.command('list <siteId>').description("List a site's user jobs and their results, newest first")
    .option('--offset <n>', 'skip this many jobs (default 0)')
    .option('--limit <n>', 'jobs to list, 1 to 100 (default 50)')
    .option('--json', 'emit JSON', false)
    .action(async (siteId: string, opts: { offset?: string; limit?: string; json: boolean }) => {
      try { process.exitCode = await runSyncJobList(siteId, opts); } catch (err) { process.stderr.write(`sync job list failed: ${redactError(err)}\n`); process.exitCode = 1; }
    });
  jobGroup.command('add-user <siteId> <username>').description('Ask the site to add a user with one role')
    .requiredOption('--role <slug>', "the user's role at the site")
    .option('--name <name>', "the user's name")
    .option('--email <email>', "the user's email")
    .option('--json', 'emit JSON', false)
    .action(async (siteId: string, username: string, opts: { role: string; name?: string; email?: string; json: boolean }) => {
      try { process.exitCode = await runSyncJobAdd(siteId, username, opts); } catch (err) { process.stderr.write(`sync job add-user failed: ${redactError(err)}\n`); process.exitCode = 1; }
    });
  jobGroup.command('disable-user <siteId> <username>').description("Ask the site to turn a user's account off (refuses without --force)")
    .option('--force', 'confirm', false).option('--json', 'emit JSON', false)
    .action(async (siteId: string, username: string, opts: { force: boolean; json: boolean }) => {
      try { process.exitCode = await runSyncJobDisable(siteId, username, opts); } catch (err) { process.stderr.write(`sync job disable-user failed: ${redactError(err)}\n`); process.exitCode = 1; }
    });
  jobGroup.command('reset-password <siteId> <username>').description("Ask the site to give a user a new temporary password (refuses without --force)")
    .option('--force', 'confirm', false).option('--json', 'emit JSON', false)
    .action(async (siteId: string, username: string, opts: { force: boolean; json: boolean }) => {
      try { process.exitCode = await runSyncJobReset(siteId, username, opts); } catch (err) { process.stderr.write(`sync job reset-password failed: ${redactError(err)}\n`); process.exitCode = 1; }
    });
  jobGroup.command('password <siteId> <jobId>').description('Show, once, the temporary password a site sent back for your job').option('--json', 'emit JSON', false)
    .action(async (siteId: string, jobId: string, opts: { json: boolean }) => {
      try { process.exitCode = await runSyncJobPassword(siteId, jobId, opts); } catch (err) { process.stderr.write(`sync job password failed: ${redactError(err)}\n`); process.exitCode = 1; }
    });
  // Central management slice 2, at a site: the changes central plans for this site.
  const centralGroup = program.command('central').description("This site's changes from central: see, approve or decline them");
  centralGroup.command('changes').description('Show what central plans to change on this site').option('--json', 'emit JSON', false)
    .action(async (opts: { json: boolean }) => {
      try { process.exitCode = await runCentralChanges(opts); } catch (err) { process.stderr.write(`central changes failed: ${redactError(err)}\n`); process.exitCode = 1; }
    });
  centralGroup.command('approve <revision>').description("Apply central's changes for this revision")
    .option('--seen <fingerprint>', 'the fingerprint openldr central changes printed for what you saw')
    .option('--json', 'emit JSON', false)
    .action(async (revision: string, opts: { json: boolean; seen?: string }) => {
      try { process.exitCode = await runCentralApprove(revision, opts); } catch (err) { process.stderr.write(`central approve failed: ${redactError(err)}\n`); process.exitCode = 1; }
    });
  centralGroup.command('decline <revision>').description("Decline central's changes for this revision").option('--json', 'emit JSON', false)
    .action(async (revision: string, opts: { json: boolean }) => {
      try { process.exitCode = await runCentralDecline(revision, opts); } catch (err) { process.stderr.write(`central decline failed: ${redactError(err)}\n`); process.exitCode = 1; }
    });
  centralGroup.command('approve-job <jobId>').description('Run one user job from central (prints a new password once)').option('--json', 'emit JSON', false)
    .action(async (jobId: string, opts: { json: boolean }) => {
      try { process.exitCode = await runCentralApproveJob(jobId, opts); } catch (err) { process.stderr.write(`central approve-job failed: ${redactError(err)}\n`); process.exitCode = 1; }
    });
  centralGroup.command('decline-job <jobId>').description('Decline one user job from central').option('--json', 'emit JSON', false)
    .action(async (jobId: string, opts: { json: boolean }) => {
      try { process.exitCode = await runCentralDeclineJob(jobId, opts); } catch (err) { process.stderr.write(`central decline-job failed: ${redactError(err)}\n`); process.exitCode = 1; }
    });
  syncGroup.command('rotate <siteId>').description('Rotate a site client secret (prints the new secret once)').option('--json', 'emit JSON', false)
    .action(async (siteId: string, opts: { json: boolean }) => {
      try { process.exitCode = await runSyncRotate(siteId, opts); } catch (err) { process.stderr.write(`sync rotate failed: ${redactError(err)}\n`); process.exitCode = 1; }
    });
  syncGroup.command('revoke <siteId>').description('Revoke a site (delete its client + mark the row revoked; idempotent)').option('--json', 'emit JSON', false)
    .action(async (siteId: string, opts: { json: boolean }) => {
      try { process.exitCode = await runSyncRevoke(siteId, opts); } catch (err) { process.stderr.write(`sync revoke failed: ${redactError(err)}\n`); process.exitCode = 1; }
    });
  syncGroup.command('amend')
    .description('Amend a lab-owned result (central) — new version + Provenance, routed to the owning lab')
    .requiredOption('--resource-type <type>', 'FHIR resource type (e.g. Observation)')
    .requiredOption('--id <id>', 'resource id')
    .requiredOption('--status <status>', "new status (e.g. 'amended' or 'corrected')")
    .option('--reason <text>', 'amendment reason (recorded on the Provenance)')
    .option('--patch <json>', 'JSON object shallow-merged into the resource body')
    .option('--agent <name>', 'amending agent name (Provenance agent.who.display)', 'central')
    .option('--activity <token>', "Provenance activity token: 'amend' (default) or 'update' for order status", 'amend')
    .option('--json', 'emit JSON', false)
    .action(async (opts) => {
      try { process.exitCode = await runSyncAmend(opts); } catch (err) { process.stderr.write(`sync amend failed: ${redactError(err)}\n`); process.exitCode = 1; }
    });
  syncGroup.command('merge-patient')
    .description('Merge a duplicate patient into a survivor (central, intra-lab) — re-points the patient\'s lab history')
    .requiredOption('--survivor <id>', 'the canonical Patient id to keep')
    .requiredOption('--duplicate <id>', 'the duplicate Patient id to replace')
    .option('--reason <text>', 'merge reason (recorded on the Provenance)')
    .option('--agent <name>', 'merging agent name', 'central')
    .option('--json', 'emit JSON', false)
    .action(async (opts) => {
      try { process.exitCode = await runSyncMergePatient(opts); } catch (err) { process.stderr.write(`sync merge-patient failed: ${redactError(err)}\n`); process.exitCode = 1; }
    });
  syncGroup.command('export').description('Write a signed offline sync bundle to a file (lab→push, central→pull with --site)')
    .option('--kind <kind>', 'push|pull (default: pull if --site is given, else push)').option('--site <id>', 'site id (required for a pull export)').option('--from <seq>', 'push: start cursor (default: safe frontier)').option('--out <file>', 'output bundle path').option('--json', 'emit the bundle manifest as JSON', false)
    .action(async (opts: { kind?: 'push' | 'pull'; site?: string; from?: string; out?: string; json: boolean }) => {
      try { process.exitCode = await runSyncExport(opts); } catch (err) { process.stderr.write(`sync export failed: ${redactError(err)}\n`); process.exitCode = 1; }
    });
  syncGroup.command('import <file>').description('Apply a signed offline sync bundle (dispatches on the bundle kind)').option('--json', 'emit JSON', false)
    .action(async (file: string, opts: { json: boolean }) => {
      try { process.exitCode = await runSyncImport(file, opts); } catch (err) { process.stderr.write(`sync import failed: ${redactError(err)}\n`); process.exitCode = 1; }
    });
  const quarantine = syncGroup.command('quarantine').description('Inspect + retry poison-bulk quarantine (sync S7-A)');
  quarantine.command('list').description('List quarantined / holding bulk records').option('--json', 'emit JSON', false)
    .action(async (opts: { json: boolean }) => {
      try { process.exitCode = await runSyncQuarantineList(opts); } catch (err) { process.stderr.write(`sync quarantine list failed: ${redactError(err)}\n`); process.exitCode = 1; }
    });
  quarantine.command('retry <entityType> <entityId>').description('Clear + re-sync a quarantined bulk entity by id (url)').option('--json', 'emit JSON', false)
    .action(async (entityType: string, entityId: string, opts: { json: boolean }) => {
      try { process.exitCode = await runSyncQuarantineRetry(entityType, entityId, opts); } catch (err) { process.stderr.write(`sync quarantine retry failed: ${redactError(err)}\n`); process.exitCode = 1; }
    });
  const divergence = syncGroup.command('divergence').description('Inspect + clear same-version divergences (sync S7)');
  divergence.command('list').description('List open same-version divergences (PHI-free)').option('--json', 'emit JSON', false)
    .action(async (opts: { json: boolean }) => {
      try { process.exitCode = await runSyncDivergenceList(opts); } catch (err) { process.stderr.write(`sync divergence list failed: ${redactError(err)}\n`); process.exitCode = 1; }
    });
  divergence.command('show <resourceType> <resourceId> <version>').description('Show one divergence INCLUDING the dropped content').option('--json', 'emit JSON', false)
    .action(async (resourceType: string, resourceId: string, version: string, opts: { json: boolean }) => {
      try { process.exitCode = await runSyncDivergenceShow(resourceType, resourceId, Number(version), opts); } catch (err) { process.stderr.write(`sync divergence show failed: ${redactError(err)}\n`); process.exitCode = 1; }
    });
  divergence.command('clear <resourceType> <resourceId> <version>').description('Close a divergence after resolving it').option('--json', 'emit JSON', false)
    .action(async (resourceType: string, resourceId: string, version: string, opts: { json: boolean }) => {
      try { process.exitCode = await runSyncDivergenceClear(resourceType, resourceId, Number(version), opts); } catch (err) { process.stderr.write(`sync divergence clear failed: ${redactError(err)}\n`); process.exitCode = 1; }
    });

  const targetStore = program.command('target-store').description('Target warehouse (Postgres/SQL Server/MySQL/MariaDB) tools');
  targetStore
    .command('test')
    .description('Probe the target store connection')
    .option('--engine <engine>', 'postgres|mssql|mysql (defaults to TARGET_STORE_ADAPTER)')
    .option('--json', 'emit machine-readable JSON', false)
    .action(async (opts: { engine?: string; json: boolean }) => {
      process.exitCode = await runTargetStoreTest(opts);
    });

  const storage = program.command('storage').description('Object storage tools');
  storage
    .command('copy')
    .description('Copy every object from another S3 bucket into this install\'s storage (read-only on the source; skips keys already present with the same size)')
    .option('--from-endpoint <url>', 'source S3 endpoint, e.g. http://minio:9000')
    .option('--from-key <key>', 'source access key ID')
    .option('--from-secret <secret>', 'source secret access key')
    .option('--from-bucket <bucket>', 'source bucket name')
    .option('--from-region <region>', 'source region', 'us-east-1')
    .option('--json', 'emit machine-readable JSON', false)
    .action(async (opts: { fromEndpoint?: string; fromKey?: string; fromSecret?: string; fromBucket?: string; fromRegion: string; json: boolean }) => {
      process.exitCode = await runStorageCopy(opts);
    });

  const term = program.command('terminology').description('Terminology service (CodeSystem/ValueSet/ConceptMap)');
  term.command('import <kind> <path>').description('Import terminology from a file: loinc, amr or a FHIR resource').option('--accept-license', 'accept the LOINC license', false).option('--json', 'emit JSON', false)
    .action(async (kind: string, path: string, opts: { acceptLicense: boolean; json: boolean }) => { process.exitCode = await runTerminologyImport(kind, path, opts); });
  term.command('lookup <system> <code>').description('Look up one code in a coding system and show its display text').option('--json', 'emit JSON', false)
    .action(async (system: string, code: string, opts: { json: boolean }) => { process.exitCode = await runTerminologyLookup(system, code, opts); });
  term.command('validate-code').description('Check that a code exists in a coding system or a value set').requiredOption('--code <code>').option('--system <system>').option('--valueset <url>').option('--json', 'emit JSON', false)
    .action(async (opts: { system?: string; code: string; valueset?: string; json: boolean }) => { process.exitCode = await runTerminologyValidate(opts); });
  term.command('expand <valueSetUrl>').description('List the codes in a value set').option('--count <n>').option('--offset <n>').option('--json', 'emit JSON', false)
    .action(async (url: string, opts: { count?: string; offset?: string; json: boolean }) => { process.exitCode = await runTerminologyExpand(url, opts); });
  term.command('translate <conceptMapUrl>').description('Translate a code through a concept map to its target code').requiredOption('--system <system>').requiredOption('--code <code>').option('--json', 'emit JSON', false)
    .action(async (url: string, opts: { system: string; code: string; json: boolean }) => { process.exitCode = await runTerminologyTranslate(url, opts); });

  const tpub = term.command('publisher').description('Manage terminology publishers');
  tpub.command('list').description('List all publishers').option('--json', 'emit JSON', false)
    .action(async (opts: { json: boolean }) => {
      try { process.exitCode = await runPublisherList(opts); } catch (err) { process.stderr.write(`terminology publisher list failed: ${redactError(err)}\n`); process.exitCode = 1; }
    });
  tpub.command('create <name>').description('Create a new publisher').option('--role <r>', 'local|external', 'local').option('--icon <i>', 'icon name').option('--json', 'emit JSON', false)
    .action(async (name: string, opts: { role?: 'local' | 'external'; icon?: string; json: boolean }) => {
      try { process.exitCode = await runPublisherCreate(name, opts); } catch (err) { process.stderr.write(`terminology publisher create failed: ${redactError(err)}\n`); process.exitCode = 1; }
    });

  const tsys = term.command('system').description('Manage coding systems');
  tsys.command('list').description('List all coding systems').option('--publisher <id>', 'filter by publisher id').option('--json', 'emit JSON', false)
    .action(async (opts: { publisher?: string; json: boolean }) => {
      try { process.exitCode = await runSystemList(opts); } catch (err) { process.stderr.write(`terminology system list failed: ${redactError(err)}\n`); process.exitCode = 1; }
    });
  tsys.command('create <code> <name>').description('Create a new coding system').option('--url <u>', 'canonical URL').option('--version <v>', 'system version').option('--publisher <id>', 'publisher id').option('--json', 'emit JSON', false)
    .action(async (code: string, name: string, opts: { url?: string; version?: string; publisher?: string; json: boolean }) => {
      try { process.exitCode = await runSystemCreate(code, name, opts); } catch (err) { process.stderr.write(`terminology system create failed: ${redactError(err)}\n`); process.exitCode = 1; }
    });

  const tterm = term.command('term').description('Manage terms');
  tterm.command('list <systemUrl>').description('List terms in a coding system').option('--q <query>', 'filter by code/display text').option('--json', 'output JSON', false)
    .action(async (systemUrl: string, opts: { q?: string; json: boolean }) => {
      try { process.exitCode = await runTermList(systemUrl, opts); } catch (err) { process.stderr.write(`terminology term list failed: ${redactError(err)}\n`); process.exitCode = 1; }
    });

  const tmap = term.command('mapping').description('Manage term mappings');
  tmap.command('add <system> <code>')
    .description('Map a term to a code in another system. <system> is the source system url, <code> the source code')
    .requiredOption('--to-system <url>', 'the target system url')
    .requiredOption('--to-code <code>', 'the target code')
    .option('--to-display <text>', 'the target display')
    .option('--map-type <type>', 'SAME-AS, NARROWER-THAN, BROADER-THAN, RELATED-TO or UNMAPPED-FROM (default: SAME-AS). A facility mapping must be SAME-AS')
    .option('--relationship <text>', 'a note on how the two relate')
    .option('--owner <text>', 'who owns the mapping')
    .option('--inactive', 'save it switched off', false)
    .option('--force', 'needed for a facility mapping, which replaces or changes the code\'s active one', false)
    .option('--json', 'emit JSON', false)
    .action(async (system: string, code: string, opts: TermMappingAddOpts) => {
      process.exitCode = await runTermMappingAdd(system, code, opts);
    });

  tterm.command('add <system> <code>')
    .description('Add a term to a coding system. It never changes a term already there. <system> is the system id or its canonical url')
    .requiredOption('--display <text>', "the term's name")
    .option('--status <status>', 'ACTIVE, DRAFT, DEPRECATED or DISABLED (default: ACTIVE)')
    .option('--short-name <text>', 'a short name')
    .option('--class <text>', 'a class')
    .option('--unit <text>', 'a unit')
    .option('--replaced-by <code>', 'the code that replaces this one')
    .option('--json', 'emit JSON', false)
    .action(async (system: string, code: string, opts: TermAddOpts) => {
      process.exitCode = await runTermAdd(system, code, opts);
    });
  tterm.command('set <system> <code>')
    .description('Change only the given fields of a term. none clears an optional field. <system> is the system id or its canonical url')
    .option('--display <text>', "the term's name")
    .option('--status <status>', 'ACTIVE, DRAFT, DEPRECATED or DISABLED')
    .option('--short-name <text>', 'a short name, or none')
    .option('--class <text>', 'a class, or none')
    .option('--unit <text>', 'a unit, or none')
    .option('--replaced-by <code>', 'the code that replaces this one, or none')
    .option('--force', 'write the change', false)
    .option('--json', 'emit JSON', false)
    .action(async (system: string, code: string, opts: TermSetOpts) => {
      process.exitCode = await runTermSet(system, code, opts);
    });
  tterm.command('import <system> <file>')
    .description('Import terms from a file the Terminology page reads (CSV with code and display columns, or a LOINC, SNOMED or RxNorm file). Adds terms and replaces the ones it names')
    .option('--force', 'write the import', false)
    .option('--json', 'emit JSON', false)
    .action(async (system: string, file: string, opts: { force?: boolean; json: boolean }) => {
      process.exitCode = await runTermImport(system, file, opts);
    });

  const tvs = term.command('valueset').description('Manage value sets');
  tvs.command('import <file>')
    .description('Import a FHIR ValueSet, or a catalog of them, into the value sets the Terminology page lists')
    .option('--publisher <id>', 'list it under this publisher')
    .option('--force', 'needed for a single value set, which replaces one with the same url', false)
    .option('--json', 'emit JSON', false)
    .action(async (file: string, opts: { publisher?: string; force?: boolean; json: boolean }) => {
      process.exitCode = await runValueSetImport(file, opts);
    });
  tvs.command('list').description('List value sets').option('--publisher <id>', 'filter by publisher id').option('--json', 'output JSON', false)
    .action(async (opts: { publisher?: string; json: boolean }) => {
      try { process.exitCode = await runValueSetList(opts); } catch (err) { process.stderr.write(`terminology valueset list failed: ${redactError(err)}\n`); process.exitCode = 1; }
    });


  term.command('job <system>').description('show the latest distribution upload for a system, with its interruptions')
    .option('--json', 'emit JSON', false)
    .action(async (system: string, opts: { json: boolean }) => {
      process.exitCode = await runTerminologyJobStatus(system, opts);
    });
  term.command('job-continue <id>').description('continue an upload that waits after being interrupted too many times')
    .option('--json', 'emit JSON', false)
    .action(async (id: string, opts: { json: boolean }) => {
      process.exitCode = await runTerminologyJobContinue(id, opts);
    });
  const tdist = term.command('distribution').description('Import/purge terminology distributions (zip → flat terms + ontology)');
  tdist.command('import <system>').description('import a loinc|snomed|rxnorm distribution zip inline')
    .requiredOption('--file <path>', 'path to the distribution .zip')
    .option('--accept-license', 'accept the distribution license', false)
    .option('--version <v>', 'distribution version')
    .option('--json', 'emit JSON', false)
    .action(async (system: string, opts: { file: string; acceptLicense: boolean; version?: string; json: boolean }) => {
      process.exitCode = await runDistributionImport(system, opts);
    });
  tdist.command('purge <system>').description('delete the retained distribution zip for a system')
    .option('--json', 'emit JSON', false)
    .action(async (system: string, opts: { json: boolean }) => {
      process.exitCode = await runDistributionPurge(system, opts);
    });

  const tont = term.command('ontology').description('Manage ontology indexes');
  tont.command('build <systemId> <dir>').description('Build an ontology index from a server-side distribution directory').option('--json', 'output JSON', false)
    .action(async (systemId: string, dir: string, opts: { json: boolean }) => {
      try { process.exitCode = await runOntologyBuild(systemId, dir, opts); } catch (err) { process.stderr.write(`terminology ontology build failed: ${redactError(err)}\n`); process.exitCode = 1; }
    });
  tont.command('rebuild <systemId>').description('Rebuild an ontology index from its recorded distribution path').option('--json', 'output JSON', false)
    .action(async (systemId: string, opts: { json: boolean }) => {
      try { process.exitCode = await runOntologyRebuild(systemId, opts); } catch (err) { process.stderr.write(`terminology ontology rebuild failed: ${redactError(err)}\n`); process.exitCode = 1; }
    });
  tont.command('list').description('List ontology indexes').option('--json', 'output JSON', false)
    .action(async (opts: { json: boolean }) => {
      try { process.exitCode = await runOntologyList(opts); } catch (err) { process.stderr.write(`terminology ontology list failed: ${redactError(err)}\n`); process.exitCode = 1; }
    });
  tont.command('unlink <systemId>').description('Unlink and delete an ontology index').option('--json', 'output JSON', false)
    .action(async (systemId: string, opts: { json: boolean }) => {
      try { process.exitCode = await runOntologyUnlink(systemId, opts); } catch (err) { process.stderr.write(`terminology ontology unlink failed: ${redactError(err)}\n`); process.exitCode = 1; }
    });

  // Backups (design 2026-12-11-openldr-backup). Each runs inside the api, which owns the backups volume.
  const backup = program.command('backup').description('Back up this install: take one now, list them, set the nightly schedule, copy one out');
  backup
    .command('now')
    .description('Take a backup now: every database, the stored files, the install keys and settings')
    .option('--json', 'emit JSON', false)
    .action(async (opts: { json: boolean }) => {
      try { process.exitCode = await runBackupNow(opts); }
      catch (err) { process.stderr.write(`backup failed: ${redactError(err)}\n`); process.exitCode = 1; }
    });
  backup
    .command('list')
    .description('List the backups this install keeps, newest first, with any failure')
    .option('--json', 'emit JSON', false)
    .action(async (opts: { json: boolean }) => {
      try { process.exitCode = await runBackupList(opts); }
      catch (err) { process.stderr.write(`backup list failed: ${redactError(err)}\n`); process.exitCode = 1; }
    });
  backup
    .command('schedule')
    .description('Show or change the nightly backup: on or off, the time in the lab time zone, and how many days to keep')
    .option('--on', 'turn the nightly backup on')
    .option('--off', 'turn the nightly backup off')
    .option('--time <HH:MM>', 'the local time to start, 00:00 to 23:59')
    .option('--keep-days <n>', 'how many days of backups to keep, 1 to 365')
    .option('--json', 'emit JSON', false)
    .action(async (opts: BackupScheduleOpts) => {
      try { process.exitCode = await runBackupSchedule(opts); }
      catch (err) { process.stderr.write(`backup schedule failed: ${redactError(err)}\n`); process.exitCode = 1; }
    });
  backup
    .command('export <name>')
    .description("Copy one complete backup out as a .tar file. It holds the install's keys: keep it private")
    .requiredOption('--out <file>', 'the .tar file to write')
    .option('--json', 'emit JSON', false)
    .action(async (name: string, opts: { out: string; json: boolean }) => {
      try { process.exitCode = await runBackupExport(name, opts); }
      catch (err) { process.stderr.write(`backup export failed: ${redactError(err)}\n`); process.exitCode = 1; }
    });
  const dashboards = program.command('dashboards').description('Dashboards: list, export, import, and who may see each one');
  dashboards
    .command('list')
    .description('List the dashboards you may see, with the id that share and export take')
    .option('--json', 'emit JSON', false)
    .action(async (opts: { json: boolean }) => {
      try { process.exitCode = await runDashboardsList(opts); }
      catch (err) { process.stderr.write(`dashboards list failed: ${redactError(err)}\n`); process.exitCode = 1; }
    });
  dashboards
    .command('export <id>')
    .description('Write one dashboard to a JSON file, as Export on the dashboard page does')
    .requiredOption('--out <file>', 'the JSON file to write')
    .option('--json', 'emit JSON', false)
    .action(async (id: string, opts: { out: string; json: boolean }) => {
      try { process.exitCode = await runDashboardsExport(id, opts); }
      catch (err) { process.stderr.write(`dashboards export failed: ${redactError(err)}\n`); process.exitCode = 1; }
    });
  dashboards
    .command('import <file>')
    .description('Add a dashboard from a JSON file, as Import on the dashboard page does. It never replaces one')
    .option('--json', 'emit JSON', false)
    .action(async (file: string, opts: { json: boolean }) => {
      try { process.exitCode = await runDashboardsImport(file, opts); }
      catch (err) { process.stderr.write(`dashboards import failed: ${redactError(err)}\n`); process.exitCode = 1; }
    });
  dashboards
    .command('share <id>')
    .description('Show or set which roles may see a dashboard and its data. An empty list means every role with the permission')
    .option('--roles <roles>', 'roles that may see it, slugs or ids, comma separated')
    .option('--clear', 'empty the list, so every role with the permission may see it', false)
    .option('--json', 'emit JSON', false)
    .action(async (id: string, opts: { json: boolean; clear: boolean; roles?: string }) => {
      try { process.exitCode = await runDashboardsShare(id, opts); }
      catch (err) { process.stderr.write(`dashboards share failed: ${redactError(err)}\n`); process.exitCode = 1; }
    });
  const forms = program.command('forms').description('FHIR forms (Questionnaire) utilities');
  forms.command('list').description('List persisted form definitions').option('--json', 'emit JSON', false).action(async (opts: { json: boolean }) => {
    try { process.exitCode = await runFormsList(opts); } catch (err) { process.stderr.write(`forms list failed: ${redactError(err)}\n`); process.exitCode = 1; }
  });
  forms
    .command('lint [id]')
    .description('Report FHIR path and structure findings for one form, or every form')
    .option('--json', 'emit JSON', false)
    .action(async (id: string | undefined, opts: { json: boolean }) => {
      try { process.exitCode = await runFormsLint(id, opts); }
      catch (err) { process.stderr.write(`forms lint failed: ${redactError(err)}\n`); process.exitCode = 1; }
    });
  forms
    .command('extract <questionnaire> <response>')
    .description('Extract FHIR resources from a filled QuestionnaireResponse')
    .option('--json', 'emit the full transaction Bundle JSON', false)
    .option('--subject <ref>', 'subject reference, e.g. Patient/123')
    .action((questionnaire: string, response: string, opts: { json: boolean; subject?: string }) => {
      try {
        const ctx = opts.subject ? { subject: { reference: opts.subject } } : {};
        const out = runFormsExtract(questionnaire, response, ctx);
        if (opts.json) {
          process.stdout.write(JSON.stringify(out.bundle, null, 2) + '\n');
        } else {
          process.stdout.write(`extracted [${out.resourceTypes.join(', ')}]; invalid: ${out.invalidCount}\n`);
        }
        process.exitCode = out.invalidCount === 0 ? 0 : 1;
      } catch (err) {
        process.stderr.write(`forms extract failed: ${redactError(err)}\n`);
        process.exitCode = 1;
      }
    });
  forms
    .command('versions <id>')
    .description('List the published versions of one form, newest first')
    .option('--json', 'emit JSON', false)
    .action(async (id: string, opts: { json: boolean }) => {
      try { process.exitCode = await runFormsVersions(id, opts); }
      catch (err) { process.stderr.write(`forms versions failed: ${redactError(err)}\n`); process.exitCode = 1; }
    });
  forms
    .command('access <id>')
    .description('Show or set which roles may open and submit a form. An empty list means every role with the permission')
    .option('--open <roles>', 'roles that may open the form, slugs or ids, comma separated')
    .option('--submit <roles>', 'roles that may submit the form, slugs or ids, comma separated')
    .option('--clear', 'empty both lists, so every role with the permission may open and submit', false)
    .option('--json', 'emit JSON', false)
    .action(async (id: string, opts: { json: boolean; clear: boolean; open?: string; submit?: string }) => {
      try { process.exitCode = await runFormsAccess(id, opts); }
      catch (err) { process.stderr.write(`forms access failed: ${redactError(err)}\n`); process.exitCode = 1; }
    });
  forms
    .command('restore <id> <version>')
    .description('Put a published version back over the current draft')
    .option('--json', 'emit JSON', false)
    .option('--force', 'confirm overwriting the current draft', false)
    .action(async (id: string, version: string, opts: { json: boolean; force: boolean }) => {
      try { process.exitCode = await runFormsRestore(id, version, opts); }
      catch (err) { process.stderr.write(`forms restore failed: ${redactError(err)}\n`); process.exitCode = 1; }
    });
  forms
    .command('entries <form>')
    .description('List the saved entries of one form, newest first. <form> is a form id or its exact name')
    .option('--status <status>', 'only entries with this status: active, incomplete or entered-in-error')
    .option('--entered-by <user id>', 'only entries made by this user id')
    .option('--search <prefix>', 'only entries whose requisition number starts with this, ignoring case')
    .option('--limit <n>', 'how many entries to show, 1 to 100', '25')
    .option('--offset <n>', 'how many entries to skip', '0')
    .option('--json', 'emit JSON', false)
    .action(async (form: string, opts: { json: boolean; status?: string; limit: string; offset: string; enteredBy?: string; search?: string }) => {
      try { process.exitCode = await runFormsEntries(form, opts); }
      catch (err) { process.stderr.write(`forms entries failed: ${redactError(err)}\n`); process.exitCode = 1; }
    });
  forms
    .command('void-entry <id>')
    .description('Mark a form entry as entered in error, which frees its requisition number and marks its saved records')
    .requiredOption('--reason <text>', 'why the entry is in error, 1 to 500 characters')
    .option('--force', 'confirm marking the entry; without it the entry is only shown', false)
    .option('--json', 'emit JSON', false)
    .action(async (id: string, opts: { json: boolean; force: boolean; reason: string }) => {
      try { process.exitCode = await runFormsVoidEntry(id, opts); }
      catch (err) { process.stderr.write(`forms void-entry failed: ${redactError(err)}\n`); process.exitCode = 1; }
    });
  forms
    .command('submit <id> <answersFile>')
    .description('Save one entry to a form, as Studio does. <id> is the form id. <answersFile> is a JSON object of answers keyed by field id')
    .option('--json', 'emit JSON', false)
    .action(async (formId: string, answersFile: string, opts: { json: boolean }) => {
      try { process.exitCode = await runFormsSubmit(formId, answersFile, opts); }
      catch (err) { process.stderr.write(`forms submit failed: ${redactError(err)}\n`); process.exitCode = 1; }
    });
  forms
    .command('import <file>')
    .description('Add a form from a form definition file, as Import on the Forms page does. It lands as a draft')
    .option('--json', 'emit JSON', false)
    .action(async (file: string, opts: { json: boolean }) => {
      try { process.exitCode = await runFormsImport(file, opts); }
      catch (err) { process.stderr.write(`forms import failed: ${redactError(err)}\n`); process.exitCode = 1; }
    });
  forms
    .command('publish <id>')
    .description("Publish a form's current draft as a new version")
    .option('--label <label>', 'the version label, for example v2')
    .option('--json', 'emit JSON', false)
    .action(async (id: string, opts: { json: boolean; label?: string }) => {
      try { process.exitCode = await runFormsPublish(id, opts); }
      catch (err) { process.stderr.write(`forms publish failed: ${redactError(err)}\n`); process.exitCode = 1; }
    });
  forms
    .command('set-status <id> <state>')
    .description('Set a form back to draft, or archive it: <state> is draft or archived')
    .option('--force', 'confirm archiving, which takes the form off labs that sync forms from here', false)
    .option('--json', 'emit JSON', false)
    .action(async (id: string, state: string, opts: { json: boolean; force: boolean }) => {
      try { process.exitCode = await runFormsStatus(id, state, opts); }
      catch (err) { process.stderr.write(`forms set-status failed: ${redactError(err)}\n`); process.exitCode = 1; }
    });
  forms
    .command('copy <id>')
    .description('Copy a form to a new draft')
    .option('--json', 'emit JSON', false)
    .action(async (id: string, opts: { json: boolean }) => {
      try { process.exitCode = await runFormsCopy(id, opts); }
      catch (err) { process.stderr.write(`forms copy failed: ${redactError(err)}\n`); process.exitCode = 1; }
    });
  forms
    .command('delete <id>')
    .description('Delete a form')
    .option('--force', 'confirm the delete; without it nothing changes', false)
    .option('--json', 'emit JSON', false)
    .action(async (id: string, opts: { json: boolean; force: boolean }) => {
      try { process.exitCode = await runFormsDelete(id, opts); }
      catch (err) { process.stderr.write(`forms delete failed: ${redactError(err)}\n`); process.exitCode = 1; }
    });
  forms
    .command('export <id>')
    .description("Write a form as a FHIR Questionnaire JSON file, with each list field's allowed codes in a contained ValueSet")
    .requiredOption('--out <file>', 'the file to write')
    .option('--json', 'emit JSON', false)
    .action(async (id: string, opts: { json: boolean; out: string }) => {
      try { process.exitCode = await runFormsExport(id, opts); }
      catch (err) { process.stderr.write(`forms export failed: ${redactError(err)}\n`); process.exitCode = 1; }
    });
  forms
    .command('export-bundle <id>')
    .description("Write a form's latest published version as a form-template zip")
    .requiredOption('--out <file>', 'the zip file to write')
    .option('--json', 'emit JSON', false)
    .action(async (id: string, opts: { json: boolean; out: string }) => {
      try { process.exitCode = await runFormsExportBundle(id, opts); }
      catch (err) { process.stderr.write(`forms export-bundle failed: ${redactError(err)}\n`); process.exitCode = 1; }
    });

  const reportDesign = program.command('report-design').description('Report Designer page designs');
  reportDesign.command('list').description('List report designs').option('--json', 'emit JSON', false).action(async (opts: { json: boolean }) => {
    try { process.exitCode = await runReportDesignList(opts); } catch (err) { process.stderr.write(`report-design list failed: ${redactError(err)}\n`); process.exitCode = 1; }
  });
  reportDesign.command('delete <id>').description('Delete a report design (destructive)').option('--force', 'confirm deletion', false).action(async (id: string, opts: { force: boolean }) => {
    try { process.exitCode = await runReportDesignDelete(id, opts); } catch (err) { process.stderr.write(`report-design delete failed: ${redactError(err)}\n`); process.exitCode = 1; }
  });
  reportDesign.command('publish <id>').description('Publish the design as a new immutable revision').action(async (id: string) => {
    try { process.exitCode = await runReportDesignPublish(id); } catch (err) { process.stderr.write(`report-design publish failed: ${redactError(err)}\n`); process.exitCode = 1; }
  });
  reportDesign.command('copy <id>').description('Copy a design as a draft under a new id, as Duplicate does')
    .option('--name <name>', 'name for the copy (default: Copy of <name>)')
    .option('--json', 'emit JSON', false)
    .action(async (id: string, opts: { name?: string; json: boolean }) => {
      try { process.exitCode = await runReportDesignCopy(id, opts); } catch (err) { process.stderr.write(`report-design copy failed: ${redactError(err)}\n`); process.exitCode = 1; }
    });
  reportDesign.command('versions <id>').description('List a design\'s published revisions').option('--json', 'emit JSON', false).action(async (id: string, opts: { json: boolean }) => {
    try { process.exitCode = await runReportDesignVersions(id, opts); } catch (err) { process.stderr.write(`report-design versions failed: ${redactError(err)}\n`); process.exitCode = 1; }
  });

  const reportDef = program.command('report-def').description('Data-driven report definitions');
  reportDef.command('list').description('List report definitions').option('--json', 'emit JSON', false).action(async (opts: { json: boolean }) => {
    try { process.exitCode = await runReportDefList(opts); } catch (err) { process.stderr.write(`report-def list failed: ${redactError(err)}\n`); process.exitCode = 1; }
  });
  reportDef.command('add').description('Add a report to the library, as New report does. Published unless --draft.')
    .requiredOption('--name <name>', 'report name')
    .requiredOption('--design <designId>', 'report design id (report-design list)')
    .requiredOption('--query <queryId>', 'id of the saved query that fills it')
    .requiredOption('--category <categoryId>', 'category id (report-def categories list)')
    .option('--description <text>', 'description shown on the Reports page')
    .option('--draft', 'keep it as a draft', false)
    .option('--json', 'emit JSON', false)
    .action(async (opts: { name: string; design: string; query: string; category: string; description?: string; draft: boolean; json: boolean }) => {
      try { process.exitCode = await runReportDefAdd(opts); } catch (err) { process.stderr.write(`report-def add failed: ${redactError(err)}\n`); process.exitCode = 1; }
    });
  reportDef.command('set-status <id> <status>').description('Publish or unpublish a library report: draft or published')
    .option('--json', 'emit JSON', false)
    .action(async (id: string, status: string, opts: { json: boolean }) => {
      try { process.exitCode = await runReportDefSetStatus(id, status, opts); } catch (err) { process.stderr.write(`report-def set-status failed: ${redactError(err)}\n`); process.exitCode = 1; }
    });
  const reportCategories = reportDef.command('categories').description('The categories the Reports page groups reports by');
  reportCategories.command('list').description('List report categories').option('--json', 'emit JSON', false).action(async (opts: { json: boolean }) => {
    try { process.exitCode = await runReportCategoriesList(opts); } catch (err) { process.stderr.write(`report-def categories list failed: ${redactError(err)}\n`); process.exitCode = 1; }
  });
  reportCategories.command('add <categoryId> <label>').description('Add a report category at the end of the list')
    .option('--json', 'emit JSON', false)
    .action(async (categoryId: string, label: string, opts: { json: boolean }) => {
      try { process.exitCode = await runReportCategoriesAdd(categoryId, label, opts); } catch (err) { process.stderr.write(`report-def categories add failed: ${redactError(err)}\n`); process.exitCode = 1; }
    });
  reportCategories.command('remove <categoryId>').description('Remove a report category no report uses. Refuses without --force.')
    .option('--force', 'remove it', false)
    .option('--json', 'emit JSON', false)
    .action(async (categoryId: string, opts: { force: boolean; json: boolean }) => {
      try { process.exitCode = await runReportCategoriesRemove(categoryId, opts); } catch (err) { process.stderr.write(`report-def categories remove failed: ${redactError(err)}\n`); process.exitCode = 1; }
    });
  reportDef.command('delete <id>').description('Delete a report definition (destructive)').option('--force', 'confirm deletion', false).action(async (id: string, opts: { force: boolean }) => {
    try { process.exitCode = await runReportDefDelete(id, opts); } catch (err) { process.stderr.write(`report-def delete failed: ${redactError(err)}\n`); process.exitCode = 1; }
  });

  program
    .command('ingest <file>')
    .description('Ingest a payload through the pipeline (accept + drain)')
    .option('--source <s>', 'source system identifier', 'cli')
    .option('--converter <id>', 'converter id', 'fhir-bundle')
    .option('--plugin <id>', 'plugin/converter id (alias of --converter)')
    .option('--config <file>', 'plugin config JSON (e.g. tabular column mapping)')
    .option('--json', 'emit JSON', false)
    .action(async (file: string, opts: { source: string; converter: string; plugin?: string; config?: string; json: boolean }) => {
      if (opts.plugin) opts.converter = opts.plugin;
      try {
        process.exitCode = await runIngest(file, opts);
      } catch (err) {
        process.stderr.write(`ingest failed: ${redactError(err)}\n`);
        process.exitCode = 1;
      }
    });

  const pipeline = program.command('pipeline').description('Inspect the ingest pipeline');
  pipeline.command('status').description('Show ingest batches with their state and any interruption').option('--json', 'emit JSON', false).action(async (opts: { json: boolean }) => {
    try { process.exitCode = await runPipelineStatus(opts); } catch (err) { process.stderr.write(`pipeline status failed: ${redactError(err)}\n`); process.exitCode = 1; }
  });
  pipeline.command('retry <batchId>').description('Run a failed ingest batch again').option('--json', 'emit JSON', false).action(async (batchId: string, opts: { json: boolean }) => {
    try { process.exitCode = await runPipelineRetry(batchId, opts); } catch (err) { process.stderr.write(`pipeline retry failed: ${redactError(err)}\n`); process.exitCode = 1; }
  });
  pipeline.command('logs <batchId>').description('Show the status, attempts and last error of one ingest batch').option('--json', 'emit JSON', false).action(async (batchId: string, opts: { json: boolean }) => {
    try { process.exitCode = await runPipelineLogs(batchId, opts); } catch (err) { process.stderr.write(`pipeline logs failed: ${redactError(err)}\n`); process.exitCode = 1; }
  });

  const queue = program.command('queue').description('Inspect the event queue');
  queue.command('status').description('Show how many events wait, run or failed in the event queue').option('--json', 'emit JSON', false).action(async (opts: { json: boolean }) => {
    try { process.exitCode = await runQueueStatus(opts); } catch (err) { process.stderr.write(`queue status failed: ${redactError(err)}\n`); process.exitCode = 1; }
  });

  const provenance = program.command('provenance').description('Provenance tooling');
  provenance.command('audit').description('List stored records that have no source system, plugin or batch recorded').option('--json', 'emit JSON', false).action(async (opts: { json: boolean }) => {
    try { process.exitCode = await runProvenanceAudit(opts); } catch (err) { process.stderr.write(`provenance audit failed: ${redactError(err)}\n`); process.exitCode = 1; }
  });

  const plugin = program.command('plugin').description('Manage WASM ingest plugins');
  plugin
    .command('install <wasm>')
    .description('Install a plugin (.wasm + manifest.json) into blob + registry')
    .option('--manifest <path>', 'manifest path (default: manifest.json next to the wasm)')
    .option('--json', 'emit JSON', false)
    .action(async (wasm: string, opts: { manifest?: string; json: boolean }) => {
      try { process.exitCode = await runPluginInstall(wasm, opts); } catch (err) { process.stderr.write(`plugin install failed: ${redactError(err)}\n`); process.exitCode = 1; }
    });
  plugin
    .command('list').description('List the installed ingest plugins with their versions')
    .option('--json', 'emit JSON', false)
    .action(async (opts: { json: boolean }) => {
      try { process.exitCode = await runPluginList(opts); } catch (err) { process.stderr.write(`plugin list failed: ${redactError(err)}\n`); process.exitCode = 1; }
    });
  plugin
    .command('test <id>').description('Test an installed ingest plugin and report whether it passes')
    .option('--version <v>', 'specific version')
    .option('--json', 'emit JSON', false)
    .action(async (id: string, opts: { version?: string; json: boolean }) => {
      try { process.exitCode = await runPluginTest(id, opts); } catch (err) { process.stderr.write(`plugin test failed: ${redactError(err)}\n`); process.exitCode = 1; }
    });
  plugin
    .command('run <input>')
    .description('Convert a local input file through a plugin (no queue)')
    .requiredOption('--plugin <id>', 'plugin id')
    .option('--version <v>', 'specific version')
    .option('--json', 'emit JSON', false)
    .action(async (input: string, opts: { plugin: string; version?: string; json: boolean }) => {
      try { process.exitCode = await runPluginRun(input, opts); } catch (err) { process.stderr.write(`plugin run failed: ${redactError(err)}\n`); process.exitCode = 1; }
    });
  plugin
    .command('remove <id>')
    .description('Remove a plugin. The whole plugin stops its reads and checks first; refuses without --force when anything runs or would be deleted')
    .option('--version <v>', 'one installed version only (default: the whole plugin)')
    .option('--keep <what>', 'whole plugin only: all, settings or nothing (default all)')
    .option('--force', 'stop running work and delete as --keep says', false)
    .option('--json', 'emit JSON', false)
    .action(async (id: string, opts: { version?: string; keep?: string; force: boolean; json: boolean }) => {
      try {
        process.exitCode = opts.version ? await runPluginVersionRemove(id, opts.version, opts) : await runWholePluginRemove(id, opts);
      } catch (err) { process.stderr.write(`plugin remove failed: ${redactError(err)}\n`); process.exitCode = 1; }
    });
  plugin
    .command('call <plugin> <action>')
    .description("Run one plugin action through the plugin broker, as the plugin's page does. The action's own permission applies")
    .option('--input <json>', 'the action input, as JSON (default {})')
    .option('--json', 'emit JSON', false)
    .action(async (pluginId: string, action: string, opts: { input?: string; json: boolean }) => {
      try { process.exitCode = await runPluginCall(pluginId, action, opts); } catch (err) { process.stderr.write(`plugin call failed: ${redactError(err)}\n`); process.exitCode = 1; }
    });

  const report = program.command('report').description('Domain reports over the analytics DB');
  report.command('list').description('List the reports that can be run, with their ids').option('--json', 'emit JSON', false).action(async (opts: { json: boolean }) => {
    try { process.exitCode = await runReportList(opts); } catch (err) { process.stderr.write(`report list failed: ${redactError(err)}\n`); process.exitCode = 1; }
  });
  report
    .command('run <id>').description('Run one report and print or save its result as JSON, CSV or PDF')
    .option('--param <kv...>', 'parameter as key=value (repeatable)')
    .option('--json', 'emit JSON', false)
    .option('--csv', 'emit CSV', false)
    .option('--format <fmt>', 'json|csv|pdf')
    .option('--out <file>', 'output file (pdf)')
    .option('--lang <code>', 'print language for a PDF (en|fr|pt); the design’s own text when omitted')
    .action(async (id: string, opts: { param?: string[]; json: boolean; csv: boolean; format?: string; out?: string; lang?: string }) => {
      try { process.exitCode = await runReportRun(id, opts); } catch (err) { process.stderr.write(`report run failed: ${redactError(err)}\n`); process.exitCode = 1; }
    });
  report.command('glass-export').description('Export the GLASS-AMR RIS submission file (CSV)')
    .requiredOption('--country <iso3>', 'ISO3 country code').requiredOption('--year <yyyy>', 'reporting year')
    .option('--from <date>', 'window start').option('--to <date>', 'window end').option('--out <file>', 'output CSV file').option('--json', 'emit JSON rows', false)
    .action(async (o: { country: string; year: string; from?: string; to?: string; out?: string; json: boolean }) => { process.exitCode = await runReportGlassExport(o); });

  // Report schedules, as the Reports page's Schedules sheet (schedule hour plan, Task 5).
  const schedules = report.command('schedules').description('Report schedules: when a report runs by itself, and in which timezone');
  const timing = (c: ReturnType<typeof schedules.command>) => c
    .option('--day-of-week <n>', 'weekly: 0 (Sunday) to 6')
    .option('--day-of-month <n>', 'monthly: 1 to 28')
    .option('--hour <h>', 'local hour 0 to 23 (default 6)')
    .option('--timezone <zone>', "zone name such as Africa/Maputo (default this machine's zone)")
    .option('--param <kv...>', 'report parameter as key=value (repeatable)');
  schedules.command('list').description('List report schedules')
    .option('--report <id>', 'only this report').option('--json', 'emit JSON', false)
    .action(async (o: { report?: string; json: boolean }) => {
      try { process.exitCode = await runReportSchedulesList(o); } catch (err) { process.stderr.write(`report schedules list failed: ${redactError(err)}\n`); process.exitCode = 1; }
    });
  timing(schedules.command('add <report-id>').description('Add a schedule to a report; the first run is in the next period')
    .requiredOption('--frequency <f>', 'daily, weekly, monthly or quarterly')
    .requiredOption('--format <fmt>', 'csv, xlsx or pdf'))
    .option('--json', 'emit JSON', false)
    .action(async (reportId: string, o: Parameters<typeof runReportSchedulesAdd>[1]) => {
      try { process.exitCode = await runReportSchedulesAdd(reportId, o); } catch (err) { process.stderr.write(`report schedules add failed: ${redactError(err)}\n`); process.exitCode = 1; }
    });
  timing(schedules.command('change <schedule-id>').description('Change a schedule; a new time or zone sets the next run again')
    .option('--frequency <f>', 'daily, weekly, monthly or quarterly')
    .option('--format <fmt>', 'csv, xlsx or pdf'))
    .option('--enable', 'turn the schedule on').option('--disable', 'turn the schedule off')
    .option('--json', 'emit JSON', false)
    .action(async (id: string, o: Parameters<typeof runReportSchedulesChange>[1]) => {
      try { process.exitCode = await runReportSchedulesChange(id, o); } catch (err) { process.stderr.write(`report schedules change failed: ${redactError(err)}\n`); process.exitCode = 1; }
    });
  schedules.command('remove <schedule-id>').description('Remove a schedule; its past runs stay listed')
    .option('--force', 'required: confirm the removal', false).option('--json', 'emit JSON', false)
    .action(async (id: string, o: { force: boolean; json: boolean }) => {
      try { process.exitCode = await runReportSchedulesRemove(id, o); } catch (err) { process.stderr.write(`report schedules remove failed: ${redactError(err)}\n`); process.exitCode = 1; }
    });
  schedules.command('run <schedule-id>').description('Run a schedule now and wait for its result')
    .option('--json', 'emit JSON', false)
    .action(async (id: string, o: { json: boolean }) => {
      try { process.exitCode = await runReportSchedulesRun(id, o); } catch (err) { process.stderr.write(`report schedules run failed: ${redactError(err)}\n`); process.exitCode = 1; }
    });

  const audit = program.command('audit').description('Append-only audit log');
  audit
    .command('list').description('List audit log entries, filtered by actor or entity type')
    .option('--actor <id>', 'filter by actor id')
    .option('--entity <t>', 'filter by entity type')
    .option('--entity-type <t>', 'filter by entity type')
    .option('--entity-id <id>', 'filter by entity id')
    .option('--action <a>', 'filter by action')
    .option('--from <iso>', 'occurred at or after (ISO)')
    .option('--to <iso>', 'occurred at or before (ISO)')
    .option('--where <rule...>', 'filter as column:operator:value (repeatable)')
    .option('--sort <column...>', 'sort by column; prefix with - for descending (repeatable)')
    .option('--limit <n>', 'entries to list, 1 to 1000 (default: 100)')
    .option('--offset <n>', 'entries to skip (default: 0)')
    .option('--json', 'emit JSON', false)
    .action(async (opts: { actor?: string; entity?: string; entityType?: string; entityId?: string; action?: string; from?: string; to?: string; where?: string[]; sort?: string[]; limit?: string; offset?: string; json: boolean }) => {
      try { process.exitCode = await runAuditList(opts); } catch (err) { process.stderr.write(`audit list failed: ${redactError(err)}\n`); process.exitCode = 1; }
    });

  const users = program.command('users').description('Local user management');
  users.command('list').description('List the local user accounts with their roles').option('--json', 'emit JSON', false).action(async (opts: { json: boolean }) => {
    try { process.exitCode = await runUsersList(opts); } catch (err) { process.stderr.write(`users list failed: ${redactError(err)}\n`); process.exitCode = 1; }
  });
  users
    .command('scope <subject>')
    .description('Show or set a user\'s data limit: dashboards count only rows from the listed facilities, districts and regions of the register (setting a limit refuses without --force)')
    .option('--all', 'no limit: the user sees everything', false)
    .option('--facility <ids>', 'register facility ids, comma separated')
    .option('--district <pairs>', 'districts as Region/District, comma separated')
    .option('--region <regions>', 'regions, comma separated')
    .option('--none', 'limited with nothing listed: the user sees no dashboard numbers', false)
    .option('--force', 'confirm the limit takes permissions away from this user', false)
    .option('--json', 'emit JSON', false)
    .action(async (subject: string, opts: UsersScopeOpts) => {
      try { process.exitCode = await runUsersScope(subject, opts); }
      catch (err) { process.stderr.write(`users scope failed: ${redactError(err)}\n`); process.exitCode = 1; }
    });

  const user = program.command('user').description('Local user management (decoupled from the IdP)');
  user.command('list').description('List all user accounts with their usernames and roles').option('--json', 'emit JSON', false).action(async (opts: { json: boolean }) => {
    try { process.exitCode = await runUserList(opts); } catch (err) { process.stderr.write(`user list failed: ${redactError(err)}\n`); process.exitCode = 1; }
  });
  user.command('directory-list').description('List one identity directory page, with local fallback')
    .option('--offset <n>', 'zero-based offset', '0')
    .option('--limit <n>', 'page size, 1 to 100', '25')
    .option('--search <text>', 'provider username, name or email search')
    .option('--enabled <boolean>', 'true or false')
    .option('--json', 'emit page JSON', false)
    .action(async (opts: { offset: string; limit: string; search?: string; enabled?: string; json: boolean }) => {
      try { process.exitCode = await runUserDirectoryList(opts); } catch (err) { process.stderr.write(`user directory-list failed: ${redactError(err)}\n`); process.exitCode = 1; }
    });
  user.command('show <id>').description('Show one user account, by its user ID or identity provider ID').option('--json', 'emit JSON', false).action(async (id: string, opts: { json: boolean }) => {
    try { process.exitCode = await runUserShow(id, opts); } catch (err) { process.stderr.write(`user show failed: ${redactError(err)}\n`); process.exitCode = 1; }
  });
  user
    .command('create').description('Create a user account with a username and optional roles, and print its temporary password once')
    .requiredOption('--username <u>', 'username (unique)')
    .option('--name <n>', 'display name')
    .option('--email <e>', 'email')
    .option('--role <r...>', 'role (repeatable)')
    .option('--no-password', 'make the account with no password, so it cannot sign in to Studio (for an account that uses access keys)')
    .option('--json', 'emit JSON', false)
    .action(async (opts: { username: string; name?: string; email?: string; role?: string[]; password: boolean; json: boolean }) => {
      try { process.exitCode = await runUserCreate(opts); } catch (err) { process.stderr.write(`user create failed: ${redactError(err)}\n`); process.exitCode = 1; }
    });
  const userKey = user.command('key').description("A user's access keys, which let a program act as that user");
  userKey.command('list <username>').description('List the user\'s access keys. A key itself is never shown again.')
    .option('--json', 'emit JSON', false)
    .action(async (username: string, opts: { json: boolean }) => {
      try { process.exitCode = await runUserKeyList(username, opts); } catch (err) { process.stderr.write(`user key list failed: ${redactError(err)}\n`); process.exitCode = 1; }
    });
  userKey.command('create <username>').description('Make an access key and print it once, alone on standard output')
    .requiredOption('--name <name>', 'a name for the key, such as the program that uses it')
    .option('--expires <date>', 'expiry: an ISO date-time ending in Z or an offset, or a bare YYYY-MM-DD, which means the end of that day in UTC')
    .option('--json', 'emit { key, record } as JSON', false)
    .action(async (username: string, opts: { name: string; expires?: string; json: boolean }) => {
      try { process.exitCode = await runUserKeyCreate(username, opts); } catch (err) { process.stderr.write(`user key create failed: ${redactError(err)}\n`); process.exitCode = 1; }
    });
  userKey.command('revoke <username> <keyId>').description('Revoke an access key (refuses without --force)')
    .option('--force', 'confirm any program using the key loses access', false)
    .action(async (username: string, keyId: string, opts: { force: boolean }) => {
      try { process.exitCode = await runUserKeyRevoke(username, keyId, opts); } catch (err) { process.stderr.write(`user key revoke failed: ${redactError(err)}\n`); process.exitCode = 1; }
    });
  user.command('reset-password <username>')
    .description('Set a temporary password and end the user\'s sessions (local sign-in only; refuses without --force)')
    .option('--force', 'confirm the user\'s sessions will end', false)
    .option('--json', 'emit JSON', false)
    .action(async (username: string, opts: { json: boolean; force: boolean }) => {
      try { process.exitCode = await runUserResetPassword(username, opts); } catch (err) { process.stderr.write(`user reset-password failed: ${redactError(err)}\n`); process.exitCode = 1; }
    });
  user.command('end-sessions <username>')
    .description('Sign the user out everywhere (local sign-in only)')
    .option('--json', 'emit JSON', false)
    .action(async (username: string, opts: { json: boolean }) => {
      try { process.exitCode = await runUserEndSessions(username, opts); } catch (err) { process.stderr.write(`user end-sessions failed: ${redactError(err)}\n`); process.exitCode = 1; }
    });
  user.command('set-role <id> <roles...>')
    .description('Replace every role the user has (refuses without --force). <id> is the user ID or the identity provider ID')
    .option('--force', 'confirm the user\'s current roles are replaced', false)
    .option('--json', 'emit JSON', false)
    .action(async (id: string, roles: string[], opts: { json: boolean; force: boolean }) => {
    try { process.exitCode = await runUserSetRole(id, roles, opts); } catch (err) { process.stderr.write(`user set-role failed: ${redactError(err)}\n`); process.exitCode = 1; }
  });
  user.command('activate <id>').description('Restore a disabled user account. To reactivate it and enable sign-in, use its local ID from user list.').option('--json', 'emit JSON', false).action(async (id: string, opts: { json: boolean }) => {
    try { process.exitCode = await runUserSetStatus(id, 'active', opts); } catch (err) { process.stderr.write(`user activate failed: ${redactError(err)}\n`); process.exitCode = 1; }
  });
  const userPrefs = user.command('preferences').description("A user's studio preferences: theme, sidebarCollapsed, startPage, language, layout (a layout id, or full)");
  userPrefs.command('show <id>').description('Show the saved Studio preferences of one user').option('--json', 'emit JSON', false).action(async (id: string, opts: { json: boolean }) => {
    try { process.exitCode = await runUserPreferencesShow(id, opts); } catch (err) { process.stderr.write(`user preferences show failed: ${redactError(err)}\n`); process.exitCode = 1; }
  });
  userPrefs.command('set <id> <key> <value>').description('Set one preference; the value "none" clears it').option('--json', 'emit JSON', false)
    .action(async (id: string, key: string, value: string, opts: { json: boolean }) => {
      try { process.exitCode = await runUserPreferencesSet(id, key, value, opts); } catch (err) { process.stderr.write(`user preferences set failed: ${redactError(err)}\n`); process.exitCode = 1; }
    });
  user.command('deactivate <id>').description('Disable sign-in for a user account. Use its local ID from user list. The account stays in the list.').option('--json', 'emit JSON', false).action(async (id: string, opts: { json: boolean }) => {
    try { process.exitCode = await runUserSetStatus(id, 'disabled', opts); } catch (err) { process.stderr.write(`user deactivate failed: ${redactError(err)}\n`); process.exitCode = 1; }
  });
  user.command('assign-role <subject> <slug>').description('Assign a capability role to a user').option('--json', 'emit JSON', false)
    .action(async (subject: string, slug: string, opts: { json: boolean }) => {
      try { process.exitCode = await runUserAssignRole(subject, slug, opts); } catch (err) { process.stderr.write(`user assign-role failed: ${redactError(err)}\n`); process.exitCode = 1; }
    });
  user.command('unassign-role <subject> <slug>').description('Remove a capability role from a user').option('--json', 'emit JSON', false)
    .action(async (subject: string, slug: string, opts: { json: boolean }) => {
      try { process.exitCode = await runUserUnassignRole(subject, slug, opts); } catch (err) { process.stderr.write(`user unassign-role failed: ${redactError(err)}\n`); process.exitCode = 1; }
    });

  program
    .command('export')
    .description('Export the complete dataset: canonical FHIR (NDJSON + Bundle) + flat-table CSV + manifest')
    .option('--out <dir>', 'output directory', 'openldr-export')
    .option('--json', 'emit the manifest as JSON', false)
    .action(async (opts: { out: string; json: boolean }) => {
      try {
        process.exitCode = await runExport(opts);
      } catch (err) {
        process.stderr.write(`export failed: ${redactError(err)}\n`);
        process.exitCode = 1;
      }
    });

  const layouts = program.command('layouts').description('Studio layouts: which sidebar pages show and the first page, with a default per role');
  layouts.command('list').description('List layouts and the roles that use each as their default').option('--json', 'emit JSON', false)
    .action(async (opts: { json: boolean }) => {
      try { process.exitCode = await runLayoutsList(opts); } catch (err) { process.stderr.write(`layouts list failed: ${redactError(err)}\n`); process.exitCode = 1; }
    });
  layouts.command('set <name>').description('Create a layout, or replace the one with this name')
    .requiredOption('--pages <paths>', 'sidebar pages to show, comma separated (for example /forms,/patients)')
    .option('--start-page <path>', 'the page that opens first; none clears it')
    .option('--roles <slugs>', 'roles that use this layout as their default, comma separated')
    .option('--json', 'emit JSON', false)
    .action(async (name: string, opts: { pages: string; startPage?: string; roles?: string; json: boolean }) => {
      try { process.exitCode = await runLayoutsSet(name, opts); } catch (err) { process.stderr.write(`layouts set failed: ${redactError(err)}\n`); process.exitCode = 1; }
    });
  layouts.command('delete <name>').description('Delete a layout for everyone').option('--force', 'confirm the delete', false)
    .action(async (name: string, opts: { force: boolean }) => {
      try { process.exitCode = await runLayoutsDelete(name, opts); } catch (err) { process.stderr.write(`layouts delete failed: ${redactError(err)}\n`); process.exitCode = 1; }
    });

  const market = program.command('market').description('Plugin/artifact marketplace');
  const registry = market.command('registry').description('The marketplace sources, as Studio\'s Marketplace settings manage them');
  registry.command('list').description('List the marketplace registries: id, name, kind, location, on or off').option('--json', 'emit JSON', false)
    .action(async (opts: { json: boolean }) => {
      try { process.exitCode = await runMarketRegistryList(opts); } catch (err) { process.stderr.write(`market registry list failed: ${redactError(err)}\n`); process.exitCode = 1; }
    });
  registry.command('add').description('Add a marketplace registry. A relative local location is read from the server\'s MARKETPLACE_LOCAL_REGISTRY_ROOT')
    .requiredOption('--name <name>', 'the name shown in Studio')
    .requiredOption('--kind <kind>', 'local (a folder on the server) or http (a web address)')
    .requiredOption('--location <location>', 'the folder on the server or the web address')
    .option('--disabled', 'add it switched off', false)
    .option('--json', 'emit JSON', false)
    .action(async (opts: { name: string; kind: string; location: string; disabled: boolean; json: boolean }) => {
      try { process.exitCode = await runMarketRegistryAdd(opts); } catch (err) { process.stderr.write(`market registry add failed: ${redactError(err)}\n`); process.exitCode = 1; }
    });
  registry.command('set <id>').description('Change a marketplace registry. Only the options given change')
    .option('--name <name>', 'the name shown in Studio')
    .option('--kind <kind>', 'local or http')
    .option('--location <location>', 'the folder on the server or the web address')
    .option('--enabled <true|false>', 'switch it on or off')
    .option('--json', 'emit JSON', false)
    .action(async (id: string, opts: { name?: string; kind?: string; location?: string; enabled?: string; json: boolean }) => {
      try { process.exitCode = await runMarketRegistrySet(id, opts); } catch (err) { process.stderr.write(`market registry set failed: ${redactError(err)}\n`); process.exitCode = 1; }
    });
  market
    .command('verify <dir>')
    .description('Verify a bundle directory (manifest + wasm + publisher.pub)')
    .option('--json', 'emit JSON', false)
    .action(async (dir: string, opts: { json: boolean }) => {
      try { process.exitCode = await runMarketVerify(dir, opts); } catch (err) { process.stderr.write(`market verify failed: ${String(err)}\n`); process.exitCode = 1; }
    });
  market
    .command('install <dir>')
    .description('Install a bundle (plugin, form template or content pack) from a directory')
    .option('--approve', 'approve the capability grant', false)
    .option('--approved-by <actor>', 'actor granting approval (default: cli)')
    .option('--dry-run', 'check the bundle and list its steps without writing', false)
    .option('--force', 'install a content pack that is already installed', false)
    .option('--json', 'emit JSON', false)
    .action(async (dir: string, opts: { approve: boolean; approvedBy?: string; dryRun: boolean; force: boolean; json: boolean }) => {
      try { process.exitCode = await runMarketInstall(dir, opts); } catch (err) { process.stderr.write(`market install failed: ${String(err)}\n`); process.exitCode = 1; }
    });
  market
    .command('update <dir>')
    .description('Update a bundle from a directory. A content pack installs only when the bundle is newer than the installed version')
    .option('--approve', 'approve the capability grant', false)
    .option('--approved-by <actor>', 'actor granting approval (default: cli)')
    .option('--dry-run', 'check the bundle and list its steps without writing', false)
    .option('--force', 'install a content pack even when the bundle is not newer, or is not installed yet', false)
    .option('--json', 'emit JSON', false)
    .action(async (dir: string, opts: { approve: boolean; approvedBy?: string; dryRun: boolean; force: boolean; json: boolean }) => {
      try { process.exitCode = await runMarketUpdate(dir, opts); } catch (err) { process.stderr.write(`market update failed: ${String(err)}\n`); process.exitCode = 1; }
    });
  market
    .command('browse')
    .description('List the bundles in the enabled marketplace registries, and which need a newer CE')
    .option('--json', 'emit JSON', false)
    .action(async (opts: { json: boolean }) => {
      try { process.exitCode = await runMarketBrowse(opts); } catch (err) { process.stderr.write(`market browse failed: ${String(err)}\n`); process.exitCode = 1; }
    });
  market
    .command('add <spec>')
    .description('Install a bundle from an enabled registry by id: <id> or <id>@<version>')
    .option('--registry <name>', 'the registry to take it from, when more than one has it')
    .option('--approve', 'approve the capability grant', false)
    .option('--approved-by <actor>', 'actor granting approval (default: cli)')
    .option('--dry-run', 'check the bundle and list its steps without writing', false)
    .option('--force', 'install a content pack that is already installed', false)
    .option('--json', 'emit JSON', false)
    .action(async (spec: string, opts: { registry?: string; approve: boolean; approvedBy?: string; dryRun: boolean; force: boolean; json: boolean }) => {
      try { process.exitCode = await runMarketAdd(spec, opts); } catch (err) { process.stderr.write(`market add failed: ${String(err)}\n`); process.exitCode = 1; }
    });
  market
    .command('list')
    .description('List installed marketplace plugins and content packs')
    .option('--json', 'emit JSON', false)
    .action(async (opts: { json: boolean }) => {
      try { process.exitCode = await runMarketList(opts); } catch (err) { process.stderr.write(`market list failed: ${String(err)}\n`); process.exitCode = 1; }
    });
  market
    .command('rollback <id> <version>')
    .description('Activate a previously installed version of a plugin')
    .option('--json', 'emit JSON', false)
    .action(async (id: string, version: string, opts: { json: boolean }) => {
      try { process.exitCode = await runMarketRollback(id, version, opts); } catch (err) { process.stderr.write(`market rollback failed: ${String(err)}\n`); process.exitCode = 1; }
    });
  market
    .command('enable <id>')
    .description('Enable a plugin')
    .option('--json', 'emit JSON', false)
    .action(async (id: string, opts: { json: boolean }) => {
      try { process.exitCode = await runMarketEnable(id, opts); } catch (err) { process.stderr.write(`market enable failed: ${String(err)}\n`); process.exitCode = 1; }
    });
  market
    .command('disable <id>')
    .description('Disable a plugin (hidden from load)')
    .option('--json', 'emit JSON', false)
    .action(async (id: string, opts: { json: boolean }) => {
      try { process.exitCode = await runMarketDisable(id, opts); } catch (err) { process.stderr.write(`market disable failed: ${String(err)}\n`); process.exitCode = 1; }
    });
  market
    .command('sites <id> [site] [state]')
    .description('Show a plugin\'s dashboard card and side panel, or switch one on or off (site: widget|panel, state: on|off)')
    .option('--json', 'emit JSON', false)
    .action(async (id: string, site: string | undefined, state: string | undefined, opts: { json: boolean }) => {
      try { process.exitCode = await runMarketSites(id, site, state, opts); } catch (err) { process.stderr.write(`market sites failed: ${redactError(err)}\n`); process.exitCode = 1; }
    });
  market
    .command('remove <id> [version]')
    .description('Remove a plugin (one version, or the whole plugin, which stops its reads and checks first) or a content pack (its roles and layouts; its forms stay)')
    .option('--keep <what>', 'whole plugin only: all, settings or nothing (default all)')
    .option('--force', 'stop running work and delete as --keep says, or remove the content pack', false)
    .option('--json', 'emit JSON', false)
    .action(async (id: string, version: string | undefined, opts: { keep?: string; force: boolean; json: boolean }) => {
      try {
        process.exitCode = await runMarketRemoveCommand(id, version, opts);
      } catch (err) { process.stderr.write(`market remove failed: ${String(err)}\n`); process.exitCode = 1; }
    });

  const artifact = program.command('artifact').description('Author marketplace artifacts (scaffold/build/sign/publish)');
  artifact.command('keygen').description('Make a publisher key pair for signing artifacts').requiredOption('--out <dir>', 'output directory for the keypair').option('--force', 'overwrite an existing key', false).option('--json', 'emit JSON', false)
    .action(async (o: { out: string; force: boolean; json: boolean }) => { process.exitCode = await runArtifactKeygen(o); });
  artifact.command('new <type> <name>').description('Scaffold a new project folder for a plugin, form or report').option('--out <dir>', 'parent directory', '.').option('--publisher-id <id>').option('--sdk-path <p>').option('--sdk-git <url>').option('--json', 'emit JSON', false)
    .action(async (type: string, name: string, o: { out?: string; publisherId?: string; sdkPath?: string; sdkGit?: string; json: boolean }) => { process.exitCode = await runArtifactNew(type, name, o); });
  artifact.command('build <dir>').description('Build an artifact project folder').option('--json', 'emit JSON', false).action(async (dir: string, o: { json: boolean }) => { process.exitCode = await runArtifactBuild(dir, o); });
  artifact.command('pack <dir>').description('Sign a built artifact into a bundle folder; run artifact build first').requiredOption('--key <priv>', 'publisher private key').option('--out <dir>', 'bundle output dir').option('--json', 'emit JSON', false)
    .action(async (dir: string, o: { key: string; out?: string; json: boolean }) => { process.exitCode = await runArtifactPack(dir, o); });
  artifact.command('sign <dir>').description('Sign an artifact folder in place with a publisher key').requiredOption('--key <priv>').option('--json', 'emit JSON', false).action(async (dir: string, o: { key: string; json: boolean }) => { process.exitCode = await runArtifactSign(dir, o); });
  artifact.command('test <dir>').description('Run an artifact against a sample file and show the result').requiredOption('--sample <file>').option('--json', 'emit JSON', false).action(async (dir: string, o: { sample: string; json: boolean }) => { process.exitCode = await runArtifactTest(dir, o); });
  artifact.command('publish <bundleDir>').description('Copy a signed bundle into a registry folder, and install it when asked').requiredOption('--to <registryDir>').option('--install', 'also install into the running CE', false).option('--approve', 'approve requested capabilities on install', false).option('--approved-by <actor>').option('--json', 'emit JSON', false)
    .action(async (bundleDir: string, o: { to: string; install: boolean; approve: boolean; approvedBy?: string; json: boolean }) => { process.exitCode = await runArtifactPublish(bundleDir, o); });

  // Reads only this tree and the command table. Needs no server and no database settings.
  program.command('commands')
    .description('List every command and how it runs: through the app, recovery, or on this machine')
    .option('--json', 'emit JSON', false)
    .action((opts: { json: boolean }) => { process.exitCode = runCommandsList(program, opts); });

  // An MCP server over stdio for an AI client on this machine (docs/superpowers/specs/2026-12-07-openldr-mcp-design.md).
  // Loaded only when run: laptop.ts imports this file.
  program.command('mcp')
    .description('Run an MCP server over standard input and output, so an AI client can find and run openldr commands')
    .action(async () => { const { startLaptopMcp } = await import('./mcp/laptop'); await startLaptopMcp({ list: listCommands(program) }); });

  // Sign a person in from this terminal (spec section 6.2). They talk to the server's sign-in
  // routes and never to a database. There is no --password option: other users can read command lines.
  program.command('login')
    .description('Sign in to the OpenLDR server and keep the session for later commands')
    .option('--username <name>', 'the account to sign in as (asked for when absent)')
    .option('--password-stdin', 'read the password from standard input, one line', false)
    // The Docker wrapper's plumbing (client/session-file.ts): print the session, keep no file. It is
    // hidden from help, and no user doc names it.
    .addOption(new Option('--session-out').hideHelp().default(false))
    .action(async (o: { username?: string; passwordStdin: boolean; sessionOut: boolean }) => {
      process.exitCode = await runLogin({
        url: sessionServerUrl(program), username: o.username, passwordStdin: o.passwordStdin, sessionOut: o.sessionOut,
      }, loginIo());
    });
  program.command('logout')
    .description('End the session on the server and remove it from this machine')
    .action(async () => { process.exitCode = await runLogout({ url: sessionServerUrl(program) }, loginIo()); });
  program.command('whoami')
    .description('Show the account, its roles, and how this machine signs in to the server')
    .option('--json', 'emit JSON', false)
    .action(async (o: { json: boolean }) => { process.exitCode = await runWhoami({ url: sessionServerUrl(program), json: o.json }, loginIo()); });

  // Served mode only: refuse, before any action, a command the server did not check. Does nothing
  // when the server did not start this process.
  program.hook('preAction', (_root, actionCommand) => guardServed(program, actionCommand));
  program.hook('preAction', () => setActorOverride(program.opts().actor as string | undefined));

  return program;
}

/** Ends the client program's parse after the hook sent or refused a command. process.exitCode holds
 *  the result. The client program's parseAsync catches it, so it never reaches a caller. */
class SentThroughApp extends Error {
  constructor() {
    super('The command was sent through the app.');
    this.name = 'SentThroughApp';
  }
}

export interface ClientIo {
  out: NodeJS.WritableStream;
  err: NodeJS.WritableStream;
  signals: NodeJS.EventEmitter;
  env: NodeJS.ProcessEnv;
}

/** The caller's words after the program name, as commander picks them (the 'node' and 'user' forms
 *  only). Null for any other form. */
function userArgsOf(argv: readonly string[] | undefined, parseOptions: ParseOptions | undefined): string[] | null {
  const from = parseOptions?.from;
  if (from === 'user') return argv ? [...argv] : null;
  if (from !== undefined && from !== 'node') return null;
  if (argv) return argv.slice(2);
  if (process.versions.electron || process.execArgv.some((a) => ['-e', '--eval', '-p', '--print'].includes(a))) return null;
  return process.argv.slice(2);
}

/** Parses a whole line with a fresh program, runs no action and prints nothing. Null when commander
 *  refuses the line. */
async function parseWithoutRunning(path: string, argv: string[]): Promise<{ args: string[]; opts: Record<string, unknown> } | null> {
  const fresh = buildProgram();
  let leaf: Command | undefined;
  const quiet = (c: Command): void => {
    c.exitOverride();
    c.configureOutput({ writeOut: () => {}, writeErr: () => {}, outputError: () => {} });
    if (c.parent && c.commands.length === 0 && commandPath(c) === path) leaf = c;
    c.commands.forEach(quiet);
  };
  quiet(fresh);
  const found = leaf;
  if (!found) return null;
  let got: { args: string[]; opts: Record<string, unknown> } | null = null;
  found.action(() => { got = { args: [...found.args], opts: { ...found.opts() } }; });
  try {
    await fresh.parseAsync(argv, { from: 'user' });
  } catch {
    return null;
  }
  return got;
}

/** What a recovery command prints when this machine has no database settings (spec section 6.7). */
export const NEEDS_DATABASE = 'This command works on the database itself. Run it on the machine that runs OpenLDR.';

/**
 * True when INTERNAL_DATABASE_URL is set once the config file has been looked for, the way a
 * command's own loadConfig() looks for it. A mistake in any other setting is left for the command
 * to report, with today's message.
 */
function hasDatabaseSettings(env: NodeJS.ProcessEnv): boolean {
  try {
    loadConfig(env);
  } catch {
    // The command reads the config again and says what is wrong.
  }
  return Boolean(env.INTERNAL_DATABASE_URL?.trim());
}

/**
 * The table kind of the command these words name (the caller's words after the program name).
 * Parsed with a fresh program that runs no action and prints nothing. Null when the words ask for
 * help, name no command in the table, or do not parse. The standalone launcher uses it to decide,
 * before it builds any environment, whether this call gets the database settings.
 *
 * The program's own preAction hooks still run: guardServed does nothing outside served mode, and
 * setActorOverride records the same --actor the real run records next.
 */
export async function commandKindOf(words: readonly string[]): Promise<CommandKind | null> {
  const fresh = buildProgram();
  // The client program's root option, so a line that uses it parses here too.
  fresh.option('--server-url <address>', 'the OpenLDR server to send commands to');
  const found: { path?: string } = {};
  const quiet = (c: Command): void => {
    c.exitOverride();
    c.configureOutput({ writeOut: () => {}, writeErr: () => {}, outputError: () => {} });
    if (c.parent && c.commands.length === 0) c.action(() => { found.path = commandPath(c); });
    c.commands.forEach(quiet);
  };
  quiet(fresh);
  try {
    await fresh.parseAsync([...words], { from: 'user' });
  } catch {
    return null;
  }
  const path = found.path;
  return path !== undefined && Object.hasOwn(COMMAND_META, path) ? COMMAND_META[path]!.kind : null;
}

/**
 * The program the `openldr` entry runs outside served mode. It is buildProgram() plus the root
 * option --server-url and a preAction hook that sends each `app` command through the running app
 * instead of running it here, always. Only a `local` command, a `recovery` command, and an `app`
 * command whose table entry says this call is local run here. A recovery command with no database
 * settings stops with NEEDS_DATABASE. No flag, setting or variable changes this (spec section 3).
 *
 * Call parseAsync with the 'node' argv form (index.ts) or { from: 'user' }. The words sent are taken
 * from the argv that was parsed, not read again from process.argv.
 */
export function buildClientProgram(io: Partial<ClientIo> = {}): Command {
  const out = io.out ?? process.stdout;
  const err = io.err ?? process.stderr;
  const signals = io.signals ?? process;
  const env = io.env ?? process.env;
  const program = buildProgram();
  program.option('--server-url <address>', 'the OpenLDR server to send commands to (default: OPENLDR_URL, then http://127.0.0.1:3000)');

  // Keeps the words commander parses, so the hook can send exactly those. A command the hook sent
  // or refused ends the parse with SentThroughApp; it is caught here, so parseAsync resolves with
  // process.exitCode set and no caller needs to know the error exists.
  let userArgs: string[] | null = null;
  const parseAsync = program.parseAsync.bind(program);
  program.parseAsync = (async (argv?: readonly string[], parseOptions?: ParseOptions) => {
    userArgs = userArgsOf(argv, parseOptions);
    try {
      return await parseAsync(argv, parseOptions);
    } catch (e) {
      if (e instanceof SentThroughApp) return program;
      throw e;
    }
  }) as Command['parseAsync'];
  // The hook is async, so a sync parse would not wait for it.
  program.parse = (() => {
    throw new Error('The openldr client program must be run with parseAsync, not parse.');
  }) as Command['parse'];

  const send = async (cmd: Command, path: string): Promise<number> => {
    const fail = (message: string): number => { err.write(`${message}\n`); return 1; };
    const meta = COMMAND_META[path]!;
    const args = [...cmd.args];
    const opts = { ...cmd.opts() };
    const why = meta.refuse?.(args, opts) ?? null;
    if (why) return fail(why);
    if (program.getOptionValueSource('actor') === 'cli') {
      return fail('--actor cannot be used through the app. The signed-in account is recorded.');
    }
    // Refused here, before anything is uploaded or started. The child refuses it too, for a
    // hand-made request.
    for (const flag of NAME_OPTIONS) {
      const option = cmd.options.find((o) => o.long === flag);
      if (option && cmd.getOptionValue(option.attributeName()) !== undefined) return fail(nameRefusalText(flag));
    }
    const tokens = userArgs ? wordsAfterPath(program, path, userArgs) : null;
    if (!tokens) return fail(NOT_PREPARED);
    let url: string;
    let credential;
    try {
      url = serverUrl({ url: program.opts().serverUrl as string | undefined, env });
      assertSafeUrl(url, env);
      credential = await findCredential(env, url);
    } catch (e) {
      if (e instanceof PlainHttpError || e instanceof CredentialError) return fail(e.message);
      throw e;
    }
    return runThroughApp({
      path, tokens, meta, command: cmd, parsedArgs: args, parsedOpts: opts,
      reparse: (argv) => parseWithoutRunning(path, argv),
      url, credential, env, out, err, signals,
    });
  };

  program.hook('preAction', async (_root, cmd) => {
    const path = commandPath(cmd);
    const meta = Object.hasOwn(COMMAND_META, path) ? COMMAND_META[path] : undefined;
    if (!meta) {
      // Fail closed: a command the table does not know is never run here unchecked.
      err.write(`${path} has no entry in the command table, so it cannot run.\n`);
      process.exitCode = 1;
      throw new SentThroughApp();
    }
    if (meta.kind === 'recovery') {
      if (hasDatabaseSettings(env)) return;
      err.write(`${NEEDS_DATABASE}\n`);
      process.exitCode = 1;
      throw new SentThroughApp();
    }
    if (meta.kind !== 'app') return;
    if (meta.localWhen?.([...cmd.args], cmd.opts())) return;
    process.exitCode = await send(cmd, path);
    throw new SentThroughApp();
  });

  return program;
}
import { runConnectorInspect, runConnectorUpdate, runConnectorDiagnose, runConnectorList, runConnectorAdd, runConnectorTest, runConnectorRemove } from './connectors';
import { runDoctor } from './doctor';
import {
  runImportAllow, runImportAllowed, runImportFailures, runImportResume, runImportRevoke, runImportStart, runImportStatus, runImportStop,
} from './import';
import { runImportCheckChoices, runImportCheckCodes, runImportCheckCorrect, runImportCheckHeld, runImportCheckRecheck, runImportCheckStart, runImportCheckStatus, runImportCheckStop } from './import-check';
import { runImportCopyDelete, runImportCopyStart, runImportCopyStatus, runImportCopyStop } from './import-copy';
