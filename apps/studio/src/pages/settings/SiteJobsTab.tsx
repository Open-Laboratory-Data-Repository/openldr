import { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { MoreHorizontal } from 'lucide-react';
import { toast } from 'sonner';
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetDescription } from '@/components/ui/sheet';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { TablePagination } from '@/components/ui/table-pagination';
import { StripedEmpty } from '@/components/ui/striped-empty';
import { LoadingState } from '@/components/ui/spinner';
import { LoadFailed } from '@/components/ui/load-failed';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { addSiteJob, fetchSiteJobs, revealSiteJobPassword, type SiteJobKind, type SiteJobView } from '@/api';
import { useSiteTime } from './useSiteTime';
import { TemporaryPasswordSheet } from './TemporaryPasswordSheet';

// Central management slice 3, central side: ask a site to add, disable or reset a user. Each
// request waits for that site's administrator. A new or reset password comes back once, to the
// person who asked, and is gone when its sheet closes.

const KIND_KEY: Record<SiteJobKind, string> = {
  add_user: 'sites.jobs.addUser', disable_user: 'sites.jobs.disableUser', reset_password: 'sites.jobs.resetPassword',
};

interface Draft { kind: SiteJobKind; username: string; role: string; name: string; email: string }

export function useSiteJobsEditor(siteId: string | null, open: boolean) {
  const { t } = useTranslation();
  const [rows, setRows] = useState<SiteJobView[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(0);
  const [pageSize, setPageSize] = useState(10);
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [shown, setShown] = useState<{ username: string; password: string } | null>(null);
  // The sheet is reused for another site: an answer for the old one never lands on the new one,
  // and of two page requests only the later one may fill the table.
  const shownSite = useRef(siteId);
  shownSite.current = siteId;
  const lastLoad = useRef(0);
  const currentDraft = useRef(draft);
  currentDraft.current = draft;

  const reload = useCallback(async () => {
    if (!siteId) return;
    const asked = siteId;
    const mine = ++lastLoad.current;
    const current = () => shownSite.current === asked && lastLoad.current === mine;
    setLoading(true);
    setFailed(false);
    try {
      const r = await fetchSiteJobs(asked, page, pageSize);
      if (!current()) return;
      setRows(r.rows);
      setTotal(r.total);
    } catch {
      if (current()) setFailed(true);
    } finally {
      if (current()) setLoading(false);
    }
  }, [siteId, page, pageSize]);

  useEffect(() => { if (open && siteId) void reload(); }, [open, siteId, reload]);
  useEffect(() => { setDraft(null); setConfirming(false); setShown(null); setPage(0); setRows([]); setTotal(0); setFailed(false); }, [siteId]);

  const start = (kind: SiteJobKind) => setDraft({ kind, username: '', role: '', name: '', email: '' });

  const submit = async () => {
    if (!siteId || !draft) return;
    const asked = siteId;
    const sent = draft;
    const body = sent.kind === 'add_user'
      ? { kind: sent.kind, username: sent.username.trim(), role: sent.role.trim(), name: sent.name.trim() || null, email: sent.email.trim() || null }
      : { kind: sent.kind, username: sent.username.trim() };
    setBusy(true);
    try {
      await addSiteJob(asked, body);
      toast.success(t('sites.jobs.sent'));
      // A late answer clears only the draft it sent, on the site it was sent to.
      if (shownSite.current !== asked) return;
      if (currentDraft.current === sent) { setDraft(null); setConfirming(false); }
      void reload();
    } catch (e) {
      toast.error((e as Error).message);
      if (shownSite.current === asked) setConfirming(false);
    } finally {
      setBusy(false);
    }
  };

  /** From the sheet's Send: an add goes at once; a disable or reset asks first. */
  const send = () => {
    if (!draft) return;
    if (!draft.username.trim()) return toast.error(t('sites.jobs.usernameRequired'));
    if (draft.kind === 'add_user' && !draft.role.trim()) return toast.error(t('sites.jobs.roleRequired'));
    if (draft.kind === 'add_user') return void submit();
    setConfirming(true);
  };

  const reveal = async (row: SiteJobView) => {
    if (!siteId) return;
    const asked = siteId;
    try {
      const password = await revealSiteJobPassword(asked, row.id);
      // The password is spent at central either way; it is shown only on the site it belongs to.
      if (shownSite.current === asked) setShown({ username: row.username, password });
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      if (shownSite.current === asked) void reload();
    }
  };

  return {
    siteId, rows, total, page, pageSize, setPage, setPageSize, loading, failed, reload,
    draft, setDraft, start, send, submit, confirming, setConfirming, busy, shown, setShown, reveal,
  };
}

export type SiteJobsEditor = ReturnType<typeof useSiteJobsEditor>;

/** The items of the sheet's ⋯ menu while the Users tab is open. */
export function SiteJobsMenuItems({ editor }: { editor: SiteJobsEditor }) {
  const { t } = useTranslation();
  return (
    <>
      {(['add_user', 'disable_user', 'reset_password'] as const).map((k) => (
        <DropdownMenuItem key={k} onClick={() => editor.start(k)}>{t(KIND_KEY[k])}</DropdownMenuItem>
      ))}
    </>
  );
}

function RequestSheet({ editor }: { editor: SiteJobsEditor }) {
  const { t } = useTranslation();
  const d = editor.draft;
  if (!d) return null;
  const set = (patch: Partial<Draft>) => editor.setDraft({ ...d, ...patch });
  const field = (id: string, label: string, value: string, onChange: (v: string) => void) => (
    <>
      <Label htmlFor={id}>{label}</Label>
      <Input id={id} value={value} onChange={(e) => onChange(e.target.value)} />
    </>
  );
  return (
    <Sheet open onOpenChange={(o) => { if (!o) editor.setDraft(null); }}>
      <SheetContent className="flex w-full flex-col gap-0 overflow-y-auto p-0 sm:max-w-md">
        <SheetHeader className="border-b border-border px-6 py-4">
          <SheetTitle>{t(KIND_KEY[d.kind])}</SheetTitle>
          <SheetDescription>{t('sites.jobs.requestHint')}</SheetDescription>
        </SheetHeader>
        <div className="flex items-center justify-end px-6 py-2">
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" size="icon" className="h-7 w-7" aria-label={t('sites.jobs.requestActions')}>
                <MoreHorizontal className="h-4 w-4" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem disabled={editor.busy} onClick={editor.send}>{t('sites.jobs.send')}</DropdownMenuItem>
              <DropdownMenuItem onClick={() => editor.setDraft(null)}>{t('sites.jobs.cancel')}</DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
        <div className="border-t border-border" />
        <div className="grid grid-cols-[auto_minmax(0,1fr)] items-center gap-x-4 gap-y-3 px-6 py-4 text-sm">
          {field('job-username', t('sites.jobs.username'), d.username, (v) => set({ username: v }))}
          {d.kind === 'add_user' && (
            <>
              {field('job-role', t('sites.jobs.role'), d.role, (v) => set({ role: v }))}
              {field('job-name', t('sites.jobs.name'), d.name, (v) => set({ name: v }))}
              {field('job-email', t('sites.jobs.email'), d.email, (v) => set({ email: v }))}
            </>
          )}
        </div>
      </SheetContent>
    </Sheet>
  );
}

/** The Users tab's body: the site's requests, newest first, one page at a time. */
export function SiteJobsTab({ editor }: { editor: SiteJobsEditor }) {
  const { t } = useTranslation();
  const time = useSiteTime();
  const d = editor.draft;
  return (
    <>
      {editor.loading && editor.rows.length === 0 ? (
        <LoadingState className="min-h-[16rem]" label={t('sites.jobs.loading')} />
      ) : editor.failed ? (
        <LoadFailed message={t('sites.jobs.loadFailed')} />
      ) : editor.rows.length === 0 ? (
        <StripedEmpty className="min-h-[16rem]">
          <span className="text-sm text-muted-foreground">{t('sites.jobs.none')}</span>
        </StripedEmpty>
      ) : (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="px-6">{t('sites.jobs.what')}</TableHead>
              {/* Username and Asked by hide on a phone, so each row's ⋯ stays on screen; the
                  username shows under the request instead. */}
              <TableHead className="hidden sm:table-cell">{t('sites.jobs.username')}</TableHead>
              <TableHead className="hidden sm:table-cell">{t('sites.jobs.askedBy')}</TableHead>
              <TableHead>{t('sites.jobs.stateHead')}</TableHead>
              <TableHead className="w-12 pr-6" />
            </TableRow>
          </TableHeader>
          <TableBody>
            {editor.rows.map((r) => (
              <TableRow key={r.id}>
                <TableCell className="px-6">
                  <div>{t(KIND_KEY[r.kind])}</div>
                  {r.role && <div className="text-xs text-muted-foreground">{r.role}</div>}
                  <div className="font-mono text-xs text-muted-foreground sm:hidden">{r.username}</div>
                </TableCell>
                <TableCell className="hidden font-mono text-xs sm:table-cell">{r.username}</TableCell>
                <TableCell className="hidden sm:table-cell">
                  <span title={r.requestedAt}>{r.requestedBy}, {time.ago(r.requestedAt)}</span>
                </TableCell>
                <TableCell>
                  <div>{t(`sites.jobs.state.${r.state}`)}</div>
                  {r.result?.error && <div className="break-words text-xs text-destructive">{r.result.error}</div>}
                  {r.result?.note && <div className="break-words text-xs text-muted-foreground">{r.result.note}</div>}
                </TableCell>
                <TableCell className="pr-6 text-right">
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <Button variant="ghost" size="icon" className="h-7 w-7" aria-label={t('sites.jobs.rowActions', { username: r.username })}>
                        <MoreHorizontal className="h-4 w-4" />
                      </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end">
                      {r.passwordIsMine ? (
                        <DropdownMenuItem onClick={() => void editor.reveal(r)}>{t('sites.jobs.showPassword')}</DropdownMenuItem>
                      ) : r.passwordWaiting ? (
                        <DropdownMenuItem disabled>{t('sites.jobs.passwordWaitsFor', { name: r.passwordFor })}</DropdownMenuItem>
                      ) : (
                        <DropdownMenuItem disabled>{t('sites.jobs.noActions')}</DropdownMenuItem>
                      )}
                    </DropdownMenuContent>
                  </DropdownMenu>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
      {editor.rows.length > 0 && (
        <TablePagination
          page={editor.page}
          pageSize={editor.pageSize}
          total={editor.total}
          onPageChange={editor.setPage}
          onPageSizeChange={(n) => { editor.setPageSize(n); editor.setPage(0); }}
        />
      )}
      <RequestSheet editor={editor} />
      <TemporaryPasswordSheet shown={editor.shown} onClose={() => editor.setShown(null)} hint={t('sites.jobs.passwordHint')} />
      <ConfirmDialog
        open={editor.confirming && d !== null}
        onOpenChange={(o) => { if (!o) editor.setConfirming(false); }}
        title={d ? t(`sites.jobs.confirm.${d.kind}.title`, { username: d.username.trim() }) : ''}
        description={d ? t(`sites.jobs.confirm.${d.kind}.body`, { username: d.username.trim() }) : ''}
        confirmLabel={d ? t(KIND_KEY[d.kind]) : ''}
        cancelLabel={t('sites.jobs.cancel')}
        destructive
        onConfirm={() => void editor.submit()}
      />
    </>
  );
}
