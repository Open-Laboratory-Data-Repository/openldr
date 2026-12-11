import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, waitFor, fireEvent, screen, within } from '@testing-library/react';
import { WidgetEditorDialog } from './WidgetEditorDialog';
import type { WidgetConfig } from '../../api';

afterEach(() => vi.restoreAllMocks());

const sqlWidget: WidgetConfig = {
  id: 'w1', type: 'kpi', title: 'K', refreshIntervalSec: 0, visual: {},
  query: { mode: 'sql', sql: 'select 42 as value' },
};

describe('WidgetEditorDialog', () => {
  // The full save flow (which routes through the Radix ⋯ menu) is covered by the
  // Playwright check; jsdom can't reliably open Radix menus. Here we smoke-test that the
  // SQL editor mounts with its core controls when opening an existing SQL-mode widget.
  it('renders the SQL editor controls', () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('[]', { status: 200 }));
    const { getByLabelText } = render(<WidgetEditorDialog open initial={sqlWidget} dashboardFilters={[]} onClose={() => {}} onSave={() => {}} />);
    expect(getByLabelText('Title')).toBeTruthy();
    expect(getByLabelText('SQL')).toBeTruthy();
    expect(getByLabelText('Editor menu')).toBeTruthy();
    expect(getByLabelText('Close')).toBeTruthy();
  });

  // shadcn/Radix Select can't be driven in jsdom (see BuilderForm.test.tsx); this is a render
  // smoke-test that a brand-new widget (no `initial`) defaults to Builder mode, i.e. the
  // Builder pane's Data picker is what mounts in the top-left region, not the SQL editor.
  it('defaults a new widget to Builder mode and shows the data picker', () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('[]', { status: 200 }));
    const { getByLabelText } = render(<WidgetEditorDialog open initial={undefined} dashboardFilters={[]} onClose={() => {}} onSave={() => {}} />);
    expect(getByLabelText('Data')).toBeInTheDocument();
  });

  // The `_from`/`_to` naming of a date-range filter exists only inside resolveValues, so an
  // author guessing `{{period}}` gets a silent NULL. These chips are the only place the widget
  // editor states the real token names.
  describe('available dashboard filter tokens', () => {
    const period = { id: 'period', label: 'Period', type: 'date-range' as const };

    it('offers both tokens of a date-range filter', () => {
      vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('[]', { status: 200 }));
      render(<WidgetEditorDialog open sqlEnabled initial={sqlWidget} dashboardFilters={[period]} onClose={() => {}} onSave={() => {}} />);
      expect(screen.getByRole('button', { name: /insert \{\{period_from\}\}/i })).toBeInTheDocument();
      expect(screen.getByRole('button', { name: /insert \{\{period_to\}\}/i })).toBeInTheDocument();
    });

    it('inserts a token into the SQL', () => {
      vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('[]', { status: 200 }));
      const { getByLabelText } = render(<WidgetEditorDialog open sqlEnabled initial={sqlWidget} dashboardFilters={[period]} onClose={() => {}} onSave={() => {}} />);
      fireEvent.click(screen.getByRole('button', { name: /insert \{\{period_from\}\}/i }));
      expect((getByLabelText('SQL') as HTMLTextAreaElement).value).toContain('{{period_from}}');
    });

    // A button takes focus on mousedown, which would blur CodeMirror and destroy the caret
    // before the click handler runs, making every insert an append.
    it('does not take focus off the editor', () => {
      vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('[]', { status: 200 }));
      render(<WidgetEditorDialog open sqlEnabled initial={sqlWidget} dashboardFilters={[period]} onClose={() => {}} onSave={() => {}} />);
      const chip = screen.getByRole('button', { name: /insert \{\{period_from\}\}/i });
      const down = new MouseEvent('mousedown', { bubbles: true, cancelable: true });
      chip.dispatchEvent(down);
      expect(down.defaultPrevented).toBe(true);
    });

    // An editor nobody has clicked into reports a caret at offset 0, so trusting it put the
    // token in front of SELECT and broke the query on the very first click.
    it('appends when the editor has never been focused', () => {
      vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('[]', { status: 200 }));
      const { getByLabelText } = render(<WidgetEditorDialog open sqlEnabled initial={sqlWidget} dashboardFilters={[period]} onClose={() => {}} onSave={() => {}} />);
      fireEvent.click(screen.getByRole('button', { name: /insert \{\{period_from\}\}/i }));
      expect((getByLabelText('SQL') as HTMLTextAreaElement).value).toBe('select 42 as value{{period_from}}');
    });

    it('drops a token the SQL already uses', () => {
      vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('[]', { status: 200 }));
      const used: WidgetConfig = { ...sqlWidget, query: { mode: 'sql', sql: 'select 42 as value where d >= {{period_from}}' } };
      render(<WidgetEditorDialog open sqlEnabled initial={used} dashboardFilters={[period]} onClose={() => {}} onSave={() => {}} />);
      expect(screen.queryByRole('button', { name: /insert \{\{period_from\}\}/i })).not.toBeInTheDocument();
      expect(screen.getByRole('button', { name: /insert \{\{period_to\}\}/i })).toBeInTheDocument();
    });

    it('stays out of builder mode, which binds filters through its own picker', () => {
      vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('[]', { status: 200 }));
      render(<WidgetEditorDialog open sqlEnabled initial={undefined} dashboardFilters={[period]} onClose={() => {}} onSave={() => {}} />);
      expect(screen.queryByRole('button', { name: /insert \{\{period_from\}\}/i })).not.toBeInTheDocument();
    });
  });

  describe('Variables sheet', () => {
    const RANGE_SQL = 'select 42 as value where d >= {{period_from}} and d <= {{period_to}}';
    // Opening the sheet mounts a Radix portal. Wait for a control that only exists inside it,
    // so no assertion races the mount. One gate run failed here while single runs passed.
    const openVariables = async () => {
      fireEvent.click(screen.getByLabelText('Variable period'));
      await screen.findByLabelText('Dashboard filter');
    };

    function renderWith(sql: string, variables: Record<string, unknown>, opts: {
      bindings?: Record<string, string>;
      filters?: { id: string; label: string; type: 'text' | 'number' | 'date' | 'date-range' }[];
    } = {}) {
      vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('[]', { status: 200 }));
      const widget = {
        ...sqlWidget,
        query: { mode: 'sql', sql, variables, variableBindings: opts.bindings ?? {} },
      } as unknown as WidgetConfig;
      render(<WidgetEditorDialog open sqlEnabled initial={widget} dashboardFilters={opts.filters ?? []} onClose={() => {}} onSave={() => {}} />);
    }

    const periodRange = { period: { type: 'date-range', label: 'Period' } };

    // The sheet used to head this variable `{{period}}`, which is the one token that cannot
    // resolve. It names the variable, not what you write in SQL.
    it('heads a date-range variable with both real tokens', async () => {
      renderWith(RANGE_SQL, periodRange);
      await openVariables();
      // Scoped to the sheet: the toolbar chip carries the same two tokens now.
      const sheet = screen.getAllByRole('dialog').pop() as HTMLElement;
      expect(within(sheet).getByText('{{period_from}}')).toBeInTheDocument();
      expect(within(sheet).getByText('{{period_to}}')).toBeInTheDocument();
    });

    it('warns when the bound filter is a different type', async () => {
      renderWith(RANGE_SQL, periodRange, {
        bindings: { period: 'test' },
        filters: [{ id: 'test', label: 'Test', type: 'text' }],
      });
      await openVariables();
      expect(screen.getByText(/type mismatch/i)).toBeInTheDocument();
    });

    it('stays quiet when the bound filter matches', async () => {
      renderWith(RANGE_SQL, periodRange, {
        bindings: { period: 'period' },
        filters: [{ id: 'period', label: 'Period', type: 'date-range' }],
      });
      await openVariables();
      expect(screen.queryByText(/type mismatch/i)).not.toBeInTheDocument();
    });

    it('warns when a date-range variable is written as a bare token', async () => {
      renderWith('select 42 as value where d >= {{period}}', periodRange);
      await openVariables();
      expect(screen.getByText(/only to its .*_from.* and .*_to/i)).toBeInTheDocument();
    });

    // `{{period}}` is not a string that appears in anyone's SQL. The chip used to print it
    // anyway, which is the one guess that silently resolves to NULL.
    it('labels a date-range chip with both real tokens', () => {
      renderWith(RANGE_SQL, periodRange);
      const chip = screen.getByLabelText('Variable period');
      expect(chip).toHaveTextContent('{{period_from}}');
      expect(chip).toHaveTextContent('{{period_to}}');
      expect(chip.textContent).not.toContain('{{period}}');
    });

    it('leaves a scalar chip as the single token it really is', () => {
      renderWith('select 42 as value where panel = {{test}}', { test: { type: 'text', label: 'Test' } });
      const chip = screen.getByLabelText('Variable test');
      expect(chip).toHaveTextContent('{{test}}');
    });

    // A dashboard filter can be deleted while a widget is still bound to it. The picker then
    // held a value with no matching item and rendered blank, hiding the breakage entirely.
    describe('a binding whose filter was deleted', () => {
      const dangling = {
        bindings: { period: 'gone' },
        filters: [{ id: 'test', label: 'Test', type: 'text' as const }],
      };

      it('names the missing filter in the picker instead of going blank', async () => {
        renderWith(RANGE_SQL, periodRange, dangling);
        await openVariables();
        expect(screen.getByLabelText('Dashboard filter')).toHaveTextContent(/missing filter \(gone\)/i);
      });

      it('says what is wrong', async () => {
        renderWith(RANGE_SQL, periodRange, dangling);
        await openVariables();
        expect(screen.getByText(/no longer exists/i)).toBeInTheDocument();
      });

      it('marks the variable in the toolbar chip row', () => {
        renderWith(RANGE_SQL, periodRange, dangling);
        expect(screen.getByTitle(/will not resolve/i)).toBeInTheDocument();
      });

      it('leaves a healthy binding unmarked', () => {
        renderWith(RANGE_SQL, periodRange, {
          bindings: { period: 'period' },
          filters: [{ id: 'period', label: 'Period', type: 'date-range' as const }],
        });
        expect(screen.queryByTitle(/will not resolve/i)).not.toBeInTheDocument();
      });
    });

    // The toolbar chip row is visible without opening the sheet, so a variable that cannot
    // resolve has to be marked there too.
    it('marks a broken variable in the toolbar chip row', () => {
      renderWith('select 42 as value where d >= {{period}}', periodRange);
      expect(screen.getByTitle(/will not resolve/i)).toBeInTheDocument();
    });

    it('marks a mismatched binding in the toolbar chip row', () => {
      renderWith(RANGE_SQL, periodRange, {
        bindings: { period: 'test' },
        filters: [{ id: 'test', label: 'Test', type: 'text' }],
      });
      expect(screen.getByTitle(/will not resolve/i)).toBeInTheDocument();
    });

    it('leaves a healthy variable unmarked', () => {
      renderWith(RANGE_SQL, periodRange);
      expect(screen.queryByTitle(/will not resolve/i)).not.toBeInTheDocument();
    });

    it('stays quiet on a one-sided range', async () => {
      renderWith('select 42 as value where d >= {{period_from}}', periodRange);
      await openVariables();
      expect(screen.queryByText(/only to its .*_from.* and .*_to/i)).not.toBeInTheDocument();
    });
  });

  it('makes the SQL field read-only when sqlEnabled is false', () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('[]', { status: 200 }));
    const { getByLabelText } = render(
      <WidgetEditorDialog open sqlEnabled={false} initial={sqlWidget} dashboardFilters={[]} onClose={() => {}} onSave={() => {}} />,
    );
    expect((getByLabelText('SQL') as HTMLTextAreaElement).readOnly).toBe(true);
  });

  it('keeps the SQL field editable when sqlEnabled is true', () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('[]', { status: 200 }));
    const { getByLabelText } = render(
      <WidgetEditorDialog open sqlEnabled initial={sqlWidget} dashboardFilters={[]} onClose={() => {}} onSave={() => {}} />,
    );
    expect((getByLabelText('SQL') as HTMLTextAreaElement).readOnly).toBe(false);
  });

  it('previews via the stored template + values (vetted path) when sqlEnabled is false', async () => {
    const calls: any[] = [];
    const result = { columns: [{ key: 'value' }], rows: [{ value: 42 }], chart: { type: 'stat', value: '42', label: 'K' }, meta: { generatedAt: 'now', rowCount: 1 } };
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (url: any, init?: any) => {
      if (String(url).includes('/api/dashboards/query')) {
        calls.push(JSON.parse(init.body));
        return new Response(JSON.stringify(result), { status: 200 });
      }
      return new Response('[]', { status: 200 });
    });
    render(<WidgetEditorDialog open sqlEnabled={false} initial={sqlWidget} dashboardFilters={[]} onClose={() => {}} onSave={() => {}} />);
    await waitFor(() => expect(calls.length).toBeGreaterThan(0));
    // Preview sends the STORED template verbatim (byte-identical to the persisted widget) plus a
    // `values` map — never client-substituted SQL — so the server can vet it with the flag off.
    expect(calls[0].sql).toBe('select 42 as value');
    expect(calls[0]).toHaveProperty('values');
  });

  // The server fills the template once, for its own engine. The preview sends what a live widget
  // sends: the template with its tokens, plus the values.
  it('previews the template with its tokens plus the test values when sqlEnabled is true', async () => {
    const calls: any[] = [];
    const result = { columns: [{ key: 'value' }], rows: [{ value: 42 }], chart: { type: 'stat', value: '42', label: 'K' }, meta: { generatedAt: 'now', rowCount: 1 } };
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (url: any, init?: any) => {
      if (String(url).includes('/api/dashboards/query')) {
        calls.push(JSON.parse(init.body));
        return new Response(JSON.stringify(result), { status: 200 });
      }
      return new Response('[]', { status: 200 });
    });
    const sql = 'select 42 as value [[ where panel = {{test}} ]]';
    const widget = {
      ...sqlWidget,
      query: { mode: 'sql', sql, variables: { test: { type: 'text', label: 'Test' } }, variableBindings: {} },
    } as unknown as WidgetConfig;
    render(<WidgetEditorDialog open sqlEnabled initial={widget} dashboardFilters={[]} onClose={() => {}} onSave={() => {}} />);
    await waitFor(() => expect(calls.length).toBe(1));
    expect(calls[0].sql).toBe(sql);
    expect(calls[0].values).toEqual({});

    // A test value that holds token text reaches the server as a value, not as SQL.
    fireEvent.click(screen.getByLabelText('Variable test'));
    await screen.findByLabelText('Dashboard filter');
    fireEvent.change(screen.getByLabelText('Test value'), { target: { value: '{{word}} [[x]]' } });
    // The open Variables sheet hides the editor from the accessibility tree; the button is there.
    fireEvent.click(screen.getByRole('button', { name: 'Run query', hidden: true }));
    await waitFor(() => expect(calls.length).toBe(2));
    expect(calls[1].sql).toBe(sql);
    expect(calls[1].values).toEqual({ test: '{{word}} [[x]]' });
  });

  // With the flag on, the preview runs what the author is writing, not the saved widget.
  it('previews the edited, unsaved SQL when sqlEnabled is true', async () => {
    const calls: any[] = [];
    const result = { columns: [{ key: 'value' }], rows: [{ value: 7 }], chart: { type: 'stat', value: '7', label: 'K' }, meta: { generatedAt: 'now', rowCount: 1 } };
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (url: any, init?: any) => {
      if (String(url).includes('/api/dashboards/query')) {
        calls.push(JSON.parse(init.body));
        return new Response(JSON.stringify(result), { status: 200 });
      }
      return new Response('[]', { status: 200 });
    });
    const { getByLabelText } = render(<WidgetEditorDialog open sqlEnabled initial={sqlWidget} dashboardFilters={[]} onClose={() => {}} onSave={() => {}} />);
    await waitFor(() => expect(calls.length).toBe(1));
    expect(calls[0].sql).toBe('select 42 as value');
    fireEvent.change(getByLabelText('SQL'), { target: { value: 'select 7 as value' } });
    fireEvent.click(screen.getByRole('button', { name: 'Run query' }));
    await waitFor(() => expect(calls.length).toBe(2));
    expect(calls[1].sql).toBe('select 7 as value');
  });

  // SQL -> Builder import guard: unrecognizable SQL (a UNION here) must not silently drop into
  // the builder pane with a wrong/partial query — the toggle disables and the refusal reason
  // (from @openldr/dashboards' recognizeSql) is shown inline so the test can assert it without
  // depending on the sonner toast portal being present in the jsdom tree.
  it('disables the Builder toggle for unrecognizable SQL and shows a reason', () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('[]', { status: 200 }));
    const initial = {
      id: 'w1', type: 'kpi', title: 't', refreshIntervalSec: 0, visual: {},
      query: { mode: 'sql', sql: 'SELECT a, b FROM lab_requests UNION SELECT c, d FROM specimens' },
    } as const;
    render(<WidgetEditorDialog open initial={initial as any} onClose={() => {}} onSave={() => {}} />);
    const builderBtn = screen.getByRole('button', { name: 'Builder' });
    fireEvent.click(builderBtn);
    expect(screen.getByRole('button', { name: 'Builder' })).toBeDisabled();
    // The refusal reason is rendered as an inline `role="alert"` element next to the toggle (not
    // only fired as a sonner toast, whose portal may not be present in the jsdom tree). Scoped to
    // `role="alert"` rather than a plain text query, since the SQL itself (rendered by CodeMirror
    // in the editor pane) also literally contains the word "UNION".
    expect(screen.getByRole('alert')).toHaveTextContent(/UNION/i);
  });

  // SQL -> Builder import guard: recognizable SQL imports into the builder query and switches
  // panes. The recognizer's field-level correctness is already covered by recognize-sql.test.ts's
  // corpus test; here we only assert the Builder pane (a shadcn Select whose .value jsdom can't
  // read) actually mounted and the toggle stayed enabled.
  it('imports recognizable SQL into the builder', () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('[]', { status: 200 }));
    const initial = {
      id: 'w2', type: 'bar-chart', title: 't', refreshIntervalSec: 0, visual: {},
      query: { mode: 'sql', sql: 'SELECT status AS label, COUNT(*) AS value FROM lab_requests GROUP BY status' },
    } as const;
    render(<WidgetEditorDialog open initial={initial as any} onClose={() => {}} onSave={() => {}} />);
    fireEvent.click(screen.getByRole('button', { name: 'Builder' }));
    expect(screen.getByLabelText('Data')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Builder' })).not.toBeDisabled();
  });

  it('runs the builder query (not the SQL placeholder) when Play is clicked in builder mode', async () => {
    const calls: any[] = [];
    const result = { columns: [{ key: 'value' }], rows: [{ value: 0 }], chart: { type: 'stat', value: '0', label: '' }, meta: { generatedAt: 'now', rowCount: 1 } };
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (url: any, init?: any) => {
      if (String(url).includes('/api/dashboards/query')) {
        calls.push(JSON.parse(init.body));
        return new Response(JSON.stringify(result), { status: 200 });
      }
      return new Response('[]', { status: 200 });
    });
    render(<WidgetEditorDialog open initial={undefined} dashboardFilters={[]} onClose={() => {}} onSave={() => {}} />);
    // The builder auto-preview fires a builder-mode query on mount; wait for it, then clear.
    await waitFor(() => expect(calls.length).toBeGreaterThan(0));
    calls.length = 0;
    fireEvent.click(screen.getByRole('button', { name: 'Run query' }));
    await waitFor(() => expect(calls.length).toBeGreaterThan(0));
    // Play must run the BUILDER query, not the `select 1 as value` placeholder.
    expect(calls.at(-1).mode).toBe('builder');
    expect(calls.at(-1)).not.toHaveProperty('sql');
  });

  // NOTE: a dedicated test for the "no measure" empty-panel text (see WidgetEditorDialog.tsx's
  // `builderHasNoMeasure`) is not included here. Rendering a builder query with an absent `metric`
  // (the documented no-measure shape from WidgetQuerySchema) crashes BuilderForm today: its `shown`
  // state seeds from `measuresOf(value).length` (builderForm.model.ts), which is always >= 1 even
  // with no measure (measuresOf falls back to `[value.metric]`, i.e. `[undefined]`) — so the
  // Summarize section mounts MeasuresEditor with `[undefined]`, and MeasuresEditor's
  // aggregateMeasures() throws on `undefined.derived`. That's a pre-existing bug outside this
  // task's scope (WidgetEditorDialog.tsx only); flagged separately rather than fixed/mocked-around
  // here.
});

