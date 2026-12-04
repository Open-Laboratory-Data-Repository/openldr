# Nightly backups

This page sets up a nightly backup of an OpenLDR server, and shows how to restore one and how to test a restore. It is for an install made with the installer on Linux or macOS. [Planned upgrades](/docs/upgrading) covers the backup to take before an upgrade.

A backup holds everything needed to rebuild the server:

| File | What it holds |
| --- | --- |
| `openldr.dump` | The main database: records, settings, users, audit. |
| `openldr_target.dump` | The warehouse that reports and queries read. |
| `keycloak.dump` | The Keycloak database, when the install has one. |
| `globals.sql` | The database roles and their passwords. |
| `storage.tar.gz` | The file store: uploaded files, report outputs, plugin files. |
| `install.tar.gz` | `.env`, `config`, `data`, the Compose files, the `openldr` launcher and `renew-cert.sh`. |
| `version.txt` | The OpenLDR release, so a restore runs the same one. |
| `databases.txt` | The databases this backup holds, so a restore knows what to expect. |

`.env` holds `SECRETS_ENCRYPTION_KEY` and every password. Without it, a restored server cannot read its stored connector passwords. Keep the backup folder as private as the server.

## What a nightly backup can and cannot do

The databases are copied while the server runs. Each database copy is consistent in itself.

The file store is copied a few seconds after the databases, and it is stopped while its copy runs. That stop lasts as long as the copy, which grows with the number of files. An upload during it fails, so run the backup at a quiet hour, and note how long a run takes on your server.

Because the two copies are taken a few seconds apart, a change in between can leave them out of step. For example, a file replaced in those seconds can be missing after a restore, while a record still points to it. Check recent records and files after every restore. When you need a copy with no gap, such as before moving to a new server, stop the server's writers first, as [Planned upgrades](/docs/upgrading) shows.

## 1. Save the backup script

Save this file as `openldr-backup.sh` in the installation folder, next to `.env`:

