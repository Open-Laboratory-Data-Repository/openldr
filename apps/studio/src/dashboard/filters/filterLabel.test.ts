import { describe, expect, it } from 'vitest';
import { filterLabel } from './DashboardFilterBar';

const t = (key: string) => `T:${key}`;

describe('filterLabel', () => {
  it('translates a filter that still has its default English name', () => {
    expect(filterLabel({ id: 'period', label: 'Period' }, t)).toBe('T:dashboard.filterBar.label.period');
  });
  it("keeps a name the author gave the filter", () => {
    expect(filterLabel({ id: 'period', label: 'Collection date' }, t)).toBe('Collection date');
    expect(filterLabel({ id: 'region', label: 'Region' }, t)).toBe('Region');
  });
});
