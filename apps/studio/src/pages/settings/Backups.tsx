import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { MoreHorizontal } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { TablePagination } from '@/components/ui/table-pagination';
import { StripedEmpty } from '@/components/ui/striped-empty';
import { LoadingState } from '@/components/ui/spinner';
import { downloadBackup, getBackupSchedule, listBackups, runBackup, saveBackupSchedule, type BackupEntry, type BackupSchedule, type BackupScheduleView } from '@/api';
import { SettingsHeader } from './SettingsHeader';
import { BackupScheduleSheet } from './BackupScheduleSheet';
import { formatSize } from './marketplace/RemovePluginSheet';

const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** Settings > Backups (design 2026-12-11-openldr-backup): the backups this install keeps, a backup
 *  now, the nightly schedule, and a download. `openldr backup` does the same from the CLI. */
export function Backups({ pollMs = 3000 }: { pollMs?: number } = {}) {
  const { t } = useTranslation();
  const [backups, setBackups] = useState<BackupEntry[] | null>(null);
  const [loadError, setLoadError] = useState(false);
  const [schedule, setSchedule] = useState<BackupScheduleView | null>(null);
  const [editing, setEditing] = useState(false);
  const [running, setRunning] = useState(false);
  const [page, setPage] = useState(0);
  const [pageSize, setPageSize] = useState(25);

  const load = useCallback(async () => {
    try {
      setBackups(await listBackups());
      setLoadError(false);
    } catch {
      setBackups([]);
      setLoadError(true);
    }
    try { setSchedule(await getBackupSchedule()); } catch { setSchedule(null); }
  }, []);
  useEffect(() => { void load(); }, [load]);
  // The watch after Back up now stops when the page closes.
  const mounted = useRef(true);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);

  const runNow = useCallback(async () => {
    if (running) return;
    setRunning(true);
    try {
      const { name } = await runBackup();
      // Watch the list until the run is no longer running. A list that cannot be read is tried again,
      // up to three times in a row; a list without the run (removed by hand) ends the watch.
      let failures = 0;
      while (mounted.current) {
        let list: BackupEntry[] | null = null;
        try { list = await listBackups(); failures = 0; } catch { failures += 1; }
        if (!mounted.current) return;
        if (failures >= 3) { toast.error(t('settings.backups.watchLost', { name })); break; }
        if (list) setBackups(list);
        const e = list?.find((b) => b.name === name);
        if (list && !e) { toast.error(t('settings.backups.runLost', { name })); break; }
        if (e && !e.running) {
          if (e.complete) toast.success(t('settings.backups.runDone', { name: e.name, size: formatSize(e.sizeBytes) }));
          else toast.error(t('settings.backups.runFailed', { error: e.error ?? '' }));
          break;
        }
        await new Promise((r) => setTimeout(r, pollMs));
      }
    } catch (e) {
      toast.error(t('settings.backups.runFailed', { error: message(e) }));
    } finally {
      if (mounted.current) {
        setRunning(false);
        await load();
      }
    }
  }, [running, load, t, pollMs]);

  const onSave = useCallback(async (s: BackupSchedule): Promise<string | null> => {
    try {
      await saveBackupSchedule(s);
      toast.success(t('settings.backups.saved'));
      setEditing(false);
      await load();
      return null;
    } catch (e) {
      return message(e);
    }
  }, [load, t]);

  const download = useCallback(async (name: string) => {
    try { await downloadBackup(name); } catch (e) { toast.error(t('settings.backups.downloadFailed', { error: message(e) })); }
  }, [t]);

  const rows = useMemo(() => (backups ?? []).slice(page * pageSize, page * pageSize + pageSize), [backups, page, pageSize]);
  const scheduleLine = running
    ? t('settings.backups.runStarted')
    : schedule === null
      ? null
      : schedule.enabled
        ? t('settings.backups.scheduleOn', { time: schedule.time, zone: schedule.timezone ?? t('settings.backups.utcNoZone'), days: schedule.keepDays })
        : t('settings.backups.scheduleOff');

  return (
    <div className="flex min-h-0 flex-1 flex-col" data-testid="backups-page">
      <SettingsHeader
        description={
          <div className="space-y-1">
            <p>{t('settings.backups.description')}</p>
            {scheduleLine ? <p className="text-foreground" data-testid="backups-schedule-line">{scheduleLine}</p> : null}
          </div>
        }
        actions={
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" size="icon" className="h-8 w-8" data-testid="backups-menu" aria-label={t('settings.backups.actions')}>
                <MoreHorizontal className="h-4 w-4" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem data-testid="backups-run" disabled={running} onSelect={() => { void runNow(); }}>{t('settings.backups.runNow')}</DropdownMenuItem>
              <DropdownMenuItem data-testid="backups-schedule" disabled={schedule === null} onSelect={() => setEditing(true)}>{t('settings.backups.editSchedule')}</DropdownMenuItem>
              <DropdownMenuItem onSelect={() => { void load(); }}>{t('settings.backups.refresh')}</DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        }
      />

      <div className="flex min-h-0 flex-1 flex-col overflow-hidden text-sm">
        {backups === null ? (
          <LoadingState className="min-h-[16rem] flex-1" label={t('settings.backups.loading')} />
        ) : loadError ? (
          <div className="flex min-h-[16rem] flex-1 items-center justify-center px-6 text-center text-muted-foreground">{t('settings.backups.loadError')}</div>
        ) : backups.length === 0 ? (
          // No table while empty: its header alone would scroll sideways on a phone.
          <div className="flex min-h-[16rem] flex-1" data-testid="backups-empty"><StripedEmpty className="flex-1">{t('settings.backups.empty')}</StripedEmpty></div>
        ) : (
          <Table wrapperClassName="min-h-0 flex-1">
            <TableHeader className="sticky top-0 z-10 bg-background">
              <TableRow>
                <TableHead>{t('settings.backups.colName')}</TableHead>
                <TableHead className="w-20">{t('settings.backups.colSize')}</TableHead>
                <TableHead>{t('settings.backups.colStatus')}</TableHead>
                <TableHead className="hidden sm:table-cell">{t('settings.backups.colStartedBy')}</TableHead>
                <TableHead className="w-12" />
              </TableRow>
            </TableHeader>
            <TableBody className="[&_tr:last-child]:border-b">
              {rows.map((b) => (
                <TableRow key={b.name}>
                  <TableCell className="whitespace-nowrap font-medium">{b.name}</TableCell>
                  <TableCell className="whitespace-nowrap">{formatSize(b.sizeBytes)}</TableCell>
                  <TableCell className={b.complete || b.running ? undefined : 'text-destructive'}>
                    {b.complete
                      ? t('settings.backups.statusComplete')
                      : b.running
                        ? t('settings.backups.statusRunning')
                        : t('settings.backups.statusFailed', { error: b.error ?? '' })}
                  </TableCell>
                  <TableCell className="hidden text-muted-foreground sm:table-cell">{b.startedBy}</TableCell>
                  <TableCell>
                    {/* A failed backup has nothing to download, so its row has no menu. */}
                    {b.complete ? (
                      <div className="flex justify-end">
                        <DropdownMenu>
                          <DropdownMenuTrigger asChild>
                            <Button variant="ghost" size="icon" aria-label={t('settings.backups.actionsFor', { name: b.name })}><MoreHorizontal className="h-4 w-4" /></Button>
                          </DropdownMenuTrigger>
                          <DropdownMenuContent align="end">
                            <DropdownMenuItem data-testid="backup-download" onSelect={() => { void download(b.name); }}>{t('settings.backups.download')}</DropdownMenuItem>
                          </DropdownMenuContent>
                        </DropdownMenu>
                      </div>
                    ) : null}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </div>

      <TablePagination
        page={page}
        pageSize={pageSize}
        total={backups?.length ?? 0}
        onPageChange={setPage}
        onPageSizeChange={(n) => { setPageSize(n); setPage(0); }}
        leftSlot={<span className="text-muted-foreground">{t('settings.backups.count', { count: backups?.length ?? 0 })}</span>}
      />

      <BackupScheduleSheet
        open={editing}
        schedule={schedule}
        onOpenChange={(o) => { if (!o) setEditing(false); }}
        onSave={onSave}
      />
    </div>
  );
}
