import { describe, it, expect } from 'vitest';
import { existsSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { markAppStarted, writeAppOnlyRequest } from './app-only';
import { readUpdateAttempt } from './run-update';

const ATTEMPT = '7f0b2c1e-3a4d-4b5c-8d9e-0f1a2b3c4d5e';
const dir = () => mkdtempSync(join(tmpdir(), 'openldr-app-only-'));

// Central management slice 4: a desktop app in connect mode updates only itself. It has no server and
// no plan, so it writes its own request in its own folder, and the new app says it started.
describe('app-only update files', () => {
  it('the request reads back for the new version, as runUpdate reads it', () => {
    const d = dir();
    writeAppOnlyRequest(d, { attempt: ATTEMPT, version: '0.1.16', from: '0.1.15', at: '2026-11-30T13:00:00.000Z' });
    expect(readUpdateAttempt(d, '0.1.16')).toEqual({ attempt: ATTEMPT, from: '0.1.15' });
  });

  it('the new app writes the started file the helper waits on, and removes the request', () => {
    const d = dir();
    writeAppOnlyRequest(d, { attempt: ATTEMPT, version: '0.1.16', from: '0.1.15', at: '2026-11-30T13:00:00.000Z' });
    expect(markAppStarted(d, '0.1.15')).toBe(false);
    expect(existsSync(join(d, 'update', `started-${ATTEMPT}`))).toBe(false);
    expect(markAppStarted(d, '0.1.16')).toBe(true);
    expect(existsSync(join(d, 'update', `started-${ATTEMPT}`))).toBe(true);
    expect(readUpdateAttempt(d, '0.1.16')).toBeNull();
  });

  it('with no request there is nothing to mark', () => {
    expect(markAppStarted(dir(), '0.1.16')).toBe(false);
  });
});
