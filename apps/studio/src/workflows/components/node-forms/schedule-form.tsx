import type { NodeFormProps } from './index';
import type { TriggerNodeData } from '../../lib/types';
import { FormField, TextInput } from './shared';
import { useTranslation } from 'react-i18next';

/**
 * Schedule trigger form. The cron expression + timezone are read by the backend
 * scheduler to fire the workflow on a timer.
 *
 * Field-name contract (read by the server's `syncWorkflowTriggers`):
 *   data.triggerType = 'schedule', data.cron, data.tz.
 */
export function ScheduleForm({ node, update }: NodeFormProps) {
  const { t } = useTranslation();
  const data = node.data as TriggerNodeData;
  const cron = (data.cron as string | undefined) ?? '';
  const tz = (data.tz as string | undefined) ?? '';

  return (
    <div className="space-y-4">
      <FormField label={t('workflows.nodeForms.common.label')}>
        <TextInput
          value={data.label ?? ''}
          onChange={(e) => update({ label: e.target.value })}
        />
      </FormField>

      <FormField
        label={t('workflows.nodeForms.schedule.cron')}
        hint={t('workflows.nodeForms.schedule.cronHint')}
      >
        <TextInput
          value={cron}
          onChange={(e) => update({ cron: e.target.value })}
          placeholder="* * * * *"
          className="font-mono"
        />
      </FormField>

      <FormField label={t('workflows.nodeForms.schedule.timezone')} hint={t('workflows.nodeForms.schedule.timezoneHint')}>
        <TextInput
          value={tz}
          onChange={(e) => update({ tz: e.target.value })}
          placeholder="UTC"
        />
      </FormField>
    </div>
  );
}
