import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { AppShell } from '../shell/AppShell';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
} from '@/components/ui/dropdown-menu';
import { Select, SelectTrigger, SelectValue, SelectContent, SelectItem } from '@/components/ui/select';
import { Separator } from '@/components/ui/separator';
import { cn } from '@/lib/cn';
import { Plus, Pencil, Check, SlidersHorizontal, MoreHorizontal, Download, Upload, RefreshCw, Trash2, LayoutDashboard, Share2 } from 'lucide-react';
import { listDashboards, createDashboard, saveDashboard, deleteDashboard, fetchClientConfig, type Dashboard, type DashboardFilterDef, type WidgetConfig } from '../api';
import { useDashboardStore } from './store';
import { DashboardGrid } from './DashboardGrid';
import { PluginWidgets } from '@/plugins/PluginWidgets';
import { DashboardFilterBar } from './filters/DashboardFilterBar';
import { DashboardFilterEditor } from './filters/DashboardFilterEditor';
import { exportDashboard, importDashboard, uniqueName } from './io';
import { WidgetEditorDialog } from './editor/WidgetEditorDialog';
import { StripedEmpty } from '@/components/ui/striped-empty';
import { LoadFailed } from '@/components/ui/load-failed';
import { LoadingState } from '@/components/ui/spinner';
import { toast } from 'sonner';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { QueryNameSheet } from '../query/workspace/QueryNameSheet';
import { randomId } from '@/lib/random-id';
import { useAuth } from '@/auth/AuthProvider';
import { ShareSheet } from './ShareSheet';

function defaultsFor(filters: DashboardFilterDef[]): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const f of filters) {
    if (f.type === 'date-range') {
      if (f.defaultRange?.from || f.defaultRange?.to) out[f.id] = f.defaultRange;
    } else if (f.defaultValue != null && f.defaultValue !== '') {
      out[f.id] = f.defaultValue;
    }
  }
  return out;
}

