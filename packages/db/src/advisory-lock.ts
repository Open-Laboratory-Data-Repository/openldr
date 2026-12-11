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

/** The few pg.Client members the lock uses, so a test can stand one in. */
export interface LockClient {
  on(event: 'error' | 'end', listener: (err?: Error) => void): unknown;
  connect(): Promise<unknown>;
  query(text: string, values?: unknown[]): Promise<{ rows: Array<Record<string, unknown>> }>;
  end(): Promise<unknown>;
}

/**
 * As `withAdvisoryLock`, but it does not wait: when another session holds `key`, it returns 'busy'
 * without running `fn`. The sync drains use it, so a server and an `openldr sync now` process never
 * drain one direction at once. The connection is its own, outside the pool, with an error listener:
 * a drain waits on the network with this connection idle, and a dropped connection with no listener
 * ended the process (Codex review S4, 2026-12-11). Ending it frees the lock even if the unlock fails.
 */
export async function tryWithAdvisoryLock<T>(
  connectionString: string,
  /** Text is hashed; a number is used as the bigint key itself (the backup lock, found in pg_locks). */
  key: string | number,
  fn: (stillHeld: () => boolean) => Promise<T>,
  newClient: (connectionString: string) => LockClient = (cs) => new pg.Client({ connectionString: cs }),
): Promise<T | 'busy'> {
  const client = newClient(connectionString);
  // A dropped connection frees the lock on the server. Note it, so `fn` can stop (Codex review S2b).
  let held = true;
  client.on('error', () => { held = false; });
  client.on('end', () => { held = false; });
  try {
    await client.connect();
    const k = typeof key === 'number' ? '$1::bigint' : 'hashtext($1)';
    const got = await client.query(`select pg_try_advisory_lock(${k}) as ok`, [key]);
    if (got.rows[0]?.ok !== true) return 'busy';
    try {
      return await fn(() => held);
    } finally {
      await client.query(`select pg_advisory_unlock(${k})`, [key]).catch(() => undefined);
    }
  } finally {
    await client.end().catch(() => undefined);
  }
}