describe('refresh interval', () => {
  it('saves the interval typed into Refresh every', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('[]', { status: 200 }));
    const onSave = vi.fn();
    render(<WidgetEditorDialog open initial={{ ...sqlWidget, refreshIntervalSec: 60 }} dashboardFilters={[]} onClose={() => {}} onSave={onSave} />);
    const box = screen.getByLabelText('Refresh every (seconds)') as HTMLInputElement;
    expect(box.value).toBe('60');
    fireEvent.change(box, { target: { value: '300' } });
    const trigger = screen.getByLabelText('Editor menu');
    fireEvent.pointerDown(trigger, { button: 0, ctrlKey: false, pointerType: 'mouse' });
    if (!screen.queryByRole('menuitem', { name: 'Save' })) fireEvent.keyDown(trigger, { key: 'Enter' });
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Save' }));
    expect(onSave).toHaveBeenCalledWith(expect.objectContaining({ refreshIntervalSec: 300 }));
  });

  // Y2 (2026-12-11): the Dataset source shows only when the server lists datasets for this person.
  describe('Dataset source', () => {
    const DS = [{ name: 'q_by_priority', columns: [{ name: 'priority', type: 'text' }, { name: 'count', type: 'bigint' }] }];
    const respond = (datasets: unknown[]) => vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes('/api/dashboards/datasets')) return new Response(JSON.stringify(datasets), { status: 200 });
      if (url.includes('/api/dashboards/query')) return new Response(JSON.stringify({ columns: [], rows: [], chart: { type: 'bar', x: 'label', y: 'value' }, meta: { generatedAt: 'now', rowCount: 0 } }), { status: 200 });
      return new Response('[]', { status: 200 });
    });

    it('does not offer Dataset when the server lists none', async () => {
      const f = respond([]);
      render(<WidgetEditorDialog open initial={undefined} dashboardFilters={[]} onClose={() => {}} onSave={() => {}} />);
      await waitFor(() => expect(f.mock.calls.some(([u]) => String(u).includes('/api/dashboards/datasets'))).toBe(true));
      expect(screen.queryByRole('button', { name: 'Dataset' })).toBeNull();
    });

    it('offers Dataset when the server lists datasets', async () => {
      respond(DS);
      render(<WidgetEditorDialog open initial={undefined} dashboardFilters={[]} onClose={() => {}} onSave={() => {}} />);
      expect(await screen.findByRole('button', { name: 'Dataset' })).toBeTruthy();
    });

    it('previews a dataset widget through the widget query with mode dataset', async () => {
      const f = respond(DS);
      const initial: WidgetConfig = { id: 'w9', type: 'bar-chart', title: 'P', refreshIntervalSec: 0, visual: {},
        query: { mode: 'dataset', dataset: 'q_by_priority', label: 'priority', values: ['count'] } };
      render(<WidgetEditorDialog open initial={initial} dashboardFilters={[]} onClose={() => {}} onSave={() => {}} />);
      await waitFor(() => {
        const call = f.mock.calls.find(([u]) => String(u).includes('/api/dashboards/query'));
        expect(call && JSON.parse(String((call[1] as RequestInit).body))).toEqual(initial.query);
      });
    });
  });
});
