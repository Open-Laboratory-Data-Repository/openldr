import type { NodeFormProps } from './index';
import type { ActionNodeData } from '../../lib/types';
import { FormField, TextInput } from './shared';
import { useTranslation } from 'react-i18next';

/**
 * Stop and Error node form. Configures the error message that halts the
 * workflow. Supports {{ $json.foo }} templates.
 */
export function StopErrorForm({ node, update }: NodeFormProps) {
  const { t } = useTranslation();
  const data = node.data as ActionNodeData;
  const config = (data.config ?? {}) as Record<string, unknown>;
  const errorMessage = (config.errorMessage as string) ?? '';

  const patchConfig = (patch: Record<string, unknown>) =>
    update({ config: { ...config, ...patch } });

  return (
    <div className="space-y-4">
      <FormField label={t('workflows.nodeForms.common.label')}>
        <TextInput
          value={data.label ?? ''}
          onChange={(e) => update({ label: e.target.value })}
        />
      </FormField>

      <FormField
        label={t('workflows.nodeForms.stopError.errorMessage')}
        hint={t('workflows.nodeForms.stopError.errorMessageHint', { example: '{{ $json.reason }}' })}
      >
        <TextInput
          value={errorMessage}
          onChange={(e) => patchConfig({ errorMessage: e.target.value })}
          placeholder={t('workflows.nodeForms.stopError.errorMessagePlaceholder')}
        />
      </FormField>
    </div>
  );
}
