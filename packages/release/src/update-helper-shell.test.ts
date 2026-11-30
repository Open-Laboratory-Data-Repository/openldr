// Tests for apps/desktop/update/update-helper.sh, the script that swaps in an approved OpenLDR
// update, starts it, and puts the old version back when the new one does not start (central
// management slice 4). Every run uses fake install folders under a temp folder; the "start" command
// is a small script. Only Linux is proven here. The last describe reads update-helper.ps1, the
// Windows helper, as text: nothing here runs PowerShell.

import { describe, it, expect } from 'vitest';
import { spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const SCRIPT = new URL('../../../apps/desktop/update/update-helper.sh', import.meta.url).pathname;
const PS1 = new URL('../../../apps/desktop/update/update-helper.ps1', import.meta.url).pathname;
const ATTEMPT = '7f0b2c1e-3a4d-4b5c-8d9e-0f1a2b3c4d5e';
const MARKER_REL = 'resources/openldr-release.json';

/** One fake install: a marker, and a start script that does what `behaviour` says. */
type Behaviour = 'starts' | 'hangs' | 'old' | 'starts-late' | 'hangs-and-loses-backup';
function fakeInstall(dir: string, version: string, behaviour: Behaviour): void {
  mkdirSync(join(dir, 'resources'), { recursive: true });
  writeFileSync(join(dir, MARKER_REL), JSON.stringify({ version, system: 'linux-x64' }, null, 2));
  const bodies: Record<Behaviour, string> = {
    starts: `echo ran > "$(dirname "$0")/ran"\nmkdir -p "$1/update"\ntouch "$1/update/started-${ATTEMPT}"\n`,
    // Says it started in the last second of a 3 second wait (Codex #725: the final sleep).
    'starts-late': `echo ran > "$(dirname "$0")/ran"\nsleep 2.7\nmkdir -p "$1/update"\ntouch "$1/update/started-${ATTEMPT}"\nexec sleep 60\n`,
    hangs: 'echo ran > "$(dirname "$0")/ran"\nexec sleep 60\n',
    // The copy of the database goes missing while the new version runs.
    'hangs-and-loses-backup': `echo ran > "$(dirname "$0")/ran"\nrm -r "$1/update/postgres-${ATTEMPT}"\nexec sleep 60\n`,
    old: 'echo ran > "$(dirname "$0")/ran"\n',
  };
  const body = bodies[behaviour];
  writeFileSync(join(dir, 'run.sh'), `#!/bin/sh\n${body}`);
  chmodSync(join(dir, 'run.sh'), 0o755);
  // The launcher's stop, as the helper calls it before putting the old version back.
  writeFileSync(join(dir, 'openldr-standalone'), '#!/bin/sh\necho "$@" > "$(dirname "$0")/stop-called"\n');
  chmodSync(join(dir, 'openldr-standalone'), 0o755);
}

function setup(newBehaviour: Behaviour, prefix = 'openldr helper ') {
  // A space in the path on purpose: every path the helper builds must be quoted.
  const top = mkdtempSync(join(tmpdir(), prefix));
  const install = join(top, 'openldr-desktop');
  const data = join(top, 'data');
  mkdirSync(data, { recursive: true });
  fakeInstall(install, '0.1.15', 'old');
  fakeInstall(`${install}.new`, '0.1.16', newBehaviour);
  return { top, install, data };
}

function helper(args: string[]) {
  return spawnSync('sh', [SCRIPT, ...args], { encoding: 'utf8', timeout: 60_000 });
}
const usual = (s: ReturnType<typeof setup>, extra: string[] = [], timeout = '3'): string[] => [
  '--install', s.install, '--data', s.data, '--wait-pid', '999999', '--version', '0.1.16', '--from', '0.1.15',
  '--attempt', ATTEMPT, '--marker-rel', MARKER_REL, '--start', join(s.install, 'run.sh'), '--start-arg', s.data,
  '--stop', join(s.install, 'openldr-standalone'), '--timeout', timeout, ...extra,
];
const result = (data: string) => JSON.parse(readFileSync(join(data, 'update', 'result.json'), 'utf8')) as Record<string, unknown>;
const markerVersion = (dir: string): string => (JSON.parse(readFileSync(join(dir, MARKER_REL), 'utf8')) as { version: string }).version;
async function waitFor(file: string, ms = 5000): Promise<boolean> {
  const until = Date.now() + ms;
  while (!existsSync(file) && Date.now() < until) await new Promise((r) => setTimeout(r, 50));
  return existsSync(file);
}

describe('update-helper.sh', () => {
  it('a new version that starts is kept, and .old holds the old one', () => {
    const s = setup('starts');
    const r = helper(usual(s));
    expect(r.status).toBe(0);
    expect(markerVersion(s.install)).toBe('0.1.16');
    expect(markerVersion(`${s.install}.old`)).toBe('0.1.15');
    expect(existsSync(`${s.install}.new`)).toBe(false);
    expect(existsSync(join(s.data, 'update', 'result.json'))).toBe(false);
  });

  it('a new version that never starts is stopped and rolled back, with a result, and the old one started', async () => {
    const s = setup('hangs');
    const r = helper(usual(s));
    expect(r.status).toBe(0);
    expect(markerVersion(s.install)).toBe('0.1.15');
    expect(markerVersion(`${s.install}.failed`)).toBe('0.1.16');
    expect(existsSync(join(`${s.install}.failed`, 'stop-called'))).toBe(true);
    const result = JSON.parse(readFileSync(join(s.data, 'update', 'result.json'), 'utf8')) as Record<string, unknown>;
    expect(result).toMatchObject({
      attempt: ATTEMPT, version: '0.1.16', from: '0.1.15', outcome: 'rolled_back',
      error: 'OpenLDR 0.1.16 did not start within 3 seconds, so 0.1.15 was put back.',
    });
    expect(await waitFor(join(s.install, 'ran'))).toBe(true);
  }, 40_000);

  it('a rollback puts the copy of the database back, and keeps the updated one aside', () => {
    const s = setup('hangs');
    mkdirSync(join(s.data, 'postgres'), { recursive: true });
    writeFileSync(join(s.data, 'postgres', 'which'), 'new');
    const backup = join(s.data, 'update', `postgres-${ATTEMPT}`);
    mkdirSync(backup, { recursive: true });
    writeFileSync(join(backup, 'which'), 'old');
    expect(helper(usual(s, ['--pg-backup', backup])).status).toBe(0);
    expect(readFileSync(join(s.data, 'postgres', 'which'), 'utf8')).toBe('old');
    expect(readFileSync(join(s.data, 'postgres.failed', 'which'), 'utf8')).toBe('new');
  }, 40_000);

  // Codex #725 from here.
  it('a start in the last second of the wait counts: the new version is kept', () => {
    const s = setup('starts-late');
    expect(helper(usual(s)).status).toBe(0);
    expect(markerVersion(s.install)).toBe('0.1.16');
    expect(existsSync(join(s.data, 'update', 'result.json'))).toBe(false);
  }, 40_000);

  it('a database copy asked for but missing stops before anything moves', () => {
    const s = setup('starts');
    const r = helper(usual(s, ['--pg-backup', join(s.data, 'update', `postgres-${ATTEMPT}`)]));
    expect(r.status).toBe(1);
    expect(markerVersion(s.install)).toBe('0.1.15');
    expect(existsSync(`${s.install}.new`)).toBe(true);
    expect(result(s.data)).toMatchObject({ outcome: 'failed', error: 'The copy of the database was not found, so the update did not start.' });
  });

  it('a database copy gone by the time of the rollback leaves OpenLDR stopped and says so, never rolled_back', async () => {
    const s = setup('hangs-and-loses-backup');
    const backup = join(s.data, 'update', `postgres-${ATTEMPT}`);
    mkdirSync(backup, { recursive: true });
    const r = helper(usual(s, ['--pg-backup', backup]));
    expect(r.status).toBe(1);
    expect(result(s.data)).toMatchObject({ outcome: 'failed' });
    expect(String(result(s.data).error)).toContain('the copy of the database was not found');
    // The old program is back in place but not started.
    expect(markerVersion(s.install)).toBe('0.1.15');
    expect(await waitFor(join(s.install, 'ran'), 1500)).toBe(false);
  }, 40_000);

  it('a quote in a folder name still gives a readable result', () => {
    const s = setup('starts', 'openldr "quoted" ');
    fakeInstall(`${s.install}.old`, '0.1.14', 'old');
    writeFileSync(join(s.install, MARKER_REL), JSON.stringify({ version: '0.1.13' }));
    expect(helper(usual(s)).status).toBe(1);
    expect(String(result(s.data).error)).toContain('"quoted"');
  });

  it('waits for the process that started it to exit before moving anything', () => {
    const s = setup('starts');
    // Started through its own shell, so it is not this test's child: a child that ended but was not
    // reaped (spawnSync blocks) would still answer kill -0. A real app is never the helper's child.
    const pid = spawnSync('sh', ['-c', 'sleep 2 > /dev/null 2>&1 & echo $!'], { encoding: 'utf8' }).stdout.trim();
    const t0 = Date.now();
    const r = helper(usual(s).map((a) => (a === '999999' ? pid : a)));
    expect(r.status).toBe(0);
    expect(Date.now() - t0).toBeGreaterThanOrEqual(1500);
    expect(markerVersion(s.install)).toBe('0.1.16');
  });

  it('puts .old back first when the install folder is missing (a power cut during the swap)', () => {
    const s = setup('starts');
    renameSync(s.install, `${s.install}.old`);
    expect(helper(['--recover', '--install', s.install]).status).toBe(0);
    expect(markerVersion(s.install)).toBe('0.1.15');
    expect(existsSync(`${s.install}.old`)).toBe(false);
  });

  it('never removes an .old when the install is not the version it starts from', () => {
    const s = setup('starts');
    fakeInstall(`${s.install}.old`, '0.1.14', 'old');
    writeFileSync(join(s.install, MARKER_REL), JSON.stringify({ version: '0.1.13' }));
    expect(helper(usual(s)).status).toBe(1);
    expect(markerVersion(`${s.install}.old`)).toBe('0.1.14');
    expect(existsSync(`${s.install}.new`)).toBe(true);
    expect((JSON.parse(readFileSync(join(s.data, 'update', 'result.json'), 'utf8')) as { outcome: string }).outcome).toBe('failed');
  });

  it('replaces an older .old when the install is the version it starts from', () => {
    const s = setup('starts');
    fakeInstall(`${s.install}.old`, '0.1.14', 'old');
    expect(helper(usual(s)).status).toBe(0);
    expect(markerVersion(`${s.install}.old`)).toBe('0.1.15');
  });

  it('refuses a data folder inside the install folder', () => {
    const s = setup('starts');
    const r = helper(usual(s).map((a) => (a === s.data ? join(s.install, 'data') : a)));
    expect(r.status).toBe(1);
    expect(r.stderr).toContain('the data folder is inside the install folder');
    expect(markerVersion(s.install)).toBe('0.1.15');
  });
});

// Static inspection only: these read the PowerShell text. Nothing here runs it (Codex #725).
describe('update-helper.ps1 (read as text, not run)', () => {
  const text = (): string => readFileSync(PS1, 'utf8');
  it('takes the same arguments as the sh helper', () => {
    for (const name of ['Install', 'Data', 'WaitPid', 'Version', 'From', 'Attempt', 'MarkerRel', 'Start', 'StartArgsFile', 'Stop', 'PgBackup', 'AppOnly', 'Recover', 'Timeout']) {
      expect(text()).toMatch(new RegExp(`\\$${name}\\b`));
    }
  });
  // Codex #727: Set-Content -Encoding UTF8 writes a byte order mark on Windows PowerShell 5.1.
  // Codex #731: the start arguments come from a JSON file and each is quoted for Start-Process.
  it('reads the start arguments from a JSON file and quotes each one', () => {
    expect(text()).toContain('ConvertFrom-Json');
    expect(text()).toContain('ConvertTo-WindowsArgument');
  });

  // Codex #733: Windows PowerShell 5.1 reads a file with no byte order mark in the ANSI code page, so
  // a path such as C:\\Données du labo would change. Node writes the file as UTF-8 with no mark.
  it('reads the start arguments file as UTF-8 explicitly', () => {
    expect(text()).toMatch(/ReadAllText\(\$StartArgsFile, \[System\.Text\.Encoding\]::UTF8\)/);
    expect(text()).not.toMatch(/Get-Content -LiteralPath \$StartArgsFile -Raw \|/);
  });

  it('writes its result without a byte order mark', () => {
    expect(text()).not.toMatch(/Set-Content[^\n]*-Encoding UTF8/);
  });
  it('waits for the process, swaps, waits for the started file, and rolls back with a result', () => {
    for (const step of ['Wait-Process', 'started-$Attempt', 'rolled_back', '.old', '.failed', 'Stop-Process', 'result.json', 'Invoke-Rollback', 'The copy of the database was not found', 'UTF8Encoding $false']) {
      expect(text()).toContain(step);
    }
  });
});
