import { useTranslation } from 'react-i18next';
import 'react-grid-layout/css/styles.css';
import 'react-resizable/css/styles.css';
import './grid.css';
import { type KeyboardEvent, type MutableRefObject, type Ref, useEffect, useMemo, useRef, useState } from 'react';
import GridLayout, { type Layout } from 'react-grid-layout';
import { useDashboardStore } from './store';
import { DashboardWidget } from './DashboardWidget';
import { Button } from '@/components/ui/button';
import { DropdownMenu, DropdownMenuTrigger, DropdownMenuContent, DropdownMenuItem } from '@/components/ui/dropdown-menu';
import { MoreHorizontal, GripVertical, Pencil, Trash2 } from 'lucide-react';

const GRID_COLUMNS = 12;
const GRID_ARROW_KEYS = 'ArrowUp ArrowDown ArrowLeft ArrowRight';

function handleWidgetId(handle: HTMLElement) {
  return handle.closest<HTMLElement>('[data-dashboard-widget]')?.dataset.dashboardWidget;
}

export function DashboardGrid({ filterValues, onEdit }: { filterValues: Record<string, unknown>; onEdit?: (id: string) => void }) {
  const { t } = useTranslation();
  const { current, editing, dirty, setLayout, removeWidget } = useDashboardStore();
  const containerRef = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  const [resizing, setResizing] = useState<{ i: string; w: number; h: number } | null>(null);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const observer = new ResizeObserver((entries) => {
      for (const entry of entries) setWidth(entry.contentRect.width);
    });
    observer.observe(el);
    setWidth(el.clientWidth);
    return () => observer.disconnect();
  }, []);

  // Below this container width the 12-column grid is unusably cramped (a `w:3` KPI card would be
  // ~80px), so the dashboard reflows to a single stacked column. `width` is 0 until the
  // ResizeObserver reports, at which point it reflects the real content width.
  const isMobile = width > 0 && width < 640;

  // Items are `static` (locked) when not editing so drag/resize handles never appear. On mobile
  // every widget is forced full-width (`w:12`, `x:0`) and stacked in visual order (top-to-bottom,
  // then left-to-right). This stacked layout is display-only — it is never persisted, so the
  // authored desktop layout is preserved.
  const layout = useMemo<Layout[]>(() => {
    const base = current?.layout ?? [];
    if (isMobile) {
      let y = 0;
      return [...base]
        .sort((a, b) => a.y - b.y || a.x - b.x)
        .map((l) => {
          const item = { i: l.i, x: 0, y, w: GRID_COLUMNS, h: l.h, static: true } as Layout;
          y += l.h;
          return item;
        });
    }
    return base.map((l) => ({ ...l, static: !editing }) as Layout);
  }, [current?.layout, editing, isMobile]);

  if (!current) return null;

  const onLayoutChange = (l: Layout[]) => {
    // Never persist the mobile stacked layout — it would overwrite the authored desktop grid.
    if (editing && !isMobile) setLayout(l.map((x) => ({ i: x.i, x: x.x, y: x.y, w: x.w, h: x.h })));
  };

  const moveFromKeyboard = (event: KeyboardEvent<HTMLButtonElement>, widgetId: string) => {
    const columnChange = Number(event.key === 'ArrowRight') - Number(event.key === 'ArrowLeft');
    const rowChange = Number(event.key === 'ArrowDown') - Number(event.key === 'ArrowUp');
    if ((!columnChange && !rowChange) || event.altKey || event.ctrlKey || event.metaKey) return;
    const item = current.layout.find((entry) => entry.i === widgetId);
    if (!item || !editing || isMobile) return;
    event.preventDefault();
    event.stopPropagation();
    const x = Math.max(0, Math.min(GRID_COLUMNS - item.w, item.x + columnChange));
    const y = Math.max(0, item.y + rowChange);
    if (x === item.x && y === item.y) return;
    setLayout(current.layout.map((entry) => entry.i === item.i ? { ...entry, x, y } : entry));
  };

  const resizeFromKeyboard = (event: KeyboardEvent<HTMLButtonElement>) => {
    const widthChange = Number(event.key === 'ArrowRight') - Number(event.key === 'ArrowLeft');
    const heightChange = Number(event.key === 'ArrowDown') - Number(event.key === 'ArrowUp');
    if ((!widthChange && !heightChange) || event.altKey || event.ctrlKey || event.metaKey) return;
    const widgetId = handleWidgetId(event.currentTarget);
    const item = current.layout.find((entry) => entry.i === widgetId);
    if (!item || !editing || isMobile) return;
    event.preventDefault();
    event.stopPropagation();
    const w = Math.max(1, Math.min(GRID_COLUMNS - item.x, item.w + widthChange));
    const h = Math.max(1, item.h + heightChange);
    if (w === item.w && h === item.h) return;
    setLayout(current.layout.map((entry) => entry.i === item.i ? { ...entry, w, h } : entry));
  };

  return (
    <div ref={containerRef} className="dash-grid w-full">
      <GridLayout
        className="layout"
        layout={layout}
        cols={GRID_COLUMNS}
        rowHeight={80}
        width={width || 1200}
        isDraggable={editing && !isMobile}
        isResizable={editing && !isMobile}
        resizeHandle={(axis, ref) => (
          <button
            type="button"
            ref={(handle) => {
              const pointerRef = ref as Ref<HTMLElement>;
              if (typeof pointerRef === 'function') pointerRef(handle);
              else if (pointerRef) (pointerRef as MutableRefObject<HTMLElement | null>).current = handle;
              if (!handle) return;
              const widget = current.widgets.find((entry) => entry.id === handleWidgetId(handle));
              if (widget) handle.setAttribute('aria-label', t('dashboard.ui.resizeWidget', { title: widget.title }));
            }}
            className={`react-resizable-handle react-resizable-handle-${axis} no-drag`}
            aria-keyshortcuts={GRID_ARROW_KEYS}
            onKeyDown={resizeFromKeyboard}
          />
        )}
        draggableHandle=".drag-handle"
        draggableCancel=".no-drag"
        compactType="vertical"
        margin={[16, 16]}
        onLayoutChange={onLayoutChange}
        onResize={(_l, _old, item) => setResizing({ i: item.i, w: item.w, h: item.h })}
        onResizeStop={() => setResizing(null)}
      >
          {current.widgets.map((w) => (
            <div
              key={w.id}
              data-dashboard-widget={w.id}
              role={editing && !isMobile ? 'group' : undefined}
              aria-label={editing && !isMobile ? w.title : undefined}
              className={`relative flex flex-col rounded-lg border border-border bg-card ${editing ? 'drag-handle cursor-move' : ''}`}
            >
              <div className="flex items-center justify-between px-2 py-1 text-sm">
                <span className="flex items-center gap-1 font-medium">
                  {editing && !isMobile && (
                    <Button
                      type="button"
                      size="icon"
                      variant="ghost"
                      className="h-7 w-7 cursor-move"
                      aria-label={t('dashboard.ui.moveWidget', { title: w.title })}
                      aria-keyshortcuts={GRID_ARROW_KEYS}
                      onKeyDown={(event) => moveFromKeyboard(event, w.id)}
                    >
                      <GripVertical className="h-4 w-4" aria-hidden="true" />
                    </Button>
                  )}
                  {w.title}
                </span>
                {editing && (
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <Button size="icon" variant="ghost" aria-label={t('dashboard.ui.widgetMenu')} className="no-drag h-7 w-7">
                        <MoreHorizontal className="h-4 w-4" />
                      </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end">
                      <DropdownMenuItem onSelect={() => onEdit?.(w.id)}>
                        <Pencil className="mr-2 h-4 w-4" />
                        {t('common.edit')}
                      </DropdownMenuItem>
                      <DropdownMenuItem className="text-destructive focus:text-destructive" onSelect={() => removeWidget(w.id)}>
                        <Trash2 className="mr-2 h-4 w-4" />
                        {t('common.delete')}
                      </DropdownMenuItem>
                    </DropdownMenuContent>
                  </DropdownMenu>
                )}
              </div>
              <div className={`min-h-0 flex-1 overflow-hidden rounded-b-lg ${editing ? 'pointer-events-none select-none' : ''}`}>
                <DashboardWidget config={w} filterValues={filterValues} savedDashboardId={dirty ? undefined : current.id} />
              </div>
              {resizing?.i === w.id && (
                <div className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center">
                  <span className="rounded border border-border bg-background/90 px-2 py-1 font-mono text-sm text-foreground">
                    {resizing.w} × {resizing.h}
                  </span>
                </div>
              )}
            </div>
          ))}
      </GridLayout>
    </div>
  );
}
