# Nightly backups

This page sets up a nightly backup of an OpenLDR server, and shows how to restore one. It is for an install made with the installer on Linux or macOS. [Planned upgrades](/docs/upgrading) covers the backup to take before an upgrade.

A backup holds everything needed to rebuild the server:

| File | What it holds |
| --- | --- |
| `openldr.dump` | The main database: records, settings, users, audit. |
| `openldr_target.dump` | The warehouse that reports and queries read. |
| `keycloak.dump` | The Keycloak database, on an install that uses Keycloak. |
| `globals.sql` | The database roles and their passwords. |
| `storage.tar.gz` | The file store: uploaded files, report outputs, plugin files. |
| `install.tar.gz` | `.env`, `config`, `data`, `docker-compose.yml` and the `openldr` launcher. |
| `version.txt` | The OpenLDR release, so a restore runs the same one. |

`.env` holds `SECRETS_ENCRYPTION_KEY` and every password. Without it, a restored server cannot read its stored connector passwords. Keep the backup folder as private as the server.

The databases are copied while the server runs. The file store is stopped for the few seconds its copy takes, so a file upload in those seconds fails. Run the backup at a quiet hour.

## 1. Save the script

Save this file as `openldr-backup.sh` in the installation folder, next to `.env`:

```sh
#!/bin/sh
# Nightly backup of an OpenLDR install. Put this file in the install folder (next to .env) and run it
# from there, or from cron. It writes one dated folder per run and keeps the last OPENLDR_BACKUP_KEEP_DAYS.
set -eu

DIR=$(cd "$(dirname "$0")" && pwd)
DEST=${OPENLDR_BACKUP_DIR:-$DIR/backups}
KEEP_DAYS=${OPENLDR_BACKUP_KEEP_DAYS:-14}
cd "$DIR"

STAMP=$(date +%Y-%m-%d-%H%M%S)
OUT=$DEST/$STAMP
mkdir -p "$OUT"
chmod 700 "$DEST" "$OUT"

# 1. Databases, while the server runs. Each dump is a consistent copy of one database.
DBS=$(docker compose exec -T postgres psql -U openldr -d postgres -Atc \
  "select datname from pg_database where datname in ('openldr', 'openldr_target', 'keycloak') order by 1")
for db in $DBS; do
  docker compose exec -T postgres pg_dump -Fc -U openldr "$db" > "$OUT/$db.dump"
done
docker compose exec -T postgres pg_dumpall --globals-only -U openldr > "$OUT/globals.sql"

# 2. The file store. Garage is stopped for the few seconds the copy takes, and started again
#    even when the copy fails. The copy uses the PostgreSQL image the install already has.
IMAGE=$(docker inspect -f '{{.Config.Image}}' "$(docker compose ps -q postgres)")
docker compose stop storage >/dev/null
trap 'docker compose start storage >/dev/null' EXIT
docker run --rm --volumes-from "$(docker compose ps -aq storage)" -v "$OUT":/backup "$IMAGE" \
  tar czf /backup/storage.tar.gz -C /var/lib/garage .
docker compose start storage >/dev/null
trap - EXIT

# 3. Settings and keys: .env holds SECRETS_ENCRYPTION_KEY and the passwords. Keep this folder private.
#    version.txt records the release, so a restore runs the same one.
docker compose exec -T api node -p "require('/app/package.json').version" > "$OUT/version.txt"
tar czf "$OUT/install.tar.gz" --exclude="./$(basename "$DEST")" .env config data docker-compose*.yml openldr

# 4. Mark the run complete, then delete dated runs older than KEEP_DAYS.
touch "$OUT/COMPLETE"
find "$DEST" -mindepth 1 -maxdepth 1 -type d -name '20??-??-??-??????' -mtime +"$KEEP_DAYS" -exec rm -rf {} +

echo "openldr backup OK: $OUT ($(du -sh "$OUT" | cut -f1))"
```

Then make it runnable:

```shell
chmod +x openldr-backup.sh
```

## 2. Run it once by hand

```shell
./openldr-backup.sh
```

