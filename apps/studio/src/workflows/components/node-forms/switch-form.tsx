import { Plus, Trash2 } from 'lucide-react';
import type { NodeFormProps } from './index';
import type { ConditionNodeData } from '../../lib/types';
import { FormField, TextInput } from './shared';
import { useTranslation } from 'react-i18next';

interface SwitchRule {
  name: string;
  condition: string;
}

/**
 * Switch node form. Defines an ordered list of named rules — the first
 * matching rule determines which output branch the data flows through.
 */
export function SwitchForm({ node, update }: NodeFormProps) {
  const { t } = useTranslation();
  const data = node.data as ConditionNodeData;
  const rules = (data.rules ?? []) as SwitchRule[];
  const fallbackOutput = (data.fallbackOutput as string) ?? 'fallback';

  const updateRule = (index: number, patch: Partial<SwitchRule>) => {
    const updated = rules.map((r, i) => (i === index ? { ...r, ...patch } : r));
    update({ rules: updated });
  };

  const addRule = () => {
    update({ rules: [...rules, { name: `case-${rules.length}`, condition: '' }] });
  };

  const removeRule = (index: number) => {
    update({ rules: rules.filter((_, i) => i !== index) });
  };

  return (
    <div className="space-y-4">
      <FormField label={t('workflows.nodeForms.common.label')}>
        <TextInput
          value={data.label ?? ''}
          onChange={(e) => update({ label: e.target.value })}
        />
      </FormField>

      <div className="space-y-2">
        <div className="flex items-center justify-between">
          <span className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
            {t('workflows.nodeForms.switch.rules')}
          </span>
          <button
            type="button"
            onClick={addRule}
            className="flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] text-violet-400 transition-colors hover:bg-violet-500/10"
          >
            <Plus className="h-3 w-3" />
            {t('workflows.nodeForms.common.add')}
          </button>
        </div>

        {rules.map((rule, i) => (
          <div key={i} className="flex items-start gap-1.5 rounded-md border border-border/50 p-2">
            <div className="flex-1 space-y-1">
              <TextInput
                value={rule.name}
                onChange={(e) => updateRule(i, { name: e.target.value })}
                placeholder={t('workflows.nodeForms.switch.branchNamePlaceholder')}
                className="!mt-0 text-xs"
              />
              <TextInput
                value={rule.condition}
                onChange={(e) => updateRule(i, { condition: e.target.value })}
                placeholder="$json.status === 200"
                className="!mt-0 font-mono text-xs"
              />
            </div>
            <button
              type="button"
              aria-label={t('workflows.nodeForms.switch.removeRule')}
              onClick={() => removeRule(i)}
              className="mt-1 flex h-6 w-6 shrink-0 items-center justify-center rounded text-muted-foreground transition-colors hover:bg-rose-500/10 hover:text-rose-400"
            >
              <Trash2 className="h-3 w-3" />
            </button>
          </div>
        ))}

        {rules.length === 0 && (
          <p className="text-[10px] text-muted-foreground/70 italic">
            {t('workflows.nodeForms.switch.noRules')}
          </p>
        )}
      </div>

      <FormField label={t('workflows.nodeForms.switch.fallbackOutput')} hint={t('workflows.nodeForms.switch.fallbackOutputHint')}>
        <TextInput
          value={fallbackOutput}
          onChange={(e) => update({ fallbackOutput: e.target.value })}
          placeholder="fallback"
        />
      </FormField>
    </div>
  );
}
