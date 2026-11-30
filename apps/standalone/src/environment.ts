// The environment a standalone server runs with. The launcher sets these keys before it loads the
// server, and passes a copy to loadConfig. The CLI gets the same keys.
//
// Only Linux is tested. The path checks below are unproven on Windows and macOS.

import { isAbsolute } from 'node:path';
import { parseSecretKey } from '@openldr/core';
import type { StandalonePaths, StandaloneState } from './state.js';

export interface EnvironmentInput {
  paths: StandalonePaths;
  state: StandaloneState;
  internalUrl: string;
  targetUrl: string;
  port: number;
  host: string;
  studioDist: string;
  appVersion: string;
  /** The bundle's plain CLI entry, dist/cli.js. The server starts it for a command sent through the app. */
  cliEntry: string;
  /** Which kind of install this is, reported to central: the desktop app, or the launcher on its own. */
  installKind: 'desktop' | 'launcher';
  /** Central management slice 4: the folder holding openldr-release.json, when this launcher runs
   *  from a release that names its own version. Left out when it runs from source code. */
  releaseDir?: string;
  /**
   * Set when OpenLDR is shared on the lab network. The HTTPS front then stands in front of the
   * server on this same machine, so the server trusts forwarded headers from 127.0.0.1 and from
   * nowhere else, and serves this certificate to whoever may download it.
   */
  share?: { certFile: string };
  /**
   * Set when this launcher's Node was started with NODE_EXTRA_CA_CERTS naming this file
   * (trust-start.ts). The server then manages the list of trusted certificates in it. Left out
   * when the person set that variable to a file of their own: the list is then read-only.
   */
  trustFile?: string;
}

/**
 * Builds every key a standalone server needs, and nothing more. It reads nothing from
 * `process.env`, so nothing from the shell or a `.env` file leaks in.
 *
 * Every path is inside the data folder, apart from the studio build and the CLI entry, which ship
 * with the app. CLI_ENTRY names the CLI the server starts for a command sent through the app; the
 * server's own default looks beside its module, which in this bundle is the wrong folder.
 * `TERMINOLOGY_WORK_DIR` is the `work` folder, which `ensureFolders` creates: an ingest makes its
 * own scratch folder there and removes it. Unset, it would fall back to the system temp folder.
 *
 * Throws on unusable input. The message names the field and never its value, since some values
 * are secrets.
 */
/** The public marketplace's raw base URL. */
export const PUBLIC_MARKETPLACE_URL = 'https://raw.githubusercontent.com/Open-Laboratory-Data-Repository/openldr_ce-marketplace/main';

/** The desktop app starts the launcher with OPENLDR_INSTALL_KIND=desktop. Anything else is the
 *  launcher on its own. */
export function installKindFrom(env: Record<string, string | undefined>): 'desktop' | 'launcher' {
  return env.OPENLDR_INSTALL_KIND === 'desktop' ? 'desktop' : 'launcher';
}

export function buildEnvironment(input: EnvironmentInput): Record<string, string> {
  check(input);
  const { paths, state } = input;
  return {
    NODE_ENV: 'production',
    TZ: 'UTC',
    // loadConfig() with no argument, as the CLI commands call it, must not read a `.env` file.
    OPENLDR_SKIP_ENV_FILE: 'true',
    PORT: String(input.port),
    LISTEN_HOST: input.host,
    ROOT_REDIRECT_TO_STUDIO: 'true',
    LOG_LEVEL: 'info',
    LOG_FILE: paths.serverLog,
    AUTH_ADAPTER: 'local',
    AUTH_DEV_BYPASS: 'false',
    BLOB_ADAPTER: 'fs',
    BLOB_DIR: paths.blobs,
    EVENTING_ADAPTER: 'pg',
    TARGET_STORE_ADAPTER: 'pg',
    INTERNAL_DATABASE_URL: input.internalUrl,
    TARGET_DATABASE_URL: input.targetUrl,
    MIGRATE_ON_START: 'true',
    SEED_ON_START: 'false',
    SECRETS_ENCRYPTION_KEY: state.secretsKey,
    PLUGIN_CRASH_LOG_DIR: paths.crash,
    TERMINOLOGY_WORK_DIR: paths.work,
    WEB_DIST_DIR: input.studioDist,
    APP_VERSION: input.appVersion,
    CLI_ENTRY: input.cliEntry,
    OPENLDR_INSTALL_KIND: input.installKind,
    // Slice 4: an approved update writes update/request.json here, and the launcher watches it.
    OPENLDR_DATA_DIR: paths.root,
    ...(input.releaseDir ? { OPENLDR_RELEASE_DIR: input.releaseDir } : {}),
    // The public marketplace, as the Docker installer sets it (install/install.sh). It is added as
    // the default registry whenever the registry list is empty, so a list someone changed stays theirs.
    MARKETPLACE_REGISTRY_URL: PUBLIC_MARKETPLACE_URL,
    ...(input.share ? { TRUST_PROXY: '127.0.0.1', TLS_CERT_PATH: input.share.certFile } : {}),
    ...(input.trustFile !== undefined ? { TRUSTED_CA_FILE: input.trustFile } : {}),
  };
}

function check(input: EnvironmentInput): void {
  const refuse = (field: string, why: string): never => {
    throw new Error(`Cannot build the server environment: ${field} ${why}.`);
  };
  const { port } = input;
  if (!Number.isInteger(port) || port < 1 || port > 65535) refuse('port', 'must be a whole number from 1 to 65535');
  for (const field of ['host', 'internalUrl', 'targetUrl', 'appVersion'] as const) {
    if (input[field] === '') refuse(field, 'is empty');
  }
  try {
    parseSecretKey(input.state.secretsKey);
  } catch {
    refuse('state.secretsKey', 'is not a base64 key of 32 bytes');
  }
  const absolute: Array<[string, string]> = [
    ['paths.root', input.paths.root],
    ['paths.blobs', input.paths.blobs],
    ['paths.crash', input.paths.crash],
    ['paths.work', input.paths.work],
    ['paths.serverLog', input.paths.serverLog],
    ['studioDist', input.studioDist],
    ['cliEntry', input.cliEntry],
    ...(input.share ? [['share.certFile', input.share.certFile] as [string, string]] : []),
    ...(input.trustFile !== undefined ? [['trustFile', input.trustFile] as [string, string]] : []),
  ];
  for (const [field, value] of absolute) {
    if (!isAbsolute(value)) refuse(field, 'must be an absolute path');
  }
}
