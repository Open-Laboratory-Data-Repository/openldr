import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mockCtx = vi.hoisted(() => ({ close: vi.fn(), receivedPlan: { get: vi.fn() }, receivedJobs: { list: vi.fn(async () => [] as unknown[]) } }));
const mocks = vi.hoisted(() => ({
  applySitePlan: vi.fn(),
  declineSitePlan: vi.fn(),
  planDifference: vi.fn(),
  approveSiteJob: vi.fn(),
  declineSiteJob: vi.fn(),
  servedCaller: vi.fn(async (): Promise<unknown> => 'local'),
  jobDeps: vi.fn((): Record<string, unknown> => ({ logger: { child: () => ({}) } })),
}));
vi.mock('@openldr/config', () => ({ loadConfig: vi.fn(() => ({})) }));
vi.mock('@openldr/bootstrap', () => {
  class StalePlanError extends Error { constructor(public revision: number) { super('stale'); this.name = 'StalePlanError'; } }
  return {
    createAppContext: vi.fn(async () => mockCtx),
    applySitePlan: mocks.applySitePlan,
    declineSitePlan: mocks.declineSitePlan,
    planDifference: mocks.planDifference,
    planDifferenceDeps: vi.fn(() => ({})),
    applyDeps: vi.fn(() => ({})),
    StalePlanError,
    approveSiteJob: mocks.approveSiteJob,
    declineSiteJob: mocks.declineSiteJob,
    jobDeps: mocks.jobDeps,
  };
});
vi.mock('./served-caller', () => ({ servedCaller: mocks.servedCaller }));
vi.mock('./cli-actor', () => ({ cliActor: () => ({ actorType: 'cli', actorId: null, actorName: 'fred' }), servedCaller: () => null }));

import { runCentralChanges, runCentralApprove, runCentralDecline, seenFingerprint, runCentralApproveJob, runCentralDeclineJob } from './central';
import { StalePlanError } from '@openldr/bootstrap';

const plan = { plugins: [{ id: 'lab-bench', version: '0.6.7' }], packs: [], settings: { syncIntervalMinutes: 30 } };
const steps = [
  { kind: 'plugin', id: 'lab-bench', from: '0.6.2', to: '0.6.7', capabilities: ['fhir:read'], problem: null },
  { kind: 'pack', id: 'lab-profile', from: null, to: '0.1.0', capabilities: [], problem: 'lab-profile@0.1.0 was not found in any enabled registry' },
  { kind: 'setting', id: 'syncIntervalMinutes', from: '15', to: '30', problem: null },
];
const result = { revision: 3, outcome: 'applied', by: 'fred', at: '2026-11-30T12:00:00.000Z', steps: [] };

let out: ReturnType<typeof vi.fn>;
let err: ReturnType<typeof vi.fn>;
const stdout = () => out.mock.calls.map((c) => c[0]).join('');
const stderr = () => err.mock.calls.map((c) => c[0]).join('');
beforeEach(() => {
  vi.clearAllMocks();
  out = vi.spyOn(process.stdout, 'write').mockImplementation(() => true) as never;
  err = vi.spyOn(process.stderr, 'write').mockImplementation(() => true) as never;
  mockCtx.receivedPlan.get.mockResolvedValue({ revision: 3, plan, receivedAt: new Date('2026-11-30T11:00:00.000Z'), state: 'waiting', result: null, resultAt: null, resultSent: false });
  mocks.planDifference.mockResolvedValue(steps);
});
afterEach(() => { out.mockRestore(); err.mockRestore(); });

describe('openldr central changes', () => {
  it('prints one line per change, with its problem and the permissions a plugin asks for', async () => {
    await expect(runCentralChanges({ json: false })).resolves.toBe(0);
    const text = stdout();
    expect(text).toContain('revision 3, waiting');
    expect(text).toContain('update plugin lab-bench 0.6.2 -> 0.6.7');
    expect(text).toContain('permissions: fhir:read');
    expect(text).toContain('install pack lab-profile 0.1.0');
    expect(text).toContain('problem: lab-profile@0.1.0 was not found in any enabled registry');
    expect(text).toContain('set syncIntervalMinutes 15 -> 30');
  });

  it('says when central has sent nothing', async () => {
    mockCtx.receivedPlan.get.mockResolvedValueOnce(undefined);
    await expect(runCentralChanges({ json: false })).resolves.toBe(0);
    expect(stdout()).toContain('central has not sent changes');
  });
});

