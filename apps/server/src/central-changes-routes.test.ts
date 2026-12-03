import { beforeEach, describe, expect, it, vi } from 'vitest';
import Fastify from 'fastify';

// The bootstrap functions behind these routes are tested on their own (apply-site-plan.test.ts,
// plan-difference.test.ts). Here only the HTTP layer: who may call, what goes in, what comes out.
const mocks = vi.hoisted(() => ({
  applySitePlan: vi.fn(),
  declineSitePlan: vi.fn(),
  planDifference: vi.fn(),
  approveSiteJob: vi.fn(),
  declineSiteJob: vi.fn(),
}));
vi.mock('@openldr/bootstrap', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@openldr/bootstrap')>();
  return {
    ...actual,
    applySitePlan: mocks.applySitePlan,
    declineSitePlan: mocks.declineSitePlan,
    planDifference: mocks.planDifference,
    applyDeps: vi.fn(() => ({})),
    planDifferenceDeps: vi.fn(() => ({})),
    approveSiteJob: mocks.approveSiteJob,
    declineSiteJob: mocks.declineSiteJob,
    jobDeps: vi.fn(() => ({})),
  };
});
import { StalePlanError, StaleJobError, JobBusyError, JobNotAllowedError } from '@openldr/bootstrap';
import { registerCentralChangesRoutes } from './central-changes-routes';

const plan = { plugins: [{ id: 'lab-bench', version: '0.6.7' }], packs: [], settings: {} };
const steps = [{ kind: 'plugin', id: 'lab-bench', from: null, to: '0.6.7', capabilities: [], problem: null }];
const result = { revision: 3, outcome: 'applied', by: 'site-admin', at: '2026-11-30T12:00:00.000Z', steps: [] };

let row: Record<string, unknown> | undefined;
let jobRows: Record<string, unknown>[] = [];
const planTrigger = vi.fn();
const ctx = {
  receivedPlan: { get: async () => row }, receivedJobs: { list: async () => jobRows }, logger: { warn() {}, error() {}, info() {}, debug() {} },
  syncRuntime: { planWorker: () => ({ trigger: planTrigger }) },
} as never;

function app(capabilities: string[]) {
  const a = Fastify();
  a.addHook('onRequest', async (req) => {
    req.user = { id: 'u1', username: 'site-admin', displayName: null, roles: [], capabilities };
  });
  registerCentralChangesRoutes(a, ctx);
  return a;
}

beforeEach(() => {
  vi.clearAllMocks();
  jobRows = [];
  row = { revision: 3, plan, receivedAt: new Date('2026-11-30T11:00:00.000Z'), state: 'waiting', result: null, resultAt: null, resultSent: false };
  mocks.planDifference.mockResolvedValue(steps);
});

