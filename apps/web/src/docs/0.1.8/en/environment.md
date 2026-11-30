# Environment variables

<!-- operator-platform -->

Run maintenance on the OpenLDR host, from your installed Compose folder. The examples use `~/Downloads/openldr_ce` on Linux/macOS and `C:\openldr_ce` in PowerShell. Replace these paths with your installation. The blue prompt is already shown by the terminal. Type the command only. Configuration snippets name the file to edit; they are not terminal commands. Pictures are examples, not proof that maintenance succeeded. Sample data is optional.

## Change one API setting

This example changes log verbosity. Plan a short interruption for the API recreation. Values are read at startup. A plain restart does not replace a container’s environment. Do not change keys, issuer or database choice as part of this example.

### 1. Find the installation and hidden environment file

Use your actual installation folder, not the folder on the device reading this guide. Preserve all Compose overlays.

```sh
{{operator:env-folder}}
```

![Find the installation and hidden environment file.](guide:operator-env-folder)

### 2. Keep a private copy

The copy contains secrets too. Keep access restricted and never commit either file. Do not overwrite an existing backup you still need.

```sh
{{operator:env-backup}}
```

![Keep a private copy.](guide:operator-env-backup)

### 3. Edit the existing LOG_LEVEL line

Open .env in your text editor. Set this one value without replacing the whole file or duplicating the key. Use info again when debugging ends. Never rotate SECRETS_ENCRYPTION_KEY casually; existing encrypted connector credentials depend on it.

```text
{{operator:env-loglevel}}
```

![Edit the existing LOG_LEVEL line.](guide:operator-env-loglevel)

### 4. Check Compose syntax without printing secrets

Require exit 0. This checks Compose configuration, not every application value. Avoid pasting full docker compose config output because it can reveal credentials.

```sh
{{operator:env-check}}
```

![Check Compose syntax without printing secrets.](guide:operator-env-check)

### 5. Recreate the affected service

For LOG_LEVEL, recreate api and read its startup log. Gateway or Keycloak settings need their own affected services recreated. Public host and certificate changes also need the Install procedures; changing one variable is insufficient.

```sh
{{operator:env-recreate}}
```

![Recreate the affected service.](guide:operator-env-recreate)

### 6. Read the applied value and health

Expect debug for this example and inspect actual health results. This does not prove a changed integration works. Return to info with the same edit, validation and recreation steps.

```sh
{{operator:env-verify}}
```

![Read the applied value and health.](guide:operator-env-verify)

The reference below describes the installed stack where stated. Code-level defaults can differ: absent MIGRATE_ON_START and SEED_ON_START both default to false in the API schema. The installer sets migrations on and chooses sample seeding from the install options. Essential system definitions are still installed when samples are off. TLS_MODE and LETSENCRYPT_EMAIL record installer choices; editing them does not issue a certificate. Use the Install certificate task.

## Runtime

| Variable | Default | Purpose |
| --- | --- | --- |
| `NODE_ENV` | `production` | Runtime mode. Keep `production` for deployments. |
| `PORT` | `3000` | Internal API port behind the gateway. |
| `LOG_LEVEL` | `info` | Log verbosity (`debug`, `info`, `warn`, `error`). |
| `LISTEN_HOST` | `0.0.0.0` | Address the API listens on. `0.0.0.0` means every network interface. `127.0.0.1` accepts connections from this machine only. |
| `ROOT_REDIRECT_TO_STUDIO` | `false` | When `true`, the server answers `/` with a redirect to `/studio/`. Leave it `false` when the landing site serves `/`. |
| `LOG_FILE` | unset | File the server writes its logs to, instead of standard output. Lines are added to the end, and a missing folder is created. If the file cannot be opened, the server does not start. |
| `OPENLDR_SKIP_ENV_FILE` | unset | Set to `true` to stop the server and the CLI reading a `.env` file. Every setting must then come from the environment. |
| `OPENLDR_VERSION` | `latest` | Image tag the stack pulls and runs. |
| `TRUST_PROXY` | unset | How many proxies in front of the API to trust for the client IP. Set `1` behind the bundled gateway, so audit entries show the real client address. Only set it when a trusted proxy really fronts the API. Otherwise a client can fake its own IP. |

## Public address and TLS

