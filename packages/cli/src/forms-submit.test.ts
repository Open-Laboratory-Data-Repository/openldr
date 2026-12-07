import { mkdtempSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

// `openldr forms submit`. The submit itself is submitFormEntry in @openldr/bootstrap, whose saves and
// refusals the route tests pin. These tests pin what the command adds: the file it reads, the caller
// it passes, the per-form submit check for a served caller (the real bootstrap rule), the audit row,
// and what it prints.
const mocks = vi.hoisted(() => ({ submit: vi.fn(), audit: vi.fn(), ctx: null as unknown }));

vi.mock('@openldr/bootstrap', async () => {
  const access = await vi.importActual<typeof import('../../bootstrap/src/form-access')>('../../bootstrap/src/form-access');
  const lists: Record<string, { open: string[]; submit: string[] }> = { 'form-locked': { open: [], submit: ['r-clerk'] } };
  const store = {
    async get(id: string) { return lists[id] ?? { open: [], submit: [] }; },
    async forForms(ids: string[]) { return new Map(ids.filter((id) => lists[id]).map((id) => [id, lists[id]!])); },
  };
  return {
    CLI_MARKER_PREFIX: 'cli:',
    formUserOf: access.formUserOf,
    submitFormEntry: mocks.submit,
    recordAuditEvent: mocks.audit,
    createAppContext: async () => {
      mocks.ctx = {
        formAccess: access.formAccess({ access: store as never }),
        users: { async get(id: string) { return id === 'u1' ? { id: 'u1', username: 'ada', displayName: 'Ada Clerk' } : null; } },
        dataScopes: { async get() { return { limited: false }; } },
        logger: { error: vi.fn(), warn: vi.fn(), info: vi.fn() },
        close: async () => {},
      };
      return mocks.ctx;
    },
  };
});
vi.mock('@openldr/config', () => ({ loadConfig: () => ({}) }));

import { runFormsSubmit } from './forms-submit';
import { resetServedHandoffForTests, setServedHandoff } from './served';

const out = () => vi.mocked(process.stdout.write).mock.calls.map((c) => String(c[0])).join('');
const err = () => vi.mocked(process.stderr.write).mock.calls.map((c) => String(c[0])).join('');

const LIMIT = { limited: true as const, facilities: ['fac-1'], districts: [], regions: [] };

function serve(capabilities: string[], roleIds: string[] = ['r-viewer']) {
  setServedHandoff({
    path: 'forms submit', argv: [], runDir: '/tmp/x', keptDirs: [],
    caller: { id: 'u1', username: 'ada', displayName: null, keyName: null, roleIds, capabilities, dataScope: LIMIT },
  });
}

function answersFile(content: string): string {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'forms-submit-'));
  const file = path.join(dir, 'answers.json');
  writeFileSync(file, content);
  return file;
}

const ANSWERS = { 'f-requisition': 'REQ-001', 'f-collected': '2026-12-07' };
const SAVED = { ok: true, runId: 'run-1', correlationId: 'c-1', resourceTypes: ['QuestionnaireResponse', 'ServiceRequest'], entryId: 'e-1' };

