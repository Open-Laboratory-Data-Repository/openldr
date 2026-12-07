// Replacing a user's roles. user_roles, keyed by the token subject, is what grants permissions
// (auth-plugin resolveCapabilities); the users.roles column is not read for them. Studio's
// PUT /api/users/:id/roles and the CLI's user set-role both call this.
import type { AuditStore } from '@openldr/audit';
import type { Logger } from '@openldr/core';
import type { RoleRecord, RoleStore } from '@openldr/db';
import { recordAuditEvent, type AuditActor } from './record-audit';

interface UserRolesContext { roles: RoleStore; audit: AuditStore; logger: Logger }

/** Sets exactly these roles. The role store refuses, with an OpenLdrError and before any write, a
 *  change that leaves nobody able to manage roles; then nothing is audited. */
export async function replaceUserRoles(
  ctx: UserRolesContext,
  actor: AuditActor,
  subject: string,
  roleIds: string[],
): Promise<RoleRecord[]> {
  const before = await ctx.roles.rolesForUser(subject);
  // user_roles holds each (user, role) pair once, so a repeated role is sent once.
  await ctx.roles.setUserRoles(subject, [...new Set(roleIds)]);
  const after = await ctx.roles.rolesForUser(subject);
  await recordAuditEvent(ctx, actor, {
    action: 'user.assign_role',
    entityType: 'user',
    entityId: subject,
    // A jsonb column on real Postgres refuses a bare array, so the lists go in an object.
    before: { roles: before },
    after: { roles: after },
  });
  return after;
}
