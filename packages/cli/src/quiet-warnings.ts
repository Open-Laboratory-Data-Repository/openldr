// Drops Node's "WASI is an experimental feature" notice, and no other warning.
//
// @extism/extism loads node:wasi as soon as the CLI starts (through @openldr/bootstrap and
// @openldr/plugins), so every command printed the notice and its "--trace-warnings" hint on
// standard error. Through MCP that text reached the AI in every result and read like a fault.
//
// Node loads node:wasi while the CLI's import graph links, before any of its code runs. So the
// filter must run first, as a preload: `node --import <QUIET_IMPORT> <entry>`. It is a data: URL, so
// it needs no file beside the entry, which differs per install (cli/dist/index.js, the standalone
// bundle's dist/cli.js, or dev.mjs). dev.mjs cannot pass itself a flag, so it imports QUIET_IMPORT
// before it imports src/index.ts.

const FILTER_SOURCE = `const emit = process.emitWarning;
process.emitWarning = function (warning, ...rest) {
  const t = rest[0];
  const kind = typeof t === 'string' ? t
    : t && typeof t === 'object' && typeof t.type === 'string' ? t.type
    : typeof warning === 'string' ? undefined : warning && warning.name;
  const message = typeof warning === 'string' ? warning : warning && warning.message;
  if (kind === 'ExperimentalWarning' && typeof message === 'string' && message.startsWith('WASI is an experimental feature')) return;
  return emit.call(process, warning, ...rest);
};`;

/** The filter as a module URL, for `--import` or a dynamic import(). */
export const QUIET_IMPORT = `data:text/javascript,${encodeURIComponent(FILTER_SOURCE)}`;

/** The Node arguments that start a CLI process without the WASI notice. */
export function quietNodeArgs(): string[] {
  return ['--import', QUIET_IMPORT];
}