These decide the URL users reach and how the gateway terminates HTTPS. `SERVER_NAME` is
the public hostname. `PUBLIC_ORIGIN` is the full origin used for links and OIDC
redirects. The [installer](/docs/install) sets these from `--server-name` and
`--letsencrypt`.

| Variable | Default | Purpose |
| --- | --- | --- |
| `SERVER_NAME` | `localhost` | Public hostname or domain of this deployment. |
| `PUBLIC_ORIGIN` | `https://localhost` | Full external origin (`https://your.domain`). |
| `GATEWAY_HTTP_PORT` | `80` | Host port the gateway serves HTTP on. |
| `GATEWAY_HTTPS_PORT` | `443` | Host port the gateway serves HTTPS on. |
| `TLS_MODE` | `self-signed` | `self-signed` or a trusted (Let's Encrypt) certificate. |
| `LETSENCRYPT_EMAIL` | unset | Contact email used when issuing a trusted certificate. |

## Database

OpenLDR always uses an internal Postgres application database. The **target (analytics)
warehouse** can be Postgres (default), SQL Server, or MySQL/MariaDB, chosen with
`TARGET_STORE_ADAPTER` (see [Adapters](#adapters)). `TARGET_DATABASE_URL` applies to the
Postgres target. SQL Server and MySQL use their own `MSSQL_*` and `MYSQL_*` variables below.

| Variable | Purpose |
| --- | --- |
| `INTERNAL_DATABASE_URL` | Application database (users, forms, workflows, audit). Always Postgres. |
| `TARGET_DATABASE_URL` | Analytics warehouse the pipelines write to, when `TARGET_STORE_ADAPTER=pg`. |
| `POSTGRES_PASSWORD` | Password for the bundled Postgres container. |

## Adapters

Adapters select the backing implementation for each subsystem. The defaults match the
bundled containers. Change them only when pointing at external infrastructure.

| Variable | Default | Purpose |
| --- | --- | --- |
| `AUTH_ADAPTER` | `keycloak` | Sign-in mode: `local`, `keycloak` or `oidc`. See [Authentication providers](/docs/auth-providers). |
| `BLOB_ADAPTER` | `minio` | Object-storage backend for uploads and artifacts. `minio` selects the S3 adapter, which also works with Garage. `fs` keeps the files in a folder on this machine, named by `BLOB_DIR`. |
| `BLOB_DIR` | unset | Folder that holds the stored files. Required when `BLOB_ADAPTER` is `fs`. |
| `OPENLDR_INSTALL_KIND` | `server` | Which kind of install this is: `desktop`, `launcher` or `server`. The desktop app and the launcher set it. A site with sync on reports it to central. Leave it unset on a Docker install. |
| `OPENLDR_DATA_DIR` | unset | The launcher's data folder. An approved OpenLDR update writes its request here. The desktop app and the launcher set it. Leave it unset on a Docker install. |
| `OPENLDR_RELEASE_DIR` | unset | The folder that holds `openldr-release.json`. The launcher sets it only when it runs from a release. Without it, OpenLDR cannot update itself. |
| `EVENTING_ADAPTER` | `pg` | Event store used by workflow triggers. |
| `TARGET_STORE_ADAPTER` | `pg` | Analytics warehouse engine: `pg`, `mssql`, or `mysql`. |

## Object storage (S3)

The bundled `storage` service runs Garage, an S3-compatible server. Point these at any S3
endpoint to use another one.

| Variable | Default | Purpose |
| --- | --- | --- |
| `S3_ENDPOINT` | `http://storage:3900` | S3 endpoint URL. |
| `S3_REGION` | `us-east-1` | S3 region. |
| `S3_ACCESS_KEY_ID` | generated | Access key. |
| `S3_SECRET_ACCESS_KEY` | generated | Secret key. |
| `S3_BUCKET` | `openldr` | Bucket that holds uploads and artifacts. |
| `S3_FORCE_PATH_STYLE` | `true` | Path-style addressing (required by the bundled storage). |
| `GARAGE_RPC_SECRET` | generated | Garage's internal secret, 64 hex characters. |
| `GARAGE_ADMIN_TOKEN` | generated | Garage's admin API token, 64 hex characters. |

Garage only accepts an access key ID of `GK` followed by 24 hex characters, and a 64-character
hex secret. The installer generates both.

## Authentication (Keycloak / OIDC)

Keycloak is the default. Generic OIDC uses discovery and JWT access tokens. See [Authentication providers](/docs/auth-providers) for setup, administration limits and issuer protection.

| Variable | Purpose |
| --- | --- |
| `IDENTITY_ADMIN_ADAPTER` | `keycloak`, `local` or `none`. Defaults to `keycloak` for Keycloak auth, `local` for local sign-in, `none` for generic OIDC. |
| `OIDC_ISSUER_URL` | Public issuer URL. Required for `keycloak` and `oidc`, not used by `local`. Keep the existing value on upgrade. Later changes block startup. |
| `OIDC_INTERNAL_ISSUER_URL` | Keycloak-only internal realm base URL. Generic OIDC ignores this value. |
| `OIDC_INTERNAL_JWKS_URL` | Explicit internal signing-key endpoint override. Does not change the expected issuer. |
| `TLS_CERT_PATH` | Path to this server's public TLS certificate (PEM). When set, the Sites page can offer it for download so a remote lab can trust a self-signed central. The installer mounts the certificate and sets this automatically. |
| `TRUSTED_CA_FILE` | Path to the one PEM file of extra trusted certificates that OpenLDR manages. It must name the same file as `NODE_EXTRA_CA_CERTS`, which is what Node reads when the server starts. When the two differ, or this one is unset, the list is read-only. A certificate added to the file is used after the next restart. |
| `OIDC_AUDIENCE` | Expected token audience. |
| `OIDC_WEB_CLIENT_ID` | Public client ID the studio app authenticates with. |
| `OIDC_SCOPES` | Scopes the studio app requests. Defaults to `openid profile email`. Must include `openid`. |
| `OIDC_RESOURCE` | Resource URL to request, for providers that need one to issue the API access token. |
| `KC_HOSTNAME` | Public base URL Keycloak advertises. |
| `KEYCLOAK_ADMIN` | Keycloak admin username. |
| `KEYCLOAK_ADMIN_PASSWORD` | Keycloak admin password (generated). |
| `KEYCLOAK_ADMIN_CLIENT_ID` | Client ID used for admin API calls. |
| `KEYCLOAK_ADMIN_CLIENT_SECRET` | Client secret for admin API calls. |

### Manage trusted certificates on an install made before Settings > Network

A new install sets `TRUSTED_CA_FILE` and `NODE_EXTRA_CA_CERTS` to `/etc/openldr/trust/ca.pem`, and Settings > Network manages that file. An older install names `/etc/ssl/central-ca.pem`, and the page shows the list without letting you change it.

Run the installer again in the install folder. It keeps your `.env`, copies the old central certificate into `config/trust/ca.pem` once, and moves the path only when `.env` still holds the old default. A path you chose yourself is left as it is. Then start the stack again with `docker compose up -d`.

On a Docker install the `openldr` command has no terminal, so `openldr trust add` cannot ask its question. Give it `--fingerprint`. With a file and no `--fingerprint`, the command prints the certificate's fingerprint and saves nothing. With `--address` and no `--fingerprint`, it stops before it contacts the server.

## Development-only settings

These exist so local development and end-to-end tests can run without a configured
Keycloak or signed bundles. Never set them in a deployment.

`AUTH_DEV_BYPASS` turns **authentication off**. Any API request without a bearer token is
served as a dev admin. It is **off unless you explicitly set it**, and the server refuses
to start with it enabled under `NODE_ENV=production`. When it is on, Studio shows an
"Authentication bypass active" banner and the server logs a warning at startup.

| Variable | Default | Purpose |
| --- | --- | --- |
| `AUTH_DEV_BYPASS` | `false` | Serve unauthenticated API requests as a dev admin. |
| `AUTH_DEV_USERNAME` | `dev-admin` | Username of the injected dev actor. |
| `AUTH_DEV_ROLES` | `lab_admin` | Roles granted to the injected dev actor. |
| `MARKETPLACE_DEV_ALLOW_UNSIGNED` | `false` | Install marketplace bundles that carry no signature. |

## Secrets

| Variable | Purpose |
| --- | --- |
| `SECRETS_ENCRYPTION_KEY` | Base64 32-byte key that encrypts connector credentials at rest. Generate with `openssl rand -base64 32`. |

## First-run behavior

| Variable | Default | Purpose |
| --- | --- | --- |
| `MIGRATE_ON_START` | `true` | Run database migrations when the API starts. |
| `SEED_ON_START` | `true` | Seed default forms, workflows, and terminology on first boot. |

## Terminology imports

| Variable | Default | Purpose |
| --- | --- | --- |
| `TERMINOLOGY_WORK_DIR` | system temp folder | Folder where an uploaded terminology release is unzipped during import. A full SNOMED CT release needs room for the zip and the unzipped files at once. Point this at a larger disk when the container's temp folder is small. On a Docker install that uses `terminology ontology build` through the app, point it at a folder that survives a new container. Use a Docker volume or a mount the `api` container's user can write. Otherwise `terminology ontology rebuild` fails after an upgrade. Not tested. |
| `CLI_ENTRY` | found beside the server | The CLI entry file the server starts to run a command sent through the app. The Docker image and a checkout need no value. Set it only when the CLI sits somewhere else. When the file cannot be found, such a command gets an answer that names this setting. |
| `CLI_MAX_RUNNING` | `2` | How many commands sent through the app run at once. The rest wait. A command that waits 30 seconds gets "busy". When the value is more than 1, one account may run at most one fewer than this at once. With the default of 2, one account runs one command at a time. |
| `CLI_MAX_UPLOAD_BYTES` | `2147483648` (2 GiB) | The most file bytes one command sent through the app may upload. A bigger upload is refused with a message that names the limit. Uploads are written under `TERMINOLOGY_WORK_DIR`, so that folder needs the room. |

## SQL Server target store

Set only when `TARGET_STORE_ADAPTER=mssql`. On a deployed stack the [installer](/docs/install)
provisions this from its `--mssql-demo` and `--mssql-*` flags. The bare `--profile mssql`
compose profile exists only in the development compose file.

| Variable | Purpose |
| --- | --- |
| `MSSQL_HOST` | SQL Server host. |
| `MSSQL_PORT` | SQL Server port (default `1433`). |
| `MSSQL_DATABASE` | Target database name. |
| `MSSQL_USER` | Login. |
| `MSSQL_PASSWORD` | Password. |
| `MSSQL_ENCRYPT` | `true`/`false`: encrypt the connection. |
| `MSSQL_TRUST_SERVER_CERT` | `true`/`false`: trust a self-signed server certificate. |

## MySQL / MariaDB target store

Set only when `TARGET_STORE_ADAPTER=mysql`. Works with MySQL 8.4+ and MariaDB 11.4+. On a
deployed stack the [installer](/docs/install) provisions this from its `--mysql-demo` and
`--mysql-*` flags.

| Variable | Purpose |
| --- | --- |
| `MYSQL_HOST` | MySQL/MariaDB host. |
| `MYSQL_PORT` | Server port (default `3306`). |
| `MYSQL_DATABASE` | Target database name. |
| `MYSQL_USER` | Login. |
| `MYSQL_PASSWORD` | Password. |
| `MYSQL_SSL` | `true`/`false`: connect over TLS. |
| `MYSQL_SSL_REJECT_UNAUTHORIZED` | `true`/`false`: reject a server certificate that is not trusted. |

## Workflows

> `WORKFLOW_CODE_ENABLED` lets workflow authors run JavaScript with the same access as the
> server itself: its files, network, environment, and secrets. The code runner is not a
> sandbox. Turn it on only when you trust everyone who can edit workflows.

| Variable | Default | Purpose |
| --- | --- | --- |
| `WORKFLOW_CODE_ENABLED` | `false` | Allow Code nodes to run. When off, Code nodes refuse to run. |
| `WORKFLOW_CODE_TIMEOUT_MS` | `5000` | Time limit for one Code node run, in milliseconds. |
| `WORKFLOW_CODE_MEMORY_MB` | `128` | Memory limit for one Code node run, in MB. |
| `WORKFLOW_HTTP_ALLOWLIST` | empty | Comma-separated hostnames the HTTP Request node may call. An administrator adds more in Settings > Network, and the two lists are used together. With both empty, every host is refused, except this OpenLDR itself when its switch in Settings > Network is on. A host named here cannot be removed in the app. |
| `WORKFLOW_FILE_MAX_BYTES` | `52428800` (50 MB) | Largest file accepted by a workflow run upload or webhook body. |
| `WORKFLOW_LOOP_MAX_ITEMS` | `100000` | Most items a single loop node may collect. |
| `WORKFLOW_FILE_ACCESS_ENABLED` | `false` | Allow the Read/Write File node to touch files on the server. |
| `WORKFLOW_FILE_ACCESS_ROOT` | empty | The one folder the Read/Write File node is confined to. The node fails while this is empty. |
| `WORKFLOW_EMAIL_POLL_MIN_SECONDS` | `30` | Shortest poll interval an email trigger may use, in seconds. |
| `WORKFLOW_EMAIL_MAX_PER_POLL` | `50` | Most unread messages an email trigger handles per poll. |

## Facility register import

| Variable | Default | Purpose |
| --- | --- | --- |
| `FACILITY_IMPORT_MAX_UPLOAD_BYTES` | `67108864` (64 MB) | Largest facility register file you can upload. A larger upload is stopped mid-transfer. 64 MB is about 20 times a 13,000-row national register. Values above about 512 MB cannot work. |

## Plugins

| Variable | Default | Purpose |
| --- | --- | --- |
| `PLUGIN_UI_ENABLED` | `true` | Show plugin screens. When `false`, no plugin menu items or screens appear. |
| `PLUGIN_EGRESS_ENABLED` | `true` | Allow plugins to reach the network. When `false`, every plugin network call is refused, whatever the plugin was granted. |
| `PLUGIN_DATA_MAX_DOC_BYTES` | `8388608` (8 MB) | Largest document a plugin may store or send in one call. |
| `PLUGIN_CRASH_LOG_DIR` | `.openldr/crash` | Folder for plugin crash records. The next start copies them into the audit log. |

## Crash-loop protection

If the server crashes `CRASH_LOOP_THRESHOLD` times within `CRASH_LOOP_WINDOW_SEC`, the next
start writes one `system.crash_loop` audit entry and waits before exiting. The wait grows
on each restart, which slows a restart loop instead of letting it spin.

| Variable | Default | Purpose |
| --- | --- | --- |
| `CRASH_LOOP_THRESHOLD` | `5` | Crashes within the window before the protection starts. |
| `CRASH_LOOP_WINDOW_SEC` | `60` | Length of the window, in seconds. |
| `CRASH_LOOP_BACKOFF_MS` | `2000` | First wait before exiting, in milliseconds. |
| `CRASH_LOOP_BACKOFF_CAP_MS` | `60000` | Longest wait, in milliseconds. |

## Marketplace

The two registry variables only seed the first registry, on a first boot that has none.
After that, manage them in the **Registries** view of **Settings > Marketplace**.

| Variable | Default | Purpose |
| --- | --- | --- |
| `MARKETPLACE_REGISTRY_URL` | bundled registry | Remote registry seeded on first boot when no registries exist. |
| `MARKETPLACE_REGISTRY_DIR` | unset | Local registry folder seeded on first boot when `MARKETPLACE_REGISTRY_URL` is unset. Publishing also stages bundles here. |
| `MARKETPLACE_LOCAL_REGISTRY_ROOT` | empty | When set, a local registry added in Settings must be a folder inside this one. |
| `MARKETPLACE_PUBLISH_TOKEN` | unset | GitHub token with write access to the publish repository. Keep it secret. |
| `MARKETPLACE_PUBLISH_REPO` | unset | Repository that receives publish pull requests, as `owner/repo`. |
| `MARKETPLACE_PUBLISH_BRANCH` | `main` | Branch the publish pull requests target. |

Publishing is on only when `MARKETPLACE_PUBLISH_TOKEN`, `MARKETPLACE_PUBLISH_REPO`, and
`MARKETPLACE_REGISTRY_DIR` are all set.

## Distributed sync

| Variable | Default | Purpose |
| --- | --- | --- |
| `OPENLDR_SITE_ID` | unset | Site ID stamped on records this server writes, used when the Site ID on the sync **Settings** tab is empty. The saved setting wins. |
| `SYNC_ALLOW_INSECURE_TRANSPORT` | `false` | Allow sync to a central over plain `http://`. Sync sends a client secret and patient-related data, so only use this on a trusted local network while setting up. `localhost` works without it. |

## Server shutdown

On SIGTERM or SIGINT, the API stops accepting requests and stops queue polling.
It waits for active requests, the claimed queue batch, and the active projection cycle before closing their databases.
Repeated signals do not start another shutdown.
A handler that never returns can keep shutdown waiting indefinitely.
Allow enough time for active imports before the service manager forces termination.
Worker stop still permits later manual drains. Closing the context ends that access.
