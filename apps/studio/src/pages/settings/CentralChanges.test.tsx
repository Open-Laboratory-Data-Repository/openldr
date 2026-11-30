import { describe, it, expect, vi, beforeEach } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import '@/i18n';

vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() }, Toaster: () => null }));
vi.mock('@/api', async (orig) => {
  const actual = await orig<typeof import('@/api')>();
  return { ...actual, fetchCentralChanges: vi.fn(), approveCentralChanges: vi.fn(), declineCentralChanges: vi.fn(), approveCentralJob: vi.fn(), declineCentralJob: vi.fn() };
});
import { toast } from 'sonner';
import * as api from '@/api';
import { CentralChanges } from './CentralChanges';

const steps: api.CentralChangeStep[] = [
  { kind: 'plugin', id: 'lab-bench', from: '0.6.2', to: '0.6.7', capabilities: ['fhir:read'], problem: null },
  { kind: 'setting', id: 'syncIntervalMinutes', from: '15', to: '30', problem: null },
];
const view = (over: Partial<api.CentralChangesView> = {}): api.CentralChangesView => ({
  revision: 3, receivedAt: '2026-11-30T11:00:00.000Z', state: 'waiting', steps, result: null, ...over,
});
const applied: api.PlanResult = { revision: 3, outcome: 'applied', by: 'site-admin', at: '2026-11-30T12:00:00.000Z', steps: [] };

const click = (el: Element) => fireEvent.pointerDown(el, { button: 0, ctrlKey: false });
const renderPage = () => render(<MemoryRouter><CentralChanges /></MemoryRouter>);
async function rowMenu(): Promise<string[]> {
  click(await screen.findByRole('button', { name: 'Actions for revision 3' }));
  return (await screen.findAllByRole('menuitem')).map((m) => m.textContent ?? '');
}

beforeEach(() => vi.clearAllMocks());

