import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, fireEvent } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import i18n from '@/i18n';
import { toast } from 'sonner';
import { Terminology } from './Terminology';
import * as api from '../api';
import '@/i18n';
import { addFilterViaPopover, expectStandardTableToolbar } from '@/components/data-table/expectStandardTableToolbar';

vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() }, Toaster: () => null }));

vi.mock('../terminology/ontology/OntologyPickerDialog', () => ({
  OntologyPickerDialog: ({ open, systemName }: { open: boolean; systemName: string }) =>
    open ? <div role="dialog">Browse mock {systemName}</div> : null,
}));

vi.mock('../terminology/ontology/OntologyDistributionDialog', () => ({
  OntologyDistributionDialog: ({ open, systemName }: { open: boolean; systemName: string }) =>
    open ? <div role="dialog">Distribution mock {systemName}</div> : null,
}));

const pub = (id: string, name: string, seeded = true) => ({
  id,
  name,
  role: 'external',
  icon: null,
  seeded,
  sortOrder: 1,
});

const sys = (id: string, code: string, pubId: string) => ({
  id,
  systemCode: code,
  systemName: code,
  url: `http://${code}.org`,
  systemVersion: null,
  description: null,
  active: true,
  publisherId: pubId,
  seeded: true,
  source: 'core',
  sourceRef: null,
});

