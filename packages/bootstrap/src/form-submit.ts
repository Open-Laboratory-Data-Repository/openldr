import { randomUUID } from 'node:crypto';
import { redact } from '@openldr/core';
import { FormEntryRepeat, type FormEntry, type FormEntrySaved } from '@openldr/db';
import type { ExtractionContext, FormSchema } from '@openldr/forms';
import {
  entryFacilitiesOf, entryKeyOf, extractorsForForm, isCodingAnswer, isEntityAnswer, labOrderId, linkToOrder,
  parseTestDetails, toQuestionnaire, toQuestionnaireResponse, toTransactionBundle, validateAnswers, validateReferences,
} from '@openldr/forms';
import { z } from 'zod';
import type { AppContext } from './index';
import type { FormUser } from './form-access';
import { EntrySiteError, OrderExists, repeatMessage } from './form-entries';
import { labTimeZone } from './lab-identity';
import { findCatalogBand, type ResultBand } from './result-params';
import { TEST_CATALOG_SYSTEM } from './test-catalog';

/**
 * Resolve a coding-system identifier to the canonical URL the terminology store keys on.
 *
 * A form field may name its system either way: `resolveReferenceSource` classifies both
 * `cs-url-LOINC` (the coding-system row id) and `http://loinc.org` (the canonical URL) as a
 * codesystem source. But `terminology_concepts.system` holds the canonical URL only, so passing an
 * id straight through returns zero rows forever with no error. Matching on `id` OR `url` means an
 * already-canonical URL passes through unchanged. An identifier that matches no installed system is
 * returned as-is, so the caller's own "not installed" handling still runs.
 */
export function makeCodingSystemResolver(ctx: Pick<AppContext, 'terminology'>): (system: string) => Promise<string> {
  return async (system: string): Promise<string> => {
    const systems = await ctx.terminology.admin.codingSystems.list();
    const found = systems.find((s) => s.id === system || s.url === system);
    return found?.url ?? system;
  };
}

const responseInput = z.object({
  answers: z.record(z.unknown()),
});

/** The Corlix fhir-path a capture form binds its patient/subject field to. */
const SUBJECT_FHIR_PATH = 'ServiceRequest.subject';

/**
 * Build the ExtractionContext the extractors need but a QuestionnaireResponse can't carry.
 *
 * ServiceRequestExtractor reads the subject ONLY from this context. It never looks at the
 * response's `ServiceRequest.subject`-bound answer, so without this every hand-captured order was
 * extracted with `subject: { display: 'Unknown subject' }` and `lab_requests.patient_id` projected
 * NULL. The extractor is shared with the ingest path, so the lookup lives here.
 */
function extractionContextFor(schema: FormSchema, answers: Record<string, unknown>, authored: string): ExtractionContext {
  const context: ExtractionContext = { authored };
  const subjectField = schema.fields.find((field) => field.fhirPath === SUBJECT_FHIR_PATH);
  const answer = subjectField ? answers[subjectField.id] : undefined;
  // No such field, unanswered, or a non-entity answer: leave subject undefined so the extractor's
  // own 'Unknown subject' fallback applies rather than emitting a broken ref.
  if (isEntityAnswer(answer)) {
    context.subject = { reference: answer.reference, ...(answer.display ? { display: answer.display } : {}) };
  }
  return context;
}

/** The Corlix fhir-path a Lab order binds its tests to. */
const ORDER_CODE_FHIR_PATH = 'ServiceRequest.code';

/**
 * For each catalog test on the order, the codings the extractor writes in front of it: the LOINC
 * link when there is one, then the Test code. The warehouse keeps an order's first coding, so a test
 * lands as LOINC or as its Test code, never as the internal id. The catalog is asked only when an
 * answer is a catalog test.
 */
