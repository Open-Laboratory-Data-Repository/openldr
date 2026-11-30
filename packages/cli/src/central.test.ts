import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mockCtx = vi.hoisted(() => ({ close: vi.fn(), receivedPlan: { get: vi.fn() } }));
const mocks = vi.hoisted(() => ({
  applySitePlan: vi.fn(),
  declineSitePlan: vi.fn(),
  planDifference: vi.fn(),
  servedCaller: vi.fn(async (): Promise<unknown> => 'local'),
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
  };
});
vi.mock('./served-caller', () => ({ servedCaller: mocks.servedCaller }));
vi.mock('./cli-actor', () => ({ cliActor: () => ({ actorType: 'cli', actorId: null, actorName: 'fred' }), servedCaller: () => null }));

import { runCentralChanges, runCentralApprove, runCentralDecline, seenFingerprint } from './central';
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