export function DashboardPage() {
  const { t } = useTranslation();
  const { current, editing, dirty, setCurrent, setEditing, markClean, addWidget, updateWidget, removeWidget } = useDashboardStore();
  // Only the owner or an admin may share a dashboard; the server checks the same (roles part 2).
  const { user, hasCapability } = useAuth();
  const mayShare = !!current && (hasCapability('roles.manage') || (!!user && current.ownerId === user.id));
  // Editing runs free-form queries, which need dashboards.edit; a viewer who could enter edit mode
  // would lose their widgets to 403s (review DS2). Creating and importing need dashboards.create.
  const mayEdit = hasCapability('dashboards.edit');
  const mayCreate = hasCapability('dashboards.create');
  const [shareOpen, setShareOpen] = useState(false);
  const [all, setAll] = useState<Dashboard[]>([]);
  const [values, setValues] = useState<Record<string, unknown>>({});
  const [editorOpen, setEditorOpen] = useState(false);
  const [editingWidget, setEditingWidget] = useState<WidgetConfig | undefined>(undefined);
  const [filterEditorOpen, setFilterEditorOpen] = useState(false);
  const [sqlEnabled, setSqlEnabled] = useState(false);
  // What the page shows while it has no dashboard: still loading, an empty list, or a failed load.
  // Load and action failures go in a toast, never in a line written into the page.
  const [listState, setListState] = useState<'loading' | 'empty' | 'failed'>('loading');
  const [creating, setCreating] = useState(false);
  const creatingRef = useRef(false);
  const [deleteConfirmOpen, setDeleteConfirmOpen] = useState(false);
  const [renameOpen, setRenameOpen] = useState(false);
  // Bumping this remounts the widget grid, which re-runs every widget's query — a refresh.
  const [refreshKey, setRefreshKey] = useState(0);
  const saveTimer = useRef<ReturnType<typeof setTimeout>>();
  const fileInput = useRef<HTMLInputElement>(null);

  const handleExport = () => {
    if (!current) return;
    const blob = new Blob([exportDashboard(current)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${current.name.replace(/[^a-z0-9-_]+/gi, '_')}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const importAndSelect = async (raw: unknown) => {
    try {
      const imported = importDashboard(raw, all.map((d) => d.name));
      const created = await createDashboard(imported);
      setAll((prev) => [...prev, created]);
      setCurrent(created);
    } catch (e) {
      toast.error(t('dashboard.importFailed', { error: String((e as Error).message ?? e) }));
    }
  };

  const handleImportFile = async (file: File) => {
    try {
      await importAndSelect(JSON.parse(await file.text()));
    } catch (e) {
      toast.error(t('dashboard.importFailed', { error: String((e as Error).message ?? e) }));
    }
  };

  const handleNewDashboard = async () => {
    if (creatingRef.current || editorOpen || filterEditorOpen || useDashboardStore.getState().dirty) return;
    creatingRef.current = true;
    setCreating(true);
    const name = uniqueName(t('dashboard.newDashboard'), all.map((d) => d.name));
    const blank: Dashboard = {
      id: randomId(),
      ownerId: null,
      name,
      layout: [],
      widgets: [],
      filters: [],
      refreshIntervalSec: 0,
      isDefault: false,
    };
    try {
      const created = await createDashboard(blank);
      setAll((prev) => [...prev, created]);
      if (!useDashboardStore.getState().dirty) {
        setCurrent(created);
        setEditing(true);
      }
      toast.success(t('dashboard.created', { name: created.name }));
    } catch (e) {
      toast.error(t('dashboard.createFailed', { error: String((e as Error).message ?? e) }));
    } finally {
      creatingRef.current = false;
      setCreating(false);
    }
  };

  const handleDeleteDashboard = async () => {
    if (!current) return;
    const deleted = current;
    try {
      await deleteDashboard(deleted.id);
      const rest = all.filter((d) => d.id !== deleted.id);
      setAll(rest);
      setEditing(false);
      if (rest.length > 0) setCurrent(rest[0]);
      else {
        setCurrent(null);
        setListState('empty');
      }
    } catch (e) {
      toast.error(String((e as Error).message ?? e));
    }
  };

  const fileInputEl = (
    <input
      ref={fileInput}
      type="file"
      aria-label={t('dashboard.importDashboard')}
      accept="application/json,.json"
      className="hidden"
      onChange={(e) => {
        const f = e.target.files?.[0];
        if (f) handleImportFile(f);
        e.target.value = '';
      }}
    />
  );

  useEffect(() => {
    fetchClientConfig()
      .then((c) => setSqlEnabled(c.dashboardSqlEnabled))
      .catch(() => {});
  }, []);

  useEffect(() => {
    // The vetted sample dashboard is server-seeded (id `default`), so we no longer POST a seed
    // from the client. If the list is genuinely empty (seed didn't run), the page falls through
    // to its empty/loading state gracefully instead of authoring a dashboard here.
    // Only the live request may change the page or toast, so React's development double-run
    // of this effect cannot toast one failure twice.
    let live = true;
    listDashboards()
      .then((list) => {
        if (!live) return;
        setAll(list);
        if (list.length > 0) setCurrent(list[0]);
        else setListState('empty');
      })
      .catch((e) => {
        if (!live) return;
        setListState('failed');
        toast.error(String(e.message ?? e));
      });
    return () => { live = false; };
  }, []);

  // Seed filter values from each filter's default whenever the active dashboard or its
  // filter set changes, so SQL widgets render with the default-bound values on first load.
  useEffect(() => {
    if (!current) return;
    setValues(defaultsFor(current.filters));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [current?.id, JSON.stringify(current?.filters)]);

  // Debounced auto-save while editing.
  useEffect(() => {
    if (!editing || !dirty || !current) return;
    clearTimeout(saveTimer.current);
    saveTimer.current = setTimeout(() => {
      saveDashboard(current)
        .then(() => markClean())
        .catch((e) => toast.error(String(e.message ?? e)));
    }, 1500);
    return () => clearTimeout(saveTimer.current);
  }, [editing, dirty, current]);

  if (!current) {
    return (
      <AppShell title={t('nav.dashboard')} fullBleed>
        <div className="ui-scope flex min-h-0 flex-1 flex-col">
          {listState === 'empty' ? (
            <StripedEmpty>
              <div className="flex flex-col items-center gap-3 text-center">
                <LayoutDashboard className="h-6 w-6 text-muted-foreground" />
                <p className="text-sm font-medium">{t('dashboard.emptyTitle')}</p>
                <p className="max-w-sm text-xs text-muted-foreground">{t('dashboard.emptyBody')}</p>
                {/* Creating and importing need dashboards.create, as in the menu (review DS2). */}
                {mayCreate ? (
                  <div className="flex items-center gap-2 pt-1">
                    <Button disabled={creating} onClick={() => void handleNewDashboard()}>{t('dashboard.newDashboard')}</Button>
                    <Button variant="secondary" className="bg-secondary text-secondary-foreground hover:bg-secondary/80" onClick={() => fileInput.current?.click()}>
                      {t('dashboard.importDashboard')}
                    </Button>
                  </div>
                ) : null}
              </div>
            </StripedEmpty>
          ) : listState === 'failed' ? (
            <LoadFailed message={t('dashboard.loadFailed')} />
          ) : (
            <LoadingState label={t('common.loading')} />
          )}
        </div>
        {fileInputEl}
      </AppShell>
    );
  }

  return (
    <AppShell title={t('nav.dashboard')} fullBleed>
      <div className="ui-scope flex min-h-full flex-col overflow-y-auto">
        <div className="flex items-center justify-between px-4 py-3">
          <Select value={current.id} onValueChange={(id) => setCurrent(all.find((d) => d.id === id)!)}>
            <SelectTrigger aria-label={t('dashboard.ui.dashboard')} className="w-56">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {all.map((d) => (
                <SelectItem key={d.id} value={d.id}>
                  {d.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <div className="flex items-center gap-1">
          <Button
            size="icon"
            variant="ghost"
            aria-label={t('common.refresh')}
            title={t('common.refresh')}
            className="h-8 w-8 text-muted-foreground"
            onClick={() => setRefreshKey((k) => k + 1)}
          >
            <RefreshCw className="h-4 w-4" />
          </Button>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button size="icon" variant="ghost" aria-label={t('dashboard.ui.dashboardMenu')} className="h-8 w-8">
                <MoreHorizontal className="h-4 w-4" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              {mayCreate ? (
                <DropdownMenuItem disabled={creating || dirty || editorOpen || filterEditorOpen} onSelect={() => void handleNewDashboard()}>
                  <Plus className="mr-2 h-4 w-4" />
                  {t(creating ? 'dashboard.creating' : 'dashboard.newDashboard')}
                </DropdownMenuItem>
              ) : null}
              {dirty && <p className="max-w-56 px-2 py-1 text-xs text-muted-foreground">{t('dashboard.waitForSave')}</p>}
              {mayEdit ? (
                <DropdownMenuItem disabled={creating || dirty} onSelect={() => setRenameOpen(true)}>
                  <Pencil className="mr-2 h-4 w-4" />
                  {t('dashboard.rename')}
                </DropdownMenuItem>
              ) : null}
              {mayShare ? (
                <DropdownMenuItem disabled={creating || dirty} onSelect={() => setShareOpen(true)}>
                  <Share2 className="mr-2 h-4 w-4" />
                  {t('dashboard.share.menu')}
                </DropdownMenuItem>
              ) : null}
              <DropdownMenuSeparator />
              {editing ? (
                <>
                  <DropdownMenuItem
                    disabled={creating}
                    onSelect={() => {
                      if (creatingRef.current) return;
                      setEditingWidget(undefined);
                      setEditorOpen(true);
                    }}
                  >
                    <Plus className="mr-2 h-4 w-4" />
                    {t('dashboard.ui.addWidget')}
                  </DropdownMenuItem>
                  <DropdownMenuItem disabled={creating} onSelect={() => { if (!creatingRef.current) setFilterEditorOpen(true); }}>
                    <SlidersHorizontal className="mr-2 h-4 w-4" />
                    {t('dashboard.ui.editFilters')}
                  </DropdownMenuItem>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem
                    onSelect={() => {
                      if (current)
                        saveDashboard(current).then(() => {
                          markClean();
                          setEditing(false);
                        });
                    }}
                  >
                    <Check className="mr-2 h-4 w-4" />
                    {t('common.done')}
                  </DropdownMenuItem>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem
                    className="text-destructive focus:text-destructive"
                    onSelect={() => setDeleteConfirmOpen(true)}
                  >
                    <Trash2 className="mr-2 h-4 w-4" />
                    {t('dashboard.delete')}
                  </DropdownMenuItem>
                </>
              ) : mayEdit ? (
                <DropdownMenuItem onSelect={() => setEditing(true)}>
                  <Pencil className="mr-2 h-4 w-4" />
                  {t('common.edit')}
                </DropdownMenuItem>
              ) : null}
              <DropdownMenuSeparator />
              <DropdownMenuItem onSelect={handleExport}>
                <Download className="mr-2 h-4 w-4" />
                {t('dashboard.exportDashboard')}
              </DropdownMenuItem>
              {mayCreate ? (
                <DropdownMenuItem onSelect={() => fileInput.current?.click()}>
                  <Upload className="mr-2 h-4 w-4" />
                  {t('dashboard.importDashboard')}
                </DropdownMenuItem>
              ) : null}
            </DropdownMenuContent>
          </DropdownMenu>
          </div>
          {fileInputEl}
        </div>
        <Separator />
        {current.filters.length > 0 && (
          <>
            <div className="px-4 py-3">
              <DashboardFilterBar filters={current.filters} values={values} onChange={setValues} savedDashboardId={dirty ? undefined : current.id} />
            </div>
            <Separator />
          </>
        )}
        <div className={cn('flex-1', editing && 'dash-edit-bg')}>
          <DashboardGrid
            key={refreshKey}
            filterValues={values}
            onEdit={(id) => {
              if (creatingRef.current) return;
              setEditingWidget(current.widgets.find((w) => w.id === id));
              setEditorOpen(true);
            }}
          />
        </div>
        {/* Plugin cards: a row of their own under the grid, not part of the user's layout. */}
        <PluginWidgets />
      </div>
      {editorOpen && (
        <WidgetEditorDialog
          open
          initial={editingWidget}
          sqlEnabled={sqlEnabled}
          dashboardFilters={current.filters}
          onClose={() => {
            setEditorOpen(false);
            setEditingWidget(undefined);
          }}
          onSave={(w) => {
            if (editingWidget) updateWidget(w);
            else addWidget(w);
            setEditorOpen(false);
            setEditingWidget(undefined);
          }}
          onDelete={
            editingWidget
              ? () => {
                  removeWidget(editingWidget.id);
                  setEditorOpen(false);
                  setEditingWidget(undefined);
                }
              : undefined
          }
        />
      )}
      {filterEditorOpen && current && (
        <DashboardFilterEditor
          open
          filters={current.filters}
          onClose={() => setFilterEditorOpen(false)}
          onSave={(f) => useDashboardStore.getState().setFilters(f)}
        />
      )}
      {renameOpen && current && (
        <QueryNameSheet
          initialName={current.name}
          title={t('dashboard.renameTitle')}
          description={t('dashboard.renameDescription')}
          onClose={() => setRenameOpen(false)}
          onSave={async (name) => {
            // Saved at once, not through the edit-mode auto-save, so a rename outside edit mode sticks.
            const saved = await saveDashboard({ ...current, name });
            setCurrent(saved);
            setAll((prev) => prev.map((d) => (d.id === saved.id ? saved : d)));
          }}
        />
      )}
      {current ? <ShareSheet dashboardId={current.id} open={shareOpen} onOpenChange={setShareOpen} /> : null}
      <ConfirmDialog
        open={deleteConfirmOpen}
        onOpenChange={setDeleteConfirmOpen}
        title={t('dashboard.deleteConfirmTitle')}
        description={t('dashboard.deleteConfirmBody')}
        confirmLabel={t('dashboard.deleteDashboard')}
        destructive
        onConfirm={() => {
          setDeleteConfirmOpen(false);
          void handleDeleteDashboard();
        }}
      />
    </AppShell>
  );
}
