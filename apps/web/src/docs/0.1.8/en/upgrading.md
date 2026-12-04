# Planned upgrades

<!-- operator-platform -->

Run maintenance on the OpenLDR host, from your installed Compose folder. The examples use `~/Downloads/openldr_ce` on Linux/macOS and `C:\openldr_ce` in PowerShell. Replace these paths with your installation. The blue prompt is already shown by the terminal. Type the command only. Configuration snippets name the file to edit; they are not terminal commands. Pictures are examples, not proof that maintenance succeeded. Sample data is optional.

## Updates planned by central

Central can plan a newer OpenLDR for a site. The desktop app, its launcher, and a Docker server with self-update turned on apply it by themselves, once the site's administrator approves it.

- **Turn self-update on** for a Docker server on Linux by running the installer in the install folder with `--dir <folder> --self-update`. It adds a helper container, `updater`, that has the Docker socket: that is root on this host. Windows and macOS hosts are not supported yet.
- **What the helper does.** It downloads the release's signed `IMAGES` list and checks it, pulls each image by its digest, stops the app services, dumps the internal and warehouse databases (and Keycloak's when its profile is on), swaps the images and install files, and starts the new version. If the new version does not start within 10 minutes, it puts back the old files, the old images and the databases, and starts the old version. The site sees the reason under Central changes.
- **Where the backups are.** The helper keeps the last database dumps in its own Docker volume, `updater-state`, under `backup-<attempt>/`. The api cannot read or write that volume.
- **What it cannot do.** It backs up only databases on the bundled Postgres: a SQL Server, MySQL or other warehouse is refused, and stays a hand update with this guide. It does not back up object storage. A release marked "update by hand" (it needs a new `.env` key or another hand step) is refused, and the reason shows on the site: follow this guide for it.
- **A new version that started, then failed.** The helper rolls back only when the new version never starts. If it started and then stopped working, nothing is rolled back: follow **Recover from a self-update by hand** below.
- Without self-update, a Docker server's update step shows `Self-update is off on this server. Turn it on with install.sh --self-update, or update by hand as the upgrading guide says.` Follow this guide.
- A copy run from source code shows `This copy runs from source code. Update it with git.` Check out the new release tag, install, and start it again.

## Recover from a self-update by hand

Use this when an update applied, then the new version stopped working. The backup is the copy taken just before the update, so work saved since then is lost when you restore it. Run every step from the install folder, and stop at the first error: the services stay stopped until the last step.

1. Stop the helper and every app service. Leave out `keycloak` on an install with local sign-in, here and in step 8.

   ```sh
   docker compose stop updater api studio web gateway keycloak
   ```

2. Back up what is there now, so nothing is lost if you change your mind. The database names are the last part of `INTERNAL_DATABASE_URL` and `TARGET_DATABASE_URL` in `.env`, and `keycloak` with its profile on; change the list if yours differ. Leave out `keycloak` on local sign-in. Each run gets its own folder, and a failed dump stops it.

   ```sh
   mkdir -p recovery && R=$(mktemp -d recovery/run-XXXXXX) && (
     cp .env docker-compose*.yml "$R/" || { echo "STOP: the settings were not copied" >&2; exit 1; }
     for db in openldr openldr_target keycloak; do
       docker compose exec -T postgres pg_dump -U openldr -Fc "$db" > "$R/$db.dump" || { echo "STOP: the dump of $db failed" >&2; exit 1; }
     done
     echo "BACKED UP in $R"
   )
   ```

3. Copy the pre-update backup out of the helper's volume. Its name is your project name followed by `_updater-state`; `attempt.json` names the attempt.

   ```sh
   P=$(grep '^COMPOSE_PROJECT_NAME=' .env | cut -d= -f2)
   docker run --rm -v "${P}_updater-state":/s -v "$PWD/$R":/out alpine sh -c 'cat /s/attempt.json; cp -a /s/backup-* /out/'
   ```

