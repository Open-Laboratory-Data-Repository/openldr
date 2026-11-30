import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { MoreHorizontal } from 'lucide-react';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { Button } from '@/components/ui/button';
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetDescription } from '@/components/ui/sheet';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { TablePagination } from '@/components/ui/table-pagination';
import { StripedEmpty } from '@/components/ui/striped-empty';
import { LoadingState } from '@/components/ui/spinner';
import { LoadFailed } from '@/components/ui/load-failed';
import { fetchSiteHealthOne, type DirectionOutcome, type SiteHealthRow, type SiteReportDirection } from '@/api';
import { SiteHealthBadge } from './SiteHealthBadge';
import { useSiteTime } from './useSiteTime';
import { SitePlanMenuItems, SitePlanTab, useSitePlanEditor, type OtherSite } from './SitePlanTab';
import { SiteJobsMenuItems, SiteJobsTab, useSiteJobsEditor } from './SiteJobsTab';

// Central management: one site at central. The Report tab (slice 1) is read-only. The Plan tab
// (slice 2) edits what central plans for the site. Opened from the row menu on Settings > Sites by a
// user with central.manage, the capability both tabs need. Fetched fresh on open.

function when(iso: string | null): string {
  if (!iso) return '-';
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleString();
}

/** Bytes as GB with one decimal, counted the way Windows shows them (1 GB = 1024^3 bytes). */
const gbValue = (bytes: number): string => (bytes / 1024 ** 3).toFixed(1);

export interface SiteReportSheetProps {
  siteId: string | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** The other sites a plan can be copied from. */
  otherSites?: OtherSite[];
}

