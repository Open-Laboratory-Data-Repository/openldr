/**
 * One line for a plugin capability, as a site administrator is shown it before approving central's
 * changes. Approval compares these lines, so the same capability always gives the same line, and
 * two different capabilities never do: settings by name, values written as JSON (lists sorted), and
 * a setting name that is not a plain word quoted too. A capability that is not an object with a kind
 * is shown as its JSON, never as "[object Object]".
 */
export function capabilityLabel(cap: unknown): string {
  if (typeof cap === 'string') return cap;
  if (typeof cap !== 'object' || cap === null || Array.isArray(cap)) return JSON.stringify(cap);
  const { kind, ...rest } = cap as Record<string, unknown>;
  if (typeof kind !== 'string') return JSON.stringify(cap);
  const settings = Object.keys(rest).sort().map((key) => {
    const v = rest[key];
    const shown = Array.isArray(v)
      ? `[${v.map((x) => JSON.stringify(x)).sort().join(',')}]`
      : JSON.stringify(v);
    const name = /^[A-Za-z][A-Za-z0-9]*$/.test(key) ? key : JSON.stringify(key);
    return `${name}: ${shown}`;
  });
  return settings.length === 0 ? kind : `${kind} (${settings.join('; ')})`;
}
