import pg from 'pg';

/**
 * Runs `fn` holding the PostgreSQL session lock `key`, taken on a connection of its own, outside every
 * pool. The work in `fn` uses the pools as usual. A lock held on a pool connection, with the work
 * needing a second one from the same pool, stopped for good once enough guards held every connection
 * (Codex review of Task 4). Every process (the server, a CLI command) that uses the same key on the
 * same database waits for the others. Ending the connection frees the lock even if the unlock fails.
 */
/** The lock a saved query's dataset save, edit, import replace and delete share, in every process. */
export const queryLockKey = (queryId: string): string => `openldr.query.${queryId}`;

export async function withAdvisoryLock<T>(connectionString: string, key: string, fn: () => Promise<T>): Promise<T> {
  return withAdvisoryLocks(connectionString, [key], fn);
}

/** As `withAdvisoryLock`, for several keys at once, taken in sorted order on one connection, so two
 *  callers locking overlapping sets cannot each hold one the other waits for. */
export async function withAdvisoryLocks<T>(connectionString: string, keys: string[], fn: () => Promise<T>): Promise<T> {
  const ordered = [...new Set(keys)].sort();
  if (ordered.length === 0) return fn();
  const client = new pg.Client({ connectionString });
  // An idle connection the server drops would otherwise throw out of the process.
  client.on('error', () => {});
  await client.connect();
  try {
    for (const key of ordered) await client.query('select pg_advisory_lock(hashtext($1))', [key]);
    return await fn();
  } finally {
    await client.query('select pg_advisory_unlock_all()').catch(() => undefined);
    await client.end().catch(() => undefined);
  }
}
