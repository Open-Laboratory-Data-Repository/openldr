import { useTranslation } from 'react-i18next';
import { Plus, X } from 'lucide-react';
import type { DashboardDataset } from '../../api';
import { Select, SelectTrigger, SelectValue, SelectContent, SelectItem } from '@/components/ui/select';
import { Button } from '@/components/ui/button';
import { pickDataset, numberColumns, addNumber, removeNumber, type DatasetQuery } from './datasetForm.model';

/**
 * The Dataset source of the widget editor (Y2, 2026-12-11): a saved dataset charted as it is. The
 * server writes the query from these names, so no SQL is typed and it works with raw SQL off.
 */
export function DatasetForm({ datasets, value, onChange }: {
  datasets: DashboardDataset[]; value: DatasetQuery; onChange: (q: DatasetQuery) => void;
}) {
  const { t } = useTranslation();
  const ds = datasets.find((d) => d.name === value.dataset);
  const nums = ds ? numberColumns(ds) : [];
  return (
    <div className="grid grid-cols-[auto_1fr] items-center gap-x-4 gap-y-3 p-3 text-sm">
      <span className="text-muted-foreground">{t('widgetEditor.datasetField')}</span>
      <Select value={value.dataset} onValueChange={(name) => onChange(pickDataset(datasets, name))}>
        <SelectTrigger aria-label={t('widgetEditor.datasetField')}><SelectValue placeholder={t('widgetEditor.datasetPick')} /></SelectTrigger>
        <SelectContent>
          {datasets.map((d) => <SelectItem key={d.name} value={d.name}>{d.name}</SelectItem>)}
        </SelectContent>
      </Select>

      <span className="text-muted-foreground">{t('widgetEditor.datasetLabelColumn')}</span>
      <Select value={value.label} onValueChange={(label) => onChange({ ...value, label })}>
        <SelectTrigger aria-label={t('widgetEditor.datasetLabelColumn')}><SelectValue /></SelectTrigger>
        <SelectContent>
          {(ds?.columns ?? []).map((c) => <SelectItem key={c.name} value={c.name}>{c.name}</SelectItem>)}
        </SelectContent>
      </Select>

      {value.values.map((v, i) => (
        <div key={v} className="contents">
          <span className="text-muted-foreground">{t('widgetEditor.datasetNumberColumn', { n: i + 1 })}</span>
          <div className="flex min-w-0 items-center gap-1">
            <Select value={v} onValueChange={(next) => onChange({ ...value, values: value.values.map((x) => (x === v ? next : x)) })}>
              <SelectTrigger className="min-w-0 flex-1" aria-label={t('widgetEditor.datasetNumberColumn', { n: i + 1 })}><SelectValue /></SelectTrigger>
              <SelectContent>
                {nums.filter((n) => n === v || !value.values.includes(n)).map((n) => <SelectItem key={n} value={n}>{n}</SelectItem>)}
              </SelectContent>
            </Select>
            {value.values.length > 1 && (
              <Button variant="ghost" size="icon" className="h-7 w-7 shrink-0" aria-label={t('widgetEditor.datasetRemoveNumber', { name: v })} onClick={() => onChange(removeNumber(value, v))}>
                <X className="h-3.5 w-3.5" />
              </Button>
            )}
          </div>
        </div>
      ))}

      {ds && nums.some((n) => !value.values.includes(n)) && (
        <>
          <span />
          <Button variant="ghost" size="sm" className="justify-self-start" aria-label={t('widgetEditor.datasetAddNumber')} onClick={() => onChange(addNumber(ds, value))}>
            <Plus className="mr-1 h-3.5 w-3.5" />{t('widgetEditor.datasetAddNumber')}
          </Button>
        </>
      )}
    </div>
  );
}
