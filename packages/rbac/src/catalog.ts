export interface CapabilityMeta {
  key: string;
  group: string;
  label: string;
  description: string;
}
export interface CapabilityGroup {
  key: string;
  label: string;
  capabilities: CapabilityMeta[];
}

// One row per capability. `group` matches a CAPABILITY_GROUPS key. Order within a
// group is the display order in the builder grid. Keep keys stable — they are
// persisted in role_capabilities and referenced by requireCapability(...).
const RAW: Omit<CapabilityMeta, never>[] = [
  // Dashboards
  { key: 'dashboards.view', group: 'dashboards', label: 'View dashboards', description: 'Open the Dashboards workspace and see activity widgets.' },
  { key: 'dashboards.create', group: 'dashboards', label: 'Create dashboards', description: 'Add new dashboards.' },
  { key: 'dashboards.edit', group: 'dashboards', label: 'Edit dashboards', description: 'Modify dashboard layout and widgets.' },
  { key: 'dashboards.delete', group: 'dashboards', label: 'Delete dashboards', description: 'Remove dashboards.' },
  // Reports
  { key: 'reports.view_issued', group: 'reports', label: 'View issued clinical reports', description: 'Open the signed results of an individual issued report.' },
  { key: 'reports.view', group: 'reports', label: 'View reports', description: 'Open the Reports workspace and see report definitions.' },
  { key: 'reports.run', group: 'reports', label: 'Run reports', description: 'Execute and preview reports.' },
  { key: 'reports.export', group: 'reports', label: 'Export reports', description: 'Download report output (PDF/data).' },
  { key: 'reports.edit_templates', group: 'reports', label: 'Edit report templates', description: 'Create and edit report definitions, categories, and designs.' },
  // Forms
  { key: 'forms.view', group: 'forms', label: 'Use forms', description: 'Open forms and read their definitions.' },
  { key: 'forms.submit', group: 'forms', label: 'Submit forms', description: 'Capture data by hand: submitting a form WRITES clinical records to the FHIR store and the read model.' },
  { key: 'forms.edit', group: 'forms', label: 'Edit forms', description: 'Create and modify form definitions; export form bundles.' },
  { key: 'forms.publish', group: 'forms', label: 'Publish forms', description: 'Publish new form versions.' },
  { key: 'forms.void_entries', group: 'forms', label: 'Mark entries as entered in error', description: 'Withdraw a saved form entry. The entry stays on record, marked as entered in error.' },
  // Workflows
  { key: 'workflows.view', group: 'workflows', label: 'View workflows', description: 'Open the Workflows workspace and see definitions and runs.' },
  { key: 'workflows.edit', group: 'workflows', label: 'Edit workflows', description: 'Create and modify workflow definitions.' },
  { key: 'workflows.run', group: 'workflows', label: 'Run workflows', description: 'Trigger workflow executions.' },
  { key: 'workflows.manage_secrets', group: 'workflows', label: 'Manage workflow secrets', description: 'View and set encrypted workflow secrets.' },
  // Query
  { key: 'query.run', group: 'query', label: 'Use query workbench', description: 'Run ad-hoc SQL queries against analytics data.' },
  { key: 'query.manage', group: 'query', label: 'Manage saved queries', description: 'Edit, rename, move and delete any saved query, manage query groups, and replace queries on import. Also rebuild or delete the datasets a pack installed.' },
  // Users
  { key: 'users.view', group: 'users', label: 'View users', description: 'Open the Users workspace and see accounts.' },
  { key: 'users.manage', group: 'users', label: 'Manage users', description: 'Create, edit, enable, and disable user accounts.' },
  { key: 'users.reset_password', group: 'users', label: 'Reset passwords', description: "Reset a user's password or send a reset email." },
  { key: 'users.force_logout', group: 'users', label: 'Force logout', description: 'End all of a user’s active sessions.' },
  // Facilities
  { key: 'facilities.view', group: 'facilities', label: 'View facilities', description: 'Open the Facilities workspace and see the facility register.' },
  { key: 'facilities.manage', group: 'facilities', label: 'Manage facilities', description: 'Create, edit and remove facility records.' },
  // Patients
  { key: 'patients.view', group: 'patients', label: 'View patient index', description: 'Open the Patient Index. Names and identifiers are masked, and search matches an exact identifier only.' },
  { key: 'patients.view_identifiers', group: 'patients', label: 'View patient identifiers', description: 'See patient names, identifiers, date of birth, phone and email in full, and search by name. Every unmasked view is audited.' },
  { key: 'patients.find', group: 'patients', label: 'Find a patient', description: 'Find a patient by an exact identifier, or by name with full birth date, at your own facilities.' },
  { key: 'patients.manage', group: 'patients', label: 'Manage patient index', description: 'Name identifier systems and choose which ones are listed and searched.' },
  // Roles
  { key: 'roles.view', group: 'roles', label: 'View roles', description: 'Open the Roles workspace and see roles and their capabilities.' },
  { key: 'roles.manage', group: 'roles', label: 'Manage roles', description: 'Create, edit, delete roles and assign them to users.' },
  // Terminology
  { key: 'terminology.view', group: 'terminology', label: 'Browse terminology', description: 'Browse coding systems, value sets, and mappings.' },
  { key: 'terminology.manage', group: 'terminology', label: 'Manage terminology', description: 'Import, edit, and build terminology and ontologies.' },
  // Marketplace
  { key: 'marketplace.view', group: 'marketplace', label: 'View marketplace', description: 'Browse available and installed plugins.' },
  { key: 'marketplace.manage', group: 'marketplace', label: 'Manage marketplace', description: 'Install, publish, enable, disable, and remove plugins and registries.' },
  // Connectors
  { key: 'connectors.manage', group: 'connectors', label: 'Manage connectors', description: 'Configure external database and service connectors.' },
  // Network
  { key: 'network.manage', group: 'network', label: 'Manage network trust', description: 'Add trusted certificates and name the hosts a workflow may call.' },
  // Sync
  { key: 'sync.view', group: 'sync', label: 'View sync', description: 'See lab⇄central sync status and activity.' },
  { key: 'sync.manage', group: 'sync', label: 'Manage sync', description: 'Configure sync, enroll sites, and resolve divergences.' },
  // Central management (design 2026-11-30-central-management)
  { key: 'central.manage', group: 'central', label: 'Manage sites from central', description: "See each enrolled site's report, and later its plan and jobs." },
  { key: 'central.approve', group: 'central', label: 'Approve changes from central', description: 'See and approve or decline the changes central plans for this site.' },
  // Settings
  { key: 'settings.view', group: 'settings', label: 'View settings', description: 'Open the Settings workspace.' },
  { key: 'settings.edit_general', group: 'settings', label: 'Edit general settings', description: 'Change general, number, and validation settings.' },
  { key: 'settings.feature_flags', group: 'settings', label: 'Manage feature flags', description: 'Toggle feature flags.' },
  { key: 'settings.danger_zone', group: 'settings', label: 'Danger zone', description: 'Run destructive maintenance actions.' },
  { key: 'backups.manage', group: 'settings', label: 'Manage backups', description: "Take, schedule and download backups. A backup holds every record and the install's keys." },
  // Data Exposure
  { key: 'data_exposure.manage', group: 'data_exposure', label: 'Manage data exposure', description: 'Hide additional table columns in the dashboard builder. Built-in dimensions, raw SQL, and connector-backed reports are outside this policy.' },
  // Observability
  { key: 'activity.view', group: 'observability', label: 'View activity', description: 'See the payload-lifecycle activity feed.' },
  { key: 'notifications.view', group: 'observability', label: 'View notifications', description: 'Receive notifications and set preferences.' },
  // Audit
  { key: 'audit.view', group: 'audit', label: 'View audit log', description: 'Read the audit event log.' },
  // Ingest and Data: CLI commands that no Studio screen covers (openldr ingest, pipeline retry, export).
  { key: 'ingest.run', group: 'ingest', label: 'Run the ingest pipeline', description: 'Send files through the ingest pipeline and retry failed batches. Both write clinical records.' },
  { key: 'data.export', group: 'data', label: 'Export all data', description: 'Write every FHIR resource and every warehouse table to files, patient details included.' },
  // Imports: a held request's fields can be corrected and checked again (design 2026-11-18-held-corrections).
  { key: 'imports.correct_held', group: 'imports', label: 'Correct held requests', description: 'Open the held requests of a source check, correct their fields and check them again. Sees patient details.' },
];

