import type { NodeFormProps } from './index';
import type { ActionNodeData } from '../../lib/types';
import { FormField, Select, TextInput } from './shared';
import { useTranslation } from 'react-i18next';

/**
 * Read-Write-File node form. Configures file I/O operations in the sandboxed
 * workspace root. Requires WORKFLOW_FILE_ACCESS_ENABLED + WORKFLOW_FILE_ACCESS_ROOT.
 */
export function ReadWriteFileForm({ node, update }: NodeFormProps) {
  const { t } = useTranslation();
  const data = node.data as ActionNodeData;
  const config = (data.config ?? {}) as Record<string, unknown>;
  const operation = (config.operation as string) ?? 'read';

  const patchConfig = (patch: Record<string, unknown>) =>
    update({ config: { ...config, ...patch } });

  return (
    <div className="space-y-4">
      <FormField label={t('workflows.nodeForms.readWriteFile.operation')}>
        <Select
          value={operation}
          onChange={(e) => patchConfig({ operation: e.target.value })}
        >
          <option value="read">{t('workflows.nodeForms.readWriteFile.read')}</option>
          <option value="write">{t('workflows.nodeForms.readWriteFile.write')}</option>
          <option value="list">{t('workflows.nodeForms.readWriteFile.list')}</option>
          <option value="delete">{t('workflows.nodeForms.readWriteFile.delete')}</option>
        </Select>
      </FormField>

      <FormField label={t('workflows.nodeForms.common.path')}>
        <TextInput
          value={(config.path as string) ?? ''}
          placeholder={t('workflows.nodeForms.readWriteFile.pathPlaceholder')}
          onChange={(e) => patchConfig({ path: e.target.value })}
        />
      </FormField>

      {operation === 'read' && (
        <>
          <FormField label={t('workflows.nodeForms.readWriteFile.readAsText')}>
            <div className="mt-1.5 flex items-center gap-2">
              <input
                type="checkbox"
                id="rwf-as-text"
                aria-label={t('workflows.nodeForms.readWriteFile.readAsText')}
                checked={!!(config.asText as boolean)}
                onChange={(e) => patchConfig({ asText: e.target.checked })}
                className="h-4 w-4 rounded border-border accent-violet-500"
              />
              <span className="text-sm text-foreground">{t('workflows.nodeForms.readWriteFile.readAsTextDescription')}</span>
            </div>
          </FormField>

          <FormField label={t('workflows.nodeForms.readWriteFile.outputField')} hint={t('workflows.nodeForms.readWriteFile.outputFieldHint')}>
            <TextInput
              value={(config.binaryField as string) ?? ''}
              placeholder={t('workflows.nodeForms.readWriteFile.outputFieldPlaceholder')}
              onChange={(e) => patchConfig({ binaryField: e.target.value })}
            />
          </FormField>
        </>
      )}

      {operation === 'write' && (
        <>
          <FormField label={t('workflows.nodeForms.readWriteFile.binaryInputField')} hint={t('workflows.nodeForms.readWriteFile.binaryInputFieldHint')}>
            <TextInput
              value={(config.binaryField as string) ?? ''}
              placeholder={t('workflows.nodeForms.readWriteFile.binaryInputFieldPlaceholder')}
              onChange={(e) => patchConfig({ binaryField: e.target.value })}
            />
          </FormField>

          <FormField label={t('workflows.nodeForms.readWriteFile.textContent')}>
            <TextInput
              value={(config.textContent as string) ?? ''}
              placeholder={t('workflows.nodeForms.readWriteFile.textContentPlaceholder')}
              onChange={(e) => patchConfig({ textContent: e.target.value })}
            />
          </FormField>
        </>
      )}

      <p className="text-[10px] leading-snug text-muted-foreground/80">
        {t('workflows.nodeForms.readWriteFile.requiresNote')}
      </p>
    </div>
  );
}
