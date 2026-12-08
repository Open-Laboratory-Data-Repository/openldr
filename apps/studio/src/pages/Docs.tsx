import { useCallback, useEffect, useMemo, useRef, useState, type RefObject } from 'react';
import { Link, useLocation, useParams } from 'react-router-dom';
import { PanelLeftClose, PanelLeftOpen, Download, ListTree } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { AppShell } from '../shell/AppShell';
import { isNarrowViewport, useIsNarrowViewport } from '@/lib/viewport';
import {
  DOC_GROUPS,
  DOC_GUIDES,
  DOC_VERSIONS,
  DEFAULT_DOC_VERSION,
  list,
  resolve,
  type DocAudience,
  type DocDifficulty,
  type DocSection,
  type Locale,
} from '../docs/registry';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { buildIndex, searchDocs } from '../docs/search';
import { mayReadGuide } from '../docs/access';
import { useAuth } from '../auth/AuthProvider';
import { DocMarkdown } from '../docs/DocMarkdown';
import { Lightbox, type LightboxImage } from '../docs/Lightbox';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Sheet, SheetContent, SheetTitle, SheetTrigger } from '@/components/ui/sheet';
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSub,
  DropdownMenuSubTrigger,
  DropdownMenuSubContent,
} from '@/components/ui/dropdown-menu';
import { exportDocs, type ExportFormat, type ExportScope } from '../docs/export/download';
import { extractToc, wantsToc, type TocEntry } from '../docs/toc';

/**
 * Scroll the reading pane to a heading. Same-page only, so the route never changes.
 *
 * Screenshots load lazily and have no size until they do, so a picture above the heading can
 * load after the jump and push the heading down out of view. For a moment after the jump,
 * any change in the article's size scrolls the heading back to the top.
 */
function goToHeading(id: string): void {
  const heading = document.getElementById(id);
  if (!heading) return;
  heading.scrollIntoView({ block: 'start' });
  const article = heading.closest('.doc-content');
  if (!article || typeof ResizeObserver === 'undefined') return;
  const observer = new ResizeObserver(() => heading.scrollIntoView({ block: 'start' }));
  // The reader scrolling on their own ends it at once.
  const stop = () => {
    observer.disconnect();
    for (const type of ['wheel', 'touchstart', 'keydown'] as const) window.removeEventListener(type, stop);
  };
  for (const type of ['wheel', 'touchstart', 'keydown'] as const) window.addEventListener(type, stop, { passive: true });
  observer.observe(article);
  window.setTimeout(stop, 1500);
}

/** The heading the reader is in: the last one whose top has scrolled past the pane's top. */
function useActiveHeading(pane: RefObject<HTMLDivElement | null>, entries: TocEntry[]): string | null {
  const [active, setActive] = useState<string | null>(entries[0]?.id ?? null);
  useEffect(() => {
    const el = pane.current;
    if (!el || entries.length === 0) return;
    let frame = 0;
    const update = () => {
      frame = 0;
      const top = el.getBoundingClientRect().top + 24;
      let current = entries[0].id;
      for (const entry of entries) {
        const heading = document.getElementById(entry.id);
        if (heading && heading.getBoundingClientRect().top <= top) current = entry.id;
      }
      // The final heading may be too close to the page end to reach the pane's top.
      if (el.clientHeight > 0 && el.scrollHeight > el.clientHeight
        && el.scrollTop + el.clientHeight >= el.scrollHeight - 2) current = entries[entries.length - 1].id;
      setActive(current);
    };
    const onScroll = () => { if (!frame) frame = requestAnimationFrame(update); };
    update();
    el.addEventListener('scroll', onScroll, { passive: true });
    const observer = new ResizeObserver(onScroll);
    observer.observe(el);
    if (el.firstElementChild) observer.observe(el.firstElementChild);
    return () => {
      observer.disconnect();
      el.removeEventListener('scroll', onScroll);
      if (frame) cancelAnimationFrame(frame);
    };
  }, [pane, entries]);
  return active;
}

