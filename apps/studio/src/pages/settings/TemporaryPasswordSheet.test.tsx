import { afterEach, describe, it, expect, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import '@/i18n';

vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() }, Toaster: () => null }));
import { toast } from 'sonner';
import { TemporaryPasswordSheet } from './TemporaryPasswordSheet';

describe('TemporaryPasswordSheet', () => {
  it('shows the password with the user it is for, says it is shown once, and closes on request', () => {
    const onClose = vi.fn();
    render(<TemporaryPasswordSheet shown={{ username: 'ana', password: 'Pass2wordFirst99' }} onClose={onClose} />);
    expect(screen.getByDisplayValue('Pass2wordFirst99')).toBeTruthy();
    expect(screen.getByText('Temporary password for ana')).toBeTruthy();
    expect(screen.getByText(/not shown again/)).toBeTruthy();
    fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' });
    expect(onClose).toHaveBeenCalled();
  });

  it('renders nothing with no password', () => {
    const { container } = render(<TemporaryPasswordSheet shown={null} onClose={() => {}} />);
    expect(container.textContent).toBe('');
  });

  // Codex #682: say "Copied." only once the write has worked.
  describe('Copy', () => {
    const setClipboard = (value: unknown) => Object.defineProperty(navigator, 'clipboard', { value, configurable: true });
    const setExec = (fn: unknown) => Object.defineProperty(document, 'execCommand', { value: fn, configurable: true, writable: true });
    afterEach(() => { setClipboard(undefined); setExec(undefined); vi.clearAllMocks(); });
    const shown = { username: 'ana', password: 'Pass2wordFirst99' };

    it('says copied only after the clipboard write resolves', async () => {
      let done!: () => void;
      const writeText = vi.fn(() => new Promise<void>((r) => { done = r; }));
      setClipboard({ writeText });
      render(<TemporaryPasswordSheet shown={shown} onClose={() => {}} />);
      fireEvent.click(screen.getByRole('button', { name: 'Copy' }));
      expect(writeText).toHaveBeenCalledWith('Pass2wordFirst99');
      expect(toast.success).not.toHaveBeenCalled();
      done();
      await waitFor(() => expect(toast.success).toHaveBeenCalled());
    });

    it('a refused write that the old way cannot copy either says to copy by hand', async () => {
      setClipboard({ writeText: vi.fn(async () => { throw new Error('denied'); }) });
      setExec(vi.fn(() => false));
      render(<TemporaryPasswordSheet shown={shown} onClose={() => {}} />);
      fireEvent.click(screen.getByRole('button', { name: 'Copy' }));
      await waitFor(() => expect(toast.error).toHaveBeenCalledWith('Copy did not work here. Select the password and copy it by hand.'));
      expect(toast.success).not.toHaveBeenCalled();
    });

    it('with no clipboard, as on plain HTTP over Tailscale, the selected field is copied the old way', async () => {
      setClipboard(undefined);
      const exec = vi.fn(() => true);
      setExec(exec);
      render(<TemporaryPasswordSheet shown={shown} onClose={() => {}} />);
      fireEvent.click(screen.getByRole('button', { name: 'Copy' }));
      await waitFor(() => expect(toast.success).toHaveBeenCalled());
      expect(exec).toHaveBeenCalledWith('copy');
    });
  });
});
