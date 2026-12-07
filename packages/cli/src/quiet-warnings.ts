// Drops Node's "WASI is an experimental feature" notice, and nothing else.
//
// @extism/extism loads node:wasi as soon as the CLI starts (through @openldr/bootstrap and
// @openldr/plugins), so every command printed the notice and its "--trace-warnings" hint on
// standard error. Through MCP that text reached the AI in every result and read like a fault.
// It must load before the CLI's import graph, because Node loads node:wasi while that graph links.
// dev.mjs imports it first and then imports src/index.ts. The built CLI cannot do that in one
// bundle, so the server and `openldr mcp` start it with --disable-warning=ExperimentalWarning.

type Warning = string | Error;

/** True only for Node's WASI ExperimentalWarning. */
export function isWasiNotice(warning: Warning, type: unknown): boolean {
  const message = typeof warning === 'string' ? warning : warning.message;
  const kind = typeof type === 'string' ? type
    : typeof type === 'object' && type !== null && typeof (type as { type?: unknown }).type === 'string' ? (type as { type: string }).type
    : typeof warning === 'string' ? undefined : warning.name;
  return kind === 'ExperimentalWarning' && message.startsWith('WASI is an experimental feature');
}

const original = process.emitWarning.bind(process) as (...args: unknown[]) => void;
process.emitWarning = ((warning: Warning, ...rest: unknown[]) => {
  if (isWasiNotice(warning, rest[0])) return;
  original(warning, ...rest);
}) as typeof process.emitWarning;
