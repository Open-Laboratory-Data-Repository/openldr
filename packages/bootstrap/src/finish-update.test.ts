import { describe, it, expect, vi } from 'vitest';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { ReceivedPlanRow, ReceivedPlanStore } from '@openldr/db';
import type { PlanResult } from '@openldr/sync';
import { finishUpdate, pendingUpdateVersion, type FinishUpdateDeps } from './finish-update';
import { hasStarted, readUpdateRequest, writeStarted, writeUpdateRequest, writeUpdateResult, type UpdateRequest } from './update-files';

const NOW = new Date('2026-11-30T13:00:00.000Z');
const ATTEMPT = '7f0b2c1e-3a4d-4b5c-8d9e-0f1a2b3c4d5e';
const OLD = '11111111-1111-4111-8111-111111111111';
const plan = { plugins: [], packs: [], settings: {}, openldrVersion: '0.1.16' };
const done = [{ kind: 'plugin' as const, id: 'lab-bench', to: '0.6.7', ok: true, error: null }];
const request = (over: Partial<UpdateRequest> = {}): UpdateRequest => ({
  attempt: ATTEMPT, version: '0.1.16', from: '0.1.15', revision: 3,
  approver: { id: 'u1', name: 'site-admin', capabilities: ['central.approve'] },
  reviewed: { 'lab-bench': ['fhir:read'] }, done, then: 'finish', requestedAt: '2026-11-30T12:00:00.000Z', ...over,
});

function setup(state: ReceivedPlanRow['state'] = 'updating', over: Partial<FinishUpdateDeps> = {}) {
  const dataDir = mkdtempSync(join(tmpdir(), 'openldr-finish-update-'));
  let row: ReceivedPlanRow | undefined = { revision: 3, plan, receivedAt: NOW, state, result: null, resultAt: null, resultSent: false };
  const store = {
    get: vi.fn(async () => row),
    finish: vi.fn(async (r: number, s: 'applied' | 'declined' | 'failed', result: unknown, at: string) => {
      if (!row || r !== row.revision || !['applying', 'updating'].includes(row.state)) return false;
      row = { ...row, state: s, result, resultAt: at, resultSent: false };
      return true;
    }),
  } as unknown as ReceivedPlanStore;
  const deps: FinishUpdateDeps = {
    store, dataDir, running: '0.1.16',
    currentApprover: vi.fn(async () => ({ capabilities: ['central.approve', 'marketplace.manage'] })),
    continueApply: vi.fn(async (revision, approver, _reviewed, before) => {
      const result: PlanResult = { revision, outcome: 'applied', by: approver.name, at: NOW.toISOString(), steps: [...before, { kind: 'plugin', id: 'later', to: '1.0.0', ok: true, error: null }] };
      await store.finish(revision, 'applied', result, result.at);
      return result;
    }),
    audit: vi.fn(async () => undefined),
    exclusive: (work) => work(),
    now: () => NOW,
    ...over,
  };
  return { deps, dataDir, row: () => row };
}

