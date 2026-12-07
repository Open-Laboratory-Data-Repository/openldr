import { describe, it, expect, vi } from 'vitest';
import { submitFormEntry, type FormSubmitter } from './form-submit';

// The route tests (apps/server forms-routes.test.ts) pin the full submit through this function. These
// pin the two things only a non-route caller reaches: a local caller skips the per-form check, and
// any other caller is checked before the body is read or the form is looked up.

const log = { error: vi.fn() };

function ctxWith(maySubmit: boolean, form: unknown = null) {
  return {
    formAccess: { maySubmit: vi.fn(async () => maySubmit) },
    forms: { get: vi.fn(async () => form) },
  };
}

// Two known fields. Shape checks are skipped for the typo case because the refusal comes first.
const FORM = {
  id: 'f1',
  schema: { fields: [{ id: 'f-requisition', fieldType: 'text', displayLabel: 'Requisition' }, { id: 'f-notes', fieldType: 'text', displayLabel: 'Notes' }], sections: [] },
};

const served: FormSubmitter = {
  id: 'u1', name: 'Ada', authorDisplay: 'ada', dataScope: { limited: false },
  access: { roleIds: ['r-viewer'], capabilities: ['forms.view', 'forms.submit'] },
};

describe('submitFormEntry', () => {
  it('refuses a caller the form does not take before reading the body or the form', async () => {
    const ctx = ctxWith(false);
    const result = await submitFormEntry(ctx as never, { formId: 'f1', body: 'not even an object', submitter: served, log });
    expect(result).toEqual({ status: 403, body: { error: 'you may not submit this form' } });
    expect(ctx.formAccess.maySubmit).toHaveBeenCalledWith(served.access, 'f1');
    expect(ctx.forms.get).not.toHaveBeenCalled();
  });

  it('does not check a local caller, and goes on to read the body and the form', async () => {
    const ctx = ctxWith(false);
    const local: FormSubmitter = { ...served, access: 'local' };
    expect(await submitFormEntry(ctx as never, { formId: 'f1', body: { answers: {} }, submitter: local, log }))
      .toEqual({ status: 404, body: { error: 'not found' } });
    expect(ctx.formAccess.maySubmit).not.toHaveBeenCalled();
    expect(ctx.forms.get).toHaveBeenCalledWith('f1');
  });

  it('answers a body with no answers object with a 400', async () => {
    const ctx = ctxWith(true);
    const result = await submitFormEntry(ctx as never, { formId: 'f1', body: { answers: 'x' }, submitter: served, log });
    expect(result.status).toBe(400);
    expect(ctx.forms.get).not.toHaveBeenCalled();
  });

  it('refuses a mistyped field id beside valid answers when asked, before anything is saved', async () => {
    const ctx = ctxWith(true, FORM);
    const result = await submitFormEntry(ctx as never, {
      formId: 'f1', body: { answers: { 'f-requisition': 'REQ-1', 'f-ntoes': 'typo' } }, submitter: served, log, refuseUnknownFields: true,
    });
    expect(result).toEqual({
      status: 400,
      body: { error: 'invalid answers', errors: [{ fieldId: 'f-ntoes', label: 'f-ntoes', reason: 'is not a field on this form' }] },
    });
  });
});
