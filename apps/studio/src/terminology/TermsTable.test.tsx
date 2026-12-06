import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, fireEvent } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import '@/i18n';
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
import { toast } from 'sonner';
import { TermsTable } from './TermsTable';
import * as api from '../api';

const term = (code: string, display: string, status = 'ACTIVE') => ({
  system: 'http://x',
  code,
  display,
  status,
  shortName: null,
  class: null,
  unit: null,
  replacedBy: null,
  metadata: null,
  mappingCount: 0,
});

describe('TermsTable', () => {
  beforeEach(() => { vi.restoreAllMocks(); vi.clearAllMocks(); });

  it('renders terms from searchTerms', async () => {
    vi.spyOn(api, 'searchTerms').mockResolvedValue({
      rows: [term('AMP', 'Ampicillin')],
      total: 1,
    } as never);
    render(<TermsTable systemId="sys1" onOpenTerm={() => {}} />);
    await waitFor(() => expect(screen.getByText('Ampicillin')).toBeInTheDocument());
    expect(screen.getByText('AMP')).toBeInTheDocument();
  });

  it('a failed search shows one toast and the could-not-load text, not "No terms found."', async () => {
    const spy = vi.spyOn(api, 'searchTerms').mockRejectedValue(new Error('search terms failed: 503'));
    render(<TermsTable systemId="sys1" onOpenTerm={() => {}} />);

    expect(await screen.findByText('Could not load this list. Reload the page to try again.')).toBeInTheDocument();
    expect(toast.error).toHaveBeenCalledTimes(1);
    expect(toast.error).toHaveBeenCalledWith('search terms failed: 503');
    expect(screen.queryByText('No terms found.')).not.toBeInTheDocument();

    // A new search that fails the same way does not toast again.
    fireEvent.change(screen.getByPlaceholderText(/search terms/i), { target: { value: 'cip' } });
    await waitFor(() => expect(spy).toHaveBeenCalledWith('sys1', expect.objectContaining({ q: 'cip' })));
    await screen.findByText('Could not load this list. Reload the page to try again.');
    expect(toast.error).toHaveBeenCalledTimes(1);
  });

  it('a failed import shows a toast, not a box in the page', async () => {
    vi.spyOn(api, 'searchTerms').mockResolvedValue({ rows: [], total: 0 } as never);
    vi.spyOn(api, 'importTerms').mockRejectedValue(new Error('import terms failed: bad header'));
    render(<TermsTable systemId="sys1" onOpenTerm={() => {}} />);

    const input = document.querySelector('input[type="file"]') as HTMLInputElement;
    fireEvent.change(input, { target: { files: [new File(['code,display'], 'terms.csv')] } });

    await waitFor(() => expect(toast.error).toHaveBeenCalledWith('import terms failed: bad header'));
    expect(screen.queryByText('import terms failed: bad header')).not.toBeInTheDocument();
  });

  it('a finished import says how many terms came in', async () => {
    vi.spyOn(api, 'searchTerms').mockResolvedValue({ rows: [], total: 0 } as never);
    vi.spyOn(api, 'importTerms').mockResolvedValue({ imported: 12 } as never);
    render(<TermsTable systemId="sys1" onOpenTerm={() => {}} />);

    const input = document.querySelector('input[type="file"]') as HTMLInputElement;
    fireEvent.change(input, { target: { files: [new File(['code,display'], 'terms.csv')] } });

    await waitFor(() => expect(toast.success).toHaveBeenCalledWith('12 terms imported'));
  });

  it('a deleted term says so in a toast', async () => {
    vi.spyOn(api, 'searchTerms').mockResolvedValue({ rows: [term('AMP', 'Ampicillin')], total: 1 } as never);
    vi.spyOn(api, 'deleteTerm').mockResolvedValue(undefined as never);
    const user = userEvent.setup();
    render(<TermsTable systemId="sys1" onOpenTerm={() => {}} />);
    await screen.findByText('Ampicillin');

    await user.click(screen.getByRole('button', { name: 'Actions' }));
    await user.click(await screen.findByRole('menuitem', { name: /delete/i }));
    await user.click(await screen.findByRole('button', { name: 'Delete' }));

    await waitFor(() => expect(toast.success).toHaveBeenCalledWith('Deleted AMP'));
  });

  it('accepts structured terminology source files for imports', async () => {
    const spy = vi.spyOn(api, 'searchTerms').mockResolvedValue({ rows: [], total: 0 });
    render(<TermsTable systemId="sys1" onOpenTerm={() => {}} />);

    const input = document.querySelector('input[type="file"]');
    expect(input).toHaveAttribute('accept', expect.stringContaining('.txt'));
    expect(input).toHaveAttribute('accept', expect.stringContaining('.rrf'));
    expect(input).toHaveAttribute('accept', expect.stringContaining('.jsonl'));
    await waitFor(() => expect(spy).toHaveBeenCalled());
  });

  it('typing in search refetches with q', async () => {
    const spy = vi
      .spyOn(api, 'searchTerms')
      .mockResolvedValue({ rows: [], total: 0 } as never);
    render(<TermsTable systemId="sys1" onOpenTerm={() => {}} />);
    await waitFor(() => expect(spy).toHaveBeenCalled());
    fireEvent.change(screen.getByPlaceholderText(/search terms/i), {
      target: { value: 'cip' },
    });
    await waitFor(() =>
      expect(spy).toHaveBeenCalledWith(
        'sys1',
        expect.objectContaining({ q: 'cip' }),
      ),
    );
  });

  it('puts import, template and new term in one actions menu, with no standalone buttons', async () => {
    vi.spyOn(api, 'searchTerms').mockResolvedValue({ rows: [], total: 0 });
    const onOpenTerm = vi.fn();
    render(<TermsTable systemId="sys1" onOpenTerm={onOpenTerm} />);

    expect(screen.queryByRole('button', { name: /^import$/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /new term/i })).not.toBeInTheDocument();

    const trigger = screen.getByRole('button', { name: 'Term actions' });
    fireEvent.pointerDown(trigger, { button: 0, ctrlKey: false, pointerType: 'mouse' });
    if (!screen.queryByRole('menuitem', { name: /new term/i })) fireEvent.keyDown(trigger, { key: 'Enter' });

    expect(await screen.findByRole('menuitem', { name: /import terms/i })).toBeInTheDocument();
    const template = screen.getByRole('menuitem', { name: /download template/i });
    // A plain link cannot carry the sign-in token, so the template is fetched with it and saved.
    expect(template).not.toHaveAttribute('href');
    const download = vi.spyOn(api, 'downloadTermsTemplate').mockResolvedValue(undefined);
    fireEvent.click(template);
    await waitFor(() => expect(download).toHaveBeenCalledWith('sys1'));
    fireEvent.pointerDown(trigger, { button: 0, ctrlKey: false, pointerType: 'mouse' });
    if (!screen.queryByRole('menuitem', { name: /new term/i })) fireEvent.keyDown(trigger, { key: 'Enter' });
    fireEvent.click(await screen.findByRole('menuitem', { name: /new term/i }));
    expect(onOpenTerm).toHaveBeenCalledWith(null);
  });
});
