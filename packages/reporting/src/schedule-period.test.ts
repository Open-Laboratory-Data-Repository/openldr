import { describe, it, expect } from 'vitest';
import { nextRunAt, periodFor, isValidTimeZone, formatInZone, type ScheduleTiming } from './schedule-period';

const iso = (d: Date) => d.toISOString();
const day = (d: Date) => d.toISOString().slice(0, 10);
const utc6 = (frequency: ScheduleTiming['frequency'], dayOfWeek: number | null = null, dayOfMonth: number | null = null): ScheduleTiming =>
  ({ frequency, dayOfWeek, dayOfMonth, runHour: 6, timeZone: 'UTC' });

describe('nextRunAt', () => {
  it('daily → next day 06:00 UTC', () => {
    expect(iso(nextRunAt(utc6('daily'), new Date('2026-03-10T12:00:00Z'))))
      .toBe('2026-03-11T06:00:00.000Z');
  });
  it('weekly → next occurrence of dayOfWeek (1=Mon) at 06:00', () => {
    expect(iso(nextRunAt(utc6('weekly', 1), new Date('2026-03-10T12:00:00Z'))))
      .toBe('2026-03-16T06:00:00.000Z');
  });
  it('weekly defaults to Monday when dayOfWeek is null', () => {
    expect(iso(nextRunAt(utc6('weekly'), new Date('2026-03-10T12:00:00Z'))))
      .toBe('2026-03-16T06:00:00.000Z');
  });
  it('monthly → next month on dayOfMonth, capped at 28', () => {
    expect(iso(nextRunAt(utc6('monthly', null, 31), new Date('2026-03-10T12:00:00Z'))))
      .toBe('2026-04-28T06:00:00.000Z');
  });
  it('quarterly → first day of next quarter at 06:00', () => {
    expect(iso(nextRunAt(utc6('quarterly'), new Date('2026-03-10T12:00:00Z'))))
      .toBe('2026-04-01T06:00:00.000Z');
  });

  it('utc_hour_6_matches_the_old_instants', () => {
    const from = new Date('2026-03-10T12:00Z');
    expect(iso(nextRunAt(utc6('daily'), from))).toBe('2026-03-11T06:00:00.000Z');
    expect(iso(nextRunAt(utc6('weekly', 1), from))).toBe('2026-03-16T06:00:00.000Z');
    expect(iso(nextRunAt(utc6('monthly', null, 15), from))).toBe('2026-04-15T06:00:00.000Z');
  });

  it('first_run_is_next_period_even_when_the_hour_is_ahead_today', () => {
    expect(iso(nextRunAt({ ...utc6('daily'), runHour: 23 }, new Date('2026-03-10T01:00Z'))))
      .toBe('2026-03-11T23:00:00.000Z');
  });

  it('daily_at_7_in_maputo_is_05_utc', () => {
    expect(iso(nextRunAt({ ...utc6('daily'), runHour: 7, timeZone: 'Africa/Maputo' }, new Date('2026-06-01T10:00Z'))))
      .toBe('2026-06-02T05:00:00.000Z');
  });

  it('weekly_monday_in_auckland_follows_the_local_weekday', () => {
    expect(iso(nextRunAt({ ...utc6('weekly', 1), timeZone: 'Pacific/Auckland' }, new Date('2026-06-01T00:00Z'))))
      .toBe('2026-06-07T18:00:00.000Z');
  });

  it('lisbon_spring_gap_runs_at_the_first_valid_instant', () => {
    expect(iso(nextRunAt({ ...utc6('daily'), runHour: 1, timeZone: 'Europe/Lisbon' }, new Date('2026-03-28T12:00Z'))))
      .toBe('2026-03-29T01:00:00.000Z');
  });

  it('lisbon_autumn_repeat_runs_once_at_the_first_occurrence', () => {
    expect(iso(nextRunAt({ ...utc6('daily'), runHour: 1, timeZone: 'Europe/Lisbon' }, new Date('2026-10-24T12:00Z'))))
      .toBe('2026-10-25T00:00:00.000Z');
  });

  it('lord_howe_half_hour_gap_runs_at_02_30', () => {
    const at = nextRunAt({ ...utc6('daily'), runHour: 2, timeZone: 'Australia/Lord_Howe' }, new Date('2026-10-03T00:00Z'));
    expect(iso(at)).toBe('2026-10-03T15:30:00.000Z');
    expect(formatInZone(at, 'Australia/Lord_Howe')).toBe('2026-10-04 02:30');
  });
});

describe('periodFor', () => {
  it('daily → previous calendar day', () => {
    const p = periodFor('daily', new Date('2026-03-11T06:00:00Z'), 'UTC');
    expect(iso(p.start)).toBe('2026-03-10T00:00:00.000Z');
    expect(iso(p.end)).toBe('2026-03-10T23:59:59.999Z');
  });
  it('weekly → the 7 days ending the day before runAt', () => {
    const p = periodFor('weekly', new Date('2026-03-16T06:00:00Z'), 'UTC');
    expect(iso(p.start)).toBe('2026-03-09T00:00:00.000Z');
    expect(iso(p.end)).toBe('2026-03-15T23:59:59.999Z');
  });
  it('monthly → previous calendar month', () => {
    const p = periodFor('monthly', new Date('2026-03-05T06:00:00Z'), 'UTC');
    expect(iso(p.start)).toBe('2026-02-01T00:00:00.000Z');
    expect(iso(p.end)).toBe('2026-02-28T23:59:59.999Z');
  });
  it('quarterly → previous calendar quarter', () => {
    const p = periodFor('quarterly', new Date('2026-04-15T06:00:00Z'), 'UTC');
    expect(iso(p.start)).toBe('2026-01-01T00:00:00.000Z');
    expect(iso(p.end)).toBe('2026-03-31T23:59:59.999Z');
  });

  it('run_at_01_dar_es_salaam_covers_the_local_yesterday', () => {
    const p = periodFor('daily', new Date('2026-06-01T22:00Z'), 'Africa/Dar_es_Salaam');
    expect(day(p.start)).toBe('2026-06-01');
    expect(day(p.end)).toBe('2026-06-01');
    expect(iso(p.start)).toBe('2026-06-01T00:00:00.000Z');
  });

  it('monthly_period_in_maputo_is_the_local_previous_month', () => {
    const p = periodFor('monthly', new Date('2026-07-01T04:00Z'), 'Africa/Maputo');
    expect(day(p.start)).toBe('2026-06-01');
    expect(day(p.end)).toBe('2026-06-30');
  });
});

describe('isValidTimeZone', () => {
  it('accepts named zones', () => {
    for (const tz of ['Africa/Maputo', 'UTC', 'Etc/GMT-3']) expect(isValidTimeZone(tz)).toBe(true);
  });
  it('refuses offsets, unknown names and empty', () => {
    for (const tz of ['Mars/Base', '+03:00', '-0300', 'GMT+03:00', '']) expect(isValidTimeZone(tz)).toBe(false);
  });
});
