import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { DatasetForm } from './DatasetForm';
import type { DashboardDataset } from '../../api';

const DS: DashboardDataset[] = [
  { name: 'q_by_priority', columns: [{ name: 'priority', type: 'text' }, { name: 'count', type: 'bigint' }, { name: 'avg_days', type: 'numeric' }] },
];
const value = { mode: 'dataset' as const, dataset: 'q_by_priority', label: 'priority', values: ['count'] };

// Radix Select cannot be opened in jsdom (see BuilderForm.test.tsx), so the picking itself is
// tested in datasetForm.model.test.ts. Here: what the form shows, and its add and remove buttons.
describe('DatasetForm', () => {
  it('shows the dataset, label and number pickers with the current choices', () => {
    render(<DatasetForm datasets={DS} value={value} onChange={() => {}} />);
    expect(screen.getByLabelText('Dataset')).toHaveTextContent('q_by_priority');
    expect(screen.getByLabelText('Label column')).toHaveTextContent('priority');
    expect(screen.getByLabelText('Number column 1')).toHaveTextContent('count');
  });

  it('adds and removes a number column', () => {
    const onChange = vi.fn();
    const { rerender } = render(<DatasetForm datasets={DS} value={value} onChange={onChange} />);
    fireEvent.click(screen.getByRole('button', { name: 'Add a number column' }));
    expect(onChange).toHaveBeenLastCalledWith({ ...value, values: ['count', 'avg_days'] });
    rerender(<DatasetForm datasets={DS} value={{ ...value, values: ['count', 'avg_days'] }} onChange={onChange} />);
    fireEvent.click(screen.getByRole('button', { name: 'Remove count' }));
    expect(onChange).toHaveBeenLastCalledWith({ ...value, values: ['avg_days'] });
  });
});
