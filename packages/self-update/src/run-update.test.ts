import { describe, it, expect, vi } from 'vitest';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { defaultRunUpdateDeps, helperCommand, installLayout, runUpdate, type RunUpdateDeps, type RunUpdateInput } from './run-update';

const ATTEMPT = '7f0b2c1e-3a4d-4b5c-8d9e-0f1a2b3c4d5e';

function setup(over: Partial<RunUpdateDeps> = {}, request: Record<string, unknown> | null = {}) {
  const top = mkdtempSync(join(tmpdir(), 'openldr-run-update-'));
  const dataDir = join(top, 'data');
  const installRoot = join(top, 'openldr-desktop');
  const helperDir = join(installRoot, 'resources', 'app', 'apps', 'desktop', 'update');
  mkdirSync(join(dataDir, 'postgres'), { recursive: true });
  writeFileSync(join(dataDir, 'postgres', 'PG_VERSION'), '16');
  mkdirSync(helperDir, { recursive: true });
  writeFileSync(join(helperDir, 'update-helper.sh'), '#!/bin/sh\n');
  writeFileSync(join(helperDir, 'update-helper.ps1'), '# ps\n');
  if (request !== null) {
    mkdirSync(join(dataDir, 'update'), { recursive: true });
    writeFileSync(join(dataDir, 'update', 'request.json'), JSON.stringify({ attempt: ATTEMPT, version: '0.1.16', from: '0.1.15', ...request }));
  }
  const deps: RunUpdateDeps = {
    prepare: vi.fn(async () => ({ newRoot: `${installRoot}.new` })),
    freeBytes: vi.fn(() => 10_000_000),
    spawnDetached: vi.fn(async () => {}),
    now: () => new Date('2026-11-30T13:00:00.000Z'),
    ...over,
  };
  const input: RunUpdateInput = {
    version: '0.1.16', system: 'linux-x64', platform: 'linux', dataDir, installRoot, helperDir, appPid: 4242,
    markerRel: 'resources/openldr-release.json',
    start: { command: join(installRoot, 'openldr-desktop'), args: [] }, stop: join(installRoot, 'openldr-standalone'), appOnly: false,
  };
  return { deps, input, dataDir, installRoot };
}
const result = (dataDir: string) => JSON.parse(readFileSync(join(dataDir, 'update', 'result.json'), 'utf8')) as Record<string, unknown>;
const spawned = (deps: RunUpdateDeps) => (deps.spawnDetached as ReturnType<typeof vi.fn>).mock.calls[0] as [string, string[]];

describe('runUpdate', () => {
  it('prepares the release, copies the database and the helper, then starts the helper detached', async () => {
    const steps: string[] = [];
    const { deps, input, dataDir, installRoot } = setup();
    await runUpdate(deps, input, (s) => steps.push(s));
    expect(steps).toEqual(['download', 'restart']);
    expect(deps.prepare).toHaveBeenCalledWith({ version: '0.1.16', system: 'linux-x64', installRoot, workDir: `${installRoot}.download` });
    expect(readFileSync(join(dataDir, 'update', `postgres-${ATTEMPT}`, 'PG_VERSION'), 'utf8')).toBe('16');
    expect(readdirSync(join(dataDir, 'update', 'helper')).sort()).toEqual(['update-helper.ps1', 'update-helper.sh']);
    const [command, args] = spawned(deps);
    expect(command).toBe('sh');
    expect(args).toEqual(expect.arrayContaining([
      join(dataDir, 'update', 'helper', 'update-helper.sh'), '--install', installRoot, '--data', dataDir, '--wait-pid', '4242',
      '--version', '0.1.16', '--from', '0.1.15', '--attempt', ATTEMPT, '--marker-rel', 'resources/openldr-release.json',
      '--start', input.start.command, '--stop', input.stop!, '--pg-backup', join(dataDir, 'update', `postgres-${ATTEMPT}`),
    ]));
    expect(existsSync(join(dataDir, 'update', 'result.json'))).toBe(false);
  });

  it('removes database copies from earlier attempts before making this one', async () => {
    const { deps, input, dataDir } = setup();
    mkdirSync(join(dataDir, 'update', 'postgres-11111111-1111-4111-8111-111111111111'), { recursive: true });
    await runUpdate(deps, input, () => {});
    expect(readdirSync(join(dataDir, 'update')).filter((n) => n.startsWith('postgres-'))).toEqual([`postgres-${ATTEMPT}`]);
  });

  it('a download that fails writes a failed result for this attempt, and starts no helper', async () => {
    const why = 'The release 0.1.16 is not signed by a key this install trusts, so it was not used.';
    const { deps, input, dataDir } = setup({ prepare: vi.fn(async () => { throw new Error(why); }) });
    await expect(runUpdate(deps, input, () => {})).rejects.toThrow(/not signed/);
    expect(result(dataDir)).toMatchObject({ attempt: ATTEMPT, version: '0.1.16', from: '0.1.15', outcome: 'failed', error: why });
    expect(deps.spawnDetached).not.toHaveBeenCalled();
  });

  it('too little free disk space for the database copy fails before anything is copied', async () => {
    const { deps, input, dataDir } = setup({ freeBytes: vi.fn(() => 1) });
    await expect(runUpdate(deps, input, () => {})).rejects.toThrow(/free disk space/);
    expect(existsSync(join(dataDir, 'update', `postgres-${ATTEMPT}`))).toBe(false);
    expect(result(dataDir).outcome).toBe('failed');
    expect(deps.spawnDetached).not.toHaveBeenCalled();
  });

  it('a helper that cannot be started writes a failed result', async () => {
    // Codex #731: the error arrives after spawn() returns, so the start is awaited.
    const { deps, input, dataDir } = setup({ spawnDetached: vi.fn(async () => { throw new Error('spawn sh ENOENT'); }) });
    await expect(runUpdate(deps, input, () => {})).rejects.toThrow(/ENOENT/);
    expect(result(dataDir)).toMatchObject({ outcome: 'failed' });
  });

  it('with no request for this version there is nothing to run, and no result is written', async () => {
    const { deps, input, dataDir } = setup({}, { version: '0.1.17' });
    await expect(runUpdate(deps, input, () => {})).rejects.toThrow(/no approved update to 0.1.16/);
    expect(deps.prepare).not.toHaveBeenCalled();
    expect(existsSync(join(dataDir, 'update', 'result.json'))).toBe(false);
  });

  it('app-only (connect mode) copies no database, passes --app-only and no stop command', async () => {
    const { deps, input, dataDir } = setup();
    await runUpdate(deps, { ...input, appOnly: true, stop: null }, () => {});
    const [, args] = spawned(deps);
    expect(args).toContain('--app-only');
    expect(args).not.toContain('--pg-backup');
    expect(args).not.toContain('--stop');
    expect(existsSync(join(dataDir, 'update', `postgres-${ATTEMPT}`))).toBe(false);
  });
});