/** The right-hand "On this page" list. Only on wide screens; narrow ones get the toolbar menu. */
function OnThisPage({ entries, active, pane }: {
  entries: TocEntry[]; active: string | null; pane: RefObject<HTMLDivElement | null>;
}) {
  const { t } = useTranslation();
  const listRef = useRef<HTMLDivElement>(null);
  const reveal = useCallback((target: HTMLElement | null) => {
    const list = listRef.current;
    if (!list || !target || !list.clientHeight) return;
    const bounds = list.getBoundingClientRect();
    const item = target.getBoundingClientRect();
    if (item.top < bounds.top) list.scrollTop -= bounds.top - item.top;
    else if (item.bottom > bounds.bottom) list.scrollTop += item.bottom - bounds.bottom;
  }, []);
  useEffect(() => {
    const list = listRef.current;
    if (!list) return;
    const followActive = () => reveal(list.querySelector<HTMLElement>('[aria-current="location"]'));
    followActive();
    const observer = new ResizeObserver(followActive);
    observer.observe(list);
    if (pane.current) observer.observe(pane.current);
    return () => observer.disconnect();
  }, [active, entries, pane, reveal]);
  return (
    <nav aria-label={t('docsPage.onThisPage')} className="sticky top-0 hidden max-h-[calc(100dvh-9rem)] w-56 shrink-0 self-start xl:flex xl:flex-col">
      <div className="shrink-0 px-3 pb-2 text-[10px] font-semibold uppercase tracking-wide text-muted-foreground/60">
        {t('docsPage.onThisPage')}
      </div>
      {/* Only code and keyboard focus move this list. Wheel input scrolls the article. */}
      <div ref={listRef} className="min-h-0 overflow-hidden" onFocus={(event) => reveal(event.target)}>
        {entries.map((entry) => (
          <a
            key={entry.id}
            href={`#${entry.id}`}
            aria-current={entry.id === active ? 'location' : undefined}
            onClick={(event) => {
              event.preventDefault();
              goToHeading(entry.id);
            }}
            className={`block border-l-2 py-1 text-xs no-underline transition-colors ${
              entry.level === 3 ? 'pl-6 pr-3' : 'px-3'
            } ${
              entry.id === active
                ? 'border-primary text-primary'
                : 'border-transparent text-muted-foreground hover:text-foreground'
            }`}
          >
            {entry.text}
          </a>
        ))}
      </div>
    </nav>
  );
}

const AUDIENCE_KEYS: Record<DocAudience, string> = {
  'all-users': 'docsPage.audienceAllUsers',
  'lab-users': 'docsPage.audienceLabUsers',
  'lab-managers': 'docsPage.audienceLabManagers',
  administrators: 'docsPage.audienceAdministrators',
};

const DIFFICULTY_KEYS: Record<DocDifficulty, string> = {
  beginner: 'docsPage.difficultyBeginner',
  intermediate: 'docsPage.difficultyIntermediate',
  advanced: 'docsPage.difficultyAdvanced',
};

function GuideLink({
  section,
  activeSlug,
  onSelect,
}: {
  section: DocSection;
  activeSlug: string;
  onSelect?: () => void;
}) {
  const { t } = useTranslation();
  return (
    <Link
      to={`/docs/${section.slug}`}
      onClick={onSelect}
      aria-current={section.slug === activeSlug ? 'page' : undefined}
      className={`block border-l-2 px-3 py-2 text-sm no-underline transition-colors ${
        section.slug === activeSlug
          ? 'border-primary bg-accent text-primary'
          : 'border-transparent text-foreground/85 hover:bg-accent hover:text-foreground'
      }`}
    >
      <span>{section.title}</span>
      {section.status === 'coming-soon' && (
        <Badge variant="outline" className="ml-2 align-middle text-[10px]">
          {t('docsPage.comingSoon')}
        </Badge>
      )}
    </Link>
  );
}