```sh
#!/bin/sh
# Nightly backup of an OpenLDR install. Put this file in the install folder (next to .env) and run it
# from there, or from cron. It writes one new dated folder per run and keeps the last OPENLDR_BACKUP_KEEP_DAYS.
set -eu

DIR=$(cd "$(dirname "$0")" && pwd)
DEST=${OPENLDR_BACKUP_DIR:-$DIR/backups}
KEEP_DAYS=${OPENLDR_BACKUP_KEEP_DAYS:-14}
cd "$DIR"
[ -f .env ] || { echo "openldr backup: no .env in $DIR" >&2; exit 1; }
# Docker Compose lets shell variables override .env. Clear every name .env sets, so this run always
# backs up the install in this folder.
for k in $(sed -n 's/^\([A-Za-z_][A-Za-z0-9_]*\)=.*/\1/p' .env) COMPOSE_FILE COMPOSE_PROFILES COMPOSE_ENV_FILES; do
  unset "$k"
done
mkdir -p "$DEST"
chmod 700 "$DEST"

# One run at a time: a second run would stop the file store during the first one's copy.
LOCK=$DEST/.running
if ! mkdir "$LOCK" 2>/dev/null; then
  echo "openldr backup: another run holds $LOCK. If no backup is running, remove that folder." >&2
  exit 1
fi
STOPPED=0
cleanup() {
  if [ "$STOPPED" = 1 ]; then docker compose start storage >/dev/null; fi
  rmdir "$LOCK"
}
trap cleanup EXIT

# Always a new folder: a run never writes into an earlier one.
OUT=$DEST/$(date +%Y-%m-%d-%H%M%S)
mkdir "$OUT"
chmod 700 "$OUT"

# 1. Databases, while the server runs. Each dump is a consistent copy of one database.
DBS=$(docker compose exec -T postgres psql -U openldr -d postgres -Atc \
  "select datname from pg_database where datname in ('openldr', 'openldr_target', 'keycloak') order by 1")
NEED="openldr openldr_target"
grep -q '^COMPOSE_PROFILES=.*keycloak' .env && NEED="$NEED keycloak"
for db in $NEED; do
  echo "$DBS" | grep -qx "$db" || { echo "openldr backup: the $db database is missing" >&2; exit 1; }
done
for db in $DBS; do
  docker compose exec -T postgres pg_dump -Fc -U openldr "$db" > "$OUT/$db.dump"
done
echo "$DBS" > "$OUT/databases.txt"
docker compose exec -T postgres pg_dumpall --globals-only -U openldr > "$OUT/globals.sql"

# 2. The file store. Garage is stopped while its volume is copied, and started again even when the
#    copy fails. The copy uses the PostgreSQL image the install already has.
IMAGE=$(docker inspect -f '{{.Config.Image}}' "$(docker compose ps -q postgres)")
docker compose stop storage >/dev/null
STOPPED=1
docker run --rm --volumes-from "$(docker compose ps -aq storage)" -v "$OUT":/backup "$IMAGE" \
  tar czf /backup/storage.tar.gz -C /var/lib/garage .
docker compose start storage >/dev/null
STOPPED=0

# 3. Settings and keys: .env holds SECRETS_ENCRYPTION_KEY and the passwords. Keep this folder private.
#    version.txt records the release, so a restore runs the same one.
docker compose exec -T api node -p "require('/app/package.json').version" > "$OUT/version.txt"
FILES=".env config data openldr"
for f in docker-compose*.yml renew-cert.sh; do [ -f "$f" ] && FILES="$FILES $f"; done
tar czf "$OUT/install.tar.gz" $FILES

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

It prints `openldr backup OK:` with the new folder and its size, such as `backups/2026-12-04-020000`. The folder holds the files in the table above, and an empty `COMPLETE` file.

A run that fails stops, exits with an error, and leaves no `COMPLETE` file. A run never writes into an earlier folder, and only one run works at a time. A second run that starts while one is running refuses, and names the `.running` folder it found. Remove that folder only if no backup is running.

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

A backup on the same disk is lost with the disk. Copy the `backups` folder to another machine or to offsite storage every day, with the tool your lab already uses. Copy only folders that have a `COMPLETE` file. Keep the copy as private as the server.

## Restore a backup

Restore onto a new server, or a rebuilt one, after the old server is gone. To test a restore while the server still runs, use a drill instead, below.

### 1. Save the restore script

Save this file as `openldr-restore.sh` anywhere outside the folder you restore into:

```sh
#!/bin/sh
# Restore an OpenLDR backup into the current folder, which must be empty.
#   openldr-restore.sh /full/path/to/backups/2026-12-04-020000
# For a restore drill, give the drill its own Compose project and ports, so it never touches the
# real install's volumes:
#   OPENLDR_DRILL_PROJECT=openldr-drill OPENLDR_DRILL_HTTP_PORT=8080 OPENLDR_DRILL_HTTPS_PORT=8443 openldr-restore.sh ...
set -eu