4. Check that backup is whole before anything is changed. `$R/backup-<attempt>/db/` must hold a `.dump` for every database in step 2, and `old/` must hold `.env` and `images.json`. If any is missing, stop: do not use that backup. Then list each archive; a dump that does not list is empty or cut short. A listing is a basic check, not a full restore test:

   ```sh
   (
     for f in "$R"/backup-<attempt>/db/*.dump; do
       docker compose exec -T postgres pg_restore --list < "$f" > /dev/null || { echo "STOP: $f does not read" >&2; exit 1; }
     done
     echo "ALL ARCHIVES READ"
   )
   ```

5. Put the old settings back. Copy `old/.env` over `.env`. Copy each other file in `old/` to its place, using the table below, but not `images.json` or `absent.json`. Then delete the installed file of each name `old/absent.json` lists.

   | File in `old/` | Goes to |
   | --- | --- |
   | `docker-compose.yml`, `docker-compose.updater.yml`, `renew-cert.sh` | the install folder |
   | `garage.toml`, `init-target-db.sql`, `init-keycloak-db.sql` | `config/` |
   | `openldr-realm.json` | `config/keycloak/` |

6. Tag the exact old images again. `old/images.json` lists one image id per service. Use the registry in the restored `.env` (`OPENLDR_REGISTRY`), or `ghcr.io/open-laboratory-data-repository` when it has none:

   ```sh
   docker tag <id> <registry>/openldr-<service>:<old version>
   ```

7. Restore each database into a clean one, and stop at the first error:

   ```sh
   docker compose exec -T postgres dropdb -U openldr --if-exists --force <name>
   docker compose exec -T postgres createdb -U openldr <name>
   docker compose exec -T postgres pg_restore -U openldr --exit-on-error -d <name> < $R/backup-<attempt>/db/<name>.dump
   ```

8. Start the old version without pulling, then the helper:

   ```sh
   docker compose up -d --pull never api studio web gateway keycloak
   docker compose up -d --pull never updater
   ```

## Prepare the release

Schedule downtime. Keep the same project name, environment file and overlays throughout. Preserve the database engine versions. Read release notes before choosing the application release.

### 1. Record the current images and services

Keep the old image IDs and exact tags outside the deployment. All commands below run in this same folder.

```sh
{{operator:upgrade-folder}}
```

![Record the current images and services.](guide:operator-upgrade-folder)

### 2. Save configuration and keys privately

Replace BEFORE_UPGRADE with your backup name. Restrict access. Include every overlay, encryption/signing key, certificate and local data file. This does not back up database or object volumes. Save this guide outside Studio.

```sh
{{operator:upgrade-private-copy}}
```

![Save configuration and keys privately.](guide:operator-upgrade-private-copy)

## Stop writes and wait

Pause senders, sync peers and scheduled writers. Block new traffic. Stop separate CLI jobs and every API replica, including other hosts. Keep writers stopped until all checks finish.

### 1. Allow active work to finish

Merge under services.api on older deployments. Choose a duration covering the longest work. The explicit stop timeout below overrides this value.

```text
{{operator:upgrade-grace}}
```

![Allow active work to finish.](guide:operator-upgrade-grace)

### 2. Stop the old API and inspect shutdown

300 seconds is an example. Timeout, forced kill or exit 137 is not proof of drained work. Investigate interrupted jobs and external effects before continuing.

```sh
{{operator:upgrade-stop}}
```

![Stop the old API and inspect shutdown.](guide:operator-upgrade-stop)

### 3. Stop identity and file-store writers

Use your real service names. On an older MinIO deployment the storage service may be named minio. Keep PostgreSQL running for logical backups. Stop other processes writing these stores too.

```sh
{{operator:upgrade-stores-stop}}
```

![Stop identity and file-store writers.](guide:operator-upgrade-stores-stop)

## Back up and prove restoration

