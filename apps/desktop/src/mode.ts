// Which way the app runs: it holds the lab's data on this PC, or it shows OpenLDR from another PC.

import { join } from 'node:path';
import type { DesktopController } from './controller';
import type { RemoteController } from './remote-controller';

/**
 * What the app does at start. Checked in this order:
 *   1. A saved mode wins.
 *   2. OPENLDR_DESKTOP_SERVER set: 'connect'. For development and tests.
 *   3. Only now is the launcher asked for its data folder. If that folder already holds an install
 *      (its standalone.json exists): 'local'. Otherwise 'ask'.
 *   4. The launcher cannot answer (`dataDir` throws): 'unknown'. The caller starts the launcher
 *      without saving a mode, so the person sees its error and not a question it cannot answer.
 *      0.1.14-rc.1's launcher crashed on start, and a PC holding a lab's data was asked.
 * `dataDir` is called only in step 3, so connect mode never runs the launcher. An install that
 * already holds data never sees the question.
 */
export async function startMode(input: {
  saved: 'local' | 'connect' | undefined;
  envServer: string | undefined;
  dataDir(): Promise<string | undefined>;
  exists(path: string): boolean;
}): Promise<'local' | 'connect' | 'ask' | 'unknown'> {
  if (input.saved !== undefined) return input.saved;
  if (input.envServer !== undefined && input.envServer.trim() !== '') return 'connect';
  let dir: string | undefined;
  try {
    dir = await input.dataDir();
  } catch {
    return 'unknown';
  }
  return dir !== undefined && input.exists(join(dir, 'standalone.json')) ? 'local' : 'ask';
}

/** The running controller, with its mode. Narrow on `mode` before using launcher-only methods. */
export type Running =
  | { mode: 'local'; controller: DesktopController }
  | { mode: 'connect'; controller: RemoteController };
