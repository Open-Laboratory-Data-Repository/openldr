import { isNarrowViewport } from '@/lib/viewport';
import { useCallback, useEffect, useMemo, useRef, useState, type ChangeEvent, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { InterruptionBadge } from '@/components/ui/interruption-badge';
import { Library, MoreHorizontal, ChevronRight, Plus, PanelLeftClose, PanelLeftOpen } from 'lucide-react';
import { cn } from '../lib/cn';
import { toast } from 'sonner';
import { AppShell } from '../shell/AppShell';
import {
  listPublishers,
  listCodingSystems,
  listValueSets,
  getValueSet,
  deletePublisher,
  deleteCodingSystem,
  deleteValueSet,
  duplicateValueSet,
  importTerms,
  importValueSet,
  listOntologyDistributions,
  downloadTermsTemplate,
  downloadValueSetExport,
  publisherDeletionImpact,
  systemDeletionImpact,
  uploadTerminologyDistribution,
  getTerminologyIngestJob,
  continueTerminologyIngestJob,
  purgeTerminologyDistribution,
  type Publisher,
  type CodingSystem,
  type Term,
  type ValueSet,
  type ValueSetCatalogImportResult,
  type ValueSetSummary,
  type OntologyDistribution,
  type TerminologyIngestJobView,
} from '../api';
import { TermsTable } from '../terminology/TermsTable';
import { publisherSections } from '../terminology/publisherSections';
import { PublisherDialog } from '../terminology/PublisherDialog';
import { CodingSystemDialog } from '../terminology/CodingSystemDialog';
import { DangerConfirmDialog } from '../terminology/DangerConfirmDialog';
import { TermDialog } from '../terminology/TermDialog';
import { OntologyDistributionDialog } from '../terminology/ontology/OntologyDistributionDialog';
import { OntologyPickerDialog } from '../terminology/ontology/OntologyPickerDialog';
import { Badge } from '../components/ui/badge';
import { Button } from '../components/ui/button';
import { StripedEmpty } from '../components/ui/striped-empty';
import { EmptyState } from '../components/ui/empty-state';
import { LoadingState } from '../components/ui/spinner';
import { LoadFailed, LoadStale, useLoadErrorToast } from '../components/ui/load-failed';
import { Checkbox } from '../components/ui/checkbox';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '../components/ui/dialog';
import { Input } from '../components/ui/input';
import { Label } from '../components/ui/label';
import { Sheet, SheetContent, SheetHeader, SheetTitle } from '../components/ui/sheet';
import { TruncatedText } from '../components/ui/truncated-text';
import {
  ActiveFilterChips, DataTableToolbar, applyTableState, useTableState, type ColumnDef,
} from '../components/data-table';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from '../components/ui/dropdown-menu';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '../components/ui/table';
import { TablePagination } from '../components/ui/table-pagination';
import { ValueSetBuilder } from '../terminology/ValueSetBuilder';

// ── helpers ──────────────────────────────────────────────────────────────────

function roleLabel(role: string): string {
  if (role === 'local') return 'Local';
  if (role === 'standard') return 'Standard';
  return 'External';
}

function publisherSystemType(publisher: Publisher | null | undefined): 'loinc' | 'snomed' | 'rxnorm' | null {
  if (!publisher) return null;
  if (publisher.id === 'pub-loinc') return 'loinc';
  if (publisher.id === 'pub-snomed-ct') return 'snomed';
  if (publisher.id === 'pub-rxnorm') return 'rxnorm';
  return null;
}

function isValueSetCatalogImportResult(value: ValueSet | ValueSetCatalogImportResult): value is ValueSetCatalogImportResult {
  return typeof (value as ValueSetCatalogImportResult).imported === 'number';
}

// ── confirm-state shape ───────────────────────────────────────────────────────

interface ConfirmState {
  title: string;
  confirmName: string;
  confirmLabel: string;
  summary: ReactNode;
  /** The server refuses this one, so the dialog shows the reason and offers no confirm action. */
  blocked?: boolean;
  onConfirm: () => void;
}

// ── component ─────────────────────────────────────────────────────────────────

export function Terminology(): JSX.Element {
  // Only the value sets table is translated so far; the rest of this page is hardcoded English.
  const { t } = useTranslation();

  // ── data ────────────────────────────────────────────────────────────────────
  const [publishers, setPublishers] = useState<Publisher[]>([]);
  const [codingSystems, setCodingSystems] = useState<CodingSystem[]>([]);
  const [valueSets, setValueSets] = useState<ValueSetSummary[]>([]);
  const [distributions, setDistributions] = useState<Record<string, OntologyDistribution>>({});
  // A failed load. Cleared only by a load that works, so a reload after a change that fails the same way does not toast again.
  const [loadError, setLoadError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  // ── navigation ──────────────────────────────────────────────────────────────
  // Folded on a phone: open, the rail takes almost half a 375-pixel screen. Same rule as QueryPage.
  const [railCollapsed, setRailCollapsed] = useState(() => isNarrowViewport());
  const [selectedPublisherId, setSelectedPublisherId] = useState('');
  const [selectedSystemId, setSelectedSystemId] = useState('');
  const [paneTab, setPaneTab] = useState<'systems' | 'valuesets'>('systems');
  const [vsSearch, setVsSearch] = useState('');
  const vsResetAllRef = useRef<() => void>(() => {});

  // ── pagination ──────────────────────────────────────────────────────────────
  const [systemPage, setSystemPage] = useState(0);
  const [systemPageSize, setSystemPageSize] = useState(25);

  // ── dialog states ───────────────────────────────────────────────────────────
  const [publisherDialogOpen, setPublisherDialogOpen] = useState(false);
  const [editingPublisher, setEditingPublisher] = useState<Publisher | null>(null);
  const [systemDialogOpen, setSystemDialogOpen] = useState(false);
  const [editingSystem, setEditingSystem] = useState<CodingSystem | null>(null);
  const [browseSystem, setBrowseSystem] = useState<CodingSystem | null>(null);
  const [distDialogSystem, setDistDialogSystem] = useState<CodingSystem | null>(null);
  const [termImportSystem, setTermImportSystem] = useState<CodingSystem | null>(null);
  const [distImportOpen, setDistImportOpen] = useState(false);
  const [distImportPublisherId, setDistImportPublisherId] = useState<string | null>(null);
  const [distImportSystemType, setDistImportSystemType] = useState<'loinc' | 'snomed' | 'rxnorm'>('loinc');
  const [importJobs, setImportJobs] = useState<Record<string, TerminologyIngestJobView>>({});
  const importPollRef = useRef<Record<string, ReturnType<typeof setInterval>>>({});
  // Guards the import-job poller's async continuations against setState after unmount.
  const importPollMountedRef = useRef(true);

  // ── term dialog state (T12 will mount TermDialog consuming these) ────────────
  const [editingTerm, setEditingTerm] = useState<Term | null>(null);
  const [termDialogOpen, setTermDialogOpen] = useState(false);
  const [termsReloadKey, setTermsReloadKey] = useState(0);
  const [editingValueSet, setEditingValueSet] = useState<ValueSet | null>(null);
  const [valueSetEditorOpen, setValueSetEditorOpen] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const termImportFileRef = useRef<HTMLInputElement>(null);

  // ── danger confirm ──────────────────────────────────────────────────────────
  const [confirm, setConfirm] = useState<ConfirmState | null>(null);

  // ── load ────────────────────────────────────────────────────────────────────
  // Stable across renders in practice — only calls module-level API fns + setState.
  const reload = (): Promise<void> =>
    Promise.all([listPublishers(), listCodingSystems(), listValueSets(), listOntologyDistributions()])
      .then(([p, s, v, d]) => {
        setPublishers(p);
        setCodingSystems(s);
        setValueSets(v);
        setDistributions(Object.fromEntries(d.map((dist) => [dist.codingSystemId, dist])));
        setLoadError(null);
      })
      .catch((e: unknown) => {
        setLoadError(e instanceof Error ? e.message : String(e));
      })
      .finally(() => setLoading(false));

  useEffect(() => {
    void reload();
  }, []);
  useLoadErrorToast(loadError);

  // Stop polling any in-flight distribution import jobs on unmount, and make any already
  // in-flight getTerminologyIngestJob request's continuation a no-op.
  useEffect(() => () => {
    importPollMountedRef.current = false;
    Object.values(importPollRef.current).forEach(clearInterval);
  }, []);

  // Default-select the first publisher once data arrives.
  useEffect(() => {
    if (selectedPublisherId === '' && publishers.length > 0) {
      const sections = publisherSections(publishers, codingSystems, valueSets);
      if (sections.length > 0) {
        setSelectedPublisherId(sections[0].publisher.id);
      }
    }
  }, [publishers, codingSystems, valueSets, selectedPublisherId]);

  // Reset drill + page when publisher changes.
  useEffect(() => {
    setSelectedSystemId('');
    setSystemPage(0);
    setPaneTab('systems');
    setVsSearch('');
    // Held in a ref because vsTable is declared further down, and because resetAll's identity
    // changes whenever the code-system list reloads — depending on it directly would wipe an
    // active filter on an unrelated refetch.
    vsResetAllRef.current();
  }, [selectedPublisherId]);

  // ── derived ─────────────────────────────────────────────────────────────────
  const sections = publisherSections(publishers, codingSystems, valueSets);
  const activeSection = sections.find((s) => s.publisher.id === selectedPublisherId) ?? null;
  const selectedSystem = codingSystems.find((s) => s.id === selectedSystemId) ?? null;
  const activeImportJob = activeSection ? importJobs[activeSection.publisher.id] : null;
  const pagedSystems = activeSection
    ? activeSection.systems.slice(systemPage * systemPageSize, systemPage * systemPageSize + systemPageSize)
    : [];
  const bothKinds = !!activeSection && activeSection.systems.length > 0 && activeSection.valueSets.length > 0;
  const systemLabel = useCallback(
    (url: string): string => codingSystems.find((s) => s.url === url)?.systemCode ?? url.split('/').pop() ?? url,
    [codingSystems],
  );

  // ── value sets table ────────────────────────────────────────────────────────
  const sectionValueSets = useMemo(() => activeSection?.valueSets ?? [], [activeSection]);

  // The code-system options come from the rows in view, so they follow the selected publisher.
  // `vsColumns` depends on them — miss that and the options go stale when the section changes.
  const vsSystemOptions = useMemo(
    () => Array.from(new Set(sectionValueSets.map((v) => v.primarySystem).filter((s): s is string => !!s))),
    [sectionValueSets],
  );

  const vsColumns: ColumnDef<ValueSetSummary>[] = useMemo(() => [
    {
      id: 'title', labelKey: 'terminology.vsColTitle', type: 'text', defaultVisible: true,
      headClassName: 'text-xs uppercase tracking-wide', cellClassName: 'text-foreground',
      accessor: (vs) => vs.title ?? vs.name ?? '-',
    },
    {
      id: 'url', labelKey: 'terminology.vsColUrl', type: 'text', defaultVisible: true,
      headClassName: 'text-xs uppercase tracking-wide', cellClassName: 'font-mono text-[11px] text-muted-foreground',
      accessor: (vs) => vs.url,
    },
    {
      id: 'primarySystem', labelKey: 'terminology.vsColSystem', type: 'enum', defaultVisible: true,
      headClassName: 'w-32 text-xs uppercase tracking-wide', cellClassName: 'font-mono text-xs text-muted-foreground',
      accessor: (vs) => (vs.primarySystem ? systemLabel(vs.primarySystem) : '-'),
      enumOptions: vsSystemOptions.map((u) => ({ value: u, label: systemLabel(u) })),
    },
    {
      id: 'category', labelKey: 'terminology.vsColSource', type: 'text', defaultVisible: true,
      headClassName: 'w-24 text-xs uppercase tracking-wide',
      accessor: (vs) => (vs.category ? <Badge variant="secondary">{vs.category}</Badge> : <span className="text-muted-foreground">-</span>),
    },
    {
      id: 'codeCount', labelKey: 'terminology.vsColCodes', type: 'number', defaultVisible: true,
      headClassName: 'w-20 text-right text-xs uppercase tracking-wide', cellClassName: 'text-right font-mono text-xs',
      accessor: (vs) => vs.codeCount,
    },
    {
      id: 'status', labelKey: 'terminology.vsColStatus', type: 'text', defaultVisible: true,
      headClassName: 'w-24 text-xs uppercase tracking-wide',
      accessor: (vs) => <Badge variant="outline" className="text-[10px] uppercase">{vs.status}</Badge>,
    },
  ], [vsSystemOptions, systemLabel]);

  // The accessors render badges and resolved system labels; filtering and sorting must compare
  // the raw values, which is what these getters supply.
  const vsValueGetters = useMemo(() => ({
    title: (vs: ValueSetSummary) => vs.title ?? vs.name ?? '',
    url: (vs: ValueSetSummary) => vs.url,
    primarySystem: (vs: ValueSetSummary) => vs.primarySystem ?? '',
    category: (vs: ValueSetSummary) => vs.category ?? '',
    codeCount: (vs: ValueSetSummary) => vs.codeCount,
    status: (vs: ValueSetSummary) => vs.status,
  }), []);

  const vsTable = useTableState({ columns: vsColumns, defaultPageSize: 25 });
  vsResetAllRef.current = vsTable.resetAll;

  // Free-text search is applied BEFORE applyTableState, never as a filter rule.
  // applyTableState folds rules flat, left-to-right (applyTableState.ts:80-92), so appending a
  // multi-field OR search would discard an active popover filter for rows matching only the
  // trailing OR term. Pre-filtering keeps the semantics `search AND (popover rules)`.
  const vsSearched = useMemo(() => {
    const q = vsSearch.trim().toLowerCase();
    if (!q) return sectionValueSets;
    return sectionValueSets.filter((vs) =>
      (vs.title ?? '').toLowerCase().includes(q) ||
      vs.url.toLowerCase().includes(q) ||
      (vs.name ?? '').toLowerCase().includes(q),
    );
  }, [sectionValueSets, vsSearch]);

  const vsView = useMemo(
    () => applyTableState(vsSearched, { filters: vsTable.filters, sorts: vsTable.sorts, page: vsTable.page, pageSize: vsTable.pageSize }, vsColumns, vsValueGetters),
    [vsSearched, vsTable.filters, vsTable.sorts, vsTable.page, vsTable.pageSize, vsColumns, vsValueGetters],
  );

  // ── delete flows ─────────────────────────────────────────────────────────────
  const handlePublisherDelete = async (pub: Publisher): Promise<void> => {
    try {
      const impact = await publisherDeletionImpact(pub.id);
      setConfirm({
        title: t('terminology.del.publisherTitle'),
        confirmName: pub.name,
        confirmLabel: t('terminology.del.action'),
        summary: <span>{t('terminology.del.publisherBody', { name: pub.name, systems: impact.systemCount, terms: impact.termCount })}</span>,
        onConfirm: async () => {
          try {
            await deletePublisher(pub.id);
            setConfirm(null);
            setSelectedPublisherId('');
            await reload();
            toast.success(t('terminology.del.publisherDone', { name: pub.name }));
          } catch (e: unknown) {
            setConfirm(null);
            toast.error(e instanceof Error ? e.message : String(e));
          }
        },
      });
    } catch (e: unknown) {
      toast.error(e instanceof Error ? e.message : String(e));
    }
  };

  const handleSystemDelete = async (sys: CodingSystem): Promise<void> => {
    try {
      const impact = await systemDeletionImpact(sys.id);
      // Only a facility register ever reports facilities. The store raises a 409 for that case, so
      // the dialog must not offer a confirm action: it would ask the operator to type the name for
      // a request that can only come back as an error toast. `blocked` drops the input and the
      // Delete button, and the summary REPLACES the delete copy rather than appending to it — the
      // counts and "cannot be undone" would both be false when nothing is going to happen.
      // Three refusals, same shape, in the store's own order (terminology-admin-store.ts's
      // `delete`). Each one drops the confirm input and the Delete button, because the request
      // behind them can only come back a 409.
      const namedBy = impact.valueSetsIncludingIt[0];
      const blocked = impact.facilityCount > 0 || !!namedBy || impact.activeMappingsIntoIt > 0;
      setConfirm({
        title: t('terminology.del.systemTitle'),
        confirmName: sys.systemCode,
        confirmLabel: t('terminology.del.action'),
        blocked,
        // The singular and plural forms are i18next's job now (`_one`/`_other`), not a ternary:
        // French and Portuguese do not agree with English on where the boundary falls.
        summary: impact.facilityCount > 0 ? (
          <span>{t('terminology.del.systemBlockedFacilities', { count: impact.facilityCount, code: sys.systemCode })}</span>
        ) : namedBy ? (
          <span>{t('terminology.del.systemBlockedValueSet', { code: sys.systemCode, valueSet: namedBy })}</span>
        ) : impact.activeMappingsIntoIt > 0 ? (
          <span>{t('terminology.del.systemBlockedMappings', { count: impact.activeMappingsIntoIt, code: sys.systemCode })}</span>
        ) : (
          <span>{t('terminology.del.systemBody', { code: sys.systemCode, terms: impact.termCount, mappings: impact.mappingCount })}</span>
        ),
        onConfirm: async () => {
          try {
            await deleteCodingSystem(sys.id);
            setConfirm(null);
            setSelectedSystemId('');
            await reload();
            toast.success(t('terminology.del.systemDone', { code: sys.systemCode }));
          } catch (e: unknown) {
            setConfirm(null);
            toast.error(e instanceof Error ? e.message : String(e));
          }
        },
      });
    } catch (e: unknown) {
      toast.error(e instanceof Error ? e.message : String(e));
    }
  };

  // ── value-set flows ──────────────────────────────────────────────────────────
  const openValueSet = async (id: string): Promise<void> => {
    try {
      setEditingValueSet(await getValueSet(id));
      setValueSetEditorOpen(true);
    } catch (e: unknown) {
      toast.error(e instanceof Error ? e.message : String(e));
    }
  };

  const handleValueSetDuplicate = async (id: string): Promise<void> => {
    try {
      const dup = await duplicateValueSet(id);
      await reload();
      setEditingValueSet(dup);
      setValueSetEditorOpen(true);
    } catch (e: unknown) {
      toast.error(e instanceof Error ? e.message : String(e));
    }
  };

  const handleValueSetDelete = (vs: ValueSetSummary): void => {
    setConfirm({
      title: t('terminology.del.valueSetTitle'),
      confirmName: vs.title ?? vs.url,
      confirmLabel: t('terminology.del.action'),
      summary: <span>{t('terminology.del.valueSetBody', { name: vs.title ?? vs.url })}</span>,
      onConfirm: async () => {
        try {
          await deleteValueSet(vs.id);
          setConfirm(null);
          await reload();
          toast.success(t('terminology.del.valueSetDone'));
        } catch (e: unknown) {
          setConfirm(null);
          toast.error(e instanceof Error ? e.message : String(e));
        }
      },
    });
  };

  const handleVsImportFile = async (e: ChangeEvent<HTMLInputElement>): Promise<void> => {
    const file = e.target.files?.[0];
    if (!file) return;
    e.target.value = '';
    try {
      const saved = await importValueSet(file, selectedPublisherId || undefined);
      await reload();
      toast.success(
        isValueSetCatalogImportResult(saved)
          ? `Imported ${saved.imported} value set(s); skipped ${saved.skipped}.`
          : `Imported value set "${saved.title ?? saved.url}".`,
      );
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : String(err));
    }
  };

  // ── render ───────────────────────────────────────────────────────────────────
  const openTermImport = (system: CodingSystem): void => {
    setTermImportSystem(system);
    termImportFileRef.current?.click();
  };

  const handleTermImportFile = async (e: ChangeEvent<HTMLInputElement>): Promise<void> => {
    const file = e.target.files?.[0];
    const system = termImportSystem;
    e.target.value = '';
    if (!file || !system) return;
    try {
      const result = await importTerms(system.id, file);
      setTermImportSystem(null);
      setTermsReloadKey((k) => k + 1);
      await reload();
      toast.success(t('terminology.page.termsImported', { count: result.imported, system: system.systemName }));
    } catch (err: unknown) {
      setTermImportSystem(null);
      toast.error(err instanceof Error ? err.message : String(err));
    }
  };

  const openDistImport = (publisherId: string | null, systemType: 'loinc' | 'snomed' | 'rxnorm' | null): void => {
    if (!publisherId || !systemType) return;
    setDistImportPublisherId(publisherId);
    setDistImportSystemType(systemType);
    setDistImportOpen(true);
  };

  const startPollingImportJob = (publisherId: string, systemType: 'loinc' | 'snomed' | 'rxnorm'): void => {
    const existing = importPollRef.current[publisherId];
    if (existing) clearInterval(existing);
    const poll = async (): Promise<void> => {
      try {
        const job = await getTerminologyIngestJob(publisherId, systemType);
        if (!importPollMountedRef.current) return;
        setImportJobs((prev) => ({ ...prev, [publisherId]: job }));
        if (job.status === 'ready' || job.status === 'failed' || job.status === 'interrupted') {
          clearInterval(importPollRef.current[publisherId]);
          delete importPollRef.current[publisherId];
          if (job.status === 'ready') {
            await reload();
            if (!importPollMountedRef.current) return;
          }
        }
      } catch {
        if (!importPollMountedRef.current) return;
        clearInterval(importPollRef.current[publisherId]);
        delete importPollRef.current[publisherId];
      }
    };
    void poll();
    importPollRef.current[publisherId] = setInterval(() => void poll(), 3000);
  };

  // Resume polling any distribution import still in-flight when the page (re)mounts, so its completion
  // refreshes the ontology menu (via reload()) even if the import outlived the session that started it.
  useEffect(() => {
    if (publishers.length === 0) return;
    let cancelled = false;
    void (async () => {
      for (const pub of publishers) {
        const systemType = publisherSystemType(pub);
        if (!systemType) continue;
        if (importPollRef.current[pub.id]) continue; // already polling this publisher
        try {
          const job = await getTerminologyIngestJob(pub.id, systemType);
          if (cancelled || !importPollMountedRef.current) return;
          // Keep every job found: an interrupted one shows its badge and Continue import, and a
          // finished one its record of interruptions (review R4). Only a live one is polled.
          setImportJobs((prev) => ({ ...prev, [pub.id]: job }));
          if (job.status === 'queued' || job.status === 'running') startPollingImportJob(pub.id, systemType);
        } catch { /* no job for this system → nothing to resume */ }
      }
    })();
    return () => { cancelled = true; };
  }, [publishers]);

  // Continue on an upload that stopped carrying on by itself after interruptions
  // (design 2026-11-18-interrupted-jobs). Back in the queue, then polled like a fresh upload.
  const continueImport = async (publisherId: string, systemType: 'loinc' | 'snomed' | 'rxnorm', jobId: string): Promise<void> => {
    try {
      await continueTerminologyIngestJob(jobId);
      toast.success(t('interruptions.importContinued'));
      startPollingImportJob(publisherId, systemType);
    } catch (err) {
      toast.error(t('interruptions.continueFailed', { error: err instanceof Error ? err.message : String(err) }));
    }
  };

  const handleDistributionQueued = (_jobId: string): void => {
    setDistImportOpen(false);
    toast.success(t('terminology.page.importStarted'));
    if (distImportPublisherId) startPollingImportJob(distImportPublisherId, distImportSystemType);
  };

  const handlePurgeDistribution = (
    publisherId: string | null,
    systemType: 'loinc' | 'snomed' | 'rxnorm' | null,
    label: string,
  ): void => {
    if (!publisherId || !systemType) return;
    setConfirm({
      title: t('terminology.del.distributionTitle'),
      confirmName: label,
      confirmLabel: t('terminology.del.action'),
      summary: <span>{t('terminology.del.distributionBody', { label })}</span>,
      onConfirm: async () => {
        try {
          await purgeTerminologyDistribution(publisherId, systemType);
          setConfirm(null);
          toast.success(t('terminology.del.distributionDone'));
        } catch (e: unknown) {
          setConfirm(null);
          toast.error(e instanceof Error ? e.message : String(e));
        }
      },
    });
  };

  return (
    <AppShell title={t('terminology.page.title')} fullBleed>
      <div className="ui-scope flex h-full flex-col">
        <input ref={fileInputRef} data-testid="valueset-import-input" type="file" accept=".json,.json.gz,.gz" className="hidden" aria-label={t('terminology.page.importValueSetFile')} onChange={(e) => void handleVsImportFile(e)} />
        <input
          ref={termImportFileRef}
          data-testid="term-import-input"
          type="file"
          accept=".csv,.txt,.tsv,.rrf,.jsonl,.ndjson,.json"
          className="hidden"
          aria-label={t('terminology.page.importTerminologyFile')}
          onChange={(e) => void handleTermImportFile(e)}
        />
        <div className="flex flex-1 overflow-hidden">
          {/* ── Publisher rail ──────────────────────────────────────────── */}
          {/* The rail is a fixed-width column beside the main pane at every breakpoint, so on a
              phone it eats most of the width. Collapsing it hands that space back. */}
          <div
            className={cn(
              'flex shrink-0 flex-col border-r border-border',
              railCollapsed ? 'w-9' : 'w-40 sm:w-52 md:w-60',
            )}
          >
            {/* Rail header */}
            <div className="flex h-9 items-center gap-1 border-b border-border pl-3 pr-1 text-[10px] font-medium uppercase tracking-wide text-muted-foreground">
              {!railCollapsed && <span className="min-w-0 flex-1 truncate">{t('terminology.page.publishers')}</span>}
              <Button
                variant="ghost"
                size="icon"
                className={cn('h-7 w-7 shrink-0', railCollapsed && '-ml-2')}
                onClick={() => setRailCollapsed((v) => !v)}
                aria-label={railCollapsed ? t('terminology.page.showPublishers') : t('terminology.page.hidePublishers')}
                title={railCollapsed ? t('terminology.page.showPublishers') : t('terminology.page.hidePublishers')}
              >
                {railCollapsed ? <PanelLeftOpen className="h-4 w-4" /> : <PanelLeftClose className="h-4 w-4" />}
              </Button>
            </div>

            {/* Publisher list */}
            <div className={cn('flex-1 overflow-auto', railCollapsed && 'hidden')}>
              {!loading && loadError && sections.length > 0 && <LoadStale className="px-3" />}
              {loading ? (
                <LoadingState label={t('common.loading')} className="min-h-40" />
              ) : loadError && sections.length === 0 ? (
                <LoadFailed className="min-h-40 px-3" />
              ) : sections.length === 0 ? (
                <p className="p-3 text-xs text-muted-foreground">{t('terminology.page.noPublishers')}</p>
              ) : (
                sections.map(({ publisher: p }) => (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => setSelectedPublisherId(p.id)}
                    className={`flex w-full items-center gap-2 border-b border-border px-3 py-2 text-left text-sm transition-colors hover:bg-[rgba(70,130,180,0.08)] ${
                      selectedPublisherId === p.id
                        ? 'bg-[rgba(70,130,180,0.12)] shadow-[inset_2px_0_0_#4682b4]'
                        : ''
                    }`}
                  >
                    <Library className="h-4 w-4 shrink-0 text-muted-foreground" />
                    <TruncatedText text={p.name} className="min-w-0 flex-1 text-foreground" />
                    <Badge variant="outline" className="text-[9px] uppercase">
                      {roleLabel(p.role)}
                    </Badge>
                  </button>
                ))
              )}
            </div>
          </div>

          {/* ── Main pane ───────────────────────────────────────────────── */}
          <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
            {loading ? (
              <LoadingState label={t('terminology.page.loadingTerminology')} className="flex-1" />
            ) : loadError && !activeSection ? (
              <LoadFailed message={t('terminology.loadFailed')} />
            ) : !activeSection ? (
              /* No publisher selected */
              <StripedEmpty className="flex-1">
                {t('terminology.page.selectPublisher')}
              </StripedEmpty>
            ) : (
              <>
                {/* Breadcrumb */}
                <div className="flex h-9 items-center gap-1 overflow-x-auto border-b border-border px-3 text-xs text-muted-foreground [&>*]:shrink-0">
                  <span className="text-foreground">{activeSection.publisher.name}</span>
                  {activeImportJob && (activeImportJob.status === 'queued' || activeImportJob.status === 'running') && (
                    <Badge variant="outline" className="text-[9px] uppercase">
                      {activeImportJob.status === 'queued'
                        ? t('terminology.page.importQueued')
                        : activeImportJob.total
                          ? t('terminology.page.importingProgress', { done: activeImportJob.processed, total: activeImportJob.total })
                          : t('terminology.terms.importing')}
                    </Badge>
                  )}
                  {activeImportJob?.status === 'interrupted' && (
                    <Badge variant="outline" className="border-destructive/40 text-[9px] uppercase text-destructive">{t('interruptions.importWaiting')}</Badge>
                  )}
                  {activeImportJob && <InterruptionBadge interruptions={activeImportJob.interruptions} />}
                  {selectedSystem && (
                    <>
                      <ChevronRight className="h-3 w-3" />
                      <span className="text-foreground">{selectedSystem.systemCode}</span>
                    </>
                  )}

                  {bothKinds && !selectedSystemId && (
                    <div className="ml-3 inline-flex items-center gap-0.5 rounded-md border border-border p-0.5">
                      <button
                        type="button"
                        onClick={() => setPaneTab('systems')}
                        className={`rounded px-2 py-0.5 text-[11px] ${paneTab === 'systems' ? 'bg-[rgba(70,130,180,0.16)] text-foreground' : 'text-muted-foreground hover:text-foreground'}`}
                      >
                        {t('terminology.page.codeSystems')}
                      </button>
                      <button
                        type="button"
                        onClick={() => setPaneTab('valuesets')}
                        className={`rounded px-2 py-0.5 text-[11px] ${paneTab === 'valuesets' ? 'bg-[rgba(70,130,180,0.16)] text-foreground' : 'text-muted-foreground hover:text-foreground'}`}
                      >
                        {t('terminology.page.valueSets')}
                      </button>
                    </div>
                  )}

                  <div className="flex-1" />

                  {/* ⋯ kebab menu */}
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <Button
                        variant="ghost"
                        size="icon"
                        className="h-6 w-6"
                        aria-label={t('common.actions')}
                      >
                        <MoreHorizontal className="h-4 w-4" />
                      </Button>
                    </DropdownMenuTrigger>

                    <DropdownMenuContent align="end">
                      {/* Publisher sub-menu */}
                      <DropdownMenuSub>
                        <DropdownMenuSubTrigger>{t('terminology.page.publisher')}</DropdownMenuSubTrigger>
                        <DropdownMenuSubContent>
                          <DropdownMenuItem
                            onClick={() => {
                              setEditingPublisher(null);
                              setPublisherDialogOpen(true);
                            }}
                          >
                            {t('common.new')}
                          </DropdownMenuItem>
                          <DropdownMenuItem
                            onClick={() => {
                              setEditingPublisher(activeSection.publisher);
                              setPublisherDialogOpen(true);
                            }}
                          >
                            {t('common.edit')}
                          </DropdownMenuItem>
                          {!activeSection.publisher.seeded && (
                            <>
                              <DropdownMenuSeparator />
                              <DropdownMenuItem
                                className="text-destructive focus:text-destructive"
                                onClick={() => void handlePublisherDelete(activeSection.publisher)}
                              >
                                {t('common.delete')}
                              </DropdownMenuItem>
                            </>
                          )}
                        </DropdownMenuSubContent>
                      </DropdownMenuSub>

                      {publisherSystemType(activeSection.publisher) && !selectedSystem && (() => {
                        const st = publisherSystemType(activeSection.publisher)!;
                        return (
                          <>
                            <DropdownMenuSeparator />
                            <DropdownMenuItem onClick={() => openDistImport(activeSection.publisher.id, st)}>
                              {t('terminology.page.importDistributionMore')}
                            </DropdownMenuItem>
                            {activeImportJob?.status === 'interrupted' && (
                              <DropdownMenuItem onClick={() => { void continueImport(activeSection.publisher.id, st, activeImportJob.id); }}>
                                {t('interruptions.continueImport')}
                              </DropdownMenuItem>
                            )}
                          </>
                        );
                      })()}

                      {/* Code system sub-menu */}
                      <DropdownMenuSub>
                        <DropdownMenuSubTrigger>{t('terminology.page.codeSystem')}</DropdownMenuSubTrigger>
                        <DropdownMenuSubContent>
                          {/* Only creating a new coding system is publisher-scoped; per-system actions
                              (edit / browse ontology / ontology distribution / delete) live on each
                              system row's own ⋯ menu to avoid duplicating them here. */}
                          <DropdownMenuItem
                            onClick={() => {
                              setEditingSystem(null);
                              setSystemDialogOpen(true);
                            }}
                          >
                            {t('common.new')}
                          </DropdownMenuItem>
                        </DropdownMenuSubContent>
                      </DropdownMenuSub>

                      {/* Term sub-menu - acts on the open code system */}
                      <DropdownMenuSub>
                        <DropdownMenuSubTrigger>{t('terminology.page.term')}</DropdownMenuSubTrigger>
                        <DropdownMenuSubContent>
                          {activeSection.publisher.role !== 'external' && (
                            <DropdownMenuItem
                              disabled={!selectedSystem}
                              onClick={() => {
                                if (selectedSystem) {
                                  setEditingTerm(null);
                                  setTermDialogOpen(true);
                                }
                              }}
                            >
                              {t('common.new')}
                            </DropdownMenuItem>
                          )}
                          <DropdownMenuItem
                            disabled={!selectedSystem}
                            onClick={() => {
                              if (selectedSystem) openTermImport(selectedSystem);
                            }}
                          >
                            {t('terminology.page.importTermsMore')}
                          </DropdownMenuItem>
                          <DropdownMenuItem disabled={!selectedSystem} onSelect={() => { if (selectedSystem) downloadTermsTemplate(selectedSystem.id).catch((e) => toast.error(e instanceof Error ? e.message : String(e))); }}>
                            {t('common.downloadTemplate')}
                          </DropdownMenuItem>
                        </DropdownMenuSubContent>
                      </DropdownMenuSub>

                      {/* Value set sub-menu */}
                      <DropdownMenuSub>
                        <DropdownMenuSubTrigger>{t('terminology.page.valueSet')}</DropdownMenuSubTrigger>
                        <DropdownMenuSubContent>
                          <DropdownMenuItem
                            onClick={() => {
                              setEditingValueSet(null);
                              setValueSetEditorOpen(true);
                            }}
                          >
                            {t('common.new')}
                          </DropdownMenuItem>
                          <DropdownMenuItem onClick={() => fileInputRef.current?.click()}>{t('common.importMore')}</DropdownMenuItem>
                        </DropdownMenuSubContent>
                      </DropdownMenuSub>

                      {/* Distribution + system deletes live on the system row's own ⋯ menu (they act
                          on a specific coding system), not here at the publisher level. */}
                    </DropdownMenuContent>
                  </DropdownMenu>
                </div>

                {/* Empty publisher hint */}
                {!selectedSystemId && activeSection.systems.length === 0 && activeSection.valueSets.length === 0 && (
                  <EmptyState
                    className="px-6"
                    icon={<Library className="h-6 w-6" />}
                    title={t('terminology.page.emptyTitle')}
                    body={t('terminology.page.useMenuToAdd')}
                  />
                )}

                {/* Code-systems table */}
                {activeSection.systems.length > 0 && !selectedSystemId && (!bothKinds || paneTab === 'systems') && (
                  <div className="flex flex-1 flex-col overflow-hidden">
                    {/* The wrapper must fill, and this parent must be a FLEX column for that to
                        mean anything — as a plain block it left the table content-height. */}
                    <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
                      <Table wrapperClassName="min-h-0 flex-1">
                        <TableHeader className="sticky top-0 z-10 bg-background">
                          <TableRow>
                            <TableHead className="text-xs uppercase tracking-wide">
                              {t('common.code')}
                            </TableHead>
                            <TableHead className="text-xs uppercase tracking-wide">
                              {t('common.name')}
                            </TableHead>
                            <TableHead className="text-xs uppercase tracking-wide">
                              URL
                            </TableHead>
                            <TableHead className="text-xs uppercase tracking-wide">
                              {t('terminology.csColSource')}
                            </TableHead>
                            <TableHead className="w-12" />
                          </TableRow>
                        </TableHeader>
                        <TableBody className="[&_tr:last-child]:border-b">
                          {pagedSystems.map((s) => (
                            <TableRow
                              key={s.id}
                              className="cursor-pointer transition-colors hover:bg-[rgba(70,130,180,0.08)]"
                              onClick={() => setSelectedSystemId(s.id)}
                            >
                              <TableCell>
                                <span className="font-mono text-xs text-primary">
                                  {s.systemCode}
                                </span>
                              </TableCell>
                              <TableCell className="text-foreground">
                                <div>{s.systemName}</div>
                                {s.description ? (
                                  <div className="line-clamp-2 text-xs text-muted-foreground" title={s.description}>
                                    {s.description}
                                  </div>
                                ) : null}
                              </TableCell>
                              <TableCell className="font-mono text-[11px] text-muted-foreground">
                                {s.url ?? '—'}
                              </TableCell>
                              <TableCell className="text-xs text-muted-foreground" data-testid="cs-source">
                                {t(`terminology.csSource.${s.source}`, { defaultValue: s.source })}
                                {s.source === 'pack' && s.sourceRef ? (
                                  <div className="font-mono text-[11px]">{s.sourceRef}</div>
                                ) : null}
                              </TableCell>
                              <TableCell
                                onClick={(e) => e.stopPropagation()}
                              >
                                <DropdownMenu>
                                  <DropdownMenuTrigger asChild>
                                    <Button
                                      variant="ghost"
                                      size="icon"
                                      className="h-7 w-7"
                                      aria-label={t('common.actions')}
                                    >
                                      <MoreHorizontal className="h-4 w-4" />
                                    </Button>
                                  </DropdownMenuTrigger>
                                  <DropdownMenuContent align="end">
                                    <DropdownMenuItem
                                      onClick={() => {
                                        setEditingSystem(s);
                                        setSystemDialogOpen(true);
                                      }}
                                    >
                                      {t('terminology.page.editCodingSystem')}
                                    </DropdownMenuItem>
                                    <DropdownMenuSeparator />
                                    <DropdownMenuSub>
                                      <DropdownMenuSubTrigger>{t('terminology.page.terms')}</DropdownMenuSubTrigger>
                                      <DropdownMenuSubContent>
                                        <DropdownMenuItem onClick={() => openTermImport(s)}>{t('common.import')}</DropdownMenuItem>
                                        <DropdownMenuItem onSelect={() => { downloadTermsTemplate(s.id).catch((e) => toast.error(e instanceof Error ? e.message : String(e))); }}>
                                          {t('common.downloadTemplate')}
                                        </DropdownMenuItem>
                                      </DropdownMenuSubContent>
                                    </DropdownMenuSub>
                                    {/* Ontology (a hierarchical tree) only applies to LOINC / SNOMED / RxNorm.
                                        The flat FHIR/UCUM/ICD reference systems have no ontology, so hide it there. */}
                                    {publisherSystemType(activeSection.publisher) && (
                                      <DropdownMenuSub>
                                        <DropdownMenuSubTrigger>{t('terminology.page.ontology')}</DropdownMenuSubTrigger>
                                        <DropdownMenuSubContent>
                                          <DropdownMenuItem
                                            disabled={distributions[s.id]?.indexStatus !== 'ready'}
                                            onClick={() => setBrowseSystem(s)}
                                          >
                                            {t('common.browse')}
                                          </DropdownMenuItem>
                                          <DropdownMenuItem onClick={() => setDistDialogSystem(s)}>{t('terminology.page.distribution')}</DropdownMenuItem>
                                        </DropdownMenuSubContent>
                                      </DropdownMenuSub>
                                    )}
                                    <DropdownMenuSeparator />
                                    {/* Danger zone: purge just the retained zip, or remove the whole system. */}
                                    <DropdownMenuSub>
                                      <DropdownMenuSubTrigger className="text-destructive focus:text-destructive data-[state=open]:text-destructive">{t('common.delete')}</DropdownMenuSubTrigger>
                                      <DropdownMenuSubContent>
                                        {publisherSystemType(activeSection.publisher) && (
                                          <DropdownMenuItem
                                            className="text-destructive focus:text-destructive"
                                            onClick={() => handlePurgeDistribution(activeSection.publisher.id, publisherSystemType(activeSection.publisher)!, s.systemCode)}
                                          >
                                            {t('terminology.page.distribution')}
                                          </DropdownMenuItem>
                                        )}
                                        <DropdownMenuItem
                                          className="text-destructive focus:text-destructive"
                                          onClick={() => void handleSystemDelete(s)}
                                        >
                                          {t('terminology.page.codingSystem')}
                                        </DropdownMenuItem>
                                      </DropdownMenuSubContent>
                                    </DropdownMenuSub>
                                  </DropdownMenuContent>
                                </DropdownMenu>
                              </TableCell>
                            </TableRow>
                          ))}
                        </TableBody>
                      </Table>
                    </div>

                    <TablePagination
                      page={systemPage}
                      pageSize={systemPageSize}
                      total={activeSection.systems.length}
                      onPageChange={setSystemPage}
                      onPageSizeChange={(n) => {
                        setSystemPageSize(n);
                        setSystemPage(0);
                      }}
                      leftSlot={
                        <span className="text-muted-foreground">
                          {t('terminology.page.systemCount', { count: activeSection.systems.length })}
                        </span>
                      }
                    />
                  </div>
                )}

                {activeSection.valueSets.length > 0 && !selectedSystemId && (!bothKinds || paneTab === 'valuesets') && (
                  <div className="flex flex-1 flex-col overflow-hidden">
                    <div className="flex flex-col gap-2 border-b border-border px-3 py-2">
                      <DataTableToolbar
                        columns={vsColumns}
                        filters={vsTable.filters}
                        onFiltersChange={vsTable.setFilters}
                        sorts={vsTable.sorts}
                        onSortsChange={vsTable.setSorts}
                        visibleIds={vsTable.visibleIds}
                        onVisibleIdsChange={vsTable.setVisibleIds}
                        onResetColumns={vsTable.resetColumns}
                        onResetAll={() => { vsTable.resetAll(); setVsSearch(''); }}
                        searchValue={vsSearch}
                        onSearchChange={(v) => { setVsSearch(v); vsTable.setPage(0); }}
                        searchPlaceholder={t('terminology.vsSearchPlaceholder')}
                      />
                      <ActiveFilterChips columns={vsColumns} filters={vsTable.filters} onChange={vsTable.setFilters} />
                    </div>
                    {/* The wrapper must fill, and this parent must be a FLEX column for that to
                        mean anything — as a plain block it left the table content-height. */}
                    <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
                      {/* Rendered only when populated: an empty table's seven header cells force
                          intrinsic width and scroll the pane sideways on a phone. */}
                      {vsView.rows.length > 0 && (
                      <Table wrapperClassName="min-h-0 flex-1">
                        <TableHeader className="sticky top-0 z-10 bg-background">
                          <TableRow>
                            {vsTable.visibleColumns.map((c) => <TableHead key={c.id} className={c.headClassName}>{t(c.labelKey)}</TableHead>)}
                            <TableHead className="w-12" />
                          </TableRow>
                        </TableHeader>
                        <TableBody className="[&_tr:last-child]:border-b">
                          {vsView.rows.map((vs) => (
                            <TableRow key={vs.id} className="cursor-pointer transition-colors hover:bg-[rgba(70,130,180,0.08)]" onClick={() => void openValueSet(vs.id)}>
                              {vsTable.visibleColumns.map((c) => <TableCell key={c.id} className={c.cellClassName}>{c.accessor(vs)}</TableCell>)}
                              <TableCell onClick={(e) => e.stopPropagation()}>
                                <DropdownMenu>
                                  <DropdownMenuTrigger asChild><Button variant="ghost" size="icon" className="h-7 w-7" aria-label={t('common.actions')}><MoreHorizontal className="h-4 w-4" /></Button></DropdownMenuTrigger>
                                  <DropdownMenuContent align="end">
                                    <DropdownMenuItem onClick={() => void openValueSet(vs.id)}>{vs.immutable ? t('common.view') : t('common.edit')}</DropdownMenuItem>
                                    <DropdownMenuItem onClick={() => void handleValueSetDuplicate(vs.id)}>{t('common.duplicate')}</DropdownMenuItem>
                                    <DropdownMenuItem onSelect={() => { downloadValueSetExport(vs.id).catch((e) => toast.error(e instanceof Error ? e.message : String(e))); }}>{t('common.export')}</DropdownMenuItem>
                                    {!vs.immutable && (<><DropdownMenuSeparator /><DropdownMenuItem className="text-destructive focus:text-destructive" onClick={() => handleValueSetDelete(vs)}>{t('common.delete')}</DropdownMenuItem></>)}
                                  </DropdownMenuContent>
                                </DropdownMenu>
                              </TableCell>
                            </TableRow>
                          ))}
                        </TableBody>
                      </Table>
                      )}
                      {vsView.rows.length === 0 && (
                        <StripedEmpty className="flex-1">{t('terminology.vsNoMatch')}</StripedEmpty>
                      )}
                    </div>
                    <TablePagination
                      page={vsTable.page}
                      pageSize={vsTable.pageSize}
                      total={vsView.total}
                      onPageChange={vsTable.setPage}
                      onPageSizeChange={vsTable.setPageSize}
                    />
                  </div>
                )}

                {/* Drilled terms pane */}
                {selectedSystemId && (
                  <div className="flex flex-1 flex-col overflow-hidden">
                    <div className="flex items-center gap-2 border-b border-border px-3 py-2">
                      <Button
                        variant="ghost"
                        size="sm"
                        className="h-7 text-xs"
                        onClick={() => setSelectedSystemId('')}
                      >
                        ← {t('terminology.page.codeSystems')}
                      </Button>
                    </div>
                    <TermsTable
                      systemId={selectedSystem!.id}
                      reloadKey={termsReloadKey}
                      onOpenTerm={(t) => {
                        setEditingTerm(t);
                        setTermDialogOpen(true);
                      }}
                    />
                  </div>
                )}
              </>
            )}
          </div>
        </div>

        {/* ── Dialogs ──────────────────────────────────────────────────────── */}
        <PublisherDialog
          open={publisherDialogOpen}
          publisher={editingPublisher}
          onOpenChange={setPublisherDialogOpen}
          onSaved={(p) => {
            setPublisherDialogOpen(false);
            void reload().then(() => setSelectedPublisherId(p.id));
          }}
        />

        <CodingSystemDialog
          open={systemDialogOpen}
          system={editingSystem}
          defaultPublisherId={selectedPublisherId}
          onOpenChange={setSystemDialogOpen}
          onSaved={() => {
            setSystemDialogOpen(false);
            void reload();
          }}
        />

        <Sheet open={valueSetEditorOpen} onOpenChange={(o) => { if (!o) { setValueSetEditorOpen(false); setEditingValueSet(null); } }}>
          <SheetContent aria-describedby={undefined} className="w-full overflow-y-auto p-0 sm:max-w-2xl">
            <SheetHeader className="border-b border-border px-3 py-2">
              <SheetTitle className="text-sm">{editingValueSet?.title ?? editingValueSet?.url ?? t('terminology.page.newValueSet')}</SheetTitle>
            </SheetHeader>
            {valueSetEditorOpen && (
              <ValueSetBuilder
                key={editingValueSet?.id ?? 'new'}
                valueSet={editingValueSet}
                systems={codingSystems}
                defaultPublisherId={selectedPublisherId}
                onSaved={() => void reload()}
                onCancel={() => {
                  setValueSetEditorOpen(false);
                  setEditingValueSet(null);
                }}
                onExport={(id) => {
                  downloadValueSetExport(id).catch((e) => toast.error(e instanceof Error ? e.message : String(e)));
                }}
                onDelete={(id) => {
                  const vs = valueSets.find((v) => v.id === id);
                  if (vs) handleValueSetDelete(vs);
                }}
                onDuplicate={(id) => void handleValueSetDuplicate(id)}
              />
            )}
          </SheetContent>
        </Sheet>

        <OntologyPickerDialog
          open={!!browseSystem}
          onOpenChange={(o) => {
            if (!o) setBrowseSystem(null);
          }}
          codingSystemId={browseSystem?.id ?? ''}
          systemName={browseSystem?.systemName ?? ''}
          ontologyType={browseSystem ? distributions[browseSystem.id]?.ontologyType : undefined}
          mode="browse"
          onPick={() => {}}
          title={browseSystem ? t('terminology.mappingDialog.browseSystem', { name: browseSystem.systemName }) : undefined}
        />

        <OntologyDistributionDialog
          open={!!distDialogSystem}
          onOpenChange={(o) => {
            if (!o) setDistDialogSystem(null);
          }}
          codingSystemId={distDialogSystem?.id ?? ''}
          systemName={distDialogSystem?.systemName ?? ''}
          onChanged={() => void reload()}
          systemType={activeSection ? publisherSystemType(activeSection.publisher) : null}
          onReingestQueued={() => {
            const st = activeSection ? publisherSystemType(activeSection.publisher) : null;
            if (activeSection && st) {
              startPollingImportJob(activeSection.publisher.id, st);
              toast.success(t('terminology.page.rebuildStarted'));
            }
          }}
        />

        <ImportDistributionDialog
          open={distImportOpen}
          onOpenChange={setDistImportOpen}
          publisherId={distImportPublisherId ?? ''}
          systemType={distImportSystemType}
          onQueued={(jobId) => handleDistributionQueued(jobId)}
        />

        {confirm && (
          <DangerConfirmDialog
            open
            onOpenChange={(o) => {
              if (!o) setConfirm(null);
            }}
            title={confirm.title}
            confirmName={confirm.confirmName}
            confirmLabel={confirm.confirmLabel}
            summary={confirm.summary}
            blocked={confirm.blocked}
            onConfirm={confirm.onConfirm}
          />
        )}

        {termDialogOpen && selectedSystem && (
          <TermDialog
            open
            system={selectedSystem}
            term={editingTerm}
            systems={codingSystems}
            distributions={distributions}
            onOpenChange={setTermDialogOpen}
            onSaved={() => {
              setTermDialogOpen(false);
              setTermsReloadKey((k) => k + 1);
            }}
            onDeleted={() => {
              setTermDialogOpen(false);
              setTermsReloadKey((k) => k + 1);
            }}
          />
        )}
      </div>
    </AppShell>
  );
}

