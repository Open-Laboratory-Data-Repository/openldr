import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
// jsdom measures every element as 0 wide, and 0 counts as wide, so the tests keep the side-by-side
// layout unless one sets a width here.
const width = vi.hoisted(() => ({ value: 0 }));
vi.mock('./useElementWidth', () => ({
  NARROW_WORKSPACE_PX: 980,
  useElementWidth: () => [() => {}, width.value],
}));
import { toast } from 'sonner';
import { FormBuilderPage } from './FormBuilderPage';
import * as api from '../api';
import type { FormField, FormSection, StarterPackWithEntries } from '@openldr/forms/pure';

const NOW = '2026-01-01T00:00:00.000Z';

function makeFormDef(overrides: Partial<Parameters<typeof Object.assign>[0]> = {}) {
  return {
    id: 'form-1',
    name: 'Specimen intake',
    versionLabel: null,
    fhirResourceType: null,
    status: 'draft' as const,
    active: true,
    schema: {
      id: 'specimen-intake',
      name: 'Specimen intake',
      versionLabel: null,
      fhirVersion: null,
      fhirResourceType: null,
      fhirProfileUrl: null,
      facilityId: null,
      fields: [],
      sections: [],
      targetPages: [],
      version: 1,
      active: true,
      status: 'draft' as const,
      createdAt: NOW,
      updatedAt: NOW,
    },
    targetPages: ['forms'],
    createdAt: NOW,
    updatedAt: NOW,
    ...overrides,
  };
}

/** Open the ⋯ Builder actions dropdown. */
function openBuilderMenu(): void {
  const trigger = screen.getByRole('button', { name: 'Builder actions' });
  fireEvent.pointerDown(trigger, { button: 0, ctrlKey: false, pointerType: 'mouse' });
  if (!screen.queryByText('Save draft')) {
    fireEvent.keyDown(trigger, { key: 'Enter' });
  }
}

/** Open the Field actions (⋯) menu in the FieldEditorSheet. */
function openFieldMenu(): void {
  const trigger = screen.getByRole('button', { name: 'Field actions' });
  fireEvent.pointerDown(trigger, { button: 0, ctrlKey: false, pointerType: 'mouse' });
  if (!screen.queryByText('Save')) {
    fireEvent.keyDown(trigger, { key: 'Enter' });
  }
}

/** Load the builder on a stored form of the given resource type, with no fields. */
function renderBuilderAs(fhirResourceType: string) {
  const base = makeFormDef();
  vi.spyOn(api, 'getForm').mockResolvedValue(
    makeFormDef({ fhirResourceType, schema: { ...base.schema, fhirResourceType } }) as never,
  );
  vi.spyOn(api, 'listFormVersions').mockResolvedValue([]);
  return render(
    <MemoryRouter initialEntries={['/forms/form-1/builder']}>
      <Routes><Route path="/forms/:id/builder" element={<FormBuilderPage />} /></Routes>
    </MemoryRouter>,
  );
}

const field = (id: string, displayLabel: string, order: number, extra: Partial<FormField> = {}): FormField => ({
  id, displayLabel, fieldType: 'text', required: false, enabled: true, fhirPath: null,
  order, cardinality: { min: 0, max: '1' }, description: null, ...extra,
});
const THREE = [field('a', 'Alpha', 0), field('b', 'Bravo', 1), field('c', 'Charlie', 2)];

/** Load the builder on a stored form holding these fields and sections. */
async function renderBuilderWith(fields: FormField[], sections: FormSection[] = []) {
  const base = makeFormDef();
  vi.spyOn(api, 'getForm').mockResolvedValue(
    makeFormDef({ schema: { ...base.schema, fields, sections } }) as never,
  );
  vi.spyOn(api, 'listFormVersions').mockResolvedValue([]);
  render(
    <MemoryRouter initialEntries={['/forms/form-1/builder']}>
      <Routes><Route path="/forms/:id/builder" element={<FormBuilderPage />} /></Routes>
    </MemoryRouter>,
  );
  await screen.findByRole('button', { name: `Edit field ${fields[0].displayLabel}` });
}

const row = (label: string) => screen.getByRole('button', { name: `Edit field ${label}` });

/** How many rows are switched on, read from their checkboxes. The header shows a count only with one or no row selected. */
const enabledRows = () =>
  screen
    .getAllByRole('checkbox', { name: /^Toggle enabled for / })
    .filter((c) => c.getAttribute('aria-checked') === 'true').length;

function openSelectionMenu() {
  const trigger = screen.getByRole('button', { name: 'Selection actions' });
  fireEvent.pointerDown(trigger, { button: 0, ctrlKey: false, pointerType: 'mouse' });
  if (!screen.queryByRole('menu')) fireEvent.keyDown(trigger, { key: 'Enter' });
}

const STARTER: StarterPackWithEntries = {
  id: 'pack-location', resourceType: 'Location', name: 'Facility', version: '1', seeded: true, createdAt: NOW, updatedAt: NOW,
  entries: [
    { ord: 0, fhirPath: 'Location.name', label: 'Name', apiProperty: 'name', fieldType: 'text', fhirValueField: null,
      required: true, locked: true, defaultOn: true, boundValueSet: null, referenceTarget: null, referenceMultiple: false,
      rationale: 'The Facilities page cannot save a row without it.' },
    { ord: 1, fhirPath: 'Location.alias', label: 'Other name', apiProperty: null, fieldType: 'text', fhirValueField: null,
      required: false, locked: false, defaultOn: true, boundValueSet: null, referenceTarget: null, referenceMultiple: false,
      rationale: 'Other names people use.' },
  ],
};

