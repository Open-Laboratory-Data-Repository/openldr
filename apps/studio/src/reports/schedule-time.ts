/**
 * Times for report schedules (schedule hour plan, Task 6). A schedule runs at a whole local hour in a
 * named zone. Next and Last show the instant the server stored, in the schedule's zone, and the
 * viewer's own time beside it when their zone differs. Never a made-up HH:00: after a summer-time
 * change the run may be at 02:30, and that is what shows.
 */

/** The zone this browser is in, such as Africa/Maputo. */
export function viewerTimeZone(): string {
  return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
}

/**
 * Every zone name this browser knows, with UTC, sorted. `keep` adds a zone the browser's list leaves
 * out, such as Etc/GMT-3 set from the CLI, so an edit still shows the schedule's own zone.
 */
export function timeZoneOptions(keep?: string): string[] {
  const supported = (Intl as unknown as { supportedValuesOf?: (k: string) => string[] }).supportedValuesOf;
  const zones = new Set(supported ? supported('timeZone') : []);
  zones.add('UTC');
  zones.add(viewerTimeZone());
  if (keep) zones.add(keep);
  return [...zones].sort();
}

export const hourLabel = (h: number) => `${String(h).padStart(2, '0')}:00`;

/**
 * `YYYY-MM-DD HH:mm` of `iso` in `zone`. A zone this browser does not know (a name the server accepted
 * from the CLI, say) shows the time in UTC, marked so, instead of breaking the list.
 */
export function formatInZone(iso: string, zone: string): string {
  const parts: Record<string, string> = {};
  let f: Intl.DateTimeFormat;
  try {
    f = new Intl.DateTimeFormat('en-US', {
      timeZone: zone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit',
    });
  } catch {
    return `${formatInZone(iso, 'UTC')} UTC`;
  }
  for (const p of f.formatToParts(new Date(iso))) parts[p.type] = p.value;
  return `${parts.year}-${parts.month}-${parts.day} ${parts.hour}:${parts.minute}`;
}

/** The time in the schedule's zone, and the viewer's time when their zone is a different one. */
export function describeWhen(iso: string, zone: string, viewerZone: string): { inZone: string; viewer: string | null } {
  return {
    inZone: `${formatInZone(iso, zone)} ${zone}`,
    viewer: viewerZone === zone ? null : formatInZone(iso, viewerZone),
  };
}
