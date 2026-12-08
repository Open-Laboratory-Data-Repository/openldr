// apps/studio/src/query/workspace/QueryTab.tsx
import { useEffect, useState } from 'react';
import { Play, MoreHorizontal, SlidersHorizontal } from 'lucide-react';
import { queryApi, type ConnectorRef, type RunResult } from '../api';
import { useQueryStore, type QueryTab as QueryTabModel } from '../store';
import { SqlEditor } from './SqlEditor';
import { ResultsGrid } from './ResultsGrid';
import { toast } from 'sonner';
import { useTranslation } from 'react-i18next';
import { RunParamsSheet } from '../params/RunParamsSheet';
import { ParametersEditor } from '../params/ParametersEditor';
import { TablePagination } from '@/components/ui/table-pagination';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { TooltipProvider } from '@/components/ui/tooltip';
import { StatusIcon, IconButton, Sep, type RunStatus } from './toolbar-bits';
import { Button } from '@/components/ui/button';
import { DropdownMenu, DropdownMenuTrigger, DropdownMenuContent, DropdownMenuItem } from '@/components/ui/dropdown-menu';
import { QueryNameSheet } from './QueryNameSheet';
import { useAuth } from '@/auth/AuthProvider';

export function QueryTab({ tab }: { tab: QueryTabModel }): JSX.Element {
  const { t } = useTranslation();
  const patchQuery = useQueryStore((s) => s.patchQuery);
  const [connectors, setConnectors] = useState<ConnectorRef[]>([]);
  const [result, setResult] = useState<RunResult | null>(null);
  const [status, setStatus] = useState<RunStatus>('idle');
  const [error, setError] = useState<string | null>(null);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [paramsOpen, setParamsOpen] = useState(false);
  const [editorFrac, setEditorFrac] = useState(0.5);
  const [page, setPage] = useState(0);
  const [pageSize, setPageSize] = useState(50);
  const [lastValues, setLastValues] = useState<Record<string, unknown>>({});
  const [nameOpen, setNameOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  // Changing a saved query needs query.manage (demo.4 item 13). Without it, Save makes a copy.
  const canManage = useAuth().hasCapability('query.manage');
  const copying = !!tab.customQueryId && !canManage;

  useEffect(() => { queryApi.connectors().then(setConnectors); }, []);

  const execute = async (values: Record<string, unknown>, p = 0, size = pageSize) => {
    if (!tab.connectorId) { setStatus('error'); setError('Select a connector first.'); return; }
    if (!tab.sql.trim()) { setStatus('error'); setError('Write a query in the editor, then Run.'); return; }
    setError(null); setLastValues(values); setPage(p);
    try {
      const r = await queryApi.run({ connectorId: tab.connectorId, sql: tab.sql, params: tab.params, values, limit: size, offset: p * size });
      setResult(r); setStatus('ok');
    } catch (e) {
      // Drop the last good result: left on screen, it reads as the answer to the query that failed.
      setResult(null); setStatus('error'); setError((e as Error).message);
    }
  };

  const onRun = () => { if (tab.params.length > 0) setSheetOpen(true); else void execute({}, 0); };

  const persist = async (name: string) => {
    const input = { name, connectorId: tab.connectorId ?? '', sql: tab.sql, params: tab.params };
    setSaving(true);
    try {
      if (tab.customQueryId && !copying) await queryApi.update(tab.customQueryId, input);
      else { const { id } = await queryApi.create(input); patchQuery(tab.id, { customQueryId: id }); }
      patchQuery(tab.id, { title: name, dirty: false });
      useQueryStore.getState().refreshSavedQueries();
      toast.success(t('query.savedToast', { name }));
    } finally { setSaving(false); }
  };

  const save = () => {
    if (saving) return;
    if (!tab.customQueryId || copying) { setNameOpen(true); return; }
    void persist(tab.title).catch((cause: unknown) => {
      const message = cause instanceof Error ? cause.message : String(cause);
      setStatus('error'); setError(message); toast.error(message);
    });
  };

  const saveName = async (name: string) => {
    if (!tab.customQueryId || copying) return persist(name);
    setSaving(true);
    try {
      await queryApi.update(tab.customQueryId, { name });
      patchQuery(tab.id, { title: name });
      useQueryStore.getState().refreshSavedQueries();
      toast.success(t('query.savedToast', { name }));
    } finally { setSaving(false); }
  };

  const statusMessage = status === 'ok'
    ? t('query.ranRows', { count: result?.rowCount ?? 0 })
    : status === 'error'
      ? (error ?? 'Query failed.')
      : 'Write a query in the editor, then Run.';

  return (
    <div className="flex h-full min-w-0 flex-col">
      <div className="flex min-w-0 flex-col" style={{ height: `${editorFrac * 100}%` }}>
        <TooltipProvider delayDuration={150}>
          <div className="flex items-center gap-2 px-3 py-2">
            <StatusIcon status={status} message={statusMessage} />
            <span className="sr-only" role="status" aria-live="polite">{statusMessage}</span>
            <Select value={tab.connectorId ?? ''} onValueChange={(v) => patchQuery(tab.id, { connectorId: v, dirty: true })}>
              <SelectTrigger aria-label={t('query.connector')} className="h-8 w-56 text-xs"><SelectValue placeholder={t('query.selectConnector')} /></SelectTrigger>
              <SelectContent>
                {connectors.map((c) => <SelectItem key={c.id} value={c.id}>{c.name}</SelectItem>)}
              </SelectContent>
            </Select>
            <div className="flex-1" />
            <IconButton icon={<SlidersHorizontal className="h-4 w-4" />} label={t('query.parameters')} onClick={() => setParamsOpen(true)} />
            <Sep />
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="ghost" size="icon" className="h-8 w-8 shrink-0" aria-label={t('query.actions')}>
                  <MoreHorizontal className="h-4 w-4" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuItem disabled={saving} onSelect={save}>{t('query.save')}</DropdownMenuItem>
                {!copying && <DropdownMenuItem disabled={saving} onSelect={() => setNameOpen(true)}>{t('query.rename')}</DropdownMenuItem>}
              </DropdownMenuContent>
            </DropdownMenu>
            <Sep />
            <IconButton icon={<Play className="h-4 w-4" />} label={t('query.run')} onClick={onRun} />
          </div>
        </TooltipProvider>
        <div className="min-h-0 min-w-0 flex-1 border-y border-border">
          <SqlEditor value={tab.sql} onChange={(v) => { patchQuery(tab.id, { sql: v, dirty: true }); setStatus('idle'); }} onRun={onRun} />
        </div>
      </div>
      <div className="h-1 cursor-row-resize bg-border" onMouseDown={(e) => {
        const box = (e.currentTarget.parentElement as HTMLElement).getBoundingClientRect();
        const move = (ev: MouseEvent) => setEditorFrac(Math.max(0.2, Math.min(0.8, (ev.clientY - box.top) / box.height)));
        const up = () => { window.removeEventListener('mousemove', move); window.removeEventListener('mouseup', up); };
        window.addEventListener('mousemove', move); window.addEventListener('mouseup', up);
      }} />
      <div className="flex min-h-0 min-w-0 flex-1 flex-col">
        {status === 'error' && error && !result ? (
          <div role="alert" className="min-h-0 min-w-0 flex-1 overflow-auto whitespace-pre-wrap break-words px-4 py-3 font-mono text-xs text-destructive">{error}</div>
        ) : (
          <div className="min-h-0 min-w-0 flex-1"><ResultsGrid result={result} /></div>
        )}
        {result && (
          <TablePagination
            page={page}
            pageSize={pageSize}
            total={result.total ?? null}
            rowCount={result.rowCount}
            hasMore={result.hasMore}
            onPageChange={(p) => void execute(lastValues, p)}
            onPageSizeChange={(n) => { setPageSize(n); void execute(lastValues, 0, n); }}
            leftSlot={<span className="text-muted-foreground">{t('query.resultSummary', { count: result.rowCount, ms: result.ms })}</span>}
          />
        )}
      </div>
      {nameOpen && <QueryNameSheet initialName={copying ? t('query.copyName', { name: tab.title }) : tab.title} onClose={() => setNameOpen(false)} onSave={saveName} />}
      <RunParamsSheet open={sheetOpen} onClose={() => setSheetOpen(false)} params={tab.params}
        connectorId={tab.connectorId ?? ''} onRun={(values) => { setSheetOpen(false); void execute(values, 0); }} />
      <ParametersEditor open={paramsOpen} parameters={tab.params} onClose={() => setParamsOpen(false)}
        onSave={(p) => { patchQuery(tab.id, { params: p, dirty: true }); setParamsOpen(false); }} />
    </div>
  );
}
