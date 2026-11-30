import { describe, it, expect, vi, beforeEach } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import '@/i18n';

vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() }, Toaster: () => null }));
vi.mock('@/api', async (orig) => {
  const actual = await orig<typeof import('@/api')>();
  return { ...actual, fetchSiteHealthOne: vi.fn(), fetchSitePlan: vi.fn(), saveSitePlan: vi.fn(), copySitePlan: vi.fn() };
});
import { toast } from 'sonner';
import * as api from '@/api';
import { SiteReportSheet } from './SiteReportSheet';

const plan = {
  plugins: [{ id: 'lab-bench', version: '0.6.7' }],
  packs: [{ id: 'lab-profile', version: '0.1.0' }],
  settings: { syncIntervalMinutes: 30 },
};
const view = (over: Partial<api.SitePlanView> = {}): api.SitePlanView => ({
  siteId: 'lab-north', revision: 3, plan, savedAt: '2026-11-30T10:00:00.000Z', savedBy: 'fred', result: null, ...over,
});
const result = (outcome: 'applied' | 'declined' | 'failed', revision = 3): api.PlanResult => ({
  revision, outcome, by: 'site-admin', at: '2026-11-30T11:00:00.000Z',
  steps: outcome === 'failed'
    ? [{ kind: 'plugin', id: 'lab-bench', to: '0.6.7', ok: true, error: null }, { kind: 'pack', id: 'lab-profile', to: '0.1.0', ok: false, error: 'not found' }]
    : [],
});

const click = (el: Element) => fireEvent.pointerDown(el, { button: 0, ctrlKey: false });

async function openPlan(v: api.SitePlanView = view(), otherSites = [{ siteId: 'lab-south', name: 'Southern Lab' }]) {
  (api.fetchSiteHealthOne as any).mockResolvedValue({ siteId: 'lab-north', name: null, status: 'active', health: 'ok', receivedAt: null, report: null });
  (api.fetchSitePlan as any).mockResolvedValue(v);
  // The sheet gets every site, this one included; the copy list must leave this one out.
  render(<SiteReportSheet siteId="lab-north" open onOpenChange={() => {}} otherSites={[{ siteId: 'lab-north', name: null }, ...otherSites]} />);
  fireEvent.mouseDown(await screen.findByRole('tab', { name: 'Plan' }), { button: 0, ctrlKey: false });
  await screen.findByText('Plan', { selector: 'dt' });
}

async function menu(item: string) {
  click(screen.getByRole('button', { name: 'Plan actions' }));
  fireEvent.click(await screen.findByRole('menuitem', { name: item }));
}

async function done(name = 'Done') {
  click(screen.getByRole('button', { name: 'Change actions' }));
  fireEvent.click(await screen.findByRole('menuitem', { name }));
}

beforeEach(() => vi.clearAllMocks());

