// The preload that drops Node's "WASI is an experimental feature" notice, and no other warning.
// It lives here, with no imports, so two places share the exact text: the CLI starts its processes
// with `--import <QUIET_IMPORT>` (packages/cli/src/quiet-warnings.ts), and canRunOffThread
// (extism-runner.ts) knows that this one preload is not a loader. @extism/extism is what loads
// node:wasi, which is why the text belongs to this package.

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
