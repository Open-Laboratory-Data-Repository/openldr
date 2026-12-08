import type { NodeFormProps } from './index';
import type { CodeNodeData } from '../../lib/types';
import { FormField, Select, TextInput } from './shared';
import { CodeEditor } from './code-editor';
import { useTranslation } from 'react-i18next';

/**
 * Code node form. We use a lightweight CodeMirror editor (not Monaco) for the
 * right-side panel — Monaco is reserved for the dedicated Code Editor page.
 * Templating tips and `$json`/`$items`/`$input` usage are called out in the
 * field hint.
 */
export function CodeForm({ node, update }: NodeFormProps) {
  const { t } = useTranslation();
  const data = node.data as CodeNodeData;

  return (
    <div className="space-y-4">
      <FormField label={t('workflows.nodeForms.common.label')}>
        <TextInput
          value={data.label ?? ''}
          onChange={(e) => update({ label: e.target.value })}
        />
      </FormField>

      <FormField label={t('workflows.nodeForms.code.language')}>
        <Select
          value={data.language ?? 'javascript'}
          onChange={(e) => update({ language: e.target.value as CodeNodeData['language'] })}
        >
          <option value="javascript">JavaScript</option>
          <option value="typescript" disabled>{t('workflows.nodeForms.code.typescriptSoon')}</option>
        </Select>
      </FormField>

      <FormField
        label={t('workflows.nodeForms.code.code')}
        hint={t('workflows.nodeForms.code.codeHint')}
      >
        <CodeEditor
          language="javascript"
          value={data.code ?? ''}
          onChange={(v) => update({ code: v })}
          placeholder={'console.log("hi", $json);\nreturn { doubled: $json.n * 2 };'}
          minHeight="14rem"
        />
      </FormField>
    </div>
  );
}
