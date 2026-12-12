import { describe, expect, it } from 'vitest';
import { sql } from 'kysely';
import { makeMigratedDbUpTo } from './test-helpers';
import { up } from './154_user_roles_position';

// Roles given before migration 154 get place 0, so they keep working and tie on place; the role
// store then orders them by role ID (C4, 2026-12-12).
describe('154_user_roles_position', () => {
  it('gives_existing_role_assignments_place_0', async () => {
    const db = await makeMigratedDbUpTo('153_specimen_snomed_links_fix');
    await db.insertInto('user_roles').values([{ user_id: 'u1', role_id: 'r2' }, { user_id: 'u1', role_id: 'r1' }] as never).execute();
    await up(db);
    const r = await sql<{ role_id: string; position: number }>`select role_id, position from user_roles order by role_id`.execute(db);
    expect(r.rows).toEqual([{ role_id: 'r1', position: 0 }, { role_id: 'r2', position: 0 }]);
    await db.destroy();
  });
});
