import { useTranslation } from 'react-i18next';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import { MoreHorizontal, Workflow as WorkflowIcon } from 'lucide-react';
import { AppShell } from '@/shell/AppShell';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { Input } from '@/components/ui/input';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { TablePagination } from '@/components/ui/table-pagination';
import { StripedEmpty } from '@/components/ui/striped-empty';
import { EmptyState } from '@/components/ui/empty-state';
import { LoadFailed, LoadStale, useLoadErrorToast } from '@/components/ui/load-failed';
import { LoadingState } from '@/components/ui/spinner';
import { fetchWorkflows, createWorkflow, deleteWorkflow, duplicateWorkflow, resetWorkflow, setWorkflowEnabled, type Workflow } from '@/api';
import { droppedSecretKinds, workflowImportWithoutSecrets } from './workflow-import';

function newWorkflowId(): string {
  return `wf_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

function formatDate(iso: string | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString();
}

export function WorkflowList() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const fileRef = useRef<HTMLInputElement>(null);
  const [rows, setRows] = useState<Workflow[]>([]);
  const [loading, setLoading] = useState(true);
  // A failed load. Cleared only by a load that works, so a reload that fails the same way does not toast again.
  const [loadError, setLoadError] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(0);
  const [pageSize, setPageSize] = useState(25);
  const [pendingDelete, setPendingDelete] = useState<Workflow | null>(null);
  // Reset is the MORE destructive of the two — Delete is refused outright for these workflows,
  // while reset discards the operator's entire customised graph, garbage-collects the secret rows
  // the old graph referenced, and can rotate the webhook token. It gets the same confirmation.
  const [pendingReset, setPendingReset] = useState<Workflow | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try { setRows(await fetchWorkflows()); setLoadError(null); }
    catch (e) { setLoadError(`Failed to load workflows: ${e instanceof Error ? e.message : String(e)}`); }
    finally { setLoading(false); }
  }, []);
  useEffect(() => { void load(); }, [load]);
  useLoadErrorToast(loadError);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return q ? rows.filter((w) => w.name.toLowerCase().includes(q)) : rows;
  }, [rows, search]);

  const pageRows = filtered.slice(page * pageSize, page * pageSize + pageSize);

  const importJson = async (file: File | undefined) => {
    if (!file) return;
    try {
      const parsed: unknown = JSON.parse(await file.text());
      const prepared = workflowImportWithoutSecrets(parsed, newWorkflowId());
      if (!prepared) {
        toast.error(t('workflows.list.importBad'));
        return;
      }
      // A stored secret in the file belongs to the workflow it came from, so it is not carried over,
      // and the workflow is imported disabled until its secrets are set again.
      await createWorkflow(prepared.input);
      if (prepared.dropped.length > 0) {
        const kinds = droppedSecretKinds(prepared.dropped);
        const which = kinds.length > 1 ? 'Both' : kinds[0] === 'webhook secret' ? 'Secret' : 'Headers';
        toast.warning(t(`workflows.list.importedWithout${which}`, { name: prepared.input.name }));
      }
      await load();
      setPage(0);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : String(e));
    }
  };

  const exportWorkflow = (w: Workflow) => {
    const json = JSON.stringify({ name: w.name, description: w.description, definition: w.definition, enabled: w.enabled }, null, 2);
    const url = URL.createObjectURL(new Blob([json], { type: 'application/json' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = `${w.name}.workflow.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const onDuplicate = useCallback(async (w: Workflow) => {
    try {
      // The copy starts disabled with a fresh webhook secret, so it never takes the original's path.
      await duplicateWorkflow(w.id);
      toast.success(t('workflows.list.duplicated', { name: w.name }));
      await load();
    } catch (e) { toast.error(t('workflows.list.duplicateFailed', { error: e instanceof Error ? e.message : String(e) })); }
  }, [load]);

  // Turn a workflow on or off. Only `enabled` is sent, so a list loaded before another edit never
  // writes that edit back (review C7-1). The server refuses to enable a workflow whose webhook path
  // an enabled workflow already uses, and names it.
  const onToggle = useCallback(async (w: Workflow) => {
    const enabled = !w.enabled;
    try {
      await setWorkflowEnabled(w.id, enabled);
      toast.success(t(enabled ? 'workflows.list.nowEnabled' : 'workflows.list.nowDisabled', { name: w.name }));
      await load();
    } catch (e) { toast.error(t(enabled ? 'workflows.list.enableFailed' : 'workflows.list.disableFailed', { error: e instanceof Error ? e.message : String(e) })); }
  }, [load]);

  const onDelete = useCallback(async () => {
    if (!pendingDelete) return;
    const w = pendingDelete; setPendingDelete(null);
    try { await deleteWorkflow(w.id); await load(); }
    catch (e) { toast.error(t('workflows.list.deleteFailed', { error: e instanceof Error ? e.message : String(e) })); }
  }, [pendingDelete, load]);

  const onReset = useCallback(async () => {
    if (!pendingReset) return;
    const w = pendingReset; setPendingReset(null);
    try {
      const r = await resetWorkflow(w.id);
      if (r.secretPreserved) toast.success(t('workflows.list.restored', { name: w.name }));
      // Never swallow this: every external sender's token has just stopped working. The advice
      // has to be something the product can actually do — workflow secrets are write-only
      // (SEC-06: no reveal endpoint exists), so the placeholder token minted here can never be
      // read back and "give senders the new token" was impossible advice. Setting a fresh secret
      // on the trigger is the only route to a token the operator holds.
      else toast.warning(t('workflows.list.restoredNoSecret', { name: w.name }));
      await load();
    } catch (e) {
      toast.error(t('workflows.list.resetFailed', { error: e instanceof Error ? e.message : String(e) }));
    }
  }, [pendingReset, load]);

  return (
    <AppShell title={t('workflows.list.title')} fullBleed>
      <div className="flex min-h-0 flex-1 flex-col" data-testid="workflow-list">
        <div className="flex flex-col gap-2 border-b border-border px-3 py-2">
          <div className="flex flex-wrap items-center gap-2">
            <Input
              value={search}
              onChange={(event) => {
                setSearch(event.target.value);
                setPage(0);
              }}
              placeholder={t('workflows.list.search')}
              className="h-8 w-72 text-xs"
              aria-label={t('workflows.list.search')}
            />
            <div className="flex-1" />
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button size="sm" variant="outline" className="h-8 w-8 p-0" aria-label={t('workflows.list.actions')}>
                  <MoreHorizontal className="h-4 w-4" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuItem data-testid="workflow-new" onClick={() => navigate('/workflows/new')}>{t('common.new')}</DropdownMenuItem>
                <DropdownMenuItem data-testid="workflow-import" onClick={() => fileRef.current?.click()}>{t('common.import')}</DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
            <input
              ref={fileRef}
              type="file"
              accept="application/json,.json"
              className="hidden"
              aria-label={t('workflows.list.importJson')}
              onChange={(event) => {
                const file = event.target.files?.[0];
                event.target.value = '';
                void importJson(file);
              }}
            />
          </div>
        </div>

        <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
          {!loading && loadError && rows.length > 0 && <LoadStale />}
          <Table wrapperClassName={pageRows.length > 0 ? 'min-h-0 flex-1' : undefined}>
            <TableHeader className="sticky top-0 z-10 bg-background">
              <TableRow>
                <TableHead>{t('common.name')}</TableHead>
                <TableHead>{t('common.status')}</TableHead>
                <TableHead>{t('workflows.datasets.updated')}</TableHead>
                <TableHead className="w-16" />
              </TableRow>
            </TableHeader>
            {!loading && pageRows.length > 0 && (
            <TableBody className="[&_tr:last-child]:border-b">
                {pageRows.map((w) => (
                  <TableRow key={w.id} className="cursor-pointer transition-colors hover:bg-[rgba(70,130,180,0.08)]" onClick={() => navigate(`/workflows/${w.id}`)}>
                    <TableCell>
                      <span className="font-medium" data-testid={`open-${w.id}`}>{w.name}</span>
                    </TableCell>
                    <TableCell>
                      <Badge variant={w.enabled ? 'default' : 'outline'}>{w.enabled ? t('workflows.list.enabled') : t('workflows.list.disabled')}</Badge>
                    </TableCell>
                    <TableCell className="text-xs text-muted-foreground">{formatDate(w.updatedAt)}</TableCell>
                    <TableCell onClick={(event) => event.stopPropagation()}>
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <Button variant="ghost" size="icon" aria-label={t('workflows.list.actionsFor', { name: w.name })}>
                            <MoreHorizontal className="h-4 w-4" />
                          </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end">
                          <DropdownMenuItem onClick={() => navigate(`/workflows/${w.id}`)}>{t('workflows.list.open')}</DropdownMenuItem>
                          <DropdownMenuItem data-testid={`toggle-${w.id}`} onClick={() => { void onToggle(w); }}>{w.enabled ? t('workflows.list.disable') : t('workflows.list.enable')}</DropdownMenuItem>
                          <DropdownMenuItem data-testid={`duplicate-${w.id}`} onClick={() => { void onDuplicate(w); }}>{t('common.duplicate')}</DropdownMenuItem>
                          <DropdownMenuItem data-testid={`export-${w.id}`} onClick={() => exportWorkflow(w)}>{t('common.export')}</DropdownMenuItem>
                          {w.protected ? (
                            <DropdownMenuItem data-testid={`reset-${w.id}`} onClick={() => setPendingReset(w)}>
                              {t('workflows.list.resetDefault')}
                            </DropdownMenuItem>
                          ) : (
                            <DropdownMenuItem data-testid={`delete-${w.id}`} onClick={() => setPendingDelete(w)}>
                              {t('common.delete')}
                            </DropdownMenuItem>
                          )}
                        </DropdownMenuContent>
                      </DropdownMenu>
                    </TableCell>
                  </TableRow>
                ))}
            </TableBody>
            )}
          </Table>
          {loading && <LoadingState className="flex-1" label={t('common.loading')} />}
          {!loading && loadError && rows.length === 0 && <LoadFailed />}
          {!loading && !(loadError && rows.length === 0) && pageRows.length === 0 && (
            search ? (
              <StripedEmpty className="flex-1">{t('workflows.list.noMatch')}</StripedEmpty>
            ) : (
              <EmptyState icon={<WorkflowIcon className="h-6 w-6" />} title={t('workflows.list.empty')} />
            )
          )}
        </div>

        <TablePagination
          page={page}
          pageSize={pageSize}
          total={filtered.length}
          onPageChange={setPage}
          onPageSizeChange={(size) => {
            setPageSize(size);
            setPage(0);
          }}
          leftSlot={<span className="text-muted-foreground">{t('workflows.list.workflowCount', { count: filtered.length })}</span>}
        />

        <ConfirmDialog
          open={pendingDelete !== null}
          onOpenChange={(o) => { if (!o) setPendingDelete(null); }}
          title={t('workflows.list.deleteTitle', { name: pendingDelete?.name ?? '' })}
          description={t('workflows.list.deleteBody')}
          confirmLabel={t('common.delete')}
          destructive
          onConfirm={() => { void onDelete(); }}
        />

        <ConfirmDialog
          open={pendingReset !== null}
          onOpenChange={(o) => { if (!o) setPendingReset(null); }}
          title={t('workflows.list.resetTitle', { name: pendingReset?.name ?? '' })}
          description={t('workflows.list.resetBody')}
          confirmLabel={t('workflows.list.resetConfirm')}
          destructive
          onConfirm={() => { void onReset(); }}
        />
      </div>
    </AppShell>
  );
}