async function catalogCodingsBefore(
  ctx: AppContext, schema: FormSchema, answers: Record<string, unknown>,
): Promise<ExtractionContext['codingsBefore']> {
  const tests: Array<{ system: string; code: string }> = [];
  for (const field of schema.fields) {
    if (field.fhirPath !== ORDER_CODE_FHIR_PATH) continue;
    const value = answers[field.id];
    for (const v of Array.isArray(value) ? value : [value]) {
      if (isCodingAnswer(v) && v.system === TEST_CATALOG_SYSTEM) tests.push({ system: v.system, code: v.code });
    }
  }
  if (tests.length === 0) return undefined;
  return ctx.testCatalog.orderCodingsFor(tests);
}

/**
 * Each typed result's band, checked against the ranges the catalog holds for that test and
 * parameter, and the matched catalog range for each one that checks out.
 *
 * The extractor is handed the CATALOG's copy of the range, never the submitted one, and
 * `findCatalogBand` refuses a wrong-typed field rather than coercing it. Skips a rejected test's
 * results, since those are never extracted. Asks the catalog only when a result carries a band.
 */
async function checkTestBands(
  ctx: AppContext, schema: FormSchema, answers: Record<string, unknown>,
): Promise<{ errors: Array<{ fieldId: string; label: string; reason: string }>; matched: Map<string, ResultBand> }> {
  const checks: Array<{ fieldId: string; label: string; testKey: string; param: { system: string; code: string }; band: unknown }> = [];
  for (const field of schema.fields) {
    if (field.fieldType !== 'testDetails') continue;
    for (const [testKey, detail] of Object.entries(parseTestDetails(answers[field.id]))) {
      if (detail.rejection) continue;
      for (const result of detail.results) {
        if (result.band) checks.push({ fieldId: field.id, label: field.displayLabel, testKey, param: result.param, band: result.band });
      }
    }
  }
  if (checks.length === 0) return { errors: [], matched: new Map() };
  const tests = [...new Set(checks.map((c) => c.testKey))].map((key) => {
    const cut = key.lastIndexOf('|');
    return { system: key.slice(0, cut), code: key.slice(cut + 1) };
  });
  const held = await ctx.testCatalog.resultParamsFor(tests, {});
  const errors: Array<{ fieldId: string; label: string; reason: string }> = [];
  const matched = new Map<string, ResultBand>();
  for (const c of checks) {
    const bands = held.find((t) => `${t.test.system}|${t.test.code}` === c.testKey)
      ?.params.find((p) => p.system === c.param.system && p.code === c.param.code)?.bands ?? [];
    const found = findCatalogBand(c.band, bands);
    if (found) {
      matched.set(`${c.testKey}#${c.param.system}|${c.param.code}`, found);
    } else {
      errors.push({
        fieldId: c.fieldId,
        label: c.label,
        reason: `The reference ranges for ${c.param.code} on ${c.testKey.slice(c.testKey.lastIndexOf('|') + 1)} changed. Reopen the test and pick a range again.`,
      });
    }
  }
  return { errors, matched };
}

/** Id of the seeded ingest graph's Persist Store node, the one that reports what it wrote. */
const PERSIST_NODE_ID = 'persist-1';

/**
 * How many resources this run actually stored, per the Persist Store node's own metadata.
 *
 * The graph is operator-editable, so the node may be renamed, removed, or never reached. Each of
 * those means "we cannot prove anything was stored", which reads as 0. This runs on the failing
 * path, so it must not add a failure of its own.
 */
function persistedCount(nodeMeta: Record<string, unknown> | undefined): number {
  const meta = nodeMeta?.[PERSIST_NODE_ID];
  if (typeof meta !== 'object' || meta === null) return 0;
  const n = (meta as { persisted?: unknown }).persisted;
  return typeof n === 'number' && Number.isFinite(n) && n > 0 ? n : 0;
}

type SubmitScope = Parameters<AppContext['formEntries']['begin']>[0]['user']['dataScope'];

/** Who is submitting. `access` is the caller's roles and capabilities for the per-form submit
 *  check, or 'local' for an operator at the machine's own shell, who is not checked. */
