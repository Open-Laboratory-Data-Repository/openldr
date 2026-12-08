import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';

// B3 of the Dec 8 CLI run: in French and Portuguese, whole pages stayed English, because their text
// was typed into the page instead of coming from en.ts, fr.ts and pt.ts. This finds such text: a JSX
// text node, or a placeholder, aria-label, title or label attribute, that starts like an English
// word. It is a heuristic, so it misses text built in code (toasts, errors); move those too.

const SRC = join(__dirname, '..');

/** Text that is a name, not a word to translate. */
const ALLOWED = new Set([
  'OpenLDR', 'LOINC', 'SNOMED CT', 'FHIR', 'SQL', 'CSV', 'JSON', 'PDF', 'XLSX', 'ICD-10', 'UCUM', 'DHIS2', 'WHONET',
  // Technical names and example codes shown as they are in every language.
  'UTC', 'Observation', 'INBOX', 'JavaScript', 'Excel', 'Apache-2.0', 'TZ_HFR', 'HIV VL', 'MICRO',
]);

/** Files that still have typed-in text. Only ever remove a file from this list. */
const NOT_YET: string[] = [
  'App.tsx',
  'auth/AuthProvider.tsx',
  'components/ui/date-picker.tsx',
  'components/ui/date-range-picker.tsx',
  'components/ui/sheet.tsx',
  'components/ui/spinner.tsx',
  'components/ui/table-pagination.tsx',
  'components/ui/type-to-confirm-dialog.tsx',
  'dashboard/DashboardGrid.tsx',
  'dashboard/DashboardPage.tsx',
  'dashboard/DashboardWidget.tsx',
  'dashboard/editor/BuilderForm.tsx',
  'dashboard/editor/CustomColumnEditor.tsx',
  'dashboard/editor/FilterConditionEditor.tsx',
  'dashboard/editor/FilterTreeEditor.tsx',
  'dashboard/editor/JoinDataPicker.tsx',
  'dashboard/editor/MeasuresEditor.tsx',
  'dashboard/editor/UserJoinBuilder.tsx',
  'dashboard/editor/WidgetEditorDialog.tsx',
  'dashboard/widgets/ChartWidget.tsx',
  'dashboard/widgets/TableWidget.tsx',
  'forms-runtime/FormRuntime.tsx',
  'forms-runtime/ReferencePicker.tsx',
  'forms-runtime/RejectSheet.tsx',
  'forms-runtime/TestDetailSheet.tsx',
  'pages/Activity.tsx',
  'pages/Audit.tsx',
  'pages/Docs.tsx',
  'pages/FormCapture.tsx',
  'pages/Forms.tsx',
  'pages/settings/marketplace/MarketplaceTabs.tsx',
  'pages/Terminology.tsx',
  'pages/Users.tsx',
  'query/workspace/QueryTab.tsx',
  'query/workspace/TableTab.tsx',
  'report-designer/PropertiesTab.tsx',
  'reports/CategoryPicker.tsx',
  'reports/PdfCanvasViewer.tsx',
  'reports/ReportLibrary.tsx',
  'shell/ErrorBoundary.tsx',
  'shell/NotificationToaster.tsx',
  'terminology/CodingSystemDialog.tsx',
  'terminology/DangerConfirmDialog.tsx',
  'terminology/ontology/OntologyBrowser.tsx',
  'terminology/ontology/OntologyDistributionDialog.tsx',
  'terminology/ontology/OntologyPickerDialog.tsx',
  'terminology/PublisherDialog.tsx',
  'terminology/TermDialog.tsx',
  'terminology/TermMappingDialog.tsx',
  'terminology/TermsTable.tsx',
  'terminology/ValueSetBuilder.tsx',
  'terminology/ValueSetPicker.tsx',
  'workflows/components/edge-types/custom-edge.tsx',
  'workflows/components/interaction-mode-toggle.tsx',
  'workflows/components/node-types/base-node.tsx',
  'workflows/components/node-types/condition-node.tsx',
  'workflows/components/node-types/loop-node.tsx',
  'workflows/components/panels/datasets-drawer.tsx',
  'workflows/components/panels/execution-panel.tsx',
  'workflows/components/panels/node-config-panel.tsx',
  'workflows/components/panels/run-history-drawer.tsx',
  'workflows/components/panels/toolbar.tsx',
  'workflows/components/sidebar.tsx',
  'workflows/page.tsx',
  'workflows/WorkflowList.tsx',
];

const TEXT_NODE = /(?<![=-])>\s*([A-Z][a-z][^<>{}]*?)\s*<\//g;
const ATTRIBUTE = /\b(?:placeholder|aria-label|title|label)="([A-Z][^"{}]*)"/g;

function sourceFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = join(dir, e.name);
    if (e.isDirectory()) return ['docs', 'i18n', 'node_modules', '__fixtures__'].includes(e.name) ? [] : sourceFiles(p);
    return p.endsWith('.tsx') && !/\.(test|stories)\.tsx$/.test(p) ? [p] : [];
  });
}

/** The typed-in text in one file's source. */
function literalText(source: string): string[] {
  const found: string[] = [];
  for (const re of [TEXT_NODE, ATTRIBUTE]) {
    for (const m of source.matchAll(re)) {
      const text = m[1]!.replace(/\s+/g, ' ').trim();
      if (text.length >= 3 && !ALLOWED.has(text)) found.push(text);
    }
  }
  return found;
}

const files = new Map(sourceFiles(SRC).map((p) => [relative(SRC, p).split('\\').join('/'), literalText(readFileSync(p, 'utf8'))]));

describe('no English text typed into a Studio page', () => {
  it('finds text in a JSX node and in the four attributes, and skips names and arrows', () => {
    expect(literalText('<p>Search workflows</p> <Input placeholder="Search terms…" aria-label="Term actions" />')).toEqual(['Search workflows', 'Search terms…', 'Term actions']);
    expect(literalText('<span>LOINC</span> <b>{t("x")}</b> <i>ok</i> const f = () => Foo</a>')).toEqual([]);
  });

  it('every file outside the list takes its text from the language files', () => {
    const offenders = [...files].filter(([f, text]) => text.length > 0 && !NOT_YET.includes(f));
    expect(offenders.map(([f]) => f), `typed-in text: ${JSON.stringify(Object.fromEntries(offenders.map(([f, t]) => [f, t.slice(0, 3)])), null, 1)}`).toEqual([]);
  });

  it('the list only names files that still have typed-in text', () => {
    const done = NOT_YET.filter((f) => (files.get(f)?.length ?? 0) === 0);
    expect(done, 'remove these from NOT_YET').toEqual([]);
  });
});