const GROUP_LABELS: Record<string, string> = {
  dashboards: 'Dashboards',
  reports: 'Reports',
  forms: 'Forms',
  workflows: 'Workflows',
  query: 'Query',
  users: 'Users',
  facilities: 'Facilities',
  patients: 'Patients',
  roles: 'Roles',
  terminology: 'Terminology',
  marketplace: 'Marketplace',
  connectors: 'Connectors',
  network: 'Network',
  sync: 'Sync',
  central: 'Central',
  settings: 'Settings',
  data_exposure: 'Data Exposure',
  observability: 'Observability',
  audit: 'Audit',
  ingest: 'Ingest',
  data: 'Data',
  imports: 'Imports',
};

export const CAPABILITIES: CapabilityMeta[] = RAW;
export const CAPABILITY_KEYS: readonly string[] = RAW.map((c) => c.key);

// Preserve first-seen group order from RAW.
const _order: string[] = [];
for (const c of RAW) if (!_order.includes(c.group)) _order.push(c.group);
export const CAPABILITY_GROUPS: CapabilityGroup[] = _order.map((g) => ({
  key: g,
  label: GROUP_LABELS[g] ?? g,
  capabilities: RAW.filter((c) => c.group === g),
}));

export function isCapabilityKey(k: string): boolean {
  return CAPABILITY_KEYS.includes(k);
}

/** The group of a permission key: its first segment (`forms` for `forms.view`). */
export function permissionGroup(key: string): string {
  const dot = key.indexOf('.');
  return dot === -1 ? key : key.slice(0, dot);
}

/** Permission groups CE keeps for itself: the first segment of every CE capability, and every
 *  capability group name. No plugin may declare a key in one, so no plugin can claim a permission a
 *  later CE release adds (plan 2026-11-23-plugin-host-2b, ruling 1 as amended). Pass `keys` and
 *  `groups` to ask about another catalog, as a test of a later release does. */
export function reservedPermissionGroups(
  keys: readonly string[] = CAPABILITY_KEYS,
  groups: readonly { key: string }[] = CAPABILITY_GROUPS,
): Set<string> {
  return new Set([...keys.map(permissionGroup), ...groups.map((g) => g.key)]);
}
