import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { EditorState } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { sql as sqlLang } from '@codemirror/lang-sql';
import { oneDark } from '@codemirror/theme-one-dark';
import { basicSetup } from 'codemirror';
import { Play, MoreHorizontal, X } from 'lucide-react';
import { Trans, useTranslation } from 'react-i18next';
import { toast } from 'sonner';
// Browser-safe subpath: recognize-sql.ts + the pure model registry only. The package root ('.')
// also exports compile.ts/store.ts (kysely + @openldr/db) and must stay server-only — see
// apps/studio/src/dashboard/template.ts for the established rule.
import { recognizeSql } from '@openldr/dashboards/pure';
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog';
import { cn } from '@/lib/cn';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectTrigger, SelectValue, SelectContent, SelectItem } from '@/components/ui/select';
import { DropdownMenu, DropdownMenuTrigger, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator } from '@/components/ui/dropdown-menu';
import { Sheet, SheetContent, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { DatePicker } from '@/components/ui/date-picker';
import { DateRangePicker } from '@/components/ui/date-range-picker';
import { StripedEmpty } from '@/components/ui/striped-empty';
import {
  listModels,
  runWidgetQuery,
  compileBuilderToSql,
  fetchJoinableTables,
  fetchDashboardDatasets,
  type DashboardDataset,
  type QueryModel,
  type DashboardFilterDef,
  type WidgetConfig,
  type WidgetQuery,
  type WidgetVariableDef,
  type ReportResult,
  type ClientJoinableTable,
} from '../../api';
import { renderWidget } from '../widgets';
import { filterTokens } from '../template';
import { extractVariables, extractLogicalVariables, compatibleFilters, hasBareDateRangeToken, setVariableType } from './variables.model';
import { BuilderForm } from './BuilderForm';
import { DatasetForm } from './DatasetForm';
import { pickDataset, datasetAxes, visualToSave, type DatasetQuery } from './datasetForm.model';
import { buildSaveQuery, shouldRestoreEjected, measuresOf, type BuilderQuery } from './builderForm.model';
import { randomId } from '@/lib/random-id';

const WIDGET_TYPES: { value: string; label: string }[] = [
  { value: 'kpi', label: 'Number' },
  { value: 'line-chart', label: 'Line' },
  { value: 'bar-chart', label: 'Bar' },
  { value: 'area-chart', label: 'Area' },
  { value: 'row-chart', label: 'Row' },
  { value: 'pie-chart', label: 'Pie' },
  { value: 'scatter-plot', label: 'Scatter' },
  { value: 'funnel', label: 'Funnel' },
  { value: 'progress-bar', label: 'Progress' },
  { value: 'gauge', label: 'Gauge' },
  { value: 'table', label: 'Table' },
  { value: 'traffic-light', label: 'Traffic Light' },
];

type Visual = Record<string, unknown>;

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="block space-y-1 text-xs">
      <span className="text-muted-foreground">{label}</span>
      {children}
    </label>
  );
}

/** Label-left / control-right row for the variable config grid. */
function VarRow({ label, children }: { label: string; children: ReactNode }) {
  return (
    <>
      <Label className="self-center whitespace-nowrap text-xs text-muted-foreground">{label}</Label>
      <div className="min-w-0">{children}</div>
    </>
  );
}