/** Load the builder on a stored form of this type, holding these fields. */
async function renderBuilderForm(fhirResourceType: string, fields: FormField[]) {
  const base = makeFormDef();
  vi.spyOn(api, 'getForm').mockResolvedValue(
    makeFormDef({ fhirResourceType, schema: { ...base.schema, fhirResourceType, fields } }) as never,
  );
  vi.spyOn(api, 'listFormVersions').mockResolvedValue([]);
  render(
    <MemoryRouter initialEntries={['/forms/form-1/builder']}>
      <Routes><Route path="/forms/:id/builder" element={<FormBuilderPage />} /></Routes>
    </MemoryRouter>,
  );
  await screen.findByLabelText('Form name');
}

function openPackMenu(item: string) {
  const trigger = screen.getByRole('button', { name: 'Pack actions' });
  fireEvent.pointerDown(trigger, { button: 0, ctrlKey: false, pointerType: 'mouse' });
  if (!screen.queryByRole('menu')) fireEvent.keyDown(trigger, { key: 'Enter' });
  fireEvent.click(screen.getByRole('menuitem', { name: item }));
}

const oneField = (fhirPath: string): FormField => ({
  id: 'held', displayLabel: 'Held', fieldType: 'text', required: false, enabled: true, fhirPath,
  order: 0, cardinality: { min: 0, max: '1' }, description: null,
});

