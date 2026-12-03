import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { build, type Options } from 'tsup';
import { afterAll, describe, expect, it } from 'vitest';
import configs from '../tsup.config';

// The main process is bundled into one ES module. A CommonJS package inside it that calls
// require() (adm-zip, through @openldr/self-update) threw "Dynamic require of "fs" is not
// supported" as the bundle loaded, so the desktop app of 0.1.17 and 0.1.18 never started.
// The unit tests run the source, not the bundle, and could not see it. This builds a small entry
// with the main-process build settings and loads the result in Node.

const desktopDir = join(dirname(fileURLToPath(import.meta.url)), '..');
// Inside the app folder, so the entry resolves @openldr/self-update as main.ts does.
const probeDir = mkdtempSync(join(desktopDir, '.bundle-probe-'));
afterAll(() => rmSync(probeDir, { recursive: true, force: true }));

describe('the main-process bundle', () => {
  it('loads @openldr/self-update without a require error', async () => {
    const main = (configs as Options[])[0];
    writeFileSync(
      join(probeDir, 'entry.ts'),
      "import { currentSystem } from '@openldr/self-update';\nexport const loaded = typeof currentSystem;\n",
    );
    await build({
      ...main,
      entry: { probe: join(probeDir, 'entry.ts') },
      outDir: probeDir,
      clean: false,
      silent: true,
      config: false,
    });
    // A plain Node process, as Electron loads it. Vitest's own import supplies a require() and
    // hides the fault.
    const url = pathToFileURL(join(probeDir, 'probe.js')).href;
    const run = spawnSync(
      process.execPath,
      ['--input-type=module', '-e', `const m = await import(${JSON.stringify(url)}); console.log('loaded', m.loaded);`],
      { encoding: 'utf8' },
    );
    expect(run.stderr).not.toContain('Dynamic require');
    expect(run.stdout.trim()).toBe('loaded function');
  }, 60_000);
});
