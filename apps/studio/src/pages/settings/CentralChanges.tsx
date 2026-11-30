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
import { approveCentralChanges, approveCentralJob, declineCentralJob, type CentralJobRow, declineCentralChanges, fetchCentralChanges, type CentralChangesView, type PlanResult, type UpdateStarted } from '@/api';
import { SettingsHeader } from './SettingsHeader';
import { CentralChangesSheet, resultName } from './CentralChangesSheet';
import { TemporaryPasswordSheet } from './TemporaryPasswordSheet';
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
  // Slice 3: the user job being approved or declined, and a new password, shown once.
  const [jobPending, setJobPending] = useState<{ what: 'approve' | 'decline'; row: CentralJobRow } | null>(null);
  const [shownPassword, setShownPassword] = useState<{ username: string; password: string } | null>(null);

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

  const toastResult = (r: PlanResult | UpdateStarted) => {
    // Slice 4: the approval started an OpenLDR update. The server stops soon after this answer.
    if (r.outcome === 'updating') return toast.info(t('centralChanges.toast.updating', { version: r.version }));
    if (r.outcome === 'applied') return toast.success(t('centralChanges.toast.applied', { revision: r.revision }));
    if (r.outcome === 'declined') return toast.success(t('centralChanges.toast.declined', { revision: r.revision }));
    const bad = r.steps.find((s) => !s.ok);
    const where = bad ? `${resultName(bad)}: ${bad.error ?? ''}` : '';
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

  // Slice 3: a user job in plain words, for its row and its menu's label.
  const jobWords = (r: CentralJobRow): string => {
    const j = r.job;
    if (!j) return t('centralChanges.job.unreadable');
    if (j.kind === 'add_user') return t('centralChanges.job.add_user', { username: j.username, role: j.role });
    return t(`centralChanges.job.${j.kind}`, { username: j.username });
  };
  const jobShort = (r: CentralJobRow): string => (r.job ? t(`centralChanges.job.short.${r.job.kind}`, { username: r.job.username }) : t('centralChanges.job.unreadable'));

  const actJob = async () => {
    if (!jobPending) return;
    const { what, row } = jobPending;
    setJobPending(null);
    setBusy(true);
    try {
      if (what === 'approve') {
        const out = await approveCentralJob(row.id);
        if (out.result.outcome === 'done') {
          toast.success(t('centralChanges.job.toastDone'));
          if (out.temporaryPassword && row.job) setShownPassword({ username: row.job.username, password: out.temporaryPassword });
        } else {
          toast.error(t('centralChanges.job.toastFailed', { error: out.result.error ?? '' }));
        }
      } else {
        await declineCentralJob(row.id);
        toast.success(t('centralChanges.job.toastDeclined'));
      }
    } catch (e) {
      const conflict = (e as { conflict?: string }).conflict;
      if (conflict === 'busy') toast.info(t('centralChanges.job.toastBusy'));
      else if (conflict === 'stale') toast.info(t('centralChanges.job.toastStale'));
      else toast.error((e as Error).message);
    } finally {
      setBusy(false);
      void load();
    }
  };

  const jobs = view?.jobs ?? [];
  type Item = { type: 'plan' } | { type: 'job'; row: CentralJobRow };
  const items: Item[] = [...(revision !== null ? [{ type: 'plan' as const }] : []), ...jobs.map((row) => ({ type: 'job' as const, row }))];
  const pageItems = items.slice(page * pageSize, page * pageSize + pageSize);

  const stateLabel = state ? t(`centralChanges.state.${state}`, { version: view?.updatingTo ?? '' }) : '';
  // A failed revision shows its failing step under the state, as a failed job does.
  const failedStep = state === 'failed' ? view?.result?.steps.find((x) => !x.ok) : undefined;
  const restarts = steps.some((x) => x.kind === 'openldr');
  // While OpenLDR updates there is nothing to count yet: '-' (slice 4 live check).
  const changeCount = state === 'updating' ? '-' : canApprove ? steps.length : (view?.result?.steps.length ?? 0);

  return (
    <>
      <div className="flex min-h-0 flex-1 flex-col">
        <SettingsHeader description={t('centralChanges.subtitle')} />
        <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
          {loading && <LoadingState className="flex-1" label={t('centralChanges.loading')} />}
          {!loading && errored && (
            <div className="flex flex-1 items-center justify-center px-6 text-center text-sm text-muted-foreground">{t('centralChanges.loadFailed')}</div>
          )}
          {!loading && !errored && items.length === 0 && (
            <StripedEmpty className="flex-1">{t('centralChanges.none')}</StripedEmpty>
          )}
          {!loading && !errored && items.length > 0 && (
            <>
              <Table wrapperClassName="min-h-0 flex-1">
                <TableHeader className="sticky top-0 z-10 bg-background">
                  <TableRow>
                    <TableHead className="px-4">{t('centralChanges.what')}</TableHead>
                    {/* Hidden on a phone, so the row's ⋯ stays on screen without scrolling sideways. */}
                    <TableHead className="hidden sm:table-cell">{t('centralChanges.received')}</TableHead>
                    <TableHead className="hidden sm:table-cell">{t('centralChanges.job.askedBy')}</TableHead>
                    <TableHead>{t('centralChanges.stateHead')}</TableHead>
                    <TableHead>{t('centralChanges.count')}</TableHead>
                    <TableHead className="w-16" />
                  </TableRow>
                </TableHeader>
                <TableBody className="[&_tr:last-child]:border-b">
                  {pageItems.map((item) => item.type === 'job' ? (
                    <TableRow key={item.row.id}>
                      <TableCell className="px-4">{jobWords(item.row)}</TableCell>
                      <TableCell className="hidden sm:table-cell"><span title={time.exact(item.row.receivedAt)}>{time.ago(item.row.receivedAt)}</span></TableCell>
                      <TableCell className="hidden sm:table-cell">{item.row.job?.requestedBy ?? '-'}</TableCell>
                      <TableCell>
                        <div>{t(`centralChanges.job.state.${item.row.state}`)}</div>
                        {item.row.result?.error && <div className="break-words text-xs text-destructive">{item.row.result.error}</div>}
                        {item.row.result?.note && <div className="break-words text-xs text-muted-foreground">{item.row.result.note}</div>}
                      </TableCell>
                      <TableCell>-</TableCell>
                      <TableCell>
                        <div className="flex items-center justify-end">
                          <DropdownMenu>
                            <DropdownMenuTrigger asChild>
                              <Button variant="ghost" size="icon" disabled={busy} aria-label={t('centralChanges.job.actionsFor', { what: jobShort(item.row) })}>
                                <MoreHorizontal className="h-4 w-4" />
                              </Button>
                            </DropdownMenuTrigger>
                            <DropdownMenuContent align="end">
                              {item.row.state === 'waiting' && item.row.job ? (
                                <>
                                  <DropdownMenuItem onClick={() => setJobPending({ what: 'approve', row: item.row })}>{t('centralChanges.approve')}</DropdownMenuItem>
                                  <DropdownMenuItem className="text-destructive focus:text-destructive" onClick={() => setJobPending({ what: 'decline', row: item.row })}>
                                    {t('centralChanges.decline')}
                                  </DropdownMenuItem>
                                </>
                              ) : (
                                <DropdownMenuItem disabled>{t('centralChanges.job.noActions')}</DropdownMenuItem>
                              )}
                            </DropdownMenuContent>
                          </DropdownMenu>
                        </div>
                      </TableCell>
                    </TableRow>
                  ) : (
                    <TableRow key="plan">
                      <TableCell className="px-4">{t('centralChanges.planRevision', { revision })}</TableCell>
                      <TableCell className="hidden sm:table-cell">{view?.receivedAt ? <span title={time.exact(view.receivedAt)}>{time.ago(view.receivedAt)}</span> : '-'}</TableCell>
                      <TableCell className="hidden sm:table-cell">-</TableCell>
                      <TableCell>
                        <div>{stateLabel}</div>
                        {failedStep && <div className="break-words text-xs text-destructive">{`${resultName(failedStep)}: ${failedStep.error ?? ''}`}</div>}
                      </TableCell>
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
                  ))}
                </TableBody>
              </Table>
              <TablePagination page={page} pageSize={pageSize} total={items.length} onPageChange={setPage} onPageSizeChange={(n) => { setPageSize(n); setPage(0); }} />
            </>
          )}
        </div>
      </div>

      <CentralChangesSheet view={view} open={sheetOpen} onOpenChange={setSheetOpen} />
      <TemporaryPasswordSheet shown={shownPassword} onClose={() => setShownPassword(null)} />
      <ConfirmDialog
        open={jobPending !== null}
        onOpenChange={(o) => { if (!o) setJobPending(null); }}
        title={jobPending ? t(`centralChanges.job.confirm${jobPending.what === 'approve' ? 'Approve' : 'Decline'}Title`, { what: jobShort(jobPending.row) }) : ''}
        description={jobPending ? t(`centralChanges.job.confirm${jobPending.what === 'approve' ? 'Approve' : 'Decline'}Body`, { who: jobPending.row.job?.requestedBy ?? '' }) : ''}
        confirmLabel={jobPending?.what === 'decline' ? t('centralChanges.decline') : t('centralChanges.approve')}
        cancelLabel={t('centralChanges.cancel')}
        destructive={jobPending?.what === 'decline'}
        onConfirm={() => void actJob()}
      />

      <ConfirmDialog
        open={pending === 'approve'}
        onOpenChange={(o) => { if (!o) setPending(null); }}
        title={t('centralChanges.confirmApproveTitle', { revision })}
        description={
          <span className="block space-y-2">
            <span className="block">{t('centralChanges.confirmApproveBody', { count: steps.length })}</span>
            {restarts && <span className="block font-medium">{t('centralChanges.confirmRestart')}</span>}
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
