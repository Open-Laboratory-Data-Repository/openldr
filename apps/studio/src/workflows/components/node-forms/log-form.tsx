import type { NodeFormProps } from './index';
import type { ActionNodeData } from '../../lib/types';
import { FormField, Select, TextArea, TextInput } from './shared';
import { useTranslation } from 'react-i18next';

/**
 * Log node form. The message field accepts `{{ $json.body.foo }}` style
 * templates; values are resolved server-side by the log handler before the
 * line is streamed back as a `node:log` event.
 */
export function LogForm({ node, update }: NodeFormProps) {
  const { t } = useTranslation();
  const data = node.data as ActionNodeData;
  const message = (data.message as string | undefined) ?? '';
  const level = (data.level as ActionNodeData['level'] | undefined) ?? 'log';

  return (
    <div className="space-y-4">
      <FormField label={t('workflows.nodeForms.common.label')}>
        <TextInput
          value={data.label ?? ''}
          onChange={(e) => update({ label: e.target.value })}
        />
      </FormField>

      <FormField label={t('workflows.nodeForms.log.level')}>
        <Select
          value={level}
          onChange={(e) => update({ level: e.target.value as ActionNodeData['level'] })}
        >
          <option value="log">{t('workflows.nodeForms.log.levelLog')}</option>
          <option value="info">{t('workflows.nodeForms.log.levelInfo')}</option>
          <option value="warn">{t('workflows.nodeForms.log.levelWarn')}</option>
          <option value="error">{t('workflows.nodeForms.log.levelError')}</option>
        </Select>
      </FormField>

      <FormField
        label={t('workflows.nodeForms.log.message')}
        hint={t('workflows.nodeForms.log.messageHint', { a: '{{ $json.field }}', b: '{{ $items }}', c: "{{ $node('trigger-1').0.json.foo }}" })}
      >
        <TextArea
          className="h-24 resize-none font-mono text-xs leading-relaxed"
          value={message}
          onChange={(e) => update({ message: e.target.value })}
          placeholder={t('workflows.nodeForms.log.messagePlaceholder', { example: '{{ $json.body.name }}' })}
          spellCheck={false}
        />
      </FormField>
    </div>
  );
}