describe('central changes routes', () => {
  it('403 without central.approve on all three', async () => {
    const a = app(['marketplace.manage']);
    expect((await a.inject({ method: 'GET', url: '/api/central-changes' })).statusCode).toBe(403);
    expect((await a.inject({ method: 'POST', url: '/api/central-changes/3/approve' })).statusCode).toBe(403);
    expect((await a.inject({ method: 'POST', url: '/api/central-changes/3/decline' })).statusCode).toBe(403);
  });

  it('GET with no plan says so', async () => {
    row = undefined;
    const res = await app(['central.approve']).inject({ method: 'GET', url: '/api/central-changes' });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ revision: null, jobs: [] });
  });

  it('GET lists the changes of a waiting revision', async () => {
    const res = await app(['central.approve']).inject({ method: 'GET', url: '/api/central-changes' });
    expect(res.json()).toEqual({ revision: 3, receivedAt: '2026-11-30T11:00:00.000Z', state: 'waiting', steps, result: null, jobs: [] });
  });

  it('GET of an applied revision shows its result and works out no changes', async () => {
    row = { ...row!, state: 'applied', result, resultAt: result.at };
    const res = await app(['central.approve']).inject({ method: 'GET', url: '/api/central-changes' });
    expect(res.json()).toMatchObject({ revision: 3, state: 'applied', steps: [], result });
    expect(mocks.planDifference).not.toHaveBeenCalled();
  });

  it('GET of an updating revision names the version it updates to, and works out no changes (slice 4)', async () => {
    row = { ...row!, plan: { ...plan, openldrVersion: '0.1.16' }, state: 'updating' };
    const res = await app(['central.approve']).inject({ method: 'GET', url: '/api/central-changes' });
    expect(res.json()).toMatchObject({ revision: 3, state: 'updating', updatingTo: '0.1.16', steps: [] });
    expect(mocks.planDifference).not.toHaveBeenCalled();
  });

  it("approve passes the approver's capabilities, and returns the result", async () => {
    mocks.applySitePlan.mockResolvedValue(result);
    const res = await app(['central.approve', 'marketplace.manage']).inject({ method: 'POST', url: '/api/central-changes/3/approve', payload: { reviewed: { 'lab-bench': ['fhir:read'] } } });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual(result);
    expect(mocks.applySitePlan).toHaveBeenCalledWith(expect.anything(), 3, { id: 'u1', name: 'site-admin', capabilities: ['central.approve', 'marketplace.manage'] }, { 'lab-bench': ['fhir:read'] });
  });

  it('approve refuses a reviewed map that is not plugin id to permission list', async () => {
    const res = await app(['central.approve']).inject({ method: 'POST', url: '/api/central-changes/3/approve', payload: { reviewed: { 'lab-bench': 'fhir:read' } } });
    expect(res.statusCode).toBe(400);
    expect(mocks.applySitePlan).not.toHaveBeenCalled();
  });

  it('a stale revision gives 409 stale; while applying, 409 busy', async () => {
    mocks.applySitePlan.mockRejectedValue(new StalePlanError(2));
    const stale = await app(['central.approve']).inject({ method: 'POST', url: '/api/central-changes/2/approve' });
    expect(stale.statusCode).toBe(409);
    expect(stale.json()).toEqual({ error: 'stale' });
    row = { ...row!, state: 'applying' };
    mocks.declineSitePlan.mockRejectedValue(new StalePlanError(3));
    const busy = await app(['central.approve']).inject({ method: 'POST', url: '/api/central-changes/3/decline' });
    expect(busy.statusCode).toBe(409);
    expect(busy.json()).toEqual({ error: 'busy' });
  });

  it('decline returns the result', async () => {
    mocks.declineSitePlan.mockResolvedValue({ ...result, outcome: 'declined' });
    const res = await app(['central.approve']).inject({ method: 'POST', url: '/api/central-changes/3/decline' });
    expect(res.statusCode).toBe(200);
    expect(mocks.declineSitePlan).toHaveBeenCalledWith(expect.anything(), 3, { id: 'u1', name: 'site-admin' });
  });

  it('a revision above the database integer range is 400 on both actions', async () => {
    for (const action of ['approve', 'decline']) {
      const res = await app(['central.approve']).inject({ method: 'POST', url: `/api/central-changes/2147483648/${action}` });
      expect(res.statusCode, action).toBe(400);
    }
    expect(mocks.applySitePlan).not.toHaveBeenCalled();
    expect(mocks.declineSitePlan).not.toHaveBeenCalled();
  });

  it('a revision that is not a positive whole number is 400', async () => {
    const res = await app(['central.approve']).inject({ method: 'POST', url: '/api/central-changes/abc/approve' });
    expect(res.statusCode).toBe(400);
  });

  // Central management slice 3: user jobs from central.
  describe('jobs', () => {
    const JOB = '7f0b2c1e-3a4d-4b5c-8d9e-0f1a2b3c4d5e';
    const job = { id: JOB, kind: 'reset_password', username: 'ana', role: null, name: null, email: null, requestedBy: 'it', requestedAt: '2026-11-30T12:00:00.000Z' };
    const done = { jobId: JOB, outcome: 'done', by: 'site-admin', at: '2026-11-30T12:05:00.000Z', error: null, temporaryPassword: null, note: null };

    it('GET lists the received jobs, never a password, beside the plan', async () => {
      jobRows = [{ id: JOB, job, receivedAt: new Date('2026-11-30T12:01:00.000Z'), state: 'waiting', result: null, resultAt: null, resultSent: false }];
      const res = await app(['central.approve']).inject({ method: 'GET', url: '/api/central-changes' });
      expect(res.json().jobs).toEqual([{ id: JOB, job, receivedAt: '2026-11-30T12:01:00.000Z', state: 'waiting', result: null }]);
    });

    it('approve returns the result and the password once, not cached; decline returns the result', async () => {
      mocks.approveSiteJob.mockResolvedValue({ result: done, temporaryPassword: 'Pass2wordFirst99' });
      const res = await app(['central.approve', 'users.reset_password']).inject({ method: 'POST', url: `/api/central-changes/jobs/${JOB}/approve` });
      expect(res.statusCode).toBe(200);
      expect(res.json()).toEqual({ result: done, temporaryPassword: 'Pass2wordFirst99' });
      expect(res.headers['cache-control']).toBe('no-store');
      expect(mocks.approveSiteJob).toHaveBeenCalledWith(expect.anything(), JOB, { id: 'u1', name: 'site-admin', capabilities: ['central.approve', 'users.reset_password'] });
      mocks.declineSiteJob.mockResolvedValue({ ...done, outcome: 'declined' });
      const dec = await app(['central.approve']).inject({ method: 'POST', url: `/api/central-changes/jobs/${JOB}/decline` });
      expect(dec.json()).toMatchObject({ outcome: 'declined' });
    });

    it('403 without central.approve or without the user permission; 409 stale or busy; 400 for a bad id', async () => {
      expect((await app(['users.manage']).inject({ method: 'POST', url: `/api/central-changes/jobs/${JOB}/approve` })).statusCode).toBe(403);
      mocks.approveSiteJob.mockRejectedValueOnce(new JobNotAllowedError('users.reset_password'));
      const notAllowed = await app(['central.approve']).inject({ method: 'POST', url: `/api/central-changes/jobs/${JOB}/approve` });
      expect(notAllowed.statusCode).toBe(403);
      expect(notAllowed.json()).toEqual({ error: 'approving this job also needs the users.reset_password permission' });
      mocks.approveSiteJob.mockRejectedValueOnce(new StaleJobError(JOB));
      expect((await app(['central.approve']).inject({ method: 'POST', url: `/api/central-changes/jobs/${JOB}/approve` })).json()).toEqual({ error: 'stale' });
      mocks.approveSiteJob.mockRejectedValueOnce(new JobBusyError());
      expect((await app(['central.approve']).inject({ method: 'POST', url: `/api/central-changes/jobs/${JOB}/approve` })).json()).toEqual({ error: 'busy' });
      expect((await app(['central.approve']).inject({ method: 'POST', url: '/api/central-changes/jobs/not-a-uuid/approve' })).statusCode).toBe(400);
      expect((await app(['central.approve']).inject({ method: 'POST', url: '/api/central-changes/jobs/not-a-uuid/decline' })).statusCode).toBe(400);
    });
  });
});

