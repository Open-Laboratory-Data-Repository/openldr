import type { NodeFormProps } from './index';
import type { TriggerNodeData } from '../../lib/types';
import { FormField, TextInput } from './shared';
import { ConnectorSelect } from './connector-select';
import { useTranslation } from 'react-i18next';

/**
 * Postgres trigger form. Fires the workflow when a NOTIFY arrives on the given
 * channel of the selected Postgres connector.
 *
 * Field-name contract (read by the trigger runner): data.triggerType = 'postgres',
 * data.config.{connectorId, channel}.
 */
export function PostgresTriggerForm({ node, update }: NodeFormProps) {
  const { t } = useTranslation();
  const data = node.data as TriggerNodeData;
  const config = (data.config ?? {}) as Record<string, unknown>;
  const connectorId = (config.connectorId as string | undefined) ?? '';
  const channel = (config.channel as string | undefined) ?? '';

  const patchConfig = (patch: Record<string, unknown>) =>
    update({ config: { ...config, ...patch } });

  return (
    <div className="space-y-4">
      <FormField label={t('workflows.nodeForms.common.label')}>
        <TextInput value={data.label ?? ''} onChange={(e) => update({ label: e.target.value })} />
      </FormField>

      <FormField label={t('workflows.nodeForms.common.connector')} hint={t('workflows.nodeForms.postgresTrigger.connectorHint')}>
        <ConnectorSelect
          type="postgres"
          value={connectorId}
          onChange={(id) => patchConfig({ connectorId: id })}
        />
      </FormField>

      <FormField label={t('workflows.nodeForms.postgresTrigger.channel')} hint={t('workflows.nodeForms.postgresTrigger.channelHint')}>
        <TextInput
          value={channel}
          onChange={(e) => patchConfig({ channel: e.target.value })}
          placeholder={t('workflows.nodeForms.postgresTrigger.channelPlaceholder')}
        />
      </FormField>
    </div>
  );
}
