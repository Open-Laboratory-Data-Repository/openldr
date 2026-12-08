import { useEffect, useState } from 'react';
import { ArrowLeft, CheckCircle2, XCircle, Download, RefreshCw, MoreHorizontal } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { ReceiptHistory } from './receipt-history';
import {
  fetchWorkflowRuns,
  fetchWorkflowRun,
  downloadWorkflowArtifact,
  type WorkflowRunSummary,
  type ExecuteResponse,
  type NodeRunResult,
  type LogEntry,
} from '@/api';
import { outputBinaries } from '../../lib/output-binaries';
import { JsonView } from './json-view';
import { cn } from '@/lib/cn';
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetDescription } from '@/components/ui/sheet';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Table, TableHeader, TableBody, TableRow, TableHead, TableCell } from '@/components/ui/table';
import { Bleed } from '@/components/ui/bleed';
import { TablePagination } from '@/components/ui/table-pagination';
import { LoadingState } from '@/components/ui/spinner';
import { StripedEmpty } from '@/components/ui/striped-empty';

interface Props {
  open: boolean;
  workflowId: string;
  onClose: () => void;
}

const SOURCE_VARIANT: Record<WorkflowRunSummary['triggerSource'], string> = {
  manual: 'border-violet-500/40 text-violet-300',
  schedule: 'border-sky-500/40 text-sky-300',
  webhook: 'border-amber-500/40 text-amber-300',
  ingest: 'border-emerald-500/40 text-emerald-300',
  event: 'border-fuchsia-500/40 text-fuchsia-300',
};

/** What a run's data came to, where a node reported it. Absent means no node said. */
export interface RunCounts {
  mapped?: number;
  held?: number;
  persisted?: number;
}

const isCount = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

/**
 * Mapped and held rows from Map to FHIR nodes (their meta has `heldReasons`), persisted records
 * from Persist store nodes (their meta has `batchId`), and a loop node's `bodyCounts`, summed
 * over the run's nodes. Same shapes as `outcomeCounts` in @openldr/workflows.
 * Results carry no node kind, so the meta's shape tells them apart. Mapped is never persisted.
 */
export function runCounts(result: unknown): RunCounts {
  const out: RunCounts = {};
  const add = (k: keyof RunCounts, n: number) => (out[k] = (out[k] ?? 0) + n);
  for (const r of asExecuteResponse(result)?.results ?? []) {
    const meta = r.meta as Record<string, unknown> | null | undefined;
    if (!meta || typeof meta !== 'object') continue;
    if (Array.isArray(meta.heldReasons)) {
      if (isCount(meta.mapped)) add('mapped', meta.mapped);
      if (isCount(meta.held)) add('held', meta.held);
    }
    if (typeof meta.batchId === 'string' && isCount(meta.persisted)) add('persisted', meta.persisted);
    // A loop step reports what its body did over every pass (`outcomeCounts` in the engine).
    const body = meta.bodyCounts as RunCounts | undefined;
    if (body && typeof body === 'object') for (const k of ['mapped', 'held', 'persisted'] as const) if (isCount(body[k])) add(k, body[k]);
  }
  return out;
}

/** The run's execution status, and beside it how many rows were held when any were. */
export function RunStatus({ run }: { run: WorkflowRunSummary }) {
  const { t } = useTranslation();
  const held = runCounts(run.result).held ?? 0;
  return (
    <span className="inline-flex flex-wrap items-center gap-1.5">
      {run.status === 'completed' ? (
        <Badge variant="outline">{t('workflows.history.completed')}</Badge>
      ) : (
        <Badge variant="outline" className="border-destructive/40 text-destructive" title={run.error ?? ''}>
          {t('workflows.history.failed')}
        </Badge>
      )}
      {held > 0 && (
        <Badge variant="outline" className="border-amber-500/40 text-amber-400">
          {t('workflowRuns.held', { count: held })}
        </Badge>
      )}
    </span>
  );
}

/** Coerce the opaque `run.result` into the per-node execution shape, if present. */
function asExecuteResponse(result: unknown): ExecuteResponse | null {
  if (result && typeof result === 'object' && Array.isArray((result as { results?: unknown }).results)) {
    return result as ExecuteResponse;
  }
  return null;
}

