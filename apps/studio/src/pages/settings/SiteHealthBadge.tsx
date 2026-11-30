import { useTranslation } from 'react-i18next';
import { Badge } from '@/components/ui/badge';
import type { SiteHealth } from '@/api';

// Central management slice 1: one badge for a site's health, on the Sites table and in its report.
const STYLE: Record<SiteHealth, { key: string; className: string; variant?: 'outline' }> = {
  ok: { key: 'sites.healthOk', className: 'border-transparent bg-emerald-500/15 text-emerald-700' },
  warning: { key: 'sites.healthWarning', className: 'border-transparent bg-amber-500/15 text-amber-700' },
  'not-heard-from': { key: 'sites.healthNotHeardFrom', className: 'border-transparent bg-red-500/15 text-red-700' },
  never: { key: 'sites.healthNever', className: 'text-muted-foreground', variant: 'outline' },
};

export function SiteHealthBadge({ health }: { health: SiteHealth }) {
  const { t } = useTranslation();
  const s = STYLE[health];
  return <Badge variant={s.variant} className={s.className}>{t(s.key)}</Badge>;
}
