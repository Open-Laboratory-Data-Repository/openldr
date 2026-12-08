import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import '@/i18n';

const { createSchedule, updateSchedule } = vi.hoisted(() => ({
  createSchedule: vi.fn(async () => ({ id: 's1' })),
  updateSchedule: vi.fn(async () => ({ id: 's1' })),
}));
vi.mock('../api', () => ({ createSchedule, updateSchedule }));
const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));
vi.mock('sonner', () => ({ toast }));
// The browser's zone, fixed so the default is known.
vi.mock('./schedule-time', async (importActual) => ({
  ...(await importActual<typeof import('./schedule-time')>()),
  viewerTimeZone: () => 'Africa/Maputo',
}));

import { ScheduleDialog } from './ScheduleDialog';
import type { ReportParamMeta } from '../api';

const parameters: ReportParamMeta[] = [
  { id: 'dateRange', label: 'Date range', type: 'daterange', required: false },
  { id: 'facility', label: 'Facility', type: 'select', required: false, optionsKey: 'facility' },
];

beforeEach(() => vi.clearAllMocks());

async function saveFromMenu() {
  fireEvent.keyDown(screen.getByRole('button', { name: 'Actions' }), { key: 'Enter' });
  fireEvent.click(await screen.findByRole('menuitem', { name: 'Save' }));
}

describe('ScheduleDialog', () => {
  it('creates a schedule with the selected frequency + params', async () => {
    const onSaved = vi.fn();
    render(
      <ScheduleDialog open reportId="amr-resistance" parameters={parameters}
        options={{ facility: [{ value: 'F1', label: 'F1' }] }} initialParams={{ facility: 'F1' }}
        onClose={() => {}} onSaved={onSaved} />,
    );
    expect(screen.queryByText(/day of week|jour de la semaine|dia da semana/i)).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^save$/i })).not.toBeInTheDocument();
    fireEvent.keyDown(screen.getByRole('button', { name: 'Actions' }), { key: 'Enter' });
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Save' }));
    await waitFor(() => expect(createSchedule).toHaveBeenCalledWith('amr-resistance', expect.objectContaining({
      frequency: 'monthly', outputFormat: expect.any(String), params: { facility: 'F1' },
    })));
    expect(onSaved).toHaveBeenCalled();
  });

  it('updates an existing schedule and discards fixed date-window parameters', async () => {
    const onSaved = vi.fn();
    render(<ScheduleDialog open reportId="report-1" parameters={parameters} options={{}} initialParams={{}}
      existing={{ id: 's2', reportId: 'report-1', frequency: 'weekly', dayOfWeek: 3, dayOfMonth: null,
        outputFormat: 'csv', params: { facility: 'F2', from: '2026-01-01', to: '2026-01-31' },
        enabled: false, lastRunAt: null, nextDueAt: null, createdBy: null, runHour: 6, timeZone: 'UTC' }} onClose={() => {}} onSaved={onSaved} />);
    await saveFromMenu();
    await waitFor(() => expect(updateSchedule).toHaveBeenCalledWith('s2', {
      frequency: 'weekly', dayOfWeek: 3, dayOfMonth: null, outputFormat: 'csv', params: { facility: 'F2' }, runHour: 6, timeZone: 'UTC',
    }));
    expect(createSchedule).not.toHaveBeenCalled();
    expect(onSaved).toHaveBeenCalledOnce();
  });

  it('retains the editor and reports a failed save', async () => {
    toast.error.mockClear();
    createSchedule.mockRejectedValueOnce(new Error('offline'));
    const onClose = vi.fn();
    const onSaved = vi.fn();
    render(<ScheduleDialog open reportId="report-1" parameters={[]} options={{}} initialParams={{}} onClose={onClose} onSaved={onSaved} />);
    await saveFromMenu();
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith('Could not save the schedule.'));
    expect(screen.queryByText('Could not save the schedule.')).not.toBeInTheDocument();
    expect(screen.getByRole('combobox', { name: 'Frequency' })).toHaveTextContent('Monthly');
    expect(onClose).not.toHaveBeenCalled();
    expect(onSaved).not.toHaveBeenCalled();
  });

  it('closes without saving a draft', () => {
    const onClose = vi.fn();
    render(<ScheduleDialog open reportId="report-1" parameters={[]} options={{}} initialParams={{}} onClose={onClose} onSaved={() => {}} />);
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    expect(onClose).toHaveBeenCalledOnce();
    expect(createSchedule).not.toHaveBeenCalled();
    expect(updateSchedule).not.toHaveBeenCalled();
  });
});