Capture databases, roles and every object bucket or stopped volume from the same period without writes. Never use docker compose down -v. Do not copy a live PostgreSQL data volume as a logical backup.

### 1. Create each PostgreSQL dump

Replace DB_NAME and DB_USER with actual values. Repeat for the internal, analytics and Keycloak databases. For SQL Server/MySQL targets, use their tested native backup procedure separately.

```sh
{{operator:upgrade-dump}}
```

![Create each PostgreSQL dump.](guide:operator-upgrade-dump)

### 2. Copy each dump outside the volumes

The private destination must already exist. Check every exit code. File copying avoids binary redirection through PowerShell.

```sh
{{operator:upgrade-dump-copy}}
```

![Copy each dump outside the volumes.](guide:operator-upgrade-dump-copy)

### 3. Save database roles too

Replace DB_USER. Protect globals.sql because role definitions can contain credentials. Back up every blob bucket or stopped object-store volume with your tested procedure.

```sh
{{operator:upgrade-roles}}
```

![Save database roles too.](guide:operator-upgrade-roles)

### 4. Restore on an isolated destination

Use only an isolated empty target, never production. Restore roles first and resolve bootstrap role conflicts. Copy the dump there before running this example. Archive listing alone proves nothing. Restore blobs, compare checksums and records, decrypt representative secrets with preserved keys, and check record-to-file links. Do not migrate production until these checks pass.

```sh
{{operator:upgrade-restore}}
```

![Restore on an isolated destination.](guide:operator-upgrade-restore)

## Prepare older MinIO installations

Skip this task if already using Garage. Before migration, obtain the target release Compose/config files and merge the old service from your backup. Keep its exact cached image and volume. Preserve old credentials separately.

### 1. Preserve the old source service

Replace every placeholder using the preserved configuration. Use the original volume name instead of miniodata if different. Literal old credentials keep working after the S3 variables change. Do not pull a guessed latest image.

```text
{{operator:upgrade-minio-config}}
```

![Preserve the old source service.](guide:operator-upgrade-minio-config)

### 2. Generate new Garage values

Prefix the 24-character hex result with GK for the access key. Generate separate 64-character hex results for the S3 secret, RPC secret and admin token. Keep them private.

```sh
{{operator:upgrade-garage-key}}
```

![Generate new Garage values.](guide:operator-upgrade-garage-key)

### 3. Write the new storage settings

Replace all placeholders before saving. Include config/garage.toml and the target release Compose files. The new Compose file refuses missing Garage secrets. Do not start the API yet.

```text
{{operator:upgrade-garage-config}}
```

![Write the new storage settings.](guide:operator-upgrade-garage-config)

## Migrate with the pinned API image

Keep databases available and every old writer stopped. Preserve database engine and object-store image versions.

### 1. Pin the chosen application release

Use the concrete release selected from release notes, not the literal placeholder. Do not change the issuer or encryption key.

```text
{{operator:upgrade-version}}
```

![Pin the chosen application release.](guide:operator-upgrade-version)

### 2. Download only the application images

Use all your existing Compose overlays. Keep previous images available for recovery. This does not upgrade PostgreSQL or Garage.

```sh
{{operator:upgrade-pull}}
```

![Download only the application images.](guide:operator-upgrade-pull)

### 3. Run migrations once

Require exit 0 and successful internal and target migrations. This starts no dependency or API listener. On failure, stop. Some changes may already be committed. Never start old binaries against a partially changed schema. Restore matching databases, files, keys and images together if recovery is required.

```sh
{{operator:upgrade-migrate}}
```

![Run migrations once.](guide:operator-upgrade-migrate)

## Copy old objects before reopening writes

Only for the MinIO-to-Garage move. Keep the API stopped. Databases must be available for the maintenance CLI.

### 1. Start the source and target object stores

Use actual service names from the merged Compose configuration. Do not include api in this command.

```sh
{{operator:upgrade-stores}}
```

![Start the source and target object stores.](guide:operator-upgrade-stores)

