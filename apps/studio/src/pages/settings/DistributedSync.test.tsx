import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { Link, MemoryRouter, Route, Routes, useNavigate } from 'react-router-dom';
import '@/i18n';

vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() }, Toaster: () => null }));
vi.mock('@/api', async (orig) => {
  const actual = await orig<typeof import('@/api')>();
  return { ...actual,
    fetchSyncConfig: vi.fn(), saveSyncConfig: vi.fn(),
    fetchSyncStatus: vi.fn(), triggerSyncNow: vi.fn(), fetchSyncActivity: vi.fn() };
});
import * as api from '@/api';
import { expectStandardTableToolbar } from '@/components/data-table/expectStandardTableToolbar';
import { DistributedSync } from './DistributedSync';

const config = {
  enabled: true, mode: 'push' as const, centralUrl: 'https://central.example.org',
  siteId: 'lab-north', oidcIssuer: 'https://auth.example.org/realms/openldr', clientId: 'lab-north',
  clientSecretSet: true, intervalMinutes: 15, signingKeySet: true, centralPublicKey: '',
};

const activity = [
  { id: 'a1', occurredAt: '2026-06-24T10:00:00Z', direction: 'push' as const, event: 'synced' as const, records: 42, error: null, metadata: null },
  { id: 'a2', occurredAt: '2026-06-24T11:00:00Z', direction: 'pull' as const, event: 'failed' as const, records: 0, error: 'upstream refused the batch', metadata: null },
];

/**
 * The activity table's first filterable column is `direction`, an enum — so the popover renders a
 * Select, not the "Enter value" input that the shared addFilterViaPopover helper types into.
 * This drives the Select instead. Radix Select only mounts its popper via keyboard in jsdom.
 */
async function addEnumFilterViaPopover(optionName: RegExp) {
  fireEvent.click(screen.getByRole('button', { name: /^filter$/i }));
  fireEvent.click(await screen.findByRole('button', { name: /add filter/i }));
  fireEvent.keyDown(await screen.findByLabelText(/pick value/i), { key: 'ArrowDown' });
  fireEvent.click(await screen.findByRole('option', { name: optionName }));
  fireEvent.click(screen.getByRole('button', { name: /^apply$/i }));
}

// Radix Tabs activate on mouseDown in jsdom (matches Marketplace.test.tsx and Facilities.test.tsx).
async function openActivityTab() {
  fireEvent.mouseDown(await screen.findByRole('tab', { name: /activity/i }), { button: 0 });
}

beforeEach(() => {
  vi.clearAllMocks();
  (api.fetchSyncConfig as any).mockResolvedValue(config);
  (api.fetchSyncStatus as any).mockResolvedValue({ push: null, pull: null, pendingPush: 0 });
  (api.fetchSyncActivity as any).mockResolvedValue(activity);
});

describe('DistributedSync activity table', () => {
  it('lists sync activity rows', async () => {
    render(<MemoryRouter><DistributedSync /></MemoryRouter>);
    await openActivityTab();
    expect(await screen.findByText('upstream refused the batch')).toBeTruthy();
  });

  it('renders the standard table toolbar on the sync activity table', async () => {
    render(<MemoryRouter><DistributedSync /></MemoryRouter>);
    await openActivityTab();
    await screen.findByText('upstream refused the batch');

    await addEnumFilterViaPopover(/push/i);
    expectStandardTableToolbar();
  });

  it('filters rows by the search box', async () => {
    render(<MemoryRouter><DistributedSync /></MemoryRouter>);
    await openActivityTab();
    await screen.findByText('upstream refused the batch');

    fireEvent.change(screen.getByPlaceholderText(/search/i), { target: { value: 'refused' } });
    expect(screen.getByText('upstream refused the batch')).toBeTruthy();

    fireEvent.change(screen.getByPlaceholderText(/search/i), { target: { value: 'zzz-no-such-event' } });
    expect(screen.queryByText('upstream refused the batch')).toBeNull();
  });
});

describe('DistributedSync live link (central management slice 6)', () => {
  async function save() {
    const trigger = await screen.findByRole('button', { name: /actions/i });
    fireEvent.pointerDown(trigger, { button: 0, ctrlKey: false, pointerType: 'mouse' });
    if (!document.querySelector('[role="menu"]')) fireEvent.keyDown(trigger, { key: 'Enter' });
    fireEvent.click(await screen.findByRole('menuitem', { name: /^save$/i }));
  }

  it('the live link switch is saved', async () => {
    (api.fetchSyncConfig as any).mockResolvedValue({ ...config, liveLink: false });
    (api.saveSyncConfig as any).mockResolvedValue({ ...config, liveLink: true });
    render(<MemoryRouter><DistributedSync /></MemoryRouter>);
    const toggle = await screen.findByRole('switch', { name: /keep a live link to central/i });
    expect(toggle).toHaveAttribute('aria-checked', 'false');
    fireEvent.click(toggle);
    await save();
    await vi.waitFor(() => expect(api.saveSyncConfig).toHaveBeenCalled());
    expect((api.saveSyncConfig as any).mock.calls[0][0]).toMatchObject({ liveLink: true });
  });

  it('shows the stored live link as on', async () => {
    (api.fetchSyncConfig as any).mockResolvedValue({ ...config, liveLink: true });
    render(<MemoryRouter><DistributedSync /></MemoryRouter>);
    expect(await screen.findByRole('switch', { name: /keep a live link to central/i })).toHaveAttribute('aria-checked', 'true');
  });
});

