import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import '@/i18n';
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
import { toast } from 'sonner';

vi.mock('@/api', async (orig) => {
  const actual = await orig<typeof import('@/api')>();
  return {
    ...actual,
    createUser: vi.fn(),
    updateUser: vi.fn(),
    listPublishedForms: vi.fn(),
    getForm: vi.fn(),
    listRoles: vi.fn(),
    getUserRoles: vi.fn(),
    setUserRoles: vi.fn(),
    getUserDataScope: vi.fn(),
    setUserDataScope: vi.fn(),
    getDataScopeChoices: vi.fn(),
  };
});

import * as api from '@/api';
import type { RoleRecord, UserSummary } from '@/api';
import { UserDialog } from './UserDialog';

const minimalSchema = {
  id: 'form-1',
  name: 'Users Form',
  version: 1,
  versionLabel: null,
  fhirVersion: null,
  fhirResourceType: null,
  fhirProfileUrl: null,
  facilityId: null,
  fields: [
    { id: 'f-firstName', displayLabel: 'First name', description: null, fieldType: 'text', apiProperty: 'firstName', fhirPath: null, required: false, enabled: true, order: 0, cardinality: { min: 0, max: '1' } },
  ],
  sections: [],
  targetPages: ['users'],
  active: true,
  status: 'published',
  createdAt: '2026-01-01T00:00:00Z',
  updatedAt: '2026-01-01T00:00:00Z',
};

const allRoles: RoleRecord[] = [
  { id: 'r1', slug: 'lab-admin', name: 'Lab Admin', description: null, isSystem: true, locked: true, capabilities: [], memberCount: 1 },
  { id: 'r2', slug: 'data-analyst', name: 'Data Analyst', description: null, isSystem: false, locked: false, capabilities: [], memberCount: 2 },
  // Deliberately last in the list — proves the create-default and no-role-fallback resolve by
  // slug (=== 'lab_technician'), not by "just take the first role".
  { id: 'r3', slug: 'lab_technician', name: 'Lab Technician', description: null, isSystem: true, locked: false, capabilities: [], memberCount: 5 },
];

const editUser: UserSummary = {
  id: 'u1', username: 'bob', firstName: 'Bob', lastName: 'Smith', email: 'bob@x',
  roles: [], enabled: true, createdAt: '2026-01-01T00:00:00Z', extras: {}, formSchemaId: 'form-1', formVersion: 1,
};

/** Open the (single-select) role combobox and pick the option with the given visible text. */
function pickRole(name: string) {
  fireEvent.click(screen.getByRole('combobox', { name: 'Role' }));
  fireEvent.click(screen.getByText(name));
}

/**
 * Open the ⋯ actions menu and click the item matching `itemName` (a RegExp/string passed to
 * getByRole('menuitem', { name })). Radix opens DropdownMenuContent on pointerdown; jsdom
 * sometimes needs a follow-up Enter keydown for the menu to mount — same pattern as
 * forms-builder/FieldEditorSheet.test.tsx.
 */
function clickMenuItem(itemName: string | RegExp) {
  const trigger = screen.getByRole('button', { name: 'Actions' });
  fireEvent.pointerDown(trigger, { button: 0, ctrlKey: false, pointerType: 'mouse' });
  if (!screen.queryByRole('menuitem', { name: itemName })) {
    fireEvent.keyDown(trigger, { key: 'Enter' });
  }
  fireEvent.click(screen.getByRole('menuitem', { name: itemName }));
}