describe('Terminology page', () => {
  beforeEach(() => {
    vi.mocked(toast.success).mockClear();
    vi.mocked(toast.error).mockClear();
    vi.spyOn(api, 'listPublishers').mockResolvedValue([
      pub('pub-loinc', 'LOINC'),
      pub('pub-snomed-ct', 'SNOMED CT'),
    ] as never);
    vi.spyOn(api, 'listCodingSystems').mockResolvedValue([
      sys('cs1', 'LOINC', 'pub-loinc'),
    ] as never);
    vi.spyOn(api, 'listValueSets').mockResolvedValue([] as never);
    vi.spyOn(api, 'listOntologyDistributions').mockResolvedValue([] as never);
  });

  it('shows the empty prompt when there are no publishers', async () => {
    vi.spyOn(api, 'listPublishers').mockResolvedValue([] as never);
    vi.spyOn(api, 'listCodingSystems').mockResolvedValue([] as never);
    render(<MemoryRouter><Terminology /></MemoryRouter>);
    await waitFor(() => expect(screen.getByText(/Select a publisher to browse/i)).toBeInTheDocument());
  });

  it('a failed load shows one toast and the could-not-load text, not "no publishers" or a red box', async () => {
    vi.spyOn(api, 'listCodingSystems').mockRejectedValue(new Error('list coding systems failed: 503'));
    render(<MemoryRouter><Terminology /></MemoryRouter>);

    expect(await screen.findByText('Could not load terminology. Reload the page to try again.')).toBeInTheDocument();
    expect(toast.error).toHaveBeenCalledTimes(1);
    expect(toast.error).toHaveBeenCalledWith('list coding systems failed: 503');
    expect(screen.queryByText('list coding systems failed: 503')).not.toBeInTheDocument();
    expect(screen.queryByText('No publishers yet.')).not.toBeInTheDocument();
    expect(screen.queryByText(/Select a publisher to browse/i)).not.toBeInTheDocument();
  });

  it('starts with the publisher rail folded on a phone', async () => {
    // Open by default, the rail took 160 of a phone's 375 pixels and cut the names short.
    const original = window.matchMedia;
    window.matchMedia = ((query: string) => ({
      matches: query.includes('max-width'), media: query, onchange: null,
      addEventListener: () => {}, removeEventListener: () => {}, addListener: () => {}, removeListener: () => {}, dispatchEvent: () => false,
    })) as unknown as typeof window.matchMedia;
    try {
      render(<MemoryRouter><Terminology /></MemoryRouter>);
      expect(await screen.findByRole('button', { name: 'Show publishers' })).toBeInTheDocument();
    } finally {
      window.matchMedia = original;
    }
  });

  it('renders the publisher rail and a code-system', async () => {
    render(
      <MemoryRouter>
        <Terminology />
      </MemoryRouter>,
    );

    await waitFor(() =>
      expect(screen.getByText('Publishers')).toBeInTheDocument(),
    );

    // "LOINC" appears both as a rail publisher and a system code, so tolerate multiple.
    expect(screen.getAllByText('LOINC').length).toBeGreaterThan(0);
  });

  it('shows a code system description and where it came from', async () => {
    vi.spyOn(api, 'listCodingSystems').mockResolvedValue([
      { ...sys('cs1', 'LOINC', 'pub-loinc'), systemName: 'Test sites', description: 'Sites the test pack adds.', source: 'pack', sourceRef: 'test-pack@1.0.0' },
    ] as never);
    render(
      <MemoryRouter>
        <Terminology />
      </MemoryRouter>,
    );
    await waitFor(() => expect(screen.getByText('Sites the test pack adds.')).toBeInTheDocument());
    const cell = screen.getByTestId('cs-source');
    expect(cell).toHaveTextContent('Content pack');
    expect(cell).toHaveTextContent('test-pack@1.0.0');
  });

  it('toggles to value sets and opens one in the builder sheet', async () => {
    vi.spyOn(api, 'listValueSets').mockResolvedValue([
      {
        id: 'vs-yn',
        url: 'urn:openldr:vs:yes-no',
        name: 'YesNo',
        title: 'Yes/No',
        version: null,
        status: 'active',
        immutable: false,
        publisherId: 'pub-loinc',
        category: 'local',
        codeCount: 2,
        primarySystem: 'http://LOINC.org',
      },
    ] as never);
    vi.spyOn(api, 'getValueSet').mockResolvedValue({
      id: 'vs-yn',
      url: 'urn:openldr:vs:yes-no',
      version: null,
      name: 'YesNo',
      title: 'Yes/No',
      status: 'active',
      experimental: false,
      description: null,
      compose: { include: [] },
      immutable: false,
      category: 'local',
      publisherId: 'pub-loinc',
    } as never);
    vi.spyOn(api, 'expandValueSet').mockResolvedValue({ codes: [], total: 0 });

    render(<MemoryRouter><Terminology /></MemoryRouter>);

    fireEvent.click(await screen.findByRole('button', { name: /value sets/i }));
    expect(await screen.findByText('urn:openldr:vs:yes-no')).toBeInTheDocument();
    fireEvent.click(await screen.findByText('Yes/No'));

    await waitFor(() => expect(api.getValueSet).toHaveBeenCalledWith('vs-yn'));
    expect(await screen.findByRole('dialog')).toBeInTheDocument();
  });

  it('renders the standard table toolbar on the value sets table', async () => {
    vi.spyOn(api, 'listValueSets').mockResolvedValue([
      {
        id: 'vs-yn', url: 'urn:openldr:vs:yes-no', name: 'YesNo', title: 'Yes/No', version: null,
        status: 'active', immutable: false, publisherId: 'pub-loinc', category: 'local',
        codeCount: 2, primarySystem: 'http://LOINC.org',
      },
    ] as never);

    render(<MemoryRouter><Terminology /></MemoryRouter>);
    fireEvent.click(await screen.findByRole('button', { name: /value sets/i }));
    await screen.findByText('urn:openldr:vs:yes-no');

    await addFilterViaPopover('yes');
    expectStandardTableToolbar();
  });

  it('filters the value sets table by the search box', async () => {
    vi.spyOn(api, 'listValueSets').mockResolvedValue([
      {
        id: 'vs-yn', url: 'urn:openldr:vs:yes-no', name: 'YesNo', title: 'Yes/No', version: null,
        status: 'active', immutable: false, publisherId: 'pub-loinc', category: 'local',
        codeCount: 2, primarySystem: 'http://LOINC.org',
      },
      {
        id: 'vs-sex', url: 'urn:openldr:vs:sex', name: 'Sex', title: 'Sex', version: null,
        status: 'active', immutable: false, publisherId: 'pub-loinc', category: 'local',
        codeCount: 3, primarySystem: 'http://LOINC.org',
      },
    ] as never);

    render(<MemoryRouter><Terminology /></MemoryRouter>);
    fireEvent.click(await screen.findByRole('button', { name: /value sets/i }));
    await screen.findByText('urn:openldr:vs:yes-no');

    fireEvent.change(screen.getByPlaceholderText(/search value sets/i), { target: { value: 'sex' } });
    expect(screen.queryByText('urn:openldr:vs:yes-no')).toBeNull();
    expect(screen.getByText('urn:openldr:vs:sex')).toBeInTheDocument();
  });

  it('opens ontology browse and distribution dialogs from a ready code-system row', async () => {
    vi.spyOn(api, 'listOntologyDistributions').mockResolvedValue([
      {
        codingSystemId: 'cs1',
        ontologyType: 'loinc',
        sourcePath: 'D:\\terminology\\loinc',
        indexStatus: 'ready',
        indexError: null,
        nodeCount: 10,
        edgeCount: 9,
        builtAt: '2026-06-16T00:00:00.000Z',
        updatedAt: '2026-06-16T00:00:00.000Z',
        stale: false,
      },
    ] as never);

    render(<MemoryRouter><Terminology /></MemoryRouter>);

    const rowActions = (await screen.findAllByRole('button', { name: /actions/i }))[1];
    fireEvent.pointerDown(rowActions, { button: 0, ctrlKey: false, pointerType: 'mouse' });
    if (!screen.queryByText('Ontology')) fireEvent.keyDown(rowActions, { key: 'Enter' });
    fireEvent.pointerMove(await screen.findByText('Ontology'));
    fireEvent.keyDown(await screen.findByText('Ontology'), { key: 'Enter' });
    fireEvent.click(await screen.findByText('Browse'));
    expect(await screen.findByText('Browse mock LOINC')).toBeInTheDocument();

    fireEvent.pointerDown(rowActions, { button: 0, ctrlKey: false, pointerType: 'mouse' });
    if (!screen.queryByText('Ontology')) fireEvent.keyDown(rowActions, { key: 'Enter' });
    fireEvent.pointerMove(await screen.findByText('Ontology'));
    fireEvent.keyDown(await screen.findByText('Ontology'), { key: 'Enter' });
    fireEvent.click(await screen.findByText('Distribution'));
    expect(await screen.findByText('Distribution mock LOINC')).toBeInTheDocument();
  });

  it('imports generic term CSV from a code-system row action', async () => {
    const importSpy = vi.spyOn(api, 'importTerms').mockResolvedValue({ imported: 1 });

    render(<MemoryRouter><Terminology /></MemoryRouter>);

    const rowActions = (await screen.findAllByRole('button', { name: /actions/i }))[1];
    fireEvent.pointerDown(rowActions, { button: 0, ctrlKey: false, pointerType: 'mouse' });
    if (!screen.queryByText('Terms')) fireEvent.keyDown(rowActions, { key: 'Enter' });
    fireEvent.pointerMove(await screen.findByText('Terms'));
    fireEvent.keyDown(await screen.findByText('Terms'), { key: 'Enter' });
    fireEvent.click(await screen.findByText('Import'));

    const input = await screen.findByTestId('term-import-input');
    expect(input).toHaveAttribute('accept', expect.stringContaining('.rrf'));
    expect(input).toHaveAttribute('accept', expect.stringContaining('.jsonl'));
    const file = new File(['code,display,status\nA,Alpha,ACTIVE\n'], 'terms.csv', { type: 'text/csv' });
    fireEvent.change(input, { target: { files: [file] } });

    await waitFor(() => expect(importSpy).toHaveBeenCalledWith('cs1', file));
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith('Imported 1 term into LOINC.'));
    expect(screen.queryByText('Imported 1 term into LOINC.')).not.toBeInTheDocument();
  });

  it('imports a gzipped FHIR ValueSet catalog from the page actions', async () => {
    const importSpy = vi.spyOn(api, 'importValueSet').mockResolvedValue({ imported: 672, skipped: 0, valueSet: null });

    render(<MemoryRouter><Terminology /></MemoryRouter>);

    const pageActions = (await screen.findAllByRole('button', { name: /actions/i }))[0];
    fireEvent.pointerDown(pageActions, { button: 0, ctrlKey: false, pointerType: 'mouse' });
    if (!screen.queryByText('Value set')) fireEvent.keyDown(pageActions, { key: 'Enter' });
    fireEvent.pointerMove(await screen.findByText('Value set'));
    fireEvent.keyDown(await screen.findByText('Value set'), { key: 'Enter' });
    fireEvent.click(await screen.findByText('Import...'));

    const input = await screen.findByTestId('valueset-import-input');
    expect(input).toHaveAttribute('accept', expect.stringContaining('.json.gz'));
    const file = new File(['gz bytes'], 'R4.valuesets.json.gz', { type: 'application/gzip' });
    fireEvent.change(input, { target: { files: [file] } });

    // The import lands under the publisher on screen (pub-loinc is the first one here).
    await waitFor(() => expect(importSpy).toHaveBeenCalledWith(file, 'pub-loinc'));
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith('Imported 672 value set(s); skipped 0.'));
    expect(screen.queryByText('Imported 672 value set(s); skipped 0.')).not.toBeInTheDocument();
  });

  it('shows "Import distribution..." on the LOINC publisher menu and uploads the selected file', async () => {
    const uploadSpy = vi.spyOn(api, 'uploadTerminologyDistribution').mockResolvedValue({ jobId: 'tij_1' });
    vi.spyOn(api, 'getTerminologyIngestJob').mockResolvedValue({
      id: 'tij_1', status: 'queued', phase: null, processed: 0, total: null, error: null, version: null, finishedAt: null,
    });

    render(<MemoryRouter><Terminology /></MemoryRouter>);

    const pageActions = (await screen.findAllByRole('button', { name: /actions/i }))[0];
    fireEvent.pointerDown(pageActions, { button: 0, ctrlKey: false, pointerType: 'mouse' });
    if (!screen.queryByText('Import distribution...')) fireEvent.keyDown(pageActions, { key: 'Enter' });
    fireEvent.click(await screen.findByText('Import distribution...'));

    const file = new File([new Uint8Array([1, 2, 3])], 'loinc.zip');
    fireEvent.change(await screen.findByLabelText('Distribution .zip'), { target: { files: [file] } });
    fireEvent.click(await screen.findByLabelText('I have accepted the license for this distribution.'));
    fireEvent.click(await screen.findByRole('button', { name: 'Upload & import' }));

    await waitFor(() => expect(uploadSpy).toHaveBeenCalledWith('pub-loinc', 'loinc', file, true, null, expect.any(Function)));
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith(expect.stringMatching(/Import started/)));
    expect(screen.queryByText(/Import started/)).not.toBeInTheDocument();
  });

  it('renders a dropzone with browse copy and shows the chosen file name + size (not a bare file input label)', async () => {
    vi.spyOn(api, 'uploadTerminologyDistribution').mockResolvedValue({ jobId: 'tij_1' });
    render(<MemoryRouter><Terminology /></MemoryRouter>);

    const pageActions = (await screen.findAllByRole('button', { name: /actions/i }))[0];
    fireEvent.pointerDown(pageActions, { button: 0, ctrlKey: false, pointerType: 'mouse' });
    if (!screen.queryByText('Import distribution...')) fireEvent.keyDown(pageActions, { key: 'Enter' });
    fireEvent.click(await screen.findByText('Import distribution...'));

    // The dropzone shows browse copy up front, no file name/size is visible yet.
    expect(await screen.findByText(/Drag a distribution \.zip here, or click to browse/i)).toBeInTheDocument();
    expect(screen.queryByText('loinc.zip')).not.toBeInTheDocument();

    const file = new File([new Uint8Array(2048)], 'loinc.zip');
    fireEvent.change(await screen.findByLabelText('Distribution .zip'), { target: { files: [file] } });

    // Once a file is chosen, the browse copy is replaced by the file's name + human-readable size.
    expect(await screen.findByText('loinc.zip')).toBeInTheDocument();
    expect(await screen.findByText(/2\.0 KB/)).toBeInTheDocument();
    expect(screen.queryByText(/Drag a distribution \.zip here, or click to browse/i)).not.toBeInTheDocument();
  });

  it('shows a live progress bar (not just text) while the upload is in flight', async () => {
    vi.spyOn(api, 'uploadTerminologyDistribution').mockImplementation(
      (_publisherId, _systemType, _file, _accept, _version, onProgress) => {
        onProgress?.(0.5);
        return new Promise(() => { /* never resolves; keeps the dialog "busy" for the assertion */ });
      },
    );

    render(<MemoryRouter><Terminology /></MemoryRouter>);

    const pageActions = (await screen.findAllByRole('button', { name: /actions/i }))[0];
    fireEvent.pointerDown(pageActions, { button: 0, ctrlKey: false, pointerType: 'mouse' });
    if (!screen.queryByText('Import distribution...')) fireEvent.keyDown(pageActions, { key: 'Enter' });
    fireEvent.click(await screen.findByText('Import distribution...'));

    const file = new File([new Uint8Array([1, 2, 3])], 'loinc.zip');
    fireEvent.change(await screen.findByLabelText('Distribution .zip'), { target: { files: [file] } });
    fireEvent.click(await screen.findByLabelText('I have accepted the license for this distribution.'));
    fireEvent.click(await screen.findByRole('button', { name: 'Upload & import' }));

    expect(await screen.findByText('Uploading… 50%')).toBeInTheDocument();
    await waitFor(() => {
      const fill = document.body.querySelector('.bg-muted > .bg-primary') as HTMLElement | null;
      expect(fill).not.toBeNull();
      expect(fill?.style.width).toBe('50%');
    });
  });

  it('enables the publisher-level "Import distribution..." even when no LOINC code system exists yet', async () => {
    vi.spyOn(api, 'listCodingSystems').mockResolvedValue([] as never);
    vi.spyOn(api, 'uploadTerminologyDistribution').mockResolvedValue({ jobId: 'tij_1' });
    render(<MemoryRouter><Terminology /></MemoryRouter>);
    await screen.findByText(/No code systems or value sets yet/i);
    const actions = await screen.findByRole('button', { name: /actions/i });
    fireEvent.pointerDown(actions, { button: 0, ctrlKey: false, pointerType: 'mouse' });
    if (!screen.queryByText('Import distribution...')) fireEvent.keyDown(actions, { key: 'Enter' });
    fireEvent.click(await screen.findByText('Import distribution...'));
    // Dialog opens now (no coding system required).
    expect(await screen.findByLabelText('Distribution .zip')).toBeInTheDocument();
  });

  it('resumes polling an in-flight distribution import on mount, and refreshes when it completes', async () => {
    // Only one distribution-capable publisher, to keep the mount-resume call sequence unambiguous.
    vi.spyOn(api, 'listPublishers').mockResolvedValue([pub('pub-loinc', 'LOINC')] as never);
    const distSpy = vi.spyOn(api, 'listOntologyDistributions').mockReset().mockResolvedValue([]);
    const getJob = vi.spyOn(api, 'getTerminologyIngestJob').mockReset();
    // First call (mount-resume check) finds the job still running; every call after that
    // (the resumed poll's checks) reports it as ready.
    getJob.mockResolvedValueOnce({
      id: 'tij_1', status: 'running', phase: null, processed: 10, total: 100, error: null, version: null, finishedAt: null,
    });
    getJob.mockResolvedValue({
      id: 'tij_1', status: 'ready', phase: null, processed: 100, total: 100, error: null, version: null, finishedAt: null,
    });

    render(<MemoryRouter><Terminology /></MemoryRouter>);

    // Mount resumed polling for the still-in-flight LOINC import (no import was queued this session).
    await waitFor(() => expect(getJob).toHaveBeenCalledWith('pub-loinc', 'loinc'));

    // The resumed poll's next check sees 'ready' and reload() refetches distributions again,
    // so the ontology menu un-stales itself even though the page was freshly mounted.
    await waitFor(() => expect(distSpy.mock.calls.length).toBeGreaterThan(1));
  });

  it('keeps an interrupted import found on mount, with its badge and Continue import (review R4)', async () => {
    vi.spyOn(api, 'listPublishers').mockResolvedValue([pub('pub-loinc', 'LOINC')] as never);
    vi.spyOn(api, 'listOntologyDistributions').mockReset().mockResolvedValue([]);
    vi.spyOn(api, 'getTerminologyIngestJob').mockReset().mockResolvedValue({
      id: 'tij_1', status: 'interrupted', phase: 'concepts', processed: 10, total: 100, error: 'interrupted', version: null, finishedAt: null,
      interruptions: [{ id: 'i1', at: '2026-11-18T05:00:00.000Z', cause: 'server-restart', phase: 'concepts', resumedAt: null, resumedBy: null, continuedAs: null }],
    });
    const cont = vi.spyOn(api, 'continueTerminologyIngestJob').mockResolvedValue(undefined);

    render(<MemoryRouter><Terminology /></MemoryRouter>);
    fireEvent.click(await screen.findByText('LOINC'));
    expect(await screen.findByText('Import interrupted')).toBeInTheDocument();
    expect(screen.getByText('Interrupted once')).toBeInTheDocument();

    const actions = (await screen.findAllByRole('button', { name: 'Actions' }))[0]!;
    fireEvent.pointerDown(actions, { button: 0, ctrlKey: false, pointerType: 'mouse' });
    if (!screen.queryByText('Continue import')) fireEvent.keyDown(actions, { key: 'Enter' });
    fireEvent.click(await screen.findByText('Continue import'));
    await waitFor(() => expect(cont).toHaveBeenCalledWith('tij_1'));
  }, 20_000);

  it('shows "Import distribution..." on the SNOMED CT publisher menu and uploads with systemType=snomed', async () => {
    const uploadSpy = vi.spyOn(api, 'uploadTerminologyDistribution').mockResolvedValue({ jobId: 'tij_1' });
    vi.spyOn(api, 'getTerminologyIngestJob').mockResolvedValue({
      id: 'tij_1', status: 'queued', phase: null, processed: 0, total: null, error: null, version: null, finishedAt: null,
    });

    render(<MemoryRouter><Terminology /></MemoryRouter>);

    fireEvent.click(await screen.findByText('SNOMED CT'));
    await screen.findByText(/No code systems or value sets yet/i);

    const actions = await screen.findByRole('button', { name: /actions/i });
    fireEvent.pointerDown(actions, { button: 0, ctrlKey: false, pointerType: 'mouse' });
    if (!screen.queryByText('Import distribution...')) fireEvent.keyDown(actions, { key: 'Enter' });
    fireEvent.click(await screen.findByText('Import distribution...'));

    const file = new File([new Uint8Array([1, 2, 3])], 'snomed.zip');
    fireEvent.change(await screen.findByLabelText('Distribution .zip'), { target: { files: [file] } });
    fireEvent.click(await screen.findByLabelText('I have accepted the license for this distribution.'));
    fireEvent.click(await screen.findByRole('button', { name: 'Upload & import' }));

    await waitFor(() => expect(uploadSpy).toHaveBeenCalledWith('pub-snomed-ct', 'snomed', file, true, null, expect.any(Function)));
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith(expect.stringMatching(/Import started/)));
    expect(screen.queryByText(/Import started/)).not.toBeInTheDocument();
  });

  it('confirms before deleting a stored distribution, and only purges after typing the name + confirming', async () => {
    const purgeSpy = vi.spyOn(api, 'purgeTerminologyDistribution').mockResolvedValue(undefined as never);

    render(<MemoryRouter><Terminology /></MemoryRouter>);

    // Purge now lives on the system row's ⋯ menu, under a "Delete" submenu → "Stored distribution".
    const allActions = await screen.findAllByRole('button', { name: /actions/i });
    const rowActions = allActions[allActions.length - 1];
    fireEvent.pointerDown(rowActions, { button: 0, ctrlKey: false, pointerType: 'mouse' });
    if (!screen.queryByText('Delete')) fireEvent.keyDown(rowActions, { key: 'Enter' });
    fireEvent.pointerMove(await screen.findByText('Delete'));
    fireEvent.keyDown(await screen.findByText('Delete'), { key: 'Enter' });
    fireEvent.click(await screen.findByText('Distribution'));

    // Confirm dialog is up; the destructive action must NOT have fired yet.
    await screen.findByRole('alertdialog');
    expect(purgeSpy).not.toHaveBeenCalled();

    // The Delete button stays disabled until the publisher name is typed exactly.
    const deleteButton = await screen.findByRole('button', { name: 'Delete' });
    expect(deleteButton).toBeDisabled();
    fireEvent.click(deleteButton);
    expect(purgeSpy).not.toHaveBeenCalled();

    fireEvent.change(screen.getByLabelText('Confirm name'), { target: { value: 'LOINC' } });
    fireEvent.click(await screen.findByRole('button', { name: 'Delete' }));

    await waitFor(() => expect(purgeSpy).toHaveBeenCalledWith('pub-loinc', 'loinc'));
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith('Stored distribution deleted.'));
    expect(screen.queryByText('Stored distribution deleted.')).not.toBeInTheDocument();
  });

  /** Opens the code-system row's ⋯ menu → Delete → Coding system. Same path as the purge test. */
  async function openDeleteCodingSystem(): Promise<void> {
    // Menu words come from the language files, so the French test finds them in French.
    const del = i18n.t('common.delete');
    const allActions = await screen.findAllByRole('button', { name: i18n.t('common.actions') });
    const rowActions = allActions[allActions.length - 1];
    fireEvent.pointerDown(rowActions, { button: 0, ctrlKey: false, pointerType: 'mouse' });
    if (!screen.queryByText(del)) fireEvent.keyDown(rowActions, { key: 'Enter' });
    fireEvent.pointerMove(await screen.findByText(del));
    fireEvent.keyDown(await screen.findByText(del), { key: 'Enter' });
    fireEvent.click(await screen.findByText(i18n.t('terminology.page.codingSystem')));
    await screen.findByRole('alertdialog');
  }

  it('a facility register with facilities filed under it: the dialog states the refusal and offers no Delete', async () => {
    vi.spyOn(api, 'systemDeletionImpact').mockResolvedValue({ termCount: 0, mappingCount: 0, facilityCount: 2, valueSetsIncludingIt: [], activeMappingsIntoIt: 0 });
    const deleteSpy = vi.spyOn(api, 'deleteCodingSystem').mockResolvedValue(undefined as never);

    render(<MemoryRouter><Terminology /></MemoryRouter>);
    await openDeleteCodingSystem();

    expect(screen.getByText(/2 facilities are filed under this facility register/)).toBeInTheDocument();
    // The three claims the old copy made are all gone: no counts, no "cannot be undone", no
    // confirm control — the request would be refused with a 409.
    expect(screen.queryByText(/Permanently deletes/)).not.toBeInTheDocument();
    expect(screen.queryByText(/cannot be undone/)).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Delete' })).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Confirm name')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Close' })).toBeInTheDocument();
    expect(deleteSpy).not.toHaveBeenCalled();
  });

  // The store refuses these two the same way it refuses a register with facilities, so the dialog
  // has to state them the same way: no counts, no "cannot be undone", no confirm control. Without
  // this the operator types the system code to confirm a request that can only come back a 409.
  it('a system a value set still includes: the dialog states the refusal and offers no Delete', async () => {
    vi.spyOn(api, 'systemDeletionImpact').mockResolvedValue({
      termCount: 12, mappingCount: 12, facilityCount: 0,
      valueSetsIncludingIt: ['urn:openldr:valueset:facility-type:urn_zmb_mfl'], activeMappingsIntoIt: 0,
    });
    const deleteSpy = vi.spyOn(api, 'deleteCodingSystem').mockResolvedValue(undefined as never);

    render(<MemoryRouter><Terminology /></MemoryRouter>);
    await openDeleteCodingSystem();

    expect(screen.getByText(/urn:openldr:valueset:facility-type:urn_zmb_mfl still includes it/)).toBeInTheDocument();
    expect(screen.queryByText(/Permanently deletes/)).not.toBeInTheDocument();
    expect(screen.queryByText(/cannot be undone/)).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Delete' })).not.toBeInTheDocument();
    expect(deleteSpy).not.toHaveBeenCalled();
  });

  it('a system active mappings still resolve into: the dialog states the refusal and offers no Delete', async () => {
    vi.spyOn(api, 'systemDeletionImpact').mockResolvedValue({
      termCount: 12, mappingCount: 12, facilityCount: 0,
      valueSetsIncludingIt: [], activeMappingsIntoIt: 12,
    });
    const deleteSpy = vi.spyOn(api, 'deleteCodingSystem').mockResolvedValue(undefined as never);

    render(<MemoryRouter><Terminology /></MemoryRouter>);
    await openDeleteCodingSystem();

    expect(screen.getByText(/12 active mappings resolve into it/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Delete' })).not.toBeInTheDocument();
    expect(deleteSpy).not.toHaveBeenCalled();
  });

  it('one active mapping reads in the singular', async () => {
    vi.spyOn(api, 'systemDeletionImpact').mockResolvedValue({
      termCount: 1, mappingCount: 1, facilityCount: 0,
      valueSetsIncludingIt: [], activeMappingsIntoIt: 1,
    });
    render(<MemoryRouter><Terminology /></MemoryRouter>);
    await openDeleteCodingSystem();
    expect(screen.getByText(/1 active mapping resolves into it/)).toBeInTheDocument();
  });

  // These dialogs were the last hardcoded English on this page. A French operator deleting a
  // coding system got an English refusal, which is the "partial translation ships broken" case
  // AGENTS.md section 6 names. Language is restored afterwards so the rest of the file stays en.
  it('renders the refusal in French when the language is fr', async () => {
    vi.spyOn(api, 'systemDeletionImpact').mockResolvedValue({
      termCount: 12, mappingCount: 12, facilityCount: 0,
      valueSetsIncludingIt: ['urn:openldr:valueset:facility-type:urn_zmb_mfl'], activeMappingsIntoIt: 0,
    });
    await i18n.changeLanguage('fr');
    try {
      render(<MemoryRouter><Terminology /></MemoryRouter>);
      await openDeleteCodingSystem();
      expect(screen.getByText(/ne peut pas être supprimé/i)).toBeInTheDocument();
      expect(screen.getByText(/jeu de valeurs/i)).toBeInTheDocument();
    } finally {
      await i18n.changeLanguage('en');
    }
  });

  it('a register with 1 facility reads in the singular', async () => {
    vi.spyOn(api, 'systemDeletionImpact').mockResolvedValue({ termCount: 0, mappingCount: 0, facilityCount: 1, valueSetsIncludingIt: [], activeMappingsIntoIt: 0 });
    render(<MemoryRouter><Terminology /></MemoryRouter>);
    await openDeleteCodingSystem();
    expect(screen.getByText(/1 facility is filed under this facility register/)).toBeInTheDocument();
  });

  it('a coding system with no facilities: the delete copy and the type-to-confirm flow are unchanged', async () => {
    vi.spyOn(api, 'systemDeletionImpact').mockResolvedValue({ termCount: 7, mappingCount: 3, facilityCount: 0, valueSetsIncludingIt: [], activeMappingsIntoIt: 0 });
    const deleteSpy = vi.spyOn(api, 'deleteCodingSystem').mockResolvedValue(undefined as never);

    render(<MemoryRouter><Terminology /></MemoryRouter>);
    await openDeleteCodingSystem();

    expect(screen.getByText(/with 7 term\(s\) and 3 mapping\(s\)/)).toBeInTheDocument();
    expect(screen.getByText(/This action cannot be undone/)).toBeInTheDocument();
    expect(screen.queryByText(/filed under this facility register/)).not.toBeInTheDocument();

    const deleteButton = await screen.findByRole('button', { name: 'Delete' });
    expect(deleteButton).toBeDisabled();
    fireEvent.change(screen.getByLabelText('Confirm name'), { target: { value: 'LOINC' } });
    fireEvent.click(await screen.findByRole('button', { name: 'Delete' }));

    await waitFor(() => expect(deleteSpy).toHaveBeenCalledWith('cs1'));
  });

  it('starting a distribution import fires exactly one start toast and renders no inline banner', async () => {
    const uploadSpy = vi.spyOn(api, 'uploadTerminologyDistribution').mockResolvedValue({ jobId: 'tij_1' });
    vi.spyOn(api, 'getTerminologyIngestJob').mockResolvedValue({
      id: 'tij_1', status: 'queued', phase: null, processed: 0, total: null, error: null, version: null, finishedAt: null,
    });

    render(<MemoryRouter><Terminology /></MemoryRouter>);

    const pageActions = (await screen.findAllByRole('button', { name: /actions/i }))[0];
    fireEvent.pointerDown(pageActions, { button: 0, ctrlKey: false, pointerType: 'mouse' });
    if (!screen.queryByText('Import distribution...')) fireEvent.keyDown(pageActions, { key: 'Enter' });
    fireEvent.click(await screen.findByText('Import distribution...'));

    const file = new File([new Uint8Array([1, 2, 3])], 'loinc.zip');
    fireEvent.change(await screen.findByLabelText('Distribution .zip'), { target: { files: [file] } });
    fireEvent.click(await screen.findByLabelText('I have accepted the license for this distribution.'));
    fireEvent.click(await screen.findByRole('button', { name: 'Upload & import' }));

    await waitFor(() => expect(uploadSpy).toHaveBeenCalled());
    await waitFor(() => expect(toast.success).toHaveBeenCalledTimes(1));
    expect(toast.success).toHaveBeenCalledWith("Import started. You will be notified when it completes.");
    expect(toast.error).not.toHaveBeenCalled();
    // No inline banner — the message only ever reaches the mocked sonner toast, never the DOM.
    expect(screen.queryByText(/Import started/)).not.toBeInTheDocument();
  });

  it('a failed distribution upload shows a toast and keeps the dialog open', async () => {
    vi.spyOn(api, 'uploadTerminologyDistribution').mockRejectedValue(new Error('upload refused: not a LOINC zip'));

    render(<MemoryRouter><Terminology /></MemoryRouter>);

    const pageActions = (await screen.findAllByRole('button', { name: /actions/i }))[0];
    fireEvent.pointerDown(pageActions, { button: 0, ctrlKey: false, pointerType: 'mouse' });
    if (!screen.queryByText('Import distribution...')) fireEvent.keyDown(pageActions, { key: 'Enter' });
    fireEvent.click(await screen.findByText('Import distribution...'));

    const file = new File([new Uint8Array([1, 2, 3])], 'loinc.zip');
    fireEvent.change(await screen.findByLabelText('Distribution .zip'), { target: { files: [file] } });
    fireEvent.click(await screen.findByLabelText('I have accepted the license for this distribution.'));
    fireEvent.click(await screen.findByRole('button', { name: 'Upload & import' }));

    await waitFor(() => expect(toast.error).toHaveBeenCalledWith('upload refused: not a LOINC zip'));
    expect(screen.queryByText('upload refused: not a LOINC zip')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Upload & import' })).toBeInTheDocument();
  });
});
