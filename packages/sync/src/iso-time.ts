// A strict ISO 8601 date and time with a zone, shared by the site report and the site plan
// parsers. Date.parse alone is too loose: it takes "0", "11/30/2026" and rolls 30 February over
// to 2 March.
const ISO = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(\.\d{1,9})?(Z|[+-](\d{2}):(\d{2}))$/;

/** True for an ISO 8601 date and time with Z or +hh:mm, on a real calendar day and clock time. */
export function isIsoTime(s: string): boolean {
  const m = ISO.exec(s);
  if (!m) return false;
  const [y, mo, d, h, mi, se] = m.slice(1, 7).map(Number) as [number, number, number, number, number, number];
  // A real calendar day: build it in UTC and check nothing rolled over.
  const day = new Date(Date.UTC(y, mo - 1, d));
  if (day.getUTCFullYear() !== y || day.getUTCMonth() !== mo - 1 || day.getUTCDate() !== d) return false;
  if (h > 23 || mi > 59 || se > 59) return false;
  if (m[9] !== undefined && (Number(m[9]) > 23 || Number(m[10]) > 59)) return false;
  return true;
}
