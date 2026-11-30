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
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  copySitePlan, fetchSitePlan, saveSitePlan, type PlanResult, type SitePlan, type SitePlanBundle, type SitePlanView,
} from '@/api';
import { useSiteTime } from './useSiteTime';

// Central management slice 2, central side: the plan central keeps for one site. Edited as a draft
// here and sent whole on Save. The site's administrator then approves or declines it there.

type BundleKind = 'plugins' | 'packs';
type SettingKey = 'syncIntervalMinutes' | 'updateCheckEnabled';
const SETTING_KEYS: SettingKey[] = ['syncIntervalMinutes', 'updateCheckEnabled'];
const EMPTY: SitePlan = { plugins: [], packs: [], settings: {} };

type Editing =
  | { what: 'bundle'; kind: BundleKind; mode: 'add' | 'change'; id: string; version: string }
  | { what: 'setting'; key: SettingKey; value: string }
  | { what: 'openldr'; value: string }
  | { what: 'copy'; from: string }
  | null;

export interface OtherSite { siteId: string; name: string | null }

/** The plan's state, shared by the sheet's ⋯ menu and the tab body. */
export function useSitePlanEditor(siteId: string | null, open: boolean) {
  const { t } = useTranslation();
  const [view, setView] = useState<SitePlanView | null>(null);
  const [draft, setDraft] = useState<SitePlan>(EMPTY);
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState<Editing>(null);

  const take = (v: SitePlanView) => { setView(v); setDraft(v.plan ?? EMPTY); };
  // The sheet is reused for another site. A save or copy that answers after the switch belongs to
  // the old site, so its answer must not replace the shown site's plan.
  const shownSite = useRef(siteId);
  shownSite.current = siteId;

  useEffect(() => {
    if (!open || !siteId) return;
    let live = true;
    setLoading(true);
    setFailed(false);
    setView(null);
    setDraft(EMPTY);
    setEditing(null);
    fetchSitePlan(siteId)
      .then((v) => { if (live) take(v); })
      .catch(() => { if (live) setFailed(true); })
      .finally(() => { if (live) setLoading(false); });
    return () => { live = false; };
  }, [open, siteId]);

  const save = useCallback(async () => {
    if (!siteId) return;
    const asked = siteId;
    setBusy(true);
    try {
      const v = await saveSitePlan(asked, draft);
      if (shownSite.current !== asked) return;
      take(v);
      toast.success(t('sites.plan.saved', { revision: v.revision }));
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(false);
    }
  }, [siteId, draft, t]);

  const copyFrom = useCallback(async (from: string) => {
    if (!siteId) return;
    const asked = siteId;
    setBusy(true);
    try {
      const v = await copySitePlan(asked, from);
      if (shownSite.current !== asked) return;
      take(v);
      setEditing(null);
      toast.success(t('sites.plan.copied', { revision: v.revision, from }));
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(false);
    }
  }, [siteId, t]);

  // Plan order is install order: a changed entry keeps its place, a new one goes at the end.
  const putBundle = (kind: BundleKind, b: SitePlanBundle) => setDraft((d) => {
    const at = d[kind].findIndex((x) => x.id === b.id);
    const list = at >= 0 ? d[kind].map((x, i) => (i === at ? b : x)) : [...d[kind], b];
    return { ...d, [kind]: list };
  });
  const removeBundle = (kind: BundleKind, id: string) => setDraft((d) => ({ ...d, [kind]: d[kind].filter((x) => x.id !== id) }));
  const putSetting = (key: SettingKey, value: number | boolean) => setDraft((d) => ({ ...d, settings: { ...d.settings, [key]: value } }));
  // Slice 4: the OpenLDR version the site should run. Null takes it out of the plan.
  const putOpenldr = (version: string | null) => setDraft((d) => {
    const next = { ...d };
    if (version === null) delete next.openldrVersion;
    else next.openldrVersion = version;
    return next;
  });
  const removeSetting = (key: SettingKey) => setDraft((d) => {
    const settings = { ...d.settings };
    delete settings[key];
    return { ...d, settings };
  });

  return {
    siteId, view, draft, loading, failed, busy, editing, setEditing,
    save, copyFrom, putBundle, removeBundle, putSetting, removeSetting, putOpenldr,
  };
}

export type SitePlanEditor = ReturnType<typeof useSitePlanEditor>;

