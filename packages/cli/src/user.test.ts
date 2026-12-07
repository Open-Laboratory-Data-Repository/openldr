import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  appCtx: {
    users: {
      list: vi.fn(),
      get: vi.fn(),
      create: vi.fn(),
      setRoles: vi.fn(),
      setStatus: vi.fn(),
    },
    auth: { directory: { create: vi.fn(), get: vi.fn(), update: vi.fn() } },
    roles: {
      getBySlug: vi.fn(),
      assignRole: vi.fn(),
      rolesForUser: vi.fn(),
      setUserRoles: vi.fn(),
    },
    close: vi.fn(),
  },
  createAppContext: vi.fn(),
  recordAuditEvent: vi.fn(),
  listUserDirectory: vi.fn(),
}));

vi.mock('@openldr/config', async (importOriginal) => ({
  ...await importOriginal<typeof import('@openldr/config')>(),
  loadConfig: vi.fn(() => ({ config: true })),
}));

vi.mock('../../bootstrap/src/record-audit', () => ({ recordAuditEvent: mocks.recordAuditEvent }));

// The local-account actions run for real, wrapped so a test can see whether they were called.
// Their audit writes land in mocks.recordAuditEvent through the record-audit mock above.
vi.mock('@openldr/bootstrap', async () => {
  const local = await import('../../bootstrap/src/local-accounts');
  return {
    ...await import('../../bootstrap/src/account-status'),
    ...await import('../../bootstrap/src/access-keys'),
    ...local,
    ...await import('../../bootstrap/src/directory-accounts'),
    ...await import('../../bootstrap/src/user-roles'),
    createLocalAccount: vi.fn(local.createLocalAccount),
    resetLocalPassword: vi.fn(local.resetLocalPassword),
    endLocalSessions: vi.fn(local.endLocalSessions),
    createAppContext: mocks.createAppContext,
    recordAuditEvent: mocks.recordAuditEvent,
    listUserDirectory: mocks.listUserDirectory,
  };
});

import { createLocalAccount, resetLocalPassword, endLocalSessions, createAccessKey, hashAccessKey } from '@openldr/bootstrap';
import { createAccessKeyStore } from '@openldr/db';
import { accountFixture } from '../../bootstrap/src/account-status.test-support';
import { makeMigratedDb } from '../../db/src/migrations/internal/test-helpers';

import {
  runUserDirectoryList, runUserCreate, runUserSetRole, runUserSetStatus, runUserResetPassword, runUserEndSessions,
  runUserKeyList, runUserKeyCreate, runUserKeyRevoke, runUserShow, runUsersList,
} from './user';
import { createRoleStore } from '@openldr/db';
import { createUserStore } from '../../users/src/store';

function localCtx() {
  return {
    localSignIn: { setupRequired: vi.fn().mockResolvedValue(false) },
    auth: {
      directory: {
        create: vi.fn(async (input: { username: string; password?: string }) => ({
          id: 'u-new', username: input.username, email: null, firstName: null, lastName: null, enabled: true, roles: [], createdAt: null,
        })),
      },
      resetPassword: vi.fn().mockResolvedValue(undefined),
      forceLogout: vi.fn().mockResolvedValue(undefined),
    },
    users: {
      getByUsername: vi.fn(async (username: string) => (username === 'bob' ? { id: 'u1', username: 'bob' } : undefined)),
      create: vi.fn(),
    },
    roles: {
      getBySlug: vi.fn(async (slug: string) => (slug === 'lab_technician' ? { id: 'role-tech', slug } : null)),
    },
    audit: {},
    logger: {},
    close: vi.fn(),
  };
}

/** The error the identity adapter throws when it has no admin access (OIDC, or Keycloak with no admin client). */
function identityAdminMissing(): Error {
  const e = new Error('identity provider admin client is not configured');
  e.name = 'IdentityAdminNotConfiguredError';
  return e;
}

function occurrences(haystack: string, needle: string): number {
  return haystack.split(needle).length - 1;
}

