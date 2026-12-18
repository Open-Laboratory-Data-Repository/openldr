// The built CLI's entry file: dist/index.js. It puts the WASI filter in place, then loads the CLI
// itself from dist/main.js.
//
// Node loads node:wasi while the CLI's import graph links, before any of its code runs, so a
// filter inside that graph comes too late (quiet-warnings.ts). Every caller that starts Node
// itself already passes `--import <QUIET_IMPORT>`. The site launcher (`./openldr`, written by
// install/install.sh and install.ps1) runs `node /app/cli/dist/index.js` with no flags, and so do
// the docs and every wrapper already on disk. Doing it here covers all of them without a new flag.
//
// The CLI is loaded by a URL esbuild cannot follow, so it stays a separate file and only loads after
// the filter. This file imports only quiet-wasi, which imports nothing.

import { QUIET_IMPORT } from '@openldr/plugins/quiet-wasi';

await import(QUIET_IMPORT);
await import(new URL('./main.js', import.meta.url).href);
