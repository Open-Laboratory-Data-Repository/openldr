// Stages the ui-reference plugin under reference-plugins/ui-reference/.
// Reuses the test-sink wasm (build:test-sink must run first) so no Rust build is needed.
import { readFileSync, writeFileSync, mkdirSync, copyFileSync, existsSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join } from 'node:path';

const root = process.cwd();
const outDir = join(root, 'reference-plugins', 'ui-reference');
mkdirSync(outDir, { recursive: true });

const srcWasm = join(root, 'reference-plugins', 'test-sink', 'plugin.wasm');
if (!existsSync(srcWasm)) { console.error('Build test-sink first: pnpm build:test-sink'); process.exit(1); }
const stagedWasm = join(outDir, 'plugin.wasm');
copyFileSync(srcWasm, stagedWasm);
const wasmSha = createHash('sha256').update(readFileSync(stagedWasm)).digest('hex');

const uiHtml = readFileSync(join(outDir, 'ui.html'));
const uiSha = createHash('sha256').update(uiHtml).digest('hex');

const manifest = {
  id: 'ui-reference',
  version: '0.1.0',
  kind: 'sink',
  entrypoints: ['health_check', 'push_aggregate'],
  wasmSha256: wasmSha,
  description: 'Reference plugin proving the plugin-UI surface (panel + datastore + gated host service)',
  license: 'Apache-2.0',
  wasi: true,
  limits: { memoryMb: 256, timeoutMs: 30000 },
  capabilities: [{ kind: 'host:reports' }],
  ui: { entry: 'ui.html', sha256: uiSha, nav: { label: 'Reference Plugin', icon: 'puzzle', section: 'apps' }, uiSdkVersion: '1',
    // A dashboard card and a side panel, drawn from the same ui.html (it reads openldr.site).
    sites: { widget: { title: 'Reference card', height: 'small' }, panel: { title: 'Reference panel' } } },
};
writeFileSync(join(outDir, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n');
console.log('staged reference-plugins/ui-reference (wasm', wasmSha.slice(0, 12), 'ui', uiSha.slice(0, 12), ')');

// The same plugin as a marketplace artifact, ready for `openldr artifact pack <pack folder> --key ...`.
// Testers install it from the marketplace to check a dashboard card and a side panel (checklist O6).
// The packer fills wasmSha256 and the key fingerprint; ui.sha256 must be right here already.
const packDir = join(outDir, 'pack');
mkdirSync(packDir, { recursive: true });
copyFileSync(stagedWasm, join(packDir, 'plugin.wasm'));
copyFileSync(join(outDir, 'ui.html'), join(packDir, 'ui.html'));
const artifact = {
  schemaVersion: 1,
  type: 'plugin',
  id: manifest.id,
  version: manifest.version,
  description: 'A sample plugin with a page, a dashboard card and a side panel, for checking that they work.',
  readme: [
    '# Reference Plugin',
    '',
    'A sample for testing. It adds a page under Apps, a dashboard card named Reference card, and a side',
    'panel named Reference panel. Each shows where it is drawn. It reads the list of reports and keeps',
    'one test note in its own storage. It changes no lab records.',
    '',
    'Use it on a test install. Remove it afterward with `openldr plugin remove ui-reference`.',
  ].join('\n'),
  license: manifest.license,
  publisher: { id: 'openldr-ref', name: 'OpenLDR Reference Publisher' },
  // Dashboard cards and side panels first shipped in CE 0.1.12.
  compatibility: { ceVersion: '>=0.1.12' },
  dependencies: [],
  capabilities: manifest.capabilities,
  source: 'local-file',
  payload: {
    kind: 'plugin',
    pluginKind: manifest.kind,
    wasmSha256: wasmSha,
    entrypoints: manifest.entrypoints,
    wasi: manifest.wasi,
    limits: manifest.limits,
    ui: manifest.ui,
  },
};
writeFileSync(join(packDir, 'manifest.json'), JSON.stringify(artifact, null, 2) + '\n');
console.log('staged reference-plugins/ui-reference/pack for artifact pack');
