import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import '@/i18n';

vi.mock('@/auth/AuthProvider', () => ({ useAuth: () => ({ user: { id: 'u1', roles: [] }, hasCapability: () => true }) }));
vi.mock('@/api', async (orig) => ({
  ...(await orig<typeof import('@/api')>()),
  listLayouts: vi.fn(), saveLayout: vi.fn(), deleteLayout: vi.fn(), listRoles: vi.fn(), listPluginUis: vi.fn(),
}));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
import * as api from '@/api';
import { toast } from 'sonner';
import { Layouts } from './Layouts';

const bench = { id: 'l1', name: 'Bench', startPage: '/forms', pages: ['/forms', '/patients'], roles: ['tech'] };
const roles = [
  { id: 'r1', slug: 'tech', name: 'Lab technician', description: null, isSystem: true, locked: false },
  { id: 'r2', slug: 'analyst', name: 'Analyst', description: null, isSystem: false, locked: false },
];

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(api.listRoles).mockResolvedValue(roles as never);
  vi.mocked(api.listPluginUis).mockResolvedValue([]);
});

const pluginEntry = (id: string, label: string) => ({
  id, version: '0.1.0', nav: { label, icon: 'puzzle', section: 'apps' }, uiSdkVersion: '1',
  hasWebview: true, hasDeclarative: false, declarative: null,
});

const page = () => render(<MemoryRouter><Layouts /></MemoryRouter>);
async function openMenu(trigger: HTMLElement) {
  fireEvent.pointerDown(trigger, { button: 0, ctrlKey: false, pointerType: 'mouse' });
}

