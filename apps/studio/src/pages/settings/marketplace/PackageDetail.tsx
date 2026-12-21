import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ArrowLeft, MoreHorizontal } from 'lucide-react';
import { getAvailableArtifact, getInstalledArtifact, type AvailableArtifactDetail, type InstalledArtifactDetail } from '@/api';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Spinner } from '@/components/ui/spinner';
import { Divider } from '@/components/ui/bleed';
import {
  DropdownMenu, DropdownMenuTrigger, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator,
} from '@/components/ui/dropdown-menu';
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from '@/components/ui/select';
import { SignatureBadge } from './SignatureBadge';
import { PayloadPreview } from './PayloadPreview';
import { RequirementsChecklist } from './RequirementsChecklist';
import { ReadmeMarkdown } from './ReadmeMarkdown';
import { capabilityLine, packFailureText, type CardEntry } from './util';
import { compareVersions } from '@/docs/version';
import { PluginSitesSheet } from './PluginSitesSheet';
import { useLoadErrorToast } from '@/components/ui/load-failed';

interface PackageDetailProps {
  entry: CardEntry;
  onBack: () => void;
  onInstall: (entry: CardEntry, capabilities: unknown[]) => void;
  onToggleEnabled: (id: string, enabled: boolean) => void;
  onRollback: (id: string, version: string) => void;
  onRemove: (entry: CardEntry) => void;
  onDetach?: (entry: CardEntry) => void;
  onOpenForm?: (formId: string) => void;
  canPublish?: boolean;
  onPublish?: (entry: CardEntry) => void;
}