function humanSize(n: number): string {
  if (n < 1024) return `${n} B`;
  const u = ['KB', 'MB', 'GB'];
  let v = n / 1024;
  let i = 0;
  while (v >= 1024 && i < u.length - 1) { v /= 1024; i++; }
  return `${v.toFixed(1)} ${u[i]}`;
}

function ImportDistributionDialog({ open, onOpenChange, publisherId, systemType, onQueued }: {
  open: boolean; onOpenChange: (v: boolean) => void; publisherId: string; systemType: string; onQueued: (jobId: string) => void;
}): JSX.Element {
  const [file, setFile] = useState<File | null>(null);
  const [version, setVersion] = useState('');
  const [accepted, setAccepted] = useState(false);
  const { t } = useTranslation();
  const [busy, setBusy] = useState(false);
  const [pct, setPct] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const [dragOver, setDragOver] = useState(false);
  useEffect(() => { if (open) { setFile(null); setVersion(''); setAccepted(false); setBusy(false); setPct(0); } }, [open]);
  const canImport = !!file && accepted && !busy;
  const handleImport = async (): Promise<void> => {
    if (!canImport || !file) return;
    setBusy(true);
    try {
      const { jobId } = await uploadTerminologyDistribution(publisherId, systemType, file, accepted, version.trim() || null, setPct);
      onQueued(jobId);
    } catch (err: unknown) { toast.error(err instanceof Error ? err.message : String(err)); }
    finally { setBusy(false); }
  };
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent aria-describedby={undefined} className="w-full p-0 sm:max-w-lg">
        <div className="border-b border-border px-4 py-3">
          <DialogTitle className="text-sm">{t('terminology.page.importDistribution')}</DialogTitle>
          <DialogDescription className="mt-1 text-xs text-muted-foreground">
            {t('terminology.page.importDistributionHint')}
          </DialogDescription>
        </div>
        <div className="space-y-4 px-4 py-4">
          <div className="space-y-1.5">
            <Label htmlFor="distFile">{t('terminology.page.distributionZip')}</Label>
            <div
              role="button"
              tabIndex={0}
              onClick={() => inputRef.current?.click()}
              onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); inputRef.current?.click(); } }}
              onDragOver={(e) => { e.preventDefault(); setDragOver(true); }}
              onDragLeave={() => setDragOver(false)}
              onDrop={(e) => {
                e.preventDefault();
                setDragOver(false);
                const f = e.dataTransfer.files?.[0];
                if (f) setFile(f);
              }}
              className={`flex flex-col items-center justify-center gap-1 rounded-md border border-dashed px-4 py-6 text-center text-xs
                ${dragOver ? 'border-primary bg-primary/5' : 'border-border'} cursor-pointer`}
            >
              <Plus className="h-5 w-5 text-muted-foreground" aria-hidden />
              {file ? (
                <span className="text-foreground">
                  {file.name} <span className="text-muted-foreground">({humanSize(file.size)})</span>
                </span>
              ) : (
                <span className="text-muted-foreground">{t('terminology.page.distributionDrop')}</span>
              )}
              <input
                ref={inputRef}
                id="distFile"
                type="file"
                accept=".zip"
                className="sr-only"
                tabIndex={-1}
                onChange={(e) => setFile(e.target.files?.[0] ?? null)}
              />
            </div>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="distVersion">{t('terminology.page.versionOptional')}</Label>
            <Input id="distVersion" value={version} onChange={(e) => setVersion(e.target.value)} placeholder={t('common.forExample', { example: '2.82' })} />
          </div>
          <div className="flex items-start gap-2">
            <Checkbox id="distLicense" checked={accepted} onCheckedChange={(v) => setAccepted(v === true)} />
            <Label htmlFor="distLicense" className="text-xs leading-4">
              {t('terminology.page.licenseAccepted')}
            </Label>
          </div>
          {busy && (
            <div className="space-y-1">
              <div className="h-1.5 w-full overflow-hidden rounded bg-muted">
                <div className="h-full bg-primary transition-[width]" style={{ width: `${Math.round(pct * 100)}%` }} />
              </div>
              <div className="text-xs text-muted-foreground">{t('terminology.page.uploadingPercent', { pct: Math.round(pct * 100) })}</div>
            </div>
          )}
        </div>
        <div className="flex justify-end gap-2 border-t border-border px-4 py-3">
          <Button variant="outline" size="sm" onClick={() => onOpenChange(false)} disabled={busy}>
            {t('common.cancel')}
          </Button>
          <Button size="sm" onClick={() => void handleImport()} disabled={!canImport}>
            {busy ? t('terminology.page.uploading') : t('terminology.page.uploadAndImport')}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