/** The items of the sheet's ⋯ menu while the Plan tab is open. */
export function SitePlanMenuItems({ editor, canCopy }: { editor: SitePlanEditor; canCopy: boolean }) {
  const { t } = useTranslation();
  const ready = !editor.loading && !editor.failed && editor.view !== null;
  return (
    <>
      <DropdownMenuItem disabled={!ready} onClick={() => editor.setEditing({ what: 'bundle', kind: 'plugins', mode: 'add', id: '', version: '' })}>
        {t('sites.plan.addPlugin')}
      </DropdownMenuItem>
      <DropdownMenuItem disabled={!ready} onClick={() => editor.setEditing({ what: 'bundle', kind: 'packs', mode: 'add', id: '', version: '' })}>
        {t('sites.plan.addPack')}
      </DropdownMenuItem>
      <DropdownMenuItem disabled={!ready} onClick={() => editor.setEditing({ what: 'setting', key: 'syncIntervalMinutes', value: '' })}>
        {t('sites.plan.addSetting')}
      </DropdownMenuItem>
      <DropdownMenuItem disabled={!ready} onClick={() => editor.setEditing({ what: 'openldr', value: editor.draft.openldrVersion ?? '' })}>
        {t('sites.plan.setOpenldr')}
      </DropdownMenuItem>
      <DropdownMenuItem disabled={!ready || !canCopy} onClick={() => editor.setEditing({ what: 'copy', from: '' })}>
        {t('sites.plan.copyFrom')}
      </DropdownMenuItem>
      <DropdownMenuItem disabled={!ready || editor.busy} onClick={() => void editor.save()}>
        {t('sites.plan.save')}
      </DropdownMenuItem>
    </>
  );
}

