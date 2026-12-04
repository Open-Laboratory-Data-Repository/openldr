import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, act, waitFor } from '@testing-library/react';
import '@/i18n';

vi.mock('../api', () => ({ queryApi: {
  list: vi.fn(),
  connectors: vi.fn(),
  importQueries: vi.fn(),
} }));
let caps: string[] | 'all' = 'all';
vi.mock('@/auth/AuthProvider', () => ({
  useAuth: () => ({ hasCapability: (c: string) => caps === 'all' || caps.includes(c) }),
}));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn(), warning: vi.fn() }, Toaster: () => null }));

import { toast } from 'sonner';
import { queryApi } from '../api';
import { useQueryStore } from '../store';
import { ImportQueriesSheet } from './ImportQueriesSheet';

const FILE = {
  format: 'openldr.custom-queries', version: 1, exportedAt: '2026-09-30T00:00:00.000Z',
  queries: [
    { name: 'Fresh', sql: 'select 1', params: [] },
    { name: 'Alpha', sql: 'select 2', params: [] },
  ],
};

async function chooseFile(content: unknown) {
  const file = new File([typeof content === 'string' ? content : JSON.stringify(content)], 'q.json');
  await act(async () => { fireEvent.change(screen.getByLabelText('File'), { target: { files: [file] } }); });
}
async function menuItem(testId: string) {
  const trigger = screen.getByTestId('import-sheet-menu');
  fireEvent.pointerDown(trigger, { button: 0, ctrlKey: false, pointerType: 'mouse' });
  if (!document.querySelector('[role="menu"]')) fireEvent.keyDown(trigger, { key: 'Enter' });
  return screen.findByTestId(testId);
}

beforeEach(() => {
  vi.clearAllMocks();
  caps = 'all';
  vi.mocked(queryApi.list).mockResolvedValue([{ id: 'q1', name: 'Alpha', connectorId: 'c', sql: 'x', params: [] }]);
  vi.mocked(queryApi.connectors).mockResolvedValue([
    { id: 'c1', name: 'Other', type: 'postgres' },
    { id: 'c2', name: 'Target Warehouse (Postgres)', type: 'postgres' },
  ]);
});