### 2. Copy and verify the objects

Replace OLD_KEY, OLD_SECRET and SOURCE_BUCKET. Credentials appear in process arguments and shell history. The copy does not change MinIO. Repeat after failure to resume. It skips same-size objects; equal size does not prove equal content. Require successful verification, then compare representative file checksums and opened files. Keep the old volume. Deleting it is an optional later disposal task.

```sh
{{operator:upgrade-storage-copy}}
```

![Copy and verify the objects.](guide:operator-upgrade-storage-copy)

## Installs that use Keycloak

Do this before you start the new compose file. If the `keycloak` service in the `docker-compose.yml` you are moving to has a `profiles` line, add this line to the install's `.env`:

```sh
COMPOSE_PROFILES=keycloak
```

Without it Keycloak does not start, and nobody can sign in. If `.env` already has a `COMPOSE_PROFILES` line, add `keycloak` to it after a comma. Re-running the one-line installer adds the line for you. An install that uses local sign-in has nothing to do here.

## Installs made before Settings > Network

From 0.1.14 the compose file adds a `config/trust` folder for the certificates this OpenLDR trusts, and a `trust-init` service that prepares it. That service runs once before the API and ends. An exited `trust-init` is expected.

You have nothing to do before you start the new compose file. An older `.env` still names the old certificate file, and the API keeps reading it. Settings > Network then shows the trusted certificates and does not let you change them.

To manage them on that page, run the installer again in the install folder. [Environment variables](/docs/environment) says what it moves and what it leaves.

## Saved queries from content packs installed earlier

From this release a saved query can be kept as a dataset, but a query a content pack put there cannot. The upgrade finds each pack query in the audit log, which records every pack install. If the audit log was cleared before the upgrade (Settings, Danger zone), a pack's query cannot be told apart from one a person wrote, and the Query page offers **Save as dataset** for it. Leave such a query as it is, or save a copy under another name and use the copy.

## Check before resuming traffic

Start the new API only after migration and any storage copy pass. Reconcile deliveries and external effects before restoring an older snapshot if traffic was already reopened.

### 1. Start the pinned services and inspect status

Keep the engine versions and overlays unchanged. Read actual logs and representative saved data before reopening incoming traffic.

```sh
{{operator:upgrade-start}}
```

![Start the pinned services and inspect status.](guide:operator-upgrade-start)

### 2. Check health and outstanding work

HTTP 202 means accepted, not completed. Inspect webhook receipts and linked runs. Retry an interrupted logical request only with its original Idempotency-Key and input. Health alone proves neither restored data nor downstream effects.

```sh
{{operator:upgrade-health}}
```

![Check health and outstanding work.](guide:operator-upgrade-health)

### 3. Replace the openldr wrapper

Run this once the images are on the new release. It rewrites only the `openldr` wrapper in this folder, and `openldr.ps1` where the installer writes one. It changes nothing else. Without it, the old wrapper sends no sign-in, and every command that goes through the app answers `Sign in first: openldr login, or set OPENLDR_KEY.` Then sign in with `./openldr login`, or set `OPENLDR_KEY`. On Windows, `.\openldr.ps1` signs in with a key only, so set `OPENLDR_KEY`. See [CLI sign-in and access keys](/docs/cli-access). Neither form was run against a real install. The PowerShell form was not run on Windows.

```sh
{{operator:upgrade-wrapper}}
```

![Replace the openldr wrapper.](guide:operator-upgrade-wrapper)

### 4. Rebuild older warehouse projections only when required

For releases predating result status, the Patient Index or duplicate detection, this fills the added warehouse/index fields. It rewrites the read model and requires --force. It goes through the running app, so sign in first as an account with the `settings.danger_zone` permission. Skip when not required. Keep the verified backup and previous images under your retention policy.

```sh
{{operator:upgrade-reproject}}
```

![Rebuild older warehouse projections only when required.](guide:operator-upgrade-reproject)
