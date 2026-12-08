import type { NodeFormProps } from './index';
import type { ConditionNodeData } from '../../lib/types';
import { FormField, TextInput } from './shared';
import { useTranslation } from 'react-i18next';

/**
 * Filter node form. Evaluates a condition — items passing the test continue
 * downstream, items failing are dropped (no output).
 */
export function FilterForm({ node, update }: NodeFormProps) {
  const { t } = useTranslation();
  const data = node.data as ConditionNodeData;

  return (
    <div className="space-y-4">
      <FormField label={t('workflows.nodeForms.common.label')}>
        <TextInput
          value={data.label ?? ''}
          onChange={(e) => update({ label: e.target.value })}
        />
      </FormField>

      <FormField
        label={t('workflows.nodeForms.common.condition')}
        hint={t('workflows.nodeForms.filter.conditionHint')}
      >
        <TextInput
          value={data.condition ?? ''}
          onChange={(e) => update({ condition: e.target.value })}
          placeholder="$json.active === true"
        />
      </FormField>
    </div>
  );
}
