import { describe, it, expect } from 'vitest';
import { makeMigratedDb } from '@openldr/db/testing';
import { createRoleStore } from '@openldr/db';
import { OpenLdrError } from '@openldr/core';
import { replaceUserRoles } from './user-roles';
import type { AppContext } from './index';

const actor = { actorType: 'cli' as const, actorId: null, actorName: 'cli' };

async function setup() {
  const db = await makeMigratedDb();
  const roles = createRoleStore(db);
  await roles.seedSystemRoles();
  const events: Array<Record<string, unknown>> = [];
  const ctx = {
    roles,
    audit: { record: async (e: Record<string, unknown>) => { events.push(e); return e; } },
    logger: { error() {}, warn() {}, info() {} },
  } as unknown as AppContext;
  const id = async (slug: string) => (await roles.getBySlug(slug))!.id;
  return { db, roles, ctx, events, id };
}

describe('replaceUserRoles (pg-mem)', () => {
  it('replaces the roles in user_roles and audits before and after', async () => {
    const { db, roles, ctx, events, id } = await setup();
    try {
      await roles.assignRole('root', await id('lab_admin'));
      await roles.assignRole('sub-ada', await id('lab_admin'));

      const after = await replaceUserRoles(ctx, actor, 'sub-ada', [await id('lab_technician')]);

      expect(after.map((r) => r.slug)).toEqual(['lab_technician']);
      expect((await roles.rolesForUser('sub-ada')).map((r) => r.slug)).toEqual(['lab_technician']);
      expect(events).toHaveLength(1);
      expect(events[0]).toMatchObject({
        action: 'user.assign_role', entityType: 'user', entityId: 'sub-ada',
        before: { roles: [expect.objectContaining({ slug: 'lab_admin' })] },
        after: { roles: [expect.objectContaining({ slug: 'lab_technician' })] },
      });
    } finally {
      await db.destroy();
    }
  });

  it('refuses a change that leaves nobody able to manage roles, changes nothing and audits nothing', async () => {
    const { db, roles, ctx, events, id } = await setup();
    try {
      await roles.assignRole('root', await id('lab_admin'));

      await expect(replaceUserRoles(ctx, actor, 'root', [await id('lab_technician')])).rejects.toBeInstanceOf(OpenLdrError);

      expect((await roles.rolesForUser('root')).map((r) => r.slug)).toEqual(['lab_admin']);
      expect(events).toHaveLength(0);
    } finally {
      await db.destroy();
    }
  });
});
