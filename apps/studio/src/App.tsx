import { useTranslation } from 'react-i18next';
import { Routes, Route } from 'react-router-dom';
import { IssuedEdition } from './reports/IssuedEdition';
import { Reports } from './pages/Reports';
import { Terminology } from './pages/Terminology';
import { Docs } from './pages/Docs';
import { AppShell } from './shell/AppShell';
import { DashboardPage } from './dashboard/DashboardPage';
import { Audit } from './pages/Audit';
import { Activity } from './pages/Activity';
import { Notifications } from './pages/Notifications';
import { Users } from './pages/Users';
import { Facilities } from './pages/Facilities';
import { TestCatalog } from './pages/TestCatalog';
import { Patients } from '@/pages/Patients';
import { Sites } from './pages/settings/Sites';
import { CentralChanges } from './pages/settings/CentralChanges';
import { SettingsShell, SettingsIndexRedirect } from '@/pages/settings/SettingsShell';
import { General } from '@/pages/settings/General';
import { NotificationPreferences } from '@/pages/settings/NotificationPreferences';
import { DistributedSync } from '@/pages/settings/DistributedSync';
import { Marketplace } from '@/pages/settings/Marketplace';
import { Connectors } from '@/pages/settings/Connectors';
import { Network } from '@/pages/settings/Network';
import { Backups } from '@/pages/settings/Backups';
import { Forms } from './pages/Forms';
import { FormCapture } from './pages/FormCapture';
import { FormBuilderPage } from './forms-builder/FormBuilderPage';
import { ReportDesignerPage } from './report-designer/ReportDesignerPage';
import { Workflows } from './workflows/page';
import { QueryPage } from './query/QueryPage';
import { WorkflowList } from './workflows/WorkflowList';
import { PluginContainer } from './plugins/PluginContainer';
import { PluginPanelHost } from './plugins/PluginPanelHost';
import { RequireCapability } from './auth/RequireCapability';
import { Roles } from './pages/Roles';
import { DataExposure } from '@/pages/settings/DataExposure';
import { Laboratory } from '@/pages/settings/Laboratory';
import { SetupChecks } from '@/pages/settings/SetupChecks';
import { Layouts } from '@/pages/settings/Layouts';
import { CallbackPage } from './auth/CallbackPage';
import { AccessDeniedPage } from './auth/AccessDeniedPage';
import { StartPageGate, UserPreferencesSync } from './shell/UserPreferencesSync';
import { SETTINGS_CAPS } from './pages/settings/settingsNav';