fail() { echo "openldr restore: $*" >&2; exit 1; }
[ $# -eq 1 ] || fail "give the backup folder, for example: openldr-restore.sh /srv/backups/2026-12-04-020000"
B=$(cd "$1" && pwd) || fail "no such folder: $1"
DIR=$(pwd)

# 1. Check everything before changing anything.
[ -z "$(ls -A "$DIR")" ] || fail "run it in an empty folder; $DIR is not empty"
[ -f "$B/COMPLETE" ] || fail "$B has no COMPLETE file: that backup did not finish"
for f in globals.sql databases.txt storage.tar.gz install.tar.gz version.txt; do
  [ -s "$B/$f" ] || fail "$B/$f is missing or empty"
done
DBS=$(cat "$B/databases.txt")
NEED="openldr openldr_target"
tar xzOf "$B/install.tar.gz" .env | grep -q '^COMPOSE_PROFILES=.*keycloak' && NEED="$NEED keycloak"
for db in $NEED; do
  echo "$DBS" | grep -qx "$db" || fail "the backup has no $db database, and this install needs it"
done
for db in $DBS; do
  [ -s "$B/$db.dump" ] || fail "$B/$db.dump is missing or empty"
done
if [ -n "${OPENLDR_DRILL_PROJECT:-}" ]; then
  [ -n "${OPENLDR_DRILL_HTTP_PORT:-}" ] && [ -n "${OPENLDR_DRILL_HTTPS_PORT:-}" ] \
    || fail "a drill needs OPENLDR_DRILL_HTTP_PORT and OPENLDR_DRILL_HTTPS_PORT too"
fi
PROJECT=${OPENLDR_DRILL_PROJECT:-$(tar xzOf "$B/install.tar.gz" .env | sed -n 's/^COMPOSE_PROJECT_NAME=//p')}
[ -n "$PROJECT" ] || fail "the backup's .env has no COMPOSE_PROJECT_NAME"
VOLS=$(docker volume ls -q --filter "label=com.docker.compose.project=$PROJECT") \
  || fail "could not list Docker volumes, so it cannot check for the project $PROJECT"
if [ -n "$VOLS" ]; then
  fail "Docker already has volumes for the project $PROJECT. Restore on a machine without it, or run a drill with OPENLDR_DRILL_PROJECT."
fi

# 2. The settings, configuration and launcher, pointed at this folder and the backup's release.
tar xzf "$B/install.tar.gz"
sed -i.orig -e "s|^OPENLDR_VERSION=.*|OPENLDR_VERSION=$(cat "$B/version.txt")|" \
  -e "s|^OPENLDR_INSTALL_DIR=.*|OPENLDR_INSTALL_DIR=$DIR|" .env
if [ -n "${OPENLDR_DRILL_PROJECT:-}" ]; then
  sed -i.orig -e "s|^COMPOSE_PROJECT_NAME=.*|COMPOSE_PROJECT_NAME=$OPENLDR_DRILL_PROJECT|" \
    -e "s|^GATEWAY_HTTP_PORT=.*|GATEWAY_HTTP_PORT=$OPENLDR_DRILL_HTTP_PORT|" \
    -e "s|^GATEWAY_HTTPS_PORT=.*|GATEWAY_HTTPS_PORT=$OPENLDR_DRILL_HTTPS_PORT|" \
    -e "s|^COMPOSE_FILE=.*|COMPOSE_FILE=docker-compose.yml|" .env
fi
rm -f .env.orig
# Docker Compose lets shell variables override .env. Clear every name .env sets, then check that
# Compose now sees the project checked above, before any database is touched.
for k in $(sed -n 's/^\([A-Za-z_][A-Za-z0-9_]*\)=.*/\1/p' .env) COMPOSE_FILE COMPOSE_PROFILES COMPOSE_ENV_FILES; do
  unset "$k"
done
SEEN=$(docker compose config 2>/dev/null | sed -n 's/^name: //p')
[ "$SEEN" = "$PROJECT" ] || fail "Docker Compose sees the project '$SEEN', not $PROJECT. Nothing in the databases was changed."

# 3. The databases: roles first, then each database. Any error stops the restore.
docker compose up -d postgres
until docker compose exec -T postgres pg_isready -U openldr >/dev/null 2>&1; do sleep 2; done
grep -v '^CREATE ROLE openldr;$' "$B/globals.sql" \
  | docker compose exec -T postgres psql -v ON_ERROR_STOP=1 -q -U openldr -d postgres
for db in $DBS; do
  docker compose exec -T postgres dropdb -U openldr --if-exists "$db"
  docker compose exec -T postgres createdb -U openldr "$db"
  docker compose exec -T postgres pg_restore -U openldr -d "$db" --exit-on-error < "$B/$db.dump"
done

# 4. The file store.
docker compose create storage
IMAGE=$(docker inspect -f '{{.Config.Image}}' "$(docker compose ps -q postgres)")
docker run --rm --volumes-from "$(docker compose ps -aq storage)" -v "$B":/backup:ro "$IMAGE" \
  tar xzf /backup/storage.tar.gz -C /var/lib/garage

# 5. Start everything.
docker compose up -d
echo "openldr restore OK in $DIR (project $PROJECT). Now run ./openldr health and ./openldr doctor."
```

### 2. Run it in an empty folder

Make an empty folder for the install, and run the script there with the full path of the dated backup folder:

```shell
mkdir ~/openldr_ce && cd ~/openldr_ce
sh /path/to/openldr-restore.sh /path/to/backups/2026-12-04-020000
```

Before it changes anything, it checks the following, and stops with a message if one is wrong:

- the folder is empty;
- the backup has its `COMPLETE` file and every file it needs;
- the backup holds `openldr` and `openldr_target`, and `keycloak` too when the install signs in with Keycloak, each with a dump that is not empty;
- Docker has no volumes for this install's project already, and Docker answered when asked.

It then unpacks the settings and checks that Docker Compose sees the same project, whatever your shell sets. If it does not, it stops before any database is touched, and leaves only the unpacked settings in the folder.

It then restores the settings and the same release, the roles, each database and the file store, and starts the server. Any error stops it. It ends with `openldr restore OK`.

### 3. Check it

```shell
./openldr health
./openldr doctor
```

`health` should show every part `up`. In `doctor`, **Secrets key** and **Connectors** should pass: the restored key reads the stored connector passwords. Then sign in to Studio and look at recent records, their files and a report.

### 4. Let's Encrypt

An install that uses a Let's Encrypt certificate keeps working with the restored certificate until it expires. To renew it on the new server, run the installer again in the restored folder, with the same `--server-name` and `--letsencrypt` as the first install. It issues the certificate and prints the renewal line to add to cron.

## Test a restore every month

A backup you have never restored is not proven. Once a month, restore the newest backup as a drill.

Run the drill on a machine that cannot reach your central server, your connectors' databases, DHIS2 or other systems your server sends data to. The restored server starts its sync and its connectors with your lab's own identity and passwords, so it must not reach them.

Give the drill its own project name and ports, so it never touches a real install's volumes:

```shell
mkdir ~/openldr-drill && cd ~/openldr-drill
OPENLDR_DRILL_PROJECT=openldr-drill OPENLDR_DRILL_HTTP_PORT=8080 OPENLDR_DRILL_HTTPS_PORT=8443 \
  sh /path/to/openldr-restore.sh /path/to/backups/2026-12-04-020000
```

A drill also leaves out the self-update service. Your shell can still set `COMPOSE_PROJECT_NAME` or `COMPOSE_FILE`, and Docker Compose obeys those before `.env`. So first check, from the drill folder, that Compose sees the drill:

```shell
docker compose config | grep '^name:'
```

It must show `name: openldr-drill`. If it shows another name, an error or nothing, open a new shell without those settings, and check again. Then check `health`, `doctor` and a few records, as in step 3. Do not set up Let's Encrypt renewal in a drill. Then remove it, from the drill folder only. The command names the drill's project and file, so a shell setting cannot point it at another install:

```shell
docker compose -p openldr-drill -f docker-compose.yml down -v
```

That removes the drill's containers and volumes, which belong to the drill's own project.

## Other warehouses

These scripts back up the PostgreSQL warehouse that the installer sets up. When the warehouse is SQL Server or MySQL, back it up with that database's own tools, at the same time as the backup script.

## Windows

This page covers Linux and macOS. A tested version for Windows Server is not ready yet. Until then, use the backup steps in [Planned upgrades](/docs/upgrading) on Windows.
