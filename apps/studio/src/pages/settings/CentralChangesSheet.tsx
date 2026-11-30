import { useTranslation } from 'react-i18next';
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetDescription } from '@/components/ui/sheet';
import type { CentralChangeStep, CentralChangesView, PlanStepResult } from '@/api';
import { useSiteTime } from './useSiteTime';

// Central management slice 2, site side: what central's revision would change here, in plain
// words, and what happened the last time it was applied.

type T = (k: string, o?: Record<string, unknown>) => string;

/** One change as a sentence: "Install lab-bench 0.6.7", "Set sync interval to 30 minutes". */
export function stepWords(t: T, s: CentralChangeStep): string {
  if (s.kind === 'openldr') return t(s.first ? 'centralChanges.step.openldrFirst' : 'centralChanges.step.openldr', { from: s.from, to: s.to });
  if (s.kind === 'setting') {
    if (s.id === 'syncIntervalMinutes') return t('centralChanges.step.interval', { minutes: s.to });
    return t(s.to === 'on' ? 'centralChanges.step.updateCheckOn' : 'centralChanges.step.updateCheckOff');
  }
  return s.from === null
    ? t('centralChanges.step.install', { id: s.id, to: s.to })
    : t('centralChanges.step.update', { id: s.id, from: s.from, to: s.to });
}

/** Slice 4: "OpenLDR 0.1.16" for the update step, "plugin lab-bench 0.6.7" for the others. */
export const resultName = (r: PlanStepResult): string => (r.kind === 'openldr' ? `OpenLDR ${r.to}` : `${r.kind} ${r.id} ${r.to}`);

const resultWords = (t: T, r: PlanStepResult): string =>
  r.ok
    ? t('centralChanges.result.done', { name: resultName(r) })
    : t('centralChanges.result.failedStep', { name: resultName(r), error: r.error ?? '' });

export interface CentralChangesSheetProps {
  view: CentralChangesView | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export function CentralChangesSheet({ view, open, onOpenChange }: CentralChangesSheetProps) {
  const { t } = useTranslation();
  const time = useSiteTime();
  const steps = view?.steps ?? [];
  const isOpen = view?.state === 'waiting' || view?.state === 'failed';
  const result = view?.result ?? null;
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent className="flex w-full flex-col gap-0 overflow-y-auto p-0 sm:max-w-xl">
        <SheetHeader className="border-b border-border px-6 py-4">
          <SheetTitle>{t('centralChanges.sheetTitle')}</SheetTitle>
          <SheetDescription>
            {view?.revision != null && view.receivedAt
              ? t('centralChanges.sheetDescription', { revision: view.revision, when: time.ago(view.receivedAt) })
              : null}
          </SheetDescription>
        </SheetHeader>

        {view?.state === 'updating' && (
          <p className="px-6 py-4 text-sm">{t('centralChanges.updatingNote', { version: view.updatingTo ?? '' })}</p>
        )}

        {isOpen && (
          <>
            <div className="px-6 py-3">
              <h3 className="text-sm font-medium text-foreground">{t('centralChanges.changes')}</h3>
            </div>
            <div className="border-t border-border" />
            {steps.length === 0 ? (
              <p className="px-6 py-4 text-sm text-muted-foreground">{t('centralChanges.noDifference')}</p>
            ) : (
              <ul className="m-0 list-none divide-y divide-border p-0">
                {steps.map((s) => (
                  <li key={`${s.kind}|${s.id}`} className="px-6 py-3 text-sm">
                    <div className="break-words">{stepWords(t, s)}</div>
                    {s.capabilities && s.capabilities.length > 0 && (
                      <div className="mt-1 break-words text-xs text-muted-foreground">
                        {t('centralChanges.permissions', { list: s.capabilities.join(', ') })}
                      </div>
                    )}
                    {s.problem && <div className="mt-1 break-words text-xs text-destructive">{s.problem}</div>}
                  </li>
                ))}
              </ul>
            )}
          </>
        )}

        {result && (
          <>
            <div className="border-t border-border px-6 py-3">
              <h3 className="text-sm font-medium text-foreground">
                {t(`centralChanges.result.${result.outcome}`, { revision: result.revision, by: result.by, when: time.ago(result.at) })}
              </h3>
            </div>
            {result.steps.length > 0 && (
              <ul className="m-0 list-none divide-y divide-border border-t border-border p-0">
                {result.steps.map((r, i) => (
                  <li key={i} className={`break-words px-6 py-3 text-sm ${r.ok ? '' : 'text-destructive'}`}>{resultWords(t, r)}</li>
                ))}
              </ul>
            )}
          </>
        )}
      </SheetContent>
    </Sheet>
  );
}
