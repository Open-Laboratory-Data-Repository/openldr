import { describe, it, expect, beforeEach, vi, afterEach } from 'vitest';
import { fireEvent, render, within } from '@testing-library/react';
import { DashboardGrid } from './DashboardGrid';
import { useDashboardStore } from './store';

beforeEach(() => useDashboardStore.setState({ current: { id: 'd', ownerId: null, name: 'D', refreshIntervalSec: 0, isDefault: false, filters: [], widgets: [{ id: 'w1', type: 'kpi', title: 'X', refreshIntervalSec: 0, visual: {}, query: { mode: 'builder', model: 'service_requests', metric: { key: 'count', agg: 'count' }, filters: [] } }], layout: [{ i: 'w1', x: 0, y: 0, w: 3, h: 2 }] }, editing: false, dirty: false }));
afterEach(() => vi.restoreAllMocks());

describe('DashboardGrid', () => {
  it('renders one widget panel with its title', () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(JSON.stringify({ columns: [], rows: [{ value: 1 }], chart: { type: 'stat', value: '1', label: 'x' }, meta: { generatedAt: 'n', rowCount: 1 } }), { status: 200 }));
    const { getByText } = render(<DashboardGrid filterValues={{}} />);
    expect(getByText('X')).toBeTruthy();
  });
});

describe('DashboardGrid keyboard resizing', () => {
  it('resizes only the focused widget from its accessible handle while editing', () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(JSON.stringify({ columns: [], rows: [], chart: { type: 'stat', value: '1', label: 'x' } })));
    const board = useDashboardStore.getState().current!;
    const first = board.layout[0]!;
    const second = { ...first, i: 'w2', y: 5 };
    useDashboardStore.setState({ editing: true, current: {
      ...board, widgets: [...board.widgets, { ...board.widgets[0]!, id: 'w2', title: 'Y' }], layout: [first, second],
    } });
    const { getByRole } = render(<DashboardGrid filterValues={{}} />);
    const handle = within(getByRole('group', { name: 'X' })).getByRole('button', { name: 'Resize X with arrow keys' });
    expect(within(getByRole('group', { name: 'Y' })).getByRole('button', { name: 'Resize Y with arrow keys' })).toBeTruthy();
    fireEvent.keyDown(handle, { key: 'ArrowRight' });
    fireEvent.keyDown(handle, { key: 'ArrowDown' });
    expect(useDashboardStore.getState().current?.layout.find(item => item.i === first.i))
      .toMatchObject({ w: first.w + 1, h: first.h + 1 });
    expect(useDashboardStore.getState().current?.layout.find(item => item.i === second.i))
      .toMatchObject({ w: second.w, h: second.h });
  });
});

describe('DashboardGrid keyboard movement', () => {
  it('moves the focused widget horizontally and stops at the grid edge', () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(JSON.stringify({ columns: [], rows: [], chart: { type: 'stat', value: '1', label: 'x' } })));
    const board = useDashboardStore.getState().current!;
    const first = { ...board.layout[0]!, x: 8 };
    const second = { ...first, i: 'w2', x: 0 };
    useDashboardStore.setState({ editing: true, current: {
      ...board, widgets: [...board.widgets, { ...board.widgets[0]!, id: 'w2', title: 'Y' }], layout: [first, second],
    } });
    const { getByRole } = render(<DashboardGrid filterValues={{}} />);
    const handle = within(getByRole('group', { name: 'X' })).getByRole('button', { name: 'Move X with arrow keys' });
    handle.focus();
    fireEvent.keyDown(handle, { key: 'ArrowRight', ctrlKey: true });
    expect(useDashboardStore.getState().current?.layout[0]).toEqual(first);
    fireEvent.keyDown(handle, { key: 'ArrowRight' });
    fireEvent.keyDown(handle, { key: 'ArrowRight' });
    expect(useDashboardStore.getState().current?.layout).toEqual([{ ...first, x: 9 }, second]);
    fireEvent.keyDown(handle, { key: 'ArrowLeft' });
    expect(useDashboardStore.getState().current?.layout).toEqual([first, second]);
  });

  it('compacts two widgets without leaving overlapping cells after a keyboard move', () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(JSON.stringify({ columns: [], rows: [], chart: { type: 'stat', value: '1', label: 'x' } })));
    const board = useDashboardStore.getState().current!;
    const first = board.layout[0]!;
    const second = { ...first, i: 'w2', x: first.w };
    useDashboardStore.setState({ editing: true, current: {
      ...board, widgets: [...board.widgets, { ...board.widgets[0]!, id: 'w2', title: 'Y' }], layout: [first, second],
    } });
    const { getByRole } = render(<DashboardGrid filterValues={{}} />);
    fireEvent.keyDown(getByRole('button', { name: 'Move X with arrow keys' }), { key: 'ArrowRight' });
    expect(useDashboardStore.getState().current?.layout).toEqual([
      { ...first, x: 1 }, { ...second, y: first.h },
    ]);
  });

  it('still accepts a pointer drag starting from the move grip', () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(JSON.stringify({ columns: [], rows: [], chart: { type: 'stat', value: '1', label: 'x' } })));
    useDashboardStore.setState({ editing: true });
    const { getByRole } = render(<DashboardGrid filterValues={{}} />);
    const card = getByRole('group', { name: 'X' });
    // jsdom doesn't compute an offset parent, which GridLayout uses when a drag starts.
    Object.defineProperty(card, 'offsetParent', { get: () => card.parentElement });
    const handle = within(card).getByRole('button', { name: 'Move X with arrow keys' });
    fireEvent.mouseDown(handle, { button: 0, clientX: 30, clientY: 40 });
    fireEvent.mouseMove(document, { buttons: 1, clientX: 130, clientY: 40 });
    fireEvent.mouseUp(document, { button: 0, clientX: 130, clientY: 40 });
    expect(useDashboardStore.getState().current?.layout[0]).toMatchObject({ x: 1, y: 0, w: 3, h: 2 });
  });

  it('keeps the move control out of view mode', () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(JSON.stringify({ columns: [], rows: [], chart: { type: 'stat', value: '1', label: 'x' } })));
    const { queryByRole } = render(<DashboardGrid filterValues={{}} />);
    expect(queryByRole('button', { name: 'Move X with arrow keys' })).toBeNull();
  });
});
