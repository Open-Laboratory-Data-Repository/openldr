import type { NodeFormProps } from './index';
import { FormField, TextInput } from './shared';
import { useTranslation } from 'react-i18next';

export function FhirForm({ node, update }: NodeFormProps) {
  const { t } = useTranslation();
  const data = node.data as { label?: string; config?: { resourceType?: string; limit?: number } };
  const config = data.config ?? {};
  return (
    <div className="space-y-4">
      <FormField label={t('workflows.nodeForms.common.label')}>
        <TextInput value={data.label ?? ''} onChange={(e) => update({ label: e.target.value })} />
      </FormField>
      <FormField label={t('workflows.nodeForms.fhir.resourceType')} hint={t('workflows.nodeForms.fhir.resourceTypeHint')}>
        <TextInput
          value={config.resourceType ?? ''}
          onChange={(e) => update({ config: { ...config, resourceType: e.target.value } })}
          placeholder="Observation"
        />
      </FormField>
      <FormField label={t('workflows.nodeForms.fhir.limit')}>
        <TextInput
          type="number"
          value={String(config.limit ?? 100)}
          onChange={(e) => update({ config: { ...config, limit: Number(e.target.value) } })}
        />
      </FormField>
    </div>
  );
}
