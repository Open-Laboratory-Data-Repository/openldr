// Central management slice 4: in connect mode the app updates only itself, when the person chooses
// the tray item. Two things here keep that safe (Codex #737):
// - one update at a time. A second click while the first downloads does nothing, so two attempts
//   never write the same request or run two helpers on one install.
// - the new app says it started only once its window has loaded a page. A version whose window
//   cannot load is not kept: the helper waits, then puts the old one back.

export interface AppUpdaterDeps {
  /** The version on offer now, or null. */
  offer(): string | null | undefined;
  /** Downloads and starts the helper. Throws when the update cannot run. */
  run(version: string): Promise<void>;
  /** Ends the app so the helper can swap the folders. */
  exit(): void;
  /** Tells the person why the update did not run. */
  failed(version: string, why: string): void;
  log(line: string): void;
}

/** The tray action. Runs one update at a time; after a success the app exits and stays locked. */
export function createAppUpdater(deps: AppUpdaterDeps): () => Promise<void> {
  let busy = false;
  return async () => {
    if (busy) return;
    const version = deps.offer();
    if (!version) return;
    busy = true;
    try {
      await deps.run(version);
    } catch (err) {
      busy = false;
      const why = err instanceof Error ? err.message : String(err);
      deps.log(`The app update to ${version} did not run: ${why}`);
      deps.failed(version, why);
      return;
    }
    deps.log(`The update helper for ${version} started; the app exits.`);
    deps.exit();
  };
}

/** Marks an app-only update started on the main window's first loaded page, once. */
export function appStartMarker(mark: () => boolean, log: (line: string) => void): { loaded(): void } {
  let done = false;
  return {
    loaded() {
      if (done) return;
      done = true;
      try {
        if (mark()) log('This app started after its update, and its window loaded.');
      } catch (err) {
        log(`Could not mark the app update as started: ${String(err)}`);
      }
    },
  };
}
