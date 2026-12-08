import type { NodeFormProps } from './index';
import { FormField, TextInput } from './shared';
import { useTranslation } from 'react-i18next';

export function MaterializeForm({ node, update }: NodeFormProps) {
  const { t } = useTranslation();
  const data = node.data as { label?: string; config?: { datasetName?: string } };
  const config = data.config ?? {};
  return (
    <div className="space-y-4">
      <FormField label={t('workflows.nodeForms.common.label')}>
        <TextInput value={data.label ?? ''} onChange={(e) => update({ label: e.target.value })} />
      </FormField>
      <FormField
        label={t('workflows.nodeForms.common.datasetName')}
        hint={t('workflows.nodeForms.materialize.datasetHint')}
      >
        <TextInput
          value={config.datasetName ?? ''}
          onChange={(e) => update({ config: { ...config, datasetName: e.target.value } })}
          placeholder="amr-results"
        />
      </FormField>
    </div>
  );
}
