import { describe, it, expect } from 'vitest';
import { formatInZone, describeWhen, timeZoneOptions, hourLabel } from './schedule-time';

// Schedule hour plan, Task 6: Next and Last show the stored instant in the schedule's zone, never a
// made-up HH:00, and the viewer's own time when their zone differs.
describe('schedule time', () => {
  it('formats_the_stored_instant_in_the_schedule_zone', () => {
    expect(formatInZone('2026-10-03T15:30:00Z', 'Australia/Lord_Howe')).toBe('2026-10-04 02:30');
    expect(formatInZone('2026-06-02T05:00:00Z', 'Africa/Maputo')).toBe('2026-06-02 07:00');
  });

  it('describes_the_viewer_time_only_when_the_zone_differs', () => {
    expect(describeWhen('2026-10-03T15:30:00Z', 'Australia/Lord_Howe', 'UTC'))
      .toEqual({ inZone: '2026-10-04 02:30 Australia/Lord_Howe', viewer: '2026-10-03 15:30' });
    expect(describeWhen('2026-06-02T05:00:00Z', 'Africa/Maputo', 'Africa/Maputo'))
      .toEqual({ inZone: '2026-06-02 07:00 Africa/Maputo', viewer: null });
  });

  it('a_zone_this_browser_does_not_know_falls_back_to_UTC_instead_of_throwing', () => {
    expect(formatInZone('2026-06-02T05:00:00Z', 'Not/A_Zone')).toBe('2026-06-02 05:00 UTC');
    expect(describeWhen('2026-06-02T05:00:00Z', 'Not/A_Zone', 'Africa/Maputo').inZone).toBe('2026-06-02 05:00 UTC Not/A_Zone');
  });

  it('lists_named_zones_with_UTC', () => {
    const zones = timeZoneOptions();
    expect(zones).toContain('UTC');
    expect(zones).toContain('Africa/Maputo');
    expect(zones.some((z) => z.startsWith('+'))).toBe(false);
  });

  it('labels_hours_00_to_23', () => {
    expect(hourLabel(0)).toBe('00:00');
    expect(hourLabel(23)).toBe('23:00');
  });
});