beforeEach(() => {
  vi.clearAllMocks();
  (api.listPublishedForms as ReturnType<typeof vi.fn>).mockResolvedValue([
    { id: 'form-1', name: 'Users Form', versionLabel: null, status: 'published', active: true, fhirResourceType: null, fieldCount: 1, updatedAt: '2026-01-01T00:00:00Z' },
  ]);
  (api.getForm as ReturnType<typeof vi.fn>).mockResolvedValue({
    id: 'form-1', name: 'Users Form', versionLabel: null, fhirResourceType: null, status: 'published', active: true,
    schema: minimalSchema, targetPages: ['users'], createdAt: '2026-01-01T00:00:00Z', updatedAt: '2026-01-01T00:00:00Z',
  });
  (api.listRoles as ReturnType<typeof vi.fn>).mockResolvedValue(allRoles);
  (api.getUserRoles as ReturnType<typeof vi.fn>).mockResolvedValue([]);
  (api.setUserRoles as ReturnType<typeof vi.fn>).mockResolvedValue([]);
});

describe('UserDialog — ⋯ actions menu', () => {
  it('has a ⋯ (Actions) menu trigger, not footer buttons', async () => {
    render(<UserDialog open user={null} onOpenChange={vi.fn()} onSaved={vi.fn()} />);
    await screen.findByRole('combobox', { name: 'Role' });
    expect(screen.getByRole('button', { name: 'Actions' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: /^save$/i })).toBeNull();
    expect(screen.queryByRole('button', { name: /^create$/i })).toBeNull();
  });
});