describe('DistributedSync unsaved entries', () => {
  function Elsewhere() {
    const navigate = useNavigate();
    return (
      <>
        <Link to="/other">Go by link</Link>
        <button type="button" onClick={() => navigate('/other')}>Go by code</button>
        <button type="button" onClick={() => navigate('/other', { replace: true })}>Redirect</button>
      </>
    );
  }
  const page = () => render(
    <MemoryRouter initialEntries={['/sync']}>
      <Elsewhere />
      <Routes>
        <Route path="/sync" element={<DistributedSync />} />
        <Route path="/other" element={<p>The other page</p>} />
      </Routes>
    </MemoryRouter>,
  );
  const typeSite = async (value: string) =>
    fireEvent.change(await screen.findByRole('textbox', { name: /site id/i }), { target: { value } });
  /** True when the browser would ask before closing or reloading the tab. */
  const asksOnClose = () => !window.dispatchEvent(new Event('beforeunload', { cancelable: true }));

  it('shows no bar and holds nothing while the form is as stored', async () => {
    page();
    await screen.findByRole('textbox', { name: /site id/i });
    expect(screen.queryByTestId('sync-unsaved')).toBeNull();
    expect(asksOnClose()).toBe(false);
    fireEvent.click(screen.getByText('Go by link'));
    expect(await screen.findByText('The other page')).toBeTruthy();
  });

  it('shows a visible Save once something changed, on both tabs, and drops it when changed back', async () => {
    page();
    await typeSite('lab-south');
    expect(screen.getByTestId('sync-unsaved')).toHaveTextContent(/unsaved changes/i);
    await openActivityTab();
    expect(screen.getByRole('button', { name: /^save$/i })).toBeTruthy();
    fireEvent.mouseDown(screen.getByRole('tab', { name: /settings/i }), { button: 0 });
    await typeSite('lab-north');
    expect(screen.queryByTestId('sync-unsaved')).toBeNull();
  });

  it('a typed client secret alone counts as unsaved', async () => {
    page();
    fireEvent.change(await screen.findByLabelText(/client secret/i), { target: { value: 'fictional' } });
    expect(screen.getByTestId('sync-unsaved')).toBeTruthy();
  });

  it('the visible Save saves the entries, and leaving is then free', async () => {
    (api.saveSyncConfig as any).mockResolvedValue({ ...config, siteId: 'lab-south' });
    page();
    await typeSite('lab-south');
    fireEvent.click(screen.getByRole('button', { name: /^save$/i }));
    await vi.waitFor(() => expect(screen.queryByTestId('sync-unsaved')).toBeNull());
    expect((api.saveSyncConfig as any).mock.calls[0][0]).toMatchObject({ siteId: 'lab-south' });
    expect(asksOnClose()).toBe(false);
    fireEvent.click(screen.getByText('Go by link'));
    expect(await screen.findByText('The other page')).toBeTruthy();
  });

  it('keeps the entries and the bar when saving fails', async () => {
    (api.saveSyncConfig as any).mockRejectedValue(new Error('central refused'));
    page();
    await typeSite('lab-south');
    fireEvent.click(screen.getByRole('button', { name: /^save$/i }));
    await vi.waitFor(() => expect(api.saveSyncConfig).toHaveBeenCalled());
    expect(await screen.findByDisplayValue('lab-south')).toBeTruthy();
    expect(screen.getByTestId('sync-unsaved')).toBeTruthy();
  });

  it.each(['Go by link', 'Go by code'])('asks before leaving (%s): stay keeps the entries, leave goes on', async (way) => {
    page();
    await typeSite('lab-south');
    expect(asksOnClose()).toBe(true);
    fireEvent.click(screen.getByText(way));
    fireEvent.click(await screen.findByRole('button', { name: /stay on this page/i }));
    expect(screen.queryByText('The other page')).toBeNull();
    expect(screen.getByDisplayValue('lab-south')).toBeTruthy();

    fireEvent.click(screen.getByText(way));
    fireEvent.click(await screen.findByRole('button', { name: /leave without saving/i }));
    expect(await screen.findByText('The other page')).toBeTruthy();
    expect(api.saveSyncConfig).not.toHaveBeenCalled();
    expect(asksOnClose()).toBe(false);
  });

  it('a redirect passes without a question', async () => {
    page();
    await typeSite('lab-south');
    fireEvent.click(screen.getByText('Redirect'));
    expect(await screen.findByText('The other page')).toBeTruthy();
  });
});
