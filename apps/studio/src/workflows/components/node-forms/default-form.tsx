import type { NodeFormProps } from './index';
import { FormField, TextInput } from './shared';
import { useTranslation } from 'react-i18next';

/**
 * Fallback form for any node template that doesn't have its own custom form
 * yet. Always shows the label, and surfaces the most common config fields
 * from the previous field-detection panel so we don't regress.
 */
export function DefaultForm({ node, update }: NodeFormProps) {
  const { t } = useTranslation();
  const data = node.data as Record<string, unknown>;

  return (
    <div className="space-y-4">
      <FormField label={t('workflows.nodeForms.common.label')}>
        <TextInput
          value={(data.label as string) ?? ''}
          onChange={(e) => update({ label: e.target.value })}
        />
      </FormField>

      <FormField label={t('workflows.nodeForms.default.type')}>
        <div className="mt-1.5 flex h-9 items-center rounded-md border border-border bg-secondary/40 px-3 text-sm text-muted-foreground">
          {node.type}
        </div>
      </FormField>

      {data.condition !== undefined && (
        <FormField label={t('workflows.nodeForms.common.condition')} hint={t('workflows.nodeForms.default.conditionHint')}>
          <TextInput
            value={(data.condition as string) ?? ''}
            placeholder="$json.user.plan === 'premium'"
            onChange={(e) => update({ condition: e.target.value })}
          />
        </FormField>
      )}

      {data.iterations !== undefined && (
        <FormField label={t('workflows.nodeForms.common.iterations')}>
          <TextInput
            type="number"
            value={(data.iterations as number) ?? 10}
            onChange={(e) => update({ iterations: parseInt(e.target.value) || 1 })}
          />
        </FormField>
      )}

      {data.url !== undefined && (
        <FormField label={t('workflows.nodeForms.common.url')}>
          <TextInput
            value={(data.url as string) ?? ''}
            placeholder="https://..."
            onChange={(e) => update({ url: e.target.value })}
          />
        </FormField>
      )}
    </div>
  );
}