describe('user commands under local sign-in', () => {
  let out: string;
  let err: string;
  let ctx: ReturnType<typeof localCtx>;

  beforeEach(() => {
    vi.clearAllMocks();
    out = '';
    err = '';
    vi.spyOn(process.stdout, 'write').mockImplementation((chunk) => { out += String(chunk); return true; });
    vi.spyOn(process.stderr, 'write').mockImplementation((chunk) => { err += String(chunk); return true; });
    ctx = localCtx();
    mocks.createAppContext.mockResolvedValue(ctx);
  });

  afterEach(() => { vi.restoreAllMocks(); });

  it('reset-password refuses without --force and changes nothing', async () => {
    const code = await runUserResetPassword('bob', { json: false, force: false });

    expect(code).toBe(1);
    expect(err).toContain('sessions');
    expect(err).toContain('--force');
    expect(resetLocalPassword).not.toHaveBeenCalled();
    expect(mocks.createAppContext).not.toHaveBeenCalled();
    expect(ctx.auth.resetPassword).not.toHaveBeenCalled();
    expect(mocks.recordAuditEvent).not.toHaveBeenCalled();
  });

  it('reset-password prints the temporary password once with --force', async () => {
    const code = await runUserResetPassword('bob', { json: false, force: true });

    expect(code).toBe(0);
    const [userId, password, temporary] = ctx.auth.resetPassword.mock.calls[0];
    expect(userId).toBe('u1');
    expect(temporary).toBe(true);
    expect(occurrences(out, password)).toBe(1);
    expect(err).not.toContain(password);
    expect(mocks.recordAuditEvent).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ actorType: 'cli' }),
      expect.objectContaining({ action: 'user.reset_password', entityId: 'u1' }),
    );
    expect(JSON.stringify(mocks.recordAuditEvent.mock.calls)).not.toContain(password);
    expect(ctx.close).toHaveBeenCalled();
  });

  it('reset-password puts the temporary password in the JSON output', async () => {
    const code = await runUserResetPassword('bob', { json: true, force: true });

    expect(code).toBe(0);
    const password = ctx.auth.resetPassword.mock.calls[0][1];
    expect(JSON.parse(out)).toEqual({ username: 'bob', temporaryPassword: password });
  });

  it('reset-password exits 1 for an unknown user', async () => {
    const code = await runUserResetPassword('Bob', { json: false, force: true });

    expect(code).toBe(1);
    expect(err).toBe('no user named Bob. Usernames here match exactly, including case.\n');
    expect(out).toBe('');
    expect(ctx.auth.resetPassword).not.toHaveBeenCalled();
  });

  it('reset-password exits 1 when local sign-in is off', async () => {
    const { localSignIn: _off, ...keycloakCtx } = ctx;
    mocks.createAppContext.mockResolvedValue(keycloakCtx);

    const code = await runUserResetPassword('bob', { json: false, force: true });

    expect(code).toBe(1);
    expect(err).toBe('local sign-in is not enabled\n');
    expect(ctx.auth.resetPassword).not.toHaveBeenCalled();
  });

  it('end-sessions calls endLocalSessions', async () => {
    const code = await runUserEndSessions('bob', { json: false });

    expect(code).toBe(0);
    expect(endLocalSessions).toHaveBeenCalledWith(ctx, expect.objectContaining({ actorType: 'cli' }), 'bob');
    expect(ctx.auth.forceLogout).toHaveBeenCalledWith('u1');
    expect(out).toBe('ended sessions for bob\n');
    expect(ctx.close).toHaveBeenCalled();
  });

  it('end-sessions exits 1 for an unknown user', async () => {
    const code = await runUserEndSessions('Bob', { json: false });

    expect(code).toBe(1);
    expect(err).toBe('no user named Bob. Usernames here match exactly, including case.\n');
    expect(ctx.auth.forceLogout).not.toHaveBeenCalled();
  });

  it('does not print back an unknown username that holds a key', async () => {
    const pasted = 'oldr_PASTEDkeyPASTEDkeyPASTEDkeyPASTEDkeyPA';
    expect(await runUserEndSessions(pasted, { json: false })).toBe(1);
    expect(await runUserResetPassword(pasted, { json: false, force: true })).toBe(1);
    expect(err).toBe('no user has that name. Usernames here match exactly, including case.\n'.repeat(2));
    expect(err + out).not.toContain(pasted);
  });

  it('end-sessions exits 1 when local sign-in is off', async () => {
    const { localSignIn: _off, ...keycloakCtx } = ctx;
    mocks.createAppContext.mockResolvedValue(keycloakCtx);

    const code = await runUserEndSessions('bob', { json: false });

    expect(code).toBe(1);
    expect(err).toBe('local sign-in is not enabled\n');
    expect(ctx.auth.forceLogout).not.toHaveBeenCalled();
  });

  it('user create under local sign-in goes through the directory', async () => {
    const code = await runUserCreate({ username: 'carol', name: 'Carol', email: 'carol@lab.test', role: ['lab_technician'], json: false });

    expect(code).toBe(0);
    expect(createLocalAccount).toHaveBeenCalledWith(
      ctx,
      expect.objectContaining({ actorType: 'cli' }),
      { username: 'carol', name: 'Carol', email: 'carol@lab.test', roles: ['lab_technician'] },
    );
    expect(ctx.users.create).not.toHaveBeenCalled();
    const password = ctx.auth.directory.create.mock.calls[0][0].password!;
    expect(password).toHaveLength(16);
    expect(occurrences(out, password)).toBe(1);
    expect(err).not.toContain(password);
    expect(mocks.recordAuditEvent).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ actorType: 'cli' }),
      expect.objectContaining({ action: 'user.create', entityId: 'u-new' }),
    );
    expect(JSON.stringify(mocks.recordAuditEvent.mock.calls)).not.toContain(password);
  });

  it('user create under local sign-in puts the temporary password in the JSON output', async () => {
    const code = await runUserCreate({ username: 'carol', json: true });

    expect(code).toBe(0);
    const password = ctx.auth.directory.create.mock.calls[0][0].password!;
    const body = JSON.parse(out);
    expect(body.temporaryPassword).toBe(password);
    expect(body.user).toMatchObject({ id: 'u-new', username: 'carol' });
  });

  it('user create under local sign-in refuses a role that does not exist', async () => {
    const code = await runUserCreate({ username: 'carol', role: ['lab_tech'], json: false });

    expect(code).toBe(1);
    expect(err).toBe('no role named lab_tech\n');
    expect(out).toBe('');
    expect(ctx.auth.directory.create).not.toHaveBeenCalled();
    expect(mocks.recordAuditEvent).not.toHaveBeenCalled();
    expect(ctx.close).toHaveBeenCalled();
  });

  it('user create under local sign-in refuses before setup is done', async () => {
    ctx.localSignIn.setupRequired.mockResolvedValue(true);

    const code = await runUserCreate({ username: 'carol', json: false });

    expect(code).toBe(1);
    expect(err).toBe('no administrator exists yet. Run "openldr auth setup-code" and finish setup in studio first.\n');
    expect(createLocalAccount).not.toHaveBeenCalled();
    expect(ctx.auth.directory.create).not.toHaveBeenCalled();
    expect(ctx.users.create).not.toHaveBeenCalled();
  });

  it('user create under keycloak makes the account in Keycloak with a temporary password', async () => {
    mocks.createAppContext.mockResolvedValue(mocks.appCtx);
    mocks.appCtx.auth.directory.create.mockImplementation(async (input: { username: string }) => ({ id: 'kc-1', username: input.username }));

    const code = await runUserCreate({ username: 'bob', json: true });

    expect(code).toBe(0);
    const input = mocks.appCtx.auth.directory.create.mock.calls[0][0];
    expect(input).toMatchObject({ username: 'bob', temporaryPassword: true });
    expect(mocks.appCtx.users.create).not.toHaveBeenCalled();
    expect(createLocalAccount).not.toHaveBeenCalled();
    const body = JSON.parse(out);
    expect(body).toEqual({ user: { id: 'kc-1', username: 'bob' }, temporaryPassword: input.password });
  });

  it('user create under keycloak binds the roles in OpenLDR under the Keycloak id', async () => {
    mocks.createAppContext.mockResolvedValue(mocks.appCtx);
    mocks.appCtx.auth.directory.create.mockResolvedValue({ id: 'kc-1', username: 'bob' });
    mocks.appCtx.roles.getBySlug.mockImplementation(async (slug: string) => (slug === 'lab_reviewer' ? { id: 'role-rev', slug } : null));

    const code = await runUserCreate({ username: 'bob', role: ['lab_reviewer'], json: false });

    expect(code).toBe(0);
    expect(mocks.appCtx.roles.assignRole).toHaveBeenCalledWith('kc-1', 'role-rev');
    expect(out).toMatch(/^created bob \(kc-1\)\ntemporary password: [A-Za-z2-9]{16}\nbob must change it at first sign-in\.\n$/);
  });

  it('user create under keycloak refuses an unknown role and creates nothing', async () => {
    mocks.createAppContext.mockResolvedValue(mocks.appCtx);
    mocks.appCtx.roles.getBySlug.mockResolvedValue(null);

    const code = await runUserCreate({ username: 'bob', role: ['nope'], json: false });

    expect(code).toBe(1);
    expect(err).toBe('no role named nope\n');
    expect(mocks.appCtx.auth.directory.create).not.toHaveBeenCalled();
  });

  it('user create under keycloak reports an account left disabled, with its id', async () => {
    mocks.createAppContext.mockResolvedValue(mocks.appCtx);
    mocks.appCtx.auth.directory.create.mockResolvedValue({ id: 'kc-1', username: 'bob' });
    mocks.appCtx.auth.directory.update.mockRejectedValueOnce(new Error('keycloak 503'));
    mocks.appCtx.auth.directory.get.mockResolvedValueOnce({ id: 'kc-1', username: 'bob', enabled: false });

    const code = await runUserCreate({ username: 'bob', json: false });

    expect(code).toBe(1);
    expect(out).toBe('');
    expect(err).toBe(
      'user create failed: bob (kc-1) was created disabled and is still disabled: keycloak 503\n'
      + 'It cannot sign in. Fix the cause, check the account and its roles on Studio\'s Users page, then enable it there.\n',
    );
  });

  it('user create under keycloak says when it cannot tell whether the account is enabled', async () => {
    mocks.createAppContext.mockResolvedValue(mocks.appCtx);
    mocks.appCtx.auth.directory.create.mockResolvedValue({ id: 'kc-1', username: 'bob' });
    mocks.appCtx.auth.directory.update.mockRejectedValueOnce(new Error('response lost'));
    mocks.appCtx.auth.directory.get.mockRejectedValueOnce(new Error('keycloak down'));

    const code = await runUserCreate({ username: 'bob', json: false });

    expect(code).toBe(1);
    expect(out).toBe('');
    expect(err).toBe(
      'user create failed: bob (kc-1) was created, but whether it is enabled is not known: response lost\n'
      + 'Check the account and its roles on Studio\'s Users page, and enable it there if needed.\n',
    );
  });

  it('user create with no identity admin access and no roles writes the OpenLDR row', async () => {
    mocks.createAppContext.mockResolvedValue(mocks.appCtx);
    mocks.appCtx.auth.directory.create.mockRejectedValue(identityAdminMissing());
    mocks.appCtx.users.create.mockResolvedValue({ id: 'u1', username: 'bob', roles: [] });

    const code = await runUserCreate({ username: 'bob', json: false });

    expect(code).toBe(0);
    expect(mocks.appCtx.users.create).toHaveBeenCalledWith({ username: 'bob', displayName: undefined, email: undefined, roles: [] });
    expect(out).toBe('created bob (u1)\nbob has no identity provider account from here. Sign-in links it to the account with the same username.\n');
  });

  it('user create with no identity admin access keeps the old JSON: the user row at the top level', async () => {
    mocks.createAppContext.mockResolvedValue(mocks.appCtx);
    mocks.appCtx.auth.directory.create.mockRejectedValue(identityAdminMissing());
    const row = { id: 'u1', subject: null, username: 'bob', displayName: null, email: 'b@lab.org', roles: [], status: 'active' };
    mocks.appCtx.users.create.mockResolvedValue(row);

    const code = await runUserCreate({ username: 'bob', email: 'b@lab.org', json: true });

    expect(code).toBe(0);
    expect(JSON.parse(out)).toEqual(row);
  });

  it('user create with no identity admin access refuses roles and creates nothing', async () => {
    mocks.createAppContext.mockResolvedValue(mocks.appCtx);
    mocks.appCtx.auth.directory.create.mockRejectedValue(identityAdminMissing());
    mocks.appCtx.roles.getBySlug.mockResolvedValue({ id: 'role-admin', slug: 'lab_admin' });

    const code = await runUserCreate({ username: 'bob', role: ['lab_admin'], json: false });

    expect(code).toBe(1);
    expect(err).toBe('user create refused: the identity provider has no admin access, so roles set now would be lost at first sign-in. Create bob without --role, and give roles with "openldr user assign-role" after bob signs in.\n');
    expect(mocks.appCtx.users.create).not.toHaveBeenCalled();
    expect(mocks.appCtx.roles.assignRole).not.toHaveBeenCalled();
  });

  it('creates an account with no password and prints no password', async () => {
    const code = await runUserCreate({ username: 'bot', role: ['lab_technician'], password: false, json: false });

    expect(code).toBe(0);
    expect(createLocalAccount).toHaveBeenCalledWith(
      ctx,
      expect.objectContaining({ actorType: 'cli' }),
      { username: 'bot', name: undefined, email: undefined, roles: ['lab_technician'], password: 'none' },
    );
    const directoryInput = ctx.auth.directory.create.mock.calls[0][0];
    expect(directoryInput).not.toHaveProperty('password');
    expect(directoryInput).not.toHaveProperty('temporaryPassword');
    expect(out).toBe('created bot (u-new)\nbot has no password and cannot sign in to Studio.\n');
    expect(out).not.toMatch(/temporary password/i);
    expect(err).toBe('');
    expect(mocks.recordAuditEvent).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ actorType: 'cli' }),
      expect.objectContaining({ action: 'user.create', entityId: 'u-new', metadata: expect.objectContaining({ password: 'none' }) }),
    );
  });

  it('creates an account with no password and has no password field in the JSON output', async () => {
    const code = await runUserCreate({ username: 'bot', password: false, json: true });

    expect(code).toBe(0);
    const body = JSON.parse(out);
    expect(Object.keys(body)).toEqual(['user']);
    expect(body.user).toMatchObject({ id: 'u-new', username: 'bot' });
  });

  it('user create --no-password under keycloak makes the account with no password', async () => {
    mocks.createAppContext.mockResolvedValue(mocks.appCtx);
    mocks.appCtx.auth.directory.create.mockResolvedValue({ id: 'kc-1', username: 'bob' });

    const code = await runUserCreate({ username: 'bob', password: false, json: true });

    expect(code).toBe(0);
    expect(mocks.appCtx.auth.directory.create.mock.calls[0][0]).not.toHaveProperty('password');
    expect(mocks.appCtx.users.create).not.toHaveBeenCalled();
    expect(JSON.parse(out)).toEqual({ user: { id: 'kc-1', username: 'bob' } });
  });
});

