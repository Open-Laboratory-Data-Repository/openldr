import { type Kysely, sql } from 'kysely';

// Each role a person holds gets a place in their list (C4, 2026-12-12). Studio shows one role, the
// one in place 0, and saves its choice there with the others after it. `openldr user assign-role`
// adds a role at the end. So a role given with the CLI is never the one Studio shows, and changing
// the shown role keeps it. Before this, the roles came back in no set order, and Studio could show
// the CLI role and replace it. Existing roles get place 0; the store breaks the tie by role ID.
export async function up(db: Kysely<unknown>): Promise<void> {
  await sql`alter table user_roles add column if not exists position integer not null default 0`.execute(db);
  // PostgreSQL fills existing rows from the default; pg-mem does not.
  await sql`update user_roles set position = 0`.execute(db);
}

export async function down(db: Kysely<unknown>): Promise<void> {
  await sql`alter table user_roles drop column if exists position`.execute(db);
}
