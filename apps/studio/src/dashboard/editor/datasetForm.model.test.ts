import { describe, it, expect } from 'vitest';
import { pickDataset, numberColumns, addNumber, removeNumber } from './datasetForm.model';
import type { DashboardDataset } from '../../api';

const DS: DashboardDataset[] = [
  { name: 'q_by_priority', columns: [{ name: 'priority', type: 'text' }, { name: 'count', type: 'bigint' }, { name: 'avg_days', type: 'numeric' }] },
  { name: 'q_counts', columns: [{ name: 'n', type: 'integer' }] },
];

// Y2 (2026-12-11): the Dataset source in the widget editor.
describe('datasetForm.model', () => {
  it('picking a dataset sets the label to its first text column and the numbers to its first number column', () => {
    expect(pickDataset(DS, 'q_by_priority')).toEqual({ mode: 'dataset', dataset: 'q_by_priority', label: 'priority', values: ['count'] });
  });

  it('uses the first column as the label when a dataset has no text column', () => {
    expect(pickDataset(DS, 'q_counts')).toEqual({ mode: 'dataset', dataset: 'q_counts', label: 'n', values: ['n'] });
  });

  it('offers only number columns as numbers', () => {
    expect(numberColumns(DS[0]!)).toEqual(['count', 'avg_days']);
  });

  it('adds the next unused number column, and removes one but never the last', () => {
    const q = pickDataset(DS, 'q_by_priority');
    const two = addNumber(DS[0]!, q);
    expect(two.values).toEqual(['count', 'avg_days']);
    expect(addNumber(DS[0]!, two).values).toEqual(['count', 'avg_days']);
    expect(removeNumber(two, 'count').values).toEqual(['avg_days']);
    expect(removeNumber(q, 'count').values).toEqual(['count']);
  });
});