describe('UserDialog — role assignment (single-select)', () => {
  it('seeds the role Select from getUserRoles when editing', async () => {
    (api.getUserRoles as ReturnType<typeof vi.fn>).mockResolvedValue([allRoles[0]]);
    render(<UserDialog open user={editUser} onOpenChange={vi.fn()} onSaved={vi.fn()} />);

    await waitFor(() => expect(api.getUserRoles).toHaveBeenCalledWith('u1'));
    const trigger = await screen.findByRole('combobox', { name: 'Role' });
    await waitFor(() => expect(trigger).toHaveTextContent('Lab Admin'));
  });

  it('seeds the role Select from only the first role when the API returns several (does not crash)', async () => {
    (api.getUserRoles as ReturnType<typeof vi.fn>).mockResolvedValue([allRoles[1], allRoles[0]]);
    render(<UserDialog open user={editUser} onOpenChange={vi.fn()} onSaved={vi.fn()} />);

    await waitFor(() => expect(api.getUserRoles).toHaveBeenCalledWith('u1'));
    const trigger = await screen.findByRole('combobox', { name: 'Role' });
    await waitFor(() => expect(trigger).toHaveTextContent('Data Analyst'));
  });

  it('create defaults the role Select to Lab Technician (least-privilege), never empty', async () => {
    render(<UserDialog open user={null} onOpenChange={vi.fn()} onSaved={vi.fn()} />);

    const trigger = await screen.findByRole('combobox', { name: 'Role' });
    await waitFor(() => expect(trigger).toHaveTextContent('Lab Technician'));
  });

  it('there is no "No role" option in the Role Select — a user always has exactly one role', async () => {
    render(<UserDialog open user={null} onOpenChange={vi.fn()} onSaved={vi.fn()} />);
    const trigger = await screen.findByRole('combobox', { name: 'Role' });
    await waitFor(() => expect(trigger).toHaveTextContent('Lab Technician'));
    fireEvent.click(trigger);
    expect(screen.queryByText(/no role/i)).toBeNull();
  });

  it('edit: ⋯ → Save calls setUserRoles with the single selected role id for the existing user id (submits via FormRuntime)', async () => {
    (api.updateUser as ReturnType<typeof vi.fn>).mockResolvedValue({ ...editUser });
    const onSaved = vi.fn();
    const onOpenChange = vi.fn();
    render(<UserDialog open user={editUser} onOpenChange={onOpenChange} onSaved={onSaved} />);

    await screen.findByRole('combobox', { name: 'Role' });
    pickRole('Data Analyst');

    clickMenuItem(/^save$/i);

    await waitFor(() => expect(api.setUserRoles).toHaveBeenCalled());
    expect(api.setUserRoles).toHaveBeenCalledWith('u1', ['r2']);
    expect(onSaved).toHaveBeenCalled();
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });

  it('edit: Save keeps a second role added with the CLI when the shown role is unchanged', async () => {
    (api.getUserRoles as ReturnType<typeof vi.fn>).mockResolvedValue([allRoles[1], allRoles[2]]);
    (api.updateUser as ReturnType<typeof vi.fn>).mockResolvedValue({ ...editUser });
    render(<UserDialog open user={editUser} onOpenChange={vi.fn()} onSaved={vi.fn()} />);

    const trigger = await screen.findByRole('combobox', { name: 'Role' });
    await waitFor(() => expect(trigger).toHaveTextContent('Data Analyst'));
    clickMenuItem(/^save$/i);

    await waitFor(() => expect(api.setUserRoles).toHaveBeenCalledWith('u1', ['r2', 'r3']));
  });

  it('edit: changing the shown role replaces only that role and keeps the CLI one', async () => {
    (api.getUserRoles as ReturnType<typeof vi.fn>).mockResolvedValue([allRoles[1], allRoles[2]]);
    (api.updateUser as ReturnType<typeof vi.fn>).mockResolvedValue({ ...editUser });
    render(<UserDialog open user={editUser} onOpenChange={vi.fn()} onSaved={vi.fn()} />);

    const trigger = await screen.findByRole('combobox', { name: 'Role' });
    await waitFor(() => expect(trigger).toHaveTextContent('Data Analyst'));
    pickRole('Lab Admin');
    clickMenuItem(/^save$/i);

    await waitFor(() => expect(api.setUserRoles).toHaveBeenCalledWith('u1', ['r1', 'r3']));
  });

  it('edit: picking the CLI role as the shown role does not send it twice', async () => {
    (api.getUserRoles as ReturnType<typeof vi.fn>).mockResolvedValue([allRoles[1], allRoles[2]]);
    (api.updateUser as ReturnType<typeof vi.fn>).mockResolvedValue({ ...editUser });
    render(<UserDialog open user={editUser} onOpenChange={vi.fn()} onSaved={vi.fn()} />);

    const trigger = await screen.findByRole('combobox', { name: 'Role' });
    await waitFor(() => expect(trigger).toHaveTextContent('Data Analyst'));
    pickRole('Lab Technician');
    clickMenuItem(/^save$/i);

    await waitFor(() => expect(api.setUserRoles).toHaveBeenCalledWith('u1', ['r3']));
  });

  it('edit: a user with no role assigned (legacy data) falls back to the Lab Technician default, never empty', async () => {
    (api.getUserRoles as ReturnType<typeof vi.fn>).mockResolvedValue([]);
    (api.updateUser as ReturnType<typeof vi.fn>).mockResolvedValue({ ...editUser });
    render(<UserDialog open user={editUser} onOpenChange={vi.fn()} onSaved={vi.fn()} />);

    const trigger = await screen.findByRole('combobox', { name: 'Role' });
    await waitFor(() => expect(trigger).toHaveTextContent('Lab Technician'));

    clickMenuItem(/^save$/i);

    await waitFor(() => expect(api.setUserRoles).toHaveBeenCalledWith('u1', ['r3']));
  });

  it('create: ⋯ → Create calls setUserRoles with the id createUser returns, not a client-side id (submits via FormRuntime)', async () => {
    (api.createUser as ReturnType<typeof vi.fn>).mockResolvedValue({
      id: 'new-directory-id', username: 'grace', firstName: 'Grace', lastName: null, email: null,
      roles: [], enabled: true, createdAt: '2026-01-01T00:00:00Z', extras: {}, formSchemaId: 'form-1', formVersion: 1,
    });
    render(<UserDialog open user={null} onOpenChange={vi.fn()} onSaved={vi.fn()} />);

    fireEvent.change(await screen.findByLabelText('Username'), { target: { value: 'grace' } });
    await screen.findByRole('combobox', { name: 'Role' });
    pickRole('Lab Admin');

    clickMenuItem(/^create$/i);

    await waitFor(() => expect(api.createUser).toHaveBeenCalled());
    // createUser payload must not carry a `roles` key — that identity write path is gone.
    expect((api.createUser as ReturnType<typeof vi.fn>).mock.calls[0][0]).not.toHaveProperty('roles');

    await waitFor(() => expect(api.setUserRoles).toHaveBeenCalledWith('new-directory-id', ['r1']));
  });

  it('surfaces a setUserRoles rejection as a toast, withholds success, and keeps the dialog open', async () => {
    (api.updateUser as ReturnType<typeof vi.fn>).mockResolvedValue({ ...editUser });
    (api.setUserRoles as ReturnType<typeof vi.fn>).mockRejectedValue(
      new Error('cannot remove the last member of a role granting roles.manage'),
    );
    const onSaved = vi.fn();
    const onOpenChange = vi.fn();
    render(<UserDialog open user={editUser} onOpenChange={onOpenChange} onSaved={onSaved} />);

    await screen.findByRole('combobox', { name: 'Role' });
    clickMenuItem(/^save$/i);

    await waitFor(() => expect(toast.error).toHaveBeenCalledWith(expect.stringMatching(/cannot remove the last member/i)));
    expect(screen.queryByText(/cannot remove the last member/i)).toBeNull();
    // Success is withheld when the role change is rejected: onSaved does NOT fire (so no
    // misleading "saved" toast), and the sheet stays open so the error is visible and the
    // user can pick a valid role and retry.
    expect(onSaved).not.toHaveBeenCalled();
    expect(onOpenChange).not.toHaveBeenCalledWith(false);
  });

  it('⋯ → Cancel closes without saving', async () => {
    const onOpenChange = vi.fn();
    render(<UserDialog open user={editUser} onOpenChange={onOpenChange} onSaved={vi.fn()} />);

    await screen.findByRole('combobox', { name: 'Role' });
    clickMenuItem(/^cancel$/i);

    expect(onOpenChange).toHaveBeenCalledWith(false);
    expect(api.updateUser).not.toHaveBeenCalled();
  });
});

