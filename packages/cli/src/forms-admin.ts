import { readFileSync, writeFileSync } from 'node:fs';
import {
  createAppContext, createFormDefinition, deleteFormDefinition, duplicateFormDefinition, formBundle, formQuestionnaire,
  publishFormDefinition, recordAuditEvent, setFormDefinitionStatus, valueSetListCodes, type FormAdminResult,
} from '@openldr/bootstrap';
import { loadConfig } from '@openldr/config';
import { FormImportError, formCreateFromImport } from '@openldr/forms/pure';
import { cliActor } from './cli-actor';
import { formsCallerMayOpen } from './forms';
import { redactError } from './redact-error';
import { servedHandoff } from './served';

// `openldr forms import, publish, status, copy, delete, export and export-bundle`: the Forms page's
// actions from the command line. Each calls the same @openldr/bootstrap function as its route, so the
// checks, the saved form and the audit row match. The capability is checked by the server for a served
// run (command-meta.ts); a local run is the operator on the box.

type AppCtx = Awaited<ReturnType<typeof createAppContext>>;
type Form = { id: string; name: string; status: string; versionLabel?: string | null };

/** Open the app, run one shared function, record its audit row, and print the result or refusal. */
async function runAdmin(
  command: string,
  opts: { json: boolean },
  run: (ctx: AppCtx) => Promise<FormAdminResult>,
  done: (body: unknown) => string,
): Promise<number> {
  const ctx = await createAppContext(loadConfig());
  try {
    const r = await run(ctx);
    if (r.audit) await recordAuditEvent(ctx, cliActor(), r.audit);
    if (r.status >= 300) {
      const error = (r.body as { error?: unknown } | null)?.error;
      process.stderr.write(`forms ${command} refused: ${typeof error === 'string' ? error : `status ${r.status}`}\n`);
      return 1;
    }
    if (opts.json) process.stdout.write(JSON.stringify(r.body ?? {}, null, 2) + '\n');
    else process.stdout.write(done(r.body) + '\n');
    return 0;
  } finally {
    await ctx.close();
  }
}

/** Add a form from a definition file, as Import on the Forms page does. It lands as a draft. */
export async function runFormsImport(file: string, opts: { json: boolean }): Promise<number> {
  const refuse = (msg: string): number => { process.stderr.write(`forms import refused: ${msg}\n`); return 1; };
  let raw: unknown;
  try {
    raw = JSON.parse(readFileSync(file, 'utf8'));
  } catch (err) {
    return refuse(err instanceof SyntaxError ? `${file} is not valid JSON` : `cannot read ${file}: ${redactError(err)}`);
  }
  let input: ReturnType<typeof formCreateFromImport>;
  try {
    input = formCreateFromImport(raw);
  } catch (err) {
    if (err instanceof FormImportError) return refuse(`${file} is not a Questionnaire this can read: its items or extensions are not in the shape Export writes`);
    throw err;
  }
  if (!input) return refuse(`${file} has no form name; a form definition file has a text "name"`);
  return runAdmin('import', opts, (ctx) => createFormDefinition(ctx, input), (b) => {
    const f = b as Form;
    return `imported "${f.name}" as ${f.id} (${f.status})`;
  });
}

/** Publish the form's current draft as a new version. */
export async function runFormsPublish(id: string, opts: { json: boolean; label?: string }): Promise<number> {
  // As the route: the signed-in caller is the publisher; a local run has no user id.
  const actorId = servedHandoff()?.caller.id ?? null;
  return runAdmin('publish', opts, (ctx) => publishFormDefinition(ctx, id, { versionLabel: opts.label ?? null }, actorId), (b) => {
    const f = b as Form;
    return `published ${f.id}${f.versionLabel ? ` as ${f.versionLabel}` : ''}`;
  });
}

const STATUSES = ['draft', 'archived'] as const;

/** Set a form back to draft, or archive it. Publishing has its own command. */
export async function runFormsStatus(id: string, status: string, opts: { json: boolean; force?: boolean }): Promise<number> {
  if (!(STATUSES as readonly string[]).includes(status)) {
    process.stderr.write(`forms set-status refused: status must be ${STATUSES.join(' or ')}; use forms publish to publish\n`);
    return 1;
  }
  // Archiving deletes the form on every lab that syncs forms from here (store.ts setStatus emits a
  // deletion), so it needs --force. Back to draft changes nothing on the labs and needs none.
  if (status === 'archived' && !opts.force) {
    process.stderr.write(`refusing to archive form ${id}: labs that sync forms from here would lose it; re-run with --force\n`);
    return 1;
  }
  return runAdmin('set-status', opts, (ctx) => setFormDefinitionStatus(ctx, id, { status }), (b) => {
    const f = b as Form;
    // Archiving takes the form off every lab that syncs it from here, so say so.
    return status === 'archived'
      ? `archived ${f.id}; labs that sync forms from here stop offering it`
      : `${f.id} is now a draft`;
  });
}

/** Copy a form to a new draft. */
export async function runFormsCopy(id: string, opts: { json: boolean }): Promise<number> {
  return runAdmin('copy', opts, (ctx) => duplicateFormDefinition(ctx, id), (b) => {
    const f = b as Form;
    return `copied ${id} to "${f.name}" (${f.id})`;
  });
}

/** Delete a form. Refuses without --force, before anything is opened. */
export async function runFormsDelete(id: string, opts: { json: boolean; force: boolean }): Promise<number> {
  if (!opts.force) {
    process.stderr.write(`refusing to delete form ${id}; re-run with --force\n`);
    return 1;
  }
  return runAdmin('delete', opts, (ctx) => deleteFormDefinition(ctx, id), () => `deleted ${id}`);
}

/** Write a form as a FHIR Questionnaire, for a caller who may open it. Each list field's codes go
 *  in with it (withListCodes), so a person or a model can fill the form from the file alone. */
export async function runFormsExport(id: string, opts: { json: boolean; out: string }): Promise<number> {
  return runAdmin(
    'export',
    // The file is the export; --json prints only where it went.
    { json: false },
    async (ctx) => {
      const r = await formQuestionnaire(
        ctx, id, async (formId) => (await formsCallerMayOpen(ctx, [formId])).open.has(formId),
        { listCodes: valueSetListCodes(ctx.terminology.admin) },
      );
      if (r.status === 200) writeFileSync(opts.out, JSON.stringify(r.body, null, 2) + '\n', 'utf8');
      return r;
    },
    () => (opts.json ? JSON.stringify({ out: opts.out, id }) : `exported ${id} to ${opts.out}`),
  );
}

/** Write the form's latest published version as a form-template zip, as Export bundle does. */
export async function runFormsExportBundle(id: string, opts: { json: boolean; out: string }): Promise<number> {
  const ctx = await createAppContext(loadConfig());
  try {
    const r = await formBundle(ctx, id);
    if (r.status !== 200) {
      process.stderr.write(`forms export-bundle refused: ${r.body.error}\n`);
      return 1;
    }
    writeFileSync(opts.out, r.bytes);
    process.stdout.write(opts.json ? JSON.stringify({ out: opts.out, id, fileName: r.fileName }) + '\n' : `exported ${id} to ${opts.out}\n`);
    return 0;
  } finally {
    await ctx.close();
  }
}
