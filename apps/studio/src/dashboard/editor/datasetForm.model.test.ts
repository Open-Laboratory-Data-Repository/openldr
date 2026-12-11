import { describe, it, expect } from 'vitest';
import { pickDataset, numberColumns, addNumber, removeNumber, datasetAxes, visualToSave } from './datasetForm.model';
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

  // Codex Y2-1: a dataset result is always label, (series,) value. Y left on series, or on a column
  // from another source, would draw zeros, so a dataset preview sets both axes and keeps the rest.
  it('points a dataset widget at label and value, whatever the axes held before', () => {
    expect(datasetAxes({ xAxisKey: 'site', yAxisKey: 'series', color: 'red' })).toEqual({ xAxisKey: 'label', yAxisKey: 'value', color: 'red' });
    expect(datasetAxes({})).toEqual({ xAxisKey: 'label', yAxisKey: 'value' });
  });

  // Codex Y2-1 round 2: Save can run before the preview returns, so the saved settings get the
  // dataset axes too. Other modes save their settings untouched.
  it('saves a dataset widget with the dataset axes, and other widgets as they are', () => {
    expect(visualToSave('dataset', { yAxisKey: 'count', color: 'red' })).toEqual({ xAxisKey: 'label', yAxisKey: 'value', color: 'red' });
    expect(visualToSave('sql', { yAxisKey: 'count' })).toEqual({ yAxisKey: 'count' });
  });
});