describe('CentralChanges', () => {
  it('says so when central has sent nothing', async () => {
    (api.fetchCentralChanges as any).mockResolvedValue({ revision: null });
    renderPage();
    expect(await screen.findByText('Central has not sent changes.')).toBeTruthy();
  });

  it('shows the revision row: received, state and the number of changes', async () => {
    (api.fetchCentralChanges as any).mockResolvedValue(view());
    renderPage();
    expect(await screen.findByText('Plan revision 3')).toBeTruthy();
    expect(screen.getByText('Waiting for approval')).toBeTruthy();
    expect(screen.getByText('2')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Next page' })).toBeTruthy();
  });

  it('the row menu offers View, Approve and Decline while waiting; View and Approve after a failure; View only after applied', async () => {
    (api.fetchCentralChanges as any).mockResolvedValue(view());
    const first = renderPage();
    expect(await rowMenu()).toEqual(['View changes', 'Approve', 'Decline']);
    first.unmount();

    (api.fetchCentralChanges as any).mockResolvedValue(view({ state: 'failed' }));
    const second = renderPage();
    expect(await rowMenu()).toEqual(['View changes', 'Approve']);
    second.unmount();

    (api.fetchCentralChanges as any).mockResolvedValue(view({ state: 'applied', steps: [], result: applied }));
    renderPage();
    expect(await rowMenu()).toEqual(['View changes']);
  });

  it('approve confirms, sends the permissions shown, toasts the result and reloads', async () => {
    (api.fetchCentralChanges as any).mockResolvedValueOnce(view()).mockResolvedValue(view({ state: 'applied', steps: [], result: applied }));
    (api.approveCentralChanges as any).mockResolvedValue(applied);
    renderPage();
    await rowMenu();
    fireEvent.click(screen.getByRole('menuitem', { name: 'Approve' }));
    expect(await screen.findByText(/lab-bench: fhir:read/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Approve' }));
    await waitFor(() => expect(api.approveCentralChanges).toHaveBeenCalledWith(3, { 'lab-bench': ['fhir:read'] }));
    expect(toast.success).toHaveBeenCalledWith(expect.stringContaining('Revision 3 applied'));
    await waitFor(() => expect(api.fetchCentralChanges).toHaveBeenCalledTimes(2));
  });

  it('a failed apply toasts the failing step', async () => {
    (api.fetchCentralChanges as any).mockResolvedValue(view());
    (api.approveCentralChanges as any).mockResolvedValue({ ...applied, outcome: 'failed', steps: [{ kind: 'plugin', id: 'lab-bench', to: '0.6.7', ok: false, error: 'not found' }] });
    renderPage();
    await rowMenu();
    fireEvent.click(screen.getByRole('menuitem', { name: 'Approve' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Approve' }));
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith(expect.stringContaining('plugin lab-bench 0.6.7: not found')));
  });

  it('a 409 stale reloads the page and says a newer revision arrived', async () => {
    (api.fetchCentralChanges as any).mockResolvedValueOnce(view()).mockResolvedValue(view({ revision: 4 }));
    (api.declineCentralChanges as any).mockRejectedValue(Object.assign(new Error('stale'), { status: 409, conflict: 'stale' }));
    renderPage();
    await rowMenu();
    fireEvent.click(screen.getByRole('menuitem', { name: 'Decline' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Decline' }));
    await waitFor(() => expect(api.declineCentralChanges).toHaveBeenCalledWith(3));
    await waitFor(() => expect(toast.info).toHaveBeenCalledWith(expect.stringMatching(/newer revision/)));
    await waitFor(() => expect(api.fetchCentralChanges).toHaveBeenCalledTimes(2));
  });

  it('View changes opens the sheet with the plain-word steps', async () => {
    (api.fetchCentralChanges as any).mockResolvedValue(view());
    renderPage();
    await rowMenu();
    fireEvent.click(screen.getByRole('menuitem', { name: 'View changes' }));
    expect(await screen.findByText('Update lab-bench 0.6.2 to 0.6.7')).toBeTruthy();
  });
});

// Codex #648: a long permission list scrolls inside the confirm, so its buttons stay reachable.
describe('CentralChanges approve confirm with many permissions', () => {
  it('puts the permissions in a bounded, scrolling block', async () => {
    const caps = Array.from({ length: 40 }, (_, i) => `emit-fhir (resourceTypes: Type${i})`);
    (api.fetchCentralChanges as any).mockResolvedValue(view({ steps: [{ ...steps[0], capabilities: caps }] }));
    renderPage();
    await rowMenu();
    fireEvent.click(screen.getByRole('menuitem', { name: 'Approve' }));
    const block = await screen.findByTestId('confirm-permissions');
    expect(block.className).toContain('max-h-[40dvh]');
    expect(block.className).toContain('overflow-y-auto');
    expect(screen.getByRole('button', { name: 'Approve' })).toBeTruthy();
  });
});

// Central management slice 3: user jobs from central, one row each.
describe('CentralChanges jobs', () => {
  const JOB = '7f0b2c1e-3a4d-4b5c-8d9e-0f1a2b3c4d5e';
  const job = { id: JOB, kind: 'add_user' as const, username: 'ana', role: 'lab-technician', name: null, email: null, requestedBy: 'it-user', requestedAt: '2026-11-30T12:00:00.000Z' };
  const jobRow = (over: Partial<api.CentralJobRow> = {}): api.CentralJobRow => ({ id: JOB, job, receivedAt: '2026-11-30T12:01:00.000Z', state: 'waiting', result: null, ...over });
  const doneResult = { jobId: JOB, outcome: 'done' as const, by: 'site-admin', at: '2026-11-30T12:05:00.000Z', error: null, temporaryPassword: null, note: null };
  async function jobMenu(): Promise<string[]> {
    click(await screen.findByRole('button', { name: 'Actions for the request to add user ana' }));
    return (await screen.findAllByRole('menuitem')).map((m) => m.textContent ?? '');
  }

  it('shows a waiting job in plain words even with no plan, with Approve and Decline', async () => {
    (api.fetchCentralChanges as any).mockResolvedValue({ revision: null, jobs: [jobRow()] });
    renderPage();
    expect(await screen.findByText('Add user ana as lab-technician')).toBeTruthy();
    expect(screen.getByText('it-user')).toBeTruthy();
    expect(await jobMenu()).toEqual(['Approve', 'Decline']);
  });

  it('headings fit plan and user requests alike; a user request has no change count', async () => {
    (api.fetchCentralChanges as any).mockResolvedValue({ ...view(), jobs: [jobRow()] });
    renderPage();
    await screen.findByText('Add user ana as lab-technician');
    const heads = screen.getAllByRole('columnheader').map((h) => h.textContent);
    expect(heads).toContain('Request');
    expect(heads).not.toContain('Revision');
    expect(screen.getByText('Plan revision 3')).toBeTruthy();
    const jobCells = screen.getByText('Add user ana as lab-technician').closest('tr')!.querySelectorAll('td');
    expect([...jobCells].map((c) => c.textContent)).not.toContain('1');
  });

  it('approving an add shows the temporary password once, in a sheet', async () => {
    (api.fetchCentralChanges as any).mockResolvedValue({ revision: null, jobs: [jobRow()] });
    (api.approveCentralJob as any).mockResolvedValue({ result: doneResult, temporaryPassword: 'Pass2wordFirst99' });
    renderPage();
    await jobMenu();
    fireEvent.click(screen.getByRole('menuitem', { name: 'Approve' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Approve' }));
    await waitFor(() => expect(api.approveCentralJob).toHaveBeenCalledWith(JOB));
    expect(await screen.findByDisplayValue('Pass2wordFirst99')).toBeTruthy();
  });

  it('a 403 says the user permission is also needed; a 409 reloads; decline toasts', async () => {
    (api.fetchCentralChanges as any).mockResolvedValue({ revision: null, jobs: [jobRow()] });
    (api.approveCentralJob as any).mockRejectedValueOnce(Object.assign(new Error('approving this job also needs the users.manage permission'), { status: 403 }));
    renderPage();
    await jobMenu();
    fireEvent.click(screen.getByRole('menuitem', { name: 'Approve' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Approve' }));
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith('approving this job also needs the users.manage permission'));
    (api.declineCentralJob as any).mockResolvedValue({ ...doneResult, outcome: 'declined' });
    await jobMenu();
    fireEvent.click(screen.getByRole('menuitem', { name: 'Decline' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Decline' }));
    await waitFor(() => expect(api.declineCentralJob).toHaveBeenCalledWith(JOB));
    expect(toast.success).toHaveBeenCalled();
  });

  it('a finished job shows its outcome and offers nothing to approve', async () => {
    (api.fetchCentralChanges as any).mockResolvedValue({ revision: null, jobs: [jobRow({ state: 'failed', result: { ...doneResult, outcome: 'failed', error: 'there is no role lab-technician at this site' } })] });
    renderPage();
    expect(await screen.findByText('there is no role lab-technician at this site')).toBeTruthy();
    expect(await jobMenu()).toEqual(['No actions']);
  });
});

// Central management slice 4: an OpenLDR update, before, while and after it runs.
describe('CentralChanges and an OpenLDR update', () => {
  const update: api.CentralChangeStep = { kind: 'openldr', id: 'openldr', from: '0.1.14', to: '0.1.16', first: false, problem: null };

  it('while it runs, the state names the version and the row menu holds only View changes', async () => {
    (api.fetchCentralChanges as any).mockResolvedValue(view({ state: 'updating', updatingTo: '0.1.16', steps: [] }));
    renderPage();
    expect(await screen.findByText('Updating to 0.1.16')).toBeTruthy();
    // The changes column has nothing to count while the update runs (live check showed 0).
    expect(screen.queryByText('0')).toBeNull();
    expect(await rowMenu()).toEqual(['View changes']);
  });

  it('a failed update shows its error under the state', async () => {
    (api.fetchCentralChanges as any).mockResolvedValue(view({
      state: 'failed', steps: [update],
      result: { ...applied, outcome: 'failed', steps: [{ kind: 'openldr', id: 'openldr', to: '0.1.16', ok: false, error: 'The update did not start.' }] },
    }));
    renderPage();
    expect(await screen.findByText('Failed')).toBeTruthy();
    expect(screen.getByText('OpenLDR 0.1.16: The update did not start.')).toBeTruthy();
  });

  it('the confirm warns of the restart, and an approval that starts the update says so in a toast', async () => {
    (api.fetchCentralChanges as any).mockResolvedValue(view({ steps: [...steps, update] }));
    (api.approveCentralChanges as any).mockResolvedValue({ revision: 3, outcome: 'updating', version: '0.1.16', at: '2026-11-30T12:00:00.000Z' });
    renderPage();
    await rowMenu();
    fireEvent.click(screen.getByRole('menuitem', { name: 'Approve' }));
    expect(await screen.findByText('OpenLDR will restart. Sign-ins end for a few minutes.')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Approve' }));
    await waitFor(() => expect(toast.info).toHaveBeenCalledWith('OpenLDR is updating to 0.1.16. It restarts by itself. Sign in again in a few minutes.'));
  });

  it('a confirm with no update has no restart warning', async () => {
    (api.fetchCentralChanges as any).mockResolvedValue(view());
    renderPage();
    await rowMenu();
    fireEvent.click(screen.getByRole('menuitem', { name: 'Approve' }));
    await screen.findByText(/lab-bench: fhir:read/);
    expect(screen.queryByText(/OpenLDR will restart/)).toBeNull();
  });
});

