import { defineConfig } from 'tsup';

// Central management slice 5: the self-update helper, as one file. Everything it imports is bundled
// (workspace packages and adm-zip), so the image needs no node_modules.
export default defineConfig({
  entry: { main: 'src/main.ts' },
  format: ['esm'],
  target: 'node22',
  platform: 'node',
  clean: true,
  noExternal: [/.*/],
  removeNodeProtocol: false,
  banner: {
    js: [
      "import { createRequire as __openldrCreateRequire } from 'module';",
      'const require = __openldrCreateRequire(import.meta.url);',
    ].join('\n'),
  },
});
