import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  service: {
    list: vi.fn(), add: vi.fn(), change: vi.fn(), remove: vi.fn(), runNow: vi.fn(),
  },
  close: vi.fn(),
  createAppContext: vi.fn(),
  servedCaller: vi.fn(async (): Promise<unknown> => 'local'),
}));

vi.mock('@openldr/config', () => ({ loadConfig: vi.fn(() => ({ config: true })) }));
vi.mock('./served-caller', () => ({ servedCaller: mocks.servedCaller }));
vi.mock('@openldr/bootstrap', async () => {
  const actual = await vi.importActual<typeof import('@openldr/bootstrap')>('@openldr/bootstrap');
  return {
    createAppContext: mocks.createAppContext,
    ScheduleRuleError: actual.ScheduleRuleError,
    ScheduleNotFoundError: actual.ScheduleNotFoundError,
  };
});

import { ScheduleNotFoundError, ScheduleRuleError } from '@openldr/bootstrap';
import {
  runReportSchedulesAdd, runReportSchedulesChange, runReportSchedulesList, runReportSchedulesRemove, runReportSchedulesRun,
} from './report-schedules';

let out: string[];
let err: string[];
const schedule = {
  id: 's1', reportId: 'r1', params: {}, frequency: 'daily', dayOfWeek: null, dayOfMonth: null, outputFormat: 'csv',
  enabled: true, lastRunAt: null, nextDueAt: new Date('2026-06-02T05:00:00Z'), createdBy: null, runHour: 7, timeZone: 'Africa/Maputo',
};
const run = {
  id: 'run1', scheduleId: 's1', reportId: 'r1', reportName: 'Report one', runAt: new Date('2026-06-01T10:00:00Z'),
  periodStart: new Date('2026-05-31T00:00:00Z'), periodEnd: new Date('2026-05-31T23:59:59.999Z'), outputFormat: 'csv',
  objectKey: 'k', byteSize: 3, rowCount: 4, status: 'success', errorMessage: null, dueAt: null,
};

beforeEach(() => {
  vi.clearAllMocks();
  mocks.createAppContext.mockResolvedValue({ reportScheduleService: mocks.service, close: mocks.close });
  mocks.service.list.mockResolvedValue({ schedules: [schedule], total: 1 });
  mocks.service.add.mockResolvedValue(schedule);
  mocks.service.change.mockResolvedValue(schedule);
  mocks.service.remove.mockResolvedValue(true);
  mocks.service.runNow.mockResolvedValue(run);
  out = [];
  err = [];
  vi.spyOn(process.stdout, 'write').mockImplementation((s) => { out.push(String(s)); return true; });
  vi.spyOn(process.stderr, 'write').mockImplementation((s) => { err.push(String(s)); return true; });
});