describe('Settings, Layouts', () => {
  it('shows the owning pack under the name of a layout a pack made', async () => {
    vi.mocked(api.listLayouts).mockResolvedValue({ layouts: [bench, { ...bench, id: 'l2', name: 'Collection site', ownerPack: 'collection-site' }], roleOrder: ['tech'] });
    page();
    const row = (await screen.findByText('Collection site')).closest('tr')!;
    expect(within(row).getByTestId('owner-pack').textContent).toBe('From pack collection-site');
    const benchRow = screen.getByText('Bench').closest('tr')!;
    expect(within(benchRow).queryByTestId('owner-pack')).toBeNull();
  });

  it('lists layouts with their pages, start page and roles, with pagination', async () => {
    vi.mocked(api.listLayouts).mockResolvedValue({ layouts: [bench], roleOrder: ['tech'] });
    page();
    const row = (await screen.findByText('Bench')).closest('tr')!;
    expect(within(row).getByText('2')).toBeTruthy();
    expect(within(row).getByText('Forms')).toBeTruthy();
    expect(within(row).getByText('Lab technician')).toBeTruthy();
    expect(screen.getByLabelText('Next page')).toBeTruthy();
  });

  it('names a plugin start page by its sidebar label, not "-"', async () => {
    // 2026-11-30, lab server: the Laboratory layout starts on the lab-bench page, and the column read "-".
    vi.mocked(api.listPluginUis).mockResolvedValue([pluginEntry('lab-bench', 'Laboratory')] as never);
    vi.mocked(api.listLayouts).mockResolvedValue({ layouts: [{ ...bench, startPage: '/x/lab-bench', pages: ['/x/lab-bench', '/patients'] }], roleOrder: ['tech'] });
    page();
    const row = (await screen.findByText('Bench')).closest('tr')!;
    await waitFor(() => expect(within(row).getByText('Laboratory')).toBeTruthy());
  });

  it('shows the striped empty state when there are no layouts', async () => {
    vi.mocked(api.listLayouts).mockResolvedValue({ layouts: [], roleOrder: [] });
    page();
    expect(await screen.findByTestId('layouts-empty')).toBeTruthy();
    expect(screen.queryByRole('table')).toBeNull();
  });

  it('creates a layout from the header menu, through the sheet', async () => {
    vi.mocked(api.listLayouts).mockResolvedValue({ layouts: [], roleOrder: [] });
    vi.mocked(api.saveLayout).mockResolvedValue({ ...bench, id: 'new' });
    page();
    await openMenu(await screen.findByTestId('layouts-menu'));
    fireEvent.click(await screen.findByTestId('layouts-new'));
    fireEvent.change(await screen.findByTestId('layout-name'), { target: { value: 'Bench' } });
    fireEvent.click(screen.getByTestId('layout-page-/forms'));
    fireEvent.click(screen.getByTestId('layout-page-/patients'));
    fireEvent.click(await screen.findByTestId('layout-role-tech'));
    await openMenu(screen.getByTestId('layout-sheet-menu'));
    fireEvent.click(await screen.findByTestId('layout-save'));
    await waitFor(() => expect(api.saveLayout).toHaveBeenCalledWith(null, { name: 'Bench', startPage: null, pages: ['/patients', '/forms'], roles: ['tech'] }));
    expect(api.listLayouts).toHaveBeenCalledTimes(3); // page load, store refresh, page reload
  });

  it('edits a layout from its row menu, starting from what is saved', async () => {
    vi.mocked(api.listLayouts).mockResolvedValue({ layouts: [bench], roleOrder: ['tech'] });
    vi.mocked(api.saveLayout).mockResolvedValue(bench);
    page();
    await openMenu(await screen.findByLabelText('Actions for Bench'));
    fireEvent.click(await screen.findByTestId('layout-edit'));
    expect((await screen.findByTestId('layout-name') as HTMLInputElement).value).toBe('Bench');
    expect(screen.getByTestId('layout-page-/forms').getAttribute('data-state')).toBe('checked');
    await openMenu(screen.getByTestId('layout-sheet-menu'));
    fireEvent.click(await screen.findByTestId('layout-save'));
    await waitFor(() => expect(api.saveLayout).toHaveBeenCalledWith('l1', { name: 'Bench', startPage: '/forms', pages: ['/patients', '/forms'], roles: ['tech'] }));
  });

  it('keeps plugin pages it has no checkbox for when a layout is renamed', async () => {
    const lab = { id: 'l2', name: 'Lab', startPage: '/x/lab', pages: ['/', '/x/lab', '/x/other'], roles: [] };
    vi.mocked(api.listLayouts).mockResolvedValue({ layouts: [lab], roleOrder: [] });
    vi.mocked(api.saveLayout).mockResolvedValue(lab);
    page();
    await openMenu(await screen.findByLabelText('Actions for Lab'));
    fireEvent.click(await screen.findByTestId('layout-edit'));
    fireEvent.change(await screen.findByTestId('layout-name'), { target: { value: 'Lab bench' } });
    await openMenu(screen.getByTestId('layout-sheet-menu'));
    fireEvent.click(await screen.findByTestId('layout-save'));
    await waitFor(() => expect(api.saveLayout).toHaveBeenCalledWith('l2', { name: 'Lab bench', startPage: '/x/lab', pages: ['/', '/x/lab', '/x/other'], roles: [] }));
  });

  it('offers a checkbox per plugin page, by its nav label, and keeps plugin pages in stored order', async () => {
    const lab = { id: 'l2', name: 'Lab', startPage: null, pages: ['/', '/x/other', '/x/lab'], roles: [] };
    vi.mocked(api.listLayouts).mockResolvedValue({ layouts: [lab], roleOrder: [] });
    vi.mocked(api.saveLayout).mockResolvedValue(lab);
    vi.mocked(api.listPluginUis).mockResolvedValue([pluginEntry('lab', 'Laboratory'), pluginEntry('whonet', 'WHONET'), pluginEntry('other', 'Other')] as never);
    page();
    await openMenu(await screen.findByLabelText('Actions for Lab'));
    fireEvent.click(await screen.findByTestId('layout-edit'));
    const labBox = await screen.findByTestId('layout-plugin-lab');
    expect(labBox.getAttribute('data-state')).toBe('checked');
    expect(screen.getByTestId('layout-plugin-whonet').getAttribute('data-state')).toBe('unchecked');
    expect(labBox.closest('label')!.textContent).toBe('Laboratory');
    expect(screen.getByText('Plugin pages')).toBeTruthy();
    fireEvent.click(screen.getByTestId('layout-plugin-whonet'));
    fireEvent.click(screen.getByTestId('layout-page-/forms'));
    await openMenu(screen.getByTestId('layout-sheet-menu'));
    fireEvent.click(await screen.findByTestId('layout-save'));
    await waitFor(() => expect(api.saveLayout).toHaveBeenCalledWith('l2', {
      name: 'Lab', startPage: null, pages: ['/', '/forms', '/x/other', '/x/lab', '/x/whonet'], roles: [],
    }));
  });

  it('unticking a plugin page drops it, and clears it as the start page', async () => {
    const lab = { id: 'l2', name: 'Lab', startPage: '/x/lab', pages: ['/', '/x/lab'], roles: [] };
    vi.mocked(api.listLayouts).mockResolvedValue({ layouts: [lab], roleOrder: [] });
    vi.mocked(api.saveLayout).mockResolvedValue(lab);
    vi.mocked(api.listPluginUis).mockResolvedValue([pluginEntry('lab', 'Laboratory')] as never);
    page();
    await openMenu(await screen.findByLabelText('Actions for Lab'));
    fireEvent.click(await screen.findByTestId('layout-edit'));
    fireEvent.click(await screen.findByTestId('layout-plugin-lab'));
    await openMenu(screen.getByTestId('layout-sheet-menu'));
    fireEvent.click(await screen.findByTestId('layout-save'));
    await waitFor(() => expect(api.saveLayout).toHaveBeenCalledWith('l2', { name: 'Lab', startPage: null, pages: ['/'], roles: [] }));
  });

  it('when plugin pages cannot be read, the sheet still opens, a toast says so, and stored plugin pages are kept', async () => {
    const lab = { id: 'l2', name: 'Lab', startPage: '/x/lab', pages: ['/', '/x/lab'], roles: [] };
    vi.mocked(api.listLayouts).mockResolvedValue({ layouts: [lab], roleOrder: [] });
    vi.mocked(api.saveLayout).mockResolvedValue(lab);
    vi.mocked(api.listPluginUis).mockRejectedValue(new Error('list plugin UIs failed (500)'));
    page();
    await openMenu(await screen.findByLabelText('Actions for Lab'));
    fireEvent.click(await screen.findByTestId('layout-edit'));
    await screen.findByTestId('layout-name');
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith('Plugin pages could not be read: list plugin UIs failed (500)'));
    expect(screen.queryByText('Plugin pages')).toBeNull();
    await openMenu(screen.getByTestId('layout-sheet-menu'));
    fireEvent.click(await screen.findByTestId('layout-save'));
    await waitFor(() => expect(api.saveLayout).toHaveBeenCalledWith('l2', { name: 'Lab', startPage: '/x/lab', pages: ['/', '/x/lab'], roles: [] }));
  });

  it('does not save a layout with no name or no pages', async () => {
    vi.mocked(api.listLayouts).mockResolvedValue({ layouts: [], roleOrder: [] });
    page();
    await openMenu(await screen.findByTestId('layouts-menu'));
    fireEvent.click(await screen.findByTestId('layouts-new'));
    await openMenu(await screen.findByTestId('layout-sheet-menu'));
    fireEvent.click(await screen.findByTestId('layout-save'));
    expect(await screen.findByTestId('layout-error')).toBeTruthy();
    expect(api.saveLayout).not.toHaveBeenCalled();
  });

  it('asks before deleting, then deletes', async () => {
    vi.mocked(api.listLayouts).mockResolvedValue({ layouts: [bench], roleOrder: ['tech'] });
    vi.mocked(api.deleteLayout).mockResolvedValue(undefined);
    page();
    await openMenu(await screen.findByLabelText('Actions for Bench'));
    fireEvent.click(await screen.findByTestId('layout-delete'));
    expect(api.deleteLayout).not.toHaveBeenCalled();
    fireEvent.click(await screen.findByRole('button', { name: 'Delete layout' }));
    await waitFor(() => expect(api.deleteLayout).toHaveBeenCalledWith('l1'));
  });
});
