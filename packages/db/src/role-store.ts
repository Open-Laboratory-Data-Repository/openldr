import { randomUUID } from 'node:crypto';
import { type Kysely, sql } from 'kysely';
import { OpenLdrError } from '@openldr/core';
import { CAPABILITY_KEYS, SYSTEM_ROLES, slugify, capabilitiesUnderScope } from '@openldr/rbac';
import type { InternalSchema } from './schema/internal';

export interface RoleRecord {
  id: string;
  slug: string;
  name: string;
  description: string | null;
  isSystem: boolean;
  locked: boolean;
  capabilities: string[];
  memberCount: number;
}

export interface CreateRoleInput {
  name: string;
  slug?: string;
  description?: string | null;
  capabilities: string[];
}
export interface UpdateRoleInput {
  name?: string;
  description?: string | null;
  capabilities?: string[];
}

/** What a `seedSystemRoles()` pass actually changed. Returned so the caller can audit it —
 *  the store itself does no auditing (that lives in @openldr/bootstrap). */
export interface CapabilityReconciliation {
  created: string[];
  granted: Array<{ slug: string; roleId: string; capability: string }>;
  /** System slugs held by a lab's own custom role. The seed leaves that role alone and does not
   *  create the system role while the slug is taken. The caller logs a warning for each. */
  blocked: Array<{ slug: string; roleId: string; name: string }>;
}

/** Preset-vs-actual capability drift, for `openldr roles doctor` and any future UI.
 *  `revoked` (missing, key already introduced) is a deliberate operator decision;
 *  `pending` (missing, key never introduced — or any absence on the unconditionally
 *  reconciled locked role) is a real gap the next boot will close. */
export interface CapabilityDiagnosis {
  roles: Array<{
    slug: string;
    present: boolean;
    ok: string[];
    revoked: string[];
    pending: string[];
    /** A custom role holds this system slug. Boot leaves it alone and makes no system role, so the
     *  preset is not compared with it (ok, revoked and pending stay empty). */
    blocked?: { roleId: string; name: string };
  }>;
  /** Stays empty. A stored key the catalog does not list is kept on purpose (see `kept`), so no
   *  stored key is an orphan any more. The field stays so the `--json` shape does not change. */
  orphaned: Array<{ slug: string; capability: string }>;
  /** Stored keys the catalog does not list, each once. A save keeps them (see `writeCaps`), so a
   *  plugin that brings the key back finds the grant still in place. Not an error. */
  kept: string[];
  /** Stored keys an installed, enabled plugin declares, each once. Known, not kept: a save can
   *  grant and revoke them like any CE capability. */
  plugin: string[];
  /** False when the capability ledger could not be read. In that state reconciliation is
   *  DISABLED for unlocked presets and `revoked` vs `pending` cannot be distinguished, so
   *  every missing capability is reported under the conservative `revoked` class. */
  ledgerAvailable: boolean;
}

export interface RoleStore {
  list(): Promise<RoleRecord[]>;
  get(id: string): Promise<RoleRecord | null>;
  getBySlug(slug: string): Promise<RoleRecord | null>;
  create(input: CreateRoleInput): Promise<RoleRecord>;
  update(id: string, patch: UpdateRoleInput): Promise<RoleRecord>;
  remove(id: string): Promise<void>;
  resolveCapabilities(subject: string): Promise<string[]>;
  rolesForUser(subject: string): Promise<RoleRecord[]>;
  assignRole(subject: string, roleId: string): Promise<void>;
  unassignRole(subject: string, roleId: string): Promise<void>;
  setUserRoles(subject: string, roleIds: string[]): Promise<void>;
  seedSystemRoles(): Promise<CapabilityReconciliation>;
  diagnoseCapabilities(): Promise<CapabilityDiagnosis>;
  backfillUserFromRoleNames(subject: string, roleNames: string[]): Promise<void>;
  /** Grant keys to the locked Administrator role. Idempotent. Returns the keys it added. Used for
   *  an installed plugin's permissions (plan 2026-11-23-plugin-host-2b, ruling 4). */
  grantAdministrator(keys: string[]): Promise<CapabilityReconciliation['granted']>;
}