describe('SitePlanTab', () => {
  it('lists the plan: revision, plugins, packs and settings', async () => {
    await openPlan();
    expect(api.fetchSitePlan).toHaveBeenCalledWith('lab-north');
    expect(screen.getByText(/Revision 3, saved by fred/)).toBeTruthy();
    expect(screen.getByText('lab-bench')).toBeTruthy();
    expect(screen.getByText('lab-profile')).toBeTruthy();
    expect(screen.getByText('Sync interval')).toBeTruthy();
    expect(screen.getByText('30 min')).toBeTruthy();
  });

  it('add, change and remove edit the draft, and Save sends it whole and toasts the revision', async () => {
    (api.saveSitePlan as any).mockResolvedValue(view({ revision: 4 }));
    await openPlan();

    await menu('Add plugin');
    fireEvent.change(screen.getByLabelText('ID'), { target: { value: 'whonet' } });
    fireEvent.change(screen.getByLabelText('Version'), { target: { value: '0.1.0' } });
    await done();
    expect(await screen.findByText('whonet')).toBeTruthy();

    click(screen.getByRole('button', { name: 'Actions for lab-bench' }));
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Change' }));
    fireEvent.change(screen.getByLabelText('Version'), { target: { value: '0.7.0' } });
    await done();

    click(await screen.findByRole('button', { name: 'Actions for lab-profile' }));
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Remove from plan' }));

    await menu('Save plan');
    await waitFor(() => expect(api.saveSitePlan).toHaveBeenCalledWith('lab-north', {
      plugins: [{ id: 'lab-bench', version: '0.7.0' }, { id: 'whonet', version: '0.1.0' }],
      packs: [],
      settings: { syncIntervalMinutes: 30 },
    }));
    expect(toast.success).toHaveBeenCalledWith(expect.stringContaining('revision 4'));
  });

  // Central management slice 4.
  it('sets, shows and clears the OpenLDR version the site should run', async () => {
    (api.saveSitePlan as any).mockResolvedValue(view({ revision: 4 }));
    await openPlan();
    expect(screen.getByText('OpenLDR version', { selector: 'dt' })).toBeTruthy();
    expect(screen.getByText('Not set')).toBeTruthy();

    await menu('Set OpenLDR version');
    fireEvent.change(screen.getByLabelText('Version'), { target: { value: 'latest' } });
    await done();
    expect(await screen.findByRole('alert')).toBeTruthy();
    // At most nine digits a part, as the plan parser allows (Codex #711).
    fireEvent.change(screen.getByLabelText('Version'), { target: { value: '1234567890.1.1' } });
    await done();
    expect(screen.getByRole('alert')).toBeTruthy();
    expect(screen.queryByText('1234567890.1.1', { selector: 'dd' })).toBeNull();
    fireEvent.change(screen.getByLabelText('Version'), { target: { value: '0.1.16' } });
    await done();
    expect(await screen.findByText('0.1.16')).toBeTruthy();

    await menu('Save plan');
    await waitFor(() => expect(api.saveSitePlan).toHaveBeenCalledWith('lab-north', expect.objectContaining({ openldrVersion: '0.1.16' })));

    await menu('Set OpenLDR version');
    fireEvent.change(screen.getByLabelText('Version'), { target: { value: '' } });
    await done();
    await menu('Save plan');
    await waitFor(() => expect((api.saveSitePlan as any).mock.calls.at(-1)[1]).not.toHaveProperty('openldrVersion'));
  });

  it('refuses a bad id and an interval outside 1 to 1440 without closing', async () => {
    await openPlan();
    await menu('Add plugin');
    fireEvent.change(screen.getByLabelText('ID'), { target: { value: 'Bad Id' } });
    fireEvent.change(screen.getByLabelText('Version'), { target: { value: '1.0.0' } });
    await done();
    expect((await screen.findByRole('alert')).textContent).toMatch(/lowercase/);

    click(screen.getByRole('button', { name: 'Change actions' }));
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Cancel' }));
    click(await screen.findByRole('button', { name: 'Actions for Sync interval' }));
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Change' }));
    fireEvent.change(screen.getByLabelText('Value'), { target: { value: '2000' } });
    await done();
    expect((await screen.findByRole('alert')).textContent).toMatch(/1 to 1440/);
  });

  it('a save the server refuses shows its message in a toast', async () => {
    (api.saveSitePlan as any).mockRejectedValue(new Error('Could not save the plan: invalid plan'));
    await openPlan();
    await menu('Save plan');
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith('Could not save the plan: invalid plan'));
  });

  it('copy calls the copy route with the chosen site, never offers this site, and shows the copy', async () => {
    (api.copySitePlan as any).mockResolvedValue(view({ revision: 5, plan: { plugins: [{ id: 'whonet', version: '0.1.0' }], packs: [], settings: {} } }));
    await openPlan();
    await menu('Copy plan from another site');
    fireEvent.keyDown(screen.getByLabelText('From site'), { key: 'ArrowDown' });
    const options = await screen.findAllByRole('option');
    expect(options.map((o) => o.textContent)).toEqual(['Southern Lab (lab-south)']);
    fireEvent.click(options[0]);
    await done('Copy');
    await waitFor(() => expect(api.copySitePlan).toHaveBeenCalledWith('lab-north', 'lab-south'));
    expect(await screen.findByText('whonet')).toBeTruthy();
  });

  it('shows what the site last said, for each state', async () => {
    const cases: [api.PlanResult | null, RegExp][] = [
      [null, /Waiting for the site to approve revision 3/],
      [result('applied', 2), /Waiting for the site to approve revision 3/],
      [result('applied'), /Revision 3 applied by site-admin/],
      [result('declined'), /Revision 3 declined by site-admin/],
      [result('failed'), /Revision 3 failed at step 2: not found/],
    ];
    for (const [r, text] of cases) {
      await openPlan(view({ result: r }));
      expect(await screen.findByText(text)).toBeTruthy();
      cleanup();
    }
  });

  it('says when there is no plan yet', async () => {
    await openPlan(view({ revision: null, plan: null, savedAt: null, savedBy: null }));
    expect(await screen.findByText(/No plan yet/)).toBeTruthy();
  });

  it('every table paginates', async () => {
    const many = Array.from({ length: 12 }, (_, i) => ({ id: `plugin-${String(i).padStart(2, '0')}`, version: '1.0.0' }));
    await openPlan(view({ plan: { plugins: many, packs: many, settings: { syncIntervalMinutes: 30 } } }));
    const plugins = screen.getAllByRole('table')[0];
    expect(within(plugins).getByText('plugin-09')).toBeTruthy();
    expect(within(plugins).queryByText('plugin-10')).toBeNull();
    // One pagination bar per table: plugins, packs and settings.
    expect(screen.getAllByRole('button', { name: 'Next page' })).toHaveLength(3);
  });
});

