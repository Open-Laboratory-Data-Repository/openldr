import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import '@/i18n';
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
import { toast } from 'sonner';

vi.mock('@/api', async (orig) => {
  const actual = await orig<typeof import('@/api')>();
  return {
    ...actual,
    listUserDirectory: vi.fn(),
    setUserStatus: vi.fn(),
    createUser: vi.fn(),
    updateUser: vi.fn(),
    resetUserPassword: vi.fn(),
    sendUserResetEmail: vi.fn(),
    forceUserLogout: vi.fn(),
    listPublishedForms: vi.fn(),
    getForm: vi.fn(),
    listRoles: vi.fn(),
    getUserRoles: vi.fn(),
    setUserRoles: vi.fn(),
    listAccessKeys: vi.fn(),
  };
});
const providerState = vi.hoisted(() => ({ identityAdmin: true, syncClientAdmin: true, passwordResetEmail: undefined as boolean | undefined }));
// Capabilities the signed-in user lacks. Empty means every capability is held.
const missingCaps = vi.hoisted(() => new Set<string>());
vi.mock('@/auth/AuthProvider', () => ({
  useAuth: () => ({ authCapabilities: providerState, user: { id: 'me', username: 'me', displayName: null, roles: ['lab_admin'] }, loading: false, hasCapability: (c: string) => !missingCaps.has(c) }),
}));

import { listUserDirectory, setUserStatus, createUser, updateUser, sendUserResetEmail, listPublishedForms, getForm, listRoles, getUserRoles, setUserRoles, listAccessKeys, type UserSummary } from '@/api';
import { Users } from './Users';

// Minimal published form + schema for UserDialog tests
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
    { id: 'f-phone', displayLabel: 'Phone', description: null, fieldType: 'text', apiProperty: 'phone', fhirPath: null, required: false, enabled: true, order: 1, cardinality: { min: 0, max: '1' } },
  ],
  sections: [],
  targetPages: ['users'],
  active: true,
  status: 'published',
  createdAt: '2026-01-01T00:00:00Z',
  updatedAt: '2026-01-01T00:00:00Z',
};

const rows: UserSummary[] = [
  { id: 'me', username: 'me', firstName: 'Me', lastName: null, email: 'me@x', roles: ['lab_admin'], enabled: true, createdAt: '2026-01-01T00:00:00Z', extras: {}, formSchemaId: null, formVersion: null },
  { id: 'u2', username: 'bob', firstName: 'Bob', lastName: 'Smith', email: 'bob@x', roles: ['lab_technician'], enabled: true, createdAt: '2026-01-02T00:00:00Z', extras: {}, formSchemaId: null, formVersion: null },
  { id: 'u3', username: 'old', firstName: 'Old', lastName: null, email: 'old@x', roles: [], enabled: false, createdAt: '2026-01-03T00:00:00Z', extras: {}, formSchemaId: null, formVersion: null },
  { id: 'u4', username: 'ada', firstName: 'Ada', lastName: 'L', email: 'ada@x', roles: ['lab_technician'], enabled: true, createdAt: '2026-01-04T00:00:00Z', extras: { phone: '555-1234' }, formSchemaId: 'form-1', formVersion: 1 },
];