describe('user roles against the role store (pg-mem)', () => {
  // Permissions come from user_roles keyed by the token subject (auth-plugin.ts resolveCapabilities).
  // These tests run the CLI against the real role and user stores, with a fake Keycloak directory.
  let db: Awaited<ReturnType<typeof makeMigratedDb>>;
  let ctx: Record<string, unknown> & {
    roles: ReturnType<typeof createRoleStore>; users: ReturnType<typeof createUserStore>;
  };
  let out: string;
  let err: string;

  /** What auth-plugin does at a first sign-in: link the row, backfill realm roles once, mark it. */
  async function signIn(sub: string, username: string, realmRoles: string[] = []) {
    const u = await ctx.users.syncFromClaims({ sub, preferred_username: username } as never);
    if (!u.rbacInitialized) {
      await ctx.roles.backfillUserFromRoleNames(sub, realmRoles);
      await ctx.users.markRbacInitialized(u.id);
    }
    return u;
  }
  const slugs = async (subject: string) => (await ctx.roles.rolesForUser(subject)).map((r) => r.slug).sort();

  beforeEach(async () => {
    vi.clearAllMocks();
    db = await makeMigratedDb();
    const roles = createRoleStore(db);
    await roles.seedSystemRoles();
    await roles.assignRole('root', (await roles.getBySlug('lab_admin'))!.id);
    ctx = {
      roles,
      users: createUserStore(db, { withSubjectLock: (_subject: string, work: (d: typeof db) => unknown) => work(db) } as never),
      auth: {
        directory: {
          create: vi.fn(async (input: { username: string }) => ({ id: 'kc-1', username: input.username })),
          update: vi.fn(async () => {}),
          get: vi.fn(async () => null),
        },
      },
      audit: {},
      logger: { warn: vi.fn(), info: vi.fn(), error: vi.fn() },
      close: vi.fn(),
    };
    mocks.createAppContext.mockResolvedValue(ctx);
    out = '';
    err = '';
    vi.spyOn(process.stdout, 'write').mockImplementation((chunk) => { out += String(chunk); return true; });
    vi.spyOn(process.stderr, 'write').mockImplementation((chunk) => { err += String(chunk); return true; });
  });
  afterEach(async () => { vi.restoreAllMocks(); await db.destroy(); });

  it('create, show by the returned id, sign in, set-role: every step reads the roles that grant access', async () => {
    expect(await runUserCreate({ username: 'bob', role: ['lab_technician'], json: true })).toBe(0);
    const created = JSON.parse(out) as { user: { id: string } };
    expect(created.user.id).toBe('kc-1');
    expect(await slugs('kc-1')).toEqual(['lab_technician']);

    out = '';
    expect(await runUserShow('kc-1', { json: false })).toBe(1);
    expect(out).toBe('user kc-1 not found. An account made in the identity provider is listed here after its first sign-in.\n');

    const row = await signIn('kc-1', 'bob', ['lab_technician']);

    out = '';
    expect(await runUserShow('kc-1', { json: false })).toBe(0);
    expect(out).toBe(`bob (${row.id}) status=active roles=[lab_technician] sub=kc-1\n`);
    out = '';
    expect(await runUserShow(row.id, { json: true })).toBe(0);
    expect(JSON.parse(out)).toMatchObject({ id: row.id, subject: 'kc-1', roles: ['lab_technician'] });

    out = '';
    expect(await runUserSetRole('kc-1', ['lab_admin', 'lab_technician'], { json: false, force: true })).toBe(0);
    expect(out).toBe('set roles for bob (kc-1): [lab_admin, lab_technician]\n');
    expect(await slugs('kc-1')).toEqual(['lab_admin', 'lab_technician']);
    expect(await ctx.roles.resolveCapabilities('kc-1')).toContain('roles.manage');
    expect(mocks.recordAuditEvent).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ actorType: 'cli' }),
      expect.objectContaining({ action: 'user.assign_role', entityId: 'kc-1' }),
    );
  });

  it('set-role refuses without --force, before opening the database', async () => {
    expect(await runUserSetRole('kc-1', ['lab_admin'], { json: false, force: false })).toBe(1);
    expect(err).toBe('user set-role refused: this replaces every role kc-1 has, which can take access away.\nRe-run with --force to go ahead.\n');
    expect(mocks.createAppContext).not.toHaveBeenCalled();
  });

  it('set-role refuses an account that has not signed in, since its roles would change at first sign-in', async () => {
    const row = await ctx.users.create({ username: 'carol', roles: [] });
    expect(await runUserSetRole(row.id, ['lab_admin'], { json: false, force: true })).toBe(1);
    expect(err).toBe(`user ${row.id} has not signed in yet. Roles set now would change at first sign-in, so set them after it.\n`);
    expect(await slugs(row.id)).toEqual([]);
    expect(mocks.recordAuditEvent).not.toHaveBeenCalled();
  });

  it('set-role refuses an unknown role and changes nothing', async () => {
    await signIn('kc-1', 'bob', ['lab_technician']);
    expect(await runUserSetRole('kc-1', ['nope'], { json: false, force: true })).toBe(1);
    expect(err).toBe('no role named nope\n');
    expect(await slugs('kc-1')).toEqual(['lab_technician']);
  });

  it('set-role prints the role store refusal when nobody would be left to manage roles', async () => {
    await signIn('root', 'root', ['lab_admin']);
    expect(await runUserSetRole('root', ['lab_technician'], { json: false, force: true })).toBe(1);
    expect(err).toBe('this change would leave no user able to manage roles\n');
    expect(await slugs('root')).toEqual(['lab_admin']);
  });

  it('show and list stop listing a role once it is deleted', async () => {
    const reviewer = await ctx.roles.create({ name: 'Reviewer', slug: 'lab_reviewer', capabilities: [] });
    const row = await signIn('kc-1', 'bob');
    await ctx.roles.assignRole('kc-1', reviewer.id);

    expect(await runUserShow('kc-1', { json: false })).toBe(0);
    expect(out).toContain(`roles=[${reviewer.slug}]`);

    await ctx.roles.remove(reviewer.id);
    out = '';
    expect(await runUserShow('kc-1', { json: false })).toBe(0);
    expect(out).toContain('roles=[]');
    out = '';
    expect(await runUsersList({ json: true })).toBe(0);
    expect((JSON.parse(out) as Array<{ id: string; roles: string[] }>).find((u) => u.id === row.id)!.roles).toEqual([]);
  });

  it('show reads a key-only user\'s roles under its row id, as key sign-in does', async () => {
    const row = await ctx.users.create({ username: 'backup-bot', roles: [] });
    await ctx.roles.assignRole(row.id, (await ctx.roles.getBySlug('lab_technician'))!.id);

    expect(await runUserShow(row.id, { json: false })).toBe(0);
    expect(out).toBe(`backup-bot (${row.id}) status=active roles=[lab_technician] sub=-\n`);
    out = '';
    expect(await runUsersList({ json: true })).toBe(0);
    expect((JSON.parse(out) as Array<{ id: string; roles: string[] }>).find((u) => u.id === row.id)!.roles).toEqual(['lab_technician']);
  });

  it('set-role takes a repeated slug once', async () => {
    await signIn('kc-1', 'bob', ['lab_technician']);
    expect(await runUserSetRole('kc-1', ['lab_admin', 'lab_admin'], { json: false, force: true })).toBe(0);
    expect(await slugs('kc-1')).toEqual(['lab_admin']);
  });

  it('list shows the roles that grant access, not the old roles column', async () => {
    await db.insertInto('users').values({ id: 'u-old', subject: 'sub-old', username: 'old', roles: JSON.stringify(['lab_admin']) as never }).execute();
    await ctx.roles.assignRole('sub-old', (await ctx.roles.getBySlug('lab_technician'))!.id);

    expect(await runUsersList({ json: false })).toBe(0);
    expect(out).toContain('u-old\told\t\t\tactive\tlab_technician\tsub-old');
  });
});

