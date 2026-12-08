import { useCallback, useEffect, useState } from 'react';
import { AlertTriangle, FolderInput, Loader2, RefreshCw, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { useTranslation } from 'react-i18next';
import { LoadFailed } from '../../components/ui/load-failed';
import {
  buildOntology,
  getOntologyDistribution,
  reingestTerminologyDistribution,
  unlinkOntologyDistribution,
  type OntologyBuildProgress,
  type OntologyDistribution,
} from '../../api';
import { Badge } from '../../components/ui/badge';
import { Button } from '../../components/ui/button';
import { ConfirmDialog } from '../../components/ui/confirm-dialog';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from '../../components/ui/dialog';
import { Input } from '../../components/ui/input';
import { Label } from '../../components/ui/label';

interface OntologyDistributionDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  codingSystemId: string;
  systemName: string;
  onChanged?: () => void;
  /** Non-null for upload-managed systems (LOINC/SNOMED/RxNorm). In that mode the dialog rebuilds by
   *  re-ingesting the retained distribution zip instead of exposing the legacy server-path build. */
  systemType?: 'loinc' | 'snomed' | 'rxnorm' | null;
  /** Called with the queued job id after a re-ingest is started, so the page can poll + notify. */
  onReingestQueued?: (jobId: string) => void;
}

type DistState = (OntologyDistribution & { stale: boolean }) | null;

function formatDate(iso: string | null): string {
  if (!iso) return '-';
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleString();
}

function progressLine(progress: OntologyBuildProgress): string {
  return `${progress.phase}: ${progress.processed}${progress.total != null ? `/${progress.total}` : ''}`;
}