export function RunHistoryDrawer({ open, workflowId, onClose }: Props) {
  const { t } = useTranslation();
  const [historyTab, setHistoryTab] = useState('runs');
  const [pageSize, setPageSize] = useState(25);
  const [page, setPage] = useState(0);
  const [runs, setRuns] = useState<WorkflowRunSummary[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string>();
  // Bump to re-run the list-load effect on demand (there's no live stream for recorded runs).
  const [reloadKey, setReloadKey] = useState(0);

  const [selected, setSelected] = useState<WorkflowRunSummary | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState<string>();

  // Reset to the list + first page whenever the drawer opens or the workflow changes.
  useEffect(() => {
    if (!open) return;
    setPage(0);
    setHistoryTab('runs');
    setSelected(null);
    setDetailError(undefined);
  }, [open, workflowId]);

  // Load the run list while open.
  useEffect(() => {
    if (!open) return;
    let active = true;
    setLoading(true);
    setError(undefined);
    // Fetch one extra row to know whether a "next page" exists (the server has no total count).
    fetchWorkflowRuns(workflowId, { limit: pageSize + 1, offset: page * pageSize })
      .then((res) => { if (active) { setRuns(res); setLoading(false); } })
      .catch(() => { if (active) { setError('Failed to load run history.'); setLoading(false); } });
    return () => { active = false; };
  }, [open, workflowId, page, pageSize, reloadKey]);

  const openRun = (run: WorkflowRunSummary) => {
    setSelected(run);
    setDetailLoading(true);
    setDetailError(undefined);
    fetchWorkflowRun(run.id)
      .then((full) => setSelected(full))
      .catch(() => setDetailError('Failed to load run detail.'))
      .finally(() => setDetailLoading(false));
  };

  // Refresh: re-fetch the open run's detail, or reload the list when showing it.
  const refresh = () => {
    if (selected) openRun(selected);
    else setReloadKey((k) => k + 1);
  };

  const hasNext = runs.length > pageSize;
  const pageRuns = hasNext ? runs.slice(0, pageSize) : runs;
  // Synthesize a total just large enough to keep the pager's Next button live.
  const pseudoTotal = page * pageSize + pageRuns.length + (hasNext ? 1 : 0);

  return (
    <Sheet open={open} onOpenChange={(o) => { if (!o) onClose(); }}>
      <SheetContent className="flex h-dvh w-[600px] flex-col gap-0 overflow-hidden p-0">
        <SheetHeader className="relative border-b border-border px-4 py-3">
          {historyTab === 'runs' && <DropdownMenu><DropdownMenuTrigger asChild><Button
            type="button"
            variant="ghost"
            size="icon"
            aria-label={t('common.actions')}
            className="absolute right-11 top-2.5 h-7 w-7 text-muted-foreground hover:text-foreground"
          >
            <MoreHorizontal className="h-4 w-4" />
          </Button></DropdownMenuTrigger><DropdownMenuContent align="end">
            <DropdownMenuItem disabled={loading || detailLoading} onSelect={refresh}><RefreshCw className="mr-2 h-4 w-4" />{t('workflowReceipts.refresh')}</DropdownMenuItem>
          </DropdownMenuContent></DropdownMenu>}
          <SheetTitle>
            {selected && historyTab === 'runs' ? (
              <Button variant="ghost"
                type="button"
                onClick={() => setSelected(null)}
                className="flex items-center gap-1.5 text-left text-sm hover:text-foreground"
              >
                <ArrowLeft className="h-4 w-4" />
                {t('workflows.history.title')}
              </Button>
            ) : (
              t('workflows.history.title')
            )}
          </SheetTitle>
          <SheetDescription className="break-all pr-8">{selected && historyTab === 'runs' ? selected.id : workflowId}</SheetDescription>
        </SheetHeader>
        <Tabs value={historyTab} onValueChange={setHistoryTab} className="flex min-h-0 flex-1 flex-col">
          <TabsList className="shrink-0 px-4">
            <TabsTrigger value="runs">{t('workflowReceipts.runs')}</TabsTrigger>
            <TabsTrigger value="receipts">{t('workflowReceipts.title')}</TabsTrigger>
          </TabsList>
          <TabsContent value="receipts" className="flex min-h-0 flex-1 flex-col data-[state=inactive]:hidden">
            <ReceiptHistory key={workflowId} workflowId={workflowId} />
          </TabsContent>
          <TabsContent value="runs" className="flex min-h-0 flex-1 flex-col data-[state=inactive]:hidden">
        {selected ? (
          <RunDetail run={selected} loading={detailLoading} error={detailError} />
        ) : (
          <div className="flex min-h-0 flex-1 flex-col">
            <div className="min-h-0 flex-1 overflow-auto">
              {loading ? (
                <LoadingState className="min-h-[16rem]" />
              ) : error ? (
                <div className="p-4 text-sm text-destructive">{error}</div>
              ) : pageRuns.length === 0 ? (
                <StripedEmpty className="min-h-[16rem]">{t('workflows.history.noRuns')}</StripedEmpty>
              ) : (
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>{t('workflows.history.source')}</TableHead>
                      <TableHead>{t('common.status')}</TableHead>
                      <TableHead>{t('workflows.history.started')}</TableHead>
                      <TableHead>{t('workflows.history.finished')}</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {pageRuns.map((r) => (
                      <TableRow key={r.id} className="cursor-pointer" onClick={() => openRun(r)}>
                        <TableCell>
                          <Badge variant="outline" className={cn(SOURCE_VARIANT[r.triggerSource])}>
                            {r.triggerSource}
                          </Badge>
                        </TableCell>
                        <TableCell>
                          <RunStatus run={r} />
                        </TableCell>
                        <TableCell className="whitespace-nowrap text-xs text-muted-foreground">
                          {new Date(r.startedAt).toLocaleString()}
                        </TableCell>
                        <TableCell className="whitespace-nowrap text-xs text-muted-foreground">
                          {new Date(r.finishedAt).toLocaleString()}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              )}
            </div>
            <TablePagination
              page={page}
              pageSize={pageSize}
              total={pseudoTotal}
              onPageChange={setPage}
              onPageSizeChange={(n) => { setPageSize(n); setPage(0); }}
            />
          </div>
        )}
          </TabsContent>
        </Tabs>
      </SheetContent>
    </Sheet>
  );
}

export function RunDetail({ run, loading, error }: { run: WorkflowRunSummary; loading: boolean; error?: string }) {
  const { t } = useTranslation();
  const exec = asExecuteResponse(run.result);
  const results: NodeRunResult[] = exec?.results ?? [];
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [tab, setTab] = useState<'output' | 'result' | 'logs'>('output');
  const [nodePage, setNodePage] = useState(0);
  const [nodePageSize, setNodePageSize] = useState(10);

  // Reset selection + tab when a different run is opened.
  useEffect(() => {
    setSelectedId(null);
    setTab('output');
    setNodePage(0);
  }, [run.id]);

  // Selected node: explicit click, else the first failed node, else the first node.
  const selected =
    results.find((r) => r.nodeId === selectedId) ??
    results.find((r) => r.status === 'error') ??
    results[0] ??
    null;

  const counts = runCounts(run.result);
  const countText = (['mapped', 'held', 'persisted'] as const)
    .filter((k) => counts[k] !== undefined)
    .map((k) => t(`workflowRuns.${k}`, { count: counts[k] }))
    .join(' · ');

  const selectedFiles = selected ? outputBinaries(selected.output) : [];
  const selectedLogs: LogEntry[] = selected?.logs ?? [];

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex flex-wrap items-center gap-3 border-b border-border px-4 py-3 text-xs text-muted-foreground">
        <span className="inline-flex items-center gap-1.5 font-medium">
          {run.status === 'completed' ? (
            <CheckCircle2 className="h-4 w-4 text-emerald-400" />
          ) : (
            <XCircle className="h-4 w-4 text-rose-400" />
          )}
          {run.status === 'completed' ? t('workflows.history.completed') : t('workflows.history.failed')}
        </span>
        <span>·</span>
        <span>{run.triggerSource}</span>
        <span>·</span>
        <span>{new Date(run.startedAt).toLocaleString()}</span>
        {countText && (
          <>
            <span>·</span>
            <span data-testid="run-counts">{countText}</span>
          </>
        )}
      </div>

      {run.error && (
        <div className="border-b border-border bg-rose-500/5 px-4 py-2 font-mono text-[11px] text-rose-400">
          {run.error}
        </div>
      )}

      {loading ? (
        <LoadingState className="min-h-[16rem]" />
      ) : error ? (
        <div className="p-4 text-sm text-destructive">{error}</div>
      ) : results.length === 0 ? (
        <StripedEmpty className="min-h-[16rem]">{t('workflows.history.noNodeResults')}</StripedEmpty>
      ) : (
        <>
          {/* Master: node table (edge-to-edge row rules via Bleed). */}
          <div className="px-4 pt-3">
            <Bleed>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>{t('workflows.execution.node')}</TableHead>
                    <TableHead>{t('common.type')}</TableHead>
                    <TableHead>{t('common.status')}</TableHead>
                    <TableHead className="text-right">{t('workflows.execution.duration')}</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {results.slice(nodePage * nodePageSize, (nodePage + 1) * nodePageSize).map((r) => (
                    <TableRow
                      key={r.nodeId}
                      className={cn(
                        'cursor-pointer',
                        selected?.nodeId === r.nodeId && 'bg-violet-500/15 hover:bg-violet-500/20',
                      )}
                      onClick={() => setSelectedId(r.nodeId)}
                    >
                      <TableCell>
                        <span className="text-foreground">{r.label ?? r.nodeId}</span>
                        {r.label && (
                          <span className="ml-1.5 font-mono text-[10px] text-muted-foreground/50">{r.nodeId}</span>
                        )}
                      </TableCell>
                      <TableCell className="text-muted-foreground">{r.type}</TableCell>
                      <TableCell>
                        <span
                          className={cn(
                            'inline-flex items-center rounded px-1.5 py-0.5 text-[10px] font-medium',
                            r.status === 'success'
                              ? 'bg-emerald-500/15 text-emerald-400'
                              : r.status === 'skipped'
                                ? 'bg-muted text-muted-foreground'
                                : 'bg-rose-500/15 text-rose-400',
                          )}
                          title={r.error ?? ''}
                        >
                          {r.status}
                        </span>
                      </TableCell>
                      <TableCell className="text-right font-mono text-muted-foreground">{r.durationMs}ms</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </Bleed>
            <Bleed>
              <TablePagination
                page={nodePage}
                pageSize={nodePageSize}
                total={results.length}
                onPageChange={setNodePage}
                onPageSizeChange={(n) => { setNodePageSize(n); setNodePage(0); }}
              />
            </Bleed>
          </div>

          {/* Detail: selected node's data. */}
          {selected && (
            <div className="flex min-h-0 flex-1 flex-col border-t border-border">
              <div className="flex gap-4 px-4 pt-2 text-[11px]">
                {(['output', 'result', 'logs'] as const).map((t) => (
                  <Button
                    key={t}
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => setTab(t)}
                    className={cn(
                      'h-auto rounded-none px-0 pb-1.5 text-[11px] font-normal capitalize hover:bg-transparent',
                      tab === t
                        ? 'border-b-2 border-violet-500 text-foreground'
                        : 'text-muted-foreground hover:text-foreground',
                    )}
                  >
                    {t}
                  </Button>
                ))}
              </div>
              <div className="border-b border-border" />
              <div className="min-h-0 flex-1 overflow-auto pt-2 pb-4">
                {tab === 'output' && (
                  <div className="space-y-2">
                    {selected.output == null ? (
                      <p className="px-4 text-xs italic text-muted-foreground/70">{t('workflows.history.noOutput')}</p>
                    ) : (
                      <JsonView data={selected.output} emptyLabel="" />
                    )}
                    {selectedFiles.map((f) => (
                      <Button
                        key={f.field}
                        type="button"
                        variant="ghost"
                        size="sm"
                        onClick={() => void downloadWorkflowArtifact(f.objectKey, f.fileName)}
                        className="h-auto gap-1.5 self-start px-2 py-1 text-xs font-medium text-violet-400 hover:bg-violet-500/10 hover:text-violet-300"
                      >
                        <Download className="h-3.5 w-3.5" />
                        {f.fileName}
                      </Button>
                    ))}
                  </div>
                )}
                {tab === 'result' &&
                  (selected.meta == null ? (
                    <p className="px-4 text-xs italic text-muted-foreground/70">{t('workflows.history.noResult')}</p>
                  ) : (
                    <JsonView data={selected.meta} emptyLabel="" />
                  ))}
                {tab === 'logs' &&
                  (selectedLogs.length === 0 ? (
                    <p className="px-4 text-xs italic text-muted-foreground/70">{t('workflows.history.noLogs')}</p>
                  ) : (
                    <div className="bg-muted px-4 py-2 font-mono text-[11px] leading-relaxed">
                      {selectedLogs.map((entry, i) => (
                        <div
                          key={`${entry.ts}-${i}`}
                          className={cn(
                            'whitespace-pre-wrap break-words py-0.5',
                            entry.level === 'error'
                              ? 'text-rose-600 dark:text-rose-400'
                              : entry.level === 'warn'
                                ? 'text-amber-600 dark:text-amber-400'
                                : entry.level === 'info'
                                  ? 'text-sky-600 dark:text-sky-400'
                                  : 'text-foreground',
                          )}
                        >
                          {entry.message}
                        </div>
                      ))}
                    </div>
                  ))}
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}
