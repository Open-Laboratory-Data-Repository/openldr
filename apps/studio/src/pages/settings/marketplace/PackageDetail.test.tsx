import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import '@/i18n';
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
import { toast } from 'sonner';

vi.mock('@/api', async (orig) => {
  const actual = await orig<typeof import('@/api')>();
  return { ...actual, getAvailableArtifact: vi.fn(), getInstalledArtifact: vi.fn(async () => ({})), getPluginSites: vi.fn(), getRoleCatalog: vi.fn(async () => ({ groups: [] })) };
});
import * as api from '@/api';
import { PackageDetail } from './PackageDetail';
import type { CardEntry } from './util';

const entry: CardEntry = {
  ref: 'whonet-narrow', id: 'whonet-sqlite', version: '1.1.0', type: 'plugin',
  publisher: { id: 'p', name: 'OpenLDR Reference' },
  capabilities: [{ kind: 'emit-fhir', resourceTypes: ['Patient'] }], valid: true,
};

beforeEach(() => { vi.clearAllMocks(); });

function mockDetail(over: Partial<api.AvailableArtifactDetail> = {}) {
  (api.getAvailableArtifact as any).mockResolvedValue({
    ref: 'whonet-narrow', id: 'whonet-sqlite', version: '1.1.0', type: 'plugin',
    description: 'Converts WHONET SQLite to FHIR.', license: 'Apache-2.0',
    publisher: { id: 'p', name: 'OpenLDR Reference' },
    capabilities: [{ kind: 'emit-fhir', resourceTypes: ['Patient'] }],
    compatibility: { ceVersion: '*' }, compatible: true, ceVersion: '0.1.0',
    payload: { kind: 'plugin', entrypoint: 'convert', wasmSha256: 'a'.repeat(64), wasi: true, limits: { memoryMb: 256, timeoutMs: 30000 } },
    valid: true, ...over,
  });
}

/** Open the detail pane's ⋯ menu. AGENTS.md section 5 moved Install and Publish into it on
 *  2026-08-21, so every action there is now reached this way. Radix opens on pointerDown in jsdom,
 *  with a keyboard fallback, matching the pattern already used further down this file. */
async function openDetailMenu(): Promise<void> {
  const trigger = await screen.findByTestId('detail-menu');
  fireEvent.pointerDown(trigger, { button: 0, ctrlKey: false, pointerType: 'mouse' });
  // Any item means the menu is open; Enter would close it again.
  if (screen.queryAllByRole('menuitem').length === 0) {
    fireEvent.keyDown(trigger, { key: 'Enter' });
  }
}

