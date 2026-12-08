import type { NodeFormProps } from './index';
import type { ActionNodeData } from '../../lib/types';
import { FormField, TextInput, TextArea, Select } from './shared';
import { ConnectorSelect } from './connector-select';
import { useTranslation } from 'react-i18next';

/** action → the connector type its picker filters to. */
const CONNECTOR_TYPE: Record<string, string> = {
  'send-email': 'smtp',
  gmail: 'gmail',
  outlook: 'outlook',
};

/**
 * Config form for the email action nodes (send-email / gmail / outlook).
 * Connector picker is filtered to the matching host type; the produced
 * attachment (from an upstream Excel Template / file node) rides along via
 * `attachBinaryField`.
 */
export function EmailForm({ node, update }: NodeFormProps) {
  const { t } = useTranslation();
  const data = node.data as ActionNodeData;
  const config = (data.config ?? {}) as Record<string, unknown>;
  const patch = (p: Record<string, unknown>) => update({ config: { ...config, ...p } });
  const connType = CONNECTOR_TYPE[(data.action as string) ?? 'send-email'] ?? 'smtp';
  const attach = config.attachBinaryField === undefined ? 'file' : String(config.attachBinaryField);

  return (
    <div className="space-y-4">
      <FormField label={t('workflows.nodeForms.common.label')}>
        <TextInput value={data.label ?? ''} onChange={(e) => update({ label: e.target.value })} />
      </FormField>
      <FormField label={t('workflows.nodeForms.common.connector')} hint={t('workflows.nodeForms.email.connectorHint')}>
        <ConnectorSelect type={connType} value={String(config.connectorId ?? '')} onChange={(id) => patch({ connectorId: id })} />
      </FormField>
      <FormField label={t('workflows.nodeForms.email.to')} hint={t('workflows.nodeForms.email.toHint', { template: '{{ $json.x }}' })}>
        <TextInput value={String(config.to ?? '')} onChange={(e) => patch({ to: e.target.value })} placeholder="you@gmail.com" />
      </FormField>
      <FormField label={t('workflows.nodeForms.email.cc')} hint={t('workflows.nodeForms.email.ccHint')}>
        <TextInput value={String(config.cc ?? '')} onChange={(e) => patch({ cc: e.target.value })} />
      </FormField>
      <FormField label={t('workflows.nodeForms.email.subject')}>
        <TextInput value={String(config.subject ?? '')} onChange={(e) => patch({ subject: e.target.value })} />
      </FormField>
      <FormField label={t('workflows.nodeForms.common.body')}>
        <TextArea rows={5} value={String(config.body ?? '')} onChange={(e) => patch({ body: e.target.value })} />
      </FormField>
      <FormField label={t('workflows.nodeForms.email.bodyFormat')}>
        <Select value={config.html ? 'html' : 'text'} onChange={(e) => patch({ html: e.target.value === 'html' })}>
          <option value="text">{t('workflows.nodeForms.email.plainText')}</option>
          <option value="html">HTML</option>
        </Select>
      </FormField>
      <FormField label={t('workflows.nodeForms.email.attachmentField')} hint={t('workflows.nodeForms.email.attachmentFieldHint')}>
        <TextInput value={attach} onChange={(e) => patch({ attachBinaryField: e.target.value })} />
      </FormField>
    </div>
  );
}
