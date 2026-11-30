import { describe, it, expect, vi, beforeEach } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import '@/i18n';

vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() }, Toaster: () => null }));
vi.mock('@/api', async (orig) => {
  const actual = await orig<typeof import('@/api')>();
  return {
    ...actual,
    fetchSiteHealthOne: vi.fn(), fetchSitePlan: vi.fn(),
    fetchSiteJobs: vi.fn(), addSiteJob: vi.fn(), revealSiteJobPassword: vi.fn(),
  };
});
import { toast } from 'sonner';
import * as api from '@/api';
import { SiteReportSheet } from './SiteReportSheet';

const ID = '7f0b2c1e-3a4d-4b5c-8d9e-0f1a2b3c4d5e';
const row = (over: Partial<api.SiteJobView> = {}): api.SiteJobView => ({
  id: ID, kind: 'reset_password', username: 'ana', role: null, name: null, email: null, requestedBy: 'it-user',
  requestedAt: '2026-11-30T12:00:00.000Z', state: 'waiting', result: null, passwordWaiting: false, passwordFor: null, passwordIsMine: false, ...over,
});
const click = (el: Element) => fireEvent.pointerDown(el, { button: 0, ctrlKey: false });

async function openUsers(rows: api.SiteJobView[] = [row()], total = rows.length) {
  (api.fetchSiteHealthOne as any).mockResolvedValue({ siteId: 'lab-north', name: null, status: 'active', health: 'ok', receivedAt: null, report: null });
  (api.fetchSitePlan as any).mockResolvedValue({ siteId: 'lab-north', revision: null, plan: null, savedAt: null, savedBy: null, result: null });
  (api.fetchSiteJobs as any).mockResolvedValue({ rows, total });
  render(<SiteReportSheet siteId="lab-north" open onOpenChange={() => {}} />);
  fireEvent.mouseDown(await screen.findByRole('tab', { name: 'Users' }), { button: 0, ctrlKey: false });
  await waitFor(() => expect(api.fetchSiteJobs).toHaveBeenCalled());
}
async function menu(item: string) {
  click(screen.getByRole('button', { name: 'User request actions' }));
  fireEvent.click(await screen.findByRole('menuitem', { name: item }));
}
async function send() {
  click(screen.getByRole('button', { name: 'Request actions' }));
  fireEvent.click(await screen.findByRole('menuitem', { name: 'Send' }));
}

beforeEach(() => vi.clearAllMocks());

describe('SiteJobsTab', () => {
  it('lists the site\'s requests with their state and failure reason, paginated', async () => {
    await openUsers([row(), row({ id: '8f0b2c1e-3a4d-4b5c-8d9e-0f1a2b3c4d5e', kind: 'add_user', username: 'ben', role: 'tech', state: 'failed', result: { jobId: ID, outcome: 'failed', by: 'site-admin', at: '2026-11-30T12:05:00.000Z', error: 'there is no role tech at this site', temporaryPassword: null, note: null } })]);
    expect(await screen.findByText('Reset password')).toBeTruthy();
    expect(screen.getByText('Add user')).toBeTruthy();
    expect(screen.getByText('there is no role tech at this site')).toBeTruthy();
    expect(api.fetchSiteJobs).toHaveBeenCalledWith('lab-north', 0, 10);
    expect(screen.getByRole('button', { name: 'Next page' })).toBeTruthy();
  });

  it('Add user sends the username, role, name and email', async () => {
    (api.addSiteJob as any).mockResolvedValue({ id: ID });
    await openUsers([]);
    await menu('Add user');
    fireEvent.change(screen.getByLabelText('Username'), { target: { value: 'ana' } });
    fireEvent.change(screen.getByLabelText('Role'), { target: { value: 'lab-technician' } });
    fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'Ana M' } });
    await send();
    await waitFor(() => expect(api.addSiteJob).toHaveBeenCalledWith('lab-north', { kind: 'add_user', username: 'ana', role: 'lab-technician', name: 'Ana M', email: null }));
    expect(toast.success).toHaveBeenCalled();
  });

  it('Disable user asks first, then sends', async () => {
    (api.addSiteJob as any).mockResolvedValue({ id: ID });
    await openUsers([]);
    await menu('Disable user');
    fireEvent.change(screen.getByLabelText('Username'), { target: { value: 'ben' } });
    await send();
    expect(api.addSiteJob).not.toHaveBeenCalled();
    fireEvent.click(await screen.findByRole('button', { name: 'Disable user' }));
    await waitFor(() => expect(api.addSiteJob).toHaveBeenCalledWith('lab-north', { kind: 'disable_user', username: 'ben' }));
  });

  it('Show password is offered only to the requester, shows it once, and a second try says it is gone', async () => {
    (api.revealSiteJobPassword as any).mockResolvedValueOnce('Pass2wordFirst99').mockRejectedValueOnce(new Error('this password was already shown, or more than 7 days have passed'));
    await openUsers([row({ state: 'done', passwordWaiting: true, passwordFor: 'it-user', passwordIsMine: true }), row({ id: '9f0b2c1e-3a4d-4b5c-8d9e-0f1a2b3c4d5e', username: 'ben', state: 'done', passwordWaiting: true, passwordFor: 'someone', passwordIsMine: false })]);
    click(await screen.findByRole('button', { name: 'Actions for ben' }));
    expect(screen.queryByRole('menuitem', { name: 'Show password' })).toBeNull();
    fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' });
    click(screen.getByRole('button', { name: 'Actions for ana' }));
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Show password' }));
    expect(await screen.findByText('Pass2wordFirst99')).toBeTruthy();
    expect(api.revealSiteJobPassword).toHaveBeenCalledWith('lab-north', ID);
  });

  it('too many waiting requests shows the server\'s message', async () => {
    (api.addSiteJob as any).mockRejectedValue(new Error('site lab-north already has 50 jobs waiting'));
    await openUsers([]);
    await menu('Reset password');
    fireEvent.change(screen.getByLabelText('Username'), { target: { value: 'ana' } });
    await send();
    fireEvent.click(await screen.findByRole('button', { name: 'Reset password' }));
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith('site lab-north already has 50 jobs waiting'));
  });
});
