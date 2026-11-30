import { describe, it, expect, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import '@/i18n';

vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() }, Toaster: () => null }));
import { TemporaryPasswordSheet } from './TemporaryPasswordSheet';

describe('TemporaryPasswordSheet', () => {
  it('shows the password with the user it is for, says it is shown once, and closes on request', () => {
    const onClose = vi.fn();
    render(<TemporaryPasswordSheet shown={{ username: 'ana', password: 'Pass2wordFirst99' }} onClose={onClose} />);
    expect(screen.getByText('Pass2wordFirst99')).toBeTruthy();
    expect(screen.getByText('Temporary password for ana')).toBeTruthy();
    expect(screen.getByText(/not shown again/)).toBeTruthy();
    fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' });
    expect(onClose).toHaveBeenCalled();
  });

  it('renders nothing with no password', () => {
    const { container } = render(<TemporaryPasswordSheet shown={null} onClose={() => {}} />);
    expect(container.textContent).toBe('');
  });
});