describe('openldr report schedules (schedule hour plan, Task 5)', () => {
  it('add_defaults_the_zone_to_the_machine_zone_and_hour_6', async () => {
    expect(await runReportSchedulesAdd('r1', { frequency: 'daily', format: 'csv', json: false })).toBe(0);
    const [reportId, input, actor] = mocks.service.add.mock.calls[0]!;
    expect(reportId).toBe('r1');
    expect(input).toMatchObject({ frequency: 'daily', outputFormat: 'csv', runHour: 6, timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone });
    expect(actor).toMatchObject({ actorType: 'cli' });
    expect(out.join('')).toContain('s1');
    expect(mocks.close).toHaveBeenCalled();
  });

  it('add_passes_hour_zone_days_and_params', async () => {
    await runReportSchedulesAdd('r1', {
      frequency: 'weekly', format: 'pdf', dayOfWeek: '1', hour: '7', timezone: 'Africa/Maputo', param: ['facility=F1'], json: false,
    });
    expect(mocks.service.add.mock.calls[0]![1]).toEqual({
      frequency: 'weekly', outputFormat: 'pdf', dayOfWeek: 1, runHour: 7, timeZone: 'Africa/Maputo', params: { facility: 'F1' },
    });
  });

  it('a_param_that_is_not_key_equals_value_exits_1_before_the_service', async () => {
    expect(await runReportSchedulesChange('s1', { param: ['facility'], json: false })).toBe(1);
    expect(err.join('')).toContain('parameter must be key=value: facility');
    expect(await runReportSchedulesAdd('r1', { frequency: 'daily', format: 'csv', param: ['=x'], json: true })).toBe(1);
    expect(mocks.service.change).not.toHaveBeenCalled();
    expect(mocks.service.add).not.toHaveBeenCalled();
  });

  it('a_blank_hour_or_day_exits_1_and_never_becomes_0', async () => {
    expect(await runReportSchedulesChange('s1', { hour: ' ', json: false })).toBe(1);
    expect(err.join('')).toContain('--hour is empty');
    expect(await runReportSchedulesAdd('r1', { frequency: 'weekly', format: 'csv', dayOfWeek: '', json: false })).toBe(1);
    expect(mocks.service.change).not.toHaveBeenCalled();
    expect(mocks.service.add).not.toHaveBeenCalled();
  });

  it('list_reads_every_page', async () => {
    const many = Array.from({ length: 450 }, (_, i) => ({ ...schedule, id: `s${i}` }));
    mocks.service.list.mockImplementation(async ({ limit, offset }: { limit: number; offset: number }) => ({ schedules: many.slice(offset, offset + limit), total: many.length }));
    expect(await runReportSchedulesList({ json: true })).toBe(0);
    expect(JSON.parse(out.join(''))).toHaveLength(450);
  });

  it('a_failure_opening_the_app_still_prints_one_json_error', async () => {
    mocks.createAppContext.mockRejectedValueOnce(new Error('database unreachable'));
    expect(await runReportSchedulesList({ json: true })).toBe(1);
    expect(JSON.parse(out.join(''))).toEqual({ error: 'database unreachable' });
  });

  it('add_with_hour_25_exits_1_and_writes_nothing', async () => {
    mocks.service.add.mockRejectedValueOnce(new ScheduleRuleError('hour must be a whole number from 0 to 23, not 25'));
    expect(await runReportSchedulesAdd('r1', { frequency: 'daily', format: 'csv', hour: '25', json: false })).toBe(1);
    expect(err.join('')).toContain('report schedules add failed: hour must be a whole number from 0 to 23');
    expect(out.join('')).toBe('');
  });

  it('add_with_an_hour_that_is_not_a_number_exits_1', async () => {
    mocks.service.add.mockRejectedValueOnce(new ScheduleRuleError('hour must be a whole number from 0 to 23, not NaN'));
    expect(await runReportSchedulesAdd('r1', { frequency: 'daily', format: 'csv', hour: 'seven', json: false })).toBe(1);
    expect(Number.isNaN(mocks.service.add.mock.calls[0]![1].runHour)).toBe(true);
  });

  it('add_for_an_unknown_report_exits_1_with_not_found', async () => {
    mocks.service.add.mockRejectedValueOnce(new ScheduleNotFoundError('report not found: nope'));
    expect(await runReportSchedulesAdd('nope', { frequency: 'daily', format: 'csv', json: true })).toBe(1);
    expect(JSON.parse(out.join(''))).toEqual({ error: 'report not found: nope' });
  });

  it('change_sends_only_the_flags_given_and_enable_or_disable', async () => {
    await runReportSchedulesChange('s1', { hour: '8', disable: true, json: false });
    expect(mocks.service.change.mock.calls[0]![1]).toEqual({ runHour: 8, enabled: false });
    await runReportSchedulesChange('s1', { timezone: 'UTC', enable: true, json: false });
    expect(mocks.service.change.mock.calls[1]![1]).toEqual({ timeZone: 'UTC', enabled: true });
  });

  it('change_with_both_enable_and_disable_exits_1_without_calling_the_service', async () => {
    expect(await runReportSchedulesChange('s1', { enable: true, disable: true, json: false })).toBe(1);
    expect(mocks.service.change).not.toHaveBeenCalled();
  });

  it('remove_without_force_exits_1', async () => {
    expect(await runReportSchedulesRemove('s1', { force: false, json: false })).toBe(1);
    expect(err.join('')).toContain('--force');
    expect(mocks.service.remove).not.toHaveBeenCalled();
    expect(mocks.createAppContext).not.toHaveBeenCalled();
  });

  it('remove_with_force_removes_and_an_unknown_id_exits_1', async () => {
    expect(await runReportSchedulesRemove('s1', { force: true, json: false })).toBe(0);
    mocks.service.remove.mockResolvedValueOnce(false);
    expect(await runReportSchedulesRemove('nope', { force: true, json: false })).toBe(1);
    expect(err.join('')).toContain('schedule not found: nope');
  });

  it('list_json_prints_one_array_with_runHour_and_timeZone', async () => {
    expect(await runReportSchedulesList({ report: 'r1', json: true })).toBe(0);
    expect(mocks.service.list).toHaveBeenCalledWith({ reportId: 'r1', limit: 200, offset: 0 });
    const parsed = JSON.parse(out.join(''));
    expect(Array.isArray(parsed)).toBe(true);
    expect(parsed[0]).toMatchObject({ id: 's1', runHour: 7, timeZone: 'Africa/Maputo', nextDueAt: '2026-06-02T05:00:00.000Z' });
  });

  it('list_text_shows_the_next_run_in_the_schedule_zone', async () => {
    await runReportSchedulesList({ json: false });
    expect(out.join('')).toContain('07:00 Africa/Maputo');
    expect(out.join('')).toContain('next 2026-06-02 07:00');
  });

  it('run_prints_its_own_record_and_exits_1_when_that_run_failed', async () => {
    expect(await runReportSchedulesRun('s1', { json: false })).toBe(0);
    expect(mocks.service.runNow).toHaveBeenCalledWith('s1', expect.objectContaining({ actorType: 'cli' }), { wait: true });
    expect(out.join('')).toContain('run run1: success (4 rows, period 2026-05-31 to 2026-05-31)');
    mocks.service.runNow.mockResolvedValueOnce({ ...run, status: 'failed', errorMessage: 'render failed', rowCount: null });
    expect(await runReportSchedulesRun('s1', { json: false })).toBe(1);
    expect(err.join('')).toContain('render failed');
  });

  it('run_json_prints_exactly_one_object', async () => {
    mocks.service.runNow.mockResolvedValueOnce({ ...run, status: 'failed', errorMessage: 'render failed' });
    expect(await runReportSchedulesRun('s1', { json: true })).toBe(1);
    expect(JSON.parse(out.join(''))).toMatchObject({ id: 'run1', status: 'failed' });
  });

  it('each_mutation_audits_through_cliActor', async () => {
    await runReportSchedulesAdd('r1', { frequency: 'daily', format: 'csv', json: false });
    await runReportSchedulesChange('s1', { hour: '9', json: false });
    await runReportSchedulesRemove('s1', { force: true, json: false });
    await runReportSchedulesRun('s1', { json: false });
    for (const call of [mocks.service.add.mock.calls[0]![2], mocks.service.change.mock.calls[0]![2],
      mocks.service.remove.mock.calls[0]![1], mocks.service.runNow.mock.calls[0]![1]]) {
      expect(call).toMatchObject({ actorType: 'cli' });
    }
  });

  it('a_served_caller_without_reports_edit_templates_is_refused', async () => {
    mocks.servedCaller.mockResolvedValue({ id: 'u2', roleIds: [], capabilities: ['reports.view'], dataScope: {} });
    expect(await runReportSchedulesAdd('r1', { frequency: 'daily', format: 'csv', json: false })).toBe(1);
    expect(err.join('')).toContain('reports.edit_templates');
    expect(mocks.service.add).not.toHaveBeenCalled();
    expect(await runReportSchedulesList({ json: false })).toBe(0);
    mocks.servedCaller.mockResolvedValue({ id: 'u3', roleIds: [], capabilities: [], dataScope: {} });
    expect(await runReportSchedulesList({ json: false })).toBe(1);
    mocks.servedCaller.mockResolvedValue('local');
  });
});
