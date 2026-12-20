import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { ReactFlowProvider } from '@xyflow/react';
import { afterEach, describe, expect, it } from 'vitest';
import i18n from '@/i18n';
import { useWorkflowStore } from '../hooks/use-workflow-store';
import { Canvas } from './canvas';

function renderCanvas() {
  render(
    <ReactFlowProvider>
      <Canvas />
    </ReactFlowProvider>,
  );
}

afterEach(async () => {
  cleanup();
  useWorkflowStore.setState(useWorkflowStore.getInitialState(), true);
  await i18n.changeLanguage('en');
});

describe('Workflow canvas', () => {
  it('accepts a node drop on the named application', () => {
    const nodeCount = useWorkflowStore.getState().nodes.length;
    renderCanvas();

    const canvas = screen.getByRole('application', { name: 'Workflow canvas' });
    const data = { label: 'Manual Trigger', triggerType: 'manual', templateId: 'manual-trigger' };
    const payload: Record<string, string> = {
      'application/reactflow-type': 'trigger',
      'application/reactflow-data': JSON.stringify(data),
    };
    const dataTransfer = {
      dropEffect: 'none',
      getData: (type: string) => payload[type] ?? '',
    };

    expect(fireEvent.dragOver(canvas, { dataTransfer })).toBe(false);
    expect(dataTransfer.dropEffect).toBe('move');
    fireEvent(canvas, Object.assign(
      new MouseEvent('drop', { bubbles: true, cancelable: true, clientX: 120, clientY: 150 }),
      { dataTransfer },
    ));

    const { nodes } = useWorkflowStore.getState();
    expect(nodes).toHaveLength(nodeCount + 1);
    expect(nodes.at(-1)).toMatchObject({ type: 'trigger', data });
  });

  it.each([
    ['fr', 'Canevas du flux de travail'],
    ['pt', 'Tela do fluxo de trabalho'],
  ])('labels the canvas in %s', async (language, name) => {
    await i18n.changeLanguage(language);
    renderCanvas();

    expect(screen.getByRole('application', { name })).toBeInTheDocument();
  });
});
