import { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { MoreHorizontal } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { TablePagination } from '@/components/ui/table-pagination';
import { StripedEmpty } from '@/components/ui/striped-empty';
import { LoadingState } from '@/components/ui/spinner';
import { approveCentralChanges, declineCentralChanges, fetchCentralChanges, type CentralChangesView, type PlanResult } from '@/api';
import { SettingsHeader } from './SettingsHeader';
import { CentralChangesSheet } from './CentralChangesSheet';
import { useSiteTime } from './useSiteTime';

// Central management slice 2, site side: the revision central sent, which a site administrator
// approves or declines. Nothing central sends changes this site any other way.

type Pending = 'approve' | 'decline' | null;

export function CentralChanges() {
  const { t } = useTranslation();
  const time = useSiteTime();
  const [view, setView] = useState<CentralChangesView | null>(null);
  const [loading, setLoading] = useState(true);
  const [errored, setErrored] = useState(false);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [pending, setPending] = useState<Pending>(null);
  const [busy, setBusy] = useState(false);
  const [page, setPage] = useState(0);
  const [pageSize, setPageSize] = useState(25);

  const load = useCallback(async () => {
    setLoading(true);
    setErrored(false);
    try {
      setView(await fetchCentralChanges());
    } catch {
      setErrored(true);
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => { void load(); }, [load]);

  const revision = view?.revision ?? null;
  const steps = view?.steps ?? [];
  const state = view?.state;
  const canApprove = state === 'waiting' || state === 'failed';
  const canDecline = state === 'waiting';
  // The permissions shown here are the ones approval acknowledges. A plugin that asks for more at
  // install time is refused by the server.
  const reviewed: Record<string, string[]> = {};
  for (const s of steps) if (s.kind === 'plugin') reviewed[s.id] = s.capabilities ?? [];
  const permissionLines = Object.entries(reviewed).filter(([, caps]) => caps.length > 0).map(([id, caps]) => `${id}: ${caps.join(', ')}`);

  const toastResult = (r: PlanResult) => {
    if (r.outcome === 'applied') return toast.success(t('centralChanges.toast.applied', { revision: r.revision }));
    if (r.outcome === 'declined') return toast.success(t('centralChanges.toast.declined', { revision: r.revision }));
    const bad = r.steps.find((s) => !s.ok);
    const where = bad ? `${bad.kind} ${bad.id} ${bad.to}: ${bad.error ?? ''}` : '';
    return toast.error(t('centralChanges.toast.failed', { revision: r.revision, where }));
  };

  const act = async (what: 'approve' | 'decline') => {
    if (revision === null) return;
    setPending(null);
    setBusy(true);
    try {
      toastResult(what === 'approve' ? await approveCentralChanges(revision, reviewed) : await declineCentralChanges(revision));
    } catch (e) {
      const conflict = (e as { conflict?: string }).conflict;
      if (conflict === 'busy') toast.info(t('centralChanges.toast.busy'));
      else if (conflict === 'stale') toast.info(t('centralChanges.toast.stale'));
      else toast.error((e as Error).message);
    } finally {
      setBusy(false);
      void load();
    }
  };

  const stateLabel = state ? t(`centralChanges.state.${state}`) : '';
  const changeCount = canApprove ? steps.length : (view?.result?.steps.length ?? 0);

  return (
    <>
      <div className="flex min-h-0 flex-1 flex-col">
        <SettingsHeader description={t('centralChanges.subtitle')} />
        <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
          {loading && <LoadingState className="flex-1" label={t('centralChanges.loading')} />}
          {!loading && errored && (
            <div className="flex flex-1 items-center justify-center px-6 text-center text-sm text-muted-foreground">{t('centralChanges.loadFailed')}</div>
          )}
          {!loading && !errored && revision === null && (
            <StripedEmpty className="flex-1">{t('centralChanges.none')}</StripedEmpty>
          )}
          {!loading && !errored && revision !== null && (
            <>
              <Table wrapperClassName="min-h-0 flex-1">
                <TableHeader className="sticky top-0 z-10 bg-background">
                  <TableRow>
                    <TableHead className="px-4">{t('centralChanges.revision')}</TableHead>
                    {/* Hidden on a phone, so the row's ⋯ stays on screen without scrolling sideways. */}
                    <TableHead className="hidden sm:table-cell">{t('centralChanges.received')}</TableHead>
                    <TableHead>{t('centralChanges.stateHead')}</TableHead>
                    <TableHead>{t('centralChanges.count')}</TableHead>
                    <TableHead className="w-16" />
                  </TableRow>
                </TableHeader>
                <TableBody className="[&_tr:last-child]:border-b">
                  {page === 0 && (
                    <TableRow>
                      <TableCell className="px-4 font-mono">{revision}</TableCell>
                      <TableCell className="hidden sm:table-cell">{view?.receivedAt ? <span title={time.exact(view.receivedAt)}>{time.ago(view.receivedAt)}</span> : '-'}</TableCell>
                      <TableCell>{stateLabel}</TableCell>
                      <TableCell>{changeCount}</TableCell>
                      <TableCell>
                        <div className="flex items-center justify-end">
                          <DropdownMenu>
                            <DropdownMenuTrigger asChild>
                              <Button variant="ghost" size="icon" disabled={busy} aria-label={t('centralChanges.actionsFor', { revision })}>
                                <MoreHorizontal className="h-4 w-4" />
                              </Button>
                            </DropdownMenuTrigger>
                            <DropdownMenuContent align="end">
                              <DropdownMenuItem onClick={() => setSheetOpen(true)}>{t('centralChanges.view')}</DropdownMenuItem>
                              {canApprove && <DropdownMenuItem onClick={() => setPending('approve')}>{t('centralChanges.approve')}</DropdownMenuItem>}
                              {canDecline && (
                                <DropdownMenuItem className="text-destructive focus:text-destructive" onClick={() => setPending('decline')}>
                                  {t('centralChanges.decline')}
                                </DropdownMenuItem>
                              )}
                            </DropdownMenuContent>
                          </DropdownMenu>
                        </div>
                      </TableCell>
                    </TableRow>
                  )}
                </TableBody>
              </Table>
              <TablePagination page={page} pageSize={pageSize} total={1} onPageChange={setPage} onPageSizeChange={(n) => { setPageSize(n); setPage(0); }} />
            </>
          )}
        </div>
      </div>

      <CentralChangesSheet view={view} open={sheetOpen} onOpenChange={setSheetOpen} />

      <ConfirmDialog
        open={pending === 'approve'}
        onOpenChange={(o) => { if (!o) setPending(null); }}
        title={t('centralChanges.confirmApproveTitle', { revision })}
        description={
          <span className="block space-y-2">
            <span className="block">{t('centralChanges.confirmApproveBody', { count: steps.length })}</span>
            {permissionLines.length > 0 && (
              <span className="block">
                <span className="block">{t('centralChanges.confirmPermissions')}</span>
                {/* Bounded and scrolling, so a long list never pushes the buttons off a phone screen. */}
                <span data-testid="confirm-permissions" className="mt-1 block max-h-[40dvh] overflow-y-auto">
                  {permissionLines.map((l) => <span key={l} className="block break-words font-mono text-xs">{l}</span>)}
                </span>
              </span>
            )}
          </span>
        }
        confirmLabel={t('centralChanges.approve')}
        cancelLabel={t('centralChanges.cancel')}
        onConfirm={() => void act('approve')}
      />
      <ConfirmDialog
        open={pending === 'decline'}
        onOpenChange={(o) => { if (!o) setPending(null); }}
        title={t('centralChanges.confirmDeclineTitle', { revision })}
        description={t('centralChanges.confirmDeclineBody')}
        confirmLabel={t('centralChanges.decline')}
        cancelLabel={t('centralChanges.cancel')}
        destructive
        onConfirm={() => void act('decline')}
      />
    </>
  );
}
