import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { composeInvocation, handOffCommand, startHelper, type HelperDeps } from './helper';

// Central management slice 5: the helper's loop. The heartbeat runs on its own timer, so a long
// update never makes the api think the helper stopped; ticks never overlap; the helper hands over
// to its own newer image only after an update has applied, and tries again if that fails.

function deps(over: Partial<HelperDeps> = {}) {
  const calls: string[] = [];
  const d: HelperDeps = {
    prepareVolume: vi.fn(() => { calls.push('volume'); }),
    heartbeat: vi.fn(() => { calls.push('beat'); }),
    resume: vi.fn(async () => { calls.push('resume'); return 'none' as const; }),
    update: vi.fn(async () => { calls.push('update'); return 'none' as const; }),
    needsHandOff: vi.fn(() => false),
    handOff: vi.fn(async () => { calls.push('handoff'); }),
    log: vi.fn(),
    ...over,
  };
  return { d, calls };
}

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); });

describe('startHelper', () => {
  it('prepares the shared folder, beats, and resumes before its first update', async () => {
    const { d, calls } = deps();
    const stop = startHelper(d);
    await vi.advanceTimersByTimeAsync(0);
    expect(calls.slice(0, 3)).toEqual(['volume', 'beat', 'resume']);
    await vi.advanceTimersByTimeAsync(10_000);
    expect(d.update).toHaveBeenCalledTimes(1);
    stop();
  });

  it('keeps beating every minute while an update takes 11 minutes, and starts no second tick (Codex #755 C)', async () => {
    let finish: () => void = () => {};
    const { d } = deps({ update: vi.fn(() => new Promise<'applied'>((done) => { finish = () => done('applied'); })) });
    const stop = startHelper(d);
    await vi.advanceTimersByTimeAsync(10_000);
    expect(d.update).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(11 * 60_000);
    expect(d.heartbeat).toHaveBeenCalledTimes(12);
    expect(d.update).toHaveBeenCalledTimes(1);
    finish();
    await vi.advanceTimersByTimeAsync(10_000);
    expect(d.update).toHaveBeenCalledTimes(2);
    stop();
  });

  it('hands over to its newer image after an update applied, and not otherwise', async () => {
    let newer = false;
    const { d } = deps({
      update: vi.fn(async () => { newer = true; return 'applied' as const; }),
      needsHandOff: vi.fn(() => newer),
    });
    const stop = startHelper(d);
    await vi.advanceTimersByTimeAsync(10_000);
    expect(d.handOff).toHaveBeenCalledTimes(1);
    stop();
    const quiet = deps();
    const stop2 = startHelper(quiet.d);
    await vi.advanceTimersByTimeAsync(30_000);
    expect(quiet.d.handOff).not.toHaveBeenCalled();
    stop2();
  });

  it('a hand-off that fails is logged and tried again on the next tick, and no update runs meanwhile', async () => {
    const handOff = vi.fn().mockRejectedValueOnce(new Error('docker run failed')).mockResolvedValue(undefined);
    const { d } = deps({ needsHandOff: vi.fn(() => true), handOff });
    const stop = startHelper(d);
    await vi.advanceTimersByTimeAsync(10_000);
    await vi.advanceTimersByTimeAsync(10_000);
    expect(handOff).toHaveBeenCalledTimes(2);
    expect(d.log).toHaveBeenCalledWith(expect.stringContaining('docker run failed'));
    expect(d.update).not.toHaveBeenCalled();
    stop();
  });
});

describe('the Compose overlay (amendment G and the anti-goals)', () => {
  const overlay = readFileSync(fileURLToPath(new URL('../../../deploy/install/docker-compose.updater.yml', import.meta.url)), 'utf8');
  /** The lines of one service's block, by indentation. */
  const block = (name: string) => {
    const lines = overlay.split('\n');
    const start = lines.findIndex((l) => l === `  ${name}:`);
    const end = lines.findIndex((l, i) => i > start && /^ {0,2}\S/.test(l));
    return lines.slice(start, end < 0 ? undefined : end).join('\n');
  };

  it('gives the api the shared update volume and nothing else of the helper\'s', () => {
    const api = block('api');
    expect(api).toContain('update:/var/lib/openldr/update');
    expect(api).toContain('OPENLDR_DATA_DIR: /var/lib/openldr');
    expect(api).not.toContain('docker.sock');
    expect(api).not.toContain('OPENLDR_INSTALL_DIR');
    expect(api).not.toContain('updater-state');
  });

  it('gives the updater the socket, the install folder at its own path, and both volumes', () => {
    const u = block('updater');
    expect(u).toContain('/var/run/docker.sock:/var/run/docker.sock');
    expect(u).toContain('${OPENLDR_INSTALL_DIR}:${OPENLDR_INSTALL_DIR}');
    expect(u).toContain('update:/var/lib/openldr/update');
    expect(u).toContain('updater-state:/var/lib/openldr-updater');
    expect(u).toContain('restart: unless-stopped');
    // The pin the update writes wins over the version tag (Codex #790).
    expect(u).toContain('image: ${OPENLDR_UPDATER_IMAGE:-${OPENLDR_REGISTRY:-ghcr.io/open-laboratory-data-repository}/openldr-updater:${OPENLDR_VERSION:-latest}}');
  });
});

describe('handOffCommand (Codex #788)', () => {
  it('runs the verified image by digest, never pulling, and Compose recreates the helper without pulling', () => {
    const cmd = handOffCommand('ghcr.io/x', '/srv/openldr', `sha256:${'1'.repeat(64)}`);
    expect(cmd).toContain('--pull=never');
    expect(cmd).toContain(`ghcr.io/x/openldr-updater@sha256:${'1'.repeat(64)}`);
    expect(cmd.join(' ')).not.toMatch(/openldr-updater:/);
    expect(cmd.slice(-3)).toEqual(['node', '/app/main.js', 'handoff']);
    // The verified pin travels with the one-off, overriding a changed or missing .env pin (Codex #792).
    expect(cmd).toContain(`OPENLDR_UPDATER_IMAGE=ghcr.io/x/openldr-updater@sha256:${'1'.repeat(64)}`);
  });

  it('waits for the one-off instead of detaching, so the old helper stays busy and never starts a second hand-off (live check)', () => {
    // With -d the old helper's next tick still saw itself old and started a second one-off two seconds
    // later. The two `compose up` runs raced and left the new helper in "Created", never started.
    const cmd = handOffCommand('ghcr.io/x', '/srv/openldr', `sha256:${'1'.repeat(64)}`);
    expect(cmd).not.toContain('-d');
    expect(cmd).not.toContain('--detach');
    expect(cmd.slice(0, 2)).toEqual(['run', '--rm']);
  });
});

describe('composeInvocation (live check, slice 5)', () => {
  it('runs docker compose from the install folder, so COMPOSE_FILE names in .env resolve there', () => {
    const inv = composeInvocation('/srv/openldr', ['up', '-d', '--pull', 'never', 'api']);
    expect(inv).toEqual({ file: 'docker', args: ['compose', '--project-directory', '/srv/openldr', 'up', '-d', '--pull', 'never', 'api'], cwd: '/srv/openldr' });
  });
});

