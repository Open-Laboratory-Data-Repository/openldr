// The openldr-standalone command. Runs from the built bundle, never under the tsx command.

import { spawn } from 'node:child_process';
import { writeSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  STOPPED,
  STOPPED_FORCED,
  USAGE,
  UsageError,
  cliEntryFile,
  dataPaths,
  handleSignals,
  launcherFiles,
  parseCommandLine,
  runCli,
  runStart,
  runStatus,
  runStop,
  type Launcher,
} from './commands.js';
import { installKindFrom } from './environment.js';
import { eventSink } from './events.js';
import { startPostgres, stopLeftoverPostgres } from './postgres.js';
import { ensureTrustFile, startAgain, trustStart, TRUST_RESTARTED } from './trust-start.js';

// After a hangup (the terminal was closed) writes to the terminal fail. A failed write must not
// end the process before the stop has finished: the stop closes the server, waits for Postgres
// and removes the lock, and a crash would skip all of that and leave only the exit hook. So
// write errors are ignored, both the ones a stream emits later and the ones it throws at once.
process.stdout.on('error', () => {});
process.stderr.on('error', () => {});
const write = (stream: NodeJS.WriteStream, line: string): void => {
  try {
    stream.write(`${line}\n`);
  } catch {
    // The terminal is gone. Nothing to tell.
  }
};
const print = (line: string): void => write(process.stdout, line);
const printError = (line: string): void => write(process.stderr, line);
/** Straight to standard error, before the call returns. A crash handler exits right after it. */
const printNow = (line: string): void => {
  try {
    writeSync(2, `${line}\n`);
  } catch {
    // The terminal is gone. Nothing to tell.
  }
};

function messageOf(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

async function start(opts: { dataDir?: string; port: number; host: string; eventsFd?: number; share?: { port: number } }): Promise<void> {
  // First of all, before the control socket, the lock and Postgres: is this process's Node reading
  // the trust file? Node reads it only when a process starts (trust-start.ts).
  const { trustFile } = dataPaths(opts.dataDir);
  const trust = trustStart({ trustFile, envValue: process.env.NODE_EXTRA_CA_CERTS, alreadyRestarted: process.env[TRUST_RESTARTED] === '1' });
  if (trust !== 'outside') {
    try {
      ensureTrustFile(trustFile);
    } catch (err) {
      printError(messageOf(err));
      process.exit(1);
    }
  }
  if (trust === 'again') {
    // Nothing has been started here. The second process is the launcher, and owns the stop.
    let code: number;
    try {
      code = await startAgain({ trustFile, argv: process.argv.slice(1), eventsFd: opts.eventsFd });
    } catch (err) {
      printError(messageOf(err));
      code = 2;
    }
    process.exit(code);
  }

  const signals = handleSignals({ source: process, print, exit: (code) => process.exit(code) });
  const { eventsFd, ...rest } = opts;
  // With 'outside', the person named a file of their own, and the list is read-only.
  const startOpts = trust === 'go' ? { ...rest, trustFile } : rest;
  // A program that runs the launcher reads these. A failed write is ignored, so a reader that has
  // gone cannot end the launcher.
  const emit = eventsFd === undefined ? undefined : eventSink(eventsFd);

  let launcher: Launcher;
  const files = launcherFiles();
  try {
    launcher = await runStart(startOpts, {
      startPostgres,
      stopLeftoverPostgres,
      // Loaded only now, after runStart has set the environment the server reads when it loads.
      startServer: async (cfg, logger) => (await import('@openldr/server/start')).startServer(cfg, logger),
      // Reads only. Opens its own connections and closes them again.
      pendingMigrations: async (cfg) => {
        const { createDbContext } = await import('@openldr/bootstrap');
        const db = await createDbContext(cfg);
        try {
          const { internal, external } = await db.pendingMigrations();
          return [...internal.map((n) => `internal:${n}`), ...external.map((n) => `external:${n}`)];
        } finally {
          await db.close();
        }
      },
      print,
      printNow,
      now: () => new Date(),
      ...files,
      cliEntry: cliEntryFile(),
      ...(emit ? { emit } : {}),
      // Central management slice 4. Loaded only when asked, after the environment is set.
      update: {
        pending: async (dataDir) => (await import('@openldr/bootstrap')).pendingUpdateVersion(dataDir, files.appVersion),
      },
    });
  } catch (err) {
    // An error from runStart's main try has been through hideSecrets. Its checks before that try
    // (the studio build, the workflow folder, the data folders) have not, but they run before the
    // control token is made, so they hold no secret.
    printError(messageOf(err));
    emit?.({ event: 'error', message: messageOf(err) });
    // A failed start leaves the server's update check running for a few seconds. Do not wait.
    process.exit(1);
  }

  signals.attach(launcher);
  try {
    const result = await launcher.done;
    print(result === 'clean' ? STOPPED : STOPPED_FORCED);
    const update = launcher.updateTo();
    emit?.({ event: 'stopped', result, ...(update ? { update } : {}) });
    // Central management slice 4: a launcher on its own runs the update itself (the desktop app runs
    // it for a launcher it started). It then exits, and the helper starts the new version.
    if (update) {
      const { currentSystem, defaultRunUpdateDeps, recordUpdateFailure, runUpdate } = await import('@openldr/self-update');
      const { updateAfterStop } = await import('./update-after-stop.js');
      const standaloneDir = resolve(dirname(fileURLToPath(import.meta.url)), '..');
      const argv = process.argv.slice(2);
      await updateAfterStop({
        run: (input) => runUpdate(defaultRunUpdateDeps(), input, () => {}),
        restart: (args) => {
          spawn(process.execPath, [...process.execArgv, process.argv[1]!, ...args], { detached: true, stdio: 'ignore', env: process.env }).unref();
        },
        print,
        recordFailure: (dataDir, version, error) => recordUpdateFailure(dataDir, version, error),
      }, {
        version: update, installKind: installKindFrom(process.env), dataDir: launcher.dataDir, system: currentSystem(),
        platform: process.platform, standaloneDir, argv, pid: process.pid,
      });
    }
  } catch (err) {
    // A stop that left something behind is a failure, not a clean stop.
    printError(messageOf(err));
    emit?.({ event: 'error', message: messageOf(err) });
    process.exit(1);
  }
  // Shutdown has finished. Exit now rather than wait for timers the server leaves behind.
  process.exit(0);
}

async function main(): Promise<void> {
  let cmd;
  try {
    cmd = parseCommandLine(process.argv.slice(2));
  } catch (err) {
    if (!(err instanceof UsageError)) throw err;
    printError(err.message);
    printError('');
    printError(USAGE);
    process.exitCode = 2;
    return;
  }
  switch (cmd.command) {
    case 'help':
      print(USAGE);
      return;
    case 'start':
      return start(cmd);
    case 'stop':
      process.exitCode = await runStop(cmd, print);
      return;
    case 'status':
      process.exitCode = await runStatus(cmd, print);
      return;
    case 'cli':
      // The CLI exits by itself once its command has finished, as it does in Docker. With no
      // launcher running, a recovery command starts Postgres for itself and stops it again.
      process.exitCode = await runCli(cmd, print, {
        startPostgres,
        stopLeftoverPostgres,
        now: () => new Date(),
        notice: printError,
        signals: process,
        exit: (code) => process.exit(code),
      });
      return;
  }
}

main().catch((err: unknown) => {
  printError(messageOf(err));
  process.exit(1);
});