beforeEach(() => {
  vi.clearAllMocks(); providerState.identityAdmin = true; providerState.passwordResetEmail = undefined; missingCaps.clear();
  vi.mocked(listAccessKeys).mockResolvedValue([]);
  (listUserDirectory as ReturnType<typeof vi.fn>).mockImplementation(async ({ enabled }) => ({ rows: rows.filter((u) => enabled === undefined || u.enabled === enabled), total: null, hasMore: false }));
  (listPublishedForms as ReturnType<typeof vi.fn>).mockResolvedValue([
    { id: 'form-1', name: 'Users Form', versionLabel: null, status: 'published', active: true, fhirResourceType: null, fieldCount: 2, updatedAt: '2026-01-01T00:00:00Z' },
  ]);
  (getForm as ReturnType<typeof vi.fn>).mockResolvedValue({
    id: 'form-1', name: 'Users Form', versionLabel: null, fhirResourceType: null, status: 'published', active: true,
    schema: minimalSchema, targetPages: ['users'], createdAt: '2026-01-01T00:00:00Z', updatedAt: '2026-01-01T00:00:00Z',
  });
  (createUser as ReturnType<typeof vi.fn>).mockResolvedValue({
    id: 'u5', username: 'grace', firstName: 'Grace', lastName: 'Hopper', email: 'grace@test.local',
    roles: ['data_analyst'], enabled: true, createdAt: '2026-01-05T00:00:00Z', extras: {}, formSchemaId: 'form-1', formVersion: 1,
  });
  (listRoles as ReturnType<typeof vi.fn>).mockResolvedValue([]);
  (getUserRoles as ReturnType<typeof vi.fn>).mockResolvedValue([]);
});

function openDropdown(trigger: HTMLElement) {
  fireEvent.pointerDown(trigger, { button: 0, ctrlKey: false, pointerType: 'mouse' });
  if (!document.querySelector('[role="menu"]')) {
    fireEvent.keyDown(trigger, { key: 'Enter' });
  }
}

