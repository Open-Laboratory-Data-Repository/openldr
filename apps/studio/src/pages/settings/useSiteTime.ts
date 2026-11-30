import { useTranslation } from 'react-i18next';
import { formatDistanceToNow } from 'date-fns';
import { enUS, fr as frDate, pt as ptDate } from 'date-fns/locale';

// Central management slice 1: times on the Sites page and the site report. date-fns needs the app
// language passed in, or "5 minutes ago" comes out English in every locale (see General.tsx).
const DATE_LOCALES = { en: enUS, fr: frDate, pt: ptDate } as const;

export interface SiteTime {
  /** "5 minutes ago", or '-' for no time. */
  ago(iso: string | null): string;
  /** "about 2 hours", with no suffix: an age. */
  age(iso: string): string;
  /** The exact local date and time, for a tooltip or beside the relative one. */
  exact(iso: string | null): string;
}

const parse = (iso: string | null): Date | null => {
  if (!iso) return null;
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? null : d;
};

export function useSiteTime(): SiteTime {
  const { i18n } = useTranslation();
  const locale = DATE_LOCALES[(i18n.resolvedLanguage ?? i18n.language ?? 'en').slice(0, 2) as keyof typeof DATE_LOCALES] ?? enUS;
  return {
    ago: (iso) => {
      const d = parse(iso);
      return d ? formatDistanceToNow(d, { addSuffix: true, locale }) : '-';
    },
    age: (iso) => {
      const d = parse(iso);
      return d ? formatDistanceToNow(d, { locale }) : iso;
    },
    exact: (iso) => {
      const d = parse(iso);
      return d ? d.toLocaleString() : (iso ?? '-');
    },
  };
}
