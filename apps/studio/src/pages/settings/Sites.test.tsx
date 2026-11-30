import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import '@/i18n';

const adminState = vi.hoisted(() => ({ syncClientAdmin: true, identityAdmin: true, caps: [] as string[] }));
vi.mock('@/auth/AuthProvider', () => ({ useAuth: () => ({ authCapabilities: adminState, hasCapability: (c: string) => adminState.caps.includes(c) }) }));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() }, Toaster: () => null }));
vi.mock('@/api', async (orig) => {
  const actual = await orig<typeof import('@/api')>();
  return { ...actual,
    fetchSites: vi.fn(), enrollSite: vi.fn(), rotateSite: vi.fn(),
    revokeSite: vi.fn(), downloadCentralCertificate: vi.fn(), fetchSiteHealth: vi.fn(), fetchSiteHealthOne: vi.fn() };
});
import * as api from '@/api';
import { addFilterViaPopover, expectStandardTableToolbar } from '@/components/data-table/expectStandardTableToolbar';
import { Sites } from './Sites';

const siteA = {
  siteId: 'lab-north', name: 'Northern Lab', clientId: 'client-north',
  enrolledAt: '2026-06-24T00:00:00Z', enrolledBy: 'admin', status: 'active' as const,
};
const siteB = {
  siteId: 'lab-south', name: 'Southern Lab', clientId: 'client-south',
  enrolledAt: '2026-06-25T00:00:00Z', enrolledBy: 'admin', status: 'revoked' as const,
};

beforeEach(() => {
  vi.clearAllMocks(); adminState.syncClientAdmin = true; adminState.caps = [];
  (api.fetchSites as any).mockResolvedValue([siteA, siteB]);
});

describe('Sites page', () => {
  it('lists enrolled sites', async () => {
    render(<MemoryRouter><Sites /></MemoryRouter>);
    expect(await screen.findByText('lab-north')).toBeTruthy();
    expect(screen.getByText('Southern Lab')).toBeTruthy();
  });

  it('renders the standard table toolbar with the chips row', async () => {
    render(<MemoryRouter><Sites /></MemoryRouter>);
    await screen.findByText('lab-north');

    await addFilterViaPopover('x');
    expectStandardTableToolbar();
  });

  it('filters rows by the search box', async () => {
    render(<MemoryRouter><Sites /></MemoryRouter>);
    await screen.findByText('lab-north');

    fireEvent.change(screen.getByPlaceholderText(/search sites/i), { target: { value: 'south' } });
    expect(screen.queryByText('lab-north')).toBeNull();
    expect(screen.getByText('lab-south')).toBeTruthy();
  });
});

it('hides enrollment and credential changes without client administration', async () => {
  adminState.syncClientAdmin = false;
  render(<MemoryRouter><Sites /></MemoryRouter>);
  await screen.findByText('lab-north');
  expect(screen.getByText(/not available with this server's sign-in setup/)).toBeTruthy();
  expect(screen.queryByRole('button', { name: /actions for/i })).toBeNull();
});

// Central management slice 1: IT with central.manage sees each site's health and report.
describe('Sites page with central.manage', () => {
  const report = {
    reportedAt: '2026-11-30T10:00:00.000Z', version: '0.1.15', installKind: 'launcher', intervalMinutes: 15,
    bundles: [{ id: 'lab-bench', version: '0.6.7', type: 'plugin', status: 'enabled' }],
    sync: { mode: 'bidirectional', push: null, pull: null, pendingPush: 0, oldestPendingAt: null, quarantined: 0, divergences: 0 },
    diskFreeBytes: null,
  };
  const health = (siteId: string, h: string, withReport = true) => ({
    siteId, name: null, status: 'active', health: h, receivedAt: withReport ? '2026-11-30T10:00:00.000Z' : null, report: withReport ? report : null,
  });

  beforeEach(() => {
    adminState.caps = ['central.manage'];
    (api.fetchSiteHealth as any).mockResolvedValue([health('lab-north', 'ok'), health('lab-south', 'never', false)]);
  });

  it('shows Health, Version and Last report columns', async () => {
    render(<MemoryRouter><Sites /></MemoryRouter>);
    await screen.findByText('lab-north');
    expect(await screen.findByText('Healthy')).toBeTruthy();
    expect(screen.getByText('Never reported')).toBeTruthy();
    expect(screen.getByText('0.1.15')).toBeTruthy();
    for (const head of ['Health', 'Version', 'Last report']) expect(screen.getByRole('columnheader', { name: head })).toBeTruthy();
  });

  it('names each of the four health states', async () => {
    (api.fetchSiteHealth as any).mockResolvedValue([health('lab-north', 'warning'), health('lab-south', 'not-heard-from')]);
    render(<MemoryRouter><Sites /></MemoryRouter>);
    expect(await screen.findByText('Needs a look')).toBeTruthy();
    expect(screen.getByText('Not heard from')).toBeTruthy();
  });

  it('offers View report in the row menu, even without client administration', async () => {
    adminState.syncClientAdmin = false;
    render(<MemoryRouter><Sites /></MemoryRouter>);
    await screen.findByText('Healthy');
    const menu = screen.getByRole('button', { name: 'Actions for lab-north' });
    fireEvent.pointerDown(menu, { button: 0, ctrlKey: false });
    expect(await screen.findByRole('menuitem', { name: 'View report' })).toBeTruthy();
    expect(screen.queryByRole('menuitem', { name: /rotate/i })).toBeNull();
  });

  it('without central.manage: no health columns and no health request', async () => {
    adminState.caps = [];
    render(<MemoryRouter><Sites /></MemoryRouter>);
    await screen.findByText('lab-north');
    expect(screen.queryByRole('columnheader', { name: 'Health' })).toBeNull();
    expect(api.fetchSiteHealth).not.toHaveBeenCalled();
  });
});