describe('user key commands (pg-mem)', () => {
  let db: Awaited<ReturnType<typeof makeMigratedDb>>;
  let keyCtx: {
    accessKeys: ReturnType<typeof createAccessKeyStore>;
    users: { get: (id: string) => Promise<unknown>; getByUsername: (username: string) => Promise<unknown> };
    audit: object; logger: { warn: ReturnType<typeof vi.fn>; info: ReturnType<typeof vi.fn>; error: ReturnType<typeof vi.fn> };
    close: ReturnType<typeof vi.fn>;
  };
  let out: string;
  let err: string;
  const admin = { actorType: 'user' as const, actorId: null, actorName: 'admin' };
  const people: Record<string, { id: string; username: string }> = {
    bob: { id: 'u1', username: 'bob' },
    ann: { id: 'u2', username: 'ann' },
  };

  beforeEach(async () => {
    vi.clearAllMocks();
    db = await makeMigratedDb();
    for (const p of Object.values(people)) {
      await db.insertInto('users').values({ id: p.id, subject: p.id, username: p.username, roles: JSON.stringify([]) as never }).execute();
    }
    keyCtx = {
      accessKeys: createAccessKeyStore(db),
      users: {
        get: async (id: string) => Object.values(people).find((p) => p.id === id),
        getByUsername: async (username: string) => people[username],
      },
      audit: {},
      logger: { warn: vi.fn(), info: vi.fn(), error: vi.fn() },
      close: vi.fn(),
    };
    mocks.createAppContext.mockResolvedValue(keyCtx);
    out = '';
    err = '';
    vi.spyOn(process.stdout, 'write').mockImplementation((chunk) => { out += String(chunk); return true; });
    vi.spyOn(process.stderr, 'write').mockImplementation((chunk) => { err += String(chunk); return true; });
  });
  afterEach(async () => { vi.restoreAllMocks(); await db.destroy(); });

  const makeKey = (userId: string, name: string) => createAccessKey(keyCtx as never, admin, { userId, name });

  function expectNoKeyLogged(key: string): void {
    const logged = JSON.stringify(keyCtx.logger.warn.mock.calls) + JSON.stringify(keyCtx.logger.info.mock.calls)
      + JSON.stringify(keyCtx.logger.error.mock.calls);
    expect(logged).not.toContain(key);
  }

  it('lists keys as text and as JSON, without any key value', async () => {
    const made = await makeKey('u1', 'ci');
    await makeKey('u2', 'ann-key');

    expect(await runUserKeyList('bob', { json: false })).toBe(0);
    const lines = out.trimEnd().split('\n');
    expect(lines).toHaveLength(1);
    expect(lines[0].split('\t')).toEqual([made.record.id, 'ci', made.record.prefix, made.record.createdAt, '-', '-', '-']);
    expect(out).not.toContain(made.key);
    expect(out).not.toContain(hashAccessKey(made.key));
    expect(out).not.toContain('ann-key');

    out = '';
    expect(await runUserKeyList('bob', { json: true })).toBe(0);
    expect(JSON.parse(out)).toEqual([made.record]);
    expect(out).not.toContain(made.key);
    expect(out).not.toContain(hashAccessKey(made.key));
    expect(keyCtx.close).toHaveBeenCalledTimes(2);
  });

  it('lists no keys as a plain line', async () => {
    expect(await runUserKeyList('bob', { json: false })).toBe(0);
    expect(out).toBe('(no keys)\n');
  });

  it('gives the same unknown-user message as the other user commands', async () => {
    expect(await runUserKeyList('Bob', { json: false })).toBe(1);
    expect(await runUserKeyCreate('Bob', { name: 'ci', json: false })).toBe(1);
    expect(await runUserKeyRevoke('Bob', '00000000-0000-4000-8000-000000000001', { force: true })).toBe(1);
    expect(err).toBe('no user named Bob. Usernames here match exactly, including case.\n'.repeat(3));
    expect(out).toBe('');
    expect(await db.selectFrom('access_keys').selectAll().execute()).toEqual([]);
  });

  it('creates a key and prints it once', async () => {
    expect(await runUserKeyCreate('bob', { name: 'ci', json: false })).toBe(0);

    expect(out).toMatch(/^oldr_[A-Za-z0-9_-]{43}\n$/);
    const key = out.trimEnd();
    expect(err).toContain('cannot be shown again');
    expect(err.trimEnd().split('\n')).toHaveLength(1);
    expect(err).not.toContain(key);
    const rows = await db.selectFrom('access_keys').selectAll().execute();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ user_id: 'u1', name: 'ci', key_hash: hashAccessKey(key), expires_at: null });
    expect(mocks.recordAuditEvent).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ actorType: 'cli' }),
      expect.objectContaining({ action: 'access_key.create', entityId: rows[0].id }),
    );
    expect(JSON.stringify(mocks.recordAuditEvent.mock.calls)).not.toContain(key);
    expectNoKeyLogged(key);
    expect(keyCtx.close).toHaveBeenCalled();
  });

  it('creates a key as one JSON object with the notice on standard error', async () => {
    expect(await runUserKeyCreate('bob', { name: 'ci', json: true })).toBe(0);

    const body = JSON.parse(out);
    expect(Object.keys(body).sort()).toEqual(['key', 'record']);
    expect(body.key).toMatch(/^oldr_/);
    expect(body.record).toMatchObject({ userId: 'u1', name: 'ci', prefix: body.key.slice(0, 12) });
    expect(err).toContain('cannot be shown again');
    expect(err).not.toContain(body.key);
  });

  it('reads a bare --expires date as the end of that day in UTC, and takes a full date-time', async () => {
    const year = new Date().getUTCFullYear() + 2;
    expect(await runUserKeyCreate('bob', { name: 'dated', expires: `${year}-03-31`, json: true })).toBe(0);
    expect(JSON.parse(out).record.expiresAt).toBe(`${year}-03-31T23:59:59.999Z`);

    out = '';
    expect(await runUserKeyCreate('bob', { name: 'timed', expires: `${year}-03-31T08:00:00+02:00`, json: true })).toBe(0);
    expect(JSON.parse(out).record.expiresAt).toBe(`${year}-03-31T06:00:00.000Z`);
  });

  it('refuses an --expires that does not parse or is in the past', async () => {
    const lastYear = new Date().getUTCFullYear() - 1;
    for (const expires of ['soon', '99999', '2030-02-31', '2030-01-01T00:00', `${lastYear}-01-01`]) {
      err = '';
      expect(await runUserKeyCreate('bob', { name: 'ci', expires, json: false }), expires).toBe(1);
      expect(err, expires).toMatch(/^--expires /);
      expect(err.trimEnd().split('\n'), expires).toHaveLength(1);
    }
    expect(out).toBe('');
    expect(await db.selectFrom('access_keys').selectAll().execute()).toEqual([]);
    expect(mocks.recordAuditEvent).not.toHaveBeenCalled();
  });

  it('refuses an empty key name with a plain message', async () => {
    expect(await runUserKeyCreate('bob', { name: '   ', json: false })).toBe(1);
    expect(err).toBe('user key create refused: name is empty\n');
    expect(out).toBe('');
  });

  it('refuses to revoke without --force', async () => {
    const made = await makeKey('u1', 'ci');
    mocks.createAppContext.mockClear();
    mocks.recordAuditEvent.mockClear();

    expect(await runUserKeyRevoke('bob', made.record.id, { force: false })).toBe(1);

    expect(err).toContain('--force');
    expect(err).toContain(made.record.id);
    expect(out).toBe('');
    expect(mocks.createAppContext).not.toHaveBeenCalled();
    expect(mocks.recordAuditEvent).not.toHaveBeenCalled();
    const [row] = await db.selectFrom('access_keys').selectAll().execute();
    expect(row.revoked_at).toBeNull();
  });

  it('refuses a key value in place of a key ID without echoing it', async () => {
    const made = await makeKey('u1', 'ci');
    mocks.createAppContext.mockClear();

    for (const force of [false, true]) {
      err = '';
      expect(await runUserKeyRevoke('bob', made.key, { force })).toBe(1);
      expect(err).toContain('not a key ID');
      expect(err).not.toContain(made.key);
      expect(err).not.toContain(made.record.prefix);
    }
    expect(mocks.createAppContext).not.toHaveBeenCalled();
  });

  it('refuses a key name with a tab or a line break, so the list stays one row per key', async () => {
    for (const name of ['backup\tjob', 'backup\njob']) {
      err = '';
      expect(await runUserKeyCreate('bob', { name, json: false })).toBe(1);
      expect(err).toBe('user key create refused: name holds a control character, such as a tab or a line break\n');
    }
    expect(out).toBe('');
    expect(await db.selectFrom('access_keys').selectAll().execute()).toEqual([]);
  });

  it('refuses a key ID that is not UUID-shaped without echoing it, before the database', async () => {
    const made = await makeKey('u1', 'ci');
    mocks.createAppContext.mockClear();
    // The key with its start cut off, and the key with a blank before it.
    for (const keyId of [made.key.slice(5), ` ${made.key}`]) {
      for (const force of [false, true]) {
        err = '';
        expect(await runUserKeyRevoke('bob', keyId, { force })).toBe(1);
        expect(err).toBe('user key revoke refused: that is not a key ID. Find the ID with "openldr user key list".\n');
      }
    }
    expect(mocks.createAppContext).not.toHaveBeenCalled();
  });

  it('refuses a username that holds a key, in each key command, without echoing it', async () => {
    const made = await makeKey('u1', 'ci');
    mocks.createAppContext.mockClear();
    const asName = ` ${made.key}`;
    const runs: Array<[string, () => Promise<number>]> = [
      ['user key list', () => runUserKeyList(asName, { json: false })],
      ['user key create', () => runUserKeyCreate(asName, { name: 'ci', json: false })],
      ['user key revoke', () => runUserKeyRevoke(asName, made.record.id, { force: true })],
    ];
    for (const [command, run] of runs) {
      err = '';
      expect(await run()).toBe(1);
      expect(err).toBe(`${command} refused: that looks like a key, not a username. Give the account's username.\n`);
    }
    expect(out).toBe('');
    expect(mocks.createAppContext).not.toHaveBeenCalled();
  });

  it('revokes a key and audits it', async () => {
    const made = await makeKey('u1', 'ci');
    mocks.recordAuditEvent.mockClear();

    expect(await runUserKeyRevoke('bob', made.record.id, { force: true })).toBe(0);

    expect(out).toBe(`revoked key ${made.record.id} for bob\n`);
    const [row] = await db.selectFrom('access_keys').selectAll().execute();
    expect(row.revoked_at).not.toBeNull();
    expect(mocks.recordAuditEvent).toHaveBeenCalledTimes(1);
    expect(mocks.recordAuditEvent).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ actorType: 'cli' }),
      expect.objectContaining({ action: 'access_key.revoke', entityId: made.record.id }),
    );
    expect(JSON.stringify(mocks.recordAuditEvent.mock.calls)).not.toContain(made.key);
    expect(keyCtx.close).toHaveBeenCalled();
  });

  it('gives one message for an unknown key, another user\'s key and a revoked key', async () => {
    const bobs = await makeKey('u1', 'ci');
    const anns = await makeKey('u2', 'ann-key');
    await runUserKeyRevoke('bob', bobs.record.id, { force: true });
    mocks.recordAuditEvent.mockClear();
    out = '';

    const messages: string[] = [];
    for (const keyId of ['00000000-0000-4000-8000-000000000002', anns.record.id, bobs.record.id]) {
      err = '';
      expect(await runUserKeyRevoke('bob', keyId, { force: true }), keyId).toBe(1);
      messages.push(err.replace(keyId, '<id>'));
    }
    expect(messages[0]).toBe('bob has no unrevoked key <id>\n');
    expect(new Set(messages).size).toBe(1);
    expect(out).toBe('');
    expect(mocks.recordAuditEvent).not.toHaveBeenCalled();
    const annRow = await db.selectFrom('access_keys').selectAll().where('id', '=', anns.record.id).executeTakeFirstOrThrow();
    expect(annRow.revoked_at).toBeNull();
  });
});

