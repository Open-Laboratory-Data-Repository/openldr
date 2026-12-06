import { describe, it, expect, vi } from 'vitest';
import { render, fireEvent, screen } from '@testing-library/react';
import i18n from '@/i18n';
import { DashboardFilterBar } from './DashboardFilterBar';

describe('DashboardFilterBar', () => {
  it('emits value changes', () => {
    const onChange = vi.fn();
    const { getByLabelText } = render(<DashboardFilterBar filters={[{ id: 'f1', label: 'Status', type: 'text' }]} values={{}} onChange={onChange} />);
    fireEvent.change(getByLabelText('Status'), { target: { value: 'active' } });
    expect(onChange).toHaveBeenCalledWith({ f1: 'active' });
  });

  it('translates the sample dashboard labels and the date placeholder, but not a label an operator typed', async () => {
    await i18n.changeLanguage('fr');
    try {
      render(<DashboardFilterBar
        filters={[
          { id: 'period', label: 'Period', type: 'date-range' },
          { id: 'priority', label: 'Priority', type: 'text', options: ['stat'] },
          { id: 'ward', label: 'Ward', type: 'text' },
        ]}
        values={{}}
        onChange={() => {}}
      />);
      expect(screen.getByText('Période')).toBeInTheDocument();
      expect(screen.getByText('Priorité')).toBeInTheDocument();
      expect(screen.getByText('Choisir une période')).toBeInTheDocument();
      expect(screen.getByText('Tous')).toBeInTheDocument();
      expect(screen.getByText('Ward')).toBeInTheDocument();
    } finally {
      await i18n.changeLanguage('en');
    }
  });
});