function ColumnSelect({ label, value, columns, onChange }: { label: string; value: string; columns: string[]; onChange: (v: string) => void }) {
  return (
    <Field label={label}>
      <Select value={value} onValueChange={onChange}>
        <SelectTrigger aria-label={label} className="h-8 text-xs">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {columns.map((c) => (
            <SelectItem key={c} value={c}>
              {c}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </Field>
  );
}

function ConfigPanel({
  widgetType,
  columns,
  visual,
  onVisualChange,
  xKey,
  yKey,
}: {
  widgetType: string;
  columns: string[];
  visual: Visual;
  onVisualChange: (v: Visual) => void;
  xKey: string;
  yKey: string;
}) {
  const { t } = useTranslation();
  const hasXY = ['bar-chart', 'row-chart', 'line-chart', 'area-chart', 'pie-chart', 'funnel', 'scatter-plot'].includes(widgetType);
  const valueOnly = ['kpi', 'traffic-light', 'progress-bar', 'gauge'].includes(widgetType);
  const hasThresholds = widgetType === 'traffic-light' || widgetType === 'gauge';
  const num = (k: string, d: number) => (visual[k] != null ? Number(visual[k]) : d);
  return (
    <div className="space-y-3">
      {hasXY && (
        <>
          <ColumnSelect label={widgetType === 'scatter-plot' ? t('dashboard.ui.xColumn') : t('dashboard.ui.categoryColumn')} value={xKey} columns={columns} onChange={(v) => onVisualChange({ ...visual, xAxisKey: v })} />
          <ColumnSelect label={widgetType === 'scatter-plot' ? t('dashboard.ui.yColumn') : t('dashboard.ui.valueColumn')} value={yKey} columns={columns} onChange={(v) => onVisualChange({ ...visual, yAxisKey: v })} />
        </>
      )}
      {valueOnly && <ColumnSelect label={t('dashboard.ui.valueColumn')} value={yKey} columns={columns} onChange={(v) => onVisualChange({ ...visual, yAxisKey: v })} />}
      {widgetType === 'pie-chart' && (
        <Field label={t('dashboard.ui.innerRadius0Pie0Donut')}>
          <Input type="number" className="h-8 text-xs" value={num('innerRadius', 0)} min={0} max={80} onChange={(e) => onVisualChange({ ...visual, innerRadius: Number(e.target.value) })} />
        </Field>
      )}
      {widgetType === 'progress-bar' && (
        <Field label={t('dashboard.ui.goalValue')}>
          <Input type="number" className="h-8 text-xs" value={num('goalValue', 100)} onChange={(e) => onVisualChange({ ...visual, goalValue: Number(e.target.value) })} />
        </Field>
      )}
      {widgetType === 'gauge' && (
        <div className="grid grid-cols-2 gap-2">
          <Field label={t('dashboard.ui.min')}>
            <Input type="number" className="h-8 text-xs" value={num('minValue', 0)} onChange={(e) => onVisualChange({ ...visual, minValue: Number(e.target.value) })} />
          </Field>
          <Field label={t('dashboard.ui.max')}>
            <Input type="number" className="h-8 text-xs" value={num('maxValue', 100)} onChange={(e) => onVisualChange({ ...visual, maxValue: Number(e.target.value) })} />
          </Field>
        </div>
      )}
      {hasThresholds && (
        <div className="grid grid-cols-2 gap-2">
          <Field label={t('dashboard.ui.green')}>
            <Input type="number" className="h-8 text-xs" value={num('greenThreshold', widgetType === 'gauge' ? 75 : 90)} onChange={(e) => onVisualChange({ ...visual, greenThreshold: Number(e.target.value) })} />
          </Field>
          <Field label={t('dashboard.ui.amber')}>
            <Input type="number" className="h-8 text-xs" value={num('amberThreshold', widgetType === 'gauge' ? 50 : 75)} onChange={(e) => onVisualChange({ ...visual, amberThreshold: Number(e.target.value) })} />
          </Field>
        </div>
      )}
      {['bar-chart', 'row-chart', 'line-chart', 'area-chart', 'scatter-plot', 'progress-bar'].includes(widgetType) && (
        <Field label={t('dashboard.ui.color')}>
          <Input type="color" className="h-8 w-full" value={String(visual.color ?? '#4682b4')} onChange={(e) => onVisualChange({ ...visual, color: e.target.value })} />
        </Field>
      )}
      {valueOnly && (
        <Field label={t('dashboard.ui.suffix')}>
          <Input className="h-8 text-xs" value={String(visual.suffix ?? '')} placeholder={t('common.forExample', { example: '"%"' })} onChange={(e) => onVisualChange({ ...visual, suffix: e.target.value || undefined })} />
        </Field>
      )}
    </div>
  );
}

function EmptyPanel({ text }: { text: string }) {
  return <StripedEmpty>{text}</StripedEmpty>;
}

export function WidgetEditorDialog({
  open,
  initial,
  sqlEnabled = true,
  dashboardFilters = [],
  onClose,
  onSave,
  onDelete,
}: {
  open: boolean;
  initial?: WidgetConfig;
  sqlEnabled?: boolean;
  dashboardFilters?: DashboardFilterDef[];
  onClose: () => void;
  onSave: (w: WidgetConfig) => void;
  onDelete?: () => void;
}) {
  const { t } = useTranslation();
  const initialSql = initial?.query.mode === 'sql' ? initial.query.sql : 'select 1 as value';
  const initialBindings = (initial?.query.mode === 'sql' && initial.query.variableBindings) || {};
  const initialDefs = (initial?.query.mode === 'sql' && initial.query.variables) || {};

  const [title, setTitle] = useState(initial?.title ?? 'New widget');
  const [type, setType] = useState(initial?.type ?? 'kpi');
  const [sqlText, setSqlText] = useState(initialSql);
  const [mode, setMode] = useState<'builder' | 'sql' | 'dataset'>(initial?.query.mode ?? 'builder');
  // Y2: a saved dataset charted as it is. Offered only when the server lists datasets for this
  // person (it needs query.run, and a limited user gets none).
  const [datasets, setDatasets] = useState<DashboardDataset[]>([]);
  const [datasetQuery, setDatasetQuery] = useState<DatasetQuery | null>(initial?.query.mode === 'dataset' ? initial.query : null);
  // On phones the four editor panes don't fit side-by-side, so they become tabs (Build / Preview /
  // Data / Style). Ignored at md+, where all four render in the 2×2 grid.
  const [mobileTab, setMobileTab] = useState<'build' | 'preview' | 'data' | 'style'>('build');
  const [builderQuery, setBuilderQuery] = useState<BuilderQuery>(
    initial?.query.mode === 'builder'
      ? initial.query
      : { mode: 'builder', model: 'service_requests', metric: { key: 'count', label: 'Count', agg: 'count' }, filters: [] },
  );
  const [visual, setVisual] = useState<Visual>(initial?.visual ?? {});
  const [refreshSec, setRefreshSec] = useState<number>(initial?.refreshIntervalSec ?? 0);
  const [bindings, setBindings] = useState<Record<string, string>>(initialBindings);
  const [varDefs, setVarDefs] = useState<Record<string, WidgetVariableDef>>(initialDefs);
  // SQL -> Builder import guard: set when the current sqlText can't be recognized as a builder
  // query (see toBuilder below). Disables the Builder toggle and shows the refusal reason inline
  // until the SQL changes.
  const [builderBlockedReason, setBuilderBlockedReason] = useState<string | undefined>();
  // Builder -> SQL eject: true once the user has switched away from the builder in this dialog
  // session, so the "JS-side shaping isn't in this SQL" banner shows above the editor.
  const [ejectedFromBuilder, setEjectedFromBuilder] = useState(false);
  // The exact compiled SQL text last written into the editor by an eject (toSql). Lets toBuilder
  // tell a plain round-trip (SQL untouched since eject -> restore builderQuery losslessly) apart
  // from a hand-edited eject (SQL changed -> must re-recognize, never silently discard the edit).
  // See shouldRestoreEjected in builderForm.model.ts.
  const [lastEjectedSql, setLastEjectedSql] = useState<string | undefined>();
  const [testValues, setTestValues] = useState<Record<string, unknown>>({});
  const [dynamicVarOptions, setDynamicVarOptions] = useState<Record<string, string[]>>({});
  const [preview, setPreview] = useState<ReportResult>();
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string>();
  const [models, setModels] = useState<QueryModel[]>([]);
  const [joinableTables, setJoinableTables] = useState<ClientJoinableTable[]>([]);
  const [showCharts, setShowCharts] = useState(false);
  const [showTables, setShowTables] = useState(false);
  const [showVariables, setShowVariables] = useState(false);
  const [expandedTable, setExpandedTable] = useState<string | null>(null);

  // When SQL authoring is disabled, the SQL text is read-only: the user can preview and tweak
  // chart/table/config, but cannot change the (vetted) query. Editing SQL requires the flag on.
  const sqlReadOnly = !sqlEnabled;

  const view = useRef<EditorView>();
  const sqlRef = useRef(sqlText);
  sqlRef.current = sqlText;
  const testValuesRef = useRef(testValues);
  testValuesRef.current = testValues;
  const sqlReadOnlyRef = useRef(sqlReadOnly);
  sqlReadOnlyRef.current = sqlReadOnly;

  useEffect(() => {
    listModels()
      .then((m) => {
        setModels(m);
        // Seed the builder default's model/metric once the real model list arrives, but only
        // when this is still an unedited guess (the guessed model id isn't one of the loaded
        // models) — an existing builder-mode widget, or one the user has already touched, is
        // left alone.
        setBuilderQuery((q) => (m.some((x) => x.id === q.model) ? q : { ...q, model: m[0]?.id ?? q.model, metric: m[0]?.metrics[0] ?? q.metric }));
      })
      .catch(() => {});
    fetchJoinableTables().then(setJoinableTables).catch(() => {});
    fetchDashboardDatasets().then(setDatasets).catch(() => {});
  }, []);

  // Load dynamic options for variables that define an optionsSql query.
  useEffect(() => {
    const toLoad = Object.entries(varDefs).filter(([, d]) => d.optionsSql);
    if (toLoad.length === 0) return;
    let alive = true;
    (async () => {
      const results: Record<string, string[]> = {};
      for (const [name, def] of toLoad) {
        try {
          const r = await runWidgetQuery({ mode: 'sql', sql: def.optionsSql! });
          if (r.rows.length) {
            const key = r.columns[0]?.key ?? Object.keys(r.rows[0])[0];
            results[name] = r.rows.map((row) => String(row[key] ?? ''));
          }
        } catch {
          /* ignore */
        }
      }
      if (alive) setDynamicVarOptions(results);
    })();
    return () => {
      alive = false;
    };
  }, [JSON.stringify(varDefs)]);

  // CodeMirror init via a callback ref (Radix's Dialog portal attaches the node after the
  // parent's effect runs, so a top-level [] effect sees a null ref).
  const onEditorMount = useCallback((node: HTMLDivElement | null) => {
    if (node && !view.current) {
      try {
        view.current = new EditorView({
          parent: node,
          doc: sqlRef.current,
          extensions: [
            basicSetup,
            sqlLang(),
            oneDark,
            // Read-only (flag off): block edits and hide the caret; preview/config stay usable.
            EditorState.readOnly.of(sqlReadOnlyRef.current),
            EditorView.editable.of(!sqlReadOnlyRef.current),
            EditorView.updateListener.of((u) => {
              if (u.docChanged) setSqlText(u.state.doc.toString());
            }),
            EditorView.theme({ '&': { height: '100%', fontSize: '13px' }, '.cm-scroller': { overflow: 'auto' } }),
          ],
        });
      } catch {
        /* jsdom lacks layout APIs CodeMirror needs; the sr-only textarea covers tests */
      }
    } else if (!node && view.current) {
      view.current.destroy();
      view.current = undefined;
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Keep the CodeMirror view in sync when `sqlText` changes programmatically — chiefly the async
  // Builder→SQL eject, whose compiled SQL resolves AFTER the editor has already mounted (with the
  // old doc). Guard on the current doc so the user's own keystrokes (view → setSqlText via the
  // update listener) don't re-dispatch and loop.
  useEffect(() => {
    const v = view.current;
    if (!v) return;
    const cur = v.state.doc.toString();
    if (cur !== sqlText) v.dispatch({ changes: { from: 0, to: cur.length, insert: sqlText } });
  }, [sqlText]);

  // Stored (vetted) SQL template for this widget, if editing an existing sql-mode widget.
  const storedTemplate = initial?.query.mode === 'sql' ? initial.query.sql : undefined;

  const runQuery = (q: WidgetQuery) => {
    setRunning(true);
    runWidgetQuery(q)
      .then((r) => {
        setPreview(r);
        setError(undefined);
        const cols = r.columns.map((c) => c.key);
        if (q.mode === 'dataset') setVisual((v) => datasetAxes(v));
        else setVisual((v) => ({ ...v, xAxisKey: v.xAxisKey ?? cols[0], yAxisKey: v.yAxisKey ?? cols[1] ?? cols[0] }));
      })
      .catch((e) => setError(String(e.message ?? e)))
      .finally(() => setRunning(false));
  };

  const run = () => {
    if (mode === 'builder') {
      runQuery(builderQuery);
      return;
    }
    if (mode === 'dataset') {
      if (datasetQuery && datasetQuery.values.length) runQuery(datasetQuery);
      return;
    }
    // The server fills the template once, for its own engine, the way it fills a live widget. So
    // the preview sends a template with its tokens plus the test `values`, never filled SQL.
    const values: Record<string, string | number | null | { from: string; to: string }> = {};
    for (const [name, val] of Object.entries(testValuesRef.current)) {
      values[name] = (val ?? null) as string | number | null | { from: string; to: string };
    }
    // Flag off: SQL is read-only, so `sqlText` equals the persisted template. Send the STORED
    // template verbatim so the server can vet it. Flag on (authoring): send the editor's text;
    // raw SQL execution is permitted.
    const sql = sqlReadOnlyRef.current && storedTemplate != null ? storedTemplate : sqlRef.current;
    runQuery({ mode: 'sql', sql, variableBindings: bindings, values });
  };

  useEffect(() => {
    if (initial?.query.mode === 'sql') run();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Dataset-mode preview: run it whenever the picks change.
  useEffect(() => {
    if (mode !== 'dataset' || !datasetQuery || !datasetQuery.values.length) return;
    runQuery(datasetQuery);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, JSON.stringify(datasetQuery)]);

  // Builder-mode preview: run the builder query live whenever it (or the mode) changes.
  useEffect(() => {
    if (mode !== 'builder') return;
    runQuery(builderQuery);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, JSON.stringify(builderQuery)]);

  // Multi-measure results are a table (all measures → columns). If the user adds a second measure
  // while a chart type is selected, switch to Table — charts plot only one measure.
  useEffect(() => {
    if (mode !== 'builder') return;
    const multi = measuresOf(builderQuery).length > 1;
    const singleValue = ['table', 'kpi', 'gauge', 'progress-bar', 'traffic-light'].includes(type);
    if (multi && !singleValue) setType('table');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, JSON.stringify(builderQuery.metrics ?? null)]);

  // Editing the SQL invalidates any prior "can't show this in the builder" refusal — re-check on
  // the next toBuilder click rather than leaving a stale block in place.
  useEffect(() => {
    setBuilderBlockedReason(undefined);
  }, [sqlText]);

  // SQL -> Builder: recognize the current SQL text as a builder query. If the SQL is exactly what
  // the last Builder -> SQL eject produced (untouched since), the in-memory builderQuery is still
  // authoritative (round-trips exactly, and the compiled eject SQL isn't recognizable anyway) —
  // skip re-parsing. Otherwise (never ejected, or the SQL was hand-edited since) re-recognize so
  // an edit is never silently discarded.
  const toBuilder = () => {
    // From Dataset the builder query is untouched, so there is no SQL to re-read.
    if (mode === 'dataset') { setBuilderBlockedReason(undefined); setMode('builder'); return; }
    if (shouldRestoreEjected(mode, sqlText, lastEjectedSql)) {
      setBuilderBlockedReason(undefined);
      setMode('builder');
      return;
    }
    const r = recognizeSql(sqlText);
    if (r.ok) {
      setBuilderQuery(r.query as unknown as BuilderQuery);
      setBuilderBlockedReason(undefined);
      setMode('builder');
    } else {
      setBuilderBlockedReason(r.reason);
      toast.error(`${t('widgetEditor.cannotShowInBuilder')}: ${r.reason}`);
    }
  };

  // Builder -> SQL (eject): fill the editor with the builder query compiled to SQL text and show
  // the "JS-side shaping isn't in this SQL" banner. A compile failure is silently ignored — the
  // editor just keeps whatever SQL text it already had.
  const toSql = () => {
    if (mode === 'builder') {
      setEjectedFromBuilder(true);
      compileBuilderToSql(builderQuery)
        .then((sql) => {
          setSqlText(sql);
          setLastEjectedSql(sql);
        })
        .catch(() => {});
    }
    setMode('sql');
  };

  const save = () => {
    const id = initial?.id ?? randomId();
    const query = mode === 'dataset' && datasetQuery ? datasetQuery : buildSaveQuery(mode === 'dataset' ? 'builder' : mode, builderQuery, sqlText, bindings, varDefs);
    onSave({ id, type, title, query, refreshIntervalSec: refreshSec, visual: visualToSave(mode, visual) });
  };

  const columns = preview?.columns.map((c) => c.key) ?? [];
  const xKey = String(visual.xAxisKey ?? columns[0] ?? 'label');
  const yKey = String(visual.yAxisKey ?? columns[1] ?? 'value');
  const errorMsg = error;
  const detectedVars = extractLogicalVariables(sqlText, varDefs);
  // Dashboard filter tokens this SQL does not mention yet. `filterTokens` is the same rule the
  // server's `resolveValues` applies, so a date-range offers `_from`/`_to` and never the bare id,
  // the guess that silently resolves to NULL. Builder mode binds filters through its own picker,
  // and a read-only (flag-off) editor cannot accept an insert, so neither shows these.
  const usedVars = new Set(extractVariables(sqlText));
  const availableFilterTokens =
    mode === 'sql' && !sqlReadOnly
      ? dashboardFilters.flatMap(filterTokens).filter((tok) => !usedVars.has(tok))
      : [];
  const insertToken = (token: string) => {
    const text = `{{${token}}}`;
    // An editor the author has never clicked into still reports a caret at offset 0, which put
    // the token in front of SELECT and broke the query on the first click. Trust the caret only
    // once the view holds focus; otherwise append.
    // The view→state sync effect pushes this back into CodeMirror, so state stays the source.
    const v = view.current;
    const at = v?.hasFocus ? v.state.selection.main.to : sqlText.length;
    setSqlText(sqlText.slice(0, at) + text + sqlText.slice(at));
  };
  const previewConfig: WidgetConfig = { id: 'preview', type, title, query: { mode: 'sql', sql: sqlText }, refreshIntervalSec: 0, visual };
  // measuresOf() returns [] for a truly measure-less query (metric absent, metrics absent/empty),
  // so an empty list means zero measures.
  const builderHasNoMeasure = mode === 'builder' && measuresOf(builderQuery).length === 0;

  return (
    <Dialog open={open} onOpenChange={(v) => !v && onClose()}>
      <DialogContent aria-label={t('dashboard.ui.widgetEditor')} className="flex h-[92vh] w-[95vw] max-w-[95vw] flex-col gap-0 p-0">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-border px-4 py-2">
          <DialogTitle asChild>
            <input
              aria-label={t('dashboard.ui.title')}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              className="w-full min-w-0 border-0 bg-transparent px-0 text-base font-semibold text-foreground outline-none focus:border-b focus:border-primary focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring md:w-80"
            />
          </DialogTitle>
          <Button variant="ghost" size="icon" className="h-7 w-7" aria-label={t('common.close')} onClick={onClose}>
            <X className="h-4 w-4" />
          </Button>
        </div>

        {/* Body: 4 sections. On desktop they form a 2×2 grid (query + results on the left, preview +
            config on the right) filling fixed halves. On phones that grid can't breathe, so the four
            panes become tabs (Build / Preview / Data / Style) and only the active one is shown. */}
        <div className="flex min-h-0 flex-1 flex-col gap-2 p-3 md:gap-0 md:overflow-hidden">
          {/* Mobile tab bar — switches the four panes on phones; hidden at md+ (2×2 grid shows all). */}
          <div role="tablist" aria-label={t('dashboard.ui.widgetEditorSections')} className="flex shrink-0 gap-1 rounded-md border border-border p-1 md:hidden">
            {([['build', 'dashboard.ui.tabBuild'], ['preview', 'dashboard.ui.tabPreview'], ['data', 'dashboard.ui.data'], ['style', 'dashboard.ui.tabStyle']] as const).map(([id, label]) => (
              <button
                key={id}
                type="button"
                role="tab"
                aria-selected={mobileTab === id}
                onClick={() => setMobileTab(id)}
                className={cn(
                  'flex-1 rounded px-2 py-1 text-xs font-medium transition-colors',
                  mobileTab === id ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:bg-accent',
                )}
              >
                {t(label)}
              </button>
            ))}
          </div>
          <div className="contents md:flex md:h-1/2 md:min-h-0 md:flex-row md:gap-3">
            <div className={cn('min-h-0 min-w-0 flex-col rounded-md border border-border md:flex md:flex-[3] md:rounded-b-none', mobileTab === 'build' ? 'flex flex-1' : 'hidden')}>
              {(detectedVars.length > 0 || availableFilterTokens.length > 0) && (
                <div className="flex flex-wrap items-center gap-1 border-b border-border px-2 py-1.5">
                  {detectedVars.map((v) => {
                    const def = varDefs[v];
                    const configured = !!def;
                    // A variable that cannot resolve is marked here, not only inside the sheet:
                    // this row is what the author sees while writing the SQL.
                    const boundId = bindings[v];
                    const boundType = dashboardFilters.find((f) => f.id === boundId)?.type;
                    // A binding whose filter was deleted never receives a value, so it belongs
                    // in the same "will not resolve" bucket as a type mismatch.
                    const boundToMissing = boundId != null && boundType == null;
                    const broken =
                      hasBareDateRangeToken(sqlText, v, def?.type ?? 'text') ||
                      boundToMissing ||
                      (boundType != null && def != null && boundType !== def.type);
                    return (
                      <button
                        key={v}
                        onClick={() => setShowVariables(true)}
                        aria-label={`${t('widgetEditor.variableChip')} ${v}`}
                        title={broken ? t('widgetEditor.variableProblem') : undefined}
                        className={`inline-flex items-center gap-1 rounded border px-2 py-0.5 font-mono text-[11px] transition-colors ${broken ? 'border-destructive/40 bg-destructive/10 text-destructive' : configured ? 'border-primary/30 bg-primary/10 text-primary' : 'border-border bg-muted text-muted-foreground'}`}
                      >
                        {/* The tokens this variable really resolves to. A range has no single
                            `{{v}}` token, so printing one would name the guess that fails. */}
                        {filterTokens({ id: v, type: def?.type ?? 'text' }).map((tok) => (
                          <span key={tok}>{`{{${tok}}}`}</span>
                        ))}
                        <span className={`text-[9px] uppercase ${broken ? 'text-destructive/70' : configured ? 'text-primary/70' : 'text-muted-foreground/60'}`}>{def?.type ?? '?'}</span>
                      </button>
                    );
                  })}
                  {availableFilterTokens.map((tok) => (
                    <button
                      key={tok}
                      // A button takes focus on mousedown, which blurs CodeMirror and loses the
                      // caret before onClick runs. Keeping focus is what makes the insert land
                      // where the author was typing instead of always at the end.
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={() => insertToken(tok)}
                      aria-label={`${t('widgetEditor.insertToken')} {{${tok}}}`}
                      className="inline-flex items-center gap-1 rounded border border-dashed border-border bg-transparent px-2 py-0.5 font-mono text-[11px] text-muted-foreground transition-colors hover:bg-accent"
                    >
                      {`{{${tok}}}`}
                    </button>
                  ))}
                </div>
              )}
              <div className="min-h-0 flex-1 overflow-auto">
                {mode === 'dataset' && datasetQuery ? (
                  <DatasetForm datasets={datasets} value={datasetQuery} onChange={setDatasetQuery} />
                ) : mode === 'builder' ? (
                  <BuilderForm key={builderQuery.model} models={models} value={builderQuery} dashboardFilters={dashboardFilters} joinableTables={joinableTables} onChange={setBuilderQuery} />
                ) : (
                  <>
                    {ejectedFromBuilder && (
                      <div className="border-b border-border bg-muted px-2 py-1 text-[11px] text-muted-foreground">{t('widgetEditor.ejectBanner')}</div>
                    )}
                    <div ref={onEditorMount} className="h-full" />
                    <textarea aria-label="SQL" className="sr-only" readOnly={sqlReadOnly} value={sqlText} onChange={(e) => setSqlText(e.target.value)} />
                  </>
                )}
              </div>
              <div className="flex items-center border-t border-border px-2 py-1">
                <div className="mr-2 inline-flex overflow-hidden rounded border border-border text-[11px]">
                  <button
                    type="button"
                    aria-pressed={mode === 'builder'}
                    onClick={toBuilder}
                    disabled={!!builderBlockedReason}
                    title={builderBlockedReason}
                    className={`disabled:cursor-not-allowed disabled:opacity-50 ${mode === 'builder' ? 'bg-primary px-2 py-0.5 text-primary-foreground' : 'px-2 py-0.5 text-muted-foreground'}`}
                  >
                    {t('widgetEditor.modeBuilder')}
                  </button>
                  <button
                    type="button"
                    aria-pressed={mode === 'sql'}
                    onClick={toSql}
                    className={mode === 'sql' ? 'bg-primary px-2 py-0.5 text-primary-foreground' : 'px-2 py-0.5 text-muted-foreground'}
                  >
                    {t('widgetEditor.modeSql')}
                  </button>
                  {(datasets.length > 0 || mode === 'dataset') && (
                    <Button
                      type="button"
                      variant="ghost"
                      aria-pressed={mode === 'dataset'}
                      onClick={() => {
                        if (!datasetQuery && datasets[0]) setDatasetQuery(pickDataset(datasets, datasets[0].name));
                        setMode('dataset');
                      }}
                      className={cn('h-auto rounded-none text-[11px] font-normal', mode === 'dataset' ? 'bg-primary px-2 py-0.5 text-primary-foreground hover:bg-primary hover:text-primary-foreground' : 'px-2 py-0.5 text-muted-foreground')}
                    >
                      {t('widgetEditor.modeDataset')}
                    </Button>
                  )}
                </div>
                {builderBlockedReason && (
                  <span role="alert" className="mr-2 max-w-[28ch] truncate text-[11px] text-destructive" title={builderBlockedReason}>
                    {builderBlockedReason}
                  </span>
                )}
                <span className="text-[11px] tabular-nums text-muted-foreground">{t('dashboard.ui.rowCount', { count: preview?.rows.length ?? 0 })}</span>
                <div className="ml-auto flex items-center gap-1">
                  <Button variant="ghost" size="icon" className="h-7 w-7" title={t('dashboard.ui.runQuery')} aria-label={t('dashboard.ui.runQuery')} onClick={run} disabled={running || !sqlText.trim()}>
                    <Play className={`h-3.5 w-3.5 ${running ? 'animate-pulse' : ''}`} />
                  </Button>
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <Button variant="ghost" size="icon" className="h-7 w-7" aria-label={t('dashboard.ui.editorMenu')}>
                        <MoreHorizontal className="h-3.5 w-3.5" />
                      </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end">
                      <DropdownMenuItem onSelect={() => setShowTables(true)}>{t('dashboard.ui.tables')}</DropdownMenuItem>
                      <DropdownMenuItem onSelect={() => setShowCharts(true)}>{t('dashboard.ui.charts')}</DropdownMenuItem>
                      <DropdownMenuItem onSelect={() => setShowVariables(true)}>{t('dashboard.ui.filters')}</DropdownMenuItem>
                      <DropdownMenuSeparator />
                      <DropdownMenuItem onSelect={save}>{t('common.save')}</DropdownMenuItem>
                      {initial && onDelete && (
                        <>
                          <DropdownMenuSeparator />
                          <DropdownMenuItem className="text-destructive focus:text-destructive" onSelect={() => onDelete()}>
                            {t('common.delete')}
                          </DropdownMenuItem>
                        </>
                      )}
                    </DropdownMenuContent>
                  </DropdownMenu>
                </div>
              </div>
            </div>
            <div className={cn('min-h-0 min-w-0 overflow-hidden rounded-md border border-border p-3 md:block md:flex-[2] md:rounded-b-none', mobileTab === 'preview' ? 'flex-1' : 'hidden')}>
              {errorMsg ? <div className="text-sm text-destructive">{errorMsg}</div> : preview && preview.rows.length ? renderWidget(previewConfig, preview) : <EmptyPanel text={builderHasNoMeasure ? t('dashboard.ui.addMeasureToSee') : t('dashboard.ui.runToPreview')} />}
            </div>
          </div>

          <div className="contents md:flex md:h-1/2 md:min-h-0 md:flex-row md:gap-3">
            <div className={cn('min-h-0 min-w-0 overflow-auto rounded-md border border-border md:block md:flex-[3] md:rounded-t-none md:border-t-0', mobileTab === 'data' ? 'flex-1' : 'hidden')}>
              {errorMsg ? (
                <div className="p-3 text-sm text-destructive">{errorMsg}</div>
              ) : preview && preview.rows.length ? (
                <table className="w-full text-xs">
                  <thead className="sticky top-0 bg-muted">
                    <tr>
                      {columns.map((c) => (
                        <th key={c} className="px-2 py-1.5 text-left font-medium text-muted-foreground">
                          {c}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {preview.rows.slice(0, 100).map((row, i) => (
                      <tr key={i} className="border-t border-border/50">
                        {columns.map((c) => (
                          <td key={c} className="px-2 py-1 text-foreground">
                            {String(row[c] ?? '')}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              ) : (
                <EmptyPanel text={t('dashboard.ui.runToSeeResults')} />
              )}
            </div>
            <div className={cn('min-h-0 min-w-0 overflow-y-auto rounded-md border border-border p-3 md:block md:flex-[2] md:rounded-t-none md:border-t-0', mobileTab === 'style' ? 'flex-1' : 'hidden')}>
              {/* Widget-level, so it shows before the query has run. 0 turns automatic refresh off. */}
              <div className="mb-3">
                <Field label={t('dashboard.ui.refreshEverySeconds')}>
                  <Input
                    type="number"
                    min={0}
                    className="h-8 text-xs"
                    value={refreshSec}
                    onChange={(e) => setRefreshSec(Math.max(0, Math.floor(Number(e.target.value) || 0)))}
                  />
                </Field>
              </div>
              {columns.length > 0 ? (
                <ConfigPanel widgetType={type} columns={columns} visual={visual} onVisualChange={setVisual} xKey={xKey} yKey={yKey} />
              ) : (
                <EmptyPanel text={t('dashboard.ui.runToConfigureChart')} />
              )}
            </div>
          </div>
        </div>

        {/* Charts sheet */}
        <Sheet open={showCharts} onOpenChange={setShowCharts}>
          <SheetContent>
            <SheetHeader>
              <SheetTitle>{t('dashboard.ui.visualizationType')}</SheetTitle>
            </SheetHeader>
            <div className="grid grid-cols-2 gap-2">
              {WIDGET_TYPES.map((w) => (
                <button
                  key={w.value}
                  onClick={() => {
                    setType(w.value);
                    setShowCharts(false);
                  }}
                  className={`rounded-md border p-3 text-xs transition-colors ${type === w.value ? 'border-primary bg-primary/10 text-primary' : 'border-border text-muted-foreground hover:text-foreground'}`}
                >
                  {t(`dashboard.ui.viz.${w.value}`, { defaultValue: w.label })}
                </button>
              ))}
            </div>
          </SheetContent>
        </Sheet>

        {/* Tables sheet */}
        <Sheet open={showTables} onOpenChange={setShowTables}>
          <SheetContent>
            <SheetHeader>
              <SheetTitle>{t('dashboard.ui.tables')}</SheetTitle>
            </SheetHeader>
            <div className="space-y-1 overflow-y-auto text-sm">
              {models.map((m) => (
                <div key={m.id}>
                  <button
                    onClick={() => setExpandedTable(expandedTable === m.id ? null : m.id)}
                    className="w-full rounded px-2 py-1 text-left font-mono text-xs font-medium hover:bg-accent"
                  >
                    {expandedTable === m.id ? '▼' : '▶'} {m.id}
                  </button>
                  {expandedTable === m.id && (
                    <div className="space-y-0.5 pl-6">
                      {[...m.dimensions.map((d) => d.column), ...m.metrics.map((x) => x.column ?? x.key)].map((col, i) => (
                        <p key={`${col}-${i}`} className="font-mono text-[11px] text-muted-foreground">
                          {col}
                        </p>
                      ))}
                    </div>
                  )}
                </div>
              ))}
            </div>
          </SheetContent>
        </Sheet>

        {/* Variables sheet (corlix parity) */}
        <Sheet open={showVariables} onOpenChange={setShowVariables}>
          <SheetContent className="flex w-[440px] max-w-[90vw] flex-col px-0 sm:w-[440px]">
            <SheetHeader className="px-6">
              <SheetTitle>{t('dashboard.ui.variables')}</SheetTitle>
            </SheetHeader>
            <div className="min-h-0 flex-1 overflow-y-auto px-6">
              {detectedVars.length === 0 ? (
                <p className="text-sm text-muted-foreground">
                  <Trans i18nKey="dashboard.ui.noVariablesHint" values={{ variables: '{{variables}}', example: '{{ward}}' }} components={{ code: <code className="font-mono" /> }} />
                </p>
              ) : (
                detectedVars.map((v) => {
                  const def = varDefs[v] ?? { type: 'text' as const, label: v };
                  const boundFilterId = bindings[v];
                  const updateDef = (patch: Partial<WidgetVariableDef>) => setVarDefs((d) => ({ ...d, [v]: { ...def, ...patch } }));
                  // Same-type only, except the filter already bound: a saved mismatch stays
                  // selectable so it can be seen and corrected rather than silently dropped.
                  const pickableFilters = compatibleFilters(def.type, dashboardFilters, boundFilterId);
                  const boundFilter = dashboardFilters.find((f) => f.id === boundFilterId);
                  const typeMismatch = boundFilter != null && boundFilter.type !== def.type;
                  // The filter this binding names was deleted from the dashboard. Radix renders
                  // a blank trigger for a value with no matching item, which hid the problem
                  // completely, so the missing id gets an item of its own and says so.
                  const missingFilterId = boundFilterId != null && boundFilter == null ? boundFilterId : null;
                  const bareRangeToken = hasBareDateRangeToken(sqlText, v, def.type);
                  return (
                    <div key={v}>
                      <div className="-mx-6 border-b border-border" />
                      <div className="flex flex-wrap items-center gap-1 py-3">
                        {/* The tokens this variable actually resolves to. A date-range splits,
                            so heading it `{{v}}` would print the one token that cannot work. */}
                        {filterTokens({ id: v, type: def.type }).map((token) => (
                          <code key={token} className="rounded bg-muted px-1.5 py-0.5 font-mono text-xs">{`{{${token}}}`}</code>
                        ))}
                      </div>
                      {bareRangeToken && (
                        <p className="pb-3 text-xs text-destructive">{t('widgetEditor.bareRangeToken')}</p>
                      )}
                      <div className="-mx-6 border-b border-border" />
                      <div className="grid grid-cols-[auto_minmax(0,1fr)] items-center gap-x-3 gap-y-3 py-4">
                        <VarRow label={t('common.type')}>
                          {/* Type goes through setVariableType, not updateDef: choosing Date
                              Range on a `_from`/`_to` half has to land on the base name, or the
                              variable ends up with `period_from_from` tokens and no way back. */}
                          <Select
                            value={def.type}
                            onValueChange={(t) =>
                              setVarDefs((d) => setVariableType(d, v, t as WidgetVariableDef['type']))
                            }
                          >
                            <SelectTrigger aria-label={t('common.type')} className="h-7 text-xs">
                              <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                              <SelectItem value="text">{t('dashboard.ui.text')}</SelectItem>
                              <SelectItem value="number">{t('dashboard.ui.number')}</SelectItem>
                              <SelectItem value="date">{t('dashboard.ui.date')}</SelectItem>
                              <SelectItem value="date-range">{t('dashboard.ui.dateRange')}</SelectItem>
                            </SelectContent>
                          </Select>
                        </VarRow>

                        <VarRow label={t('dashboard.ui.label')}>
                          <Input aria-label={t('dashboard.ui.label')} value={def.label} onChange={(e) => updateDef({ label: e.target.value })} className="h-7 text-xs" placeholder={t('dashboard.ui.displayName')} />
                        </VarRow>

                        {def.type === 'text' && (
                          <>
                            <VarRow label={t('dashboard.ui.options')}>
                              <Input
                                aria-label={t('dashboard.ui.options')}
                                value={def.options?.join(', ') ?? ''}
                                onChange={(e) => {
                                  const val = e.target.value;
                                  updateDef({ options: val ? val.split(',').map((s) => s.trim()).filter(Boolean) : undefined });
                                }}
                                className="h-7 text-xs"
                                placeholder={t('dashboard.ui.optionsExample')}
                              />
                            </VarRow>
                            <VarRow label={t('dashboard.ui.optionsSql')}>
                              <Input
                                aria-label={t('dashboard.ui.optionsSql')}
                                value={def.optionsSql ?? ''}
                                onChange={(e) => updateDef({ optionsSql: e.target.value || undefined })}
                                className="h-7 font-mono text-xs"
                                placeholder={t('dashboard.ui.selectDistinctWardFrom')}
                              />
                            </VarRow>
                          </>
                        )}

                        <VarRow label={t('dashboard.ui.dashboardFilter')}>
                          <Select
                            value={boundFilterId ?? '__local__'}
                            onValueChange={(val) =>
                              setBindings((b) => {
                                const next = { ...b };
                                if (val && val !== '__local__') next[v] = val;
                                else delete next[v];
                                return next;
                              })
                            }
                          >
                            <SelectTrigger aria-label={t('dashboard.ui.dashboardFilter')} className="h-7 text-xs">
                              <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                              <SelectItem value="__local__">{t('dashboard.ui.localOnly')}</SelectItem>
                              {missingFilterId && (
                                <SelectItem value={missingFilterId}>
                                  {t('widgetEditor.missingFilter', { id: missingFilterId })}
                                </SelectItem>
                              )}
                              {pickableFilters.map((f) => (
                                <SelectItem key={f.id} value={f.id}>
                                  {f.label} ({f.id})
                                </SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                        </VarRow>
                        {missingFilterId && (
                          <p className="col-span-2 text-xs text-destructive">
                            {t('widgetEditor.missingFilterHelp')}
                          </p>
                        )}
                        {typeMismatch && (
                          <p className="col-span-2 text-xs text-destructive">
                            {t('widgetEditor.typeMismatch', { varType: def.type, filterType: boundFilter?.type })}
                          </p>
                        )}

                        <div className="col-span-2 -mx-6 border-b border-border" />

                        <VarRow label={t('dashboard.ui.testValue')}>
                          {def.type === 'date-range' ? (
                            <DateRangePicker
                              value={(testValues[v] as { from: string; to: string } | null) ?? null}
                              onChange={(val) => setTestValues((p) => ({ ...p, [v]: val }))}
                              placeholder={t('dashboard.ui.pickDateRange')}
                              className="h-7 w-full text-xs"
                            />
                          ) : def.type === 'date' ? (
                            <DatePicker
                              value={(testValues[v] as string) ?? null}
                              onChange={(val) => setTestValues((p) => ({ ...p, [v]: val }))}
                              placeholder={t('dashboard.ui.pickADate')}
                              className="h-7 text-xs"
                            />
                          ) : def.type === 'number' ? (
                            <Input
                              aria-label={t('dashboard.ui.testValue')}
                              type="number"
                              value={testValues[v] != null ? String(testValues[v]) : ''}
                              onChange={(e) => setTestValues((p) => ({ ...p, [v]: e.target.value ? Number(e.target.value) : null }))}
                              className="h-7 text-xs"
                              placeholder={t('dashboard.ui.enterTestValue')}
                            />
                          ) : (def.options?.length ?? 0) > 0 || (dynamicVarOptions[v]?.length ?? 0) > 0 ? (
                            <Select value={(testValues[v] as string) ?? '__all__'} onValueChange={(val) => setTestValues((p) => ({ ...p, [v]: val === '__all__' ? null : val }))}>
                              <SelectTrigger aria-label={t('dashboard.ui.testValue')} className="h-7 text-xs">
                                <SelectValue placeholder={t('dashboard.ui.all')} />
                              </SelectTrigger>
                              <SelectContent>
                                <SelectItem value="__all__">{t('dashboard.ui.all')}</SelectItem>
                                {(def.options ?? dynamicVarOptions[v] ?? []).map((o) => (
                                  <SelectItem key={o} value={o}>
                                    {o}
                                  </SelectItem>
                                ))}
                              </SelectContent>
                            </Select>
                          ) : (
                            <Input
                              aria-label={t('dashboard.ui.testValue')}
                              value={(testValues[v] as string) ?? ''}
                              onChange={(e) => setTestValues((p) => ({ ...p, [v]: e.target.value || null }))}
                              className="h-7 text-xs"
                              placeholder={t('dashboard.ui.enterTestValue')}
                            />
                          )}
                        </VarRow>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
            {detectedVars.length > 0 && (
              <div className="border-t border-border px-6 pt-3">
                <Button variant="ghost" size="sm" className="text-xs" onClick={() => setTestValues({})}>
                  {t('dashboard.ui.clearTestValues')}
                </Button>
              </div>
            )}
          </SheetContent>
        </Sheet>
      </DialogContent>
    </Dialog>
  );
}
