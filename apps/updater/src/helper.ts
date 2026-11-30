import type { DockerUpdateOutcome } from './docker-update';

// Central management slice 5: the self-update helper's loop. It runs in the `updater` container that
// docker-compose.updater.yml adds when `install.sh --self-update` turns self-update on.
//
// The heartbeat has its own timer, so an update that takes many minutes (a large dump, a slow pull)
// never makes the api read the helper as stopped (Codex #755 C). Ticks never overlap. After an update
// applied, the helper hands over to the `updater` image of the new version, last of all; a hand-off
// that fails is tried again on the next tick, and no new update starts until it has worked.

export interface HelperDeps {
  /** Makes the shared update folder writable by the api's user (amendment G). */
  prepareVolume(): void;
  /** Writes update/updater.json. */
  heartbeat(): void;
  /** Goes on with an update a restart interrupted. */
  resume(): Promise<DockerUpdateOutcome>;
  /** Runs an update the api asked for, if any. */
  update(): Promise<DockerUpdateOutcome>;
  /** True when this helper is older than the version the install now runs. */
  needsHandOff(): boolean;
  /** Starts the new version's helper in this one's place. */
  handOff(): Promise<void>;
  log(line: string): void;
}

export interface HelperTimings { heartbeatMs: number; tickMs: number }

const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

export function startHelper(d: HelperDeps, t: HelperTimings = { heartbeatMs: 60_000, tickMs: 10_000 }): () => void {
  d.prepareVolume();
  const beat = (): void => {
    try {
      d.heartbeat();
    } catch (e) {
      d.log(`helper: could not write the heartbeat: ${message(e)}`);
    }
  };
  beat();
  const beatTimer = setInterval(beat, t.heartbeatMs);

  let busy = true;
  const run = (work: () => Promise<void>): void => {
    busy = true;
    work()
      .catch((e: unknown) => d.log(`helper: ${message(e)}`))
      .finally(() => { busy = false; });
  };
  const afterUpdate = async (outcome: DockerUpdateOutcome): Promise<void> => {
    if (outcome === 'applied' && d.needsHandOff()) await d.handOff();
  };

  run(async () => afterUpdate(await d.resume()));
  const tickTimer = setInterval(() => {
    if (busy) return;
    run(async () => {
      if (d.needsHandOff()) {
        await d.handOff();
        return;
      }
      await afterUpdate(await d.update());
    });
  }, t.tickMs);

  return () => {
    clearInterval(beatTimer);
    clearInterval(tickTimer);
  };
}

/** The one-off container the old helper starts to replace itself: the new updater image by the
 *  digest IMAGES verified, never pulled, running `main.js handoff` (Codex #788). Not detached: the old
 *  helper waits on it and stays busy until Compose replaces it. Detached, its next tick started a second
 *  one-off, and the two `compose up` runs left the new helper created but never started (live check). */
export function handOffCommand(registry: string, installDir: string, digest: string): string[] {
  return [
    'run', '--rm', '--pull=never',
    '-v', '/var/run/docker.sock:/var/run/docker.sock',
    '-v', `${installDir}:${installDir}`,
    '-e', `OPENLDR_INSTALL_DIR=${installDir}`,
    // Compose then starts the new helper from this exact image, whatever .env's pin says (Codex #792).
    '-e', `OPENLDR_UPDATER_IMAGE=${registry}/openldr-updater@${digest}`,
    `${registry}/openldr-updater@${digest}`, 'node', '/app/main.js', 'handoff',
  ];
}

/** How the helper runs docker compose: from the install folder. Compose reads the relative names in
 *  COMPOSE_FILE against its working folder, not --project-directory, so from `/` an `up` fails with
 *  "stat /docker-compose.yml" (found in the slice 5 live check). */
export function composeInvocation(installDir: string, args: string[]): { file: string; args: string[]; cwd: string } {
  return { file: 'docker', args: ['compose', '--project-directory', installDir, ...args], cwd: installDir };
}

