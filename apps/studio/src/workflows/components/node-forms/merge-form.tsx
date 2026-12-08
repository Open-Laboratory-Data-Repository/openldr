import type { NodeFormProps } from './index';
import type { ActionNodeData } from '../../lib/types';
import { FormField, Select, TextInput } from './shared';
import { useTranslation } from 'react-i18next';

/**
 * Merge node form. Configures how data from multiple incoming branches
 * is combined.
 */
export function MergeForm({ node, update }: NodeFormProps) {
  const { t } = useTranslation();
  const data = node.data as ActionNodeData;
  const config = (data.config ?? {}) as Record<string, unknown>;
  const mode = (config.mode as string) ?? 'append';
  const preferredBranch = (config.preferredBranch as number) ?? 0;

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
        label={t('workflows.nodeForms.common.mode')}
        hint={t('workflows.nodeForms.merge.modeHint')}
      >
        <Select value={mode} onChange={(e) => patchConfig({ mode: e.target.value })}>
          <option value="append">{t('workflows.nodeForms.merge.append')}</option>
          <option value="combine">{t('workflows.nodeForms.merge.combine')}</option>
          <option value="chooseBranch">{t('workflows.nodeForms.merge.chooseBranch')}</option>
          <option value="combineByKey">{t('workflows.nodeForms.merge.combineByKey')}</option>
        </Select>
      </FormField>

      {mode === 'chooseBranch' && (
        <FormField label={t('workflows.nodeForms.merge.branchIndex')} hint={t('workflows.nodeForms.merge.branchIndexHint')}>
          <TextInput
            type="number"
            value={preferredBranch}
            onChange={(e) => patchConfig({ preferredBranch: parseInt(e.target.value) || 0 })}
          />
        </FormField>
      )}

      {mode === 'combineByKey' && (
        <>
          <FormField label={t('workflows.nodeForms.merge.joinKeys')} hint={t('workflows.nodeForms.merge.joinKeysHint')}>
            <TextInput
              value={Array.isArray(config.joinKeys) ? (config.joinKeys as string[]).join(', ') : ''}
              onChange={(e) => patchConfig({ joinKeys: e.target.value.split(',').map((s) => s.trim()).filter(Boolean) })}
            />
          </FormField>
          <FormField label={t('workflows.nodeForms.merge.joinType')} hint={t('workflows.nodeForms.merge.joinTypeHint')}>
            <Select value={(config.joinType as string) ?? 'left'} onChange={(e) => patchConfig({ joinType: e.target.value })}>
              <option value="left">{t('workflows.nodeForms.merge.left')}</option>
              <option value="inner">{t('workflows.nodeForms.merge.inner')}</option>
            </Select>
          </FormField>
        </>
      )}
    </div>
  );
}
