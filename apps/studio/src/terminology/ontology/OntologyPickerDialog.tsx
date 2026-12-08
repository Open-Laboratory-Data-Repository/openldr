import { useTranslation } from 'react-i18next';
import type { RefObject } from 'react';
import type { OntologyType } from '../../api';
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from '../../components/ui/sheet';
import { OntologyBrowser } from './OntologyBrowser';

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  codingSystemId: string;
  systemName: string;
  ontologyType?: OntologyType;
  mode?: 'browse' | 'picker';
  onPick: (node: { code: string; display: string }) => void;
  title?: string;
  /** Where focus goes when this sheet closes. Radix would aim at a menu item that opened it, which is gone. */
  returnFocusTo?: RefObject<HTMLElement>;
}

export function OntologyPickerDialog({
  open,
  onOpenChange,
  codingSystemId,
  systemName,
  ontologyType,
  mode = 'picker',
  onPick,
  title,
  returnFocusTo,
}: Props): JSX.Element {
  const { t } = useTranslation();
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent
        className="w-[920px] overflow-hidden p-0 sm:max-w-[920px]"
        onCloseAutoFocus={(e) => { if (returnFocusTo?.current) { e.preventDefault(); returnFocusTo.current.focus(); } }}
      >
        <SheetHeader className="border-b border-border px-3 py-2">
          <SheetTitle className="text-sm">{title ?? t('terminology.mappingDialog.browseSystem', { name: systemName })}</SheetTitle>
          <SheetDescription className="sr-only">{t('terminology.ontology.pickerHint')}</SheetDescription>
        </SheetHeader>
        <div className="h-[calc(100dvh-3.25rem)]">
          <OntologyBrowser
            key={codingSystemId}
            codingSystemId={codingSystemId}
            systemName={systemName}
            ontologyType={ontologyType}
            mode={mode}
            onPick={(node) => {
              onPick(node);
              onOpenChange(false);
            }}
          />
        </div>
      </SheetContent>
    </Sheet>
  );
}
