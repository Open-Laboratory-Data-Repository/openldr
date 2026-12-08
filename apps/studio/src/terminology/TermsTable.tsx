import { useTranslation } from 'react-i18next';
import { useEffect, useRef, useState } from 'react';
import { MoreHorizontal, Upload, Download, Plus } from 'lucide-react';
import { toast } from 'sonner';
import {
  searchTerms,
  importTerms,
  downloadTermsTemplate,
  deleteTerm,
  type Term,
} from '../api';
import { statusBadgeClass } from './statusBadge';
import { Badge } from '../components/ui/badge';
import { Button } from '../components/ui/button';
import { Input } from '../components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '../components/ui/select';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '../components/ui/table';
import { TablePagination } from '../components/ui/table-pagination';
import { LoadFailed, useLoadErrorToast } from '../components/ui/load-failed';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '../components/ui/dropdown-menu';
import { ConfirmDialog } from '../components/ui/confirm-dialog';

// ── constants ─────────────────────────────────────────────────────────────────

// Radix Select.Item rejects empty-string values, so we use a sentinel for "All".
const ALL_STATUS = '__all__';

// Labels come from terminology.terms.status.<value> (all, ACTIVE, DRAFT, ...).
const STATUS_OPTIONS = [ALL_STATUS, 'ACTIVE', 'DRAFT', 'DEPRECATED', 'DISABLED'] as const;

const DEBOUNCE_MS = 200;

// ── component ─────────────────────────────────────────────────────────────────