describe('finishUpdate', () => {
  it('with no request and no update in progress, it does nothing', async () => {
    const { deps, row } = setup('applied');
    expect(await finishUpdate(deps, 'boot')).toBe('none');
    expect(row()!.state).toBe('applied');
  });

  it('updated, then finish: the plan is applied with the steps already run and the update', async () => {
    const { deps, dataDir, row } = setup();
    writeUpdateRequest(dataDir, request());
    expect(await finishUpdate(deps, 'listening')).toBe('applied');
    expect(row()).toMatchObject({ state: 'applied', result: { outcome: 'applied', by: 'site-admin', steps: [...done, { kind: 'openldr', id: 'openldr', to: '0.1.16', ok: true, error: null }] } });
    expect(readUpdateRequest(dataDir)).toBeNull();
    expect(deps.audit).toHaveBeenCalledWith('central.plan.apply', expect.objectContaining({ revision: 3, outcome: 'applied', attempt: ATTEMPT }), expect.objectContaining({ name: 'site-admin' }));
  });

  it('updated, then continue: the approver is checked again and the rest of the plan runs', async () => {
    const { deps, dataDir, row } = setup();
    writeUpdateRequest(dataDir, request({ then: 'continue', done: [] }));
    expect(await finishUpdate(deps, 'listening')).toBe('applied');
    expect(deps.currentApprover).toHaveBeenCalledWith(request().approver);
    expect(deps.continueApply).toHaveBeenCalledWith(3, { id: 'u1', name: 'site-admin', capabilities: ['central.approve', 'marketplace.manage'] }, request().reviewed,
      [{ kind: 'openldr', id: 'openldr', to: '0.1.16', ok: true, error: null }]);
    expect(row()!.state).toBe('applied');
  });

  it('continue with an approver who may no longer approve: nothing more runs, and the plan asks for a new approval', async () => {
    const { deps, dataDir, row } = setup('updating', { currentApprover: vi.fn(async () => ({ refused: 'the account site-admin is turned off' })) });
    writeUpdateRequest(dataDir, request({ then: 'continue', done: [] }));
    expect(await finishUpdate(deps, 'listening')).toBe('failed');
    expect(deps.continueApply).not.toHaveBeenCalled();
    expect(row()).toMatchObject({ state: 'failed', result: { steps: [
      { kind: 'openldr', ok: true },
      { kind: 'plan', id: 'changes', to: '3', ok: false, error: 'Approve again: the account site-admin is turned off' },
    ] } });
  });

  it('a rollback or a failed download for this attempt fails the plan with that reason', async () => {
    const { deps, dataDir, row } = setup('updating', { running: '0.1.15' });
    writeUpdateRequest(dataDir, request());
    writeUpdateResult(dataDir, { attempt: ATTEMPT, version: '0.1.16', from: '0.1.15', outcome: 'rolled_back', error: 'OpenLDR 0.1.16 did not start within 180 seconds, so 0.1.15 was put back.', at: NOW.toISOString() });
    expect(await finishUpdate(deps, 'boot')).toBe('failed');
    expect(row()).toMatchObject({ state: 'failed', result: { steps: [...done, { kind: 'openldr', to: '0.1.16', ok: false, error: 'OpenLDR 0.1.16 did not start within 180 seconds, so 0.1.15 was put back.' }] } });
    expect(readUpdateRequest(dataDir)).toBeNull();
  });

  it('a result for another attempt is not this one: the request waits', async () => {
    const { deps, dataDir, row } = setup('updating', { running: '0.1.15' });
    writeUpdateRequest(dataDir, request());
    writeUpdateResult(dataDir, { attempt: OLD, version: '0.1.16', from: '0.1.15', outcome: 'failed', error: 'old', at: NOW.toISOString() });
    expect(await finishUpdate(deps, 'boot')).toBe('waiting');
    expect(row()!.state).toBe('updating');
    expect(readUpdateRequest(dataDir)).not.toBeNull();
  });

  it('stopped between the state change and the request: the update did not start', async () => {
    const { deps, row } = setup();
    expect(await finishUpdate(deps, 'boot')).toBe('failed');
    expect(row()).toMatchObject({ state: 'failed', result: { steps: [{ kind: 'openldr', id: 'openldr', to: '0.1.16', ok: false, error: 'The update did not start.' }] } });
  });

  it('stopped after the request, still on the old version: left for the launcher to stop again', async () => {
    const { deps, dataDir, row } = setup('updating', { running: '0.1.15' });
    writeUpdateRequest(dataDir, request());
    expect(await finishUpdate(deps, 'boot')).toBe('waiting');
    expect(row()!.state).toBe('updating');
  });

  it('a request left over with no update in progress is removed', async () => {
    const { deps, dataDir } = setup('applied');
    writeUpdateRequest(dataDir, request());
    expect(await finishUpdate(deps, 'boot')).toBe('none');
    expect(readUpdateRequest(dataDir)).toBeNull();
  });

  it('keeps the started file of the current attempt for the helper, and removes older ones', async () => {
    const { deps, dataDir } = setup();
    writeUpdateRequest(dataDir, request());
    writeStarted(dataDir, ATTEMPT);
    writeStarted(dataDir, OLD);
    await finishUpdate(deps, 'boot');
    expect(hasStarted(dataDir, ATTEMPT)).toBe(true);
    expect(hasStarted(dataDir, OLD)).toBe(false);
  });
});

