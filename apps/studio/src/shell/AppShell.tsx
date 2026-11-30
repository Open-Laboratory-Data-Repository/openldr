import { type ReactNode, useEffect, useState } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import {
  LayoutDashboard, FileText, BookOpen, Library, FileInput, Users, ShieldCheck, Settings,
  Workflow, Activity, Database, PanelLeftClose, PanelLeftOpen, PanelRight, Menu, X, Sun, Moon, LogOut, PencilRuler, ShieldAlert, Building2, FlaskConical, Contact, KeyRound, type LucideIcon,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { SUPPORTED_LANGUAGES, setLanguage } from '@/i18n/language';
import { useAuth } from '@/auth/AuthProvider';
import { ChangePasswordSheet } from '@/auth/ChangePasswordSheet';
import { useTheme } from './useTheme';
import { toast } from 'sonner';
import { useSidebar } from './useSidebar';
import { setUserPreference, useUserPreferences } from './userPreferences';
import { Button } from '@/components/ui/button';
import { TruncatedText } from '@/components/ui/truncated-text';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip';
import {
  DropdownMenu, DropdownMenuTrigger, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator,
  DropdownMenuSub, DropdownMenuSubTrigger, DropdownMenuSubContent,
} from '@/components/ui/dropdown-menu';
import { cn } from '@/lib/cn';
import { listPluginUis, type LayoutPreset, type PluginUiEntry } from '@/api';
import { layoutInForce, useLayouts } from './layouts';
import { pluginNavIcon } from '@/plugins/icons';
import { pluginPagePath, visiblePluginEntries } from '@/plugins/pluginAccess';
import { closePluginPanel, openPluginPanel, syncPluginPanel, usePluginPanel } from '@/plugins/pluginPanel';
import { onPluginsChanged } from '@/plugins/pluginEvents';
import { NotificationBell } from './NotificationBell';
import { NotificationToaster } from './NotificationToaster';
import { SidebarNav } from './SidebarNav';
import { SETTINGS_CAPS } from '@/pages/settings/settingsNav';

// Exported for the first-page choice: StartPageGate only redirects to a page listed here.
export const NAV: { to: string; labelKey: string; end: boolean; icon: LucideIcon; caps?: string[] }[] = [
  { to: '/', labelKey: 'nav.dashboard', end: true, icon: LayoutDashboard, caps: ['dashboards.view'] },
  { to: '/reports', labelKey: 'nav.reports', end: false, icon: FileText, caps: ['reports.view'] },
  { to: '/report-designer', labelKey: 'nav.reportDesigner', end: false, icon: PencilRuler, caps: ['reports.edit_templates'] },
  { to: '/query', labelKey: 'nav.query', end: false, icon: Database, caps: ['query.run'] },
  { to: '/workflows', labelKey: 'nav.workflows', end: false, icon: Workflow, caps: ['workflows.view'] },
  { to: '/terminology', labelKey: 'nav.terminology', end: false, icon: Library, caps: ['terminology.view'] },
  { to: '/facilities', labelKey: 'nav.facilities', end: false, icon: Building2, caps: ['facilities.view'] },
  { to: '/test-catalog', labelKey: 'nav.testCatalog', end: false, icon: FlaskConical, caps: ['terminology.view'] },
  { to: '/patients', labelKey: 'nav.patients', end: false, icon: Contact, caps: ['patients.view'] },
  { to: '/forms', labelKey: 'nav.forms', end: false, icon: FileInput, caps: ['forms.view'] },
  { to: '/users', labelKey: 'nav.users', end: false, icon: Users, caps: ['users.view'] },
  // Sites lives under Settings → Sites (not a top-level nav item) so it isn't mistaken for a
  // Facilities / master facility list.
  { to: '/audit', labelKey: 'nav.audit', end: false, icon: ShieldCheck, caps: ['audit.view'] },
  { to: '/activity', labelKey: 'nav.activity', end: false, icon: Activity, caps: ['activity.view'] },
  { to: '/docs', labelKey: 'nav.docs', end: false, icon: BookOpen },
];

/** The sidebar pages this user sees: those their capabilities allow, then, under a layout, only
 *  the ones it lists. Docs always shows. A layout only hides; it never adds a page. The first-page
 *  choice and StartPageGate use this same list. */
export function visibleNav(hasCapability: (c: string) => boolean, layout: LayoutPreset | null): typeof NAV {
  return NAV
    .filter((n) => !n.caps || n.caps.some((c) => hasCapability(c)))
    .filter((n) => !layout || n.to === '/docs' || layout.pages.includes(n.to));
}

export function AppShell({
  title,
  children,
  fullBleed = false,
}: {
  title: string;
  children: ReactNode;
  fullBleed?: boolean;
}) {
  const [theme, toggleTheme] = useTheme();
  const [collapsed, toggleSidebar] = useSidebar();
  const { prefs } = useUserPreferences();
  const { list: layoutList } = useLayouts();
  const [mobileOpen, setMobileOpen] = useState(false);
  const { user, signOut, hasCapability, authEnforced, authMode } = useAuth();
  // Only local sign-in keeps passwords here. Keycloak and OIDC change them at the provider.
  const localSignIn = authMode === 'local';
  const [changePasswordOpen, setChangePasswordOpen] = useState(false);
  const layout = layoutInForce(prefs, layoutList);
  const roleDefault = layoutInForce({}, layoutList);
  const nav = visibleNav(hasCapability, layout);
  const startPage = prefs.startPage ?? layout?.startPage ?? '/';
  const [pluginUis, setPluginUis] = useState<PluginUiEntry[]>([]);
  const location = useLocation();
  // Close the mobile drawer whenever the route changes (covers nav links, the user-menu
  // Settings item, and any programmatic navigation) so it never lingers over a new page.
  useEffect(() => { setMobileOpen(false); }, [location.pathname]);
  useEffect(() => {
    let cancelled = false;
    const read = () => {
      void listPluginUis()
        .then((list) => {
          if (cancelled) return;
          const entries = Array.isArray(list) ? list : [];
          setPluginUis(entries);
          // Close an open side panel whose plugin no longer offers one (disabled, removed, switched off).
          syncPluginPanel(entries);
        })
        .catch(() => { if (!cancelled) setPluginUis([]); });
    };
    read();
    // Settings keeps this shell mounted across its pages, so a plugin change made there must ask
    // for a fresh list rather than wait for the next mount.
    const off = onPluginsChanged(read);
    return () => { cancelled = true; off(); };
  }, []);
  const navigate = useNavigate();
  const { t, i18n } = useTranslation();
  const panelPlugins = pluginUis.filter((p) => p.sites?.panel);
  // Plugin pages in the sidebar: those this user may open, and under a layout only those it lists.
  const pluginNav = visiblePluginEntries(pluginUis, user?.roles ?? [], hasCapability, layout);
  // An open plugin side panel is fixed to the right edge. Pad the page by its width on desktop so it
  // never covers page content or the ⋯ menus that sit at the right.
  const panelOpen = usePluginPanel() !== null;

  const userTrigger = (
    <DropdownMenuTrigger asChild>
      <button
        type="button"
        aria-label={user?.username ? t('common.openUserMenuFor', { username: user.username }) : t('common.openUserMenu')}
        className={cn(
          'flex w-full items-center gap-2 rounded-md p-1 text-left transition-colors hover:bg-accent focus:outline-none focus-visible:ring-2 focus-visible:ring-ring',
          collapsed && 'md:justify-center',
        )}
      >
        <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-primary text-xs font-semibold text-primary-foreground">
          {(user?.username?.[0] ?? 'O').toUpperCase()}
        </span>
        <div className={cn('min-w-0 leading-tight', collapsed && 'md:hidden')}>
          <TruncatedText as="div" text={user?.username ?? ''} className="text-xs font-medium text-foreground" />
          <TruncatedText as="div" text={user?.roles?.[0] ?? ''} className="text-[10px] text-muted-foreground" />
        </div>
      </button>
    </DropdownMenuTrigger>
  );

  return (
    <TooltipProvider delayDuration={300}>
    {/* `h-dvh`, not `h-screen`: `100vh` on mobile browsers is the LARGE viewport (URL bar
        retracted), so while the bar is showing the real visible area is shorter. Combined with
        `overflow-hidden` that puts anything pinned to the bottom — pagination footers, save
        bars — under the browser chrome with no way to scroll to it. `100dvh` tracks the
        actually-visible height. */}
    <div className="ui-scope flex h-dvh overflow-hidden">
      <NotificationToaster />
      {localSignIn && <ChangePasswordSheet open={changePasswordOpen} onOpenChange={setChangePasswordOpen} />}
      {/* Scrim behind the mobile drawer; tapping it closes the menu. Desktop never shows it. */}
      {mobileOpen && (
        <div
          className="fixed inset-0 z-40 bg-black/50 md:hidden"
          aria-hidden="true"
          onClick={() => setMobileOpen(false)}
        />
      )}
      <aside
        className={cn(
          'z-50 flex flex-col border-r border-border',
          // Mobile: off-canvas drawer sliding in from the left.
          'fixed inset-y-0 left-0 w-64 max-w-[82vw] transform transition-transform duration-200',
          mobileOpen ? 'translate-x-0' : '-translate-x-full',
          // Desktop: static column whose width toggles with the collapse control.
          'md:static md:z-auto md:max-w-none md:translate-x-0 md:transition-[width]',
          collapsed ? 'md:w-14' : 'md:w-60',
        )}
        style={{ background: 'var(--sidebar)' }}
      >
        <div className={cn('flex h-12 shrink-0 items-center justify-between border-b border-border px-3', collapsed && 'md:justify-center md:px-0')}>
          <span className={cn('font-semibold text-primary', collapsed && 'md:hidden')}>OpenLDR</span>
          {/* Desktop collapse toggle (hidden on mobile). */}
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                variant="ghost"
                size="icon"
                className="hidden md:inline-flex"
                onClick={toggleSidebar}
                aria-label={collapsed ? t('a11y.expandSidebar') : t('a11y.collapseSidebar')}
              >
                {collapsed ? <PanelLeftOpen className="h-4 w-4" /> : <PanelLeftClose className="h-4 w-4" />}
              </Button>
            </TooltipTrigger>
            <TooltipContent side="right" className="hidden md:block">{collapsed ? t('a11y.expandSidebar') : t('a11y.collapseSidebar')}</TooltipContent>
          </Tooltip>
          {/* Mobile drawer close button. */}
          <Button
            variant="ghost"
            size="icon"
            className="md:hidden"
            onClick={() => setMobileOpen(false)}
            aria-label={t('a11y.closeMenu')}
          >
            <X className="h-4 w-4" />
          </Button>
        </div>

        {/* Links keep one size. Those that do not fit move into a ⋯ menu, so the nav never scrolls. */}
        <SidebarNav
          items={[
            ...nav.map(({ to, labelKey, end, icon }) => ({ key: to, to, end, icon, label: t(labelKey) })),
            ...pluginNav.map((p) => ({ key: p.id, to: pluginPagePath(p.id), icon: pluginNavIcon(p.nav), label: p.nav.label })),
          ]}
          collapsed={collapsed}
          onNavigate={() => setMobileOpen(false)}
        />

        <div className="border-t border-border p-2">
          <DropdownMenu>
            {collapsed ? (
              <Tooltip>
                <TooltipTrigger asChild>{userTrigger}</TooltipTrigger>
                <TooltipContent side="right">{user?.username ?? ''}</TooltipContent>
              </Tooltip>
            ) : userTrigger}
            <DropdownMenuContent side="top" align="start" className="w-52">
              <div className="px-2 py-1.5 leading-tight">
                <TruncatedText as="div" text={user?.username ?? ''} className="text-sm font-medium text-foreground" />
                {user?.roles?.[0] && (
                  <TruncatedText as="div" text={user.roles[0].replace(/_/g, ' ')} className="text-xs text-muted-foreground" />
                )}
              </div>
              <DropdownMenuSeparator />
              <DropdownMenuSub>
                <DropdownMenuSubTrigger>{t('layout.language')}</DropdownMenuSubTrigger>
                <DropdownMenuSubContent>
                  {SUPPORTED_LANGUAGES.map((l) => (
                    <DropdownMenuItem
                      key={l.code}
                      onClick={() => void setLanguage(l.code)}
                      disabled={i18n.language === l.code}
                    >
                      {l.label}
                    </DropdownMenuItem>
                  ))}
                </DropdownMenuSubContent>
              </DropdownMenuSub>
              {/* The page that opens after sign-in. Only pages in this user's sidebar are offered. */}
              <DropdownMenuSub>
                <DropdownMenuSubTrigger data-testid="start-page-menu">{t('layout.startPage')}</DropdownMenuSubTrigger>
                <DropdownMenuSubContent className="max-h-[70dvh] overflow-y-auto">
                  {/* CE pages, then the plugin pages in this user's sidebar (StartPageGate opens those too). */}
                  {[
                    ...nav.map((n) => ({ to: n.to, label: t(n.labelKey) })),
                    ...pluginNav.map((p) => ({ to: pluginPagePath(p.id), label: p.nav.label })),
                  ].map((n) => (
                    <DropdownMenuItem
                      key={n.to}
                      data-testid={`start-page-${n.to}`}
                      disabled={startPage === n.to}
                      onClick={() => {
                        // Dashboard clears the saved page, unless a layout start page would then
                        // take over: then '/' is saved, so the Dashboard really opens first.
                        void setUserPreference({ startPage: n.to === '/' && !layout?.startPage ? null : n.to }).then((ok) => {
                          if (ok) toast.success(t('layout.startPageSaved', { page: n.label }));
                          else toast.error(t('layout.startPageNotSaved'));
                        });
                      }}
                    >
                      {n.label}
                    </DropdownMenuItem>
                  ))}
                </DropdownMenuSubContent>
              </DropdownMenuSub>
              {/* The sidebar layout: the role default, a named layout, or the full sidebar. */}
              {layoutList.layouts.length > 0 && (
                <DropdownMenuSub>
                  <DropdownMenuSubTrigger data-testid="layout-menu">{t('layout.layout')}</DropdownMenuSubTrigger>
                  <DropdownMenuSubContent className="max-h-[70dvh] overflow-y-auto">
                    <DropdownMenuItem
                      data-testid="layout-pick-default"
                      disabled={prefs.layout === undefined}
                      onClick={() => void setUserPreference({ layout: null })}
                    >
                      {t('layout.layoutRoleDefault', { name: roleDefault?.name ?? t('layout.layoutFull') })}
                    </DropdownMenuItem>
                    {layoutList.layouts.map((l) => (
                      <DropdownMenuItem
                        key={l.id}
                        data-testid={`layout-pick-${l.id}`}
                        disabled={prefs.layout === l.id}
                        onClick={() => void setUserPreference({ layout: l.id })}
                      >
                        {l.name}
                      </DropdownMenuItem>
                    ))}
                    <DropdownMenuItem
                      data-testid="layout-pick-full"
                      disabled={prefs.layout === 'full'}
                      onClick={() => void setUserPreference({ layout: 'full' })}
                    >
                      {t('layout.layoutFull')}
                    </DropdownMenuItem>
                  </DropdownMenuSubContent>
                </DropdownMenuSub>
              )}
              <DropdownMenuSeparator />
              {/* Shown when the user can open at least one Settings section, the same rule as the /settings route. */}
              {SETTINGS_CAPS.some((c) => hasCapability(c)) && (
                <DropdownMenuItem onClick={() => navigate('/settings')}>
                  <Settings className="mr-2 h-4 w-4" />
                  {t('layout.settings')}
                </DropdownMenuItem>
              )}
              {localSignIn && (
                <DropdownMenuItem onClick={() => setChangePasswordOpen(true)}>
                  <KeyRound className="mr-2 h-4 w-4" />
                  {t('auth.changePassword')}
                </DropdownMenuItem>
              )}
              <DropdownMenuItem onClick={signOut}>
                <LogOut className="mr-2 h-4 w-4" />
                {t('common.signOut')}
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex h-12 shrink-0 items-center justify-between gap-2 border-b border-border px-4 md:px-6">
          <div className="flex min-w-0 items-center gap-1">
            <Button
              variant="ghost"
              size="icon"
              className="-ml-1 md:hidden"
              // On a phone an open plugin panel fills the screen and would cover the drawer.
              onClick={() => { closePluginPanel(); setMobileOpen(true); }}
              aria-label={t('a11y.openMenu')}
            >
              <Menu className="h-5 w-5" />
            </Button>
            <span className="truncate font-medium">{title}</span>
          </div>
          <div className="flex shrink-0 items-center gap-1 sm:gap-2">
            {!authEnforced && (
              <Tooltip>
                <TooltipTrigger asChild>
                  <span
                    role="status"
                    aria-label={t('a11y.devBypassLabel')}
                    className="flex h-9 w-9 items-center justify-center rounded-md text-amber-500 dark:text-amber-400"
                  >
                    <ShieldAlert className="h-[18px] w-[18px]" />
                  </span>
                </TooltipTrigger>
                <TooltipContent side="bottom" className="max-w-xs">{t('a11y.devBypassTooltip')}</TooltipContent>
              </Tooltip>
            )}
            {/* Plugin side panels. The panel itself lives above the routes (PluginPanelHost). */}
            {panelPlugins.length > 0 && (
              <DropdownMenu>
                <Tooltip>
                  <TooltipTrigger asChild>
                    <DropdownMenuTrigger asChild>
                      <Button variant="ghost" size="icon" aria-label={t('plugins.sites.openPanel')} data-testid="plugin-panel-menu">
                        <PanelRight className="h-4 w-4" />
                      </Button>
                    </DropdownMenuTrigger>
                  </TooltipTrigger>
                  <TooltipContent side="bottom">{t('plugins.sites.openPanel')}</TooltipContent>
                </Tooltip>
                {/* No focus return to the button on close: focus belongs in the panel that just
                    opened, and a refocused button reopens its tooltip over the header. */}
                <DropdownMenuContent align="end" onCloseAutoFocus={(e) => e.preventDefault()}>
                  {panelPlugins.map((p) => (
                    <DropdownMenuItem key={p.id} onClick={() => openPluginPanel(p.id, p.sites!.panel!.title, p.permissionKeys ?? [], { label: p.nav.label, version: p.version, serial: p.devices?.serial === true })}>
                      {p.sites!.panel!.title}
                    </DropdownMenuItem>
                  ))}
                </DropdownMenuContent>
              </DropdownMenu>
            )}
            {hasCapability('notifications.view') && <NotificationBell />}
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  variant="ghost"
                  size="icon"
                  onClick={toggleTheme}
                  aria-label={theme === 'dark' ? t('a11y.switchToLight') : t('a11y.switchToDark')}
                >
                  {theme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
                </Button>
              </TooltipTrigger>
              <TooltipContent side="bottom">{theme === 'dark' ? t('a11y.lightMode') : t('a11y.darkMode')}</TooltipContent>
            </Tooltip>
          </div>
        </header>
        <main className={cn(fullBleed ? 'flex min-h-0 flex-1 flex-col' : 'min-h-0 flex-1 overflow-y-auto p-6', panelOpen && 'md:pr-96')}>{children}</main>
      </div>
    </div>
    </TooltipProvider>
  );
}
