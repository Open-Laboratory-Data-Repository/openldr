import { useCallback, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { MoreHorizontal, Plus, RefreshCw } from 'lucide-react';
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Divider } from '@/components/ui/bleed';
import { LoadFailed, useLoadErrorToast } from '@/components/ui/load-failed';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import type { AvailableArtifact, InstalledArtifact } from '@/api';
import { PackageCard } from './PackageCard';
import { PackageDetail } from './PackageDetail';
import { RegistriesTab } from './RegistriesTab';
import { availableToEntry, installedToEntry, newerAvailable, withBrowseRef, type CardEntry } from './util';
import { compareVersions } from '@/docs/version';

interface MarketplaceTabsProps {
  configured: boolean;
  available: AvailableArtifact[];
  installed: InstalledArtifact[];
  onInstall: (entry: CardEntry, capabilities: unknown[]) => void;
  onToggleEnabled: (id: string, enabled: boolean) => void;
  onRollback: (id: string, version: string) => void;
  onRemove: (entry: CardEntry) => void;
  onDetach?: (entry: CardEntry) => void;
  onOpenForm?: (formId: string) => void;
  canPublish?: boolean;
  onPublish?: (entry: CardEntry) => void;
  source: 'local' | 'http' | null;
  host: string | null;
  onRefresh: () => void;
  onRegistrySaved: () => void;
  loadError?: string | null;
}

/**
 * The one ⋯ for the whole page, sitting on the tab strip itself.
 *
 * ⛔ Its items follow the ACTIVE TAB. Browse and Installed each used to carry their own ⋯ inside
 * the filter bar, and Registries kept a third inside the shared table toolbar — three menus for one
 * page. AGENTS.md section 5 wants page-header actions in a single MoreHorizontal DropdownMenu, so
 * this is that menu and the other two are gone.
 *
 * ⚠ The testIds are unchanged on purpose (`refresh-registry`, `refresh-installed`, `add-registry`),
 * so the existing tests reach the same items through the new trigger.
 */
