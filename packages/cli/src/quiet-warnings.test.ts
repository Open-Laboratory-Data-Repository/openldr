import { spawnSync } from 'node:child_process';
import { describe, expect, it } from 'vitest';
import { isWasiNotice } from './quiet-warnings';

describe('isWasiNotice', () => {
  it('matches only Node\'s WASI experimental notice', () => {
    expect(isWasiNotice('WASI is an experimental feature and might change at any time', 'ExperimentalWarning')).toBe(true);
    expect(isWasiNotice(Object.assign(new Error('WASI is an experimental feature and might change at any time'), { name: 'ExperimentalWarning' }), undefined)).toBe(true);
    expect(isWasiNotice('Type Stripping is an experimental feature', 'ExperimentalWarning')).toBe(false);
    expect(isWasiNotice('WASI is an experimental feature', 'DeprecationWarning')).toBe(false);
    expect(isWasiNotice('something else', undefined)).toBe(false);
  });
});

describe('the filter in a real process', () => {
  const script = (prelude: string) => `${prelude}
    await import('node:wasi');
    process.emitWarning('kept warning', 'ExperimentalWarning');`;

  it('drops the WASI notice and keeps every other warning', () => {
    const url = new URL('./quiet-warnings.ts', import.meta.url).href;
    const tsx = new URL('../../../node_modules/tsx/dist/esm/api/index.mjs', import.meta.url).href;
    const before = spawnSync(process.execPath, ['--input-type=module', '-e', script('')], { encoding: 'utf8' });
    expect(before.stderr).toContain('WASI is an experimental feature');
    const after = spawnSync(process.execPath, ['--input-type=module', '-e', script(
      `const { register } = await import(${JSON.stringify(tsx)}); register(); await import(${JSON.stringify(url)});`,
    )], { encoding: 'utf8' });
    expect(after.stderr).not.toContain('WASI is an experimental feature');
    expect(after.stderr).toContain('kept warning');
  });
});