export interface RoleStoreOptions {
  /** Every key the catalog lists now: CE's static keys plus those of active, enabled plugins.
   *  Defaults to CE's static keys. The capability ledger never reads this: it records CE keys only. */
  catalogKeys?: () => Promise<readonly string[]> | readonly string[];
}

const LOCKED_SLUG = 'lab_admin';

export function createRoleStore(db: Kysely<InternalSchema>, opts: RoleStoreOptions = {}): RoleStore {
  async function knownKeys(): Promise<Set<string>> {
    return new Set(opts.catalogKeys ? await opts.catalogKeys() : CAPABILITY_KEYS);
  }
  async function validateCaps(caps: string[]): Promise<void> {
    if (caps.length === 0) return;
    const known = await knownKeys();
    for (const c of caps) if (!known.has(c)) throw new OpenLdrError(`unknown capability: ${c}`);
  }
  /** Stored keys the catalog does not list. */
  async function unlisted(caps: string[]): Promise<string[]> {
    const known = await knownKeys();
    return caps.filter((c) => !known.has(c));
  }
  async function capsFor(roleId: string, exec: Kysely<InternalSchema> = db): Promise<string[]> {
    const rows = await exec.selectFrom('role_capabilities').select('capability').where('role_id', '=', roleId).execute();
    return rows.map((r) => r.capability);
  }
  async function memberCount(roleId: string): Promise<number> {
    const r = await db
      .selectFrom('user_roles')
      .select(db.fn.countAll<string>().as('n'))
      .where('role_id', '=', roleId)
      .executeTakeFirst();
    return Number(r?.n ?? 0);
  }
  async function toRecord(row: {
    id: string;
    slug: string;
    name: string;
    description: string | null;
    is_system: boolean;
  }): Promise<RoleRecord> {
    return {
      id: row.id,
      slug: row.slug,
      name: row.name,
      description: row.description,
      isSystem: Boolean(row.is_system),
      locked: row.slug === LOCKED_SLUG,
      capabilities: await capsFor(row.id),
      memberCount: await memberCount(row.id),
    };
  }
  async function getRow(id: string) {
    return db.selectFrom('roles').select(['id', 'slug', 'name', 'description', 'is_system']).where('id', '=', id).executeTakeFirst();
  }

  // Count distinct users whose union of role caps includes `roles.manage`.
  async function manageHolderCount(): Promise<number> {
    const rows = await db
      .selectFrom('user_roles')
      .innerJoin('role_capabilities', 'role_capabilities.role_id', 'user_roles.role_id')
      .select('user_roles.user_id')
      .where('role_capabilities.capability', '=', 'roles.manage')
      .groupBy('user_roles.user_id')
      .execute();
    return rows.length;
  }
  async function userHasManageWithout(subject: string, excludeRoleId: string): Promise<boolean> {
    const rows = await db
      .selectFrom('user_roles')
      .innerJoin('role_capabilities', 'role_capabilities.role_id', 'user_roles.role_id')
      .select('role_capabilities.capability')
      .where('user_roles.user_id', '=', subject)
      .where('user_roles.role_id', '!=', excludeRoleId)
      .where('role_capabilities.capability', '=', 'roles.manage')
      .execute();
    return rows.length > 0;
  }
  // Distinct users who hold roles.manage via some role OTHER than roleId.
  // Used to guard role deletion: if this is zero, deleting roleId (and thus
  // its user_roles rows) would leave nobody able to manage roles, even if
  // another role formally grants roles.manage but currently has no members
  // (e.g. an unassigned system role like lab_admin).
  async function manageHoldersExcludingRole(roleId: string): Promise<number> {
    const rows = await db
      .selectFrom('user_roles')
      .innerJoin('role_capabilities', 'role_capabilities.role_id', 'user_roles.role_id')
      .select('user_roles.user_id')
      .where('role_capabilities.capability', '=', 'roles.manage')
      .where('user_roles.role_id', '!=', roleId)
      .groupBy('user_roles.user_id')
      .execute();
    return rows.length;
  }

  // Writes the requested set plus any stored key the catalog does not list. Those keys are kept on
  // purpose: the lab keys leave the catalog for a plugin, and a role must not lose its lab grants
  // just because someone saved it. No save can remove such a key; only deleting the role does.
  // Pass the transaction as `exec` when the caller has already read the stored set, so the read
  // here, the delete and the insert see the same rows.
  async function writeCaps(roleId: string, caps: string[], exec: Kysely<InternalSchema> = db): Promise<void> {
    const keep = await unlisted(await capsFor(roleId, exec));
    const next = [...new Set([...caps, ...keep])];
    await exec.deleteFrom('role_capabilities').where('role_id', '=', roleId).execute();
    if (next.length) {
      await exec.insertInto('role_capabilities').values(next.map((c) => ({ role_id: roleId, capability: c }))).execute();
    }
  }

  // The ledger of capability keys that have ever existed (migration 067).
  //
  // ⚠ Returns null — NOT an empty Set — when the table cannot be read (a pre-migration DB, a
  // transient failure). Null means "reconciliation disabled". An empty Set would mean "no key has
  // ever existed", which makes every preset capability look brand-new and re-grants the lot,
  // silently undoing every revoke on the install. Callers MUST branch on null explicitly.
  async function readLedger(): Promise<Set<string> | null> {
    try {
      const rows = await db.selectFrom('capability_introductions').select('capability').execute();
      return new Set(rows.map((r) => r.capability));
    } catch {
      return null;
    }
  }

  // Record every catalog key as introduced. Best-effort: on a pre-migration DB the table does not
  // exist yet, and role CREATION must still succeed exactly as it did before this feature.
  async function recordLedger(): Promise<void> {
    try {
      await db
        .insertInto('capability_introductions')
        .values(CAPABILITY_KEYS.map((capability) => ({ capability })))
        .onConflict((oc) => oc.column('capability').doNothing())
        .execute();
    } catch {
      /* ledger unavailable — reconciliation is already disabled in that state */
    }
  }

  const store: RoleStore = {
    async list() {
      const rows = await db
        .selectFrom('roles')
        .select(['id', 'slug', 'name', 'description', 'is_system'])
        .orderBy('is_system', 'desc')
        .orderBy('name')
        .execute();
      return Promise.all(rows.map(toRecord));
    },
    async get(id) {
      const r = await getRow(id);
      return r ? toRecord(r) : null;
    },
    async getBySlug(slug) {
      const r = await db.selectFrom('roles').select(['id', 'slug', 'name', 'description', 'is_system']).where('slug', '=', slug).executeTakeFirst();
      return r ? toRecord(r) : null;
    },
    async create(input) {
      await validateCaps(input.capabilities);
      const slug = (input.slug && slugify(input.slug)) || slugify(input.name);
      if (!slug) throw new OpenLdrError('role slug cannot be empty');
      const id = randomUUID();
      await db.insertInto('roles').values({ id, slug, name: input.name, description: input.description ?? null, is_system: false }).execute();
      await writeCaps(id, input.capabilities);
      return (await store.get(id))!;
    },
    async update(id, patch) {
      const row = await getRow(id);
      if (!row) throw new OpenLdrError(`role ${id} not found`);
      if (row.slug === LOCKED_SLUG) throw new OpenLdrError('the Administrator role cannot be modified');
      // Validate only the keys this save adds. A stored key the catalog no longer lists comes back
      // in the list the Roles page and `roles grant` send, and must not block the save.
      // The stored-set read, the check and the write run in one transaction, so the check and the
      // write see the same stored keys and a key inserted meanwhile is not lost.
      const caps = patch.capabilities;
      await db.transaction().execute(async (trx) => {
        if (caps) {
          const stored = new Set(await capsFor(id, trx));
          await validateCaps(caps.filter((c) => !stored.has(c)));
        }
        const set: Record<string, unknown> = { updated_at: sql`now()` };
        if (patch.name !== undefined) set.name = patch.name;
        if (patch.description !== undefined) set.description = patch.description;
        await trx.updateTable('roles').set(set).where('id', '=', id).execute();
        if (caps) await writeCaps(id, caps, trx);
      });
      return (await store.get(id))!;
    },
    async remove(id) {
      const row = await getRow(id);
      if (!row) return;
      if (row.is_system) throw new OpenLdrError('system roles cannot be deleted');
      // Guard: don't orphan roles.manage globally.
      const caps = await capsFor(id);
      if (caps.includes('roles.manage')) {
        const others = await db
          .selectFrom('role_capabilities')
          .select('role_id')
          .where('capability', '=', 'roles.manage')
          .where('role_id', '!=', id)
          .execute();
        if (others.length === 0) throw new OpenLdrError('cannot delete the last role granting roles.manage');
        // Role-level check above only confirms another role grants roles.manage —
        // not that anyone actually holds it. Mirror unassignRole's user-level guard
        // so deleting this role (and its user_roles) can't drop the real holder
        // count to zero.
        const remainingHolders = await manageHoldersExcludingRole(id);
        if (remainingHolders === 0) {
          throw new OpenLdrError('cannot delete a role that is the last source of roles.manage for its members');
        }
      }
      await db.deleteFrom('role_capabilities').where('role_id', '=', id).execute();
      await db.deleteFrom('user_roles').where('role_id', '=', id).execute();
      // A deleted role leaves every form's access list (design 2026-11-18-roles-scope).
      await db.deleteFrom('form_access').where('role_id', '=', id).execute();
      await db.deleteFrom('dashboard_access').where('role_id', '=', id).execute();
      await db.deleteFrom('roles').where('id', '=', id).execute();
    },
    async resolveCapabilities(subject) {
      const rows = await db
        .selectFrom('user_roles')
        .innerJoin('role_capabilities', 'role_capabilities.role_id', 'user_roles.role_id')
        .select('role_capabilities.capability')
        .where('user_roles.user_id', '=', subject)
        .execute();
      const caps = [...new Set(rows.map((r) => r.capability))];
      // A limited user loses the capabilities that read unlimited data (roles part 3), here, so
      // every route and served command refuses alike.
      const scope = await db.selectFrom('user_data_scopes').select('limited').where('subject', '=', subject).executeTakeFirst();
      return scope?.limited ? capabilitiesUnderScope(caps, { limited: true, facilities: [], districts: [], regions: [] }) : caps;
    },
    async rolesForUser(subject) {
      const rows = await db
        .selectFrom('user_roles')
        .innerJoin('roles', 'roles.id', 'user_roles.role_id')
        .select(['roles.id', 'roles.slug', 'roles.name', 'roles.description', 'roles.is_system'])
        .where('user_roles.user_id', '=', subject)
        // By place (154); role ID breaks a tie, as for roles given before 154.
        .orderBy('user_roles.position')
        .orderBy('user_roles.role_id')
        .execute();
      return Promise.all(rows.map(toRecord));
    },
    async assignRole(subject, roleId) {
      // A new role goes after the person's others, so it is never the one Studio shows (154).
      const last = await db.selectFrom('user_roles')
        .select((eb) => eb.fn.max('position').as('max'))
        .where('user_id', '=', subject)
        .executeTakeFirst();
      const position = last?.max == null ? 0 : Number(last.max) + 1;
      await db
        .insertInto('user_roles')
        .values({ user_id: subject, role_id: roleId, position })
        .onConflict((oc) => oc.columns(['user_id', 'role_id']).doNothing())
        .execute();
    },
    async unassignRole(subject, roleId) {
      const caps = await capsFor(roleId);
      if (caps.includes('roles.manage')) {
        const stillHasViaOther = await userHasManageWithout(subject, roleId);
        if (!stillHasViaOther && (await manageHolderCount()) <= 1) {
          throw new OpenLdrError('cannot remove the last user holding roles.manage');
        }
      }
      await db.deleteFrom('user_roles').where('user_id', '=', subject).where('role_id', '=', roleId).execute();
    },
    async setUserRoles(subject, roleIds) {
      // Guard computed BEFORE any mutation. We deliberately do not rely on
      // "write, check, throw-to-rollback" inside a transaction: pg-mem (the
      // harness backing these tests) does not roll back on a thrown error —
      // an insert inside trx.execute() that later throws still persists — so
      // a post-write rollback strategy is both untestable and, on any backend,
      // leaves a transient window where the invariant is violated. Instead we
      // determine up front whether the new role set would leave the system
      // with zero roles.manage holders and reject before touching the table.
      const newRoleCaps = await Promise.all(roleIds.map((id) => capsFor(id)));
      const subjectWillHaveManage = newRoleCaps.some((caps) => caps.includes('roles.manage'));
      if (!subjectWillHaveManage) {
        const otherHolders = await db
          .selectFrom('user_roles')
          .innerJoin('role_capabilities', 'role_capabilities.role_id', 'user_roles.role_id')
          .select('user_roles.user_id')
          .where('role_capabilities.capability', '=', 'roles.manage')
          .where('user_roles.user_id', '!=', subject)
          .groupBy('user_roles.user_id')
          .execute();
        if (otherHolders.length === 0) {
          throw new OpenLdrError('this change would leave no user able to manage roles');
        }
      }
      await db.transaction().execute(async (trx) => {
        await trx.deleteFrom('user_roles').where('user_id', '=', subject).execute();
        if (roleIds.length) {
          // The order given is kept: Studio sends the role it shows first (154).
          await trx.insertInto('user_roles').values(roleIds.map((r, position) => ({ user_id: subject, role_id: r, position }))).execute();
        }
      });
    },
    async seedSystemRoles() {
      const ledger = await readLedger();
      const created: string[] = [];
      const granted: CapabilityReconciliation['granted'] = [];
      const blocked: CapabilityReconciliation['blocked'] = [];

      for (const def of SYSTEM_ROLES) {
        const existing = await store.getBySlug(def.slug);
        // A custom role can hold a system slug: create() makes 'reception' from a role named
        // Reception. Granting the preset's keys to it would change a role the lab owns. Leave it
        // alone and report it. The system role is not created while the slug is taken.
        if (existing && !existing.isSystem) {
          blocked.push({ slug: def.slug, roleId: existing.id, name: existing.name });
          continue;
        }
        if (!existing) {
          const id = randomUUID();
          await db.insertInto('roles').values({ id, slug: def.slug, name: def.name, description: def.description, is_system: true }).execute();
          await writeCaps(id, def.capabilities);
          created.push(def.slug);
          continue;
        }

        // Reconcile an EXISTING role. Adding a capability to the catalog used to reach fresh
        // installs only; this is what makes it reach upgraded ones.
        //
        // lab_admin: UNCONDITIONAL. Its preset is [...CAPABILITY_KEYS] and it is the locked role —
        // update() throws for it, create() cannot collide with its slug, remove() refuses system
        // roles. No operator-facing path can revoke from it, so no operator intent exists to
        // protect and reconciling it every boot cannot destroy information. This is what repairs
        // data_exposure.manage in the field.
        //
        // Unlocked presets: LEDGER-GATED. They genuinely can be diverged, so only ever grant a key
        // the ledger has never seen — a key that has never existed cannot have been revoked.
        //
        // ⚠ ledger === null means "disabled", NOT "empty". See readLedger().
        const want =
          def.slug === LOCKED_SLUG
            ? def.capabilities
            : ledger === null
              ? []
              : def.capabilities.filter((c) => !ledger.has(c));

        const have = new Set(existing.capabilities);
        for (const capability of want) {
          if (have.has(capability)) continue;
          await db
            .insertInto('role_capabilities')
            .values({ role_id: existing.id, capability })
            .onConflict((oc) => oc.columns(['role_id', 'capability']).doNothing())
            .execute();
          granted.push({ slug: def.slug, roleId: existing.id, capability });
        }
      }

      // Only record when the ledger was actually readable. A null ledger means reconciliation
      // was DISABLED for this pass — recording keys we deliberately did not grant would burn a
      // new capability's one free grant and permanently withhold it from the unlocked presets.
      if (ledger !== null) await recordLedger();
      return { created, granted, blocked };
    },
    async diagnoseCapabilities() {
      const ledger = await readLedger();
      const known = await knownKeys();
      const ce = new Set(CAPABILITY_KEYS);
      const roles: CapabilityDiagnosis['roles'] = [];

      for (const def of SYSTEM_ROLES) {
        const existing = await store.getBySlug(def.slug);
        if (!existing) {
          roles.push({ slug: def.slug, present: false, ok: [], revoked: [], pending: [] });
          continue;
        }
        // The seed skips a custom role on a system slug (see seedSystemRoles), so its keys are the
        // lab's own, not drift from the preset.
        if (!existing.isSystem) {
          roles.push({ slug: def.slug, present: true, ok: [], revoked: [], pending: [], blocked: { roleId: existing.id, name: existing.name } });
          continue;
        }
        const have = new Set(existing.capabilities);
        const ok: string[] = [];
        const revoked: string[] = [];
        const pending: string[] = [];
        for (const c of def.capabilities) {
          if (have.has(c)) ok.push(c);
          // The locked role is reconciled UNCONDITIONALLY, so anything missing from it will be
          // granted on the next boot no matter what the ledger says. Reporting it as `revoked`
          // would be wrong twice over: nothing can revoke from lab_admin, and it is not durable.
          else if (def.slug === LOCKED_SLUG) pending.push(c);
          // Ledger unreadable → cannot prove a key is new, so report the conservative class.
          else if (ledger === null || ledger.has(c)) revoked.push(c);
          else pending.push(c);
        }
        roles.push({ slug: def.slug, present: true, ok, revoked, pending });
      }

      const rows = await db
        .selectFrom('role_capabilities')
        .innerJoin('roles', 'roles.id', 'role_capabilities.role_id')
        .select(['role_capabilities.capability as capability'])
        .execute();
      const stored = [...new Set(rows.map((r) => r.capability))];
      const kept = stored.filter((c) => !known.has(c)).sort();
      const plugin = stored.filter((c) => known.has(c) && !ce.has(c)).sort();

      return { roles, orphaned: [], kept, plugin, ledgerAvailable: ledger !== null };
    },
    async backfillUserFromRoleNames(subject, roleNames) {
      for (const name of roleNames) {
        const role = await store.getBySlug(name);
        if (role) await store.assignRole(subject, role.id);
      }
    },
    async grantAdministrator(keys) {
      const admin = await store.getBySlug(LOCKED_SLUG);
      if (!admin || !admin.isSystem) return [];
      const have = new Set(admin.capabilities);
      const granted: CapabilityReconciliation['granted'] = [];
      for (const capability of [...new Set(keys)]) {
        if (have.has(capability)) continue;
        await db
          .insertInto('role_capabilities')
          .values({ role_id: admin.id, capability })
          .onConflict((oc) => oc.columns(['role_id', 'capability']).doNothing())
          .execute();
        granted.push({ slug: LOCKED_SLUG, roleId: admin.id, capability });
      }
      return granted;
    },
  };

  return store;
}
