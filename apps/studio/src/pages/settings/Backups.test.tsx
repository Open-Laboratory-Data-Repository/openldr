import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import '@/i18n';

vi.mock('@/auth/AuthProvider', () => ({ useAuth: () => ({ user: { id: 'u1', roles: [] }, hasCapability: () => true }) }));
vi.mock('@/api', async (orig) => ({
  ...(await orig<typeof import('@/api')>()),
  listBackups: vi.fn(), runBackup: vi.fn(), getBackupSchedule: vi.fn(), saveBackupSchedule: vi.fn(), downloadBackup: vi.fn(),
}));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
import * as api from '@/api';
import { toast } from 'sonner';
import { Backups } from './Backups';

const good = { name: '2026-12-11-020005', startedAt: '2026-12-11T02:00:05.000Z', sizeBytes: 5 * 1024 * 1024, complete: true, running: false, startedBy: 'cuadmin', error: null, databases: ['openldr', 'openldr_target'], objects: 3 };
const bad = { ...good, name: '2026-12-10-020000', complete: false, startedBy: 'System', error: 'the openldr_target database is missing' };

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(api.getBackupSchedule).mockResolvedValue({ enabled: true, time: '02:00', keepDays: 14, timezone: 'Africa/Dar_es_Salaam' });
});

const page = () => render(<MemoryRouter><Backups pollMs={10} /></MemoryRouter>);
const openMenu = (trigger: HTMLElement) => fireEvent.pointerDown(trigger, { button: 0, ctrlKey: false, pointerType: 'mouse' });