describe('Users page', () => {
  it('lists active users by default (disabled hidden)', async () => {
    render(<MemoryRouter><Users /></MemoryRouter>);
    // 'me' now appears in the AppShell sidebar footer too; scope to a table row.
    await waitFor(() => expect(screen.getAllByText('me').find(el => el.closest('tr'))).toBeTruthy());
    expect(screen.getAllByText('bob').find(el => el.closest('tr'))).toBeTruthy();
    expect(screen.queryByText('old')).toBeNull(); // default active-only filter hides disabled
  });

  // T2 (computer-use run 2026-12-11): at 390 px the table showed only "ST" of STATUS. Full name and
  // email give way below the sm breakpoint, as Connectors does, so Status and the dots fit.
  it('hides Full name and Email below the sm breakpoint', async () => {
    render(<MemoryRouter><Users /></MemoryRouter>);
    await waitFor(() => expect(screen.getByText('bob')).toBeTruthy());
    for (const name of ['Full name', 'Email']) {
      expect(screen.getByRole('columnheader', { name }).className).toMatch(/(^|\s)hidden(\s|$).*sm:table-cell|sm:table-cell.*(^|\s)hidden(\s|$)/);
    }
    expect(screen.getByText('Bob Smith').closest('td')!.className).toMatch(/(^|\s)hidden(\s|$)/);
    expect(screen.getByRole('columnheader', { name: 'Status' }).className).not.toMatch(/(^|\s)hidden(\s|$)/);
  });

  it('renders full name from firstName + lastName', async () => {
    render(<MemoryRouter><Users /></MemoryRouter>);
    await waitFor(() => expect(screen.getByText('bob')).toBeTruthy());
    // bob has firstName='Bob', lastName='Smith' → full name cell
    expect(screen.getByText('Bob Smith')).toBeTruthy();
  });

  it('disables another user behind a confirm dialog', async () => {
    (setUserStatus as ReturnType<typeof vi.fn>).mockResolvedValue({ ...rows[1], enabled: false });
    render(<MemoryRouter><Users /></MemoryRouter>);
    await waitFor(() => expect(screen.getByText('bob')).toBeTruthy());

    const bobRow = screen.getByText('bob').closest('tr')!;
    const trigger = within(bobRow).getByLabelText(/actions for bob/i);
    openDropdown(trigger);

    const disableItem = await screen.findByText('Disable');
    fireEvent.click(disableItem);

    // ConfirmDialog appears — click the confirm button (role=button name=Disable)
    const confirmBtn = await screen.findByRole('button', { name: 'Disable' });
    fireEvent.click(confirmBtn);

    await waitFor(() => expect(setUserStatus).toHaveBeenCalledWith('u2', false));
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith('Disabled bob'));
  });

  it('shows a failed disable as a toast, not a box in the page', async () => {
    (setUserStatus as ReturnType<typeof vi.fn>).mockRejectedValue(new Error('cannot disable the last admin'));
    render(<MemoryRouter><Users /></MemoryRouter>);
    await waitFor(() => expect(screen.getByText('bob')).toBeTruthy());
    openDropdown(within(screen.getByText('bob').closest('tr')!).getByLabelText(/actions for bob/i));
    fireEvent.click(await screen.findByText('Disable'));
    fireEvent.click(await screen.findByRole('button', { name: 'Disable' }));
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith('Action failed: cannot disable the last admin'));
    expect(screen.queryByText('Action failed: cannot disable the last admin')).toBeNull();
  });

  it('blocks disabling your own account (menu item is disabled)', async () => {
    render(<MemoryRouter><Users /></MemoryRouter>);
    // 'me' now appears twice: once in the AppShell header (username indicator) and once in the
    // table row. Use getAllByText and pick the one inside a <tr>.
    await waitFor(() => expect(screen.getAllByText('me').length).toBeGreaterThan(0));

    const meCell = screen.getAllByText('me').find(el => el.closest('tr'))!;
    const meRow = meCell.closest('tr')!;
    const trigger = within(meRow).getByLabelText(/actions for me/i);
    openDropdown(trigger);

    const item = (await screen.findByText(/disable/i)).closest('[role="menuitem"]') as HTMLElement;
    expect(item.getAttribute('aria-disabled')).toBe('true');
  });

  it('send reset email calls sendUserResetEmail', async () => {
    (sendUserResetEmail as ReturnType<typeof vi.fn>).mockResolvedValue(undefined);
    render(<MemoryRouter><Users /></MemoryRouter>);
    await waitFor(() => expect(screen.getByText('ada')).toBeTruthy());

    const adaRow = screen.getByText('ada').closest('tr')!;
    const trigger = within(adaRow).getByLabelText(/actions for ada/i);
    openDropdown(trigger);

    const sendEmailItem = await screen.findByText(/send reset email/i);
    fireEvent.click(sendEmailItem);

    await waitFor(() => expect(sendUserResetEmail).toHaveBeenCalledWith('u4'));
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith('Reset email sent to ada'));
  });

  it('edit dialog does not send roles on the identity payload (role assignment is a separate call)', async () => {
    render(<MemoryRouter><Users /></MemoryRouter>);
    await waitFor(() => expect(screen.getByText('bob')).toBeTruthy());

    (updateUser as ReturnType<typeof vi.fn>).mockResolvedValue({ ...rows[1] });

    const bobRow = screen.getByText('bob').closest('tr')!;
    const trigger = within(bobRow).getByLabelText(/actions for bob/i);
    openDropdown(trigger);
    const editItem = await screen.findByText(/^edit$/i);
    fireEvent.click(editItem);

    // UserDialog's Save lives in its own ⋯ (Actions) menu, not a footer button.
    const dialogActionsTrigger = await screen.findByRole('button', { name: 'Actions' });
    openDropdown(dialogActionsTrigger);
    fireEvent.click(screen.getByRole('menuitem', { name: /^save$/i }));

    await waitFor(() => expect(updateUser).toHaveBeenCalled());
    const updateCall = (updateUser as ReturnType<typeof vi.fn>).mock.calls[0][1] as Record<string, unknown>;
    expect(updateCall).not.toHaveProperty('roles');
  });

  it('opens "New user" from the toolbar dropdown, fills username, and calls createUser with CORE + extras split', async () => {
    render(<MemoryRouter><Users /></MemoryRouter>);
    // 'me' appears in sidebar footer + header + table row; scope to table row.
    await waitFor(() => expect(screen.getAllByText('me').find(el => el.closest('tr'))).toBeTruthy());

    // Open the toolbar "User actions" dropdown
    const toolbarTrigger = screen.getByLabelText('User actions');
    openDropdown(toolbarTrigger);

    const newUserItem = await screen.findByText('New user');
    fireEvent.click(newUserItem);

    // Wait for the schema to load and dialog to show fixed fields
    const usernameInput = await screen.findByLabelText('Username');
    fireEvent.change(usernameInput, { target: { value: 'grace' } });

    // FormRuntime renders the firstName CORE field
    const firstNameInput = await screen.findByLabelText('First name');
    fireEvent.change(firstNameInput, { target: { value: 'Grace' } });

    // FormRuntime renders the phone extras field
    const phoneInput = await screen.findByLabelText('Phone');
    fireEvent.change(phoneInput, { target: { value: '555-9999' } });

    // Submit via UserDialog's ⋯ (Actions) menu — Create lives there, not in a footer button.
    const dialogActionsTrigger = screen.getByRole('button', { name: 'Actions' });
    openDropdown(dialogActionsTrigger);
    fireEvent.click(screen.getByRole('menuitem', { name: /^create$/i }));

    await waitFor(() =>
      expect(createUser).toHaveBeenCalledWith(expect.objectContaining({
        username: 'grace',
        firstName: 'Grace',
        extras: expect.objectContaining({ phone: expect.objectContaining({ value: '555-9999' }) }),
        formSchemaId: 'form-1',
      })),
    );
  });
});