export function OntologyDistributionDialog({
  open,
  onOpenChange,
  codingSystemId,
  systemName,
  onChanged,
  systemType,
  onReingestQueued,
}: OntologyDistributionDialogProps): JSX.Element {
  const { t } = useTranslation();
  const uploadManaged = !!systemType;
  const [dist, setDist] = useState<DistState>(null);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [sourcePath, setSourcePath] = useState('');
  const [progress, setProgress] = useState<OntologyBuildProgress | null>(null);
  // The distribution could not be read. Hides "No ontology index yet", which would be a guess.
  const [loadFailed, setLoadFailed] = useState(false);
  const [confirmUnlink, setConfirmUnlink] = useState(false);

  const reload = useCallback(async () => {
    if (!codingSystemId) return;
    setLoading(true);
    try {
      const next = await getOntologyDistribution(codingSystemId);
      setDist(next);
      setSourcePath((prev) => prev || next?.sourcePath || '');
      setLoadFailed(false);
    } catch (e) {
      setLoadFailed(true);
      toast.error(String(e instanceof Error ? e.message : e));
    } finally {
      setLoading(false);
    }
  }, [codingSystemId]);

  useEffect(() => {
    if (!open) return;
    setLoadFailed(false);
    setProgress(null);
    setSourcePath('');
    void reload();
  }, [open, reload]);

  const runBuild = useCallback(
    async (kind: 'build' | 'rebuild') => {
      const trimmedPath = sourcePath.trim();
      if (kind === 'build' && !trimmedPath) return;
      setBusy(true);
      setProgress(null);
      try {
        const { promise } =
          kind === 'rebuild'
            ? buildOntology(codingSystemId, { rebuild: true }, setProgress)
            : buildOntology(codingSystemId, { path: trimmedPath }, setProgress);
        await promise;
        onChanged?.();
        await reload();
      } catch (e) {
        toast.error(String(e instanceof Error ? e.message : e));
      } finally {
        setBusy(false);
        setProgress(null);
      }
    },
    [codingSystemId, onChanged, reload, sourcePath],
  );

  // Upload-managed rebuild: re-ingest the retained zip from the blob store. Hands off to the page's
  // job poll + bell (like an upload), so the dialog just kicks it off and closes.
  const handleReingest = useCallback(async () => {
    setBusy(true);
    try {
      const { jobId } = await reingestTerminologyDistribution(codingSystemId);
      onReingestQueued?.(jobId);
      onOpenChange(false);
    } catch (e) {
      toast.error(String(e instanceof Error ? e.message : e));
    } finally {
      setBusy(false);
    }
  }, [codingSystemId, onOpenChange, onReingestQueued]);

  const handleUnlink = useCallback(async () => {
    setBusy(true);
    try {
      await unlinkOntologyDistribution(codingSystemId);
      onChanged?.();
      onOpenChange(false);
    } catch (e) {
      toast.error(String(e instanceof Error ? e.message : e));
    } finally {
      setBusy(false);
    }
  }, [codingSystemId, onChanged, onOpenChange]);

  const status = dist?.indexStatus ?? 'none';
  const canRebuild = dist && (status === 'ready' || status === 'stale' || status === 'error' || dist.stale);
  const canBuild = sourcePath.trim().length > 0;

  return (
    <>
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent className="w-[560px] p-0">
          <div className="flex flex-col gap-1 border-b border-border px-6 py-0">
            <DialogTitle>{t('terminology.ontology.distributionFor', { system: systemName })}</DialogTitle>
            {/* After a failed read, "no distribution is linked" would be a guess. */}
            {loadFailed && (
              <DialogDescription className="sr-only">{t('terminology.ontologyLoadFailed')}</DialogDescription>
            )}
            {!loadFailed && (status === 'none' || dist === null) && (
              <DialogDescription>{t('terminology.ontology.noneLinked')}</DialogDescription>
            )}
            {!loadFailed && status !== 'none' && dist !== null && (
              <DialogDescription className="sr-only">{t('terminology.ontology.manage')}</DialogDescription>
            )}
          </div>

          {loading ? (
            <div className="flex items-center justify-center py-8 text-muted-foreground">
              <Loader2 className="h-5 w-5 animate-spin" />
            </div>
          ) : (
            <>
            {loadFailed ? (
              <LoadFailed className="min-h-[8rem]" message={t('terminology.ontologyLoadFailed')} />
            ) : (
            <div className="flex flex-col gap-4 px-6 py-5">
              {/* Staleness is judged by whether the source files on disk changed. Upload-managed
                  systems have no persistent source (the extraction dir is deleted after ingest) and
                  always ingest concepts + ontology together, so the check is a false positive there. */}
              {!uploadManaged && dist?.stale && status !== 'error' && (
                <div className="flex items-start gap-2 rounded-md border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs text-amber-700">
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                  <span>{t('terminology.ontology.stale')}</span>
                </div>
              )}
              {status === 'error' && (
                <div className="flex items-start gap-2 rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs text-destructive">
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                  <span>{dist?.indexError ?? 'The ontology build failed.'}</span>
                </div>
              )}

              {status === 'ready' && dist && (
                <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1.5 text-xs">
                  <dt className="text-muted-foreground">{t('common.type')}</dt>
                  <dd>
                    <Badge variant="outline" className="text-[9px] uppercase">
                      {dist.ontologyType}
                    </Badge>
                  </dd>
                  <dt className="text-muted-foreground">{t('terminology.ontology.nodes')}</dt>
                  <dd className="font-mono text-foreground">{dist.nodeCount ?? '-'}</dd>
                  <dt className="text-muted-foreground">{t('terminology.ontology.edges')}</dt>
                  <dd className="font-mono text-foreground">{dist.edgeCount ?? '-'}</dd>
                  <dt className="text-muted-foreground">{t('terminology.ontology.builtAt')}</dt>
                  <dd className="text-foreground">{formatDate(dist.builtAt)}</dd>
                  {/* Source path is an ephemeral extraction dir for uploads — meaningless to show. */}
                  {!uploadManaged && (
                    <>
                      <dt className="text-muted-foreground">{t('terminology.ontology.sourcePath')}</dt>
                      <dd className="break-all font-mono text-foreground">{dist.sourcePath}</dd>
                    </>
                  )}
                </dl>
              )}

              {/* Legacy server-filesystem build — only for systems NOT managed by an upload (manual /
                  CLI / bind-mounted deployments). Upload-managed systems rebuild from the retained zip. */}
              {!uploadManaged && (
                <div className="space-y-2">
                  <Label htmlFor="ontologySourcePath" className="text-xs">
                    {t('terminology.ontology.serverPath')}
                  </Label>
                  <div className="flex gap-2">
                    <Input
                      id="ontologySourcePath"
                      aria-label={t('terminology.ontology.serverPath')}
                      value={sourcePath}
                      onChange={(e) => setSourcePath(e.target.value)}
                      placeholder="D:\\terminology\\loinc"
                      className="h-8 text-xs font-mono"
                      disabled={busy}
                    />
                    <Button
                      size="sm"
                      className="h-8 gap-2 text-xs"
                      disabled={busy || !canBuild}
                      onClick={() => void runBuild('build')}
                    >
                      <FolderInput className="h-3.5 w-3.5" />
                      {t('terminology.ontology.build')}
                    </Button>
                  </div>
                </div>
              )}
              {uploadManaged && !loadFailed && (status === 'none' || dist === null) && (
                <p className="text-xs text-muted-foreground">
                  {/* One sentence, no bold: splitting it around a tag breaks word order in other languages. */}
                  {t('terminology.ontology.noIndexYet')}
                </p>
              )}

              {busy && progress && (
                <div className="flex items-center gap-2 rounded-md border border-primary/30 bg-primary/5 px-3 py-2 text-xs text-primary">
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  <span className="font-mono">{progressLine(progress)}</span>
                </div>
              )}
              {busy && !progress && (
                <div className="flex items-center gap-2 rounded-md border border-primary/30 bg-primary/5 px-3 py-2 text-xs text-primary">
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  <span>{t('terminology.ontology.building')}</span>
                </div>
              )}

            </div>
            )}
            <div className="flex items-center justify-between gap-2 border-t border-border px-6 py-3">
              <Button variant="outline" size="sm" className="h-8 text-xs" onClick={() => onOpenChange(false)}>
                {t('common.close')}
              </Button>
              <div className="flex justify-end gap-2">
                {!loadFailed && (uploadManaged || canRebuild) && (
                  <Button
                    variant="outline"
                    size="sm"
                    className="h-8 gap-2 text-xs"
                    disabled={busy}
                    onClick={() => void (uploadManaged ? handleReingest() : runBuild('rebuild'))}
                  >
                    <RefreshCw className="h-3.5 w-3.5" />
                    {t('terminology.ontology.rebuild')}
                  </Button>
                )}
                {dist && status !== 'none' && (
                  <Button
                    variant="outline"
                    size="sm"
                    className="h-8 gap-2 text-xs text-destructive hover:text-destructive"
                    disabled={busy}
                    onClick={() => setConfirmUnlink(true)}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    {t('terminology.ontology.unlink')}
                  </Button>
                )}
              </div>
            </div>
            </>
          )}
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={confirmUnlink}
        onOpenChange={setConfirmUnlink}
        title={t('terminology.ontology.unlinkTitle')}
        description={`Unlink the ontology distribution for ${systemName}? The source files are not deleted.`}
        confirmLabel="Unlink"
        destructive
        onConfirm={() => {
          setConfirmUnlink(false);
          void handleUnlink();
        }}
      />
    </>
  );
}