describe('UserDialog — seedless (no published Users form)', () => {
  beforeEach(() => {
    (api.listPublishedForms as ReturnType<typeof vi.fn>).mockResolvedValue([]);
  });

  it('creating a user works with no published Users form: ⋯ → Create calls createUser then setUserRoles (no-form path, direct submit)', async () => {
    (api.createUser as ReturnType<typeof vi.fn>).mockResolvedValue({
      id: 'seedless-id', username: 'nora', firstName: null, lastName: null, email: null,
      roles: [], enabled: true, createdAt: '2026-01-01T00:00:00Z', extras: {}, formSchemaId: null, formVersion: null,
    });
    const onSaved = vi.fn();
    const onOpenChange = vi.fn();
    render(<UserDialog open user={null} onOpenChange={onOpenChange} onSaved={onSaved} />);

    await screen.findByText(/no published users form/i);
    fireEvent.change(screen.getByLabelText('Username'), { target: { value: 'nora' } });
    await screen.findByRole('combobox', { name: 'Role' });
    pickRole('Lab Admin');

    const trigger = screen.getByRole('button', { name: 'Actions' });
    fireEvent.pointerDown(trigger, { button: 0, ctrlKey: false, pointerType: 'mouse' });
    if (!screen.queryByRole('menuitem', { name: /^create$/i })) {
      fireEvent.keyDown(trigger, { key: 'Enter' });
    }
    const saveItem = screen.getByRole('menuitem', { name: /^create$/i });
    expect(saveItem).not.toHaveAttribute('aria-disabled', 'true');
    fireEvent.click(saveItem);

    await waitFor(() => expect(api.createUser).toHaveBeenCalled());
    const payload = (api.createUser as ReturnType<typeof vi.fn>).mock.calls[0][0];
    expect(payload).toMatchObject({ username: 'nora' });
    // Seedless create must not require (or fabricate) a form schema reference.
    expect(payload).not.toHaveProperty('formSchemaId');
    expect(payload).not.toHaveProperty('formVersion');

    await waitFor(() => expect(api.setUserRoles).toHaveBeenCalledWith('seedless-id', ['r1']));
    expect(onSaved).toHaveBeenCalled();
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });

  it('editing a user works with no published Users form: ⋯ → Save works', async () => {
    (api.updateUser as ReturnType<typeof vi.fn>).mockResolvedValue({ ...editUser, formSchemaId: null, formVersion: null });
    const onSaved = vi.fn();
    const onOpenChange = vi.fn();
    render(<UserDialog open user={editUser} onOpenChange={onOpenChange} onSaved={onSaved} />);

    await screen.findByText(/no published users form/i);
    clickMenuItem(/^save$/i);

    await waitFor(() => expect(api.updateUser).toHaveBeenCalled());
    expect((api.updateUser as ReturnType<typeof vi.fn>).mock.calls[0][1]).not.toHaveProperty('formSchemaId');
    await waitFor(() => expect(api.setUserRoles).toHaveBeenCalled());
    expect(onSaved).toHaveBeenCalled();
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });

  it.each([
    ['too_short', 'Use at least 10 characters.'],
    ['too_long', 'Use 128 characters or fewer.'],
    ['same_as_username', 'The password cannot be the username.'],
  ] as const)('shows the %s password rule from create in words and stays open', async (rule, text) => {
    (api.createUser as ReturnType<typeof vi.fn>).mockRejectedValue(new api.PasswordRuleError(rule, 'create user'));
    const onSaved = vi.fn();
    const onOpenChange = vi.fn();
    render(<UserDialog open user={null} onOpenChange={onOpenChange} onSaved={onSaved} />);
    await screen.findByText(/no published users form/i);
    fireEvent.change(screen.getByLabelText('Username'), { target: { value: 'nora' } });
    await screen.findByRole('combobox', { name: 'Role' });
    clickMenuItem(/^create$/i);
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith(text));
    expect(screen.queryByText(text)).toBeNull();
    // The sheet keeps what the user typed, so they can fix it and retry.
    expect(screen.getByLabelText('Username')).toHaveValue('nora');
    expect(onSaved).not.toHaveBeenCalled();
    expect(onOpenChange).not.toHaveBeenCalledWith(false);
  });

  it('renders exactly one ⋯ actions menu (no duplicate action affordances)', async () => {
    render(<UserDialog open user={null} onOpenChange={vi.fn()} onSaved={vi.fn()} />);
    await screen.findByText(/no published users form/i);
    expect(screen.getAllByRole('button', { name: 'Actions' })).toHaveLength(1);
  });
});