export function App() {
  const { t } = useTranslation();
  return (
    <>
    <UserPreferencesSync />
    {/* Outside <Routes> so a plugin side panel stays open, without reloading, across pages. */}
    <PluginPanelHost />
    <Routes>
      <Route path="/auth/callback" element={<CallbackPage />} />
      <Route path="/access-denied" element={<RequireCapability><AccessDeniedPage /></RequireCapability>} />
      <Route path="/" element={<StartPageGate><RequireCapability cap="dashboards.view"><DashboardPage /></RequireCapability></StartPageGate>} />
      <Route path="/reports/issued/:plugin/:edition" element={<RequireCapability cap="reports.view"><IssuedEdition /></RequireCapability>} />
      <Route path="/reports" element={<RequireCapability cap="reports.view"><Reports /></RequireCapability>} />
      <Route path="/workflows" element={<RequireCapability cap="workflows.view"><WorkflowList /></RequireCapability>} />
      <Route path="/workflows/new" element={<RequireCapability cap="workflows.view"><Workflows /></RequireCapability>} />
      <Route path="/workflows/:id" element={<RequireCapability cap="workflows.view"><Workflows /></RequireCapability>} />
      <Route path="/query" element={<RequireCapability cap="query.run"><QueryPage /></RequireCapability>} />
      <Route path="/terminology" element={<RequireCapability cap="terminology.view"><Terminology /></RequireCapability>} />
      <Route path="/users" element={<RequireCapability cap="users.view"><Users /></RequireCapability>} />
      <Route path="/facilities" element={<RequireCapability cap="facilities.view"><Facilities /></RequireCapability>} />
      <Route path="/test-catalog" element={<RequireCapability cap="terminology.view"><TestCatalog /></RequireCapability>} />
      <Route path="/patients" element={<RequireCapability cap="patients.view"><Patients /></RequireCapability>} />
      {/* Children are reached through this parent, so its gate must be an OR of every
          child sub-page's cap (SETTINGS_CAPS, derived from SUB_NAV) — not just
          settings.view — or a non-admin who can reach one sub-page (e.g. notifications.view)
          would be denied before ever getting to it. Each child route keeps its own,
          narrower cap below. */}
      <Route
        path="/settings"
        element={
          <RequireCapability
            caps={SETTINGS_CAPS}
          >
            <SettingsShell />
          </RequireCapability>
        }
      >
        <Route index element={<SettingsIndexRedirect />} />
        <Route path="general" element={<RequireCapability cap="settings.view"><General /></RequireCapability>} />
        <Route path="notifications" element={<RequireCapability cap="notifications.view"><NotificationPreferences /></RequireCapability>} />
        <Route path="sites" element={<RequireCapability caps={['sync.manage', 'central.manage']}><Sites /></RequireCapability>} />
        <Route path="central-changes" element={<RequireCapability cap="central.approve"><CentralChanges /></RequireCapability>} />
        <Route path="sync" element={<RequireCapability cap="sync.view"><DistributedSync /></RequireCapability>} />
        <Route path="marketplace" element={<RequireCapability cap="marketplace.view"><Marketplace /></RequireCapability>} />
        <Route path="connectors" element={<RequireCapability cap="connectors.manage"><Connectors /></RequireCapability>} />
        <Route path="network" element={<RequireCapability cap="network.manage"><Network /></RequireCapability>} />
        <Route path="backups" element={<RequireCapability cap="backups.manage"><Backups /></RequireCapability>} />
        <Route path="roles" element={<RequireCapability cap="roles.view"><Roles /></RequireCapability>} />
        <Route path="setup" element={<RequireCapability cap="settings.view"><SetupChecks /></RequireCapability>} />
        <Route path="layouts" element={<RequireCapability cap="settings.edit_general"><Layouts /></RequireCapability>} />
        <Route path="laboratory" element={<RequireCapability cap="settings.view"><Laboratory /></RequireCapability>} />
        <Route path="data-exposure" element={<RequireCapability cap="data_exposure.manage"><DataExposure /></RequireCapability>} />
      </Route>
      <Route path="/audit" element={<RequireCapability cap="audit.view"><Audit /></RequireCapability>} />
      <Route path="/activity" element={<RequireCapability cap="activity.view"><Activity /></RequireCapability>} />
      <Route path="/notifications" element={<Notifications />} />
      <Route path="/forms" element={<RequireCapability cap="forms.view"><Forms /></RequireCapability>} />
      <Route path="/forms/new" element={<RequireCapability cap="forms.edit"><FormBuilderPage /></RequireCapability>} />
      <Route path="/forms/:id/builder" element={<RequireCapability cap="forms.view"><FormBuilderPage /></RequireCapability>} />
      <Route path="/report-designer" element={<RequireCapability cap="reports.edit_templates"><ReportDesignerPage /></RequireCapability>} />
      <Route path="/report-designer/:id" element={<RequireCapability cap="reports.edit_templates"><ReportDesignerPage /></RequireCapability>} />
      <Route path="/forms/:id" element={<RequireCapability cap="forms.view"><FormCapture /></RequireCapability>} />
      <Route path="/x/:pluginId" element={<RequireCapability><PluginContainer /></RequireCapability>} />
      <Route path="/docs" element={<Docs />} />
      <Route path="/docs/:slug" element={<Docs />} />
      <Route path="*" element={<AppShell title={t('common.notFound')}><div className="card">{t('common.pageNotFound')}</div></AppShell>} />
    </Routes>
    </>
  );
}
