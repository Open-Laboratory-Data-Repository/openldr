import { describe, it, expect } from 'vitest';
import { mkdtempSync, readdirSync, writeFileSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  readUpdateRequest, readUpdateRequestFile, writeUpdateRequest, readUpdateResult, writeUpdateResult, clearUpdateRequest,
  writeStarted, hasStarted, clearStartedExcept, type UpdateRequest, type UpdateResult,
} from './update-files';

const ATTEMPT = '7f0b2c1e-3a4d-4b5c-8d9e-0f1a2b3c4d5e';
const request = (over: Partial<UpdateRequest> = {}): UpdateRequest => ({
  attempt: ATTEMPT, version: '0.1.16', from: '0.1.15', revision: 3,
  approver: { id: 'u1', name: 'site-admin', capabilities: ['central.approve', 'marketplace.manage'] },
  reviewed: { 'lab-bench': ['fhir:read'] }, done: [], then: 'finish', requestedAt: '2026-11-30T12:00:00.000Z', ...over,
});
const result = (over: Partial<UpdateResult> = {}): UpdateResult => ({
  attempt: ATTEMPT, version: '0.1.16', from: '0.1.15', outcome: 'rolled_back', error: 'did not start', at: '2026-11-30T12:05:00.000Z', ...over,
});
const dir = () => mkdtempSync(join(tmpdir(), 'openldr-update-files-'));

describe('update files', () => {
  it('a request and a result round trip, and a write leaves no temporary file', () => {
    const d = dir();
    writeUpdateRequest(d, request());
    writeUpdateResult(d, result());
    expect(readUpdateRequest(d)).toEqual(request());
    expect(readUpdateResult(d)).toEqual(result());
    expect(readdirSync(join(d, 'update')).sort()).toEqual(['request.json', 'result.json']);
  });

  it('a missing or malformed file reads as null', () => {
    const d = dir();
    expect(readUpdateRequest(d)).toBeNull();
    expect(readUpdateResult(d)).toBeNull();
    mkdirSync(join(d, 'update'), { recursive: true });
    writeFileSync(join(d, 'update', 'request.json'), '{ not json');
    writeFileSync(join(d, 'update', 'result.json'), JSON.stringify({ ...result(), outcome: 'updated' }));
    expect(readUpdateRequest(d)).toBeNull();
    // 'updated' is not a result: success is the started file, written by the new server.
    expect(readUpdateResult(d)).toBeNull();
    writeFileSync(join(d, 'update', 'request.json'), JSON.stringify({ ...request(), version: 'latest' }));
    expect(readUpdateRequest(d)).toBeNull();
    writeFileSync(join(d, 'update', 'request.json'), JSON.stringify({ ...request(), attempt: '../x' }));
    expect(readUpdateRequest(d)).toBeNull();
  });

  it('the started file is per attempt, and clearing keeps only the one asked for', () => {
    const d = dir();
    const other = '11111111-1111-4111-8111-111111111111';
    writeStarted(d, other);
    writeStarted(d, ATTEMPT);
    expect(hasStarted(d, ATTEMPT)).toBe(true);
    clearStartedExcept(d, ATTEMPT);
    expect(hasStarted(d, ATTEMPT)).toBe(true);
    expect(hasStarted(d, other)).toBe(false);
    clearStartedExcept(d, null);
    expect(hasStarted(d, ATTEMPT)).toBe(false);
  });

  it('clearing the request leaves the started files for the helper', () => {
    const d = dir();
    writeUpdateRequest(d, request());
    writeUpdateResult(d, result());
    writeStarted(d, ATTEMPT);
    clearUpdateRequest(d);
    expect(readUpdateRequest(d)).toBeNull();
    expect(readUpdateResult(d)).toBeNull();
    expect(hasStarted(d, ATTEMPT)).toBe(true);
  });

  // Codex Task 4 finding 1: scoped permission labels hold serialized lists, so they can be long.
  it('a long permission label round trips, and a request its own reader would refuse is never left behind', () => {
    const d = dir();
    const label = `emit-fhir (resourceTypes: [${'"Patient", '.repeat(150)}"Observation"])`;
    expect(label.length).toBeGreaterThan(200);
    writeUpdateRequest(d, request({ reviewed: { 'lab-bench': [label] } }));
    expect(readUpdateRequest(d)!.reviewed['lab-bench']).toEqual([label]);
    expect(() => writeUpdateRequest(d, request({ version: 'latest' }))).toThrow(/could not be read back/);
    expect(readUpdateRequest(d)).not.toBeNull(); // the earlier good request is untouched
    expect(readdirSync(join(d, 'update'))).toEqual(['request.json']);
  });

  // Codex #727: Windows PowerShell 5.1 writes UTF-8 with a byte order mark. A result from the Windows
  // helper must still read, or the old launcher would retry an update that already failed.
  it('a result written with a UTF-8 byte order mark still reads', () => {
    const d = dir();
    mkdirSync(join(d, 'update'), { recursive: true });
    writeFileSync(join(d, 'update', 'result.json'), `\uFEFF${JSON.stringify(result())}`);
    expect(readUpdateResult(d)).toEqual(result());
  });
});

// Central management slice 5: the Docker helper reads request.json with the same validator as the
// api, and tells an absent file from one that does not read (Codex #755 B, #774).
describe('readUpdateRequestFile', () => {
  const dir = () => mkdtempSync(join(tmpdir(), 'openldr-request-file-'));
  const put = (d: string, body: unknown) => {
    mkdirSync(join(d, 'update'), { recursive: true });
    writeFileSync(join(d, 'update', 'request.json'), typeof body === 'string' ? body : JSON.stringify(body));
  };
  const good = {
    attempt: '7f0b2c1e-3a4d-4b5c-8d9e-0f1a2b3c4d5e', version: '0.1.16', from: '0.1.15', revision: 3,
    approver: { id: 'u1', name: 'site-admin', capabilities: ['central.approve'] }, reviewed: {}, done: [], then: 'finish', requestedAt: '2026-11-30T12:00:00.000Z',
  };

  it('is absent with no file, and accepts and refuses exactly what readUpdateRequest does', () => {
    const d = dir();
    expect(readUpdateRequestFile(d)).toEqual({ kind: 'absent' });
    const cases: unknown[] = [
      good,
      { ...good, version: '1234567890.0.0' },
      { ...good, version: '../0.1.16' },
      { ...good, attempt: 'not-a-uuid' },
      { ...good, approver: undefined },
      { ...good, then: 'later' },
      { ...good, done: 'x' },
      'not json',
      [],
    ];
    for (const c of cases) {
      put(d, c);
      const strict = readUpdateRequest(d);
      const file = readUpdateRequestFile(d);
      expect(file.kind).toBe(strict ? 'ok' : 'invalid');
      if (file.kind === 'ok') expect(file.req).toEqual(strict);
    }
  });
});