describe('user CLI audit', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.spyOn(process.stdout, 'write').mockImplementation(() => true);
    mocks.createAppContext.mockResolvedValue(mocks.appCtx);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('user create audits user.create (cli, directory backend)', async () => {
    mocks.appCtx.auth.directory.create.mockResolvedValue({ id: 'u1', username: 'bob' });
    mocks.appCtx.roles.getBySlug.mockResolvedValue({ id: 'role-tech', slug: 'lab_tech' });

    const code = await runUserCreate({ username: 'bob', role: ['lab_tech'], json: true });

    expect(code).toBe(0);
    expect(mocks.recordAuditEvent).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ actorType: 'cli' }),
      expect.objectContaining({
        action: 'user.create',
        entityType: 'user',
        entityId: 'u1',
        metadata: expect.objectContaining({ username: 'bob', roles: ['lab_tech'], backend: 'directory' }),
      }),
    );
  });

  it('user activate audits user.status with enabled:true (cli, local backend)', async () => {
    mocks.appCtx.users.get.mockResolvedValue({ id: 'u1', username: 'bob', roles: [] });
    mocks.appCtx.users.setStatus.mockResolvedValue(undefined);

    const code = await runUserSetStatus('u1', 'active', { json: true });

    expect(code).toBe(0);
    expect(mocks.recordAuditEvent).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ actorType: 'cli' }),
      expect.objectContaining({
        action: 'user.status',
        entityType: 'user',
        entityId: 'u1',
        metadata: expect.objectContaining({ enabled: true, backend: 'local' }),
      }),
    );
  });

  it('user deactivate audits user.status with enabled:false (cli, local backend)', async () => {
    mocks.appCtx.users.get.mockResolvedValue({ id: 'u1', username: 'bob', roles: [] });
    mocks.appCtx.users.setStatus.mockResolvedValue(undefined);

    const code = await runUserSetStatus('u1', 'disabled', { json: true });

    expect(code).toBe(0);
    expect(mocks.recordAuditEvent).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ actorType: 'cli' }),
      expect.objectContaining({
        action: 'user.status',
        entityType: 'user',
        entityId: 'u1',
        metadata: expect.objectContaining({ enabled: false, backend: 'local' }),
      }),
    );
  });

  it('does not audit when the target user is not found (set-status)', async () => {
    mocks.appCtx.users.get.mockResolvedValue(undefined);

    const code = await runUserSetStatus('missing', 'active', { json: true });

    expect(code).toBe(1);
    expect(mocks.appCtx.users.setStatus).not.toHaveBeenCalled();
    expect(mocks.recordAuditEvent).not.toHaveBeenCalled();
  });
});

