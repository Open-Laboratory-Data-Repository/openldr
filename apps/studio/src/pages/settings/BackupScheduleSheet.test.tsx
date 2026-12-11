import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import '@/i18n';
import { BackupScheduleSheet } from './BackupScheduleSheet';
import { en } from '@/i18n/en';
import { fr } from '@/i18n/fr';
import { pt } from '@/i18n/pt';

const schedule = { enabled: false, time: '02:00', keepDays: 14, timezone: 'Africa/Dar_es_Salaam' };
const openMenu = (trigger: HTMLElement) => fireEvent.pointerDown(trigger, { button: 0, ctrlKey: false, pointerType: 'mouse' });

describe('BackupScheduleSheet', () => {
  it('puts each label left of its field', () => {
    render(<BackupScheduleSheet open schedule={schedule} onOpenChange={() => {}} onSave={async () => null} />);
    const grid = screen.getByTestId('backup-schedule-fields');
    expect(grid.className).toContain('grid-cols-[auto_minmax(0,1fr)]');
    expect(screen.getByLabelText('Start time')).toBeTruthy();
    expect(screen.getByLabelText('Keep days')).toBeTruthy();
  });

  it('saves from its dots menu with what was changed', async () => {
    const onSave = vi.fn(async () => null);
    render(<BackupScheduleSheet open schedule={schedule} onOpenChange={() => {}} onSave={onSave} />);
    fireEvent.click(screen.getByTestId('backup-schedule-enabled'));
    fireEvent.change(screen.getByLabelText('Start time'), { target: { value: '03:30' } });
    fireEvent.change(screen.getByLabelText('Keep days'), { target: { value: '7' } });
    openMenu(screen.getByTestId('backup-schedule-menu'));
    fireEvent.click(await screen.findByTestId('backup-schedule-save'));
    await waitFor(() => expect(onSave).toHaveBeenCalledWith({ enabled: true, time: '03:30', keepDays: 7 }));
  });

  it('shows the error the save gives back', async () => {
    render(<BackupScheduleSheet open schedule={schedule} onOpenChange={() => {}} onSave={async () => 'keep days must be a whole number from 1 to 365'} />);
    openMenu(screen.getByTestId('backup-schedule-menu'));
    fireEvent.click(await screen.findByTestId('backup-schedule-save'));
    expect(await screen.findByText('keep days must be a whole number from 1 to 365')).toBeTruthy();
  });

  it('says the time is in the lab time zone, or in UTC when none is set', () => {
    const { rerender } = render(<BackupScheduleSheet open schedule={schedule} onOpenChange={() => {}} onSave={async () => null} />);
    expect(screen.getByText('In the lab time zone, Africa/Dar_es_Salaam.')).toBeTruthy();
    rerender(<BackupScheduleSheet open schedule={{ ...schedule, timezone: null }} onOpenChange={() => {}} onSave={async () => null} />);
    expect(screen.getByText('In UTC: no lab time zone is set. Set one in Settings > Laboratory.')).toBeTruthy();
  });

  it('every settings.backups key exists in fr and pt', () => {
    const keys = (o: Record<string, unknown>, p = ''): string[] => Object.entries(o).flatMap(([k, v]) => (v && typeof v === 'object' ? keys(v as Record<string, unknown>, `${p}${k}.`) : [`${p}${k}`]));
    const enKeys = keys((en as any).settings.backups);
    expect(enKeys.length).toBeGreaterThan(10);
    expect(keys((fr as any).settings.backups ?? {})).toEqual(enKeys);
    expect(keys((pt as any).settings.backups ?? {})).toEqual(enKeys);
  });
});