export function TermsTable({
  systemId,
  reloadKey,
  onOpenTerm,
}: {
  systemId: string;
  reloadKey?: number;
  onOpenTerm: (term: Term | null) => void;
}): JSX.Element {
  const { t } = useTranslation();
  // ── search/filter state ──────────────────────────────────────────────────────
  const [q, setQ] = useState('');
  const [debouncedQ, setDebouncedQ] = useState('');
  const [status, setStatus] = useState('');
  const [page, setPage] = useState(0);
  const [pageSize, setPageSize] = useState(25);

  // ── data state ───────────────────────────────────────────────────────────────
  const [rows, setRows] = useState<Term[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(false);
  const [localReload, setLocalReload] = useState(0);

  // ── delete confirm state ─────────────────────────────────────────────────────
  const [confirmDelete, setConfirmDelete] = useState<Term | null>(null);

  // ── a failed search ──────────────────────────────────────────────────────────
  // Cleared only by a search that works, so a new page or filter that fails the same way does not
  // toast again. Shown as "could not load", never as "No terms found."
  const [loadError, setLoadError] = useState<string | null>(null);
  useLoadErrorToast(loadError);

  // ── import busy state + hidden file input ────────────────────────────────────
  const [importBusy, setImportBusy] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  // ── debounce q ───────────────────────────────────────────────────────────────
  useEffect(() => {
    const t = setTimeout(() => setDebouncedQ(q), DEBOUNCE_MS);
    return () => clearTimeout(t);
  }, [q]);

  // ── reset page on filter change ───────────────────────────────────────────────
  useEffect(() => {
    setPage(0);
  }, [debouncedQ, status]);

  // ── fetch ────────────────────────────────────────────────────────────────────
  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    searchTerms(systemId, {
      q: debouncedQ || undefined,
      status: status || undefined,
      limit: pageSize,
      offset: page * pageSize,
    })
      .then(({ rows: r, total: t }) => {
        if (!cancelled) {
          setRows(r);
          setTotal(t);
          setLoadError(null);
        }
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          setRows([]);
          setTotal(0);
          setLoadError(err instanceof Error ? err.message : String(err));
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [systemId, debouncedQ, status, page, pageSize, reloadKey, localReload]);

  // ── import handler ────────────────────────────────────────────────────────────
  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    // reset so the same file can be selected again
    e.target.value = '';
    setImportBusy(true);
    try {
      const out = await importTerms(systemId, file);
      toast.success(`${out.imported} ${out.imported === 1 ? 'term' : 'terms'} imported`);
      setLocalReload((n) => n + 1);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : String(err));
    } finally {
      setImportBusy(false);
    }
  };

  // ── delete handler ────────────────────────────────────────────────────────────
  const handleConfirmDelete = async () => {
    if (!confirmDelete) return;
    const code = confirmDelete.code;
    setConfirmDelete(null);
    try {
      await deleteTerm(systemId, code);
      toast.success(t('terminology.terms.deleted', { code }));
      setLocalReload((n) => n + 1);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : String(err));
    }
  };

  // ── render ────────────────────────────────────────────────────────────────────
  return (
    <div className="flex flex-1 flex-col overflow-hidden">
      {/* Toolbar */}
      {/* Below md (phones, small tablets) the row wraps: the search takes a full row, the rest wrap below.
          As one unwrapped row there, the fixed-width controls squeezed the search to nothing. */}
      <div className="flex flex-wrap items-center gap-2 border-b border-border px-3 py-2 md:flex-nowrap">
        <Input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder={t('terminology.terms.search')}
          className="h-8 w-full min-w-0 text-sm md:max-w-md"
        />

        <Select
          value={status === '' ? ALL_STATUS : status}
          onValueChange={(v) => setStatus(v === ALL_STATUS ? '' : v)}
        >
          <SelectTrigger className="h-8 w-40 shrink-0 text-xs">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {STATUS_OPTIONS.map((o) => (
              <SelectItem key={o} value={o}>
                {t(`terminology.terms.status.${o === ALL_STATUS ? 'all' : o}`)}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>

        <div className="hidden flex-1 md:block" />

        {/* Hidden file input for source terminology imports */}
        <input
          ref={fileRef}
          type="file"
          accept=".csv,.txt,.tsv,.rrf,.jsonl,.ndjson,.json"
          className="hidden"
          onChange={(e) => void handleFileChange(e)}
        />

        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="ghost" size="icon" className="h-8 w-8 shrink-0" aria-label={t('terminology.terms.actions')}>
              <MoreHorizontal className="h-4 w-4" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuItem onSelect={() => onOpenTerm(null)}>
              <Plus className="mr-2 h-3.5 w-3.5" />
              {t('terminology.terms.newTerm')}
            </DropdownMenuItem>
            <DropdownMenuItem disabled={importBusy} onSelect={() => fileRef.current?.click()}>
              <Upload className="mr-2 h-3.5 w-3.5" />
              {importBusy ? t('terminology.terms.importing') : t('terminology.terms.importTerms')}
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={() => { downloadTermsTemplate(systemId).catch((e) => toast.error(e instanceof Error ? e.message : String(e))); }}>
              <Download className="mr-2 h-3.5 w-3.5" />
              {t('common.downloadTemplate')}
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>

      {/* Table */}
      <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
        <Table wrapperClassName="min-h-0 flex-1">
          <TableHeader className="sticky top-0 z-10 bg-background">
            <TableRow>
              <TableHead className="w-32 text-xs uppercase tracking-wide">{t('common.code')}</TableHead>
              <TableHead className="text-xs uppercase tracking-wide">{t('common.name')}</TableHead>
              <TableHead className="w-28 text-xs uppercase tracking-wide">{t('terminology.terms.colClass')}</TableHead>
              <TableHead className="w-20 text-xs uppercase tracking-wide">{t('terminology.terms.colUnit')}</TableHead>
              <TableHead className="w-24 text-xs uppercase tracking-wide">{t('common.status')}</TableHead>
              <TableHead className="w-24 text-right text-xs uppercase tracking-wide">{t('terminology.terms.colMappings')}</TableHead>
              <TableHead className="w-12" />
            </TableRow>
          </TableHeader>
          <TableBody className="[&_tr:last-child]:border-b">
            {loading ? (
              <TableRow>
                <TableCell colSpan={7} className="py-8 text-center text-muted-foreground">
                  {t('common.searching')}
                </TableCell>
              </TableRow>
            ) : loadError ? (
              <TableRow className="hover:bg-transparent">
                <TableCell colSpan={7} className="p-0">
                  <LoadFailed />
                </TableCell>
              </TableRow>
            ) : rows.length === 0 ? (
              <TableRow>
                <TableCell colSpan={7} className="py-8 text-center text-muted-foreground">
                  {t('terminology.terms.noneFound')}
                </TableCell>
              </TableRow>
            ) : (
              rows.map((r) => (
                <TableRow
                  key={r.code}
                  className="cursor-pointer transition-colors hover:bg-[rgba(70,130,180,0.08)]"
                  onClick={() => onOpenTerm(r)}
                >
                  <TableCell>
                    <span className="font-mono text-xs text-primary">{r.code}</span>
                  </TableCell>
                  <TableCell>
                    <div className="flex flex-col">
                      <span className="text-foreground">{r.display}</span>
                      {r.shortName && (
                        <div className="text-[11px] text-muted-foreground">{r.shortName}</div>
                      )}
                    </div>
                  </TableCell>
                  <TableCell>
                    {r.class ? (
                      <Badge variant="secondary">{r.class}</Badge>
                    ) : (
                      '—'
                    )}
                  </TableCell>
                  <TableCell>
                    <span className="font-mono text-[11px] text-muted-foreground">
                      {r.unit ?? '—'}
                    </span>
                  </TableCell>
                  <TableCell>
                    <Badge
                      variant="outline"
                      className={statusBadgeClass(r.status)}
                    >
                      {r.status}
                    </Badge>
                  </TableCell>
                  <TableCell className="text-right font-mono text-xs">
                    {r.mappingCount ? (
                      <span className="text-foreground">{r.mappingCount}</span>
                    ) : (
                      <span className="text-muted-foreground">—</span>
                    )}
                  </TableCell>
                  <TableCell onClick={(e) => e.stopPropagation()}>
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
                        <DropdownMenuItem onClick={() => onOpenTerm(r)}>
                          {t('common.view')}
                        </DropdownMenuItem>
                        <DropdownMenuSeparator />
                        <DropdownMenuItem
                          className="text-destructive focus:text-destructive"
                          onClick={() => setConfirmDelete(r)}
                        >
                          {t('common.delete')}
                        </DropdownMenuItem>
                      </DropdownMenuContent>
                    </DropdownMenu>
                  </TableCell>
                </TableRow>
              ))
            )}
          </TableBody>
        </Table>
      </div>

      {/* Pagination */}
      <TablePagination
        page={page}
        pageSize={pageSize}
        total={total}
        onPageChange={setPage}
        onPageSizeChange={(n) => {
          setPageSize(n);
          setPage(0);
        }}
        leftSlot={
          <span className="text-muted-foreground">{t('terminology.terms.termCount', { count: total })}</span>
        }
      />

      {/* Delete confirm dialog — one shared instance */}
      <ConfirmDialog
        open={confirmDelete !== null}
        onOpenChange={(o) => {
          if (!o) setConfirmDelete(null);
        }}
        title={t('terminology.terms.deleteTerm')}
        description={
          confirmDelete
            ? t('terminology.terms.deleteConfirm', { name: confirmDelete.display ?? confirmDelete.code, code: confirmDelete.code })
            : undefined
        }
        confirmLabel="Delete"
        destructive
        onConfirm={() => void handleConfirmDelete()}
      />
    </div>
  );
}
