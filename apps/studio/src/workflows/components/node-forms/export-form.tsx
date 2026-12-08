import type { NodeFormProps } from './index';
import { FormField, TextInput, Select } from './shared';
import { useTranslation } from 'react-i18next';

export function ExportForm({ node, update }: NodeFormProps) {
  const { t } = useTranslation();
  const data = node.data as { label?: string; config?: { format?: string; filename?: string } };
  const config = data.config ?? {};
  return (
    <div className="space-y-4">
      <FormField label={t('workflows.nodeForms.common.label')}>
        <TextInput value={data.label ?? ''} onChange={(e) => update({ label: e.target.value })} />
      </FormField>
      <FormField label={t('workflows.nodeForms.export.format')}>
        <Select
          value={config.format ?? 'csv'}
          onChange={(e) => update({ config: { ...config, format: e.target.value } })}
        >
          <option value="csv">CSV</option>
          <option value="xlsx">{t('workflows.nodeForms.export.excel')}</option>
          <option value="pdf">PDF</option>
        </Select>
      </FormField>
      <FormField label={t('workflows.nodeForms.export.filename')} hint={t('workflows.nodeForms.export.filenameHint')}>
        <TextInput
          value={config.filename ?? ''}
          onChange={(e) => update({ config: { ...config, filename: e.target.value } })}
          placeholder="my-export.csv"
        />
      </FormField>
    </div>
  );
}
