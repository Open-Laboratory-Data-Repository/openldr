import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { MoreHorizontal } from 'lucide-react';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import type { BackupSchedule, BackupScheduleView } from '@/api';

/** Settings > Backups: the nightly schedule. Save lives in the sheet's dots menu. onSave answers
 *  null when it saved, or the message to show. */
export function BackupScheduleSheet({ open, schedule, onOpenChange, onSave }: {
  open: boolean;
  schedule: BackupScheduleView | null;
  onOpenChange: (open: boolean) => void;
  onSave: (s: BackupSchedule) => Promise<string | null>;
}) {
  const { t } = useTranslation();
  const [enabled, setEnabled] = useState(false);
  const [time, setTime] = useState('02:00');
  const [keepDays, setKeepDays] = useState('14');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open || !schedule) return;
    setEnabled(schedule.enabled);
    setTime(schedule.time);
    setKeepDays(String(schedule.keepDays));
    setError(null);
  }, [open, schedule]);

  async function save() {
    if (busy) return;
    setBusy(true);
    const failed = await onSave({ enabled, time, keepDays: Number(keepDays) });
    setBusy(false);
    setError(failed);
  }

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent className="flex w-full flex-col gap-0 overflow-y-auto p-0 sm:max-w-lg">
        <SheetHeader className="border-b border-border px-6 py-4">
          <div className="flex items-start justify-between gap-2 pr-6">
            <div className="min-w-0">
              <SheetTitle>{t('settings.backups.sheetTitle')}</SheetTitle>
              <SheetDescription>{t('settings.backups.sheetDescription')}</SheetDescription>
            </div>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="ghost" size="icon" className="h-7 w-7 shrink-0" data-testid="backup-schedule-menu" aria-label={t('settings.backups.sheetActions')}>
                  <MoreHorizontal className="h-4 w-4" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuItem data-testid="backup-schedule-save" disabled={busy} onClick={() => void save()}>{t('settings.backups.save')}</DropdownMenuItem>
                <DropdownMenuItem onClick={() => onOpenChange(false)}>{t('settings.backups.cancel')}</DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </SheetHeader>

        {error ? <div className="border-b border-border px-6 py-3 text-sm text-destructive" data-testid="backup-schedule-error">{error}</div> : null}

        <div data-testid="backup-schedule-fields" className="grid grid-cols-[auto_minmax(0,1fr)] items-center gap-x-4 gap-y-3 px-6 py-4 text-sm">
          <Label className="whitespace-nowrap">{t('settings.backups.enabled')}</Label>
          <div><Switch checked={enabled} onCheckedChange={setEnabled} aria-label={t('settings.backups.enabled')} data-testid="backup-schedule-enabled" /></div>

          <Label htmlFor="backup-time" className="whitespace-nowrap">{t('settings.backups.time')}</Label>
          <Input id="backup-time" type="time" value={time} onChange={(e) => setTime(e.target.value)} />

          <Label htmlFor="backup-keep" className="whitespace-nowrap">{t('settings.backups.keepDays')}</Label>
          <Input id="backup-keep" type="number" inputMode="numeric" min={1} max={365} value={keepDays} onChange={(e) => setKeepDays(e.target.value)} />

          <span />
          <p className="text-xs text-muted-foreground" data-testid="backup-schedule-zone">
            {schedule?.timezone ? t('settings.backups.zoneNote', { zone: schedule.timezone }) : t('settings.backups.utcNote')}
          </p>
        </div>
      </SheetContent>
    </Sheet>
  );
}
