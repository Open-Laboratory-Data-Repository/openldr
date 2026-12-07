import { describe, it, expect, vi } from 'vitest';
import { IdentityAdminNotConfiguredError, type DirectoryCreateInput } from '@openldr/ports';
import { createDirectoryAccount, RolesNeedIdentityAdminError } from './directory-accounts';
import { UnknownRoleError } from './local-accounts';
import type { AppContext } from './index';

const actor = { actorType: 'cli' as const, actorId: null, actorName: 'cli' };

function makeCtx(opts: { adminConfigured?: boolean } = {}) {
  const audit = { events: [] as Array<Record<string, unknown>>, record: vi.fn() };
  audit.record.mockImplementation(async (e: Record<string, unknown>) => { audit.events.push(e); return e; });
  const create = vi.fn(async (input: DirectoryCreateInput) => {
    if (opts.adminConfigured === false) throw new IdentityAdminNotConfiguredError();
    return {
      id: 'kc-sub-1', username: input.username, email: input.email ?? null, firstName: input.firstName ?? null,
      lastName: null, enabled: true, roles: [], createdAt: null,
    };
  });
  const auth = { directory: { create } };
  const users = {
    create: vi.fn(async (input: { username: string }) => ({
      id: 'row-1', subject: null, username: input.username, displayName: null, email: null, roles: [], status: 'active',
    })),
  };
  // lab_reviewer stands for a role made in OpenLDR that has no realm role of the same name.
  const knownRoles = ['lab_admin', 'lab_reviewer'];
  const roles = {
    getBySlug: vi.fn(async (slug: string) => (knownRoles.includes(slug) ? { id: `role-${slug}`, slug } : null)),
    assignRole: vi.fn(async () => {}),
  };
  const logger = { error: vi.fn(), warn: vi.fn(), info: vi.fn() };
  const ctx = { auth, users, roles, audit, logger } as unknown as AppContext;
  return { ctx, create, users, roles, audit };
}

describe('createDirectoryAccount', () => {
  it('creates the account in the identity provider with a temporary password', async () => {
    const { ctx, create, users } = makeCtx();
    const out = await createDirectoryAccount(ctx, actor, { username: 'ada', name: 'Ada', email: 'ada@example.org' });
    expect(create).toHaveBeenCalledTimes(1);
    const input = create.mock.calls[0]![0];
    expect(input).toMatchObject({ username: 'ada', firstName: 'Ada', email: 'ada@example.org', temporaryPassword: true });
    expect(input.password).toBe(out.temporaryPassword);
    expect(out.temporaryPassword).toMatch(/^[A-Za-z2-9]{16}$/);
    expect(out.user.id).toBe('kc-sub-1');
    expect(users.create).not.toHaveBeenCalled();
  });

  it('binds every role in OpenLDR under the new account id, custom roles included', async () => {
    const { ctx, roles } = makeCtx();
    await createDirectoryAccount(ctx, actor, { username: 'ada', roles: ['lab_admin', 'lab_reviewer'] });
    expect(roles.assignRole.mock.calls).toEqual([['kc-sub-1', 'role-lab_admin'], ['kc-sub-1', 'role-lab_reviewer']]);
  });

  it('refuses an unknown role and creates nothing', async () => {
    const { ctx, create, roles } = makeCtx();
    await expect(createDirectoryAccount(ctx, actor, { username: 'ada', roles: ['lab_admin', 'nope'] }))
      .rejects.toBeInstanceOf(UnknownRoleError);
    expect(create).not.toHaveBeenCalled();
    expect(roles.assignRole).not.toHaveBeenCalled();
  });

  it('with password none sends no password and returns none', async () => {
    const { ctx, create } = makeCtx();
    const out = await createDirectoryAccount(ctx, actor, { username: 'ada', password: 'none' });
    expect(create.mock.calls[0]![0].password).toBeUndefined();
    expect(out).not.toHaveProperty('temporaryPassword');
  });

  it('audits the create without the password', async () => {
    const { ctx, audit } = makeCtx();
    const out = await createDirectoryAccount(ctx, actor, { username: 'ada', roles: ['lab_admin'] });
    expect(audit.events).toHaveLength(1);
    expect(audit.events[0]).toMatchObject({
      action: 'user.create', entityType: 'user', entityId: 'kc-sub-1',
      metadata: { username: 'ada', roles: ['lab_admin'], backend: 'directory' },
    });
    expect(JSON.stringify(audit.events[0])).not.toContain(out.temporaryPassword!);
  });

  describe('when the identity provider has no admin access', () => {
    it('without roles, keeps an OpenLDR user row so a key can be made for it', async () => {
      const { ctx, users, audit } = makeCtx({ adminConfigured: false });
      const out = await createDirectoryAccount(ctx, actor, { username: 'ada', name: 'Ada' });
      expect(users.create).toHaveBeenCalledWith({ username: 'ada', displayName: 'Ada', email: undefined, roles: [] });
      expect(out.user.id).toBe('row-1');
      expect(out.backend).toBe('user-row');
      expect(out).not.toHaveProperty('temporaryPassword');
      expect(audit.events[0]).toMatchObject({ action: 'user.create', entityId: 'row-1', metadata: { backend: 'user-row' } });
    });

    it('with roles, refuses and creates nothing, since the roles would not survive first sign-in', async () => {
      const { ctx, users, roles, audit } = makeCtx({ adminConfigured: false });
      await expect(createDirectoryAccount(ctx, actor, { username: 'ada', roles: ['lab_admin'] }))
        .rejects.toBeInstanceOf(RolesNeedIdentityAdminError);
      expect(users.create).not.toHaveBeenCalled();
      expect(roles.assignRole).not.toHaveBeenCalled();
      expect(audit.events).toHaveLength(0);
    });
  });
});