export function SiteReportSheet({ siteId, open, onOpenChange, otherSites = [] }: SiteReportSheetProps) {
  const { t } = useTranslation();
  const time = useSiteTime();
  const [row, setRow] = useState<SiteHealthRow | null>(null);
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);
  const [page, setPage] = useState(0);
  const [pageSize, setPageSize] = useState(25);
  const [tab, setTab] = useState<'report' | 'plan' | 'users'>('report');
  const plan = useSitePlanEditor(siteId, open);
  const jobs = useSiteJobsEditor(siteId, open && tab === 'users');
  useEffect(() => { if (open) setTab('report'); }, [open, siteId]);
  const copyFrom = otherSites.filter((s) => s.siteId !== siteId);

  useEffect(() => {
    if (!open || !siteId) return;
    let live = true;
    setLoading(true);
    setFailed(false);
    setRow(null);
    setPage(0);
    fetchSiteHealthOne(siteId)
      .then((r) => { if (live) setRow(r); })
      .catch(() => { if (live) setFailed(true); })
      .finally(() => { if (live) setLoading(false); });
    return () => { live = false; };
  }, [open, siteId]);

  // Shows central's outcome for the direction (the same rule as health) and takes only the error text
  // and time from the report. No rule of its own here (Codex #599).
  const direction = (d: SiteReportDirection | null, o: DirectionOutcome | null | undefined): string => {
    if (!d || !o) return t('sites.report.off');
    if (!o.failed) return o.workedAt ? t('sites.report.worked', { when: time.ago(o.workedAt) }) : t('sites.report.notRunYet');
    const failed = t('sites.report.failed', { when: time.ago(d.lastErrorAt), error: d.lastError ?? '' });
    return o.workedAt ? `${failed}. ${t('sites.report.lastWorked', { when: time.ago(o.workedAt) })}` : failed;
  };

  const r = row?.report ?? null;
  const kind = r ? t(`sites.report.kind${r.installKind[0].toUpperCase()}${r.installKind.slice(1)}`) : '';
  const mode = r ? t(`sites.report.mode${r.sync.mode[0].toUpperCase()}${r.sync.mode.slice(1)}`) : '';
  const typeLabel = (type: string): string =>
    type === 'plugin' ? t('sites.report.typePlugin') : type === 'content-pack' ? t('sites.report.typePack') : t('sites.report.typeForm');
  const bundles = r?.bundles ?? [];
  const pageRows = bundles.slice(page * pageSize, page * pageSize + pageSize);

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent className="flex w-full flex-col gap-0 overflow-y-auto p-0 sm:max-w-xl">
        <SheetHeader className="border-b border-border px-6 py-4">
          <SheetTitle>{t('sites.report.title')}</SheetTitle>
          <SheetDescription>{t('sites.report.description', { siteId: row?.name ? `${row.name} (${siteId})` : siteId })}</SheetDescription>
        </SheetHeader>

        <Tabs value={tab} onValueChange={(v) => setTab(v as 'report' | 'plan' | 'users')} className="flex min-h-0 flex-1 flex-col">
        {/* The rule lives on this row, so it runs under both the tabs and the ⋯ menu. */}
        <div className="flex items-center justify-between gap-2 border-b border-border px-4">
          <TabsList className="border-b-0">
            <TabsTrigger value="report">{t('sites.plan.tabReport')}</TabsTrigger>
            <TabsTrigger value="plan">{t('sites.plan.tabPlan')}</TabsTrigger>
            <TabsTrigger value="users">{t('sites.jobs.tabUsers')}</TabsTrigger>
          </TabsList>
          {tab === 'users' && (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="ghost" size="icon" className="h-8 w-8 shrink-0" aria-label={t('sites.jobs.actions')}>
                  <MoreHorizontal className="h-4 w-4" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <SiteJobsMenuItems editor={jobs} />
              </DropdownMenuContent>
            </DropdownMenu>
          )}
          {tab === 'plan' && (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="ghost" size="icon" className="h-8 w-8 shrink-0" aria-label={t('sites.plan.actions')}>
                  <MoreHorizontal className="h-4 w-4" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <SitePlanMenuItems editor={plan} canCopy={copyFrom.length > 0} />
              </DropdownMenuContent>
            </DropdownMenu>
          )}
        </div>

        <TabsContent value="report" className="mt-0 data-[state=inactive]:hidden">
        {loading ? (
          <LoadingState className="min-h-[16rem]" label={t('sites.report.loading')} />
        ) : failed ? (
          <LoadFailed message={t('sites.report.loadFailed')} />
        ) : row && !r ? (
          <>
          {row.receivedAt && (
            <dl className="grid grid-cols-[auto_minmax(0,1fr)] items-start gap-x-4 gap-y-3 px-6 py-4 text-sm">
              <dt className="whitespace-nowrap text-muted-foreground">{t('sites.report.receivedAt')}</dt>
              <dd>{`${time.ago(row.receivedAt)} (${time.exact(row.receivedAt)})`}</dd>
            </dl>
          )}
          <StripedEmpty className="min-h-[16rem]">
            {/* A receive time with no report: central holds one it can no longer read. */}
            <span className="text-sm text-muted-foreground">{t(row.receivedAt ? 'sites.report.unreadable' : 'sites.report.notReported')}</span>
          </StripedEmpty>
          </>
        ) : row && r ? (
          <>
            <dl className="grid grid-cols-[auto_minmax(0,1fr)] items-start gap-x-4 gap-y-3 px-6 py-4 text-sm">
              <dt className="whitespace-nowrap text-muted-foreground">{t('sites.report.health')}</dt>
              <dd><SiteHealthBadge health={row.health} /></dd>
              <dt className="whitespace-nowrap text-muted-foreground">{t('sites.report.receivedAt')}</dt>
              <dd>{row.receivedAt ? `${time.ago(row.receivedAt)} (${time.exact(row.receivedAt)})` : '-'}</dd>
              <dt className="whitespace-nowrap text-muted-foreground">{t('sites.report.version')}</dt>
              <dd className="font-mono">{r.version}</dd>
              <dt className="whitespace-nowrap text-muted-foreground">{t('sites.report.installKind')}</dt>
              <dd>{kind}</dd>
              <dt className="whitespace-nowrap text-muted-foreground">{t('sites.report.sync')}</dt>
              <dd>{t('sites.report.syncEvery', { mode, minutes: r.intervalMinutes })}</dd>
              <dt className="whitespace-nowrap text-muted-foreground">{t('sites.report.lastPush')}</dt>
              <dd className="break-words">{direction(r.sync.push, row.directions?.push)}</dd>
              <dt className="whitespace-nowrap text-muted-foreground">{t('sites.report.lastPull')}</dt>
              <dd className="break-words">{direction(r.sync.pull, row.directions?.pull)}</dd>
              <dt className="whitespace-nowrap text-muted-foreground">{t('sites.report.waiting')}</dt>
              <dd>{r.sync.oldestPendingAt
                ? <span title={time.exact(r.sync.oldestPendingAt)}>{t('sites.report.waitingOldest', { count: r.sync.pendingPush, age: time.age(r.sync.oldestPendingAt) })}</span>
                : r.sync.pendingPush}</dd>
              <dt className="whitespace-nowrap text-muted-foreground">{t('sites.report.quarantined')}</dt>
              <dd>{r.sync.quarantined}</dd>
              <dt className="whitespace-nowrap text-muted-foreground">{t('sites.report.divergences')}</dt>
              <dd>{r.sync.divergences}</dd>
              <dt className="whitespace-nowrap text-muted-foreground">{t('sites.report.diskFree')}</dt>
              <dd>{r.diskFreeBytes === null ? t('sites.report.diskUnknown') : t('sites.report.gb', { value: gbValue(r.diskFreeBytes) })}</dd>
            </dl>

            <div className="border-t border-border px-6 py-3">
              <h3 className="text-sm font-medium text-foreground">{t('sites.report.bundles')}</h3>
            </div>
            {bundles.length === 0 ? (
              <StripedEmpty className="min-h-[16rem]">
                <span className="text-sm text-muted-foreground">{t('sites.report.noBundles')}</span>
              </StripedEmpty>
            ) : (
              <>
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead className="px-6">{t('sites.report.bundleId')}</TableHead>
                      <TableHead>{t('sites.report.bundleVersion')}</TableHead>
                      <TableHead>{t('sites.report.bundleType')}</TableHead>
                      <TableHead className="pr-6">{t('sites.report.bundleStatus')}</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {pageRows.map((b) => (
                      <TableRow key={`${b.type}|${b.id}`}>
                        <TableCell className="px-6 font-mono text-xs">{b.id}</TableCell>
                        <TableCell className="font-mono text-xs">{b.version}</TableCell>
                        <TableCell>{typeLabel(b.type)}</TableCell>
                        <TableCell className="pr-6">{b.status}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
                <TablePagination
                  page={page}
                  pageSize={pageSize}
                  total={bundles.length}
                  onPageChange={setPage}
                  onPageSizeChange={(n) => { setPageSize(n); setPage(0); }}
                />
              </>
            )}
          </>
        ) : null}
        </TabsContent>
        <TabsContent value="plan" className="mt-0 data-[state=inactive]:hidden">
          <SitePlanTab editor={plan} otherSites={copyFrom} />
        </TabsContent>
        <TabsContent value="users" className="mt-0 data-[state=inactive]:hidden">
          <SiteJobsTab editor={jobs} />
        </TabsContent>
        </Tabs>
      </SheetContent>
    </Sheet>
  );
}