export function PackageDetail({ entry, onBack, onInstall, onToggleEnabled, onRollback, onRemove, onDetach, onOpenForm, canPublish, onPublish }: PackageDetailProps) {
  const { t } = useTranslation();
  const [result, setResult] = useState<{ key: string; detail?: AvailableArtifactDetail | InstalledArtifactDetail; error?: string } | null>(null);
  const [selectedRef, setSelectedRef] = useState(entry.ref);
  const requestKey = JSON.stringify([entry.id, entry.ref, selectedRef]);
  const detail = result?.key === requestKey ? result.detail ?? null : null;
  const error = result?.key === requestKey ? result.error ?? null : null;

  // A failed detail read is a toast. The pane keeps the entry's own fields.
  useLoadErrorToast(error);

  // Reset the selection when navigating to a different package.
  useEffect(() => { setSelectedRef(entry.ref); }, [entry.ref]);

  useEffect(() => {
    let active = true;
    setResult(null);
    if (selectedRef) {
      // Browse (registry) item: fetch the signed bundle detail.
      void getAvailableArtifact(selectedRef)
        .then((d) => { if (active) setResult({ key: requestKey, detail: d }); })
        .catch((e) => { if (active) setResult({ key: requestKey, error: e instanceof Error ? e.message : String(e) }); });
    } else if (entry.installed && entry.type === 'plugin') {
      // Installed plugin with no registry ref: read the rich detail from its stored
      // manifest on demand. Failure degrades silently to the entry-level fields.
      void getInstalledArtifact(entry.id)
        .then((d) => { if (active) setResult({ key: requestKey, detail: d }); })
        .catch(() => { /* keep entry-level fallback */ });
    }
    return () => { active = false; };
  }, [requestKey, selectedRef, entry.id, entry.installed, entry.type]);

  // The registry LIST endpoint does not carry capabilities (they live only in the signed
  // per-bundle DETAIL). So for a Browse (ref-bearing) item, entry.capabilities is always []
  // and only detail.capabilities is authoritative. We must therefore gate install on detail
  // having loaded — otherwise onInstall would capture the empty list, the consent dialog would
  // read "no permissions", and the server (which requires acknowledged == requested) rejects.
  const permissionsKnown = !entry.ref || Array.isArray(detail?.capabilities);
  const capabilities = (entry.ref ? detail?.capabilities ?? [] : detail?.capabilities ?? entry.capabilities) as unknown[];
  const publisher = detail?.publisher ?? entry.publisher;
  const installableType = entry.type === 'plugin' || entry.type === 'form-template' || entry.type === 'content-pack';
  // A plugin that declares a dashboard card or a side panel gets a "Places" item to switch them.
  const pluginUi = entry.payload?.ui as { nav?: { label?: string }; sites?: { widget?: unknown; panel?: unknown } } | undefined;
  const declaresSites = entry.type === 'plugin' && Boolean(pluginUi?.sites?.widget || pluginUi?.sites?.panel);
  const [sitesOpen, setSitesOpen] = useState(false);
  const isPack = entry.type === 'content-pack';
  // The detail's `roles` and `layouts` (read from pack.json) ride along on the payload, so the
  // install prompt can list every capability the pack grants and every page a layout shows.
  const packPayload = detail?.payload
    ? {
        ...detail.payload,
        ...('roles' in detail && detail.roles ? { roles: detail.roles } : {}),
        ...('layouts' in detail && detail.layouts ? { layouts: detail.layouts } : {}),
      }
    : entry.payload ?? null;
  // For registry items, detail must be loaded so the acknowledged capabilities are the real,
  // signed set. Installed/local items (no ref) carry their capabilities on the entry already.
  const detailReadyForInstall = entry.ref ? detail !== null && permissionsKnown : true;
  const canInstall =
    Boolean(entry.ref) && !entry.installed && installableType && detailReadyForInstall && (detail ? detail.valid : entry.valid !== false);

  return (
    <div className="flex h-full min-h-0 flex-col">
      {/* ⛔ No standalone Back row. It had a button, a divider and their padding to itself — about
          50px off the top of every phone screen for one control. Back is the first item in the ⋯
          menu now, which is also where AGENTS.md section 5 puts everything else on this page. */}
      {/* Title row — a fixed header above the scrollable body */}
      {/* ⚠ `pt-0`. The wrapper in MarketplaceTabs already pays 16px of top padding; a second 16 here
          plus the h1's UA margin opened this view with a 45px dead band above the title on a phone.
          One source of top spacing, not three. */}
      <div className="flex items-start justify-between gap-4 pb-4 pt-0">
          {/* Back is also a small icon in this same row (2026-12-21). The detail replaces the whole
              Marketplace view, tabs included, so a reader who never opens ⋯ had no way out: a
              benchmark tester spent its whole row here. It adds no row and no height on a phone,
              which is why Back left its own row; the ⋯ item stays for those who look there. */}
          <div className="flex min-w-0 items-start gap-2">
          <Button variant="ghost" size="icon" className="-ml-2 h-8 w-8 shrink-0" data-testid="detail-back-arrow" aria-label={t('settings.marketplace.back')} onClick={onBack}>
            <ArrowLeft className="h-4 w-4" />
          </Button>
          <div className="min-w-0">
            {/* ⛔ `m-0`. This app ships Tailwind WITHOUT global preflight (tokens.css), so a bare
                <h1> keeps the user-agent `margin: 0.67em 0` — 13.4px at `text-xl`. Nothing else is
                going to strip it. */}
            <h1 className="m-0 text-xl font-medium text-foreground">{entry.id}</h1>
            {/* `flex-wrap`: on a phone the publisher name already takes two lines, and without this
                the badges squeeze it further instead of dropping below. */}
            <p className="mt-0.5 flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
              <span>{(publisher?.name || '—')} · v{entry.version}</span>
              <Badge variant="outline" className="text-[10px] uppercase">{entry.type}</Badge>
              {entry.ref ? <SignatureBadge valid={detail ? detail.valid : entry.valid} invalidReason={detail ? detail.invalidReason : entry.invalidReason} publisher={publisher} /> : null}
              {entry.drifted ? <Badge variant="outline" className="border-amber-500 text-amber-700">{t('settings.marketplace.modifiedLocally')}</Badge> : null}
            </p>
          </div>
          </div>
          {/* ⛔ ONE ⋯ menu, carrying every action. AGENTS.md section 5: page-header actions go in a
              MoreHorizontal DropdownMenu, never a standalone button, and "never a standalone
              Create/New button" is exactly what Install and Publish were. The menu already existed
              here for an installed package; the rest have joined it instead of sitting beside it.
              Ref: pages/settings/Connectors.tsx, whose "Add connector" lives the same way.
              ⚠ The testids stay on the ITEMS, so a test opens the menu and clicks the same id. */}
          <div className="flex shrink-0 items-center gap-2">
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="ghost" size="icon" data-testid="detail-menu" aria-label={t('settings.marketplace.details')}>
                  <MoreHorizontal className="h-4 w-4" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                {canPublish && entry.ref ? (
                  <DropdownMenuItem data-testid="detail-publish" onSelect={() => onPublish?.(entry)}>
                    {t('settings.marketplace.publish')}
                  </DropdownMenuItem>
                ) : null}
                {canInstall ? (
                  <DropdownMenuItem
                    data-testid="detail-install"
                    disabled={detail ? !detail.compatible : false}
                    onSelect={() => onInstall({ ...entry, ref: selectedRef, version: detail?.version ?? entry.version, payload: packPayload }, capabilities)}
                  >
                    {t('settings.marketplace.install')}
                  </DropdownMenuItem>
                ) : entry.ref && installableType && !entry.installed && !detailReadyForInstall && (entry.valid !== false) ? (
                  // Detail (the authoritative capability set) is still loading — a disabled item
                  // rather than nothing, so the control does not flicker in.
                  <DropdownMenuItem data-testid="detail-install" disabled>
                    {t('settings.marketplace.install')}
                  </DropdownMenuItem>
                ) : entry.ref && !installableType && !entry.installed ? (
                  <DropdownMenuItem disabled title={t('settings.marketplace.installPluginOnly')}>
                    {t('settings.marketplace.installComingSoon')}
                  </DropdownMenuItem>
                ) : null}
                {entry.installed && entry.update && installableType ? (
                  // Update installs the newer version, which becomes the active one; the older stays
                  // for Rollback. Consent covers the NEW version's capabilities, read from its detail, and a
                  // plugin's declared permissions, read from the new version's payload.
                  <DropdownMenuItem
                    data-testid="detail-update"
                    onSelect={() => {
                      const u = entry.update!;
                      void getAvailableArtifact(u.ref).then((d) => onInstall({ ...entry, ref: u.ref, version: u.version, payload: entry.type === 'plugin' ? d?.payload ?? entry.payload : entry.payload }, d?.capabilities ?? []));
                    }}
                  >
                    {t('settings.marketplace.updateTo', { version: entry.update.version })}
                  </DropdownMenuItem>
                ) : null}
                {entry.installed ? (
                  isPack ? (
                    <>
                      {(
                        selectedRef ? (
                          <DropdownMenuItem
                            data-testid="detail-install-again"
                            onSelect={() => onInstall({ ...entry, ref: selectedRef, version: detail?.version ?? entry.version, payload: packPayload }, [])}
                          >
                            {t('settings.marketplace.installAgain')}
                          </DropdownMenuItem>
                        ) : (
                          <DropdownMenuItem
                            data-testid="detail-install-again"
                            disabled
                            title={t('settings.marketplace.packNotListed')}
                          >
                            {t('settings.marketplace.installAgain')}
                          </DropdownMenuItem>
                        )
                      )}
                      {/* Remove deletes the roles and layouts the pack made and keeps its forms. Its
                          prompt is RemovePackDialog, opened by the page through onRemove. */}
                      <DropdownMenuItem data-testid="detail-remove-pack" className="text-destructive" onSelect={() => onRemove(entry)}>
                        {t('settings.marketplace.remove')}
                      </DropdownMenuItem>
                    </>
                  ) : entry.type === 'form-template' ? (
                    <>
                      {entry.targetFormId ? (
                        <DropdownMenuItem onSelect={() => onOpenForm?.(entry.targetFormId!)}>
                          {t('settings.marketplace.openInBuilder')}
                        </DropdownMenuItem>
                      ) : null}
                      <DropdownMenuItem className="text-destructive" onSelect={() => onDetach?.(entry)}>
                        {t('settings.marketplace.detach')}
                      </DropdownMenuItem>
                    </>
                  ) : (
                    <>
                      {declaresSites ? (
                        <DropdownMenuItem data-testid="detail-places" onSelect={() => setSitesOpen(true)}>
                          {t('plugins.sites.menu')}
                        </DropdownMenuItem>
                      ) : null}
                      <DropdownMenuItem onSelect={() => onToggleEnabled(entry.id, !entry.enabled)}>
                        {entry.enabled ? t('settings.marketplace.disable') : t('settings.marketplace.enable')}
                      </DropdownMenuItem>
                      {/* Only to a version that is installed: a Browse card can be for one that is not. */}
                      {!entry.active && !entry.activeVersion ? (
                        <DropdownMenuItem onSelect={() => onRollback(entry.id, entry.version)}>
                          {t('settings.marketplace.rollback')}
                        </DropdownMenuItem>
                      ) : null}
                      <DropdownMenuItem className="text-destructive" onSelect={() => onRemove(entry)}>
                        {t('settings.marketplace.remove')}
                      </DropdownMenuItem>
                    </>
                  )
                ) : null}
                {/* Last, and separated: it navigates away rather than acting on this package, so it
                    sits below the actions instead of above them. */}
                <DropdownMenuSeparator />
                <DropdownMenuItem data-testid="detail-back" onSelect={onBack}>
                  {t('settings.marketplace.back')}
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </div>
      <Divider />

      {/* Scrollable body */}
      <div className="min-h-0 flex-1 overflow-auto py-4">
        {/* ⛔ Tailwind classes, NOT an inline `gridTemplateColumns`. An inline style carries no media
            query, so the 244px sidebar held its width on every screen — on a 360px phone the main
            column was left about 90px and the description wrapped one or two words a line. One
            column below `md`, the original two from `md` up. */}
        <div className="grid gap-6 md:grid-cols-[minmax(0,1fr)_244px]" data-testid="detail-body">
          <div className="min-w-0 space-y-4">
            <p className="whitespace-pre-line text-sm text-foreground/85">
              {detail?.description || entry.description || t('settings.marketplace.noDescription')}
            </p>
            {detail?.readme ? (
              <section data-testid="detail-docs">
                <p className="mb-2 text-xs uppercase tracking-wide text-muted-foreground">{t('settings.marketplace.docs')}</p>
                <ReadmeMarkdown content={detail.readme} />
              </section>
            ) : null}
            {isPack && entry.status ? (
              <p
                data-testid="pack-status"
                className={entry.status === 'failed' ? 'rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-destructive' : 'text-sm text-muted-foreground'}
              >
                {entry.status === 'failed'
                  ? packFailureText(t, entry.failedStep, entry.error)
                  : t('settings.marketplace.installed')}
              </p>
            ) : null}
            {isPack && !packPayload ? null : <PayloadPreview payload={packPayload} />}
          </div>

          {/* ⚠ `order-first` when stacked. This block is short and factual — publisher, version,
              license, permissions — and the readme above it can run for screens, so on a phone
              anything sitting after it is effectively unreachable. Back in source order from `md`. */}
          <div className="order-first space-y-4 md:order-none" data-testid="detail-side">
            <section className="rounded-md bg-muted/40 p-3">
              <p className="mb-2 text-xs uppercase tracking-wide text-muted-foreground">{t('settings.marketplace.details')}</p>
              <dl className="space-y-1 text-[13px]">
                <div className="flex justify-between gap-2"><dt className="text-muted-foreground">{t('settings.marketplace.publisher')}</dt><dd className="text-right text-foreground/90">{publisher?.name || '—'}</dd></div>
                <div className="flex items-center justify-between gap-2"><dt className="text-muted-foreground">{t('settings.marketplace.version')}</dt><dd className="text-right text-foreground/90">{entry.versions && entry.versions.length > 1 ? (
                  <Select value={selectedRef} onValueChange={setSelectedRef}>
                    <SelectTrigger data-testid="version-select" className="h-7 w-28 text-xs" aria-label={t('settings.marketplace.version')}><SelectValue /></SelectTrigger>
                    <SelectContent>
                      {entry.versions.map((v) => <SelectItem key={v.ref} value={v.ref}>{v.version}</SelectItem>)}
                    </SelectContent>
                  </Select>
                ) : (
                  <span>{entry.version}</span>
                )}</dd></div>
                {(detail?.license ?? entry.license) ? <div className="flex justify-between gap-2"><dt className="text-muted-foreground">{t('settings.marketplace.license')}</dt><dd className="text-right text-foreground/90">{detail?.license ?? entry.license}</dd></div> : null}
              </dl>
              {entry.installedVersions && entry.installedVersions.length > 0 ? (
                <div className="mt-3">
                  <p className="mb-1 text-xs text-muted-foreground">{t('settings.marketplace.versionHistory')}</p>
                  {/* Every installed version, newest first. The Installed tab shows one card per plugin, so an
                      older version's Roll back and Remove live here, in its row's ⋯. */}
                  <ul className="m-0 list-none space-y-1 p-0 text-[13px]" data-testid="installed-versions">
                    {[...entry.installedVersions].sort((a, b) => compareVersions(b.version, a.version)).map((v) => (
                      <li key={v.version} data-testid={`installed-version-${v.version}`} className="flex min-h-7 items-center gap-2">
                        <div className="min-w-0 flex-1">
                          <span className={v.active ? 'text-foreground' : 'text-muted-foreground'}>{v.version}</span>
                          <span className="block truncate text-xs text-muted-foreground">{v.publisher ?? '—'}</span>
                        </div>
                        {v.active ? (
                          <Badge variant="outline" className="shrink-0 border-emerald-500 text-emerald-700">{t('settings.marketplace.active')}</Badge>
                        ) : (
                          <DropdownMenu>
                            <DropdownMenuTrigger asChild>
                              <Button variant="ghost" size="icon" className="h-7 w-7 shrink-0" aria-label={t('settings.marketplace.versionActions', { version: v.version })}>
                                <MoreHorizontal className="h-4 w-4" />
                              </Button>
                            </DropdownMenuTrigger>
                            <DropdownMenuContent align="end">
                              <DropdownMenuItem data-testid={`rollback-${v.version}`} onSelect={() => onRollback(entry.id, v.version)}>
                                {t('settings.marketplace.rollback')}
                              </DropdownMenuItem>
                              <DropdownMenuItem data-testid={`remove-version-${v.version}`} className="text-destructive" onSelect={() => onRemove({ ...entry, version: v.version, active: false })}>
                                {t('settings.marketplace.removeThisVersion')}
                              </DropdownMenuItem>
                            </DropdownMenuContent>
                          </DropdownMenu>
                        )}
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null}
            </section>

            {/* Permissions are a plugin's capabilities. A content pack declares none, and the roles it
                makes are listed with their capabilities in its steps. */}
            {isPack ? null : (
            <section>
              <p className="mb-2 text-xs uppercase tracking-wide text-muted-foreground">{t('settings.marketplace.permissions')}</p>
              {!permissionsKnown ? (
                error || detail ? (
                  <p role="status" className="text-[13px] text-muted-foreground">{t('settings.marketplace.permissionsUnavailable')}</p>
                ) : (
                  <div className="flex items-center gap-2 text-[13px] text-muted-foreground">
                    <Spinner />
                    <span>{t('settings.marketplace.permissionsLoading')}</span>
                  </div>
                )
              ) : capabilities.length === 0 ? (
                <p className="text-[13px] text-muted-foreground">{t('settings.marketplace.noneCapabilities')}</p>
              ) : (
                <ul className="list-disc space-y-1 pl-5 text-[13px] text-foreground/85">
                  {capabilities.map((cap, i) => <li key={`${i}-${capabilityLine(cap, t)}`}>{capabilityLine(cap, t)}</li>)}
                </ul>
              )}
            </section>
            )}

            {detail ? (
              <section>
                <p className="mb-2 text-xs uppercase tracking-wide text-muted-foreground">{t('settings.marketplace.requirements')}</p>
                <RequirementsChecklist compatible={detail.compatible} ceRange={detail.compatibility?.ceVersion ?? '*'} ceVersion={detail.ceVersion} />
              </section>
            ) : null}
          </div>
        </div>
      </div>
      <PluginSitesSheet
        plugin={sitesOpen ? { id: entry.id, label: pluginUi?.nav?.label ?? entry.id } : null}
        onOpenChange={(o) => { if (!o) setSitesOpen(false); }}
      />
    </div>
  );
}