function RowMenu({ label, onChange, onRemove }: { label: string; onChange: () => void; onRemove: () => void }) {
  const { t } = useTranslation();
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="icon" className="h-7 w-7" aria-label={label}>
          <MoreHorizontal className="h-4 w-4" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuItem onClick={onChange}>{t('sites.plan.change')}</DropdownMenuItem>
        <DropdownMenuItem onClick={onRemove}>{t('sites.plan.remove')}</DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function usePage() {
  const [page, setPage] = useState(0);
  const [pageSize, setPageSize] = useState(10);
  return { page, pageSize, setPage, setPageSize };
}

function Section({ title, empty, children }: { title: string; empty: string | null; children: React.ReactNode }) {
  return (
    <>
      <div className="border-t border-border px-6 py-3">
        <h3 className="text-sm font-medium text-foreground">{title}</h3>
      </div>
      {empty !== null ? (
        <StripedEmpty className="min-h-[8rem]">
          <span className="text-sm text-muted-foreground">{empty}</span>
        </StripedEmpty>
      ) : children}
    </>
  );
}

function BundleTable({ editor, kind }: { editor: SitePlanEditor; kind: BundleKind }) {
  const { t } = useTranslation();
  const p = usePage();
  const rows = editor.draft[kind];
  const pageRows = rows.slice(p.page * p.pageSize, p.page * p.pageSize + p.pageSize);
  return (
    <Section title={t(kind === 'plugins' ? 'sites.plan.plugins' : 'sites.plan.packs')} empty={rows.length === 0 ? t(kind === 'plugins' ? 'sites.plan.noPlugins' : 'sites.plan.noPacks') : null}>
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead className="px-6">{t('sites.plan.id')}</TableHead>
            <TableHead>{t('sites.plan.version')}</TableHead>
            <TableHead className="w-12 pr-6" />
          </TableRow>
        </TableHeader>
        <TableBody>
          {pageRows.map((b) => (
            <TableRow key={b.id}>
              <TableCell className="px-6 font-mono text-xs">{b.id}</TableCell>
              <TableCell className="font-mono text-xs">{b.version}</TableCell>
              <TableCell className="pr-6 text-right">
                <RowMenu
                  label={t('sites.plan.rowActions', { id: b.id })}
                  onChange={() => editor.setEditing({ what: 'bundle', kind, mode: 'change', id: b.id, version: b.version })}
                  onRemove={() => editor.removeBundle(kind, b.id)}
                />
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
      <TablePagination page={p.page} pageSize={p.pageSize} total={rows.length} onPageChange={p.setPage} onPageSizeChange={(n) => { p.setPageSize(n); p.setPage(0); }} />
    </Section>
  );
}

function SettingsTable({ editor }: { editor: SitePlanEditor }) {
  const { t } = useTranslation();
  const p = usePage();
  const rows = SETTING_KEYS.filter((k) => editor.draft.settings[k] !== undefined);
  const shown = (k: SettingKey): string => {
    const v = editor.draft.settings[k];
    if (k === 'updateCheckEnabled') return t(v ? 'sites.plan.on' : 'sites.plan.off');
    return t('sites.plan.minutes', { minutes: v });
  };
  const pageRows = rows.slice(p.page * p.pageSize, p.page * p.pageSize + p.pageSize);
  return (
    <Section title={t('sites.plan.settings')} empty={rows.length === 0 ? t('sites.plan.noSettings') : null}>
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead className="px-6">{t('sites.plan.setting')}</TableHead>
            <TableHead>{t('sites.plan.value')}</TableHead>
            <TableHead className="w-12 pr-6" />
          </TableRow>
        </TableHeader>
        <TableBody>
          {pageRows.map((k) => (
            <TableRow key={k}>
              <TableCell className="px-6">{t(`sites.plan.key.${k}`)}</TableCell>
              <TableCell>{shown(k)}</TableCell>
              <TableCell className="pr-6 text-right">
                <RowMenu
                  label={t('sites.plan.rowActions', { id: t(`sites.plan.key.${k}`) })}
                  onChange={() => editor.setEditing({ what: 'setting', key: k, value: String(editor.draft.settings[k]) })}
                  onRemove={() => editor.removeSetting(k)}
                />
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
      <TablePagination page={p.page} pageSize={p.pageSize} total={rows.length} onPageChange={p.setPage} onPageSizeChange={(n) => { p.setPageSize(n); p.setPage(0); }} />
    </Section>
  );
}

/** What the site last said about this plan. */
function resultLine(t: (k: string, o?: Record<string, unknown>) => string, revision: number, r: PlanResult | null, when: (iso: string) => string): string {
  if (!r || r.revision < revision) return t('sites.plan.resultWaiting', { revision });
  const at = { by: r.by, when: when(r.at), revision: r.revision };
  if (r.outcome === 'applied') return t('sites.plan.resultApplied', at);
  if (r.outcome === 'declined') return t('sites.plan.resultDeclined', at);
  const i = r.steps.findIndex((s) => !s.ok);
  const bad = i >= 0 ? r.steps[i] : null;
  return t('sites.plan.resultFailed', { ...at, step: i + 1, error: bad?.error ?? '' });
}

/** The small sheet that adds or changes one row, or copies another site's plan. Its ⋯ holds Done. */
function EditSheet({ editor, otherSites }: { editor: SitePlanEditor; otherSites: OtherSite[] }) {
  const { t } = useTranslation();
  const e = editor.editing;
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => { setErr(null); }, [e?.what]);
  if (!e) return null;
  const close = () => editor.setEditing(null);
  const set = (patch: Record<string, string>) => editor.setEditing({ ...e, ...patch } as Editing);

  const done = () => {
    if (e.what === 'copy') {
      if (!e.from) return setErr(t('sites.plan.pickSite'));
      return void editor.copyFrom(e.from);
    }
    if (e.what === 'openldr') {
      const version = e.value.trim();
      if (version === '') { editor.putOpenldr(null); return close(); }
      // The same rule as the plan parser: plain X.Y.Z, at most nine digits a part.
      if (!/^\d{1,9}\.\d{1,9}\.\d{1,9}$/.test(version)) return setErr(t('sites.plan.badOpenldr'));
      editor.putOpenldr(version);
      return close();
    }
    if (e.what === 'bundle') {
      const id = e.id.trim();
      const version = e.version.trim();
      if (!/^[a-z0-9][a-z0-9._-]*$/.test(id)) return setErr(t('sites.plan.badId'));
      if (!version) return setErr(t('sites.plan.needVersion'));
      editor.putBundle(e.kind, { id, version });
      return close();
    }
    if (e.key === 'updateCheckEnabled') {
      if (e.value !== 'true' && e.value !== 'false') return setErr(t('sites.plan.pickValue'));
      editor.putSetting(e.key, e.value === 'true');
      return close();
    }
    const n = Number(e.value);
    if (!Number.isInteger(n) || n < 1 || n > 1440) return setErr(t('sites.plan.badMinutes'));
    editor.putSetting(e.key, n);
    return close();
  };

  const title = e.what === 'copy' ? t('sites.plan.copyFrom')
    : e.what === 'openldr' ? t('sites.plan.setOpenldr')
    : e.what === 'setting' ? t('sites.plan.settingTitle')
    : t(`sites.plan.${e.mode}${e.kind === 'plugins' ? 'Plugin' : 'Pack'}`);

  return (
    <Sheet open onOpenChange={(o) => { if (!o) close(); }}>
      <SheetContent className="flex w-full flex-col gap-0 overflow-y-auto p-0 sm:max-w-md">
        <SheetHeader className="border-b border-border px-6 py-4">
          <SheetTitle>{title}</SheetTitle>
          <SheetDescription>{t('sites.plan.editHint')}</SheetDescription>
        </SheetHeader>
        <div className="flex items-center justify-end px-6 py-2">
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" size="icon" className="h-7 w-7" aria-label={t('sites.plan.editActions')}>
                <MoreHorizontal className="h-4 w-4" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem disabled={editor.busy} onClick={done}>{t(e.what === 'copy' ? 'sites.plan.copy' : 'sites.plan.done')}</DropdownMenuItem>
              <DropdownMenuItem onClick={close}>{t('sites.plan.cancel')}</DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
        <div className="border-t border-border" />
        <div className="grid grid-cols-[auto_minmax(0,1fr)] items-center gap-x-4 gap-y-3 px-6 py-4 text-sm">
          {e.what === 'copy' && (
            <>
              <Label htmlFor="plan-copy-from">{t('sites.plan.fromSite')}</Label>
              <Select value={e.from} onValueChange={(v) => set({ from: v })}>
                <SelectTrigger id="plan-copy-from"><SelectValue placeholder={t('sites.plan.pickSite')} /></SelectTrigger>
                <SelectContent>
                  {otherSites.map((s) => <SelectItem key={s.siteId} value={s.siteId}>{s.name ? `${s.name} (${s.siteId})` : s.siteId}</SelectItem>)}
                </SelectContent>
              </Select>
            </>
          )}
          {e.what === 'openldr' && (
            <>
              <Label htmlFor="plan-openldr-version">{t('sites.plan.version')}</Label>
              <Input id="plan-openldr-version" value={e.value} placeholder="0.1.16" onChange={(ev) => set({ value: ev.target.value })} />
            </>
          )}
          {e.what === 'bundle' && (
            <>
              <Label htmlFor="plan-bundle-id">{t('sites.plan.id')}</Label>
              <Input id="plan-bundle-id" value={e.id} disabled={e.mode === 'change'} onChange={(ev) => set({ id: ev.target.value })} />
              <Label htmlFor="plan-bundle-version">{t('sites.plan.version')}</Label>
              <Input id="plan-bundle-version" value={e.version} onChange={(ev) => set({ version: ev.target.value })} />
            </>
          )}
          {e.what === 'setting' && (
            <>
              <Label htmlFor="plan-setting-key">{t('sites.plan.setting')}</Label>
              <Select value={e.key} onValueChange={(v) => set({ key: v, value: '' })}>
                <SelectTrigger id="plan-setting-key"><SelectValue /></SelectTrigger>
                <SelectContent>
                  {SETTING_KEYS.map((k) => <SelectItem key={k} value={k}>{t(`sites.plan.key.${k}`)}</SelectItem>)}
                </SelectContent>
              </Select>
              <Label htmlFor="plan-setting-value">{t('sites.plan.value')}</Label>
              {e.key === 'updateCheckEnabled' ? (
                <Select value={e.value} onValueChange={(v) => set({ value: v })}>
                  <SelectTrigger id="plan-setting-value"><SelectValue placeholder={t('sites.plan.pickValue')} /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="true">{t('sites.plan.on')}</SelectItem>
                    <SelectItem value="false">{t('sites.plan.off')}</SelectItem>
                  </SelectContent>
                </Select>
              ) : (
                <Input id="plan-setting-value" inputMode="numeric" value={e.value} placeholder="1-1440" onChange={(ev) => set({ value: ev.target.value })} />
              )}
            </>
          )}
          {err && <p role="alert" className="col-span-2 text-sm text-destructive">{err}</p>}
        </div>
      </SheetContent>
    </Sheet>
  );
}

/** The Plan tab's body: revision, the site's last answer, then plugins, packs and settings. */
export function SitePlanTab({ editor, otherSites }: { editor: SitePlanEditor; otherSites: OtherSite[] }) {
  const { t } = useTranslation();
  const time = useSiteTime();
  if (editor.loading) return <LoadingState className="min-h-[16rem]" label={t('sites.plan.loading')} />;
  if (editor.failed) return <LoadFailed message={t('sites.plan.loadFailed')} />;
  const v = editor.view;
  if (!v) return null;
  return (
    <>
      <dl className="grid grid-cols-[auto_minmax(0,1fr)] items-start gap-x-4 gap-y-3 px-6 py-4 text-sm">
        <dt className="whitespace-nowrap text-muted-foreground">{t('sites.plan.revision')}</dt>
        <dd>{v.revision === null ? t('sites.plan.noPlan') : t('sites.plan.revisionSaved', { revision: v.revision, by: v.savedBy ?? '-', when: v.savedAt ? time.ago(v.savedAt) : '-' })}</dd>
        <dt className="whitespace-nowrap text-muted-foreground">{t('sites.plan.openldr')}</dt>
        <dd className={editor.draft.openldrVersion ? 'font-mono' : 'text-muted-foreground'}>{editor.draft.openldrVersion ?? t('sites.plan.notSet')}</dd>
        {v.revision !== null && (
          <>
            <dt className="whitespace-nowrap text-muted-foreground">{t('sites.plan.siteAnswer')}</dt>
            <dd className="break-words">{resultLine(t, v.revision, v.result, time.ago)}</dd>
          </>
        )}
      </dl>
      <BundleTable editor={editor} kind="plugins" />
      <BundleTable editor={editor} kind="packs" />
      <SettingsTable editor={editor} />
      <EditSheet editor={editor} otherSites={otherSites} />
    </>
  );
}
