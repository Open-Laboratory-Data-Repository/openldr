import { createAppContext, createCapabilityCatalog, createDbContext, recordAuditEvent } from '@openldr/bootstrap';
import { loadConfig } from '@openldr/config';
import { createRoleStore, type RoleRecord, type CapabilityDiagnosis } from '@openldr/db';
import { createPluginStore } from '@openldr/plugins';
import { cliActor } from './cli-actor';

interface JsonOpt {
  json: boolean;
}

function emit(json: boolean, payload: unknown, human: string): void {
  process.stdout.write(json ? JSON.stringify(payload, null, 2) + '\n' : human + '\n');
}

/** Validate capability keys against the catalog BEFORE calling the store: CE's capabilities plus
 *  those of active, enabled plugins (plan 2026-11-23-plugin-host-2b, ruling 3). Returns an error
 *  message for the unknown key(s), or null when every key is known. */
async function validateCaps(ctx: { capabilityCatalog: { keys(): Promise<string[]> } }, caps: string[]): Promise<string | null> {
  if (caps.length === 0) return null;
  const known = new Set(await ctx.capabilityCatalog.keys());
  const unknown = caps.filter((c) => !known.has(c));
  return unknown.length ? `unknown capability: ${unknown.join(', ')}` : null;
}

function parseCaps(raw: string | undefined): string[] {
  if (raw === undefined) return [];
  return raw
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
}

function formatRole(r: RoleRecord): string {
  const kind = r.isSystem ? 'system' : 'custom';
  const lock = r.locked ? ' locked' : '';
  return `${r.slug}\t${r.name}\t${kind}${lock}\tmembers=${r.memberCount}\tcaps=[${r.capabilities.join(', ')}]`;
}

export async function runRolesList(opts: JsonOpt): Promise<number> {
  const ctx = await createAppContext(loadConfig());
  try {
    const roles = await ctx.roles.list();
    emit(opts.json, roles, roles.map(formatRole).join('\n') || '(no roles)');
    return 0;
  } finally {
    await ctx.close();
  }
}

export async function runRolesShow(slug: string, opts: JsonOpt): Promise<number> {
  const ctx = await createAppContext(loadConfig());
  try {
    const role = await ctx.roles.getBySlug(slug);
    if (!role) {
      emit(opts.json, { error: 'role not found' }, `role ${slug} not found`);
      return 1;
    }
    emit(opts.json, role, formatRole(role));
    return 0;
  } finally {
    await ctx.close();
  }
}

export async function runRolesCreate(
  name: string,
  opts: JsonOpt & { slug?: string; desc?: string; caps?: string },
): Promise<number> {
  const capabilities = parseCaps(opts.caps);
  const ctx = await createAppContext(loadConfig());
  try {
    const capErr = await validateCaps(ctx, capabilities);
    if (capErr) {
      process.stderr.write(`${capErr}\n`);
      return 1;
    }
    let created: RoleRecord;
    try {
      created = await ctx.roles.create({ name, slug: opts.slug, description: opts.desc, capabilities });
    } catch (e) {
      process.stderr.write(`${e instanceof Error ? e.message : String(e)}\n`);
      return 1;
    }
    await recordAuditEvent(ctx, cliActor(), {
      action: 'role.create',
      entityType: 'role',
      entityId: created.id,
      after: created as unknown as Record<string, unknown>,
    });
    emit(opts.json, created, `created ${created.slug} (${created.id})`);
    return 0;
  } finally {
    await ctx.close();
  }
}

export async function runRolesEdit(
  slug: string,
  opts: JsonOpt & { name?: string; desc?: string; caps?: string },
): Promise<number> {
  const capabilities = opts.caps !== undefined ? parseCaps(opts.caps) : undefined;
  const ctx = await createAppContext(loadConfig());
  try {
    const before = await ctx.roles.getBySlug(slug);
    if (!before) {
      emit(opts.json, { error: 'role not found' }, `role ${slug} not found`);
      return 1;
    }
    if (capabilities) {
      // A key the role already holds passes, as in the store: a kept key comes back in the list.
      const capErr = await validateCaps(ctx, capabilities.filter((c) => !before.capabilities.includes(c)));
      if (capErr) {
        process.stderr.write(`${capErr}\n`);
        return 1;
      }
    }
    let after: RoleRecord;
    try {
      after = await ctx.roles.update(before.id, { name: opts.name, description: opts.desc, capabilities });
    } catch (e) {
      process.stderr.write(`${e instanceof Error ? e.message : String(e)}\n`);
      return 1;
    }
    await recordAuditEvent(ctx, cliActor(), {
      action: 'role.update',
      entityType: 'role',
      entityId: before.id,
      before: before as unknown as Record<string, unknown>,
      after: after as unknown as Record<string, unknown>,
    });
    emit(opts.json, after, `updated ${after.slug} (${after.id})`);
    return 0;
  } finally {
    await ctx.close();
  }
}