describe('PackageDetail', () => {
  it('shows a failed detail load as one toast, not a box in the pane', async () => {
    vi.mocked(api.getAvailableArtifact).mockRejectedValue(new Error('bundle detail failed: registry unreachable'));
    render(<PackageDetail entry={entry} onBack={vi.fn()} onInstall={vi.fn()} onToggleEnabled={vi.fn()} onRollback={vi.fn()} onRemove={vi.fn()} />);
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith('bundle detail failed: registry unreachable'));
    expect(toast.error).toHaveBeenCalledTimes(1);
    expect(screen.queryByText('bundle detail failed: registry unreachable')).toBeNull();
  });

  it.each(['loading', 'failed'] as const)('does not claim empty permissions when detail is %s', async (state) => {
    if (state === 'loading') vi.mocked(api.getAvailableArtifact).mockImplementation(() => new Promise(() => {}));
    else vi.mocked(api.getAvailableArtifact).mockRejectedValue(new Error('Registry unreachable'));
    const onInstall = vi.fn();
    render(<PackageDetail entry={{ ...entry, capabilities: [] }} onBack={vi.fn()} onInstall={onInstall} onToggleEnabled={vi.fn()} onRollback={vi.fn()} onRemove={vi.fn()} />);
    expect(await screen.findByText(state === 'loading' ? 'Loading permissions…' : 'Permissions unavailable.')).toBeTruthy();
    expect(screen.queryByText('No special permissions requested.')).toBeNull();
    await openDetailMenu();
    const install = await screen.findByTestId('detail-install');
    expect(install).toHaveAttribute('data-disabled');
    fireEvent.click(install);
    expect(onInstall).not.toHaveBeenCalled();
  });

  it('shows no permissions only after detail confirms an empty list', async () => {
    mockDetail({ capabilities: [] });
    const onInstall = vi.fn();
    render(<PackageDetail entry={{ ...entry, capabilities: [] }} onBack={vi.fn()} onInstall={onInstall} onToggleEnabled={vi.fn()} onRollback={vi.fn()} onRemove={vi.fn()} />);
    expect(await screen.findByText('No special permissions requested.')).toBeTruthy();
    await openDetailMenu();
    const install = await screen.findByTestId('detail-install');
    expect(install).not.toHaveAttribute('data-disabled');
    fireEvent.click(install);
    expect(onInstall).toHaveBeenCalledWith(expect.objectContaining({ ref: entry.ref }), []);
  });

  it('hides previous permissions and blocks install while another version loads', async () => {
    mockDetail();
    const versioned = { ...entry, capabilities: [], versions: [{ ref: 'whonet-narrow', version: '1.1.0' }, { ref: 'whonet-old', version: '1.0.0' }] };
    render(<PackageDetail entry={versioned} onBack={vi.fn()} onInstall={vi.fn()} onToggleEnabled={vi.fn()} onRollback={vi.fn()} onRemove={vi.fn()} />);
    expect(await screen.findByText(/emit-fhir/)).toBeTruthy();
    vi.mocked(api.getAvailableArtifact).mockImplementationOnce(() => new Promise(() => {}));
    fireEvent.click(screen.getByTestId('version-select'));
    fireEvent.click(await screen.findByRole('option', { name: '1.0.0' }));
    expect(await screen.findByText('Loading permissions…')).toBeTruthy();
    expect(screen.queryByText(/emit-fhir/)).toBeNull();
    expect(screen.queryByText('No special permissions requested.')).toBeNull();
    await openDetailMenu();
    expect(await screen.findByTestId('detail-install')).toHaveAttribute('data-disabled');
  });

  it('fetches and renders description, permissions and requirements', async () => {
    mockDetail();
    render(<PackageDetail entry={entry} onBack={() => {}} onInstall={() => {}} onToggleEnabled={() => {}} onRollback={() => {}} onRemove={() => {}} />);
    expect(await screen.findByText(/Converts WHONET SQLite/)).toBeTruthy();
    expect(screen.getByText(/emit-fhir/)).toBeTruthy();
    expect(screen.getByText(/Compatible with CE/)).toBeTruthy();
  });

  it('an installed plugin with a newer version offers Update, with the new version\'s capabilities', async () => {
    mockDetail({ ref: 'whonet-1.2.0', version: '1.2.0', capabilities: [{ kind: 'emit-fhir', resourceTypes: ['Patient', 'Specimen'] }] });
    const onInstall = vi.fn();
    const installed: CardEntry = { ...entry, ref: undefined, installed: true, active: true, enabled: true, update: { version: '1.2.0', ref: 'whonet-1.2.0', rolledBack: false } };
    render(<PackageDetail entry={installed} onBack={() => {}} onInstall={onInstall} onToggleEnabled={() => {}} onRollback={() => {}} onRemove={() => {}} />);
    await openDetailMenu();
    const item = await screen.findByTestId('detail-update');
    expect(item.textContent).toBe('Update to 1.2.0');
    fireEvent.click(item);
    await waitFor(() => expect(onInstall).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'whonet-sqlite', ref: 'whonet-1.2.0', version: '1.2.0' }),
      [{ kind: 'emit-fhir', resourceTypes: ['Patient', 'Specimen'] }],
    ));
    expect(api.getAvailableArtifact).toHaveBeenCalledWith('whonet-1.2.0');
  });

  it('an installed plugin with no newer version offers no Update', async () => {
    const installed: CardEntry = { ...entry, ref: undefined, installed: true, active: true, enabled: true };
    render(<PackageDetail entry={installed} onBack={() => {}} onInstall={() => {}} onToggleEnabled={() => {}} onRollback={() => {}} onRemove={() => {}} />);
    await openDetailMenu();
    await screen.findAllByRole('menuitem');
    expect(screen.queryByTestId('detail-update')).toBeNull();
  });

  it('offers no Roll back from a Browse card whose version is not installed', async () => {
    const browse: CardEntry = { ...entry, installed: true, active: false, enabled: true, version: '0.6.2', activeVersion: '0.6.6' };
    render(<PackageDetail entry={browse} onBack={() => {}} onInstall={() => {}} onToggleEnabled={() => {}} onRollback={() => {}} onRemove={() => {}} />);
    await openDetailMenu();
    await screen.findAllByRole('menuitem');
    expect(screen.queryByRole('menuitem', { name: 'Roll back' })).toBeNull();
  });

  it('lists the version history, newest first, each with its publisher, and marks the active one', async () => {
    const installed: CardEntry = { ...entry, ref: undefined, version: '0.1.4', installed: true, active: true, enabled: true,
      installedVersions: [{ version: '0.1.4', active: true, publisher: 'Acme' }, { version: '0.1.10', active: false, publisher: 'OpenLDR test' }, { version: '0.1.5', active: false, publisher: null }] };
    render(<PackageDetail entry={installed} onBack={() => {}} onInstall={() => {}} onToggleEnabled={() => {}} onRollback={() => {}} onRemove={() => {}} />);
    const list = await screen.findByTestId('installed-versions');
    expect(screen.getByText('Version history')).toBeTruthy();
    expect([...list.querySelectorAll('li')].map((li) => li.textContent)).toEqual(['0.1.10OpenLDR test', '0.1.5—', '0.1.4AcmeActive']);
    // The active row has no menu; each older row has its own.
    expect(screen.queryByRole('button', { name: 'Actions for 0.1.4' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Actions for 0.1.10' })).toBeTruthy();
  });

  it('an older version\'s row rolls back to it or removes that version only', async () => {
    const onRollback = vi.fn();
    const onRemove = vi.fn();
    const installed: CardEntry = { ...entry, ref: undefined, version: '0.4.1', installed: true, active: true, enabled: true,
      installedVersions: [{ version: '0.4.1', active: true, publisher: 'OpenLDR test' }, { version: '0.4.0', active: false, publisher: 'OpenLDR test' }] };
    render(<PackageDetail entry={installed} onBack={() => {}} onInstall={() => {}} onToggleEnabled={() => {}} onRollback={onRollback} onRemove={onRemove} />);
    const openRow = async () => {
      const trigger = await screen.findByRole('button', { name: 'Actions for 0.4.0' });
      fireEvent.pointerDown(trigger, { button: 0, ctrlKey: false, pointerType: 'mouse' });
      if (screen.queryAllByRole('menuitem').length === 0) fireEvent.keyDown(trigger, { key: 'Enter' });
    };
    await openRow();
    fireEvent.click(await screen.findByTestId('rollback-0.4.0'));
    expect(onRollback).toHaveBeenCalledWith(installed.id, '0.4.0');
    await openRow();
    fireEvent.click(await screen.findByTestId('remove-version-0.4.0'));
    expect(onRemove).toHaveBeenCalledWith(expect.objectContaining({ id: installed.id, version: '0.4.0', active: false }));
  });

  it('Install calls onInstall with the fetched capabilities', async () => {
    mockDetail();
    const onInstall = vi.fn();
    render(<PackageDetail entry={entry} onBack={() => {}} onInstall={onInstall} onToggleEnabled={() => {}} onRollback={() => {}} onRemove={() => {}} />);
    await openDetailMenu();
    fireEvent.click(await screen.findByTestId('detail-install'));
    await waitFor(() => expect(onInstall).toHaveBeenCalledWith(
      expect.objectContaining({ ref: 'whonet-narrow' }),
      [{ kind: 'emit-fhir', resourceTypes: ['Patient'] }],
    ));
  });

  it('acknowledges the DETAIL capabilities even when the list entry carries none', async () => {
    // Regression: the registry LIST endpoint omits capabilities, so a real Browse entry
    // arrives with capabilities: []. Install must wait for the signed DETAIL and acknowledge
    // its real capability set — otherwise the server rejects (acknowledged != requested).
    mockDetail({ capabilities: [
      { kind: 'emit-fhir', resourceTypes: ['Patient', 'Specimen', 'Observation', 'DiagnosticReport', 'ServiceRequest'] },
      { kind: 'net-egress', allowedHosts: [] },
    ] });
    const listEntry: CardEntry = { ...entry, capabilities: [] };
    const onInstall = vi.fn();
    render(<PackageDetail entry={listEntry} onBack={() => {}} onInstall={onInstall} onToggleEnabled={() => {}} onRollback={() => {}} onRemove={() => {}} />);
    // The consent trigger surfaces the REAL capabilities, not "none".
    await openDetailMenu();
    const btn = await screen.findByTestId('detail-install');
    await waitFor(() => expect(btn).not.toBeDisabled());
    expect(screen.getByText(/emit-fhir/)).toBeTruthy();
    expect(screen.getByText(/net-egress/)).toBeTruthy();
    fireEvent.click(btn);
    await waitFor(() => expect(onInstall).toHaveBeenCalledWith(
      expect.objectContaining({ ref: 'whonet-narrow' }),
      [
        { kind: 'emit-fhir', resourceTypes: ['Patient', 'Specimen', 'Observation', 'DiagnosticReport', 'ServiceRequest'] },
        { kind: 'net-egress', allowedHosts: [] },
      ],
    ));
  });

  // ⛔ Back moved INTO the ⋯ menu on 2026-08-21 to reclaim the row it had to itself — a button,
  // a divider and their padding, about 50px, at the top of every phone screen. So it must be
  // reached the way every other action here is: open the menu first.
  it('Back calls onBack, from inside the menu', async () => {
    mockDetail();
    const onBack = vi.fn();
    render(<PackageDetail entry={entry} onBack={onBack} onInstall={() => {}} onToggleEnabled={() => {}} onRollback={() => {}} onRemove={() => {}} />);
    expect(screen.queryByTestId('detail-back'), 'no standalone Back button outside the menu').toBeNull();
    await openDetailMenu();
    fireEvent.click(await screen.findByTestId('detail-back'));
    expect(onBack).toHaveBeenCalledOnce();
  });

  // V81 benchmark, 2026-12-21: with Back only inside ⋯, a tester left on a package detail could
  // not find a way back to the tabs (the detail replaces the whole Marketplace view) and spent
  // its row on that page. An icon Back sits in the title row itself, so it costs no extra row.
  it('a visible Back beside the title returns to the tabs without opening the menu', async () => {
    mockDetail();
    const onBack = vi.fn();
    render(<PackageDetail entry={entry} onBack={onBack} onInstall={() => {}} onToggleEnabled={() => {}} onRollback={() => {}} onRemove={() => {}} />);
    const back = await screen.findByRole('button', { name: 'Back' });
    expect(screen.queryAllByRole('menuitem')).toHaveLength(0);
    fireEvent.click(back);
    expect(onBack).toHaveBeenCalledOnce();
    // It shares the title row: the h1 and the button have the same parent row.
    expect(back.closest('div.flex')?.contains(screen.getByRole('heading', { level: 1 }))).toBe(true);
  });

  it('renders the readme docs section when present', async () => {
    mockDetail({ readme: '# Setup\n\nstep one' });
    render(<PackageDetail entry={entry} onBack={() => {}} onInstall={() => {}} onToggleEnabled={() => {}} onRollback={() => {}} onRemove={() => {}} />);
    expect(await screen.findByText('Setup')).toBeTruthy();
  });

  it('switches version and installs the selected ref', async () => {
    (api.getAvailableArtifact as any).mockImplementation((ref: string) =>
      Promise.resolve({ ref, id: 'whonet-sqlite', version: ref === 'whonet-narrow' ? '1.0.0' : '1.1.0', type: 'plugin', publisher: { id: 'p', name: 'P' }, capabilities: [], compatibility: { ceVersion: '*' }, compatible: true, ceVersion: '0.1.0', payload: { kind: 'plugin', entrypoint: 'convert', wasmSha256: 'a'.repeat(64), wasi: true, limits: { memoryMb: 256, timeoutMs: 30000 } }, valid: true }));
    const onInstall = vi.fn();
    const versioned = { ref: 'whonet-wide', id: 'whonet-sqlite', version: '1.1.0', type: 'plugin', publisher: { id: 'p', name: 'P' }, capabilities: [], valid: true, installed: false, versions: [{ version: '1.1.0', ref: 'whonet-wide' }, { version: '1.0.0', ref: 'whonet-narrow' }] };
    render(<PackageDetail entry={versioned as any} onBack={vi.fn()} onInstall={onInstall} onToggleEnabled={vi.fn()} onRollback={vi.fn()} onRemove={vi.fn()} />);
    fireEvent.click(await screen.findByTestId('version-select'));
    fireEvent.click(await screen.findByRole('option', { name: '1.0.0' }));
    await waitFor(() => expect(api.getAvailableArtifact).toHaveBeenCalledWith('whonet-narrow'));
    await openDetailMenu();
    fireEvent.click(await screen.findByTestId('detail-install'));
    expect(onInstall).toHaveBeenCalledWith(expect.objectContaining({ ref: 'whonet-narrow' }), expect.anything());
  });

  it('Places is offered only for an installed plugin that declares a card or panel, and opens the sheet', async () => {
    vi.mocked(api.getPluginSites).mockResolvedValue({ declared: { panel: { title: 'Notes' } }, off: [] });
    const sited: CardEntry = {
      ...entry, ref: undefined, installed: true, active: true, enabled: true,
      payload: { kind: 'plugin', ui: { entry: 'ui.html', nav: { label: 'Notes plugin' }, sites: { panel: { title: 'Notes' } } } },
    };
    const view = render(<PackageDetail entry={sited} onBack={() => {}} onInstall={() => {}} onToggleEnabled={() => {}} onRollback={() => {}} onRemove={() => {}} />);
    fireEvent.pointerDown(await screen.findByTestId('detail-menu'), { button: 0, ctrlKey: false, pointerType: 'mouse' });
    fireEvent.click(await screen.findByTestId('detail-places'));
    expect(await screen.findByText('Places for Notes plugin')).toBeTruthy();
    expect(api.getPluginSites).toHaveBeenCalledWith('whonet-sqlite');
    view.unmount();

    const plain: CardEntry = { ...sited, payload: { kind: 'plugin', ui: { entry: 'ui.html', nav: { label: 'Plain' } } } };
    render(<PackageDetail entry={plain} onBack={() => {}} onInstall={() => {}} onToggleEnabled={() => {}} onRollback={() => {}} onRemove={() => {}} />);
    fireEvent.pointerDown(await screen.findByTestId('detail-menu'), { button: 0, ctrlKey: false, pointerType: 'mouse' });
    expect(await screen.findByText('Disable')).toBeTruthy(); // the menu is open
    expect(screen.queryByTestId('detail-places')).toBeNull();
  });

  it('installed item shows the actions menu instead of Install', async () => {
    const installedEntry: CardEntry = { ...entry, ref: undefined, installed: true, active: true, enabled: true };
    render(<PackageDetail entry={installedEntry} onBack={() => {}} onInstall={() => {}} onToggleEnabled={() => {}} onRollback={() => {}} onRemove={() => {}} />);
    expect(await screen.findByText(/emit-fhir/)).toBeTruthy();
    expect(screen.getByTestId('detail-menu')).toBeTruthy();
    // ⛔ Absent from the OPEN menu, not merely absent from the page. Since the actions moved into
    // the ⋯ menu, a closed menu renders no items at all, so asserting on the closed page would
    // pass even if Install were still offered for an installed package.
    await openDetailMenu();
    expect(screen.queryByTestId('detail-install')).toBeNull();
  });

  // ⛔ REGRESSION, reported 2026-08-21 from a phone: the detail body was unreadable, wrapping one
  // or two words a line ("DHIS2 / aggregate + / tracker sink / (mapping, / metadata, / push)").
  //
  // The body was a hardcoded two-column grid set through an INLINE STYLE,
  // `gridTemplateColumns: 'minmax(0,1fr) 244px'`. An inline style cannot carry a media query, so
  // the 244px sidebar held its width on every screen: on a 360px phone that left the main column
  // about 90px once the gap and padding were paid. The columns are Tailwind classes now, so the
  // body is a single column below `md`.
  //
  // The sidebar comes FIRST when stacked. It is short and factual (publisher, version, license,
  // permissions) where the readme above it can run for screens, and on a phone anything after a
  // long readme is effectively gone.
  //
  // ⚠ HONEST NON-PROOF: jsdom applies no media queries. This pins the classes and the absence of
  // the inline style, not the rendered column count.
  // ⛔ The studio ships Tailwind WITHOUT global preflight, on purpose, to protect the older
  // token-CSS pages (see tokens.css). So a bare <h1> KEEPS its user-agent `margin: 0.67em 0`, which
  // at `text-xl` is 13.4px of space nobody asked for. Stacked on the wrapper's `p-4` and the title
  // row's own padding, the detail view opened with 45px of dead band above the title on a phone.
  //
  // ⚠ This is not local tidying. Any heading added anywhere in this app carries the same stray
  // margin, and there is no preflight coming to remove it.
  it('zeroes the title margin, because this app has no preflight to do it', async () => {
    mockDetail();
    const { container } = render(<PackageDetail entry={entry} onBack={() => {}} onInstall={() => {}} onToggleEnabled={() => {}} onRollback={() => {}} onRemove={() => {}} />);
    await screen.findByText(/Converts WHONET SQLite/);
    expect(container.querySelector('h1')?.className, 'a UA margin no preflight will strip').toMatch(/(^|\s)m-0(\s|$)/);
  });

  describe('content pack', () => {
    const packEntry: CardEntry = {
      ref: 'reg/pack-1', id: 'pack-1', version: '1.0.0', type: 'content-pack',
      publisher: { id: 'p', name: 'Pub' }, capabilities: [], valid: true,
    };
    function mockPackDetail() {
      (api.getAvailableArtifact as any).mockResolvedValue({
        ref: 'reg/pack-1', id: 'pack-1', version: '1.0.0', type: 'content-pack',
        description: 'A pack', publisher: { id: 'p', name: 'Pub' }, capabilities: [],
        compatibility: { ceVersion: '*' }, compatible: true, ceVersion: '0.1.0',
        payload: { kind: 'content-pack', packSha256: 'a'.repeat(64), steps: [{ kind: 'value-set', label: 'Specimen types', count: 12 }] },
        valid: true,
      });
    }
    async function openMenu() {
      const trigger = await screen.findByTestId('detail-menu');
      fireEvent.pointerDown(trigger, { button: 0, ctrlKey: false, pointerType: 'mouse' });
      if (!screen.queryByTestId('detail-back')) fireEvent.keyDown(trigger, { key: 'Enter' });
    }

    it('shows Install enabled once detail loads, and the steps', async () => {
      mockPackDetail();
      const onInstall = vi.fn();
      render(<PackageDetail entry={packEntry} onBack={vi.fn()} onInstall={onInstall} onToggleEnabled={vi.fn()} onRollback={vi.fn()} onRemove={vi.fn()} />);
      expect(await screen.findByText('Specimen types')).toBeTruthy();
      await openMenu();
      const install = await screen.findByTestId('detail-install');
      expect(install).not.toHaveAttribute('data-disabled');
      fireEvent.click(install);
      expect(onInstall).toHaveBeenCalledWith(expect.objectContaining({ ref: 'reg/pack-1' }), []);
    });

    it('shows no Permissions block, because a content pack declares no capabilities', async () => {
      mockPackDetail();
      const ok: CardEntry = { ...packEntry, installed: true, status: 'installed' };
      render(<PackageDetail entry={ok} onBack={vi.fn()} onInstall={vi.fn()} onToggleEnabled={vi.fn()} onRollback={vi.fn()} onRemove={vi.fn()} onDetach={vi.fn()} />);
      expect(await screen.findByText('Specimen types')).toBeTruthy();
      expect(screen.queryByText('Permissions')).toBeNull();
      expect(screen.queryByText('No special permissions requested.')).toBeNull();
    });

    it('a failed install shows the step and error, with Install again and Remove', async () => {
      mockPackDetail();
      const failed: CardEntry = { ...packEntry, installed: true, active: true, enabled: true, status: 'failed', failedStep: 2, error: 'boom' };
      const onInstall = vi.fn();
      const onDetach = vi.fn();
      render(<PackageDetail entry={failed} onBack={vi.fn()} onInstall={onInstall} onToggleEnabled={vi.fn()} onRollback={vi.fn()} onRemove={vi.fn()} onDetach={onDetach} />);
      expect(await screen.findByText('Failed at step 2: boom')).toBeTruthy();
      await openMenu();
      expect(screen.queryByTestId('detail-install')).toBeNull();
      expect(screen.getByTestId('detail-remove-pack')).toBeTruthy();
      expect(screen.queryByText('Detach')).toBeNull();
      fireEvent.click(await screen.findByTestId('detail-install-again'));
      expect(onInstall).toHaveBeenCalledWith(expect.objectContaining({ ref: 'reg/pack-1' }), []);
    });

    it('Remove on an installed pack hands the pack to onRemove', async () => {
      mockPackDetail();
      const onRemove = vi.fn();
      const ok: CardEntry = { ...packEntry, installed: true, status: 'installed' };
      render(<PackageDetail entry={ok} onBack={vi.fn()} onInstall={vi.fn()} onToggleEnabled={vi.fn()} onRollback={vi.fn()} onRemove={onRemove} onDetach={vi.fn()} />);
      await openMenu();
      fireEvent.click(await screen.findByTestId('detail-remove-pack'));
      expect(onRemove).toHaveBeenCalledWith(expect.objectContaining({ id: 'pack-1', type: 'content-pack' }));
    });

    it('hands the role capability keys from the detail to Install, with the signed steps', async () => {
      (api.getAvailableArtifact as any).mockResolvedValue({
        ref: 'reg/pack-1', id: 'pack-1', version: '1.0.0', type: 'content-pack',
        description: 'A pack', publisher: { id: 'p', name: 'Pub' }, capabilities: [],
        compatibility: { ceVersion: '*' }, compatible: true, ceVersion: '0.1.0',
        payload: { kind: 'content-pack', packSha256: 'a'.repeat(64), steps: [{ kind: 'role', label: 'Sample Clerk', count: 1 }] },
        roles: [{ slug: 'sample-clerk', name: 'Sample Clerk', capabilities: ['forms.view'] }],
        valid: true,
      });
      const onInstall = vi.fn();
      render(<PackageDetail entry={packEntry} onBack={vi.fn()} onInstall={onInstall} onToggleEnabled={vi.fn()} onRollback={vi.fn()} onRemove={vi.fn()} />);
      await screen.findByText('Sample Clerk');
      await openMenu();
      fireEvent.click(await screen.findByTestId('detail-install'));
      expect(onInstall).toHaveBeenCalledWith(expect.objectContaining({
        payload: expect.objectContaining({
          steps: [{ kind: 'role', label: 'Sample Clerk', count: 1 }],
          roles: [{ slug: 'sample-clerk', name: 'Sample Clerk', capabilities: ['forms.view'] }],
        }),
      }), []);
    });

    it('offers Install again on a healthy installed pack, and no step 0 without a step', async () => {
      mockPackDetail();
      const ok: CardEntry = { ...packEntry, installed: true, status: 'installed' };
      const onInstall = vi.fn();
      const { unmount } = render(<PackageDetail entry={ok} onBack={vi.fn()} onInstall={onInstall} onToggleEnabled={vi.fn()} onRollback={vi.fn()} onRemove={vi.fn()} onDetach={vi.fn()} />);
      await openMenu();
      fireEvent.click(await screen.findByTestId('detail-install-again'));
      expect(onInstall).toHaveBeenCalledWith(expect.objectContaining({ ref: 'reg/pack-1' }), []);
      unmount();
      render(<PackageDetail entry={{ ...packEntry, installed: true, status: 'failed', failedStep: null, error: 'boom' }} onBack={vi.fn()} onInstall={vi.fn()} onToggleEnabled={vi.fn()} onRollback={vi.fn()} onRemove={vi.fn()} />);
      expect((await screen.findByTestId('pack-status')).textContent).toBe('Failed: boom');
    });

    it('disables Install again when no registry lists the pack', async () => {
      const failed: CardEntry = { ...packEntry, ref: undefined, installed: true, status: 'failed', failedStep: 0, error: 'x' };
      const onInstall = vi.fn();
      render(<PackageDetail entry={failed} onBack={vi.fn()} onInstall={onInstall} onToggleEnabled={vi.fn()} onRollback={vi.fn()} onRemove={vi.fn()} onDetach={vi.fn()} />);
      await openMenu();
      const again = await screen.findByTestId('detail-install-again');
      expect(again).toHaveAttribute('data-disabled');
      expect(again.getAttribute('title')).toMatch(/not listed in any registry/i);
      fireEvent.click(again);
      expect(onInstall).not.toHaveBeenCalled();
    });
  });

  describe('mobile layout', () => {
    it('stacks the body into one column below md, instead of holding a 244px sidebar', async () => {
      mockDetail();
      const { container } = render(<PackageDetail entry={entry} onBack={() => {}} onInstall={() => {}} onToggleEnabled={() => {}} onRollback={() => {}} onRemove={() => {}} />);
      await screen.findByText(/Converts WHONET SQLite/);
      const grid = container.querySelector('[data-testid="detail-body"]');
      expect(grid, 'the body grid must be findable').toBeTruthy();
      expect(grid?.getAttribute('style') ?? '', 'an inline style cannot carry a media query').not.toMatch(/gridTemplateColumns|grid-template-columns/);
      expect(grid?.className, 'two columns only from md up').toMatch(/md:grid-cols-/);
    });

    it('puts the details sidebar above the readme when stacked', async () => {
      mockDetail();
      const { container } = render(<PackageDetail entry={entry} onBack={() => {}} onInstall={() => {}} onToggleEnabled={() => {}} onRollback={() => {}} onRemove={() => {}} />);
      await screen.findByText(/Converts WHONET SQLite/);
      const side = container.querySelector('[data-testid="detail-side"]');
      expect(side?.className, 'first on a phone').toMatch(/order-first/);
      expect(side?.className, 'back in place on desktop').toMatch(/md:order-none/);
    });
  });
});