describe('openldr central approve and decline', () => {
  it('approve applies with the permissions it shows, as the local operator', async () => {
    mocks.applySitePlan.mockResolvedValue(result);
    await expect(runCentralApprove('3', { json: false, seen: seenFingerprint(steps as never) })).resolves.toBe(0);
    expect(mocks.applySitePlan).toHaveBeenCalledWith(expect.anything(), 3, { id: null, name: 'fred', capabilities: 'all', auditActor: { actorType: 'cli', actorId: null, actorName: 'fred' } }, { 'lab-bench': ['fhir:read'] });
    expect(stdout()).toContain('applied');
  });

  it('a served caller approves with their own capabilities', async () => {
    mocks.servedCaller.mockResolvedValueOnce({ id: 'u9', roleIds: [], capabilities: ['central.approve'], dataScope: {} });
    mocks.applySitePlan.mockResolvedValue(result);
    await runCentralApprove('3', { json: false, seen: seenFingerprint(steps as never) });
    expect(mocks.applySitePlan).toHaveBeenCalledWith(expect.anything(), 3, expect.objectContaining({ capabilities: ['central.approve'] }), expect.anything());
  });

  it('a failed apply exits 1 and names the step', async () => {
    mocks.applySitePlan.mockResolvedValue({ ...result, outcome: 'failed', steps: [{ kind: 'pack', id: 'lab-profile', to: '0.1.0', ok: false, error: 'not found' }] });
    await expect(runCentralApprove('3', { json: false, seen: seenFingerprint(steps as never) })).resolves.toBe(1);
    expect(stderr()).toContain('failed at pack lab-profile 0.1.0: not found');
  });

  it('a stale revision exits 1 with a plain message', async () => {
    mocks.applySitePlan.mockRejectedValue(new StalePlanError(2));
    await expect(runCentralApprove('2', { json: false, seen: seenFingerprint(steps as never) })).resolves.toBe(1);
    expect(stderr()).toContain('this revision is no longer the current one');
  });

  it('a revision that is not a whole number exits 1', async () => {
    await expect(runCentralApprove('x', { json: false, seen: 'abc' })).resolves.toBe(1);
    expect(mocks.applySitePlan).not.toHaveBeenCalled();
  });

  it('decline declines', async () => {
    mocks.declineSitePlan.mockResolvedValue({ ...result, outcome: 'declined' });
    await expect(runCentralDecline('3', { json: false })).resolves.toBe(0);
    expect(mocks.declineSitePlan).toHaveBeenCalledWith(expect.anything(), 3, { id: null, name: 'fred', auditActor: { actorType: 'cli', actorId: null, actorName: 'fred' } });
  });
});

// Codex Task 8: approval uses the permissions the operator actually saw.
describe('openldr central approve --seen', () => {
  it('central changes prints the fingerprint to approve with', async () => {
    await runCentralChanges({ json: false });
    expect(stdout()).toContain(`openldr central approve 3 --seen ${seenFingerprint(steps as never)}`);
  });

  it('refuses when the changes now differ from what was seen, and applies nothing', async () => {
    const before = seenFingerprint(steps as never);
    mocks.planDifference.mockResolvedValueOnce([{ ...steps[0], capabilities: ['fhir:read', 'net:egress'] }, steps[1], steps[2]]);
    await expect(runCentralApprove('3', { json: false, seen: before })).resolves.toBe(1);
    expect(stderr()).toContain('the changes differ from what you saw; run openldr central changes again');
    expect(mocks.applySitePlan).not.toHaveBeenCalled();
  });

  it('refuses without --seen', async () => {
    await expect(runCentralApprove('3', { json: false })).resolves.toBe(1);
    expect(stderr()).toContain('--seen');
    expect(mocks.applySitePlan).not.toHaveBeenCalled();
  });

  it('a revision above the database integer range exits 1', async () => {
    await expect(runCentralApprove('2147483648', { json: false, seen: 'x' })).resolves.toBe(1);
    expect(mocks.applySitePlan).not.toHaveBeenCalled();
  });
});

// Codex #646: scripts read the fingerprint from --json, and a stale approve fails before any registry read.
describe('openldr central changes --json and stale approve', () => {
  it('--json includes the seen fingerprint for an open revision', async () => {
    await runCentralChanges({ json: true });
    const j = JSON.parse(stdout());
    expect(j.seen).toBe(seenFingerprint(steps as never));
  });

  it('approve of a revision that is not the current one fails before working out the changes', async () => {
    await expect(runCentralApprove('2', { json: false, seen: 'abc' })).resolves.toBe(1);
    expect(stderr()).toContain('this revision is no longer the current one');
    expect(mocks.planDifference).not.toHaveBeenCalled();
    expect(mocks.applySitePlan).not.toHaveBeenCalled();
  });

  it('approve of a revision already applied fails before working out the changes', async () => {
    mockCtx.receivedPlan.get.mockResolvedValueOnce({ revision: 3, plan, receivedAt: new Date(), state: 'applied', result, resultAt: result.at, resultSent: true });
    await expect(runCentralApprove('3', { json: false, seen: 'abc' })).resolves.toBe(1);
    expect(mocks.planDifference).not.toHaveBeenCalled();
  });
});