export async function runRolesDelete(slug: string, opts: JsonOpt): Promise<number> {
  const ctx = await createAppContext(loadConfig());
  try {
    const before = await ctx.roles.getBySlug(slug);
    if (!before) {
      emit(opts.json, { error: 'role not found' }, `role ${slug} not found`);
      return 1;
    }
    try {
      await ctx.roles.remove(before.id);
    } catch (e) {
      process.stderr.write(`${e instanceof Error ? e.message : String(e)}\n`);
      return 1;
    }
    await recordAuditEvent(ctx, cliActor(), {
      action: 'role.delete',
      entityType: 'role',
      entityId: before.id,
      before: before as unknown as Record<string, unknown>,
      after: null,
    });
    emit(opts.json, { ok: true, slug }, `deleted ${slug}`);
    return 0;
  } finally {
    await ctx.close();
  }
}

async function grantOrRevoke(
  slug: string,
  capability: string,
  opts: JsonOpt,
  mutate: (caps: string[]) => string[],
): Promise<number> {
  const ctx = await createAppContext(loadConfig());
  try {
    const capErr = await validateCaps(ctx, [capability]);
    const before = await ctx.roles.getBySlug(slug);
    // A key the catalog does not list, but the role already holds, is kept on purpose for a plugin.
    // Say that, rather than calling a key the role holds unknown.
    if (capErr && before?.capabilities.includes(capability)) {
      process.stderr.write(
        `${capability} is kept for a plugin: ${slug} holds it, but CE does not list it, so it cannot be granted or revoked here\n`,
      );
      return 1;
    }
    if (capErr) {
      process.stderr.write(`${capErr}\n`);
      return 1;
    }
    if (!before) {
      emit(opts.json, { error: 'role not found' }, `role ${slug} not found`);
      return 1;
    }
    const capabilities = mutate(before.capabilities);
    let after: RoleRecord;
    try {
      after = await ctx.roles.update(before.id, { capabilities });
    } catch (e) {
      process.stderr.write(`${e instanceof Error ? e.message : String(e)}\n`);
      return 1;
    }
    await recordAuditEvent(ctx, cliActor(), {
      action: 'role.update',
      entityType: 'role',
      entityId: before.id,
      before: before as unknown as Record<string, unknown>,
      after: after as unknown as Record<string, unknown>,
    });
    emit(opts.json, after, `${after.slug}: caps=[${after.capabilities.join(', ')}]`);
    return 0;
  } finally {
    await ctx.close();
  }
}

export async function runRolesGrant(slug: string, capability: string, opts: JsonOpt): Promise<number> {
  return grantOrRevoke(slug, capability, opts, (caps) => (caps.includes(capability) ? caps : [...caps, capability]));
}

export async function runRolesRevoke(slug: string, capability: string, opts: JsonOpt): Promise<number> {
  return grantOrRevoke(slug, capability, opts, (caps) => caps.filter((c) => c !== capability));
}

/** Format a capability diagnosis and decide the exit code. Pure, so the classification and exit
 *  policy are testable without a live AppContext.
 *
 *  Exit 1 for `pending` (a real backfill gap the next boot will close), for `orphaned` (a key
 *  retired from the catalog leaving rows behind), and for an unavailable ledger (reconciliation
 *  is silently disabled and `revoked` vs `pending` can no longer be told apart) — all three are
 *  states an operator should act on. Exit 0 for `revoked`: that is a deliberate decision, not a
 *  defect. Exit 0 for `kept`: a stored key the catalog does not list is kept on purpose, so a
 *  plugin that brings the key back finds the grant in place. */