// After a site admin decides, the result goes to central at once, not at the next sync: the route
// wakes the site's plan worker, which sends results first.
describe('a decision sends its result to central at once', () => {
  const JOB = '7f0b2c1e-3a4d-4b5c-8d9e-0f1a2b3c4d5e';
  const done = { jobId: JOB, outcome: 'done', by: 'site-admin', at: '2026-11-30T12:05:00.000Z', error: null, temporaryPassword: null, note: null };

  it('approving or declining a job wakes the plan worker', async () => {
    mocks.approveSiteJob.mockResolvedValue({ result: done, temporaryPassword: null });
    await app(['central.approve']).inject({ method: 'POST', url: `/api/central-changes/jobs/${JOB}/approve` });
    expect(planTrigger).toHaveBeenCalledTimes(1);
    mocks.declineSiteJob.mockResolvedValue({ ...done, outcome: 'declined' });
    await app(['central.approve']).inject({ method: 'POST', url: `/api/central-changes/jobs/${JOB}/decline` });
    expect(planTrigger).toHaveBeenCalledTimes(2);
  });

  it('approving or declining a plan wakes the plan worker', async () => {
    mocks.applySitePlan.mockResolvedValue(result);
    await app(['central.approve']).inject({ method: 'POST', url: '/api/central-changes/3/approve', payload: {} });
    expect(planTrigger).toHaveBeenCalledTimes(1);
    mocks.declineSitePlan.mockResolvedValue({ ...result, outcome: 'declined' });
    await app(['central.approve']).inject({ method: 'POST', url: '/api/central-changes/3/decline' });
    expect(planTrigger).toHaveBeenCalledTimes(2);
  });

  it('a refused decision wakes nothing', async () => {
    mocks.approveSiteJob.mockRejectedValueOnce(new StaleJobError(JOB));
    await app(['central.approve']).inject({ method: 'POST', url: `/api/central-changes/jobs/${JOB}/approve` });
    mocks.applySitePlan.mockRejectedValueOnce(new StalePlanError(2));
    await app(['central.approve']).inject({ method: 'POST', url: '/api/central-changes/2/approve', payload: {} });
    expect(planTrigger).not.toHaveBeenCalled();
  });
});