// Central management slice 3: user jobs from central, at the site.
describe('openldr central changes, approve-job and decline-job', () => {
  const JOB = '7f0b2c1e-3a4d-4b5c-8d9e-0f1a2b3c4d5e';
  const job = { id: JOB, kind: 'add_user', username: 'ana', role: 'tech', name: null, email: null, requestedBy: 'it-user', requestedAt: '2026-11-30T12:00:00.000Z' };
  const done = { jobId: JOB, outcome: 'done', by: 'fred', at: '2026-11-30T12:05:00.000Z', error: null, temporaryPassword: null, note: null };

  it('changes lists waiting jobs with the command to approve each', async () => {
    mockCtx.receivedJobs.list.mockResolvedValueOnce([{ id: JOB, job, receivedAt: new Date('2026-11-30T12:01:00.000Z'), state: 'waiting', result: null, resultAt: null, resultSent: false }]);
    await runCentralChanges({ json: false });
    expect(stdout()).toContain('add user ana as tech, asked by it-user');
    expect(stdout()).toContain(`openldr central approve-job ${JOB}`);
  });

  it('approve-job prints the password once, as the local operator', async () => {
    mocks.approveSiteJob.mockResolvedValue({ result: done, temporaryPassword: 'Pass2wordFirst99' });
    await expect(runCentralApproveJob(JOB, { json: false })).resolves.toBe(0);
    expect(mocks.approveSiteJob).toHaveBeenCalledWith(expect.anything(), JOB, expect.objectContaining({ name: 'fred', capabilities: 'all' }));
    expect(stdout()).toContain('Pass2wordFirst99');
    expect(stdout()).toContain('will not be shown again');
  });

  it('approve-job: a failed job, a missing permission, a stale job and a bad id exit 1', async () => {
    mocks.approveSiteJob.mockResolvedValueOnce({ result: { ...done, outcome: 'failed', error: 'there is no role tech at this site' }, temporaryPassword: null });
    await expect(runCentralApproveJob(JOB, { json: false })).resolves.toBe(1);
    expect(stderr()).toContain('there is no role tech at this site');
    mocks.approveSiteJob.mockRejectedValueOnce(Object.assign(new Error('approving this job also needs the users.manage permission'), { name: 'JobNotAllowedError' }));
    await expect(runCentralApproveJob(JOB, { json: false })).resolves.toBe(1);
    mocks.approveSiteJob.mockRejectedValueOnce(Object.assign(new Error('stale'), { name: 'StaleJobError' }));
    await expect(runCentralApproveJob(JOB, { json: false })).resolves.toBe(1);
    expect(stderr()).toContain('no longer waiting');
    await expect(runCentralApproveJob('nope', { json: false })).resolves.toBe(1);
  });

  // The CLI prints a failed job's reason itself; the approve step's own warning stays in the
  // server's log, not on the terminal as a raw JSON line.
  it('approve-job runs with a logger that keeps errors but not the job-failed warning', async () => {
    const quiet = { warn: vi.fn(), error: vi.fn() };
    const child = vi.fn(() => quiet);
    mocks.jobDeps.mockReturnValueOnce({ logger: { child } });
    mocks.approveSiteJob.mockResolvedValueOnce({ result: { ...done, outcome: 'failed', error: 'there is no role tech at this site' }, temporaryPassword: null });
    await expect(runCentralApproveJob(JOB, { json: false })).resolves.toBe(1);
    expect(child).toHaveBeenCalledWith({}, { level: 'error' });
    expect(mocks.approveSiteJob).toHaveBeenCalledWith(expect.objectContaining({ logger: quiet }), JOB, expect.anything());
  });

  it('decline-job declines', async () => {
    mocks.declineSiteJob.mockResolvedValue({ ...done, outcome: 'declined' });
    await expect(runCentralDeclineJob(JOB, { json: false })).resolves.toBe(0);
    expect(mocks.declineSiteJob).toHaveBeenCalledWith(expect.anything(), JOB, expect.objectContaining({ name: 'fred' }));
  });
});