export function summarizeDiagnosis(d: CapabilityDiagnosis): { lines: string[]; exitCode: number } {
  const lines: string[] = [];
  let problems = d.orphaned.length > 0 || !d.ledgerAvailable;

  if (!d.ledgerAvailable) {
    lines.push('ledger unavailable — capability reconciliation is DISABLED; revoked/pending cannot be distinguished');
  }

  for (const r of d.roles) {
    if (!r.present) {
      lines.push(`${r.slug}\tMISSING (role row absent — the next boot will create it)`);
      problems = true;
      continue;
    }
    if (r.blocked) {
      lines.push(`${r.slug}\tBLOCKED: the custom role "${r.blocked.name}" holds this slug, so the system role cannot be made. Move its people to another role and delete it, and the next boot makes the system role.`);
      problems = true;
      continue;
    }
    const bits = [`ok=${r.ok.length}`];
    if (r.revoked.length) bits.push(`revoked=[${r.revoked.join(', ')}]`);
    if (r.pending.length) {
      bits.push(`pending=[${r.pending.join(', ')}]`);
      problems = true;
    }
    lines.push(`${r.slug}\t${bits.join('\t')}`);
  }

  for (const o of d.orphaned) lines.push(`${o.slug}\torphaned=${o.capability}`);
  if (d.plugin?.length) {
    lines.push('plugin (stored, declared by an installed plugin, known):');
    for (const k of d.plugin) lines.push(`  ${k}`);
  }
  if (d.kept.length) {
    lines.push('kept (stored, not in the catalog, left in place on purpose):');
    for (const k of d.kept) lines.push(`  ${k}`);
  }
  if (!problems) lines.push('no capability drift requiring action');

  return { lines, exitCode: problems ? 1 : 0 };
}

/** Read-only: goes through `createDbContext`, never `createAppContext`. `createAppContext` calls
 *  `roles.seedSystemRoles()` on construction, which RECONCILES drift — by the time a diagnosis
 *  built on it ran, the install would already have been repaired, making `pending`/`present:false`
 *  unreachable through this command. A diagnostic that silently fixes what it was asked to report
 *  on destroys the evidence it exists to surface. */
export async function runRolesDoctor(opts: JsonOpt): Promise<number> {
  const ctx = await createDbContext(loadConfig());
  try {
    // Read-only too: the catalog only reads the plugin rows.
    const catalog = createCapabilityCatalog({ plugins: createPluginStore(ctx.internalDb) });
    const diagnosis = await createRoleStore(ctx.internalDb, { catalogKeys: () => catalog.keys() }).diagnoseCapabilities();
    const { lines, exitCode } = summarizeDiagnosis(diagnosis);
    emit(opts.json, { ...diagnosis, exitCode }, lines.join('\n'));
    return exitCode;
  } finally {
    await ctx.close();
  }
}

export async function runUserAssignRole(subject: string, slug: string, opts: JsonOpt): Promise<number> {
  const ctx = await createAppContext(loadConfig());
  try {
    const role = await ctx.roles.getBySlug(slug);
    if (!role) {
      emit(opts.json, { error: 'role not found' }, `role ${slug} not found`);
      return 1;
    }
    // A role is kept under the account's subject, or its ID when it has none, which is what sign-in
    // reads. Anything that matches no account is refused: storing it would report success and grant
    // nothing (checklist C4, 2026-12-12).
    const user = (await ctx.users.get(subject)) ?? (await ctx.users.getBySubject(subject));
    if (!user) {
      emit(opts.json, { error: 'user not found' }, `no user ${subject}. Use the ID that openldr users list shows.`);
      return 1;
    }
    const key = user.subject ?? user.id;
    try {
      await ctx.roles.assignRole(key, role.id);
    } catch (e) {
      process.stderr.write(`${e instanceof Error ? e.message : String(e)}\n`);
      return 1;
    }
    await recordAuditEvent(ctx, cliActor(), {
      action: 'user.role.assign',
      entityType: 'user',
      entityId: key,
      metadata: { roleId: role.id, slug: role.slug },
    });
    emit(opts.json, { ok: true, subject: key, slug }, `assigned ${slug} to ${subject}`);
    return 0;
  } finally {
    await ctx.close();
  }
}

export async function runUserUnassignRole(subject: string, slug: string, opts: JsonOpt): Promise<number> {
  const ctx = await createAppContext(loadConfig());
  try {
    const role = await ctx.roles.getBySlug(slug);
    if (!role) {
      emit(opts.json, { error: 'role not found' }, `role ${slug} not found`);
      return 1;
    }
    try {
      await ctx.roles.unassignRole(subject, role.id);
    } catch (e) {
      process.stderr.write(`${e instanceof Error ? e.message : String(e)}\n`);
      return 1;
    }
    await recordAuditEvent(ctx, cliActor(), {
      action: 'user.role.unassign',
      entityType: 'user',
      entityId: subject,
      metadata: { roleId: role.id, slug: role.slug },
    });
    emit(opts.json, { ok: true, subject, slug }, `unassigned ${slug} from ${subject}`);
    return 0;
  } finally {
    await ctx.close();
  }
}