It prints `openldr backup OK:` with the new folder and its size, such as `backups/2026-12-04-020000`. The folder holds the files in the table above, and an empty `COMPLETE` file. A run that stops early has no `COMPLETE` file, and the script exits with an error.

Two settings change where and how long:

| Setting | Default | What it does |
| --- | --- | --- |
| `OPENLDR_BACKUP_DIR` | `backups` in the installation folder | Where the dated folders go. |
| `OPENLDR_BACKUP_KEEP_DAYS` | `14` | Folders older than this many days are deleted after a good run. |

On Docker Desktop, the backup folder must be in a folder Docker can share, such as your home folder. The file store copy mounts it into a container.

## 3. Run it every night

Open your crontab with `crontab -e`, and add this line. Use your own installation folder:

```text
0 2 * * * /home/you/openldr_ce/openldr-backup.sh >> /home/you/openldr_ce/backups/backup.log 2>&1
```

It runs at 02:00 every night, and adds each run's output to `backup.log`. Check the log and the newest folder's `COMPLETE` file now and then.

## 4. Copy backups off the server

A backup on the same disk is lost with the disk. Copy the `backups` folder to another machine or to offsite storage every day, with the tool your lab already uses. Keep that copy as private as the server.

## Restore a backup

Restore onto a new server, or into a new folder. Use the dated folder you want, here called `BACKUP`.

### 1. Unpack the installation files

Make an empty folder, then unpack the settings, the configuration and the launcher into it:

```shell
mkdir ~/openldr_ce && cd ~/openldr_ce
tar xzf BACKUP/install.tar.gz
```

Run the same release as the backup:

```shell
sed -i "s/^OPENLDR_VERSION=.*/OPENLDR_VERSION=$(cat BACKUP/version.txt)/" .env
```

On macOS, use `sed -i ''` in place of `sed -i`.

When the original server still runs on the same machine, also change `COMPOSE_PROJECT_NAME`, `GATEWAY_HTTP_PORT` and `GATEWAY_HTTPS_PORT` in `.env`, so the two do not clash.

### 2. Restore the databases

Start PostgreSQL alone, and wait until it is ready:

```shell
docker compose up -d postgres
until docker compose exec -T postgres pg_isready -U openldr; do sleep 2; done
```

Restore the roles, then each database:

```shell
docker compose exec -T postgres psql -U openldr -d postgres < BACKUP/globals.sql
for db in openldr openldr_target keycloak; do
  [ -f BACKUP/$db.dump ] || continue
  docker compose exec -T postgres dropdb -U openldr --if-exists $db
  docker compose exec -T postgres createdb -U openldr $db
  docker compose exec -T postgres pg_restore -U openldr -d $db --exit-on-error < BACKUP/$db.dump
done
```

`role "openldr" already exists` is expected. The other lines restore the rest of the roles.

### 3. Restore the file store

```shell
docker compose create storage
IMAGE=$(docker inspect -f '{{.Config.Image}}' "$(docker compose ps -q postgres)")
docker run --rm --volumes-from "$(docker compose ps -aq storage)" -v "BACKUP":/backup:ro "$IMAGE" \
  tar xzf /backup/storage.tar.gz -C /var/lib/garage
```

Use the full path of the backup folder in `-v`.

### 4. Start and check

```shell
docker compose up -d
./openldr health
./openldr doctor
```

`health` should show every part `up`. In `doctor`, **Secrets key** and **Connectors** should pass: the restored key reads the stored connector passwords. Then sign in to Studio and look at recent records and a report.

## Test a restore every month

A backup you have never restored is not proven. Once a month, restore the newest backup into a new folder on another machine, or on the same one with its own project name and ports, as in step 1 above. Check `health`, `doctor` and a few records, then remove the test with `docker compose down -v` in that folder only.

## Other warehouses

This script backs up the PostgreSQL warehouse that the installer sets up. When the warehouse is SQL Server or MySQL, back it up with that database's own tools, at the same time as this script.

## Windows

This page covers Linux and macOS. A tested version for Windows Server is not ready yet. Until then, use the backup steps in [Planned upgrades](/docs/upgrading) on Windows.