it('requests later provider pages and resets paging when search changes', async () => {
  vi.mocked(listUserDirectory).mockImplementation(async ({ offset = 0 } = {}) => ({ rows: [{ ...rows[0], id: String(offset), username: `user${offset}` }], offset, limit: 25, total: null, hasMore: true }));
  render(<MemoryRouter><Users /></MemoryRouter>);
  await screen.findByText('user0');
  for (let i = 1; i <= 4; i++) {
    fireEvent.click(screen.getByRole('button', { name: 'Next page' }));
    await screen.findByText(`user${i * 25}`);
  }
  expect(listUserDirectory).toHaveBeenLastCalledWith({ offset: 100, limit: 25, search: '', enabled: true });
  fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'Ada' } });
  await waitFor(() => expect(listUserDirectory).toHaveBeenLastCalledWith({ offset: 0, limit: 25, search: 'Ada', enabled: true }));
});

it('applies status globally and returns to the first page', async () => {
  render(<MemoryRouter><Users /></MemoryRouter>);
  await screen.findByText('bob');
  const status = screen.getByRole('combobox', { name: 'Status' });
  fireEvent.keyDown(status, { key: 'Enter' });
  fireEvent.click(await screen.findByRole('option', { name: 'All statuses' }));
  await waitFor(() => expect(listUserDirectory).toHaveBeenLastCalledWith({ offset: 0, limit: 25, search: '', enabled: undefined }));
  await screen.findByText('old');
});
it('ignores stale search responses', async () => {
  let resolveOld!: (value: any) => void;
  vi.mocked(listUserDirectory).mockImplementationOnce(() => new Promise((resolve) => { resolveOld = resolve; }));
  vi.mocked(listUserDirectory).mockResolvedValue({ rows: [{ ...rows[0], username: 'new-result' }], offset: 0, limit: 25, total: null, hasMore: false });
  render(<MemoryRouter><Users /></MemoryRouter>);
  fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'new' } });
  await screen.findByText('new-result');
  resolveOld({ rows: [{ ...rows[0], username: 'old-result' }], hasMore: true });
  await waitFor(() => expect(screen.queryByText('old-result')).toBeNull());
  expect(screen.getByRole('button', { name: 'Next page' }).hasAttribute('disabled')).toBe(true);
});

describe('Send reset email', () => {
  async function openBobActions() {
    render(<MemoryRouter><Users /></MemoryRouter>);
    await screen.findByText('bob');
    openDropdown(screen.getByLabelText('Actions for bob'));
    await screen.findByRole('menuitem', { name: 'Reset password' });
  }

  it('is hidden when the server says the reset email is off', async () => {
    providerState.passwordResetEmail = false;
    await openBobActions();
    expect(screen.queryByRole('menuitem', { name: 'Send reset email' })).toBeNull();
    // The other account actions stay.
    expect(screen.getByRole('menuitem', { name: 'Reset password' })).toBeTruthy();
    expect(screen.getByRole('menuitem', { name: 'Force sign-out' })).toBeTruthy();
  });

  it('still shows when the flag is undefined, as an older server sends it', async () => {
    providerState.passwordResetEmail = undefined;
    await openBobActions();
    expect(screen.getByRole('menuitem', { name: 'Send reset email' })).toBeTruthy();
  });

  it('shows when the flag is true', async () => {
    providerState.passwordResetEmail = true;
    await openBobActions();
    expect(screen.getByRole('menuitem', { name: 'Send reset email' })).toBeTruthy();
  });
});