describe('forms submit', () => {
  beforeEach(async () => {
    vi.resetAllMocks();
    // The real check, so a served caller is refused as the route refuses them.
    const real = await vi.importActual<typeof import('../../bootstrap/src/form-submit')>('../../bootstrap/src/form-submit');
    mocks.submit.mockImplementation(async (ctx, input) => {
      if (input.submitter.access !== 'local' && !(await ctx.formAccess.maySubmit(input.submitter.access, input.formId))) {
        return real.submitFormEntry(ctx, input);
      }
      return { status: 201, body: SAVED, audit: { formId: input.formId, runId: 'run-1', response: { resourceType: 'QuestionnaireResponse' } } };
    });
    vi.spyOn(process.stdout, 'write').mockImplementation(() => true);
    vi.spyOn(process.stderr, 'write').mockImplementation(() => true);
  });
  afterEach(() => resetServedHandoffForTests());

  it('a local run submits as cli:<OS user> with no data limit and no form check, and audits it', async () => {
    const name = os.userInfo().username;
    expect(await runFormsSubmit('form-lab', answersFile(JSON.stringify(ANSWERS)), { json: false })).toBe(0);
    expect(mocks.submit).toHaveBeenCalledWith(mocks.ctx, expect.objectContaining({
      formId: 'form-lab',
      body: { answers: ANSWERS },
      refuseUnknownFields: true,
      submitter: { id: `cli:${name}`, name: `${name} (CLI)`, authorDisplay: `cli:${name}`, dataScope: { limited: false }, access: 'local' },
    }));
    expect(mocks.audit).toHaveBeenCalledWith(mocks.ctx, expect.objectContaining({ actorType: 'cli', actorName: name }), expect.objectContaining({
      action: 'form.response.submit', entityType: 'form', entityId: 'form-lab', metadata: { formId: 'form-lab', runId: 'run-1' },
    }));
    expect(out()).toContain('saved entry e-1');
    expect(out()).toContain('run run-1');
    expect(out()).toContain('records: QuestionnaireResponse, ServiceRequest');
  });

  it('a served caller submits with their own id, name, roles and data limit', async () => {
    serve(['forms.view', 'forms.submit']);
    expect(await runFormsSubmit('form-lab', answersFile(JSON.stringify(ANSWERS)), { json: false })).toBe(0);
    expect(mocks.submit).toHaveBeenCalledWith(mocks.ctx, expect.objectContaining({
      submitter: {
        id: 'u1', name: 'Ada Clerk', authorDisplay: 'ada', dataScope: LIMIT,
        access: { roleIds: ['r-viewer'], capabilities: ['forms.view', 'forms.submit'] },
      },
    }));
  });

  it('refuses a served caller who holds forms.submit but not the form\'s submit role, and audits nothing', async () => {
    serve(['forms.view', 'forms.submit'], ['r-viewer']);
    expect(await runFormsSubmit('form-locked', answersFile(JSON.stringify(ANSWERS)), { json: false })).toBe(1);
    expect(err()).toContain('forms submit refused: you may not submit this form');
    expect(mocks.audit).not.toHaveBeenCalled();
  });

  it('lets a served caller with the form\'s submit role submit it', async () => {
    serve(['forms.view', 'forms.submit'], ['r-clerk']);
    expect(await runFormsSubmit('form-locked', answersFile(JSON.stringify(ANSWERS)), { json: false })).toBe(0);
    expect(mocks.audit).toHaveBeenCalled();
  });

  it('refuses a file that is not JSON, or not one object, before opening the app', async () => {
    expect(await runFormsSubmit('form-lab', answersFile('{ nope'), { json: false })).toBe(1);
    expect(err()).toContain('is not valid JSON');
    expect(await runFormsSubmit('form-lab', answersFile('[1, 2]'), { json: false })).toBe(1);
    expect(err()).toContain('must hold one JSON object of answers');
    expect(await runFormsSubmit('form-lab', '/no/such/answers.json', { json: false })).toBe(1);
    expect(err()).toContain('cannot read /no/such/answers.json');
    expect(mocks.submit).not.toHaveBeenCalled();
  });

  it('prints each field\'s reason when the answers are refused', async () => {
    mocks.submit.mockResolvedValue({ status: 400, body: { error: 'invalid answers', errors: [{ fieldId: 'f-requisition', label: 'Requisition', reason: 'is required' }] } });
    expect(await runFormsSubmit('form-lab', answersFile('{}'), { json: false })).toBe(1);
    expect(err()).toContain('forms submit refused: invalid answers');
    expect(err()).toContain('  Requisition: is required');
    expect(mocks.audit).not.toHaveBeenCalled();
  });

  it('prints the repeat message for a requisition number already entered', async () => {
    mocks.submit.mockResolvedValue({
      status: 409,
      body: { error: 'entry-repeat', message: 'REQ-001 was already entered by Ada Clerk.', entry: { id: 'e-0' } },
    });
    expect(await runFormsSubmit('form-lab', answersFile(JSON.stringify(ANSWERS)), { json: false })).toBe(1);
    expect(err()).toContain('forms submit refused: REQ-001 was already entered by Ada Clerk.');
  });

  it('keeps the do-not-resubmit advice of a part-saved submit', async () => {
    const error = '2 resource(s) were stored before this submission failed. Do NOT resubmit. Quote run run-9 when reporting this.';
    mocks.submit.mockResolvedValue({ status: 500, body: { ok: false, runId: 'run-9', persisted: 2, message: error, error } });
    expect(await runFormsSubmit('form-lab', answersFile(JSON.stringify(ANSWERS)), { json: false })).toBe(1);
    expect(err()).toContain('Do NOT resubmit');
    expect(err()).toContain('run-9');
  });

  it('--json prints the body, saved or refused', async () => {
    expect(await runFormsSubmit('form-lab', answersFile(JSON.stringify(ANSWERS)), { json: true })).toBe(0);
    expect(JSON.parse(out())).toEqual(SAVED);
    vi.mocked(process.stdout.write).mockClear();
    mocks.submit.mockResolvedValue({ status: 404, body: { error: 'not found' } });
    expect(await runFormsSubmit('form-none', answersFile(JSON.stringify(ANSWERS)), { json: true })).toBe(1);
    expect(JSON.parse(out())).toEqual({ error: 'not found' });
  });
});