// Codex #719: the real order on one data folder. Boot leaves a success alone; only once the server
// listens is the started file written, and then the plan ends. A listen that fails writes nothing.
describe('finishUpdate, boot then listening', () => {
  it('boot keeps the request for the running version; listening writes started, then applies', async () => {
    const { deps, dataDir, row } = setup();
    writeUpdateRequest(dataDir, request());
    expect(await finishUpdate(deps, 'boot')).toBe('pending');
    expect(readUpdateRequest(dataDir)).not.toBeNull();
    expect(hasStarted(dataDir, ATTEMPT)).toBe(false);
    expect(row()!.state).toBe('updating');
    expect(await finishUpdate(deps, 'listening')).toBe('applied');
    expect(hasStarted(dataDir, ATTEMPT)).toBe(true);
    expect(readUpdateRequest(dataDir)).toBeNull();
    expect(row()!.state).toBe('applied');
  });

  it('a listen that fails after boot writes nothing; the old version then sees the rollback and fails the plan', async () => {
    const { deps, dataDir, row } = setup();
    writeUpdateRequest(dataDir, request());
    expect(await finishUpdate(deps, 'boot')).toBe('pending');
    // The new server never listens: no started file, so the helper puts 0.1.15 back.
    expect(hasStarted(dataDir, ATTEMPT)).toBe(false);
    writeUpdateResult(dataDir, { attempt: ATTEMPT, version: '0.1.16', from: '0.1.15', outcome: 'rolled_back', error: 'OpenLDR 0.1.16 did not start within 180 seconds, so 0.1.15 was put back.', at: NOW.toISOString() });
    const old = { ...deps, running: '0.1.15' };
    expect(await finishUpdate(old, 'boot')).toBe('failed');
    expect(row()).toMatchObject({ state: 'failed' });
    expect(readUpdateRequest(dataDir)).toBeNull();
  });

  it('listening does nothing for a version other than the requested one', async () => {
    const { deps, dataDir, row } = setup('updating', { running: '0.1.15' });
    writeUpdateRequest(dataDir, request());
    expect(await finishUpdate(deps, 'listening')).toBe('none');
    expect(hasStarted(dataDir, ATTEMPT)).toBe(false);
    expect(row()!.state).toBe('updating');
  });
});

describe('pendingUpdateVersion', () => {
  it('names the requested version only while it is not running and no result ended this attempt', () => {
    const { dataDir } = setup();
    expect(pendingUpdateVersion(dataDir, '0.1.15')).toBeNull();
    writeUpdateRequest(dataDir, request());
    expect(pendingUpdateVersion(dataDir, '0.1.16')).toBeNull();
    expect(pendingUpdateVersion(dataDir, '0.1.15')).toBe('0.1.16');
    writeUpdateResult(dataDir, { attempt: OLD, version: '0.1.16', from: '0.1.15', outcome: 'failed', error: 'old', at: NOW.toISOString() });
    expect(pendingUpdateVersion(dataDir, '0.1.15')).toBe('0.1.16');
    writeUpdateResult(dataDir, { attempt: ATTEMPT, version: '0.1.16', from: '0.1.15', outcome: 'failed', error: 'no download', at: NOW.toISOString() });
    expect(pendingUpdateVersion(dataDir, '0.1.15')).toBeNull();
  });
});

