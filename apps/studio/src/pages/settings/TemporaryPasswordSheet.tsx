import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetDescription } from '@/components/ui/sheet';
import { Button } from '@/components/ui/button';

// Central management slice 3: a temporary password, shown once. Nothing keeps it: when the sheet
// closes, the caller drops it, and it cannot be shown here again.

export interface TemporaryPasswordSheetProps {
  /** Null keeps the sheet closed. */
  shown: { username: string; password: string } | null;
  onClose: () => void;
}

export function TemporaryPasswordSheet({ shown, onClose }: TemporaryPasswordSheetProps) {
  const { t } = useTranslation();
  if (!shown) return null;
  return (
    <Sheet open onOpenChange={(o) => { if (!o) onClose(); }}>
      <SheetContent className="flex w-full flex-col gap-0 overflow-y-auto p-0 sm:max-w-md">
        <SheetHeader className="border-b border-border px-6 py-4">
          <SheetTitle>{t('centralChanges.password.title', { username: shown.username })}</SheetTitle>
          <SheetDescription>{t('centralChanges.password.hint')}</SheetDescription>
        </SheetHeader>
        <div className="flex items-center justify-between gap-3 px-6 py-4">
          <code className="break-all rounded bg-muted px-2 py-1 font-mono text-base">{shown.password}</code>
          <Button variant="outline" size="sm" onClick={() => { void navigator.clipboard?.writeText(shown.password); toast.success(t('centralChanges.password.copied')); }}>
            {t('centralChanges.password.copy')}
          </Button>
        </div>
      </SheetContent>
    </Sheet>
  );
}
