import { useEffect, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { Frame, PanelLeftOpen } from 'lucide-react';
import { AppShell } from '@/shell/AppShell';
import { isNarrowViewport, useIsNarrowViewport } from '@/lib/viewport';
import { cn } from '@/lib/cn';
import { Button } from '@/components/ui/button';
import { AlertDialog, AlertDialogContent, AlertDialogHeader, AlertDialogTitle, AlertDialogDescription, AlertDialogFooter, AlertDialogCancel, AlertDialogAction } from '@/components/ui/alert-dialog';
import { EmptyState } from '@/components/ui/empty-state';
import { useTemplateHistory } from '../forms-builder/useTemplateHistory';
import { TemplatesExplorer } from './TemplatesExplorer';
import { CanvasHeader } from './CanvasHeader';
import { PageCanvas } from './PageCanvas';
import { InspectorTabs } from './InspectorTabs';
import { PreviewReportDesignDialog } from './PreviewReportDesignDialog';
import { NewReportSheet } from '../reports/NewReportSheet';
import { createReportDesign, deleteReportDesign, downloadReportDesignPdf, fetchLabIdentity, getReportDesign, listReportDesigns, publishReportDesign, updateReportDesign } from '../api';
import { addElement, allElements, duplicateElements, groupElements, moveElementTo, newElement, newElementId, paperSize, patchGroup, removeElements, setI18nText, ungroupElements, updateElement, updateElementRects, updateElements } from './model';
import { clampRectToPage } from './geometry';
import { exportDesignToExcel } from './exportExcel';
import { PageStrip } from './PageStrip';
import { VersionsDrawer } from './VersionsDrawer';
import { fetchResolvedTables, designPageCounts } from './pageCounts';
import type { DesignElement, ElementKind, Rect, ReportDesign, ReportTemplate, ResolvedTable } from './types';

const ZOOMS = [0.5, 0.75, 1, 1.25];
const AUTOSAVE_MS = 1200;

/** Autosave / dirty-state of the open design shown in the header. */
export type SaveStatus = 'saved' | 'unsaved' | 'saving' | 'error';

/** Replace `d` in the list (matched by id) or prepend it if new. */
function upsert(list: ReportDesign[], d: ReportDesign): ReportDesign[] {
  return list.some((x) => x.id === d.id) ? list.map((x) => (x.id === d.id ? d : x)) : [d, ...list];
}

/**
 * Stable serialization for dirty-detection: excludes the server-managed `createdAt`/`updatedAt`
 * so a save that returns a fresh `updatedAt` doesn't read back as dirty.
 */
function stableJson(d: ReportDesign): string {
  // Relies on both compared sides being built from the same object shape (so key insertion order
  // matches); not a canonical/sorted serializer.
  return JSON.stringify({ ...d, createdAt: undefined, updatedAt: undefined });
}

export function ReportDesignerPage(): JSX.Element {
  const { t } = useTranslation();
  // Lab identity for `{{lab.*}}` on the canvas — fetched once so the letterhead is VISIBLE while
  // it is being positioned. Best-effort: a failure just leaves the tokens resolving to empty, which
  // is the same as an install that has not configured an identity.
  const [labIdentity, setLabIdentity] = useState<Record<string, string>>({});
  useEffect(() => {
    let cancelled = false;
    void fetchLabIdentity()
      .then((r) => {
        if (cancelled) return;
        const bare: Record<string, string> = {};
        for (const [k, v] of Object.entries(r.values)) if (v) bare[k.replace(/^lab\./, '')] = v;
        setLabIdentity(bare);
      })
      .catch(() => { /* letterhead simply stays blank on the canvas */ });
    return () => { cancelled = true; };
  }, []);
  const { id: routeId } = useParams();
  const navigate = useNavigate();
  const [templates, setTemplates] = useState<ReportDesign[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [zoom, setZoom] = useState(0.75);
  // The report designer is a 3-pane layout (explorer + canvas + inspector). Below `lg` (1024px)
  // there isn't room for all three, so the explorer starts collapsed to a rail and the canvas gets
  // the width; at lg+ it opens expanded as before.
  const [collapsed, setCollapsed] = useState(
    () => isNarrowViewport(1023),
  );
  // Also collapse when the viewport narrows below lg later (rotation, resize). Only on the change,
  // so the user can still expand it. Widening leaves it as the user set it.
  const narrow = useIsNarrowViewport(1023);
  useEffect(() => { if (narrow) setCollapsed(true); }, [narrow]);
  // The banner shows load failures only, one state per load, so one load never clears the other's.
  const [listError, setListError] = useState<string>();
  const [designError, setDesignError] = useState<string>();
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);
  const [previewOpen, setPreviewOpen] = useState(false);
  // On phones the inspector is an off-canvas drawer (no room for a static column). It auto-opens
  // when an element is selected so its properties are reachable, and can be toggled from the header.
  const [inspectorOpen, setInspectorOpen] = useState(false);
  const [publishOpen, setPublishOpen] = useState(false);
  const [versionsOpen, setVersionsOpen] = useState(false);
  // The language the Properties tab is authoring, '' for the design's own text. Held here rather
  // than in the tab so Preview and Download render the same language the inspector is editing.
  const [lang, setLang] = useState('');
  // Ids of unsaved (transient) designs created via "New template" — Save creates them server-side.
  const [transientIds, setTransientIds] = useState<Set<string>>(() => new Set());
  // Autosave / dirty-state indicator for the open design.
  const [saveStatus, setSaveStatus] = useState<SaveStatus>('saved');
  // stableJson of the last-persisted state of the OPEN design; compared against the working design to detect edits.
  const savedJsonRef = useRef<string>('');
  // Mirror of `selectedId` readable inside async callbacks — lets a late-resolving autosave tell whether
  // the design it saved is still the open one before it touches the shared savedJsonRef / status.
  const selectedIdRef = useRef<string | null>(null);
  // The last id loaded from / persisted to the API — guards the :id effect from re-loading over local edits.
  const loadedIdRef = useRef<string | null>(null);
  // In-app element clipboard for Ctrl+C / Ctrl+V. Deliberately NOT the OS clipboard: elements are
  // design JSON, and putting them there would clobber whatever the operator actually copied.
  const clipboardRef = useRef<DesignElement[]>([]);
  // Page-strip snapshot: bound rows loaded on demand, and the design JSON they were computed for.
  const [resolvedData, setResolvedData] = useState<Map<string, ResolvedTable> | null>(null);
  const [countsLoading, setCountsLoading] = useState(false);
  // View-only: fill bound elements with the strip's snapshot. Never persisted, never rendered
  // into the PDF, and reset with the design because the snapshot resets with it.
  const [showData, setShowData] = useState(false);
  const countsJsonRef = useRef<string>('');

  const template = templates.find((tpl) => tpl.id === selectedId) ?? null;

  // A different design means a different snapshot; drop the old one rather than show its counts.
  useEffect(() => { setResolvedData(null); countsJsonRef.current = ''; setShowData(false); }, [selectedId]);

  const loadPages = async () => {
    if (!template) return;
    setCountsLoading(true);
    const snapshotJson = stableJson(template);
    try {
      const resolved = await fetchResolvedTables(template);
      // A late resolve for a design that is no longer open must not clobber the new one's strip.
      if (selectedIdRef.current !== template.id) return;
      countsJsonRef.current = snapshotJson;
      setResolvedData(resolved);
    } catch (e) {
      fail(e);
    } finally {
      setCountsLoading(false);
    }
  };

  // An action's failure is a toast. The banner below is kept for a list or design that could not load.
  const fail = (e: unknown) => {
    toast.error(e instanceof Error ? e.message : String(e));
  };

  // Load the design list on mount.
  useEffect(() => {
    listReportDesigns().then(setTemplates).catch((e) => setListError(e instanceof Error ? e.message : String(e)));
  }, []);

  // Load the design named in the URL when it isn't already the open one.
  useEffect(() => {
    if (!routeId || loadedIdRef.current === routeId) return;
    let cancelled = false;
    void getReportDesign(routeId)
      .then((d) => {
        if (cancelled) return;
        // A design that loads clears an earlier design-load failure, not a list failure.
        setDesignError(undefined);
        loadedIdRef.current = d.id;
        setTemplates((ts) => upsert(ts, d));
        setSelectedId(d.id);
        setSelectedIds([]);
        setEditingId(null);
      })
      .catch((e) => { if (!cancelled) setDesignError(e instanceof Error ? e.message : String(e)); });
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [routeId]);

  // Undo/redo history, scoped to the open template (reset whenever the selection changes).
  const history = useTemplateHistory<ReportTemplate>(() => template ?? templates[0]);
  useEffect(() => { if (template) history.reset(template); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [selectedId]);

  // Keep the id-mirror ref in step with the open design so async callbacks can guard on it.
  useEffect(() => { selectedIdRef.current = selectedId; }, [selectedId]);

  // A freshly-opened/selected design starts clean: snapshot its serialization as the last-saved baseline
  // so subsequent edits (below) are what read as dirty. A transient (never-persisted) design shows "Unsaved".
  useEffect(() => {
    if (!template) return;
    savedJsonRef.current = stableJson(template);
    setSaveStatus(transientIds.has(template.id) ? 'unsaved' : 'saved');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedId]);

  // Autosave: debounce edits to the open PERSISTED design, then PUT them. Transient designs are never
  // auto-saved (would create junk rows) — they show "Unsaved" until an explicit Save creates them.
  const dirtyJson = template ? stableJson(template) : null;
  useEffect(() => {
    if (!template || dirtyJson === null) return;
    const isTransient = transientIds.has(template.id);
    if (dirtyJson === savedJsonRef.current) { setSaveStatus(isTransient ? 'unsaved' : 'saved'); return; }
    // The working design differs from the last-saved snapshot → dirty.
    if (isTransient) { setSaveStatus('unsaved'); return; }
    setSaveStatus('unsaved');
    const design = template;
    const savingId = design.id;
    const timer = setTimeout(() => {
      setSaveStatus('saving');
      void updateReportDesign(design.id, design)
        .then((saved) => {
          const persisted = saved ?? design;
          // Always keep the list current — the design may no longer be open, but its saved form is still valid.
          setTemplates((ts) => upsert(ts, persisted));
          // Only touch the shared dirty-baseline / status when this design is STILL the open one; otherwise a
          // late resolution would corrupt the now-open design's baseline and falsely flip it to "Saved".
          if (selectedIdRef.current === savingId) {
            savedJsonRef.current = stableJson(persisted);
            setSaveStatus('saved');
          }
        })
        .catch((e) => {
          if (selectedIdRef.current === savingId) setSaveStatus('error');
          toast.error(e instanceof Error ? e.message : String(e));
        });
    }, AUTOSAVE_MS);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dirtyJson, selectedId]);

  // Fire-and-forget: persist the open design's pending edits immediately (no debounce) before leaving it,
  // so switching designs never drops the last edit sitting in the autosave window. Transient designs are
  // skipped — they need an explicit Save. Navigation is not blocked on the response.
  //
  // Deliberately does NOT touch `savedJsonRef` or `saveStatus`: the debounce timer for the leaving design is
  // cancelled by this effect's cleanup on switch, and after the switch those shared refs belong to whatever
  // design is now open — writing them here would corrupt the new design's baseline. Failures are surfaced.
  const flushOpen = () => {
    if (!template || transientIds.has(template.id)) return;
    if (stableJson(template) === savedJsonRef.current) return; // clean — nothing pending
    const design = template;
    void updateReportDesign(design.id, design)
      .then((saved) => setTemplates((ts) => upsert(ts, saved ?? design)))
      .catch((e) => toast.error(e instanceof Error ? e.message : String(e)));
  };

  const patchTemplate = (next: ReportTemplate) =>
    setTemplates((ts) => ts.map((tpl) => (tpl.id === next.id ? next : tpl)));
  // `updateTemplate` coalesces bursty edits (e.g. typing a name); `pushTemplate` records a discrete step.
  const updateTemplate = (next: ReportTemplate) => { history.recordEdit(); patchTemplate(next); };
  const pushTemplate = (next: ReportTemplate) => { history.pushHistory(); patchTemplate(next); };
  const applyHistory = (next: ReportTemplate | null) => { if (next) patchTemplate(next); };
  const undo = () => applyHistory(history.undo());
  const redo = () => applyHistory(history.redo());

  const commitRects = (rects: Map<string, Rect>) => { if (template) pushTemplate(updateElementRects(template, rects)); };
  // Locked elements refuse mutation but not selection, so both delete and nudge act on the
  // unlocked subset of the selection rather than refusing the whole gesture.
  const unlockedSelected = () =>
    template ? allElements(template).filter((el) => selectedIds.includes(el.id) && !el.locked).map((el) => el.id) : [];
  const deleteSelected = () => {
    if (!template) return;
    const ids = unlockedSelected();
    if (ids.length === 0) return;
    pushTemplate(removeElements(template, new Set(ids)));
    setSelectedIds(selectedIds.filter((id) => !ids.includes(id)));
  };
  const nudge = (dx: number, dy: number) => {
    if (!template) return;
    const ids = unlockedSelected();
    if (ids.length === 0) return;
    const size = paperSize(template.paper, template.orientation);
    const rects = new Map<string, Rect>();
    for (const el of allElements(template)) if (ids.includes(el.id)) rects.set(el.id, clampRectToPage({ ...el.rect, x: el.rect.x + dx, y: el.rect.y + dy }, size));
    updateTemplate(updateElementRects(template, rects)); // coalesced
  };

  /**
   * Apply a published snapshot to the WORKING copy.
   *
   * ⛔ An ordinary edit, not a server write. `pushTemplate` makes it one undo step, autosave
   * persists it through PUT like any other change, and every write gate the server runs
   * (`findUnsortedHeaderRows`, `findTransposedTotals`, `findInvalidImageSources`) still applies.
   * A dedicated restore endpoint would be the one write path in the app that skips them.
   *
   * ⛔ The restored copy keeps the OPEN design's id and its own `status: 'draft'`: restoring is not
   * publishing. The operator can preview it, undo it, or publish it deliberately — which is what
   * makes trying a restore safe.
   */
  const restoreVersion = (snapshot: ReportTemplate, version: number) => {
    if (!template) return;
    pushTemplate({ ...snapshot, id: template.id, status: 'draft', createdAt: template.createdAt, updatedAt: template.updatedAt });
    setSelectedIds([]);
    toast.success(t('reportDesigner.restoredVersion', { n: version }));
  };

  /** Group the current selection. Two or more elements only — one element is not a group. */
  const groupSelected = () => {
    if (!template || selectedIds.length < 2) return;
    const { template: next, groupId } = groupElements(template, selectedIds, t('reportDesigner.newGroupName'));
    if (!groupId) return;
    pushTemplate(next);
  };

  const duplicateSelected = () => {
    if (!template || selectedIds.length === 0) return;
    const { template: next, newIds } = duplicateElements(template, selectedIds);
    if (newIds.length === 0) return;
    pushTemplate(next); // one discrete undo step
    setSelectedIds(newIds);
  };
  const copySelected = () => {
    if (!template || selectedIds.length === 0) return;
    clipboardRef.current = allElements(template)
      .filter((el) => selectedIds.includes(el.id))
      .map((el) => JSON.parse(JSON.stringify(el)) as DesignElement);
  };
  const pasteClipboard = () => {
    if (!template || clipboardRef.current.length === 0) return;
    // Paste re-materialises the copies onto page 0 of the OPEN design with fresh ids and the same
    // clamped offset a duplicate gets. Cross-page paste waits for active-page tracking (a known
    // deferred gap; Insert has the same limit). `locked` is stripped the same way duplicate does it.
    const size = paperSize(template.paper, template.orientation);
    const clones = clipboardRef.current.map((el) => {
      const { locked: _drop, ...rest } = el;
      return {
        ...rest, id: newElementId(),
        rect: {
          ...el.rect,
          x: Math.max(0, Math.min(el.rect.x + 12, size.w - el.rect.w)),
          y: Math.max(0, Math.min(el.rect.y + 12, size.h - el.rect.h)),
        },
      };
    });
    const next = { ...template, pages: template.pages.map((p, i) => (i === 0 ? { ...p, elements: [...p.elements, ...clones] } : p)) };
    pushTemplate(next);
    setSelectedIds(clones.map((c) => c.id));
  };

  const patchElement = (id: string, patch: Partial<import('./types').DesignElement>, opts?: { discrete?: boolean }) => {
    if (!template) return;
    const next = updateElement(template, id, patch);
    if (opts?.discrete) pushTemplate(next); else updateTemplate(next);
  };
  const patchPage = (patch: Partial<ReportTemplate>, opts?: { discrete?: boolean }) => {
    if (!template) return;
    const next = { ...template, ...patch };
    if (opts?.discrete) pushTemplate(next); else updateTemplate(next);
  };
  const patchElements = (ids: string[], patch: Partial<import('./types').DesignElement>, opts?: { discrete?: boolean }) => {
    if (!template) return;
    const next = updateElements(template, ids, patch);
    if (opts?.discrete) pushTemplate(next); else updateTemplate(next);
  };
  const patchParameters = (parameters: import('./types').TemplateParam[]) => {
    if (!template) return;
    pushTemplate({ ...template, parameters }); // discrete step — param edits are deliberate
  };

  const startEdit = (id: string) => { setSelectedIds([id]); setEditingId(id); };
  const editChange = (id: string, text: string) => { if (template) updateTemplate(updateElement(template, id, { text })); };
  const endEdit = () => setEditingId(null);

  const zoomStep = (dir: 1 | -1) => {
    const idx = ZOOMS.indexOf(zoom);
    const base = idx < 0 ? 1 : idx;
    setZoom(ZOOMS[Math.min(ZOOMS.length - 1, Math.max(0, base + dir))]);
  };

  const insert = (kind: ElementKind) => {
    if (!template) return;
    const el = newElement(kind);
    pushTemplate(addElement(template, 0, el));
    setSelectedIds([el.id]);
  };

  // Open a design from the explorer. Normally navigate so the URL drives the `:id` load effect;
  // but if the URL already points at `id` (e.g. after opening a transient without navigating),
  // navigate() is a no-op and the effect never re-runs — so re-select locally instead. The design
  // is always already in `templates` (the list endpoint returns full designs), so no fetch is needed.
  const selectDesign = (id: string) => {
    if (id !== selectedId) flushOpen();
    if (id === routeId) {
      loadedIdRef.current = id;
      setSelectedId(id);
      setSelectedIds([]);
      setEditingId(null);
    } else {
      navigate(`/report-designer/${id}`);
    }
  };

  const newTemplate = () => {
    flushOpen(); // persist any pending edits on the currently-open design before switching away
    const id = `rt-${Date.now()}`;
    const tpl: ReportTemplate = {
      id, name: 'Untitled template', paper: 'A4', orientation: 'portrait', status: 'draft',
      pages: [{ id: `${id}-p1`, elements: [] }], parameters: [],
    };
    // Transient: lives only in local state until Save persists it (no navigation yet).
    setTransientIds((s) => new Set(s).add(id));
    loadedIdRef.current = id;
    setTemplates((ts) => [tpl, ...ts]);
    setSelectedId(id);
    setSelectedIds([]);
    setEditingId(null);
  };

  /** Duplicate the open design. Mirrors `newTemplate`: the copy is TRANSIENT until Save, so
   *  duplicating never silently creates server state and the existing "Unsaved" chip carries the
   *  pending state. Two adjacent menu items with opposite persistence semantics would be its own
   *  false affordance.
   *
   *  Inner element ids are copied verbatim — nothing outside a design references them
   *  (`resolveDesignTables` keys resolved tables by `el.id` within one design), so regenerating
   *  them would add risk and buy nothing. A duplicate of a built-in therefore carries element ids
   *  beginning with the original's id; that is cosmetic. */
  const duplicateTemplate = () => {
    if (!template) return;
    flushOpen(); // persist any pending edits on the source before switching away
    const id = `rt-${Date.now()}`;
    const copy: ReportTemplate = {
      ...structuredClone(template),
      id,
      name: t('reportDesigner.copyOf', { name: template.name }),
      // A copy starts as a draft even when the source is published — same as `newTemplate`. A design
      // reaches labs by being published, and nobody has reviewed this copy yet. The store refuses a
      // client-supplied 'published' on create as well, so this is belt and braces; it also keeps the
      // header from reading Published the moment the copy opens.
      status: 'draft',
    };
    setTransientIds((s) => new Set(s).add(id));
    loadedIdRef.current = id;
    setTemplates((ts) => [copy, ...ts]);
    setSelectedId(id);
    setSelectedIds([]);
    setEditingId(null);
  };

  const onSave = async () => {
    if (!template) return;
    const isNew = transientIds.has(template.id);
    try {
      const saved = isNew ? await createReportDesign(template) : await updateReportDesign(template.id, template);
      setTemplates((ts) => upsert(ts, saved));
      savedJsonRef.current = stableJson(saved ?? template);
      setSaveStatus('saved');
      if (isNew) {
        setTransientIds((s) => { const n = new Set(s); n.delete(template.id); return n; });
        loadedIdRef.current = saved.id;
        setSelectedId(saved.id);
        navigate(`/report-designer/${saved.id}`, { replace: true });
      }
      toast.success(t('reportDesigner.savedToast', { name: saved.name }));
    } catch (e) { fail(e); }
  };

  const onExportPdf = async () => {
    if (!template) return;
    try {
      await downloadReportDesignPdf(template, lang || undefined);
      toast.success(t('reportDesigner.exportedToast', { name: template.name }));
    } catch (e) { fail(e); }
  };

  const onExportExcel = async () => {
    if (!template) return;
    try {
      const n = await exportDesignToExcel(template);
      if (n === 0) { toast.info(t('reportDesigner.nothingToExport')); return; }
      toast.success(t('reportDesigner.exportedExcelToast', { name: template.name }));
    } catch (e) { fail(e); }
  };

  // "Publish as report" needs a persisted design id (the report record links to it by id) —
  // a transient (never-saved) design has no server-side id yet, so ask the user to save first.
  const onPublishAsReport = () => {
    if (!template) return;
    if (transientIds.has(template.id)) { toast.info(t('reportDesigner.saveBeforePublish')); return; }
    setPublishOpen(true);
  };

  // Publishing is the deliberate act that reaches labs — autosave only ever writes a draft.
  const onPublishRevision = async () => {
    if (!template) return;
    if (transientIds.has(template.id)) { toast.info(t('reportDesigner.saveBeforePublish')); return; }
    try {
      flushOpen(); // publish the saved state, not a stale one
      const published = await publishReportDesign(template.id);
      setTemplates((ts) => upsert(ts, published));
      // No version number here on purpose: the publish endpoint returns the DESIGN, not the version
      // it minted. Interpolating a guessed number would be wrong from v2 onward.
      toast.success(t('reportDesigner.publishedToast', { name: published.name }));
    } catch (e) { fail(e); }
  };

  const onDelete = async () => {
    if (!template) return;
    const isNew = transientIds.has(template.id);
    const deletedId = template.id;
    try {
      if (!isNew) await deleteReportDesign(deletedId);
      setTemplates((ts) => ts.filter((x) => x.id !== deletedId));
      setTransientIds((s) => { const n = new Set(s); n.delete(deletedId); return n; });
      savedJsonRef.current = '';
      setSaveStatus('saved');
      loadedIdRef.current = null;
      setSelectedId(null);
      setSelectedIds([]);
      setEditingId(null);
      toast.success(t('reportDesigner.deletedToast'));
      navigate('/report-designer');
    } catch (e) { fail(e); }
  };

  // Keyboard: undo/redo, select-all, Esc clear, Delete/Backspace remove, arrows nudge (Shift = 10px).
  // Ignore while typing in a field.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      if (el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || el.isContentEditable)) return;
      // Bail while a Radix menu handles keys itself (arrow-navigation/Esc) or lives in a [role="menu"].
      if (e.defaultPrevented || (el && el.closest('[role="menu"]'))) return;
      const mod = e.metaKey || e.ctrlKey;
      if (mod && e.key.toLowerCase() === 'z') { e.preventDefault(); if (e.shiftKey) redo(); else undo(); return; }
      if (mod && e.key.toLowerCase() === 'y') { e.preventDefault(); redo(); return; }
      if (mod && e.key.toLowerCase() === 'a') { e.preventDefault(); if (template) setSelectedIds(allElements(template).map((x) => x.id)); return; }
      if (mod && e.key.toLowerCase() === 'd') { e.preventDefault(); duplicateSelected(); return; }
      if (mod && e.key.toLowerCase() === 'c') { copySelected(); return; } // no preventDefault: an OS copy of page text stays possible
      if (mod && e.key.toLowerCase() === 'v') { pasteClipboard(); return; }
      if (e.key === 'Escape') { setSelectedIds([]); return; }
      if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); deleteSelected(); return; }
      const step = e.shiftKey ? 10 : 1;
      if (e.key === 'ArrowLeft') { e.preventDefault(); nudge(-step, 0); }
      else if (e.key === 'ArrowRight') { e.preventDefault(); nudge(step, 0); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); nudge(0, -step); }
      else if (e.key === 'ArrowDown') { e.preventDefault(); nudge(0, step); }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [template, selectedIds]);

  // Reconcile selection after undo/redo/delete: drop ids that no longer exist in the template.
  useEffect(() => {
    if (!template) return;
    const present = new Set(allElements(template).map((e) => e.id));
    setSelectedIds((ids) => { const kept = ids.filter((id) => present.has(id)); return kept.length === ids.length ? ids : kept; });
    setEditingId((id) => (id && !present.has(id) ? null : id));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [template]);

  // Warn on tab close / reload while there are unsaved (or in-flight / failed) autosave changes.
  useEffect(() => {
    if (saveStatus === 'saved') return;
    const onBeforeUnload = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = ''; };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, [saveStatus]);

  // Reveal the inspector whenever an element is selected so its properties are reachable on mobile
  // (where the inspector is a drawer). On desktop the inspector is always visible, so this is inert.
  useEffect(() => {
    if (selectedIds.length > 0) setInspectorOpen(true);
  }, [selectedIds]);

  return (
    <AppShell title={t('reportDesigner.title')} fullBleed>
      {(listError || designError) && (
        <div className="shrink-0 border-b border-border px-4 py-2 text-xs text-destructive">{[listError, designError].filter(Boolean).join(' ')}</div>
      )}
      <div className="flex h-full min-h-0">
        {collapsed ? (
          <div className="flex w-8 shrink-0 flex-col items-center border-r border-border py-2">
            <button onClick={() => setCollapsed(false)} className="rounded p-1 text-muted-foreground hover:bg-accent"
              aria-label={t('reportDesigner.expandExplorer')} title={t('reportDesigner.expandExplorer')}>
              <PanelLeftOpen className="h-4 w-4" />
            </button>
          </div>
        ) : (
          <div className="flex w-60 shrink-0 flex-col border-r border-border" data-testid="templates-explorer">
            <TemplatesExplorer templates={templates} selectedId={selectedId}
              onSelect={selectDesign}
              onCollapse={() => setCollapsed(true)} />
          </div>
        )}

        {template ? (
          <>
            <div className="flex min-w-0 flex-1 flex-col">
              <CanvasHeader name={template.name} zoom={zoom} saveStatus={saveStatus}
                onNameChange={(name) => updateTemplate({ ...template, name })}
                onNewTemplate={newTemplate}
                onInsert={insert}
                onUndo={undo} onRedo={redo} canUndo={history.canUndo} canRedo={history.canRedo}
                onZoomIn={() => zoomStep(1)} onZoomOut={() => zoomStep(-1)}
                onPreview={() => setPreviewOpen(true)} onSave={() => { void onSave(); }} onExportPdf={() => { void onExportPdf(); }} onExportExcel={() => { void onExportExcel(); }}
                onPublishAsReport={onPublishAsReport}
                status={template?.status} onPublishRevision={() => void onPublishRevision()}
                onToggleInspector={() => setInspectorOpen((o) => !o)}
                onOpenVersions={() => setVersionsOpen(true)}
                onGroup={groupSelected} canGroup={selectedIds.length > 1}
                showData={showData} hasData={!!resolvedData}
                onToggleShowData={() => setShowData((v) => !v)}
                onDuplicate={duplicateTemplate} onDelete={() => setConfirmDeleteOpen(true)} />
              <PageStrip
                counts={resolvedData ? designPageCounts(template, resolvedData) : null}
                loading={countsLoading}
                stale={resolvedData != null && stableJson(template) !== countsJsonRef.current}
                onLoad={() => { void loadPages(); }} />
              <PageCanvas template={template} zoom={zoom} selectedIds={selectedIds} onSelect={setSelectedIds} onCommitRects={commitRects}
                editingId={editingId} onEditStart={startEdit} onEditChange={editChange} onEditEnd={endEdit}
                identity={labIdentity} resolved={resolvedData} showData={showData} />
            </div>
            {/* The inspector is a right-side overlay drawer below lg (toggled from the header and
                auto-opened on selection) and a static column at lg+ where there's room for all three
                panes. Deliberately NON-MODAL: no scrim, closed only by the X or the header toggle. A
                scrim that auto-closed on outside taps would fire on the very tap that selected the
                element (selection happens on pointerdown, which auto-opens the drawer), closing it
                again — the open/close flicker. Leaving the canvas tappable also lets you pick another
                element without dismissing the panel first. */}
            <div
              className={cn(
                'flex shrink-0 flex-col border-l border-border bg-background shadow-2xl',
                'fixed inset-y-0 right-0 z-40 w-80 max-w-[85vw] transform transition-transform duration-200',
                inspectorOpen ? 'translate-x-0' : 'translate-x-full',
                'lg:static lg:z-auto lg:w-64 lg:max-w-none lg:translate-x-0 lg:shadow-none',
              )}
              data-testid="inspector"
            >
              <InspectorTabs template={template} selectedIds={selectedIds} onSelect={setSelectedIds}
                onPatchElement={patchElement} onPatchPage={patchPage} onPatchElements={patchElements} onPatchParameters={patchParameters}
                onReorder={(id, targetIndex) => pushTemplate(moveElementTo(template, id, targetIndex))}
                onPatchGroup={(groupId, patch) => pushTemplate(patchGroup(template, groupId, patch))}
                onUngroup={(groupId) => pushTemplate(ungroupElements(template, groupId))}
                lang={lang} onLangChange={setLang}
                onSetI18nText={(l, key, text) => pushTemplate(setI18nText(template, l, key, text))}
                onClose={() => setInspectorOpen(false)} />
            </div>
          </>
        ) : (
          <EmptyState
            className="min-w-0 bg-muted/30"
            icon={<Frame className="h-6 w-6" />}
            title={t('reportDesigner.emptyTitle')}
            body={t('reportDesigner.emptyBody')}
            action={<Button onClick={newTemplate}>{t('reportDesigner.newTemplate')}</Button>}
          />
        )}
      </div>
      <AlertDialog open={confirmDeleteOpen} onOpenChange={setConfirmDeleteOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t('reportDesigner.deleteConfirmTitle')}</AlertDialogTitle>
            <AlertDialogDescription>{t('reportDesigner.deleteConfirmBody')}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t('common.cancel')}</AlertDialogCancel>
            <AlertDialogAction className="bg-destructive text-destructive-foreground hover:bg-destructive/90" onClick={() => { void onDelete(); }}>{t('reportDesigner.deleteConfirmAction')}</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      {template && previewOpen && <PreviewReportDesignDialog open={previewOpen} design={template} lang={lang || undefined} onOpenChange={setPreviewOpen} />}
      {template && (
        <VersionsDrawer open={versionsOpen} designId={template.id}
          onClose={() => setVersionsOpen(false)} onRestore={restoreVersion} />
      )}
      {template && (
        <NewReportSheet
          open={publishOpen}
          onOpenChange={setPublishOpen}
          initialDesignId={template.id}
          onCreated={(report) => toast.success(t('reportDesigner.reportCreatedToast', { name: report.name }))}
        />
      )}
    </AppShell>
  );
}
