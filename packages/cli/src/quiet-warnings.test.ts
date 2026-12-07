import { spawnSync } from 'node:child_process';
import { describe, expect, it } from 'vitest';
import { canRunOffThread } from '@openldr/plugins';
import { QUIET_IMPORT, quietNodeArgs } from './quiet-warnings';

// A static import, as the CLI's bundle has: node:wasi loads while the graph links.
const SCRIPT = `import 'node:wasi';
process.emitWarning('kept warning', 'ExperimentalWarning');
process.emitWarning(Object.assign(new Error('WASI is an experimental feature, as an Error'), { name: 'ExperimentalWarning' }));
process.emitWarning('WASI is an experimental feature, as a deprecation', 'DeprecationWarning');`;

function run(nodeArgs: string[]): string {
  return spawnSync(process.execPath, [...nodeArgs, '--input-type=module', '-e', SCRIPT], { encoding: 'utf8' }).stderr;
}

describe('quietNodeArgs', () => {
  it('drops only the WASI ExperimentalWarning, from a static import, and keeps every other warning', () => {
    const before = run([]);
    expect(before).toContain('ExperimentalWarning: WASI is an experimental feature and might change');
    const after = run(quietNodeArgs());
    expect(after).not.toContain('WASI is an experimental feature and might change');
    expect(after).not.toContain('WASI is an experimental feature, as an Error');
    expect(after).toContain('kept warning');
    expect(after).toContain('DeprecationWarning: WASI is an experimental feature, as a deprecation');
  });

  it('is a data URL, so it needs no file beside the entry', () => {
    expect(QUIET_IMPORT.startsWith('data:text/javascript,')).toBe(true);
    expect(quietNodeArgs()).toEqual(['--import', QUIET_IMPORT]);
  });

  it('still lets a plugin call run on a worker, so plugins that use CE work from the CLI', () => {
    expect(canRunOffThread(quietNodeArgs())).toBe(true);
  });
});
