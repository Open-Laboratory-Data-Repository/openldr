import { useRef, useState } from 'react';
import { toast } from 'sonner';
import { Upload, Loader2 } from 'lucide-react';
import type { NodeFormProps } from './index';
import type { ActionNodeData } from '../../lib/types';
import { useWorkflowStore } from '../../hooks/use-workflow-store';
import { uploadWorkflowFile } from '@/api';
import { Button } from '@/components/ui/button';
import { TruncatedText } from '@/components/ui/truncated-text';
import { FormField, TextInput } from './shared';
import { useTranslation } from 'react-i18next';

const XLSX_ACCEPT = '.xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

/** Config form for the Excel Template node. Upload a branded .xlsx once (the key
 *  fills in automatically); `columns` is a comma-separated ordered field list. */
export function ExcelTemplateForm({ node, update }: NodeFormProps) {
  const { t } = useTranslation();
  const data = node.data as ActionNodeData;
  const config = (data.config ?? {}) as Record<string, unknown>;
  const patch = (p: Record<string, unknown>) => update({ config: { ...config, ...p } });
  const columns = Array.isArray(config.columns) ? (config.columns as string[]).join(', ') : '';
  const pw = (config.password as { connectorId?: string; key?: string } | undefined) ?? {};

  const workflowId = useWorkflowStore((s) => s.workflowId);
  const fileRef = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);
  const [uploadedName, setUploadedName] = useState<string | null>(null);
  const [needsSave, setNeedsSave] = useState(false);

  const onFile = async (ev: React.ChangeEvent<HTMLInputElement>) => {
    const file = ev.target.files?.[0];
    ev.target.value = ''; // allow re-picking the same file
    if (!file) return;
    if (!workflowId) { setNeedsSave(true); return; }
    setNeedsSave(false);
    setUploading(true);
    try {
      const ref = await uploadWorkflowFile(workflowId, file);
      patch({ templateRef: ref.objectKey });
      setUploadedName(ref.fileName ?? file.name);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : t('workflows.nodeForms.excelTemplate.uploadFailed'));
    } finally {
      setUploading(false);
    }
  };

  return (
    <div className="space-y-4">
      <FormField label={t('workflows.nodeForms.common.label')}><TextInput value={data.label ?? ''} onChange={(e) => update({ label: e.target.value })} /></FormField>

      <FormField label={t('workflows.nodeForms.excelTemplate.template')} hint={t('workflows.nodeForms.excelTemplate.templateHint')}>
        <div className="space-y-2">
          <input ref={fileRef} type="file" aria-label={t('workflows.nodeForms.excelTemplate.uploadFile')} accept={XLSX_ACCEPT} className="hidden" onChange={onFile} />
          <div className="flex items-center gap-2">
            <Button type="button" variant="outline" size="sm" disabled={uploading} onClick={() => fileRef.current?.click()}>
              {uploading ? <Loader2 className="mr-2 h-3.5 w-3.5 animate-spin" /> : <Upload className="mr-2 h-3.5 w-3.5" />}
              {config.templateRef ? t('workflows.nodeForms.excelTemplate.replaceTemplate') : t('workflows.nodeForms.excelTemplate.uploadTemplate')}
            </Button>
            {uploadedName && <TruncatedText text={uploadedName} className="min-w-0 text-xs text-muted-foreground" />}
          </div>
          {needsSave && <p className="text-xs text-destructive">{t('workflows.nodeForms.excelTemplate.saveFirst')}</p>}
          <TextInput
            value={String(config.templateRef ?? '')}
            onChange={(e) => patch({ templateRef: e.target.value })}
            placeholder={t('workflows.nodeForms.excelTemplate.keyPlaceholder')}
          />
        </div>
      </FormField>

      <FormField label={t('workflows.nodeForms.excelTemplate.startCell')} hint={t('workflows.nodeForms.excelTemplate.startCellHint')}>
        <TextInput value={String(config.startCell ?? 'A2')} onChange={(e) => patch({ startCell: e.target.value })} />
      </FormField>
      <FormField label={t('workflows.nodeForms.excelTemplate.columns')} hint={t('workflows.nodeForms.excelTemplate.columnsHint')}>
        <TextInput value={columns} onChange={(e) => patch({ columns: e.target.value.split(',').map((s) => s.trim()).filter(Boolean) })} />
      </FormField>
      <FormField label={t('workflows.nodeForms.excelTemplate.autoFilter')} hint={t('workflows.nodeForms.excelTemplate.autoFilterHint')}>
        <TextInput value={String(config.autoFilter ?? '')} onChange={(e) => patch({ autoFilter: e.target.value })} />
      </FormField>
      <FormField label={t('workflows.nodeForms.excelTemplate.fileName')} hint={t('workflows.nodeForms.excelTemplate.fileNameHint')}>
        <TextInput value={String(config.fileName ?? '')} onChange={(e) => patch({ fileName: e.target.value })} />
      </FormField>
      <FormField label={t('workflows.nodeForms.excelTemplate.passwordConnector')} hint={t('workflows.nodeForms.excelTemplate.passwordConnectorHint')}>
        <TextInput value={pw.connectorId ?? ''} onChange={(e) => patch({ password: { ...pw, connectorId: e.target.value } })} />
      </FormField>
      <FormField label={t('workflows.nodeForms.excelTemplate.passwordKey')} hint={t('workflows.nodeForms.excelTemplate.passwordKeyHint')}>
        <TextInput value={pw.key ?? ''} onChange={(e) => patch({ password: { ...pw, key: e.target.value } })} />
      </FormField>
    </div>
  );
}