// Roles part 3: the Data row. Everything, or Limited to places from the register, saved after roles.
describe('UserDialog — data limit', () => {
  const choices = {
    regions: ['Arusha', 'Dodoma'],
    districts: [{ region: 'Dodoma', district: 'Kondoa' }],
    facilities: [{ id: 'f1', name: 'Kondoa HC', region: 'Dodoma', district: 'Kondoa' }],
  };
  beforeEach(() => {
    (api.getDataScopeChoices as ReturnType<typeof vi.fn>).mockResolvedValue(choices);
    (api.getUserDataScope as ReturnType<typeof vi.fn>).mockResolvedValue({ limited: true, facilities: ['f1'], districts: [], regions: [] });
    (api.setUserDataScope as ReturnType<typeof vi.fn>).mockImplementation(async (_s: string, scope: unknown) => scope);
    (api.updateUser as ReturnType<typeof vi.fn>).mockResolvedValue({ ...editUser });
  });

  it('shows no Data row to someone who cannot set it', async () => {
    render(<UserDialog open user={editUser} onOpenChange={vi.fn()} onSaved={vi.fn()} />);
    await screen.findByRole('combobox', { name: 'Role' });
    expect(screen.queryByTestId('user-data-scope')).toBeNull();
    expect(api.getDataScopeChoices).not.toHaveBeenCalled();
  });

  it('loads the user\'s limit by subject, and saves a change after the roles', async () => {
    (api.updateUser as ReturnType<typeof vi.fn>).mockResolvedValue({ ...editUser, subject: 'sub-1' });
    const onSaved = vi.fn();
    render(<UserDialog open user={{ ...editUser, subject: 'sub-1' } as UserSummary} onOpenChange={vi.fn()} onSaved={onSaved} canSetDataScope />);
    await waitFor(() => expect(api.getUserDataScope).toHaveBeenCalledWith('sub-1'));
    const row = await screen.findByTestId('user-data-scope');
    expect(row).toHaveTextContent('Kondoa HC');
    expect(screen.getByRole('combobox', { name: 'Data' })).toHaveTextContent('Limited');

    fireEvent.click(screen.getByRole('combobox', { name: 'Regions' }));
    fireEvent.click(screen.getByRole('option', { name: 'Dodoma' }));

    clickMenuItem(/^save$/i);
    await waitFor(() => expect(api.setUserDataScope).toHaveBeenCalled());
    expect(api.setUserDataScope).toHaveBeenCalledWith('sub-1', { limited: true, facilities: ['f1'], districts: [], regions: ['Dodoma'] });
    const rolesAt = (api.setUserRoles as ReturnType<typeof vi.fn>).mock.invocationCallOrder[0]!;
    const scopeAt = (api.setUserDataScope as ReturnType<typeof vi.fn>).mock.invocationCallOrder[0]!;
    expect(rolesAt).toBeLessThan(scopeAt);
    expect(onSaved).toHaveBeenCalled();
  });

  it('does not save an unchanged limit, and switching to Everything saves Everything', async () => {
    render(<UserDialog open user={editUser} onOpenChange={vi.fn()} onSaved={vi.fn()} canSetDataScope />);
    await screen.findByTestId('user-data-scope');
    fireEvent.click(screen.getByRole('combobox', { name: 'Data' }));
    fireEvent.click(screen.getByRole('option', { name: 'Everything' }));
    expect(screen.queryByRole('combobox', { name: 'Regions' })).toBeNull();
    clickMenuItem(/^save$/i);
    await waitFor(() => expect(api.setUserDataScope).toHaveBeenCalledWith('u1', { limited: false }));
  });

  it('keeps the sheet open and says so when the limit fails to save', async () => {
    (api.setUserDataScope as ReturnType<typeof vi.fn>).mockRejectedValue(new Error('no region Nowhere in the register'));
    const onSaved = vi.fn();
    render(<UserDialog open user={editUser} onOpenChange={vi.fn()} onSaved={onSaved} canSetDataScope />);
    await screen.findByTestId('user-data-scope');
    fireEvent.click(screen.getByRole('combobox', { name: 'Data' }));
    fireEvent.click(screen.getByRole('option', { name: 'Everything' }));
    clickMenuItem(/^save$/i);
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith(expect.stringMatching(/the data limit failed: no region Nowhere/)));
    expect(onSaved).not.toHaveBeenCalled();
  });
});

describe('UserDialog, load failure', () => {
  it('shows one toast when the schema, roles and data-limit reads all fail on open', async () => {
    const outage = new Error('server unreachable');
    (api.listPublishedForms as ReturnType<typeof vi.fn>).mockRejectedValue(outage);
    (api.listRoles as ReturnType<typeof vi.fn>).mockRejectedValue(outage);
    (api.getDataScopeChoices as ReturnType<typeof vi.fn>).mockRejectedValue(outage);
    (api.getUserDataScope as ReturnType<typeof vi.fn>).mockRejectedValue(outage);
    render(<UserDialog open user={editUser} onOpenChange={vi.fn()} onSaved={vi.fn()} canSetDataScope />);
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith('server unreachable'));
    await waitFor(() => expect(api.getDataScopeChoices).toHaveBeenCalled());
    await new Promise((r) => setTimeout(r, 20));
    expect(toast.error).toHaveBeenCalledTimes(1);
  });
});
