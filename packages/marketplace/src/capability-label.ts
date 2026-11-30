/**
 * One line for a plugin capability, as a site administrator is shown it before approving central's
 * changes. Approval compares these lines, so the same capability always gives the same line:
 * settings by name, list values sorted. A capability that is not an object with a kind is shown as
 * its JSON, never as "[object Object]".
 */
export function capabilityLabel(cap: unknown): string {
  if (typeof cap === 'string') return cap;
  if (typeof cap !== 'object' || cap === null || Array.isArray(cap)) return JSON.stringify(cap);
  const { kind, ...rest } = cap as Record<string, unknown>;
  if (typeof kind !== 'string') return JSON.stringify(cap);
  const settings = Object.keys(rest).sort().map((key) => {
    const v = rest[key];
    const shown = Array.isArray(v)
      ? (v.length === 0 ? 'none' : v.map((x) => (typeof x === 'string' ? x : JSON.stringify(x))).sort().join(', '))
      : typeof v === 'string' ? v : JSON.stringify(v);
    return `${key}: ${shown}`;
  });
  return settings.length === 0 ? kind : `${kind} (${settings.join('; ')})`;
}
