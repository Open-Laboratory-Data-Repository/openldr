import { createAppContext } from '@openldr/bootstrap';
import { loadConfig } from '@openldr/config';
import { AUDIT_COLUMNS } from '@openldr/table-query';
import { parseWhereFlags } from './table-query-flags';

interface ListOpts {
  actor?: string;
  entity?: string;
  entityType?: string;
  entityId?: string;
  action?: string;
  from?: string;
  to?: string;
  where?: string[];
  sort?: string[];
  limit?: string;
  offset?: string;
  json: boolean;
}

const DEFAULT_LIMIT = 100;
const MAX_LIMIT = 1000;

/** A whole number from `min` to `max`, or null when the text is anything else. */
function whole(text: string, min: number, max: number): number | null {
  if (!/^\d+$/.test(text)) return null;
  const n = Number(text);
  return n >= min && n <= max ? n : null;
}

export async function runAuditList(opts: ListOpts): Promise<number> {
  const parsed = parseWhereFlags(opts.where ?? [], opts.sort ?? [], AUDIT_COLUMNS);
  if (!parsed.ok) {
    process.stderr.write(`audit list failed: ${parsed.error}\n`);
    return 1;
  }
  const limit = opts.limit === undefined ? DEFAULT_LIMIT : whole(opts.limit, 1, MAX_LIMIT);
  if (limit === null) {
    process.stderr.write(`audit list failed: --limit must be a whole number from 1 to ${MAX_LIMIT}\n`);
    return 1;
  }
  const offset = opts.offset === undefined ? 0 : whole(opts.offset, 0, Number.MAX_SAFE_INTEGER);
  if (offset === null) {
    process.stderr.write('audit list failed: --offset must be a whole number, 0 or more\n');
    return 1;
  }
  const ctx = await createAppContext(loadConfig());
  try {
    // One more than asked for, so the command can tell whether entries are left out.
    const found = await ctx.audit.list({
      actorId: opts.actor,
      entityType: opts.entityType ?? opts.entity,
      entityId: opts.entityId,
      action: opts.action,
      from: opts.from,
      to: opts.to,
      filters: parsed.query.filters.length ? parsed.query.filters : undefined,
      sorts: parsed.query.sorts.length ? parsed.query.sorts : undefined,
      limit: limit + 1,
      offset,
    });
    const rows = found.slice(0, limit);
    if (opts.json) {
      process.stdout.write(JSON.stringify(rows, null, 2) + '\n');
    } else {
      const lines = rows.map((r) => `${r.occurredAt}\t${r.actorName}\t${r.action}\t${r.entityType}\t${r.entityId}`);
      process.stdout.write((lines.length ? lines.join('\n') : '(no events)') + '\n');
    }
    // On stderr, so the JSON on stdout stays one array.
    if (found.length > limit) {
      process.stderr.write(`Only ${limit} ${limit === 1 ? 'entry is' : 'entries are'} listed, and there are more. For the next ones add --offset ${offset + limit}, or list up to ${MAX_LIMIT} at once with --limit.\n`);
    }
    return 0;
  } finally {
    await ctx.close();
  }
}