// Central management slice 4: an OpenLDR update in the plan, in the same words as Studio.
describe('openldr central and an OpenLDR update', () => {
  const update = (first: boolean) => ({ kind: 'openldr', id: 'openldr', from: '0.1.14', to: '0.1.16', first, problem: null });

  it('lists the update last, and warns that approval restarts OpenLDR', async () => {
    mocks.planDifference.mockResolvedValue([...steps, update(false)]);
    await runCentralChanges({ json: false });
    const text = stdout();
    expect(text).toContain('- Update OpenLDR 0.1.14 to 0.1.16');
    expect(text).not.toContain('then the rest after the restart');
    expect(text).toContain('OpenLDR will restart. Sign-ins end for a few minutes.');
    expect(text.indexOf('Update OpenLDR')).toBeGreaterThan(text.indexOf('set syncIntervalMinutes'));
  });

  it('an update that must come first says the rest follows the restart', async () => {
    mocks.planDifference.mockResolvedValue([update(true), ...steps]);
    await runCentralChanges({ json: false });
    expect(stdout()).toContain('- Update OpenLDR 0.1.14 to 0.1.16, then the rest after the restart');
  });

  it('while the update runs, the revision line names the version', async () => {
    mockCtx.receivedPlan.get.mockResolvedValueOnce({ revision: 3, plan: { ...plan, openldrVersion: '0.1.16' }, receivedAt: new Date('2026-11-30T11:00:00.000Z'), state: 'updating', result: null, resultAt: null, resultSent: false });
    await runCentralChanges({ json: false });
    expect(stdout()).toContain('revision 3, Updating to 0.1.16, received');
    expect(mocks.planDifference).not.toHaveBeenCalled();
  });

  it('--json carries updatingTo while the update runs, as the route does (Codex #741)', async () => {
    mockCtx.receivedPlan.get.mockResolvedValueOnce({ revision: 3, plan: { ...plan, openldrVersion: '0.1.16' }, receivedAt: new Date('2026-11-30T11:00:00.000Z'), state: 'updating', result: null, resultAt: null, resultSent: false });
    await runCentralChanges({ json: true });
    expect(JSON.parse(stdout())).toMatchObject({ revision: 3, state: 'updating', updatingTo: '0.1.16', steps: [] });
  });

  it('a failed revision prints the failing step and its reason before the steps to retry (Codex #741)', async () => {
    const failed = { revision: 3, outcome: 'failed', by: 'fred', at: '2026-11-30T12:00:00.000Z', steps: [{ kind: 'openldr', id: 'openldr', to: '0.1.16', ok: false, error: 'OpenLDR 0.1.16 did not start within 180 seconds, so 0.1.14 was put back.' }] };
    mockCtx.receivedPlan.get.mockResolvedValueOnce({ revision: 3, plan, receivedAt: new Date('2026-11-30T11:00:00.000Z'), state: 'failed', result: failed, resultAt: failed.at, resultSent: false });
    mocks.planDifference.mockResolvedValue([update(false)]);
    await runCentralChanges({ json: false });
    const text = stdout();
    expect(text).toContain('failed at OpenLDR 0.1.16: OpenLDR 0.1.16 did not start within 180 seconds, so 0.1.14 was put back.');
    expect(text.indexOf('failed at OpenLDR')).toBeLessThan(text.indexOf('- Update OpenLDR'));
  });

  it('approve that starts an update says the rest already ran, unless the update came first', async () => {
    mocks.planDifference.mockResolvedValue([...steps, update(false)]);
    mocks.applySitePlan.mockResolvedValue({ revision: 3, outcome: 'updating', version: '0.1.16', at: '2026-11-30T12:00:00.000Z' });
    await expect(runCentralApprove('3', { json: false, seen: seenFingerprint([...steps, update(false)] as never) })).resolves.toBe(0);
    expect(stdout()).toContain('OpenLDR updates to 0.1.16 and restarts');
    expect(stdout()).not.toContain('after the restart');
  });

  it('a failed update names OpenLDR and the error', async () => {
    mocks.planDifference.mockResolvedValue([update(false)]);
    mocks.applySitePlan.mockResolvedValue({ ...result, outcome: 'failed', steps: [{ kind: 'openldr', id: 'openldr', to: '0.1.16', ok: false, error: 'not signed' }] });
    await expect(runCentralApprove('3', { json: false, seen: seenFingerprint([update(false)] as never) })).resolves.toBe(1);
    expect(stderr()).toContain('failed at OpenLDR 0.1.16: not signed');
  });
});