function HeaderActions({ tab, onRefresh, onAddRegistry }: {
  tab: string; onRefresh: () => void; onAddRegistry: () => void;
}) {
  const { t } = useTranslation();
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="icon" className="h-8 w-8 shrink-0" aria-label={t('common.actions')}>
          <MoreHorizontal className="h-4 w-4" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        {tab === 'registries' ? (
          <DropdownMenuItem data-testid="add-registry" onSelect={onAddRegistry}>
            <Plus className="mr-2 h-4 w-4" /> {t('settings.marketplace.registryAddBtn')}
          </DropdownMenuItem>
        ) : (
          <DropdownMenuItem
            data-testid={tab === 'installed' ? 'refresh-installed' : 'refresh-registry'}
            onSelect={onRefresh}
          >
            <RefreshCw className="mr-2 h-4 w-4" /> {t('settings.marketplace.refresh')}
          </DropdownMenuItem>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** Search + type filter toolbar, shared by Browse + Installed. The trailing slot that used to hold
 *  the source label and this tab's ⋯ is gone — both live on the tab strip now, which is what frees
 *  this row for the search box and type filter on a phone. */
function FilterBar({ filter, setFilter, typeFilter, setTypeFilter }: {
  filter: string; setFilter: (v: string) => void;
  typeFilter: string; setTypeFilter: (v: string) => void;
}) {
  const { t } = useTranslation();
  return (
    <div className="mb-3 flex items-center gap-2">
      {/* `min-w-0`: this is the item that gives up width when the row is tight. Without it the input's
          own intrinsic minimum fights the select for the same pixels. */}
      <Input className="min-w-0 max-w-xs" placeholder={t('settings.marketplace.searchPlaceholder')} value={filter} onChange={(e) => setFilter(e.target.value)} aria-label={t('settings.marketplace.searchPlaceholder')} />
      <Select value={typeFilter} onValueChange={setTypeFilter}>
        {/* ⛔ `shrink-0`. `w-36` is a PREFERRED width, not a floor: a flex item shrinks by default, and
            this row wanted 320 + 144 + 8 inside 328 on a phone, so the trigger was squeezed to 101px
            and "All types" wrapped to two lines inside a 36px control.
            ⚠ `truncate` for fr and pt — "Tous les types" and "Todos os tipos" are longer than the
            English, and an ellipsis is the right failure, not a second line. */}
        <SelectTrigger className="w-36 shrink-0 truncate [&>span]:truncate" aria-label={t('settings.marketplace.filterByType')}><SelectValue /></SelectTrigger>
        <SelectContent>
          <SelectItem value="all">{t('settings.marketplace.allTypes')}</SelectItem>
          <SelectItem value="plugin">{t('settings.marketplace.typePlugin')}</SelectItem>
          <SelectItem value="form-template">{t('settings.marketplace.typeFormTemplate')}</SelectItem>
          <SelectItem value="report-template">{t('settings.marketplace.typeReport')}</SelectItem>
          <SelectItem value="content-pack">{t('settings.marketplace.typeContentPack')}</SelectItem>
        </SelectContent>
      </Select>
    </div>
  );
}

export function MarketplaceTabs(props: MarketplaceTabsProps) {
  const { t } = useTranslation();
  // ⛔ The server's own message is the toast's description, verbatim. It carries the registry name
  // and, for a local registry, the RESOLVED absolute path: the only thing that reveals a relative
  // location landing somewhere the operator did not expect. The headline alone is not a diagnosis.
  // NOT translated: it is a server string and a filesystem path. The list reloads after every
  // install or toggle, and the same message does not toast again.
  useLoadErrorToast(props.loadError, t('settings.marketplace.registryUnreachable'));
  const [filter, setFilter] = useState('');
  const [typeFilter, setTypeFilter] = useState('all');
  // `followActive`: the active version's card was opened. The detail then shows whichever version is
  // active, so after Update it shows the new version, not the one that was clicked.
  const [selected, setSelected] = useState<{ source: 'browse' | 'installed'; id: string; version: string; type: string; ref?: string; followActive?: boolean } | null>(null);
  const [tab, setTab] = useState('browse');
  /** RegistriesTab owns its create dialog. The ⋯ that opens it now lives up here on the tab strip,
   *  so the child hands its opener up once via `onReady` rather than the parent lifting all of that
   *  dialog state. `bindRegistries` is memoised so the child's effect runs once, not every render. */
  const registriesApi = useRef<{ openCreate: () => void } | null>(null);
  const bindRegistries = useCallback((api: { openCreate: () => void }) => { registriesApi.current = api; }, []);

  // One row per id: the active version when several are installed (a later inactive row must not
  // stand in for it), and every installed version of each id, for the Update badge.
  const installedById = useMemo(() => {
    const m = new Map<string, InstalledArtifact>();
    for (const a of props.installed) if (a.active || !m.has(a.id)) m.set(a.id, a);
    return m;
  }, [props.installed]);
  const versionsById = useMemo(() => {
    const m = new Map<string, { version: string; active: boolean; publisher: string | null }[]>();
    for (const a of props.installed) {
      const name = a.publisher && typeof a.publisher === 'object' ? (a.publisher as { name?: unknown }).name : null;
      m.set(a.id, [...(m.get(a.id) ?? []), { version: a.version, active: a.active, publisher: typeof name === 'string' && name ? name : null }]);
    }
    return m;
  }, [props.installed]);
  /** One row per installed package: the active version, or the highest when none is active. Older
   *  versions stay installed and are listed in the detail's version history, not as cards of their own. */
  const installedOnePerPackage = useMemo(() => {
    const m = new Map<string, InstalledArtifact>();
    for (const a of props.installed) {
      const key = `${a.type}:${a.id}`;
      const held = m.get(key);
      if (!held || (a.active && !held.active) || (a.active === held.active && compareVersions(a.version, held.version) > 0)) m.set(key, a);
    }
    return [...m.values()];
  }, [props.installed]);
  /** Marks an installed plugin's entry with the newer Marketplace version, if any. Only the active
   *  version's entry carries it: an inactive row on the Installed tab is not what an update replaces. */
  const withUpdate = useCallback((e: CardEntry, version: string): CardEntry => {
    const active = installedById.get(e.id);
    if (e.type !== 'plugin' || !active || active.version !== version) return e;
    const installedVersions = versionsById.get(e.id) ?? [];
    return { ...e, installedVersions, update: newerAvailable(e.id, active.version, props.available, installedVersions.map((v) => v.version)) };
  }, [installedById, versionsById, props.available]);

  const browseEntries = useMemo(() => props.available
    .filter((b) => {
      const textMatch = !filter || b.id.toLowerCase().includes(filter.toLowerCase()) || b.ref.toLowerCase().includes(filter.toLowerCase());
      const typeMatch = typeFilter === 'all' || b.type === typeFilter;
      return textMatch && typeMatch;
    })
    .map((b) => { const e = availableToEntry(b, installedById, props.installed); return e.installed ? withUpdate(e, installedById.get(b.id)!.version) : e; }), [props.available, props.installed, filter, typeFilter, installedById, withUpdate]);

  const installedEntries = useMemo(() => installedOnePerPackage
    .filter((a) => {
      const textMatch = !filter || a.id.toLowerCase().includes(filter.toLowerCase());
      const typeMatch = typeFilter === 'all' || a.type === typeFilter;
      return textMatch && typeMatch;
    })
    .map((a) => withUpdate(withBrowseRef(installedToEntry(a), props.available), a.version)), [installedOnePerPackage, props.available, filter, typeFilter, withUpdate]);

  const selectedEntry = useMemo(() => {
    if (!selected) return null;
    if (selected.source === 'browse') {
      const bundle = props.available.find((entry) => entry.id === selected.id && entry.ref === selected.ref && entry.type === selected.type);
      if (!bundle) return null;
      const e = availableToEntry(bundle, installedById, props.installed);
      return e.installed ? withUpdate(e, installedById.get(bundle.id)!.version) : e;
    }
    const active = selected.followActive ? installedById.get(selected.id) : undefined;
    const artifact = active && active.type === selected.type
      ? active
      : props.installed.find((entry) => entry.id === selected.id && entry.version === selected.version && entry.type === selected.type);
    return artifact ? withUpdate(withBrowseRef(installedToEntry(artifact), props.available), artifact.version) : null;
  }, [selected, props.available, props.installed, installedById, withUpdate]);

  if (selectedEntry) {
    return (
      // ⚠ The detail view keeps a `p-4` of its own. It renders <Divider/>, which negative-margins
      // by exactly 4 to reach the pane edges, so it needs a 4 to cancel.
      <div className="flex min-h-0 flex-1 flex-col p-4">
      <PackageDetail
        entry={selectedEntry}
        onBack={() => setSelected(null)}
        onInstall={props.onInstall}
        onToggleEnabled={props.onToggleEnabled}
        onRollback={props.onRollback}
        onRemove={props.onRemove}
        onDetach={props.onDetach}
        onOpenForm={props.onOpenForm}
        canPublish={props.canPublish}
        onPublish={props.onPublish}
      />
      </div>
    );
  }

  return (
    <Tabs value={tab} onValueChange={setTab} className="flex min-h-0 flex-1 flex-col">
      {/* The tab strip carries the page's ⋯ and, on Browse, the registry source label. The rule
          bleeds to the pane edges (`-mx-4 px-4`) while the tabs stay inset — AGENTS.md section 5.
          ⚠ The border lives on THIS row, not on TabsList, so it spans the full width instead of
          stopping where the tabs stop. TabsList drops its own border and takes `-mb-px` so the
          active trigger's 2px primary indicator covers the row's 1px line rather than stacking on
          top of it. `overflow-x-auto` keeps the tabs reachable when they outrun a phone; the
          trailing group is `shrink-0` so the ⋯ is never the thing that gets squeezed out. */}
      <div className="flex items-center gap-2 border-b border-border px-4">
        <TabsList className="-mb-px min-w-0 overflow-x-auto border-b-0">
          <TabsTrigger value="browse">{t('settings.marketplace.browse')}</TabsTrigger>
          <TabsTrigger value="installed">{t('settings.marketplace.installedTab')} ({installedOnePerPackage.length})</TabsTrigger>
          <TabsTrigger value="registries">{t('settings.marketplace.registriesTab')}</TabsTrigger>
        </TabsList>
        <div className="ml-auto flex shrink-0 items-center gap-2">
          {tab === 'browse' && props.source ? (
            /* ⚠ Hidden below `sm`. The three tabs need 262px and a 360px phone has 288px once the
               padding and the ⋯ are paid for — there is no room left for a label that says anything.
               Showing it anyway squeezed the tab strip to 210px and truncated "Registries" to
               "Registri". The tabs win: this label is informational, and the same source is named on
               every card ("from Local registry"). */
            <span className="hidden max-w-[10rem] truncate text-xs text-muted-foreground sm:inline" data-testid="registry-source">
              {props.source === 'http' ? t('settings.marketplace.sourceRemote', { host: props.host ?? '' }) : t('settings.marketplace.sourceLocal')}
            </span>
          ) : null}
          <HeaderActions
            tab={tab}
            onRefresh={props.onRefresh}
            onAddRegistry={() => registriesApi.current?.openCreate()}
          />
        </div>
      </div>

      <TabsContent value="browse" className="flex min-h-0 flex-1 flex-col">
        <div className="px-4 pt-4">
          <FilterBar filter={filter} setFilter={setFilter} typeFilter={typeFilter} setTypeFilter={setTypeFilter} />
        </div>
        {/* `mx-0` cancels Divider's built-in `-mx-4`: it assumes a `p-4` parent, and this row is
            already full width. */}
        <Divider className="mx-0" />
        {/* ⛔ The card list owns a scroll region. `marketplace-page` is `overflow-hidden`, so without
            one a registry holding more bundles than fit was simply CLIPPED and unreachable — measured
            at 360x340 with a single card: panel scrollHeight 202 vs clientHeight 155, zero scrollable
            elements on the page. Same defect as Settings ▸ Laboratory.
            ⚠ The Divider stays ABOVE this box. It bleeds edge-to-edge with negative margins and an
            `overflow-auto` ancestor would clip it (AGENTS.md section 5). */}
        <div className="min-h-0 flex-1 overflow-y-auto p-4">
          {!props.configured ? (
            <div className="px-1 py-6 text-sm text-muted-foreground">{t('settings.marketplace.notConfigured')}</div>
          ) : browseEntries.length === 0 && props.loadError ? (
            // The reason stays under the text after the toast closes.
            <LoadFailed detail={props.loadError} />
          ) : browseEntries.length === 0 ? (
            <div className="px-1 py-6 text-center text-sm text-muted-foreground">{t('settings.marketplace.emptyBrowse')}</div>
          ) : (
            <div className="grid gap-3" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(220px, 1fr))' }}>
              {browseEntries.map((e) => <PackageCard key={e.ref ?? e.id} entry={e} onClick={() => setSelected({ source: 'browse', id: e.id, version: e.version, type: e.type, ref: e.ref })} />)}
            </div>
          )}
        </div>
      </TabsContent>

      <TabsContent value="installed" className="flex min-h-0 flex-1 flex-col">
        <div className="px-4 pt-4">
          <FilterBar filter={filter} setFilter={setFilter} typeFilter={typeFilter} setTypeFilter={setTypeFilter} />
        </div>
        {/* `mx-0` cancels Divider's built-in `-mx-4`: it assumes a `p-4` parent, and this row is
            already full width. */}
        <Divider className="mx-0" />
        {/* ⛔ The card list owns a scroll region. `marketplace-page` is `overflow-hidden`, so without
            one a registry holding more bundles than fit was simply CLIPPED and unreachable — measured
            at 360x340 with a single card: panel scrollHeight 202 vs clientHeight 155, zero scrollable
            elements on the page. Same defect as Settings ▸ Laboratory.
            ⚠ The Divider stays ABOVE this box. It bleeds edge-to-edge with negative margins and an
            `overflow-auto` ancestor would clip it (AGENTS.md section 5). */}
        <div className="min-h-0 flex-1 overflow-y-auto p-4">
          {installedEntries.length === 0 ? (
            <div className="px-1 py-6 text-center text-sm text-muted-foreground">{t('settings.marketplace.emptyInstalled')}</div>
          ) : (
            <div className="grid gap-3" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(220px, 1fr))' }}>
              {installedEntries.map((e) => <PackageCard key={`${e.type}:${e.id}`} entry={e} onClick={() => setSelected({ source: 'installed', id: e.id, version: e.version, type: e.type, followActive: e.active === true })} />)}
            </div>
          )}
        </div>
      </TabsContent>

      {/* ⛔ `flex flex-col`, not just `flex-1`. RegistriesTab fills with `flex-1` and its Table with
          `wrapperClassName="min-h-0 flex-1"`, but a fill child needs a FLEX COLUMN parent — in a block
          box `flex-1` is inert and the table stopped short, leaving dead background under the
          pagination row. Same trap as Terminology's tables in the 2026-07-31 mobile pass.
          Safe only because ui/tabs.tsx already ships `data-[state=inactive]:hidden`: a `display`
          utility here ties the UA `[hidden]{display:none}` rule on specificity, and without that guard
          the inactive panel would stay laid out and steal the space back. */}
      <TabsContent value="registries" className="flex min-h-0 flex-1 flex-col">
        <RegistriesTab onChanged={props.onRefresh} onSaved={props.onRegistrySaved} onReady={bindRegistries} />
      </TabsContent>
    </Tabs>
  );
}
