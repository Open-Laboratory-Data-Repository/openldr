import { describe, it, expect } from 'vitest';
import { fireEvent, render } from '@testing-library/react';
import { ReactFlowProvider } from '@xyflow/react';
import { ActionNode } from './action-node';

const renderNode = (action: string) =>
  render(
    <ReactFlowProvider>
      <ActionNode id="a" type="action" data={{ label: 'A', action, config: {} }} selected={false}
        dragging={false} zIndex={0} isConnectable positionAbsoluteX={0} positionAbsoluteY={0}
        draggable selectable deletable />
    </ReactFlowProvider>,
  );

describe('ActionNode', () => {
  it('gives Map to FHIR an out and a held handle, with visible labels', () => {
    const { container, getByText } = renderNode('map-to-fhir');
    expect(container.querySelector('[data-handleid="out"]')).not.toBeNull();
    expect(container.querySelector('[data-handleid="held"]')).not.toBeNull();
    expect(getByText('out')).toBeInTheDocument();
    expect(getByText('held')).toBeInTheDocument();
  });

  it('names its input and output handles so a screen reader or text snapshot can connect them', () => {
    const { getByRole } = renderNode('log');
    const input = getByRole('button', { name: 'Connection point: input of A' });
    const output = getByRole('button', { name: 'Connection point: output of A' });
    expect(input).toHaveClass('react-flow__handle-left');
    expect(output).toHaveClass('react-flow__handle-right');
  });

  // Enter and Space click the handle, which is React Flow's own click-to-connect path; the
  // store side of that path needs a node context the library does not export for tests.
  it('lets a keyboard click a named handle with Enter or Space, and nothing else', () => {
    const { getByRole } = renderNode('log');
    const output = getByRole('button', { name: 'Connection point: output of A' });
    expect(output).toHaveAttribute('tabindex', '0');
    const clicks: string[] = [];
    output.addEventListener('click', () => clicks.push('click'));
    fireEvent.keyDown(output, { key: 'Enter' });
    fireEvent.keyDown(output, { key: ' ' });
    fireEvent.keyDown(output, { key: 'a' });
    fireEvent.keyDown(output, { key: 'Tab' });
    // Holding the key down repeats it; only the first press may click.
    fireEvent.keyDown(output, { key: 'Enter', repeat: true });
    fireEvent.keyDown(output, { key: ' ', repeat: true });
    expect(clicks).toEqual(['click', 'click']);
  });

  it('keeps one plain output on any other action', () => {
    const { container } = renderNode('log');
    expect(container.querySelector('[data-handleid="held"]')).toBeNull();
    expect(container.querySelectorAll('.react-flow__handle-right')).toHaveLength(1);
  });
});