describe('ImportQueriesSheet', () => {
  // demo.4 item 13: replacing saved queries needs query.manage, so the switch is not offered.
  it('offers no replace switch without query.manage, so existing names are skipped', async () => {
    caps = ['query.run'];
    render(<ImportQueriesSheet open onOpenChange={() => {}} />);
    await chooseFile(FILE);
    expect(await screen.findByText('exists (skip)')).toBeInTheDocument();
    expect(screen.queryByRole('switch')).toBeNull();
  });

  it('marks each query new or exists (skip), and replace flips skip to replace', async () => {
    render(<ImportQueriesSheet open onOpenChange={() => {}} />);
    await chooseFile(FILE);
    expect(await screen.findByText('Fresh')).toBeInTheDocument();
    expect(screen.getByText('new')).toBeInTheDocument();
    expect(screen.getByText('exists (skip)')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('switch'));
    expect(screen.getByText('exists (replace)')).toBeInTheDocument();
  });

  it('keeps Import disabled until a valid file is loaded and rejects a wrong file', async () => {
    render(<ImportQueriesSheet open onOpenChange={() => {}} />);
    expect(await menuItem('import-apply')).toHaveAttribute('aria-disabled', 'true');
    await chooseFile('{"nope":1}');
    expect(await screen.findByText('This is not an OpenLDR queries file.')).toBeInTheDocument();
  });

  it('imports with the default connector name and replace flag, toasts counts, refreshes the list', async () => {
    vi.mocked(queryApi.importQueries).mockResolvedValue({ results: [
      { name: 'Fresh', outcome: 'created', id: 'n1' }, { name: 'Alpha', outcome: 'skipped', id: 'q1' },
    ] });
    const before = useQueryStore.getState().savedRevision;
    const onOpenChange = vi.fn();
    render(<ImportQueriesSheet open onOpenChange={onOpenChange} />);
    await chooseFile(FILE);
    await screen.findByText('Fresh');
    await waitFor(() => expect(queryApi.connectors).toHaveBeenCalled());
    const item = await menuItem('import-apply');
    await act(async () => { fireEvent.click(item); });
    await waitFor(() => expect(queryApi.importQueries).toHaveBeenCalledWith({
      file: FILE, connectorName: 'Target Warehouse (Postgres)', replace: false,
    }));
    expect(toast.success).toHaveBeenCalledWith('1 created, 0 replaced, 1 skipped.');
    expect(useQueryStore.getState().savedRevision).toBe(before + 1);
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });

  it('names each query a replace was refused for, with why', async () => {
    vi.mocked(queryApi.importQueries).mockResolvedValue({ results: [
      { name: 'Fresh', outcome: 'created', id: 'n1' },
      { name: 'Alpha', outcome: 'refused', id: 'q1', reason: 'dataset q_alpha: a query with parameters cannot be a dataset' },
    ] });
    render(<ImportQueriesSheet open onOpenChange={vi.fn()} />);
    await chooseFile(FILE);
    await screen.findByText('Fresh');
    await waitFor(() => expect(queryApi.connectors).toHaveBeenCalled());
    const item = await menuItem('import-apply');
    await act(async () => { fireEvent.click(item); });
    await waitFor(() => expect(toast.warning).toHaveBeenCalledWith('Not replaced, to keep its dataset working: Alpha (dataset q_alpha: a query with parameters cannot be a dataset)'));
  });

  it('shows the server error on a 400 as a toast and keeps the sheet open', async () => {
    vi.mocked(queryApi.importQueries).mockRejectedValue(new Error('connector not found'));
    const onOpenChange = vi.fn();
    render(<ImportQueriesSheet open onOpenChange={onOpenChange} />);
    await chooseFile(FILE);
    await screen.findByText('Fresh');
    await waitFor(() => expect(queryApi.connectors).toHaveBeenCalled());
    const item = await menuItem('import-apply');
    await act(async () => { fireEvent.click(item); });
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith('Import failed: connector not found'));
    expect(screen.queryByText('Import failed: connector not found')).not.toBeInTheDocument();
    expect(onOpenChange).not.toHaveBeenCalledWith(false);
  });

  it('points at the menu before a file is chosen, and says so when the file holds no queries', async () => {
    render(<ImportQueriesSheet open onOpenChange={() => {}} />);
    expect(screen.getByText('Choose a file from the ⋯ menu to see what it holds.')).toBeInTheDocument();
    await chooseFile({ ...FILE, queries: [] });
    expect(await screen.findByText('This file holds no queries.')).toBeInTheDocument();
  });

  it('shows a failed load as a toast, not a line in the sheet', async () => {
    vi.mocked(queryApi.list).mockRejectedValue(new Error('boom'));
    render(<ImportQueriesSheet open onOpenChange={() => {}} />);
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith('Could not load existing queries or connectors: boom'));
    expect(screen.queryByText('Could not load existing queries or connectors: boom')).not.toBeInTheDocument();
  });

  it('toasts one failure once when both reads fail the same way, and not again after a file is chosen', async () => {
    vi.mocked(queryApi.list).mockRejectedValue(new Error('boom'));
    vi.mocked(queryApi.connectors).mockRejectedValue(new Error('boom'));
    render(<ImportQueriesSheet open onOpenChange={() => {}} />);
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith('Could not load existing queries or connectors: boom'));
    await chooseFile(FILE);
    expect(await screen.findByText('Fresh')).toBeInTheDocument();
    expect(toast.error).toHaveBeenCalledTimes(1);
  });

  it('says it could not compare, not new, when the saved queries fail to load, and keeps a line beside the preview', async () => {
    vi.mocked(queryApi.list).mockRejectedValue(new Error('boom'));
    render(<ImportQueriesSheet open onOpenChange={() => {}} />);
    expect(await screen.findByText('Could not load the saved queries, so the file cannot be compared with them.')).toBeInTheDocument();
    await chooseFile(FILE);
    expect(await screen.findByText('Fresh')).toBeInTheDocument();
    expect(screen.getAllByText('could not compare')).toHaveLength(2);
    expect(screen.queryByText('new')).not.toBeInTheDocument();
  });

  it('keeps the two reads apart: a connectors failure does not mark the preview unknown', async () => {
    vi.mocked(queryApi.connectors).mockRejectedValue(new Error('connectors down'));
    render(<ImportQueriesSheet open onOpenChange={() => {}} />);
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith('Could not load existing queries or connectors: connectors down'));
    await chooseFile(FILE);
    expect(await screen.findByText('Fresh')).toBeInTheDocument();
    expect(screen.getByText('new')).toBeInTheDocument();
    expect(screen.queryByTestId('import-existing-failed')).not.toBeInTheDocument();
  });

  it('leaves the connector empty and Import disabled when no connector has the default name', async () => {
    vi.mocked(queryApi.connectors).mockResolvedValue([{ id: 'c1', name: 'Other', type: 'postgres' }]);
    render(<ImportQueriesSheet open onOpenChange={() => {}} />);
    await chooseFile(FILE);
    await screen.findByText('Fresh');
    expect(await screen.findByText('Choose the connector these queries will run on.')).toBeInTheDocument();
    expect(await menuItem('import-apply')).toHaveAttribute('aria-disabled', 'true');
  });
});
