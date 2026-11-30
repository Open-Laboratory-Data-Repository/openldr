import { mkdirSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { readUpdateAttempt } from './run-update';

// Central management slice 4: a desktop app in connect mode shows another PC's server. It gets no
// plan, so when that server runs a newer version and the person chooses the tray item, the app
// updates only itself. It writes its own request in its own folder (the same three fields runUpdate
// reads), and the new app, once its window loads, writes the started file the helper's --app-only
// mode waits on.

/** Writes <dir>/update/request.json for an app-only update. */
export function writeAppOnlyRequest(dir: string, r: { attempt: string; version: string; from: string; at: string }): void {
  const folder = join(dir, 'update');
  mkdirSync(folder, { recursive: true });
  const file = join(folder, 'request.json');
  writeFileSync(`${file}.${process.pid}.tmp`, `${JSON.stringify({ attempt: r.attempt, version: r.version, from: r.from, requestedAt: r.at }, null, 2)}\n`, { mode: 0o600 });
  renameSync(`${file}.${process.pid}.tmp`, file);
}

/** Called by the app at start. When an app-only request names this version, writes its started file
 *  and removes the request. True when it did. */
export function markAppStarted(dir: string, running: string): boolean {
  const req = readUpdateAttempt(dir, running);
  if (!req) return false;
  const folder = join(dir, 'update');
  writeFileSync(join(folder, `started-${req.attempt}`), `${new Date().toISOString()}\n`);
  rmSync(join(folder, 'request.json'), { force: true });
  return true;
}
