import { readFileSync } from 'node:fs';
import { CLI_MARKER_PREFIX, createAppContext, recordAuditEvent, submitFormEntry, type FormSubmitter } from '@openldr/bootstrap';
import { loadConfig } from '@openldr/config';
import { EVERYTHING } from '@openldr/rbac';
import { cliActor } from './cli-actor';
import { redactError } from './redact-error';
import { servedCaller } from './served-caller';
import { servedHandoff } from './served';

// `openldr forms submit`: save one entry to a form, as POST /api/forms/:id/responses does. Both call
// submitFormEntry in @openldr/bootstrap, so the checks, the saved records and the refusals are the
// same. A served run is the signed-in caller: the server has checked forms.submit (command-meta.ts),
// and the form's own submit roles and the caller's data limit apply here. A local run is the operator
// on the box: no data limit, and every form takes the entry.

type AppCtx = Awaited<ReturnType<typeof createAppContext>>;

/** The submitter as the route builds one, or null for a served caller who cannot be found. */
async function submitterOf(ctx: AppCtx): Promise<FormSubmitter | null> {
  const caller = await servedCaller(ctx);
  if (caller === 'local') {
    const name = cliActor().actorName;
    // A local run has no user id, so the entry records `cli:<OS user>`, which the entries service
    // names `<OS user> (CLI)` without a users lookup.
    const marker = `${CLI_MARKER_PREFIX}${name}`;
    // The entries list shows `name` as it is stored, so it carries the same ` (CLI)` the marker gets.
    return { id: marker, name: `${name} (CLI)`, authorDisplay: marker, dataScope: EVERYTHING, access: 'local' };
  }
  if (!caller) return null;
  const username = servedHandoff()?.caller.username ?? caller.id;
  const user = await ctx.users.get(caller.id);
  return {
    id: caller.id,
    name: user?.displayName || username,
    authorDisplay: username,
    dataScope: caller.dataScope,
    access: { roleIds: caller.roleIds, capabilities: caller.capabilities },
  };
}

/** The refusal as lines a person can act on: the error, each field's reason, and the advice. */
function refusalLines(status: number, body: Record<string, unknown>): string[] {
  const lines: string[] = [];
  const error = typeof body.error === 'string' ? body.error : `status ${status}`;
  const message = typeof body.message === 'string' ? body.message : undefined;
  // A repeated requisition number says so in `message`; `error` is only its code.
  lines.push(error === 'entry-repeat' && message ? message : error);
  if (Array.isArray(body.errors)) {
    for (const e of body.errors as Array<{ label?: unknown; fieldId?: unknown; reason?: unknown }>) {
      lines.push(`  ${String(e.label || e.fieldId || '')}: ${String(e.reason ?? '')}`);
    }
  }
  return lines;
}

export async function runFormsSubmit(formId: string, answersFile: string, opts: { json: boolean }): Promise<number> {
  const refuse = (msg: string): number => { process.stderr.write(`forms submit refused: ${msg}\n`); return 1; };
  let answers: unknown;
  try {
    answers = JSON.parse(readFileSync(answersFile, 'utf8'));
  } catch (err) {
    return refuse(err instanceof SyntaxError ? `${answersFile} is not valid JSON` : `cannot read ${answersFile}: ${redactError(err)}`);
  }
  if (typeof answers !== 'object' || answers === null || Array.isArray(answers)) {
    return refuse(`${answersFile} must hold one JSON object of answers, keyed by field id`);
  }

  const ctx = await createAppContext(loadConfig());
  try {
    const submitter = await submitterOf(ctx);
    // As the route: a caller who cannot be found may not submit.
    if (!submitter) return refuse('you may not submit this form');
    const result = await submitFormEntry(ctx, { formId, body: { answers }, submitter, log: ctx.logger, refuseUnknownFields: true });
    if (result.audit) {
      await recordAuditEvent(ctx, cliActor(), {
        action: 'form.response.submit', entityType: 'form', entityId: result.audit.formId,
        before: null, after: result.audit.response, metadata: { formId: result.audit.formId, runId: result.audit.runId },
      });
    }
    const ok = result.status >= 200 && result.status < 300;
    if (opts.json) {
      process.stdout.write(JSON.stringify(result.body, null, 2) + '\n');
      return ok ? 0 : 1;
    }
    if (!ok) {
      process.stderr.write(refusalLines(result.status, result.body).map((l, i) => (i === 0 ? `forms submit refused: ${l}` : l)).join('\n') + '\n');
      return 1;
    }
    const body = result.body as { entryId?: string; runId?: string; resourceTypes?: string[] };
    process.stdout.write([
      `saved entry ${body.entryId ?? ''}`,
      `run ${body.runId ?? ''}`,
      `records: ${(body.resourceTypes ?? []).join(', ')}`,
    ].join('\n') + '\n');
    return 0;
  } finally {
    await ctx.close();
  }
}
