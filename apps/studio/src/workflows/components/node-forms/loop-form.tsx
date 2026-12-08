import type { NodeFormProps } from './index';
import type { LoopNodeData } from '../../lib/types';
import { FormField, Select, TextInput } from './shared';
import { Trans, useTranslation } from 'react-i18next';

/**
 * Loop node form. Supports two modes: count (iterate N times) and items
 * (iterate over each element in the upstream array).
 */
export function LoopForm({ node, update }: NodeFormProps) {
  const { t } = useTranslation();
  const data = node.data as LoopNodeData;
  const loopMode = data.loopMode ?? 'count';

  return (
    <div className="space-y-4">
      <FormField label={t('workflows.nodeForms.common.label')}>
        <TextInput
          value={data.label ?? ''}
          onChange={(e) => update({ label: e.target.value })}
        />
      </FormField>

      <FormField label={t('workflows.nodeForms.common.mode')}>
        <Select
          value={loopMode}
          onChange={(e) => update({ loopMode: e.target.value as LoopNodeData['loopMode'] })}
        >
          <option value="count">{t('workflows.nodeForms.loop.countMode')}</option>
          <option value="items">{t('workflows.nodeForms.loop.itemsMode')}</option>
        </Select>
      </FormField>

      {loopMode === 'count' && (
        <FormField label={t('workflows.nodeForms.common.iterations')} hint={t('workflows.nodeForms.loop.iterationsHint')}>
          <TextInput
            type="number"
            value={data.iterations ?? 10}
            onChange={(e) => update({ iterations: parseInt(e.target.value) || 1 })}
            min={1}
            max={1000}
          />
        </FormField>
      )}

      {loopMode === 'items' && (
        <>
          <FormField label={t('workflows.nodeForms.loop.batchSize')} hint={t('workflows.nodeForms.loop.batchSizeHint')}>
            <TextInput
              type="number"
              value={data.batchSize ?? 1}
              onChange={(e) => update({ batchSize: parseInt(e.target.value) || 1 })}
              min={1}
            />
          </FormField>
          <p className="text-[10px] leading-snug text-muted-foreground/80">
            <Trans
              i18nKey="workflows.nodeForms.loop.bodyNote"
              components={{
                item: <code className="rounded bg-secondary px-1 font-mono" />,
                index: <code className="rounded bg-secondary px-1 font-mono" />,
              }}
            />
          </p>
        </>
      )}
    </div>
  );
}