export interface FormSubmitter {
  id: string;
  name: string;
  /** The QuestionnaireResponse author's display: the username in the app, `cli:<OS user>` locally. */
  authorDisplay: string;
  dataScope: SubmitScope;
  access: FormUser | 'local';
}

export interface FormSubmitLog {
  error(obj: Record<string, unknown>, msg: string): void;
}

export interface FormSubmitResult {
  status: number;
  body: Record<string, unknown>;
  /** Set on a successful submit only: what the caller records in the audit log. */
  audit?: { formId: string; runId: string; response: Record<string, unknown> };
}

/**
 * Submit one entry to a form: check the caller may submit it, validate the answers, run them
 * through the ingest workflow, and settle the form entry. The route `POST /api/forms/:id/responses`
 * and `openldr forms submit` both call this, so both give the same statuses and bodies.
 *
 * A run-store insert failure still throws, as it did in the route: records may exist, so the entry
 * is settled first and the error goes to the caller's own error handling.
 */
export async function submitFormEntry(
  ctx: AppContext,
  input: {
    formId: string; body: unknown; submitter: FormSubmitter; log: FormSubmitLog;
    /** Refuse an answer keyed by an id the form has no field for. The CLI sets it, since a typo in a
     *  hand-written file would otherwise be dropped without a word. The route leaves it off. */
    refuseUnknownFields?: boolean;
  },
): Promise<FormSubmitResult> {
  const { formId, submitter, log } = input;
  // No editor bypass here: seeing every form in the builder does not mean submitting to it.
  if (submitter.access !== 'local' && !(await ctx.formAccess.maySubmit(submitter.access, formId))) {
    return { status: 403, body: { error: 'you may not submit this form' } };
  }
  const p = responseInput.safeParse(input.body);
  if (!p.success) return { status: 400, body: { error: p.error.message } };
  const f = await ctx.forms.get(formId);
  if (!f) return { status: 404, body: { error: 'not found' } };

  if (input.refuseUnknownFields) {
    const ids = new Set(f.schema.fields.map((field) => field.id));
    const unknown = Object.keys(p.data.answers).filter((key) => !ids.has(key));
    if (unknown.length > 0) {
      return {
        status: 400,
        body: { error: 'invalid answers', errors: unknown.map((key) => ({ fieldId: key, label: key, reason: 'is not a field on this form' })) },
      };
    }
  }

  // `validateAnswers` is pure and catches shape, required and options; `validateReferences` does
  // the I/O-bound existence checks.
  const shapeErrors = validateAnswers(f.schema as never, p.data.answers as never);
  if (shapeErrors.length > 0) return { status: 400, body: { error: 'invalid answers', errors: shapeErrors } };

  const referenceErrors = await validateReferences(f.schema as never, p.data.answers as never, {
    validateCode: (v) => ctx.terminology.ops.validateCode(v),
    exists: (resourceType, id) => ctx.fhirStore.exists(resourceType, id),
    // A field bound to `cs-url-LOINC` must accept an answer carrying `http://loinc.org`.
    resolveSystem: makeCodingSystemResolver(ctx),
  });
  if (referenceErrors.length > 0) return { status: 400, body: { error: 'invalid answers', errors: referenceErrors } };

  const { errors: bandErrors, matched: matchedBands } = await checkTestBands(ctx, f.schema, p.data.answers);
  if (bandErrors.length > 0) return { status: 400, body: { error: 'invalid answers', errors: bandErrors } };

  // Manual capture goes through the SAME pipeline as automated ingest, down the FHIR branch.
  // toTransactionBundle puts the QuestionnaireResponse at entry[0], so the verbatim record of what
  // was typed is persisted alongside what was derived.
  const submittedAt = new Date().toISOString();
  const response = toQuestionnaireResponse(f.schema, p.data.answers as never) as unknown as Record<string, unknown>;
  response.author = { display: submitter.authorDisplay };

  const questionnaire = toQuestionnaire(f.schema);
  const extractionContext = extractionContextFor(f.schema, p.data.answers, submittedAt);
  const codingsBefore = await catalogCodingsBefore(ctx, f.schema, p.data.answers);
  if (codingsBefore) extractionContext.codingsBefore = codingsBefore;
  if (matchedBands.size > 0) extractionContext.testBands = matchedBands;
  // Each test's order gets its fixed id from the picked facility's code, the requisition number
  // and the test, and each test's results point at it. With no number linkToOrder mints one.
  const requisition = entryKeyOf(f.schema, p.data.answers);
  if (requisition) {
    const facilityCode = entryFacilitiesOf(f.schema, p.data.answers).order?.facility?.code ?? null;
    extractionContext.orderIdFor = (test) => labOrderId(facilityCode, requisition, test);
  }
  const extracted = extractorsForForm(f.schema as never).flatMap((ex) => ex.extract(response as never, questionnaire as never, extractionContext));
  const orderIds = requisition
    ? extracted.flatMap((r) => (r.resourceType === 'ServiceRequest' && r.id ? [r.id] : []))
    : [];
  // Point every other Observation and Specimen at the orders, so lab_results.request_id fills.
  const resources = linkToOrder(extracted, randomUUID);
  if (resources.length === 0) {
    // A form that produces nothing is a form-configuration bug. Naming the bound resource type
    // says which extractor is missing.
    const boundType = f.schema.fhirResourceType ?? f.fhirResourceType;
    return {
      status: 400,
      body: {
        error: boundType
          ? boundType === 'Observation'
            ? `form produced no resources: no field on the form is flagged for Observation extraction. ` +
              'Flag at least one field with observationExtract: true and a LOINC code so ObservationExtractor can produce resources.'
            : `form produced no resources: no extractor exists for fhirResourceType '${boundType}'. ` +
              'Only Observation (fields flagged observationExtract with a code) and ServiceRequest ' +
              'are extractable; bind the form to one of those or flag its fields for Observation extraction.'
          : 'form produced no resources: the form declares no fhirResourceType and no field is flagged ' +
            'observationExtract with a code, so no extractor applies.',
        errors: [],
      },
    };
  }

  // Every record gets its id here, so the entry can name what this save stored.
  if (typeof response.id !== 'string' || !response.id) response.id = randomUUID();
  const withIds = resources.map((r) => (typeof r.id === 'string' && r.id ? r : { ...r, id: randomUUID() }));
  const responseId = response.id as string;
  const records = withIds.map((r) => ({ resourceType: r.resourceType, id: r.id as string }));

  // The entry row is written before the save, outside any transaction, so a repeated requisition
  // number is refused before anything is stored.
  let entry: FormEntry;
  try {
    entry = await ctx.formEntries.begin({
      form: { id: f.id, schema: f.schema },
      answers: p.data.answers,
      user: { id: submitter.id, name: submitter.name, dataScope: submitter.dataScope },
      orderIds,
    });
  } catch (err) {
    if (err instanceof EntrySiteError) return { status: 403, body: { error: err.message } };
    if (err instanceof OrderExists) return { status: 409, body: { error: err.message } };
    if (err instanceof FormEntryRepeat) {
      const held = err.existing;
      return {
        status: 409,
        body: {
          error: 'entry-repeat',
          message: repeatMessage(held, await labTimeZone(ctx.labIdentity)),
          entry: { id: held.id, entryKey: held.entryKey, enteredAt: held.enteredAt, enteredByName: held.enteredByName },
        },
      };
    }
    throw err;
  }

  // Settle the entry once the save is done. A completed save stored every record. A failed one
  // stored only those the FHIR store now holds. A failure here never changes the answer: the row
  // stays active with no saved records, and the log says so.
  const savedOf = (found: { resourceType: string; id: string }[], qr: boolean): FormEntrySaved =>
    ({ responseId: qr ? responseId : null, resources: found });
  const settle = async (ok: boolean, persisted: number): Promise<void> => {
    try {
      if (ok) {
        await ctx.formEntries.finish(entry.id, { ok: true, stored: savedOf(records, true) });
        return;
      }
      let qr = false;
      const found: { resourceType: string; id: string }[] = [];
      try {
        qr = await ctx.fhirStore.exists('QuestionnaireResponse', responseId);
        for (const r of records) if (await ctx.fhirStore.exists(r.resourceType, r.id)) found.push(r);
      } catch (err) {
        // The store is often down for the same reason the save failed. Not knowing what landed,
        // keep the number held: the row becomes incomplete with no records named.
        log.error({ err, entryId: entry.id }, 'could not look up what a failed save stored');
        await ctx.formEntries.finish(entry.id, { ok: false, stored: savedOf([], false), somethingStored: true });
        return;
      }
      await ctx.formEntries.finish(entry.id, {
        ok: false, stored: savedOf(found, qr), somethingStored: persisted > 0 || qr || found.length > 0,
      });
    } catch (err) {
      log.error({ err, entryId: entry.id }, 'form entry could not be settled after the save');
    }
  };

  const bundle = toTransactionBundle(response as never, withIds);
  let outcome: Awaited<ReturnType<typeof ctx.workflows.runner.runAndRecord>>;
  try {
    outcome = await ctx.workflows.runner.runAndRecord(
      'wf-ingest',
      'form',
      { method: 'POST', body: bundle, headers: {}, query: {}, __provenance: { sourceSystem: 'form-capture' } },
    );
  } catch (err) {
    // A run-store insert failure throws after the run, so records may exist. Look before freeing the number.
    await settle(false, 0);
    throw err;
  }

  if (!outcome) {
    // runAndRecord returns null when the workflow is missing or disabled: nothing ran.
    await settle(false, 0);
    return { status: 409, body: { ok: false, error: "capture pipeline unavailable: the 'wf-ingest' workflow is missing or disabled" } };
  }
  if (outcome.status !== 'completed') {
    // A failed run does NOT mean nothing was stored: `persist-1` runs before `log-1`. A retry
    // writes a second copy of the form and its results, so say what actually landed.
    const persisted = persistedCount(outcome.nodeMeta);
    await settle(false, persisted);
    // The zero case is absence of evidence, so it must not say a retry is safe.
    const message = persisted > 0
      ? `${persisted} resource(s) were stored before this submission failed. Do NOT resubmit. The orders keep their ids, but resubmitting would store a second copy of the form and its results. Quote run ${outcome.runId} when reporting this.`
      : `No stored records were reported for this run. Check run ${outcome.runId} before resubmitting.`;
    // redact, never verbatim: a Persist Store or DB-node failure can carry a connection string.
    const detail = redact(outcome.error ?? '');
    return {
      status: 500,
      body: {
        ok: false,
        runId: outcome.runId,
        correlationId: outcome.correlationId,
        status: outcome.status,
        persisted,
        message,
        // `message` LEADS `error`: the studio surfaces `body.error` and never reads `message`.
        error: detail ? `${message} (${detail})` : message,
      },
    };
  }

  if (outcome.held) {
    // The run completed, but Map to FHIR held the submission back. Not submitted: say so, with the reasons.
    const persisted = persistedCount(outcome.nodeMeta);
    await settle(false, persisted);
    const stored = persisted > 0
      ? ` ${persisted} resource(s) were stored. Do NOT resubmit the whole form; quote run ${outcome.runId}.`
      : ` Fix it and submit again.`;
    return {
      status: 422,
      body: {
        ok: false, runId: outcome.runId, correlationId: outcome.correlationId, status: outcome.status,
        held: outcome.held.count, heldReasons: outcome.held.reasons, persisted,
        error: `This submission was held back and not stored: ${outcome.held.reasons.join('; ')}.${stored}`,
      },
    };
  }

  await settle(true, 0);
  return {
    status: 201,
    body: {
      ok: true,
      runId: outcome.runId,
      correlationId: outcome.correlationId,
      resourceTypes: resources.map((r) => (r as { resourceType: string }).resourceType),
      entryId: entry.id,
    },
    audit: { formId: f.id, runId: outcome.runId, response },
  };
}
