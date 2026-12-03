import { defineConfig } from 'tsup';

// Two builds into one dist folder. Only the first cleans it: two builds that both clean would
// delete each other's output.
export default defineConfig([
  {
    // The main process, as an ES module.
    entry: { main: 'src/main.ts' },
    format: ['esm'],
    target: 'node22',
    clean: true,
    external: ['electron'],
    // An ES module has no require(). Without this, a CommonJS package in the bundle that calls
    // require() (adm-zip asks for "fs") throws as the bundle loads, and the app never starts. This
    // was the 0.1.17 and 0.1.18 desktop app. src/bundle-load.test.ts checks it.
    banner: { js: "import { createRequire as __createRequire } from 'node:module'; const require = __createRequire(import.meta.url);" },
  },
  {
    // The preload. A sandboxed preload cannot be an ES module, so it is CommonJS.
    entry: { preload: 'src/preload.ts' },
    format: ['cjs'],
    target: 'node22',
    clean: false,
    external: ['electron'],
    outExtension: () => ({ js: '.cjs' }),
  },
]);