describe('helperCommand and installLayout', () => {
  const a = {
    install: '/i', data: '/d', waitPid: 1, version: '0.1.16', from: '0.1.15', attempt: ATTEMPT, markerRel: 'm',
    start: { command: '/i/run', args: ['start', '--port', '3000'] }, stop: '/i/openldr-standalone', pgBackup: null, appOnly: false,
  };

  it('runs the sh helper on Linux and macOS', () => {
    expect(helperCommand('linux', '/d/update/helper', a)).toEqual({ command: 'sh', args: [
      '/d/update/helper/update-helper.sh', '--install', '/i', '--data', '/d', '--wait-pid', '1', '--version', '0.1.16', '--from', '0.1.15',
      '--attempt', ATTEMPT, '--marker-rel', 'm', '--start', '/i/run', '--start-arg', 'start', '--start-arg', '--port', '--start-arg', '3000',
      '--stop', '/i/openldr-standalone',
    ] });
  });

  it('runs PowerShell on Windows, with the start arguments in a JSON file so none is split or merged', () => {
    const win = helperCommand('win32', 'C:\\d\\update\\helper', { ...a, appOnly: true, stop: null });
    expect(win.command).toBe('powershell.exe');
    expect(win.args.slice(0, 5)).toEqual(['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', 'C:\\d\\update\\helper\\update-helper.ps1']);
    expect(win.args).toEqual(expect.arrayContaining(['-Install', '/i', '-WaitPid', '1', '-Attempt', ATTEMPT, '-StartArgsFile', 'C:\\d\\update\\helper\\start-args.json', '-AppOnly']));
    expect(win.args).not.toContain('-StartArg');
    expect(win.args).not.toContain('-Stop');
  });

  it('on Windows, writes the start arguments as JSON, spaces and all (Codex #731)', async () => {
    const { deps, input, dataDir } = setup();
    const args = ['start', '--data-dir', 'C:\\Données du labo\\openldr', '--port', '3000', '--share'];
    await runUpdate(deps, { ...input, platform: 'win32', start: { command: 'C:\\OpenLDR\\openldr-standalone.cmd', args } }, () => {});
    expect(JSON.parse(readFileSync(join(dataDir, 'update', 'helper', 'start-args.json'), 'utf8'))).toEqual(args);
  });

  it('finds the install folder, the marker, the start and stop commands, and the helper from the app folder', () => {
    expect(installLayout('linux-x64', '/home/a/.local/share/OpenLDR Desktop/openldr-desktop/resources/app')).toEqual({
      installRoot: '/home/a/.local/share/OpenLDR Desktop/openldr-desktop',
      markerRel: 'resources/openldr-release.json',
      binary: '/home/a/.local/share/OpenLDR Desktop/openldr-desktop/openldr-desktop',
      command: '/home/a/.local/share/OpenLDR Desktop/openldr-desktop/openldr-standalone',
      helperDir: '/home/a/.local/share/OpenLDR Desktop/openldr-desktop/resources/app/apps/desktop/update',
    });
    expect(installLayout('darwin-arm64', '/Applications/OpenLDR.app/Contents/Resources/app').command)
      .toBe('/Applications/OpenLDR.app/Contents/Resources/openldr-standalone');
  });
});

describe('defaultRunUpdateDeps.spawnDetached (the real one)', () => {
  it('rejects when the program cannot be started, and resolves once a real one has', async () => {
    const spawnDetached = defaultRunUpdateDeps().spawnDetached;
    await expect(spawnDetached('/nonexistent/openldr-no-such-helper', [])).rejects.toThrow(/ENOENT/);
    await expect(spawnDetached('sh', ['-c', 'exit 0'])).resolves.toBeUndefined();
  });
});

