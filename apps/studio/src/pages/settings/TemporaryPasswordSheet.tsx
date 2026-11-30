import { useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetDescription } from '@/components/ui/sheet';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';

// Central management slice 3: a temporary password, shown once. Nothing keeps it: when the sheet
// closes, the caller drops it, and it cannot be shown here again. Used at the site (Central
// changes) and at central (a site's Users tab).

export interface TemporaryPasswordSheetProps {
  /** Null keeps the sheet closed. */
  shown: { username: string; password: string } | null;
  onClose: () => void;
  /** The line under the title. Defaults to the site admin's hint. */
  hint?: string;
}

/** Copies text, and says whether it really did. navigator.clipboard is missing on a plain HTTP
 *  page that is not localhost, as over Tailscale; then, or when its write is refused, the field is
 *  selected and the older execCommand copy is tried. Same approach as AccessKeysSheet. */
export async function copyText(text: string, field: HTMLInputElement | null): Promise<boolean> {
  if (typeof navigator !== 'undefined' && typeof navigator.clipboard?.writeText === 'function') {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch { /* fall back below */ }
  }
  field?.focus();
  field?.select();
  // iOS Safari can ignore select() on a read-only field while execCommand answers true, so it
  // counts only when the selection really holds the whole text.
  const holds = field !== null && field.value === text && field.selectionStart === 0 && field.selectionEnd === text.length;
  try {
    return holds && typeof document.execCommand === 'function' && document.execCommand('copy');
  } catch {
    return false;
  }
}

export function TemporaryPasswordSheet({ shown, onClose, hint }: TemporaryPasswordSheetProps) {
  const { t } = useTranslation();
  const field = useRef<HTMLInputElement>(null);
  if (!shown) return null;
  const title = t('centralChanges.password.title', { username: shown.username });
  const copy = async () => {
    if (await copyText(shown.password, field.current)) toast.success(t('centralChanges.password.copied'));
    else toast.error(t('centralChanges.password.copyByHand'));
  };
  return (
    <Sheet open onOpenChange={(o) => { if (!o) onClose(); }}>
      <SheetContent className="flex w-full flex-col gap-0 overflow-y-auto p-0 sm:max-w-md">
        <SheetHeader className="border-b border-border px-6 py-4">
          <SheetTitle>{title}</SheetTitle>
          <SheetDescription>{hint ?? t('centralChanges.password.hint')}</SheetDescription>
        </SheetHeader>
        <div className="flex items-center gap-3 px-6 py-4">
          <Input ref={field} readOnly value={shown.password} aria-label={title} className="font-mono" onFocus={(e) => e.currentTarget.select()} />
          <Button variant="outline" size="sm" onClick={() => void copy()}>
            {t('centralChanges.password.copy')}
          </Button>
        </div>
      </SheetContent>
    </Sheet>
  );
}
