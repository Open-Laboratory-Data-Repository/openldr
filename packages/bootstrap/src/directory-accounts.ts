// Creating an account when local sign-in is off. The identity provider (Keycloak) holds the account
// and its password; OpenLDR holds its roles in user_roles, keyed by the provider's id, which is the
// token's sub. Studio's POST /api/users creates through the same directory.
import type { AuditStore } from '@openldr/audit';
import type { Logger } from '@openldr/core';
import type { RoleStore } from '@openldr/db';
import type { AuthPort } from '@openldr/ports';
import type { User, UserStore } from '@openldr/users';
import { generateTemporaryPassword, UnknownRoleError } from './local-accounts';
import { recordAuditEvent, type AuditActor } from './record-audit';

/** Roles were asked for, but the identity provider has no admin access, so OpenLDR can only make
 *  its own user row. Roles kept under that row's id would be lost when the user first signs in,
 *  because sign-in moves the row to the token's sub. */
export class RolesNeedIdentityAdminError extends Error {
  constructor() {
    super('roles cannot be set before first sign-in: the identity provider has no admin access');
    this.name = 'RolesNeedIdentityAdminError';
  }
}

/** The account exists in the identity provider but is still disabled, because a later step failed.
 *  A disabled account cannot sign in, so nothing half-made is usable. */
export class AccountLeftDisabledError extends Error {
  constructor(readonly id: string, readonly username: string, cause: unknown) {
    super(`${username} (${id}) was created disabled and is still disabled: ${cause instanceof Error ? cause.message : String(cause)}`);
    this.name = 'AccountLeftDisabledError';
  }
}

/** The enable request failed and reading the account back failed too, so whether it is enabled is
 *  not known. Its roles are bound. */
export class AccountStateUnknownError extends Error {
  constructor(readonly id: string, readonly username: string, cause: unknown) {
    super(`${username} (${id}) was created, but whether it is enabled is not known: ${cause instanceof Error ? cause.message : String(cause)}`);
    this.name = 'AccountStateUnknownError';
  }
}

interface DirectoryAccountContext {
  auth: AuthPort; users: UserStore; roles: RoleStore; audit: AuditStore; logger: Logger;
}

export interface CreateDirectoryAccountInput {
  username: string; name?: string; email?: string; roles?: string[]; password?: 'temporary' | 'none';
}

export interface CreatedDirectoryAccount {
  user: { id: string; username: string };
  /** directory: made in the identity provider. user-row: only OpenLDR's own row, because the
   *  provider has no admin access; it links to the account at first sign-in. */
  backend: 'directory' | 'user-row';
  /** Only for a directory account made with a temporary password. */
  temporaryPassword?: string;
  /** Only for user-row: the whole row, which the CLI has always printed as its JSON. */
  row?: User;
}

function isIdentityAdminMissing(err: unknown): boolean {
  return err instanceof Error && err.name === 'IdentityAdminNotConfiguredError';
}

/** Every role slug must exist, or nothing is created. The account is made disabled and enabled only
 *  once its roles are bound, so a failure in between leaves an account that cannot sign in.
 *  Roles are added one by one, so a new install whose first admin has not signed in yet is not
 *  refused for having no role manager. */
export async function createDirectoryAccount(
  ctx: DirectoryAccountContext,
  actor: AuditActor,
  input: CreateDirectoryAccountInput,
): Promise<CreatedDirectoryAccount> {
  const slugs = input.roles ?? [];
  const roleIds: string[] = [];
  for (const slug of slugs) {
    const role = await ctx.roles.getBySlug(slug);
    if (!role) throw new UnknownRoleError(slug);
    roleIds.push(role.id);
  }

  const temporaryPassword = input.password === 'none' ? undefined : generateTemporaryPassword();
  let id: string;
  let username: string;
  try {
    const created = await ctx.auth.directory.create({
      username: input.username,
      firstName: input.name,
      email: input.email,
      roles: slugs,
      enabled: false,
      ...(temporaryPassword ? { password: temporaryPassword, temporaryPassword: true } : {}),
    });
    ({ id, username } = created);
  } catch (err) {
    if (!isIdentityAdminMissing(err)) throw err;
    if (slugs.length) throw new RolesNeedIdentityAdminError();
    const row = await ctx.users.create({ username: input.username, displayName: input.name, email: input.email, roles: [] });
    await recordAuditEvent(ctx, actor, {
      action: 'user.create', entityType: 'user', entityId: row.id, before: null, after: row,
      metadata: { username: row.username, backend: 'user-row' },
    });
    return { user: { id: row.id, username: row.username }, backend: 'user-row', row };
  }

  const metadata = { username, roles: slugs, backend: 'directory', ...(temporaryPassword ? {} : { password: 'none' }) };
  // A partial create records the roles asked for and the ones actually bound, which can differ.
  const bound: string[] = [];
  const auditPartial = (enabled: false | 'unknown') => {
    const { roles: requestedRoles, ...rest } = metadata;
    return recordAuditEvent(ctx, actor, {
      action: 'user.create', entityType: 'user', entityId: id, before: null,
      after: { id, username, requestedRoles, boundRoles: bound, enabled },
      metadata: { ...rest, requestedRoles, boundRoles: bound, enabled },
    });
  };
  try {
    for (const [i, roleId] of roleIds.entries()) {
      await ctx.roles.assignRole(id, roleId);
      bound.push(slugs[i]!);
    }
  } catch (err) {
    // The enable request was never sent, so the account is still disabled.
    await auditPartial(false);
    throw new AccountLeftDisabledError(id, username, err);
  }
  try {
    await ctx.auth.directory.update(id, { enabled: true });
  } catch (err) {
    // The provider may have applied the change and lost the answer, so read the account back.
    let enabled: boolean | undefined;
    try { enabled = (await ctx.auth.directory.get(id))?.enabled; } catch { enabled = undefined; }
    if (enabled === false) {
      await auditPartial(false);
      throw new AccountLeftDisabledError(id, username, err);
    }
    if (enabled !== true) {
      await auditPartial('unknown');
      throw new AccountStateUnknownError(id, username, err);
    }
  }
  await recordAuditEvent(ctx, actor, {
    action: 'user.create', entityType: 'user', entityId: id, before: null, after: { id, username, roles: slugs },
    metadata,
  });
  const user = { id, username };
  return temporaryPassword ? { user, backend: 'directory', temporaryPassword } : { user, backend: 'directory' };
}