// Codex #647: editing keeps the plan's order, and a late reply for another site never replaces the draft.
describe('SitePlanTab order and site switches', () => {
  it('changing a version keeps the order; a new entry goes at the end', async () => {
    (api.saveSitePlan as any).mockResolvedValue(view({ revision: 4 }));
    await openPlan(view({ plan: { plugins: [{ id: 'zeta', version: '1.0.0' }, { id: 'alpha', version: '1.0.0' }], packs: [], settings: {} } }));
    click(screen.getByRole('button', { name: 'Actions for alpha' }));
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Change' }));
    fireEvent.change(screen.getByLabelText('Version'), { target: { value: '2.0.0' } });
    await done();
    await menu('Add plugin');
    fireEvent.change(screen.getByLabelText('ID'), { target: { value: 'beta' } });
    fireEvent.change(screen.getByLabelText('Version'), { target: { value: '1.0.0' } });
    await done();
    await menu('Save plan');
    await waitFor(() => expect(api.saveSitePlan).toHaveBeenCalledWith('lab-north', {
      plugins: [{ id: 'zeta', version: '1.0.0' }, { id: 'alpha', version: '2.0.0' }, { id: 'beta', version: '1.0.0' }],
      packs: [],
      settings: {},
    }));
  });

  it('a save that answers after the sheet moved to another site does not replace that site\'s plan', async () => {
    let answer: (v: api.SitePlanView) => void = () => {};
    (api.saveSitePlan as any).mockReturnValue(new Promise((r) => { answer = r; }));
    (api.fetchSiteHealthOne as any).mockResolvedValue({ siteId: 'lab-north', name: null, status: 'active', health: 'ok', receivedAt: null, report: null });
    (api.fetchSitePlan as any).mockImplementation(async (id: string) => (id === 'lab-north'
      ? view()
      : view({ siteId: 'lab-south', plan: { plugins: [{ id: 'south-only', version: '1.0.0' }], packs: [], settings: {} } })));
    const { rerender } = render(<SiteReportSheet siteId="lab-north" open onOpenChange={() => {}} otherSites={[]} />);
    fireEvent.mouseDown(await screen.findByRole('tab', { name: 'Plan' }), { button: 0, ctrlKey: false });
    await screen.findByText('lab-bench');
    await menu('Save plan');
    rerender(<SiteReportSheet siteId="lab-south" open onOpenChange={() => {}} otherSites={[]} />);
    fireEvent.mouseDown(await screen.findByRole('tab', { name: 'Plan' }), { button: 0, ctrlKey: false });
    await screen.findByText('south-only');
    await act(async () => { answer(view({ revision: 9 })); });
    expect(screen.getByText('south-only')).toBeTruthy();
    expect(screen.queryByText('lab-bench')).toBeNull();
  });
});