describe('FormBuilderPage (three-pane shell)', () => {
  beforeEach(() => {
    vi.spyOn(api, 'createForm').mockResolvedValue(makeFormDef());
    vi.spyOn(api, 'loadStarterPack').mockResolvedValue(null);
    width.value = 0;
    vi.mocked(toast.success).mockReset();
    vi.mocked(toast.error).mockReset();
  });

  it('shows the form\'s own name when its stored schema has none, as the forms list does', async () => {
    // A form made through the API, an import or the marketplace may carry no name in its schema.
    const base = makeFormDef();
    const { name: _drop, id: _id, ...nameless } = base.schema as Record<string, unknown>;
    vi.spyOn(api, 'getForm').mockResolvedValue(makeFormDef({ name: 'Sample tracking', schema: nameless }) as never);
    vi.spyOn(api, 'listFormVersions').mockResolvedValue([]);
    render(
      <MemoryRouter initialEntries={['/forms/form-1/builder']}>
        <Routes><Route path="/forms/:id/builder" element={<FormBuilderPage />} /></Routes>
      </MemoryRouter>,
    );
    await waitFor(() => expect(screen.getByLabelText('Form name')).toHaveValue('Sample tracking'));
  });

  it('shows a failed form load as one toast, not a box in the page', async () => {
    vi.spyOn(api, 'getForm').mockRejectedValue(new Error('get form failed: insufficient capability'));
    render(
      <MemoryRouter initialEntries={['/forms/form-1/builder']}>
        <Routes><Route path="/forms/:id/builder" element={<FormBuilderPage />} /></Routes>
      </MemoryRouter>,
    );
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith('get form failed: insufficient capability'));
    expect(toast.error).toHaveBeenCalledTimes(1);
    expect(screen.queryByText('get form failed: insufficient capability')).not.toBeInTheDocument();
  });

  it('after a failed load shows no builder and offers no Save, so a blank form cannot overwrite the stored one', async () => {
    vi.spyOn(api, 'getForm').mockRejectedValue(new Error('get form failed: 500'));
    const update = vi.spyOn(api, 'updateForm');
    const create = vi.spyOn(api, 'createForm');
    render(
      <MemoryRouter initialEntries={['/forms/form-1/builder']}>
        <Routes><Route path="/forms/:id/builder" element={<FormBuilderPage />} /></Routes>
      </MemoryRouter>,
    );
    expect(await screen.findByText('Could not load this form. Reload the page to try again.')).toBeInTheDocument();
    expect(screen.queryByLabelText('Form name')).not.toBeInTheDocument();
    expect(screen.queryByText('Save draft')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /builder actions|form actions/i })).not.toBeInTheDocument();
    expect(update).not.toHaveBeenCalled();
    expect(create).not.toHaveBeenCalled();
  });

  it('renders with /forms/new: the header Form name input is present', () => {
    render(
      <MemoryRouter initialEntries={['/forms/new']}>
        <Routes><Route path="/forms/new" element={<FormBuilderPage />} /></Routes>
      </MemoryRouter>,
    );
    expect(screen.getByLabelText('Form name')).toBeInTheDocument();
  });

  it('opens Preview from the ⋯ menu as a sheet', async () => {
    render(
      <MemoryRouter initialEntries={['/forms/new']}>
        <Routes><Route path="/forms/new" element={<FormBuilderPage />} /></Routes>
      </MemoryRouter>,
    );
    expect(screen.queryByRole('dialog', { name: 'Preview' })).toBeNull();
    openBuilderMenu();
    fireEvent.click(await screen.findByText('Preview'));
    expect(await screen.findByRole('dialog', { name: 'Preview' })).toBeInTheDocument();
  });

  it('shows the Library beside the list and adds a clicked element as a field', async () => {
    renderBuilderAs('Location');
    expect(await screen.findByText('All Location elements')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Location\.alias/ }));
    expect(await screen.findByRole('dialog')).toHaveTextContent('Alias');
  });

  it('shows no Library on a survey form', async () => {
    renderBuilderAs('Questionnaire');
    await screen.findByLabelText('Form name');
    expect(screen.queryByText(/^All .* elements$/)).toBeNull();
  });

  it('shows both panes side by side on a wide workspace', async () => {
    width.value = 1400;
    renderBuilderAs('Location');
    expect(await screen.findByText('All Location elements')).toBeInTheDocument();
    expect(screen.queryByRole('tab', { name: /Library/ })).toBeNull();
  });

  it('becomes Form and Library tabs below 980px, opening on Form', async () => {
    width.value = 700;
    renderBuilderAs('Location');
    const formTab = await screen.findByRole('tab', { name: /Form/ });
    expect(formTab.getAttribute('data-state')).toBe('active');
    expect(screen.queryByText('All Location elements')).toBeNull();
  });

  it('switches back to Form after adding from the Library tab', async () => {
    width.value = 700;
    renderBuilderAs('Location');
    fireEvent.mouseDown(await screen.findByRole('tab', { name: /Library/ }), { button: 0, ctrlKey: false });
    fireEvent.click(await screen.findByRole('button', { name: /Location\.alias/ }));
    // The new field's editor opens as a modal sheet, which hides the page from the accessibility
    // tree, so the tab is looked up with `hidden`.
    expect(await screen.findByRole('dialog')).toHaveTextContent('Alias');
    expect(screen.getByRole('tab', { name: /Form/, hidden: true }).getAttribute('data-state')).toBe('active');
  });

  it('adds a field via the header ⋯ menu → Add field', async () => {
    render(
      <MemoryRouter initialEntries={['/forms/new']}>
        <Routes><Route path="/forms/new" element={<FormBuilderPage />} /></Routes>
      </MemoryRouter>,
    );
    openBuilderMenu();
    fireEvent.click(await screen.findByText('Add field'));
    // Field card should appear in the field-list pane (may also appear in sheet description)
    await waitFor(() =>
      expect(screen.getAllByText('New text field').length).toBeGreaterThan(0),
    );
  });

  it('selecting a field opens the FieldEditorSheet with "Edit Field" header', async () => {
    render(
      <MemoryRouter initialEntries={['/forms/new']}>
        <Routes><Route path="/forms/new" element={<FormBuilderPage />} /></Routes>
      </MemoryRouter>,
    );
    // Add a field
    openBuilderMenu();
    fireEvent.click(await screen.findByText('Add field'));
    // Sheet is auto-opened (field is auto-selected on add); "Edit Field" heading appears
    expect(await screen.findByText('Edit Field')).toBeInTheDocument();
  });

  it('adding a field, editing Display Label and Saving updates the card label', async () => {
    render(
      <MemoryRouter initialEntries={['/forms/new']}>
        <Routes><Route path="/forms/new" element={<FormBuilderPage />} /></Routes>
      </MemoryRouter>,
    );
    // Add field via menu — auto-selected, sheet opens
    openBuilderMenu();
    fireEvent.click(await screen.findByText('Add field'));
    // The sheet shows a "Display Label" input
    const labelInput = await screen.findByLabelText('Display Label');
    expect(labelInput).toBeInTheDocument();
    fireEvent.change(labelInput, { target: { value: 'Patient Name' } });
    // Save via ⋯ → Save
    openFieldMenu();
    fireEvent.click(screen.getByText('Save'));
    // Card label should now show the new label in the field-list pane
    await waitFor(() =>
      expect(screen.getAllByText('Patient Name').length).toBeGreaterThan(0),
    );
  });

  it('cancel on a new (unsaved) field removes it from the list', async () => {
    render(
      <MemoryRouter initialEntries={['/forms/new']}>
        <Routes><Route path="/forms/new" element={<FormBuilderPage />} /></Routes>
      </MemoryRouter>,
    );
    // Add field — appears in list and sheet opens
    openBuilderMenu();
    fireEvent.click(await screen.findByText('Add field'));
    await screen.findByText('Edit Field');
    // The field card is in the list
    expect(screen.getAllByText('New text field').length).toBeGreaterThan(0);

    // Click ⋯ → Cancel in the sheet
    openFieldMenu();
    fireEvent.click(screen.getByText('Cancel'));

    // The field should be removed from the list
    await waitFor(() =>
      expect(screen.queryAllByText('New text field')).toHaveLength(0),
    );
    // Sheet is closed
    expect(screen.queryByText('Edit Field')).not.toBeInTheDocument();
  });

  it('closing the sheet via Close button on a new field removes it (cancel == close)', async () => {
    render(
      <MemoryRouter initialEntries={['/forms/new']}>
        <Routes><Route path="/forms/new" element={<FormBuilderPage />} /></Routes>
      </MemoryRouter>,
    );
    openBuilderMenu();
    fireEvent.click(await screen.findByText('Add field'));
    expect(await screen.findByText('Edit Field')).toBeInTheDocument();

    // Close via the sheet's X close button — this triggers cancel
    const closeBtn = screen.getByRole('button', { name: /close/i });
    fireEvent.click(closeBtn);

    // Sheet is closed and the pending new field is removed
    await waitFor(() =>
      expect(screen.queryByText('Edit Field')).not.toBeInTheDocument(),
    );
    await waitFor(() =>
      expect(screen.queryAllByText('New text field')).toHaveLength(0),
    );
  });

  it('cancelling an existing field (non-new) does NOT remove it from the list', async () => {
    render(
      <MemoryRouter initialEntries={['/forms/new']}>
        <Routes><Route path="/forms/new" element={<FormBuilderPage />} /></Routes>
      </MemoryRouter>,
    );
    // Add + Save the field first
    openBuilderMenu();
    fireEvent.click(await screen.findByText('Add field'));
    await screen.findByText('Edit Field');
    openFieldMenu();
    fireEvent.click(screen.getByText('Save'));
    // Sheet closes, field is committed
    await waitFor(() => expect(screen.queryByText('Edit Field')).not.toBeInTheDocument());
    expect(screen.queryAllByText('New text field').length).toBeGreaterThan(0);

    // Now click the field card to re-open the sheet (not a pending-new)
    fireEvent.click(screen.getAllByText('New text field')[0]);
    await screen.findByText('Edit Field');

    // Cancel — should NOT remove the field
    openFieldMenu();
    fireEvent.click(screen.getByText('Cancel'));

    await waitFor(() => expect(screen.queryByText('Edit Field')).not.toBeInTheDocument());
    // Field still present
    expect(screen.queryAllByText('New text field').length).toBeGreaterThan(0);
  });

  it('toggles the Enabled checkbox in the sheet (draft reflects immediately)', async () => {
    render(
      <MemoryRouter initialEntries={['/forms/new']}>
        <Routes><Route path="/forms/new" element={<FormBuilderPage />} /></Routes>
      </MemoryRouter>,
    );
    openBuilderMenu();
    fireEvent.click(await screen.findByText('Add field'));
    // Sheet opens; find the Enabled checkbox inside the sheet
    const enabledCheckbox = await screen.findByLabelText('Enabled');
    // Starts checked (enabled: true)
    expect(enabledCheckbox).toBeChecked();
    fireEvent.click(enabledCheckbox);
    // Draft is unchecked immediately (local draft state)
    expect(enabledCheckbox).not.toBeChecked();
  });

  it('deletes a field via card ⋯ → Delete after the field has been saved', async () => {
    render(
      <MemoryRouter initialEntries={['/forms/new']}>
        <Routes><Route path="/forms/new" element={<FormBuilderPage />} /></Routes>
      </MemoryRouter>,
    );
    openBuilderMenu();
    fireEvent.click(await screen.findByText('Add field'));
    // Sheet opens automatically (field auto-selected); Save the field first
    await screen.findByText('Edit Field');
    openFieldMenu();
    fireEvent.click(screen.getByText('Save'));
    // Sheet closes, field is committed to schema
    await waitFor(() => expect(screen.queryByText('Edit Field')).not.toBeInTheDocument());

    // Now the field card ⋯ menu is accessible
    const actionsBtn = screen.getByRole('button', { name: /Actions for New text field/i });
    fireEvent.pointerDown(actionsBtn, { button: 0, ctrlKey: false, pointerType: 'mouse' });
    if (!screen.queryByText('Delete')) {
      fireEvent.keyDown(actionsBtn, { key: 'Enter' });
    }
    fireEvent.click(await screen.findByText('Delete'));
    await waitFor(() =>
      expect(screen.queryAllByText('New text field')).toHaveLength(0),
    );
  });

  it('Save draft: opens ⋯ → Save draft → createForm called', async () => {
    render(
      <MemoryRouter initialEntries={['/forms/new']}>
        <Routes><Route path="/forms/new" element={<FormBuilderPage />} /></Routes>
      </MemoryRouter>,
    );
    // Set a form name via the header input
    const nameInput = screen.getByLabelText('Form name');
    fireEvent.change(nameInput, { target: { value: 'My New Form' } });

    openBuilderMenu();
    fireEvent.click(await screen.findByText('Save draft'));
    await waitFor(() =>
      expect(api.createForm).toHaveBeenCalledWith(
        expect.objectContaining({ name: 'My New Form' }),
      ),
    );
  });

  it('Publish: opens ⋯ → Publish → publishForm called for existing form', async () => {
    vi.spyOn(api, 'getForm').mockResolvedValue(makeFormDef());
    vi.spyOn(api, 'updateForm').mockResolvedValue(makeFormDef());
    vi.spyOn(api, 'publishForm').mockResolvedValue({ ...makeFormDef(), status: 'published' as const });

    render(
      <MemoryRouter initialEntries={['/forms/form-1/builder']}>
        <Routes><Route path="/forms/:id/builder" element={<FormBuilderPage />} /></Routes>
      </MemoryRouter>,
    );
    expect(await screen.findByDisplayValue('Specimen intake')).toBeInTheDocument();
    openBuilderMenu();
    fireEvent.click(await screen.findByText('Publish'));
    await waitFor(() =>
      expect(api.publishForm).toHaveBeenCalledWith('form-1', expect.anything()),
    );
  });

  it('Publish: saves the on-screen draft before snapshotting it', async () => {
    vi.spyOn(api, 'getForm').mockResolvedValue(makeFormDef());
    const update = vi.spyOn(api, 'updateForm').mockResolvedValue(makeFormDef());
    const publish = vi.spyOn(api, 'publishForm').mockResolvedValue({ ...makeFormDef(), status: 'published' as const });

    render(
      <MemoryRouter initialEntries={['/forms/form-1/builder']}>
        <Routes><Route path="/forms/:id/builder" element={<FormBuilderPage />} /></Routes>
      </MemoryRouter>,
    );
    const nameInput = await screen.findByDisplayValue('Specimen intake');
    fireEvent.change(nameInput, { target: { value: 'Specimen intake v2' } });

    openBuilderMenu();
    fireEvent.click(await screen.findByText('Publish'));

    await waitFor(() => expect(publish).toHaveBeenCalled());
    // The edit reached the server before the snapshot was taken. Without this, publish
    // snapshots the row as it was stored, so the rename above is silently left out.
    expect(update).toHaveBeenCalledWith('form-1', expect.objectContaining({ name: 'Specimen intake v2' }));
    expect(update.mock.invocationCallOrder[0]).toBeLessThan(publish.mock.invocationCallOrder[0]);
  });

  it('Publish: reports success by name', async () => {
    vi.spyOn(api, 'getForm').mockResolvedValue(makeFormDef());
    vi.spyOn(api, 'updateForm').mockResolvedValue(makeFormDef());
    vi.spyOn(api, 'publishForm').mockResolvedValue({ ...makeFormDef(), status: 'published' as const });

    render(
      <MemoryRouter initialEntries={['/forms/form-1/builder']}>
        <Routes><Route path="/forms/:id/builder" element={<FormBuilderPage />} /></Routes>
      </MemoryRouter>,
    );
    expect(await screen.findByDisplayValue('Specimen intake')).toBeInTheDocument();
    openBuilderMenu();
    fireEvent.click(await screen.findByText('Publish'));

    await waitFor(() => expect(toast.success).toHaveBeenCalledWith('Published Specimen intake'));
  });

  it('Publish: a rejected publish surfaces the server message instead of failing silently', async () => {
    vi.spyOn(api, 'getForm').mockResolvedValue(makeFormDef());
    vi.spyOn(api, 'updateForm').mockResolvedValue(makeFormDef());
    vi.spyOn(api, 'publishForm').mockRejectedValue(new Error('publish form: forms.publish required'));

    render(
      <MemoryRouter initialEntries={['/forms/form-1/builder']}>
        <Routes><Route path="/forms/:id/builder" element={<FormBuilderPage />} /></Routes>
      </MemoryRouter>,
    );
    expect(await screen.findByDisplayValue('Specimen intake')).toBeInTheDocument();
    openBuilderMenu();
    fireEvent.click(await screen.findByText('Publish'));

    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith('publish form: forms.publish required'),
    );
    expect(toast.success).not.toHaveBeenCalled();
  });

  it('Save draft: a rejected save surfaces the server message instead of failing silently', async () => {
    vi.spyOn(api, 'getForm').mockResolvedValue(makeFormDef());
    vi.spyOn(api, 'updateForm').mockRejectedValue(new Error('update form: name is required'));

    render(
      <MemoryRouter initialEntries={['/forms/form-1/builder']}>
        <Routes><Route path="/forms/:id/builder" element={<FormBuilderPage />} /></Routes>
      </MemoryRouter>,
    );
    expect(await screen.findByDisplayValue('Specimen intake')).toBeInTheDocument();
    openBuilderMenu();
    fireEvent.click(await screen.findByText('Save draft'));

    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith('update form: name is required'),
    );
  });

  it('Archive: reports which form was archived', async () => {
    vi.spyOn(api, 'getForm').mockResolvedValue(makeFormDef());
    vi.spyOn(api, 'setFormStatus').mockResolvedValue({ ...makeFormDef(), status: 'archived' as const });

    render(
      <MemoryRouter initialEntries={['/forms/form-1/builder']}>
        <Routes><Route path="/forms/:id/builder" element={<FormBuilderPage />} /></Routes>
      </MemoryRouter>,
    );
    expect(await screen.findByDisplayValue('Specimen intake')).toBeInTheDocument();
    openBuilderMenu();
    fireEvent.click(await screen.findByText('Archive'));

    await waitFor(() => expect(toast.success).toHaveBeenCalledWith('Archived Specimen intake'));
  });

  it('Disable: says the form was archived, because that is what the endpoint does', async () => {
    vi.spyOn(api, 'getForm').mockResolvedValue(makeFormDef());
    vi.spyOn(api, 'setFormStatus').mockResolvedValue({ ...makeFormDef(), status: 'archived' as const });

    render(
      <MemoryRouter initialEntries={['/forms/form-1/builder']}>
        <Routes><Route path="/forms/:id/builder" element={<FormBuilderPage />} /></Routes>
      </MemoryRouter>,
    );
    expect(await screen.findByDisplayValue('Specimen intake')).toBeInTheDocument();
    openBuilderMenu();
    fireEvent.click(await screen.findByText('Disable'));

    // Disable maps to archive until a dedicated active-toggle endpoint exists. The message has to
    // match the status badge the operator is about to see, not the menu item they clicked.
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith('Archived Specimen intake'));
  });

  it('Archive: a rejected archive surfaces the server message', async () => {
    vi.spyOn(api, 'getForm').mockResolvedValue(makeFormDef());
    vi.spyOn(api, 'setFormStatus').mockRejectedValue(new Error('set form status: form not found'));

    render(
      <MemoryRouter initialEntries={['/forms/form-1/builder']}>
        <Routes><Route path="/forms/:id/builder" element={<FormBuilderPage />} /></Routes>
      </MemoryRouter>,
    );
    expect(await screen.findByDisplayValue('Specimen intake')).toBeInTheDocument();
    openBuilderMenu();
    fireEvent.click(await screen.findByText('Archive'));

    await waitFor(() => expect(toast.error).toHaveBeenCalledWith('set form status: form not found'));
  });

  it('Compare: opens ⋯ → Compare → CompareDialog opens', async () => {
    vi.spyOn(api, 'getForm').mockResolvedValue(makeFormDef());
    vi.spyOn(api, 'listFormVersions').mockResolvedValue([]);

    render(
      <MemoryRouter initialEntries={['/forms/form-1/builder']}>
        <Routes><Route path="/forms/:id/builder" element={<FormBuilderPage />} /></Routes>
      </MemoryRouter>,
    );
    expect(await screen.findByDisplayValue('Specimen intake')).toBeInTheDocument();
    openBuilderMenu();
    fireEvent.click(await screen.findByText('Compare'));
    expect(await screen.findByText(/Published version|Compare form versions/)).toBeInTheDocument();
  });

  it('Versions: ⋯ → Versions opens the history sheet', async () => {
    vi.spyOn(api, 'getForm').mockResolvedValue(makeFormDef());
    vi.spyOn(api, 'listFormVersions').mockResolvedValue([]);

    render(
      <MemoryRouter initialEntries={['/forms/form-1/builder']}>
        <Routes><Route path="/forms/:id/builder" element={<FormBuilderPage />} /></Routes>
      </MemoryRouter>,
    );
    expect(await screen.findByDisplayValue('Specimen intake')).toBeInTheDocument();
    openBuilderMenu();
    fireEvent.click(await screen.findByText('Versions'));

    expect(await screen.findByText('Version history')).toBeInTheDocument();
  });

  // ── Lifecycle actions (archive / delete / export) ────────────────────────────

  it('Archive: ⋯ → Archive calls setFormStatus(formId, "archived")', async () => {
    vi.spyOn(api, 'getForm').mockResolvedValue(makeFormDef());
    vi.spyOn(api, 'setFormStatus').mockResolvedValue({ ...makeFormDef(), status: 'archived' as const });

    render(
      <MemoryRouter initialEntries={['/forms/form-1/builder']}>
        <Routes><Route path="/forms/:id/builder" element={<FormBuilderPage />} /></Routes>
      </MemoryRouter>,
    );
    expect(await screen.findByDisplayValue('Specimen intake')).toBeInTheDocument();
    openBuilderMenu();
    fireEvent.click(await screen.findByText('Archive'));
    await waitFor(() =>
      expect(api.setFormStatus).toHaveBeenCalledWith('form-1', 'archived'),
    );
  });

  it('Delete: ⋯ → Delete opens confirm dialog; confirming calls deleteForm and navigates to /forms', async () => {
    vi.spyOn(api, 'getForm').mockResolvedValue(makeFormDef());
    vi.spyOn(api, 'deleteForm').mockResolvedValue(undefined);

    render(
      <MemoryRouter initialEntries={['/forms/form-1/builder']}>
        <Routes>
          <Route path="/forms/:id/builder" element={<FormBuilderPage />} />
          <Route path="/forms" element={<div>Forms list</div>} />
        </Routes>
      </MemoryRouter>,
    );
    expect(await screen.findByDisplayValue('Specimen intake')).toBeInTheDocument();
    openBuilderMenu();
    fireEvent.click(await screen.findByText('Delete'));

    // Confirm dialog should now be visible
    expect(await screen.findByRole('alertdialog')).toBeInTheDocument();

    // Click the confirm/destructive action button
    const confirmBtn = screen.getByRole('button', { name: /delete/i });
    fireEvent.click(confirmBtn);

    await waitFor(() => expect(api.deleteForm).toHaveBeenCalledWith('form-1'));
    await waitFor(() => expect(screen.getByText('Forms list')).toBeInTheDocument());
  });

  it('Delete: reports which form went, on the list it lands on', async () => {
    vi.spyOn(api, 'getForm').mockResolvedValue(makeFormDef());
    vi.spyOn(api, 'deleteForm').mockResolvedValue(undefined);

    render(
      <MemoryRouter initialEntries={['/forms/form-1/builder']}>
        <Routes>
          <Route path="/forms/:id/builder" element={<FormBuilderPage />} />
          <Route path="/forms" element={<div>Forms list</div>} />
        </Routes>
      </MemoryRouter>,
    );
    expect(await screen.findByDisplayValue('Specimen intake')).toBeInTheDocument();
    openBuilderMenu();
    fireEvent.click(await screen.findByText('Delete'));
    expect(await screen.findByRole('alertdialog')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /delete/i }));

    await waitFor(() => expect(toast.success).toHaveBeenCalledWith('Deleted Specimen intake'));
  });

  it('Export: ⋯ → Export downloads the questionnaire with the sign-in token', async () => {
    vi.spyOn(api, 'getForm').mockResolvedValue(makeFormDef());
    const downloadSpy = vi.spyOn(api, 'downloadFormQuestionnaire').mockResolvedValue(undefined);

    render(
      <MemoryRouter initialEntries={['/forms/form-1/builder']}>
        <Routes><Route path="/forms/:id/builder" element={<FormBuilderPage />} /></Routes>
      </MemoryRouter>,
    );
    expect(await screen.findByDisplayValue('Specimen intake')).toBeInTheDocument();
    openBuilderMenu();
    fireEvent.click(await screen.findByText('Export'));
    await waitFor(() =>
      expect(downloadSpy).toHaveBeenCalledWith('form-1', 'Specimen intake'),
    );
  });

  it('Sections popover: opening the Sections dropdown shows a "Section name…" input; adding a section updates the Sections count', async () => {
    render(
      <MemoryRouter initialEntries={['/forms/new']}>
        <Routes><Route path="/forms/new" element={<FormBuilderPage />} /></Routes>
      </MemoryRouter>,
    );

    // The Sections trigger button is present showing 0 sections. The count is its own muted span.
    const sectionsTrigger = screen.getByRole('button', { name: /Sections \(0\)/ });
    expect(sectionsTrigger).toBeInTheDocument();

    // Open the Sections popover
    fireEvent.click(sectionsTrigger);

    // SectionsManager is now visible with its "Section name…" input
    const nameInput = await screen.findByPlaceholderText('Section name…');
    expect(nameInput).toBeInTheDocument();

    // Type a name and click Add
    fireEvent.change(nameInput, { target: { value: 'Demographics' } });
    fireEvent.click(screen.getByRole('button', { name: /^add$/i }));

    // Sections count in the trigger should now be 1
    await waitFor(() => {
      expect(screen.getByRole('button', { name: /Sections \(1\)/ })).toBeInTheDocument();
    });
  });

  it('a plain click opens the editor for that field', async () => {
    await renderBuilderWith(THREE);
    fireEvent.click(row('Bravo'));
    expect(await screen.findByRole('dialog')).toHaveTextContent('Bravo');
  });

  it('Ctrl-click then Shift-click selects a range, and neither opens the editor', async () => {
    await renderBuilderWith(THREE);
    fireEvent.click(row('Alpha'), { ctrlKey: true });
    fireEvent.click(row('Charlie'), { shiftKey: true });
    expect(screen.getByText('3 selected')).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('Ctrl-click adds a field and takes it out again', async () => {
    await renderBuilderWith(THREE);
    fireEvent.click(row('Alpha'), { ctrlKey: true });
    fireEvent.click(row('Bravo'), { ctrlKey: true });
    expect(screen.getByText('2 selected')).toBeInTheDocument();
    fireEvent.click(row('Bravo'), { ctrlKey: true });
    expect(screen.queryByText('2 selected')).toBeNull();
  });

  it('Toggle enabled switches the selection off together, as one undo step', async () => {
    await renderBuilderWith(THREE);
    fireEvent.click(row('Alpha'), { ctrlKey: true });
    fireEvent.click(row('Charlie'), { shiftKey: true });
    openSelectionMenu();
    fireEvent.click(screen.getByRole('menuitem', { name: 'Toggle enabled' }));
    expect(enabledRows()).toBe(0);
    fireEvent.keyDown(document.body, { key: 'z', ctrlKey: true });
    expect(enabledRows()).toBe(3);
  });

  it('Move to a section moves the whole selection', async () => {
    await renderBuilderWith(THREE, [{ id: 'vitals', label: 'Vitals', order: 0 }]);
    fireEvent.click(row('Alpha'), { ctrlKey: true });
    fireEvent.click(row('Charlie'), { shiftKey: true });
    openSelectionMenu();
    fireEvent.click(screen.getByRole('menuitem', { name: 'Move to Vitals' }));
    expect(screen.queryByText('No section')).toBeNull();
    // Each row's pill names the section by its label. The header and drop panel repeat it, so
    // count inside the rows.
    const cards = [...document.querySelectorAll<HTMLElement>('[data-sortable-card]')];
    expect(cards.filter((c) => within(c).queryByText('Vitals'))).toHaveLength(3);
  });

  it('Delete asks first, then removes the selection and keeps a locked field', async () => {
    await renderBuilderWith([field('a', 'Alpha', 0), field('b', 'Bravo', 1, { locked: true }), field('c', 'Charlie', 2)]);
    fireEvent.click(row('Alpha'), { ctrlKey: true });
    fireEvent.click(row('Charlie'), { shiftKey: true });
    openSelectionMenu();
    fireEvent.click(screen.getByRole('menuitem', { name: 'Delete' }));
    const confirm = await screen.findByRole('alertdialog');
    expect(confirm).toHaveTextContent('Delete 3 fields?');
    fireEvent.click(within(confirm).getByRole('button', { name: 'Delete' }));
    expect(await screen.findByText('1 fields (1 enabled)')).toBeInTheDocument();
    expect(row('Bravo')).toBeInTheDocument();
  });

  it('j and k move the anchor and Enter opens it', async () => {
    await renderBuilderWith(THREE);
    for (const key of ['j', 'j', 'j', 'k']) fireEvent.keyDown(document.body, { key });
    fireEvent.keyDown(document.body, { key: 'Enter' });
    expect(await screen.findByRole('dialog')).toHaveTextContent('Bravo');
  });

  it('Space switches the anchor off and d deletes it', async () => {
    await renderBuilderWith(THREE);
    fireEvent.keyDown(document.body, { key: 'j' });
    fireEvent.keyDown(document.body, { key: ' ' });
    expect(screen.getByText('3 fields (2 enabled)')).toBeInTheDocument();
    fireEvent.keyDown(document.body, { key: 'd' });
    expect(screen.getByText('2 fields (2 enabled)')).toBeInTheDocument();
  });

  it('Space leaves a locked anchor alone', async () => {
    await renderBuilderWith([field('a', 'Alpha', 0, { locked: true })]);
    fireEvent.keyDown(document.body, { key: 'j' });
    fireEvent.keyDown(document.body, { key: ' ' });
    expect(screen.getByText('1 fields (1 enabled)')).toBeInTheDocument();
  });

  it('Ctrl+A selects every row, Space and d act on all of them, and Escape clears', async () => {
    await renderBuilderWith(THREE);
    fireEvent.keyDown(document.body, { key: 'a', ctrlKey: true });
    expect(screen.getByText('3 selected')).toBeInTheDocument();
    fireEvent.keyDown(document.body, { key: ' ' });
    expect(enabledRows()).toBe(0);
    fireEvent.keyDown(document.body, { key: 'd' });
    const confirm = await screen.findByRole('alertdialog');
    expect(confirm).toHaveTextContent('Delete 3 fields?');
    fireEvent.click(within(confirm).getByRole('button', { name: 'Cancel' }));
    fireEvent.keyDown(document.body, { key: 'Escape' });
    expect(screen.queryByText('3 selected')).toBeNull();
  });

  it('Ctrl+D duplicates the anchor', async () => {
    await renderBuilderWith(THREE);
    fireEvent.keyDown(document.body, { key: 'j' });
    fireEvent.keyDown(document.body, { key: 'd', ctrlKey: true });
    expect(await screen.findByRole('dialog')).toHaveTextContent('Alpha (copy)');
  });

  it('Ctrl+F puts the cursor in the field search', async () => {
    await renderBuilderWith(THREE);
    fireEvent.keyDown(document.body, { key: 'f', ctrlKey: true });
    expect(document.activeElement).toBe(screen.getByRole('textbox', { name: 'Search fields' }));
  });

  it('opens the pack by itself on an empty form whose type has one, and adds it as one undo step', async () => {
    vi.mocked(api.loadStarterPack).mockResolvedValue(STARTER);
    await renderBuilderForm('Location', []);
    expect(await screen.findByRole('dialog', { name: 'Facility pack' })).toBeInTheDocument();
    openPackMenu('Add 2 fields');
    expect(await screen.findByRole('button', { name: 'Edit field Name' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Edit field Other name' })).toBeInTheDocument();
    fireEvent.keyDown(document.body, { key: 'z', ctrlKey: true });
    expect(screen.queryByRole('button', { name: 'Edit field Name' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Edit field Other name' })).toBeNull();
  });

  it('does not open by itself on a form that has fields, but Start from a pack opens it', async () => {
    vi.mocked(api.loadStarterPack).mockResolvedValue(STARTER);
    await renderBuilderForm('Location', [oneField('Location.status')]);
    openBuilderMenu();
    // The item appears only once the pack has arrived, so from here the chooser could have opened.
    const item = await screen.findByText('Start from a pack');
    expect(screen.queryByRole('dialog', { name: 'Facility pack' })).toBeNull();
    fireEvent.click(item);
    expect(await screen.findByRole('dialog', { name: 'Facility pack' })).toBeInTheDocument();
  });

  it('lists the pack entries the form lacks in the Library, and adds one', async () => {
    vi.mocked(api.loadStarterPack).mockResolvedValue(STARTER);
    await renderBuilderForm('Location', [oneField('Location.name')]);
    const group = (await screen.findByText('Left out of the pack')).closest('div')!.parentElement!;
    fireEvent.click(within(group).getByRole('button', { name: /Other name/ }));
    expect(await screen.findByRole('dialog')).toHaveTextContent('Other name');
  });

  it('never looks for a pack on a survey form', async () => {
    vi.mocked(api.loadStarterPack).mockClear();
    await renderBuilderForm('Questionnaire', []);
    expect(api.loadStarterPack).not.toHaveBeenCalled();
  });
});

it('shows capture configuration guidance without blocking publishing', async () => {
  vi.spyOn(api, 'getForm').mockResolvedValue(makeFormDef());
  vi.spyOn(api, 'listFormVersions').mockResolvedValue([]);
  render(<MemoryRouter initialEntries={['/forms/form-1/edit']}>
    <Routes><Route path="/forms/:id/edit" element={<FormBuilderPage />} /></Routes>
  </MemoryRouter>);
  expect(await screen.findByText(/not configured for submission/i)).toBeInTheDocument();
  openBuilderMenu();
  expect(screen.getByRole('menuitem', { name: /^Publish$/ })).not.toHaveAttribute('data-disabled');
});
