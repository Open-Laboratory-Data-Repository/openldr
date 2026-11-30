// Central management slice 4: a launcher on its own (no desktop app) that stopped itself for an
// approved OpenLDR update runs the update here, then exits so the helper can swap the folders. The
// desktop app does the same from its own process, so a launcher it started leaves the update to it.
// When the update cannot run, the reason is recorded for the server (runUpdate does that) and
// OpenLDR starts again with the arguments it was started with.

import { resolve } from 'node:path';
import { installLayout, type RunUpdateInput } from '@openldr/self-update';

type DesktopSystem = RunUpdateInput['system'];

export interface UpdateAfterStopDeps {
  run(input: RunUpdateInput): Promise<void>;
  /** Starts this launcher again, detached, with these arguments. */
  restart(argv: string[]): void;
  print(line: string): void;
  /** Records a failed update for the server (recordUpdateFailure), so the launcher stops asking. */
  recordFailure(dataDir: string, version: string, error: string): void;
}

export interface UpdateAfterStopInput {
  version: string;
  installKind: 'desktop' | 'launcher';
  dataDir: string;
  system: DesktopSystem | null;
  platform: NodeJS.Platform;
  /** The launcher's own folder, apps/standalone inside the app folder. */
  standaloneDir: string;
  /** The arguments this launcher was started with, from `start` on. */
  argv: string[];
  pid: number;
}

export async function updateAfterStop(deps: UpdateAfterStopDeps, input: UpdateAfterStopInput): Promise<'desktop' | 'updating' | 'restarted'> {
  if (input.installKind === 'desktop') return 'desktop';
  if (input.system === null) {
    const why = `OpenLDR cannot update itself on this system, so it starts again on the version it has. Update it to ${input.version} by hand.`;
    // Recorded first: the request is still there, and without a result the launcher would stop for
    // it again on its next poll (Codex #731).
    deps.recordFailure(input.dataDir, input.version, why);
    deps.print(why);
    deps.restart(input.argv);
    return 'restarted';
  }
  const l = installLayout(input.system, resolve(input.standaloneDir, '..', '..'));
  try {
    await deps.run({
      version: input.version, system: input.system, platform: input.platform, dataDir: input.dataDir,
      installRoot: l.installRoot, helperDir: l.helperDir, markerRel: l.markerRel, appPid: input.pid,
      start: { command: l.command, args: input.argv }, stop: l.command, appOnly: false,
    });
    deps.print(`OpenLDR stopped to update to ${input.version}. It starts again by itself.`);
    return 'updating';
  } catch (e) {
    deps.print(`The update to ${input.version} did not run: ${e instanceof Error ? e.message : String(e)} OpenLDR starts again on the version it has.`);
    deps.restart(input.argv);
    return 'restarted';
  }
}