describe('Access keys row action', () => {
  it('opens the access keys sheet for that user', async () => {
    render(<MemoryRouter><Users /></MemoryRouter>);
    await screen.findByText('bob');
    openDropdown(screen.getByLabelText('Actions for bob'));
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Access keys' }));
    expect(await screen.findByText('Access keys for bob')).toBeTruthy();
    await waitFor(() => expect(listAccessKeys).toHaveBeenCalledWith('u2'));
    // The sheet's own clicks do not reach the row's click-to-edit handler.
    expect(screen.queryByText('Edit user')).toBeNull();
  });

  it('hides the row action without users.manage', async () => {
    missingCaps.add('users.manage');
    render(<MemoryRouter><Users /></MemoryRouter>);
    await screen.findByText('bob');
    openDropdown(screen.getByLabelText('Actions for bob'));
    await screen.findByRole('menuitem', { name: 'Edit' });
    expect(screen.queryByRole('menuitem', { name: 'Access keys' })).toBeNull();
  });
});

describe('local-only administration', () => {
  it('keeps roles and access controls without provider writes', async () => {
    providerState.identityAdmin = false;
    vi.mocked(listUserDirectory).mockResolvedValue({ rows: [{ ...rows[1], id: 'local-bob', subject: 'provider-bob' }], offset: 0, limit: 25, total: null, hasMore: false });
    render(<MemoryRouter><Users /></MemoryRouter>);
    await screen.findByText('bob');
    expect(screen.getByText(/identity provider administrator/i)).toBeTruthy();
    openDropdown(screen.getByLabelText('User actions'));
    expect(screen.queryByRole('menuitem', { name: 'New user' })).toBeNull();
    fireEvent.keyDown(screen.getByRole('menu'), { key: 'Escape' });
    openDropdown(screen.getByLabelText('Actions for bob'));
    expect(screen.queryByRole('menuitem', { name: 'Reset password' })).toBeNull();
    expect(screen.getByRole('menuitem', { name: 'Disable' })).toBeTruthy();
    fireEvent.click(screen.getByRole('menuitem', { name: 'Edit role' }));
    await waitFor(() => expect(getUserRoles).toHaveBeenCalledWith('provider-bob'));
    openDropdown(screen.getByRole('button', { name: 'Actions' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Save' }));
    await waitFor(() => expect(setUserRoles).toHaveBeenCalledWith('provider-bob', []));
    expect(updateUser).not.toHaveBeenCalled();
    expect(listPublishedForms).not.toHaveBeenCalled();
  });
});

it('shows a failed list load as one toast and the could-not-load text, and does not toast it again on a new search', async () => {
  vi.mocked(listUserDirectory).mockRejectedValue(new Error('list users failed: insufficient capability'));
  render(<MemoryRouter><Users /></MemoryRouter>);
  expect(await screen.findByText('Could not load this list. Reload the page to try again.')).toBeTruthy();
  expect(screen.queryByText('No users match.')).toBeNull();
  expect(toast.error).toHaveBeenCalledTimes(1);
  expect(toast.error).toHaveBeenCalledWith('list users failed: insufficient capability');

  fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'Ada' } });
  await waitFor(() => expect(listUserDirectory).toHaveBeenLastCalledWith(expect.objectContaining({ search: 'Ada' })));
  expect(await screen.findByText('Could not load this list. Reload the page to try again.')).toBeTruthy();
  expect(toast.error).toHaveBeenCalledTimes(1);
});