describe('Settings, Backups', () => {
  it('rows show the name, size, status and who started each', async () => {
    vi.mocked(api.listBackups).mockResolvedValue([good, bad]);
    page();
    const row = (await screen.findByText(good.name)).closest('tr')!;
    expect(within(row).getByText('5 MB')).toBeTruthy();
    expect(within(row).getByText('Complete')).toBeTruthy();
    expect(within(row).getByText('cuadmin')).toBeTruthy();
    const failed = screen.getByText(bad.name).closest('tr')!;
    expect(within(failed).getByText('Failed: the openldr_target database is missing')).toBeTruthy();
  });

  it('shows the hatch when there are no backups, and no table', async () => {
    vi.mocked(api.listBackups).mockResolvedValue([]);
    page();
    expect(await screen.findByTestId('backups-empty')).toBeTruthy();
    expect(screen.queryByRole('table')).toBeNull();
  });

  it('shows a spinner while loading, never the hatch', () => {
    vi.mocked(api.listBackups).mockReturnValue(new Promise(() => {}));
    page();
    expect(screen.getByRole('status')).toBeTruthy();
    expect(screen.queryByTestId('backups-empty')).toBeNull();
  });

  it('has table pagination', async () => {
    vi.mocked(api.listBackups).mockResolvedValue([good]);
    page();
    await screen.findByText(good.name);
    expect(screen.getByText('1 backup')).toBeTruthy();
  });

  it('says a backup holds the install keys', async () => {
    vi.mocked(api.listBackups).mockResolvedValue([]);
    page();
    expect(await screen.findByText(/holds every record and the install's keys/)).toBeTruthy();
  });

  it('shows the schedule with the lab time zone, and the UTC note when none is set', async () => {
    vi.mocked(api.listBackups).mockResolvedValue([]);
    page();
    expect(await screen.findByText('Nightly backup: on at 02:00 (Africa/Dar_es_Salaam), keep 14 days')).toBeTruthy();
  });

  it('shows UTC when no lab time zone is set', async () => {
    vi.mocked(api.listBackups).mockResolvedValue([]);
    vi.mocked(api.getBackupSchedule).mockResolvedValue({ enabled: true, time: '02:00', keepDays: 14, timezone: null });
    page();
    expect(await screen.findByText('Nightly backup: on at 02:00 (UTC, no lab time zone set), keep 14 days')).toBeTruthy();
  });

  it('page dots Back up now starts one in the background, shows it running, and toasts when it is complete', async () => {
    const running = { ...good, complete: false, running: true, sizeBytes: 0 };
    vi.mocked(api.listBackups).mockResolvedValueOnce([]).mockResolvedValueOnce([running]).mockResolvedValueOnce([running]).mockResolvedValue([good]);
    vi.mocked(api.runBackup).mockResolvedValue({ name: good.name });
    page();
    await screen.findByTestId('backups-empty');
    openMenu(screen.getByTestId('backups-menu'));
    fireEvent.click(await screen.findByTestId('backups-run'));
    await waitFor(() => expect(api.runBackup).toHaveBeenCalled());
    expect(await screen.findByText('Running')).toBeTruthy();
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith('Backup 2026-12-11-020005 complete (5 MB)'));
    expect(toast.error).not.toHaveBeenCalled();
  });

  it('a failed run toasts the error', async () => {
    vi.mocked(api.listBackups).mockResolvedValueOnce([]).mockResolvedValue([{ ...bad, name: good.name }]);
    vi.mocked(api.runBackup).mockResolvedValue({ name: good.name });
    page();
    await screen.findByTestId('backups-empty');
    openMenu(screen.getByTestId('backups-menu'));
    fireEvent.click(await screen.findByTestId('backups-run'));
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith('Backup failed: the openldr_target database is missing'));
  });

  it('stops watching when the page closes', async () => {
    const running = { ...good, complete: false, running: true };
    vi.mocked(api.listBackups).mockResolvedValueOnce([]).mockResolvedValue([running]);
    vi.mocked(api.runBackup).mockResolvedValue({ name: good.name });
    const { unmount } = page();
    await screen.findByTestId('backups-empty');
    openMenu(screen.getByTestId('backups-menu'));
    fireEvent.click(await screen.findByTestId('backups-run'));
    await screen.findByText('Running');
    unmount();
    const calls = vi.mocked(api.listBackups).mock.calls.length;
    await new Promise((r) => setTimeout(r, 60));
    expect(vi.mocked(api.listBackups).mock.calls.length).toBe(calls);
  });

  it('a run that is no longer listed stops the watch and says so', async () => {
    vi.mocked(api.listBackups).mockResolvedValue([]);
    vi.mocked(api.runBackup).mockResolvedValue({ name: good.name });
    page();
    await screen.findByTestId('backups-empty');
    openMenu(screen.getByTestId('backups-menu'));
    fireEvent.click(await screen.findByTestId('backups-run'));
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith('Backup 2026-12-11-020005 is no longer listed. Reload the page to see the backups.'));
  });

  // Codex review 2, N5: a list that kept failing was tried forever, with Back up now disabled.
  it('three failed list reads in a row stop the watch, say so, and enable Back up now again', async () => {
    vi.mocked(api.listBackups).mockResolvedValueOnce([]).mockRejectedValue(new Error('forbidden'));
    vi.mocked(api.runBackup).mockResolvedValue({ name: good.name });
    page();
    await screen.findByTestId('backups-empty');
    openMenu(screen.getByTestId('backups-menu'));
    fireEvent.click(await screen.findByTestId('backups-run'));
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith('Could not read the backup list, so Studio stopped watching backup 2026-12-11-020005. Reload the page to see how it ended.'));
    const calls = vi.mocked(api.listBackups).mock.calls.length;
    await new Promise((r) => setTimeout(r, 60));
    expect(vi.mocked(api.listBackups).mock.calls.length).toBe(calls);
    openMenu(screen.getByTestId('backups-menu'));
    expect(await screen.findByTestId('backups-run')).not.toHaveAttribute('data-disabled');
  });

  it('a busy server toasts the refusal at once', async () => {
    vi.mocked(api.listBackups).mockResolvedValue([]);
    vi.mocked(api.runBackup).mockRejectedValue(new Error('a backup is already running'));
    page();
    await screen.findByTestId('backups-empty');
    openMenu(screen.getByTestId('backups-menu'));
    fireEvent.click(await screen.findByTestId('backups-run'));
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith('Backup failed: a backup is already running'));
  });

  it('row dots Download fetches that backup, and a failed one cannot be downloaded', async () => {
    vi.mocked(api.listBackups).mockResolvedValue([good, bad]);
    vi.mocked(api.downloadBackup).mockResolvedValue();
    page();
    const row = (await screen.findByText(good.name)).closest('tr')!;
    openMenu(within(row).getByRole('button'));
    fireEvent.click(await screen.findByTestId('backup-download'));
    await waitFor(() => expect(api.downloadBackup).toHaveBeenCalledWith(good.name));
    const failed = screen.getByText(bad.name).closest('tr')!;
    expect(within(failed).queryByRole('button')).toBeNull();
  });
});
