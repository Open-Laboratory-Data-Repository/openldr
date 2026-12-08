import type { NodeFormProps } from './index';
import type { ActionNodeData } from '../../lib/types';
import { FormField, Select, TextInput } from './shared';
import { useTranslation } from 'react-i18next';

/**
 * Wait node form. Configures a delay duration before the workflow continues.
 */
export function WaitForm({ node, update }: NodeFormProps) {
  const { t } = useTranslation();
  const data = node.data as ActionNodeData;
  const config = (data.config ?? {}) as Record<string, unknown>;
  const duration = (config.duration as number) ?? 1;
  const unit = (config.unit as string) ?? 's';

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

      <FormField label={t('workflows.nodeForms.wait.duration')} hint={t('workflows.nodeForms.wait.durationHint')}>
        <div className="mt-1.5 flex items-center gap-2">
          <TextInput
            type="number"
            value={duration}
            onChange={(e) => patchConfig({ duration: parseFloat(e.target.value) || 0 })}
            className="!mt-0 w-24"
            min={0}
          />
          <Select
            value={unit}
            onChange={(e) => patchConfig({ unit: e.target.value })}
            className="!mt-0 w-24"
          >
            <option value="ms">{t('workflows.nodeForms.wait.ms')}</option>
            <option value="s">{t('workflows.nodeForms.wait.seconds')}</option>
            <option value="m">{t('workflows.nodeForms.wait.minutes')}</option>
          </Select>
        </div>
      </FormField>
    </div>
  );
}
