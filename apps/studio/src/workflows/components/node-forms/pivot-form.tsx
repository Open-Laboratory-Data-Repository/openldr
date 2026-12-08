import type { NodeFormProps } from './index';
import type { ActionNodeData } from '../../lib/types';
import { FormField, Select, TextInput } from './shared';
import { useTranslation } from 'react-i18next';

const list = (v: unknown) => (Array.isArray(v) ? (v as string[]).join(', ') : '');
const parse = (s: string) => s.split(',').map((x) => x.trim()).filter(Boolean);

export function PivotForm({ node, update }: NodeFormProps) {
  const { t } = useTranslation();
  const data = node.data as ActionNodeData;
  const config = (data.config ?? {}) as Record<string, unknown>;
  const patch = (p: Record<string, unknown>) => update({ config: { ...config, ...p } });
  return (
    <div className="space-y-4">
      <FormField label={t('workflows.nodeForms.common.label')}><TextInput value={data.label ?? ''} onChange={(e) => update({ label: e.target.value })} /></FormField>
      <FormField label={t('workflows.nodeForms.pivot.groupBy')} hint={t('workflows.nodeForms.pivot.groupByHint')}>
        <TextInput value={list(config.groupBy)} onChange={(e) => patch({ groupBy: parse(e.target.value) })} />
      </FormField>
      <FormField label={t('workflows.nodeForms.pivot.pivotColumn')} hint={t('workflows.nodeForms.pivot.pivotColumnHint')}>
        <TextInput value={String(config.pivotColumn ?? '')} onChange={(e) => patch({ pivotColumn: e.target.value })} />
      </FormField>
      <FormField label={t('workflows.nodeForms.pivot.valueColumn')} hint={t('workflows.nodeForms.pivot.valueColumnHint')}>
        <TextInput value={String(config.valueColumn ?? '')} onChange={(e) => patch({ valueColumn: e.target.value })} />
      </FormField>
      <FormField label={t('workflows.nodeForms.pivot.outputColumns')} hint={t('workflows.nodeForms.pivot.outputColumnsHint')}>
        <TextInput value={list(config.columns)} onChange={(e) => patch({ columns: parse(e.target.value) })} />
      </FormField>
      <FormField label={t('workflows.nodeForms.pivot.carry')} hint={t('workflows.nodeForms.pivot.carryHint')}>
        <TextInput value={list(config.carry)} onChange={(e) => patch({ carry: parse(e.target.value) })} />
      </FormField>
      <FormField label={t('workflows.nodeForms.pivot.aggregate')} hint={t('workflows.nodeForms.pivot.aggregateHint')}>
        <Select value={String(config.aggregate ?? 'max')} onChange={(e) => patch({ aggregate: e.target.value })}>
          <option value="max">{t('workflows.nodeForms.pivot.max')}</option><option value="min">{t('workflows.nodeForms.pivot.min')}</option><option value="first">{t('workflows.nodeForms.pivot.first')}</option><option value="last">{t('workflows.nodeForms.pivot.last')}</option>
        </Select>
      </FormField>
    </div>
  );
}