describe('ScheduleDialog hour and timezone (schedule hour plan, Task 6)', () => {
  it('new_schedule_defaults_to_the_browser_zone_and_hour_06', () => {
    render(<ScheduleDialog open reportId="r1" parameters={[]} options={{}} initialParams={{}} onClose={() => {}} onSaved={() => {}} />);
    expect(screen.getByRole('combobox', { name: 'Hour' })).toHaveTextContent('06:00');
    expect(screen.getByRole('combobox', { name: 'Timezone' })).toHaveTextContent('Africa/Maputo');
  });

  it('saving_sends_runHour_and_timeZone', async () => {
    render(<ScheduleDialog open reportId="r1" parameters={[]} options={{}} initialParams={{}} onClose={() => {}} onSaved={() => {}} />);
    await saveFromMenu();
    await waitFor(() => expect(createSchedule).toHaveBeenCalledWith('r1', expect.objectContaining({ runHour: 6, timeZone: 'Africa/Maputo' })));
  });

  it('editing_shows_the_stored_hour_and_zone', () => {
    render(<ScheduleDialog open reportId="r1" parameters={[]} options={{}} initialParams={{}}
      existing={{ id: 's3', reportId: 'r1', frequency: 'daily', dayOfWeek: null, dayOfMonth: null, outputFormat: 'csv', params: {},
        enabled: true, lastRunAt: null, nextDueAt: null, createdBy: null, runHour: 8, timeZone: 'Europe/Lisbon' }}
      onClose={() => {}} onSaved={() => {}} />);
    expect(screen.getByRole('combobox', { name: 'Hour' })).toHaveTextContent('08:00');
    expect(screen.getByRole('combobox', { name: 'Timezone' })).toHaveTextContent('Europe/Lisbon');
  });

  it('editing_shows_a_stored_zone_the_browser_list_leaves_out', () => {
    render(<ScheduleDialog open reportId="r1" parameters={[]} options={{}} initialParams={{}}
      existing={{ id: 's4', reportId: 'r1', frequency: 'daily', dayOfWeek: null, dayOfMonth: null, outputFormat: 'csv', params: {},
        enabled: true, lastRunAt: null, nextDueAt: null, createdBy: null, runHour: 6, timeZone: 'Etc/GMT-3' }}
      onClose={() => {}} onSaved={() => {}} />);
    expect(screen.getByRole('combobox', { name: 'Timezone' })).toHaveTextContent('Etc/GMT-3');
  });

  it('zone_list_filters_as_you_type', async () => {
    render(<ScheduleDialog open reportId="r1" parameters={[]} options={{}} initialParams={{}} onClose={() => {}} onSaved={() => {}} />);
    fireEvent.click(screen.getByRole('combobox', { name: 'Timezone' }));
    fireEvent.change(await screen.findByRole('textbox', { name: 'Search timezones' }), { target: { value: 'lord' } });
    expect(await screen.findByRole('option', { name: 'Australia/Lord_Howe' })).toBeInTheDocument();
    expect(screen.queryByRole('option', { name: 'Africa/Maputo' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('option', { name: 'Australia/Lord_Howe' }));
    await saveFromMenu();
    await waitFor(() => expect(createSchedule).toHaveBeenCalledWith('r1', expect.objectContaining({ timeZone: 'Australia/Lord_Howe' })));
  });
});
