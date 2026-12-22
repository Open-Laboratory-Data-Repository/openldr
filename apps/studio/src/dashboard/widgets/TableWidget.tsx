import { useTranslation } from 'react-i18next';
import type { ReportResult } from '../../api';
import { Table, TableHeader, TableBody, TableRow, TableHead, TableCell } from '@/components/ui/table';
export function TableWidget({ result }: { result: ReportResult }) {
  const { t } = useTranslation();
  const { columns, rows } = result;
  return (
    // One scroll area, as high as the card: with a second one around it, the sideways scroll bar sat
    // below the last row, out of sight, and a wide table looked cut off.
    <div className="flex h-full flex-col">
      <Table wrapperClassName="min-h-0 flex-1">
        <TableHeader><TableRow>{columns.map((c) => <TableHead key={c.key} className="px-2 sm:px-4">{c.label}</TableHead>)}</TableRow></TableHeader>
        <TableBody>
          {rows.length === 0 ? (
            <TableRow>
              <TableCell colSpan={Math.max(columns.length, 1)} className="py-8 text-center text-sm text-muted-foreground">
                {t('dashboard.ui.noDataToDisplay')}
              </TableCell>
            </TableRow>
          ) : (
            rows.map((r, i) => <TableRow key={i}>{columns.map((c) => <TableCell key={c.key} className="px-2 text-xs sm:px-4 sm:text-sm">{String(r[c.key] ?? '')}</TableCell>)}</TableRow>)
          )}
        </TableBody>
      </Table>
    </div>
  );
}