export function Docs() {
  const { slug } = useParams();
  const { i18n, t } = useTranslation();
  const locale: Locale = (['en', 'fr', 'pt'] as const).includes(i18n.language as Locale)
    ? (i18n.language as Locale)
    : 'en';
  const [query, setQuery] = useState('');
  // Collapse the docs table-of-contents by default on phone-width screens so the article gets the
  // full width; desktop opens expanded as before.
  const [collapsed, setCollapsed] = useState(
    isNarrowViewport,
  );
  // Close phone navigation on a route change or when the viewport first narrows.
  const narrow = useIsNarrowViewport();
  useEffect(() => { if (narrow) setCollapsed(true); }, [narrow, slug]);
  const [lightbox, setLightbox] = useState<LightboxImage | null>(null);
  const [exportError, setExportError] = useState<string | null>(null);
  const [version, setVersion] = useState(DEFAULT_DOC_VERSION);
  const contentRef = useRef<HTMLDivElement>(null);

  // The list and search show only the guides a person can use (roles part 4). A link to any guide
  // still opens it, so the lookup by slug keeps them all.
  const { hasCapability } = useAuth();
  const allSections = useMemo(() => list(locale, version), [locale, version]);
  const sections = useMemo(() => allSections.filter((candidate) => mayReadGuide(candidate, hasCapability)), [allSections, hasCapability]);
  const index = useMemo(() => buildIndex(sections), [sections]);
  const hits = useMemo(() => searchDocs(index, query), [index, query]);
  const sectionBySlug = useMemo(
    () => new Map(allSections.map((candidate) => [candidate.slug, candidate])),
    [sections],
  );

  const defaultSlug = sections[0]?.slug ?? 'start-here';
  const activeSlug = slug ?? defaultSlug;
  const section = resolve(locale, activeSlug, version);
  // Reset the reading pane to the top whenever the active guide changes.
  useEffect(() => {
    if (contentRef.current) contentRef.current.scrollTop = 0;
  }, [activeSlug]);
  // A link such as /docs/dashboard#load-the-sample-data opens that page at that heading.
  const { hash } = useLocation();
  useEffect(() => {
    if (!hash) return;
    const frame = requestAnimationFrame(() => goToHeading(decodeURIComponent(hash.slice(1))));
    return () => cancelAnimationFrame(frame);
  }, [activeSlug, hash]);
  const toc = useMemo(() => (section ? extractToc(section.content).filter((entry) => entry.level === 2) : []), [section?.content]);
  const showToc = wantsToc(toc);
  const activeHeading = useActiveHeading(contentRef, showToc ? toc : []);
  const navSections = useMemo(() => {
    if (!query.trim()) return sections;
    return hits
      .map((hit) => sectionBySlug.get(hit.slug))
      .filter((candidate): candidate is DocSection => candidate != null);
  }, [hits, query, sectionBySlug, sections]);
  const orderedSections = useMemo(
    () =>
      DOC_GUIDES.map((guide) => sectionBySlug.get(guide.slug)).filter(
        (candidate): candidate is DocSection => candidate != null && mayReadGuide(candidate, hasCapability),
      ),
    [sectionBySlug, hasCapability],
  );
  const activeIndex = orderedSections.findIndex((candidate) => candidate.slug === activeSlug);
  const previousSection = activeIndex > 0 ? orderedSections[activeIndex - 1] : null;
  const nextSection =
    activeIndex >= 0 && activeIndex < orderedSections.length - 1
      ? orderedSections[activeIndex + 1]
      : null;
  const relatedSections = section
    ? section.relatedSlugs
        .filter((relatedSlug) => relatedSlug !== section.slug)
        .map((relatedSlug) => sectionBySlug.get(relatedSlug))
        .filter((candidate): candidate is DocSection => candidate != null && mayReadGuide(candidate, hasCapability))
    : [];

  const onExport = (scope: ExportScope, format: ExportFormat) => {
    if (!section) return;
    setExportError(null);
    exportDocs({ scope, format, active: section, all: sections }).catch(() => {
      setExportError(t('docsPage.exportFailed', { format: format.toUpperCase() }));
    });
  };

  const navigation = (
    <>
      <div className="flex h-12 shrink-0 items-center gap-2 border-b border-border px-2">
        <Button
          variant="ghost"
          size="icon"
          className={narrow ? 'h-11 w-11 shrink-0' : undefined}
          onClick={() => setCollapsed((c) => !c)}
          aria-label={
            collapsed ? t('docsPage.expandSidebar') : t('docsPage.collapseSidebar')
          }
          title={collapsed ? t('docsPage.expandShort') : t('docsPage.collapseShort')}
        >
          {collapsed ? (
            <PanelLeftOpen className="h-4 w-4" />
          ) : (
            <PanelLeftClose className="h-4 w-4" />
          )}
        </Button>
        {!collapsed && (
          <Input
            className="min-w-0"
            placeholder={t('docsPage.searchPlaceholder')}
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            aria-label={t('docsPage.search')}
          />
        )}
      </div>
      {!collapsed && (
        <div className="shrink-0 border-b border-border px-2 py-2">
          <Select value={version} onValueChange={setVersion}>
            <SelectTrigger
              className="h-8 w-full gap-1 px-2 text-xs"
              aria-label={t('docsPage.versionLabel')}
            >
              <span className="text-muted-foreground">{t('common.version')}</span>
              <span className="ml-auto text-right"><SelectValue /></span>
            </SelectTrigger>
            <SelectContent align="start" className="w-[var(--radix-select-trigger-width)]">
              {DOC_VERSIONS.map((docVersion) => (
                <SelectItem key={docVersion} value={docVersion} className="text-xs">
                  {docVersion}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      )}
      {!collapsed && (
        <nav
          aria-label={t('docsPage.sections')}
          className="flex flex-1 flex-col overflow-y-auto py-1"
        >
          {query.trim() ? (
            <>
              <div className="px-3 py-1 text-[10px] font-semibold uppercase tracking-wide text-muted-foreground/60">
                {t('docsPage.searchResults')}
              </div>
              {navSections.map((navSection) => (
                <GuideLink
                  key={navSection.slug}
                  section={navSection}
                  activeSlug={activeSlug}
                  onSelect={() => { if (narrow) setCollapsed(true); }}
                />
              ))}
            </>
          ) : (
            DOC_GROUPS.map((group) => ({
              group,
              items: navSections.filter((navSection) => navSection.group === group.id),
            }))
              .filter((entry) => entry.items.length > 0)
              .map(({ group, items }, idx) => (
                <div
                  key={group.id}
                  className={`pb-1${idx > 0 ? ' mt-1 border-t border-border pt-2' : ''}`}
                >
                  <div className="px-3 py-1 text-[10px] font-semibold uppercase tracking-wide text-muted-foreground/60">
                    {group.titles?.[locale] ?? group.title}
                  </div>
                  {items.map((navSection) => (
                    <GuideLink
                      key={navSection.slug}
                      section={navSection}
                      activeSlug={activeSlug}
                      onSelect={() => { if (narrow) setCollapsed(true); }}
                    />
                  ))}
                </div>
              ))
          )}
          {navSections.length === 0 && (
            <p className="px-3 py-2 text-sm text-muted-foreground">{t('docsPage.noResults')}</p>
          )}
        </nav>
      )}
    </>
  );

  return (
    <AppShell title={t('docsPage.title')} fullBleed>
      {/* Edge-to-edge: no outer frame or padding — structure comes only from the
          sidebar border-r and the matching h-12 header separators (corlix style). */}
      <div className="ui-scope flex min-h-0 flex-1 overflow-hidden">
        {/* Inner sidebar — a border-r column (not a card), collapsible. */}
        {narrow ? (
          <Sheet open={!collapsed} onOpenChange={(open) => setCollapsed(!open)}>
            <aside className="flex w-12 shrink-0 flex-col border-r border-border">
              <div className="flex h-12 shrink-0 items-center justify-center border-b border-border">
                <SheetTrigger asChild>
                  <Button variant="ghost" size="icon" className="h-11 w-11" aria-label={t('docsPage.expandSidebar')}>
                    <PanelLeftOpen className="h-4 w-4" />
                  </Button>
                </SheetTrigger>
              </div>
            </aside>
            <SheetContent
              hideClose
              aria-describedby={undefined}
              className="left-0 right-auto h-dvh w-72 max-w-[calc(100vw-3rem)] gap-0 overflow-hidden border-l-0 border-r p-0"
            >
              <SheetTitle className="sr-only">{t('nav.docs')}</SheetTitle>
              {navigation}
            </SheetContent>
          </Sheet>
        ) : (
          <aside
            className={`flex shrink-0 flex-col border-r border-border transition-[width] duration-200 ease-in-out ${collapsed ? 'w-12' : 'w-64'}`}
          >
            {navigation}
          </aside>
        )}

        {/* Content — borderless; the toolbar matches the sidebar header height (h-12)
            so the two bottom borders line up across the page. */}
        <section className="flex min-w-0 flex-1 flex-col">
          <div className="flex h-12 shrink-0 items-center justify-end gap-2 border-b border-border px-2">
            {exportError && (
              <span role="status" aria-live="polite" className="mr-auto text-xs text-destructive">
                {exportError}
              </span>
            )}
            {showToc && (
              // Every task remains available, including those outside the pinned panel's view.
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button variant="ghost" size="icon" aria-label={t('docsPage.onThisPage')}>
                    <ListTree className="h-4 w-4" />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="max-h-[70dvh] max-w-[80vw] overflow-y-auto">
                  {toc.map((entry) => (
                    <DropdownMenuItem
                      key={entry.id}
                      className={entry.level === 3 ? 'pl-6 text-xs' : 'text-sm'}
                      onSelect={() => goToHeading(entry.id)}
                    >
                      {entry.text}
                    </DropdownMenuItem>
                  ))}
                </DropdownMenuContent>
              </DropdownMenu>
            )}
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="ghost" size="icon" aria-label={t('docsPage.download')}>
                  <Download className="h-4 w-4" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                {(['page', 'all'] as ExportScope[]).map((scope) => (
                  <DropdownMenuSub key={scope}>
                    <DropdownMenuSubTrigger>
                      {scope === 'page' ? t('docsPage.thisPage') : t('docsPage.allDocs')}
                    </DropdownMenuSubTrigger>
                    <DropdownMenuSubContent>
                      <DropdownMenuItem onSelect={() => onExport(scope, 'md')}>
                        {t('docsPage.markdown')}
                      </DropdownMenuItem>
                      <DropdownMenuItem onSelect={() => onExport(scope, 'pdf')}>
                        PDF (.pdf)
                      </DropdownMenuItem>
                      <DropdownMenuItem onSelect={() => onExport(scope, 'docx')}>
                        {t('docsPage.word')}
                      </DropdownMenuItem>
                    </DropdownMenuSubContent>
                  </DropdownMenuSub>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
          <div ref={contentRef} className="flex-1 overflow-y-auto p-6">
            <div className="flex gap-8">
            <div className="min-w-0 flex-1">
            {!section ? (
              <p className="text-sm text-muted-foreground">
                {t('docsPage.pageNotFound')}{' '}
                <Link to="/docs" className="text-primary">
                  {t('docsPage.allDocs')}
                </Link>
              </p>
            ) : (
              <>
                {section.localeUsed !== locale && (
                  <p className="mb-3 text-xs text-muted-foreground">
                    {t('docsPage.notTranslated')}
                  </p>
                )}
                <div className="mb-4 flex flex-wrap gap-2" aria-label={t('docsPage.metadata')}>
                  {section.audience.map((audience) => (
                    <Badge key={audience} variant="secondary">
                      {t(AUDIENCE_KEYS[audience])}
                    </Badge>
                  ))}
                  {section.requiredRoles.length === 0 ? (
                    <Badge variant="outline">{t('docsPage.noRole')}</Badge>
                  ) : (
                    section.requiredRoles.map((role) => (
                      <Badge key={role} variant="outline">
                        {role}
                      </Badge>
                    ))
                  )}
                  <Badge variant="outline">{t('docsPage.minutes', { count: section.estimatedMinutes })}</Badge>
                  <Badge variant="outline">{t(DIFFICULTY_KEYS[section.difficulty])}</Badge>
                </div>
                <div className="doc-content">
                  <DocMarkdown content={section.content} onImageClick={setLightbox} />
                </div>
                {(previousSection || nextSection || relatedSections.length > 0) && (
                  <div className="mt-8 border-t border-border pt-4">
                    <div className="flex flex-wrap justify-between gap-3">
                      {previousSection ? (
                        <Link to={`/docs/${previousSection.slug}`} className="text-sm text-primary">
                          {t('docsPage.previous', { title: previousSection.title })}
                        </Link>
                      ) : (
                        <span />
                      )}
                      {nextSection && (
                        <Link to={`/docs/${nextSection.slug}`} className="text-sm text-primary">
                          {t('docsPage.next', { title: nextSection.title })}
                        </Link>
                      )}
                    </div>
                    {relatedSections.length > 0 && (
                      <div className="mt-4">
                        <h2 className="text-base font-semibold">{t('docsPage.related')}</h2>
                        <div className="mt-2 flex flex-wrap gap-2">
                          {relatedSections.map((relatedSection) => (
                            <Link
                              key={relatedSection.slug}
                              to={`/docs/${relatedSection.slug}`}
                              className="rounded-md border border-border px-3 py-1 text-sm text-primary no-underline hover:bg-accent"
                            >
                              {relatedSection.title}
                            </Link>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </>
            )}
            </div>
            {showToc && <OnThisPage entries={toc} active={activeHeading} pane={contentRef} />}
            </div>
          </div>
        </section>
      </div>
      <Lightbox image={lightbox} onClose={() => setLightbox(null)} />
    </AppShell>
  );
}
