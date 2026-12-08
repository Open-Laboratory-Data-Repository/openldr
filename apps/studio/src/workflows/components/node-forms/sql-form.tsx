import type { NodeFormProps } from './index';
import { FormField, TextInput } from './shared';
import { CodeEditor } from './code-editor';
import { useTranslation } from 'react-i18next';

export function SqlForm({ node, update }: NodeFormProps) {
  const { t } = useTranslation();
  const data = node.data as { label?: string; config?: { sql?: string } };
  const config = data.config ?? {};
  return (
    <div className="space-y-4">
      <FormField label={t('workflows.nodeForms.common.label')}>
        <TextInput value={data.label ?? ''} onChange={(e) => update({ label: e.target.value })} />
      </FormField>
      <FormField
        label={t('workflows.nodeForms.sql.sqlLabel')}
        hint={t('workflows.nodeForms.sql.sqlHint', { template: '{{ $json.x }}' })}
      >
        <CodeEditor
          language="sql"
          value={config.sql ?? ''}
          onChange={(v) => update({ config: { ...config, sql: v } })}
          placeholder={'select specimen_type, count(*) as n\nfrom lab_results\ngroup by specimen_type'}
          minHeight="12rem"
        />
      </FormField>
    </div>
  );
}