describe('user CLI provider status', () => {
  afterEach(() => vi.restoreAllMocks());
  it('disables the linked provider account using a local id', async () => {
    const f = await accountFixture();
    try {
      vi.spyOn(process.stdout, 'write').mockImplementation(() => true);
      const local = await f.users.syncFromClaims({ sub: f.provider.id, preferred_username: 'ada' });
      mocks.createAppContext.mockResolvedValue({ ...f.ctx, close: async () => {} });
      expect(await runUserSetStatus(local.id, 'disabled', { json: true })).toBe(0);
      expect(f.provider.enabled).toBe(false);
      expect(await f.users.get(local.id)).toMatchObject({ status: 'disabled' });
      expect(mocks.recordAuditEvent).toHaveBeenLastCalledWith(expect.anything(), expect.objectContaining({ actorName: 'cli' }), expect.objectContaining({ action: 'user.status', entityId: f.provider.id }));
    } finally { await f.db.destroy(); }
  });
  it('disables and enables a generic-provider local account through the shared service', async () => {
    const f = await accountFixture();
    try {
      const local = await f.users.syncFromClaims({ sub: f.provider.id, preferred_username: 'ada' });
      mocks.createAppContext.mockResolvedValue({ ...f.ctx, cfg: { AUTH_ADAPTER: 'oidc' }, close: async () => {} });
      expect(await runUserSetStatus(local.id, 'disabled', { json: true })).toBe(0);
      expect(await f.users.isSubjectBlocked(f.provider.id)).toBe(true);
      expect(await runUserSetStatus(local.id, 'active', { json: true })).toBe(0);
      expect(await f.users.isSubjectBlocked(f.provider.id)).toBe(false);
      expect(f.directory.get).not.toHaveBeenCalled();
      expect(f.directory.update).not.toHaveBeenCalled();
      expect(mocks.recordAuditEvent).toHaveBeenLastCalledWith(expect.anything(), expect.objectContaining({ actorName: 'cli' }), expect.objectContaining({ action: 'user.status', metadata: expect.objectContaining({ backend: 'local' }) }));
    } finally { await f.db.destroy(); }
  });
  it('throws on provider failure without emitting success and preserves the local block', async () => {
    const f = await accountFixture();
    try {
      const output = vi.spyOn(process.stdout, 'write').mockImplementation(() => true);
      const local = await f.users.syncFromClaims({ sub: f.provider.id, preferred_username: 'ada' });
      f.directory.update.mockRejectedValueOnce(new Error('provider unavailable'));
      mocks.createAppContext.mockResolvedValue({ ...f.ctx, close: async () => {} });
      await expect(runUserSetStatus(local.id, 'disabled', { json: true })).rejects.toThrow(/local account is disabled/);
      expect(await f.users.get(local.id)).toMatchObject({ status: 'disabled' });
      expect(output).not.toHaveBeenCalled();
    } finally { await f.db.destroy(); }
  });
});

it('directory-list forwards bounded provider options and closes context', async () => {
  const output = vi.spyOn(process.stdout, 'write').mockImplementation(() => true);
  mocks.createAppContext.mockResolvedValue(mocks.appCtx);
  const page = { rows: [], offset: 100, limit: 25, total: null, hasMore: false };
  mocks.listUserDirectory.mockResolvedValue(page);
  expect(await runUserDirectoryList({ offset: '100', limit: '25', search: 'Ada', enabled: 'false', json: true })).toBe(0);
  expect(mocks.listUserDirectory).toHaveBeenCalledWith(mocks.appCtx, { offset: '100', limit: '25', search: 'Ada', enabled: 'false' });
  expect(output).toHaveBeenCalledWith(JSON.stringify(page, null, 2) + '\n');
  expect(mocks.appCtx.close).toHaveBeenCalled();
  output.mockRestore();
});
