# Nightly backups

OpenLDR 0.1.25 and later back up a server install by themselves. This page turns on the nightly backup, copies backups off the server, restores one, and tests a restore. For an install older than 0.1.25, use the scripts under [Installs older than 0.1.25](#installs-older-than-0-1-25). [Planned upgrades](/docs/upgrading) covers the backup to take before an upgrade.

The commands below run from the install folder. Sign in first with `./openldr login`, as a user with the **Manage backups** permission. Studio has the same actions in **Settings**, then **Backups**.

## Turn on the nightly backup

```shell
./openldr backup schedule --on --time 02:00 --keep-days 14
./openldr backup schedule
```

The first line turns it on at 02:00 and keeps 14 days of backups. The second shows the schedule. The time is in the lab time zone, set in **Settings**, then **Laboratory**. With no lab time zone, it is UTC.

After each complete backup, OpenLDR removes backups older than the days you keep. The newest complete backup always stays. A failed backup is kept, so you can read why it failed, and is removed with the rest when it is old enough.

## What a backup holds

Each backup is a folder named for the time it started, in UTC, such as `2026-12-11-020005`. It lives in the install's `backups` Docker volume.

| File | What it holds |
| --- | --- |
| `openldr.dump` | The main database: records, settings, users, audit. |
| `openldr_target.dump` | The warehouse that reports and queries read. |
| `keycloak.dump` | The Keycloak database, when the install has one. |
| `globals.sql` | The database roles and their passwords. |
| `databases.txt` | The databases this backup holds. |
| `storage/` and `storage.txt` | The stored files: uploads, report outputs, plugin files, with a size and checksum for each. |
| `install/.env` | The install's settings, keys and passwords. |
| `install/config/trust` | The certificates this install trusts. |
| `version.txt` | The OpenLDR release, so a restore runs the same one. |
| `COMPLETE` | Written last. A backup without it is not complete and cannot be restored. |

`.env` holds `SECRETS_ENCRYPTION_KEY` and every password. Without it, a restored server cannot read its stored connector passwords. Keep every backup as private as the server.

## What a backup can and cannot do

The server keeps running during a backup. Each database copy is consistent in itself. The stored files are copied after the databases, so a file added or replaced in between can be out of step with the records after a restore. Check recent records and files after every restore. When you need a copy with no gap, such as before moving to a new server, stop the server's writers first, as [Planned upgrades](/docs/upgrading) shows.

One backup runs at a time. A second one, by hand or by the schedule, is refused while the first runs.

## Take a backup now

```shell
./openldr backup now
./openldr backup list
```

`now` waits until the backup is complete and prints its name and size. `list` shows every backup, newest first, with the reason for any failure.

## Copy backups off the server

A backup in the `backups` volume is lost with the server. Copy one off at least once a week:

```shell
./openldr backup export 2026-12-11-020005 --out data/2026-12-11-020005.tar
```

The file goes in the install's `data` folder, readable by you only. Copy it to a disk or a machine away from the server, then delete it from `data`. In Studio, **Download** in a backup's row gives the same file.

## Restore a backup

A restore makes a new install from an exported `.tar`, in a new or empty folder. Copy the `.tar` to the new server, then run the installer with `--restore`:

```shell
curl -fsSL https://raw.githubusercontent.com/Open-Laboratory-Data-Repository/openldr/main/install/install.sh \
  | bash -s -- --dir ~/openldr_ce --restore /path/to/2026-12-11-020005.tar
```

On Windows, with Docker Desktop:

```powershell
.\install.ps1 -Dir C:\openldr -Restore C:\path\to\2026-12-11-020005.tar
```

The installer stops with a message, before it changes anything, when:

- the `.tar` has no `COMPLETE` file;
- the folder is not empty;
- Docker already has a database volume for this folder.

It then writes the backup's `.env` with a Compose project name for this folder, puts the trusted certificates back, and starts the release named in the backup's `version.txt`. It starts PostgreSQL alone, restores the roles and each database, starts the file store and puts back every stored file, checking each against its checksum. Any error stops it, with the steps to clean up: in the folder, run the `docker compose -p <project> down -v` it prints, empty the folder, and restore again. The `-p` names this folder's project, so a project name set in your shell cannot point the command at another install. Until then, a plain re-run of the installer refuses the folder. When the restore ends, it starts everything and prints the address.

The release, keys, sign-in and warehouse come from the backup, so `--restore` refuses `--version`, `--auth` and `--target-db`. A backup of an install with the self-update service restores without it. On Linux, add `--self-update` to keep it.

Then check it:

```shell
./openldr health
./openldr doctor
```

`health` should show every part `up`. In `doctor`, **Secrets key** and **Connectors** should pass: the restored key reads the stored connector passwords. Then sign in to Studio and look at recent records, their files and a report.

An install that uses a Let's Encrypt certificate keeps working with the restored certificate until it expires. To renew it on the new server, run the installer again in the restored folder, with the same `--server-name` and `--letsencrypt` as the first install.

## Test a restore every month

A backup you have never restored is not proven. Once a month, restore the newest backup as a drill.

Run the drill on a machine that cannot reach your central server, your connectors' databases, DHIS2 or other systems your server sends data to. The restored server starts its sync and its connectors with your lab's own identity and passwords, so it must not reach them.

Give the drill its own folder and ports:

```shell
curl -fsSL https://raw.githubusercontent.com/Open-Laboratory-Data-Repository/openldr/main/install/install.sh \
  | bash -s -- --dir ~/openldr-drill --http-port 8080 --https-port 8443 --restore /path/to/2026-12-11-020005.tar
```

The folder gives the drill its own Compose project, so it never touches another install's volumes. The ports replace the backup's. A drill never gets the self-update service. Check `health`, `doctor` and a few records, as above. Do not set up Let's Encrypt renewal in a drill. Then remove it, from the drill folder only:

```shell
docker compose -p "$(sed -n 's/^COMPOSE_PROJECT_NAME=//p' .env)" down -v
```

That removes the drill's containers and volumes, which belong to the drill's own project.

## Other warehouses

Backups cover the PostgreSQL that comes with OpenLDR. When the warehouse is SQL Server, MySQL or another PostgreSQL server, a backup is refused. Back that warehouse up with its own tools.

## Installs older than 0.1.25

These scripts back up and restore an install older than 0.1.25. To use the commands above instead, upgrade the install to 0.1.25 or later with that release's `docker-compose.yml`, which adds the `backups` volume.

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

### What a nightly backup can and cannot do

The databases are copied while the server runs. Each database copy is consistent in itself.

The file store is copied a few seconds after the databases, and it is stopped while its copy runs. That stop lasts as long as the copy, which grows with the number of files. An upload during it fails, so run the backup at a quiet hour, and note how long a run takes on your server.

Because the two copies are taken a few seconds apart, a change in between can leave them out of step. For example, a file replaced in those seconds can be missing after a restore, while a record still points to it. Check recent records and files after every restore. When you need a copy with no gap, such as before moving to a new server, stop the server's writers first, as [Planned upgrades](/docs/upgrading) shows.

### 1. Save the backup script

Save this file as `openldr-backup.sh` in the installation folder, next to `.env`:

```sh
#!/bin/sh
# Nightly backup of an OpenLDR install. Put this file in the install folder (next to .env) and run it
# from there, or from cron. It writes one new dated folder per run and keeps the last OPENLDR_BACKUP_KEEP_DAYS.
set -eu

DIR=$(cd "$(dirname "$0")" && pwd)
DEST=${OPENLDR_BACKUP_DIR:-$DIR/backups}
KEEP_DAYS=${OPENLDR_BACKUP_KEEP_DAYS:-14}
case $KEEP_DAYS in
  ''|0*|*[!0-9]*) echo "openldr backup: OPENLDR_BACKUP_KEEP_DAYS must be a whole number of days, 1 or more, not '$KEEP_DAYS'" >&2; exit 1 ;;
esac
cd "$DIR"
# Check the install's own files before anything is dumped or stopped: a backup without them cannot
# be restored.
FILES=".env config data openldr docker-compose.yml"
for f in $FILES; do [ -e "$f" ] || { echo "openldr backup: $f is missing from $DIR" >&2; exit 1; }; done
for f in docker-compose*.yml renew-cert.sh; do
  [ -f "$f" ] && [ "$f" != docker-compose.yml ] && FILES="$FILES $f"
done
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
tar czf "$OUT/install.tar.gz" $FILES

# 4. Mark the run complete, then delete earlier dated runs older than KEEP_DAYS.
touch "$OUT/COMPLETE"
find "$DEST" -mindepth 1 -maxdepth 1 -type d -name '20??-??-??-??????' ! -path "$OUT" -mtime +"$KEEP_DAYS" -exec rm -rf {} +

echo "openldr backup OK: $OUT ($(du -sh "$OUT" | cut -f1))"
```

Then make it runnable:

```shell
chmod +x openldr-backup.sh
```

### 2. Run it once by hand

```shell
./openldr-backup.sh
```

It prints `openldr backup OK:` with the new folder and its size, such as `backups/2026-12-04-020000`. The folder holds the files in the table above, and an empty `COMPLETE` file.

A run that fails stops, exits with an error, and leaves no `COMPLETE` file. A run never writes into an earlier folder, and only one run works at a time. A second run that starts while one is running refuses, and names the `.running` folder it found. Remove that folder only if no backup is running.

Two settings change where and how long:

| Setting | Default | What it does |
| --- | --- | --- |
| `OPENLDR_BACKUP_DIR` | `backups` in the installation folder | Where the dated folders go. |
| `OPENLDR_BACKUP_KEEP_DAYS` | `14` | Folders older than this many days are deleted after a good run. A whole number, 1 or more. |

On Docker Desktop, the backup folder must be in a folder Docker can share, such as your home folder. The file store copy mounts it into a container.

### 3. Run it every night

Open your crontab with `crontab -e`, and add this line. Use your own installation folder:

```text
0 2 * * * /home/you/openldr_ce/openldr-backup.sh >> /home/you/openldr_ce/backups/backup.log 2>&1
```

It runs at 02:00 every night, and adds each run's output to `backup.log`. Check the log and the newest folder's `COMPLETE` file now and then.

### 4. Copy backups off the server

A backup on the same disk is lost with the disk. Copy the `backups` folder to another machine or to offsite storage every day, with the tool your lab already uses. Copy only folders that have a `COMPLETE` file. Keep the copy as private as the server.

### Restore a backup

Restore onto a new server, or a rebuilt one, after the old server is gone. To test a restore while the server still runs, use a drill instead, below.

#### 1. Save the restore script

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
tar tzf "$B/install.tar.gz" | grep -qx openldr \
  || fail "$B was not made on Linux or macOS. Restore it with openldr-restore.ps1 on Windows."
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

#### 2. Run it in an empty folder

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

#### 3. Check it

```shell
./openldr health
./openldr doctor
```

`health` should show every part `up`. In `doctor`, **Secrets key** and **Connectors** should pass: the restored key reads the stored connector passwords. Then sign in to Studio and look at recent records, their files and a report.

#### 4. Let's Encrypt

An install that uses a Let's Encrypt certificate keeps working with the restored certificate until it expires. To renew it on the new server, run the installer again in the restored folder, with the same `--server-name` and `--letsencrypt` as the first install. It issues the certificate and prints the renewal line to add to cron.

### Test a restore every month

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

### Other warehouses

These scripts back up the PostgreSQL warehouse that the installer sets up. When the warehouse is SQL Server or MySQL, back it up with that database's own tools, at the same time as the backup script.

### Windows

On Windows Server, OpenLDR runs inside Linux, as [Windows Server](/docs/windows-server) shows. Use the Linux steps above inside that Linux. The steps below are for an install made with `install.ps1` on a Windows computer with Docker Desktop. A backup holds the same files as above, with the launcher `openldr.ps1` in place of `openldr`. A Windows install has no self-update service and no Let's Encrypt. Restore a backup with the script for the system it was made on: each script refuses a backup from the other.

#### 1. Save the backup script

Save this file as `openldr-backup.ps1` in the install folder, next to `.env`:

```powershell
# Nightly backup of an OpenLDR install on Windows. Put this file in the install folder (next to .env)
# and run it from there, or from Task Scheduler. It writes one new dated folder per run and keeps the
# last OPENLDR_BACKUP_KEEP_DAYS days.
$ErrorActionPreference = 'Stop'
Set-StrictMode -Version 2

function Fail([string]$Message) { [Console]::Error.WriteLine("openldr backup: $Message"); exit 1 }
# Runs docker, returns what it prints, and stops on a failed exit code. Docker writes progress to
# stderr, so stderr alone is not treated as a failure.
function Invoke-Docker {
  $old = $ErrorActionPreference
  $ErrorActionPreference = 'Continue'
  try { $out = & docker @args } finally { $ErrorActionPreference = $old }
  if ($LASTEXITCODE -ne 0) { throw "docker $($args -join ' ') failed with exit code $LASTEXITCODE" }
  $out
}

$Dir = $PSScriptRoot
$Dest = if ($env:OPENLDR_BACKUP_DIR) { $env:OPENLDR_BACKUP_DIR } else { Join-Path $Dir 'backups' }
$KeepText = if ($env:OPENLDR_BACKUP_KEEP_DAYS) { $env:OPENLDR_BACKUP_KEEP_DAYS } else { '14' }
if ($KeepText -notmatch '^[1-9][0-9]{0,4}$') { Fail "OPENLDR_BACKUP_KEEP_DAYS must be a whole number of days, 1 or more, not '$KeepText'" }
$KeepDays = [int]$KeepText
Set-Location -LiteralPath $Dir
# Check the install's own files before anything is dumped or stopped: a backup without them cannot
# be restored.
$Files = @('.env', 'config', 'data', 'openldr.ps1', 'docker-compose.yml')
foreach ($f in $Files) { if (-not (Test-Path -LiteralPath $f)) { Fail "$f is missing from $Dir" } }
$Files += @(Get-ChildItem -Name -Filter 'docker-compose*.yml' | Where-Object { $_ -ne 'docker-compose.yml' })
$EnvText = [IO.File]::ReadAllText((Join-Path $Dir '.env'))

# Docker Compose lets environment variables override .env. Clear every name .env sets, so this run
# always backs up the install in this folder.
$names = [regex]::Matches($EnvText, '(?m)^([A-Za-z_][A-Za-z0-9_]*)=') | ForEach-Object { $_.Groups[1].Value }
foreach ($k in @($names) + 'COMPOSE_FILE', 'COMPOSE_PROFILES', 'COMPOSE_ENV_FILES') {
  Remove-Item -LiteralPath "Env:$k" -ErrorAction SilentlyContinue
}

# The backup folder is readable by this Windows user only. A folder that also lets anyone else in
# is refused, because the backups hold the keys.
New-Item -ItemType Directory -Force -Path $Dest | Out-Null
& icacls $Dest /inheritance:r /grant:r "$($env:USERNAME):(OI)(CI)F" | Out-Null
if ($LASTEXITCODE -ne 0) { Fail "could not make $Dest private" }
$me = [Security.Principal.WindowsIdentity]::GetCurrent().User
$others = @((Get-Acl -LiteralPath $Dest).Access | Where-Object {
  $_.IdentityReference.Translate([Security.Principal.SecurityIdentifier]) -ne $me } | ForEach-Object { "$($_.IdentityReference)" })
if ($others.Count -gt 0) { Fail "$Dest also gives access to $($others -join ', '). Remove that access, or use a folder only you can read." }

# One run at a time: a second run would stop the file store during the first one's copy.
$Lock = Join-Path $Dest '.running'
try { New-Item -ItemType Directory -Path $Lock | Out-Null }
catch { Fail "another run holds $Lock. If no backup is running, remove that folder." }

$Stopped = $false
$Failed = $false
try {
  # Always a new folder: a run never writes into an earlier one.
  $Out = Join-Path $Dest (Get-Date -Format 'yyyy-MM-dd-HHmmss')
  New-Item -ItemType Directory -Path $Out | Out-Null

  # 1. Databases, while the server runs. Each dump is a consistent copy of one database. Dumps are
  #    written inside the container and copied out, so PowerShell never re-encodes them.
  $Dbs = @(Invoke-Docker compose exec -T postgres psql -U openldr -d postgres -Atc `
    "select datname from pg_database where datname in ('openldr', 'openldr_target', 'keycloak') order by 1")
  $Need = @('openldr', 'openldr_target')
  if ($EnvText -match '(?m)^COMPOSE_PROFILES=[^\r\n]*keycloak') { $Need += 'keycloak' }
  foreach ($db in $Need) { if ($Dbs -notcontains $db) { throw "the $db database is missing" } }
  foreach ($db in $Dbs) {
    Invoke-Docker compose exec -T postgres pg_dump -Fc -U openldr -f "/tmp/openldr-backup-$db.dump" $db | Out-Null
    Invoke-Docker compose cp "postgres:/tmp/openldr-backup-$db.dump" (Join-Path $Out "$db.dump") | Out-Null
    Invoke-Docker compose exec -T postgres rm -f "/tmp/openldr-backup-$db.dump" | Out-Null
  }
  Invoke-Docker compose exec -T postgres pg_dumpall --globals-only -U openldr -f /tmp/openldr-backup-globals.sql | Out-Null
  Invoke-Docker compose cp postgres:/tmp/openldr-backup-globals.sql (Join-Path $Out 'globals.sql') | Out-Null
  Invoke-Docker compose exec -T postgres rm -f /tmp/openldr-backup-globals.sql | Out-Null
  [IO.File]::WriteAllText((Join-Path $Out 'databases.txt'), (($Dbs -join "`n") + "`n"))

  # 2. The file store. Garage is stopped while its volume is copied, and started again even when the
  #    copy fails. The copy uses the PostgreSQL image the install already has.
  $pgId = Invoke-Docker compose ps -q postgres
  $Image = Invoke-Docker inspect -f '{{.Config.Image}}' $pgId
  Invoke-Docker compose stop storage | Out-Null
  $Stopped = $true
  $storageId = Invoke-Docker compose ps -aq storage
  Invoke-Docker run --rm --volumes-from $storageId -v "${Out}:/backup" $Image `
    tar czf /backup/storage.tar.gz -C /var/lib/garage . | Out-Null
  Invoke-Docker compose start storage | Out-Null
  $Stopped = $false

  # 3. Settings and keys: .env holds SECRETS_ENCRYPTION_KEY and the passwords. Keep this folder private.
  #    version.txt records the release, so a restore runs the same one.
  $Version = Invoke-Docker compose exec -T api node -p "require('/app/package.json').version"
  [IO.File]::WriteAllText((Join-Path $Out 'version.txt'), "$Version`n")
  & tar -czf (Join-Path $Out 'install.tar.gz') @Files
  if ($LASTEXITCODE -ne 0) { throw "tar failed with exit code $LASTEXITCODE" }

  # 4. Mark the run complete, then delete earlier dated runs older than KeepDays.
  New-Item -ItemType File -Path (Join-Path $Out 'COMPLETE') | Out-Null
  $cutoff = (Get-Date).AddDays(-$KeepDays)
  Get-ChildItem -LiteralPath $Dest -Directory |
    Where-Object { $_.Name -match '^\d{4}-\d{2}-\d{2}-\d{6}$' -and $_.FullName -ne $Out -and $_.LastWriteTime -lt $cutoff } |
    Remove-Item -Recurse -Force

  $mb = [math]::Round(((Get-ChildItem -LiteralPath $Out -Recurse -File | Measure-Object Length -Sum).Sum) / 1MB, 1)
  Write-Output "openldr backup OK: $Out ($mb MB)"
} catch {
  [Console]::Error.WriteLine("openldr backup: $($_.Exception.Message)")
  $Failed = $true
} finally {
  if ($Stopped) { & docker compose start storage | Out-Null }
  Remove-Item -LiteralPath $Lock -Force
}
if ($Failed) { exit 1 }
exit 0
```

Run it once by hand in PowerShell, from the install folder:

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\openldr-backup.ps1
```

It prints `openldr backup OK:` with the new folder and its size. It works like the Linux script: one run at a time, a new dated folder for each run, `COMPLETE` written last, and the same two settings, set as environment variables. Only your Windows user can read the backup folder. A folder that already lets anyone else in is refused, because the backups hold the keys.

#### 2. Run it every night

Run these lines once in PowerShell, as the Windows user that runs Docker Desktop. Use your own install folder:

```powershell
$action = New-ScheduledTaskAction -Execute 'cmd.exe' -Argument '/c powershell.exe -NoProfile -ExecutionPolicy Bypass -File "C:\openldr\openldr-backup.ps1" >> "C:\openldr\backups\backup.log" 2>&1'
$trigger = New-ScheduledTaskTrigger -Daily -At 2am
Register-ScheduledTask -TaskName 'OpenLDR backup' -Action $action -Trigger $trigger
```

Run the script by hand first, as in step 1, so the `backups` folder exists for the log. Docker Desktop runs only while its Windows user is signed in, so the task runs only then. Keep that user signed in, with the screen locked. Copy the backups off the server, as in step 4 for Linux.

#### 3. Restore a backup

Save this file as `openldr-restore.ps1`, anywhere outside the folder you restore into:

```powershell
# Restore an OpenLDR backup made on Windows into the current folder, which must be empty.
#   powershell -NoProfile -ExecutionPolicy Bypass -File C:\path\to\openldr-restore.ps1 C:\openldr\backups\2026-12-04-020000
# For a restore drill, give the drill its own Compose project and ports, so it never touches the
# real install's volumes. Set these first in the same window:
#   $env:OPENLDR_DRILL_PROJECT = 'openldr-drill'; $env:OPENLDR_DRILL_HTTP_PORT = '8080'; $env:OPENLDR_DRILL_HTTPS_PORT = '8443'
param([string]$Backup = '')
$ErrorActionPreference = 'Stop'
Set-StrictMode -Version 2

function Fail([string]$Message) { [Console]::Error.WriteLine("openldr restore: $Message"); exit 1 }
# Runs docker, returns what it prints, and stops on a failed exit code. Docker writes progress to
# stderr, so stderr alone is not treated as a failure.
function Invoke-Docker {
  $old = $ErrorActionPreference
  $ErrorActionPreference = 'Continue'
  try { $out = & docker @args } finally { $ErrorActionPreference = $old }
  if ($LASTEXITCODE -ne 0) { throw "docker $($args -join ' ') failed with exit code $LASTEXITCODE" }
  $out
}
function Test-Filled([string]$Path) { (Test-Path -LiteralPath $Path -PathType Leaf) -and (Get-Item -LiteralPath $Path).Length -gt 0 }

if (-not $Backup) { Fail 'give the backup folder, for example: openldr-restore.ps1 C:\openldr\backups\2026-12-04-020000' }
if (-not (Test-Path -LiteralPath $Backup -PathType Container)) { Fail "no such folder: $Backup" }
$B = (Resolve-Path -LiteralPath $Backup).Path
$Dir = (Get-Location).Path
$Drill = $env:OPENLDR_DRILL_PROJECT

# 1. Check everything before changing anything.
if (@(Get-ChildItem -LiteralPath $Dir -Force).Count -gt 0) { Fail "run it in an empty folder; $Dir is not empty" }
if (-not (Test-Path -LiteralPath (Join-Path $B 'COMPLETE'))) { Fail "$B has no COMPLETE file: that backup did not finish" }
foreach ($f in 'globals.sql', 'databases.txt', 'storage.tar.gz', 'install.tar.gz', 'version.txt') {
  if (-not (Test-Filled (Join-Path $B $f))) { Fail "$(Join-Path $B $f) is missing or empty" }
}
$Archive = Join-Path $B 'install.tar.gz'
$list = & tar -tzf $Archive
if ($LASTEXITCODE -ne 0) { Fail "cannot read $Archive" }
if ($list -notcontains 'openldr.ps1') { Fail "$B was not made on Windows. Restore it with openldr-restore.sh on Linux or macOS." }
$EnvText = (& tar -xzOf $Archive .env) -join "`n"
if ($LASTEXITCODE -ne 0) { Fail "cannot read .env from $Archive" }
$Dbs = @([IO.File]::ReadAllLines((Join-Path $B 'databases.txt')) | ForEach-Object { $_.Trim() } | Where-Object { $_ })
$Need = @('openldr', 'openldr_target')
if ($EnvText -match '(?m)^COMPOSE_PROFILES=[^\r\n]*keycloak') { $Need += 'keycloak' }
foreach ($db in $Need) { if ($Dbs -notcontains $db) { Fail "the backup has no $db database, and this install needs it" } }
foreach ($db in $Dbs) { if (-not (Test-Filled (Join-Path $B "$db.dump"))) { Fail "$(Join-Path $B "$db.dump") is missing or empty" } }
if ($Drill -and (-not $env:OPENLDR_DRILL_HTTP_PORT -or -not $env:OPENLDR_DRILL_HTTPS_PORT)) {
  Fail 'a drill needs OPENLDR_DRILL_HTTP_PORT and OPENLDR_DRILL_HTTPS_PORT too'
}
if ($Drill) { $Project = $Drill }
elseif ($EnvText -match '(?m)^COMPOSE_PROJECT_NAME=([^\r\n]+)') { $Project = $Matches[1].Trim() }
else { Fail "the backup's .env has no COMPOSE_PROJECT_NAME" }
try { $vols = @(Invoke-Docker volume ls -q --filter "label=com.docker.compose.project=$Project") }
catch { Fail "could not list Docker volumes, so it cannot check for the project $Project" }
if ($vols.Count -gt 0) {
  Fail "Docker already has volumes for the project $Project. Restore on a machine without it, or run a drill with OPENLDR_DRILL_PROJECT."
}

# 2. The settings, configuration and launcher, pointed at the backup's release.
& tar -xzf $Archive -C $Dir
if ($LASTEXITCODE -ne 0) { Fail "could not unpack $Archive" }
$EnvPath = Join-Path $Dir '.env'
$text = [IO.File]::ReadAllText($EnvPath)
$version = ([IO.File]::ReadAllText((Join-Path $B 'version.txt'))).Trim()
$text = $text -replace '(?m)^OPENLDR_VERSION=[^\r\n]*', "OPENLDR_VERSION=$version"
if ($Drill) {
  $text = $text -replace '(?m)^COMPOSE_PROJECT_NAME=[^\r\n]*', "COMPOSE_PROJECT_NAME=$Drill"
  $text = $text -replace '(?m)^GATEWAY_HTTP_PORT=[^\r\n]*', "GATEWAY_HTTP_PORT=$($env:OPENLDR_DRILL_HTTP_PORT)"
  $text = $text -replace '(?m)^GATEWAY_HTTPS_PORT=[^\r\n]*', "GATEWAY_HTTPS_PORT=$($env:OPENLDR_DRILL_HTTPS_PORT)"
}
[IO.File]::WriteAllText($EnvPath, $text, (New-Object Text.UTF8Encoding($false)))
# .env holds the keys: readable by this Windows user only, as the installer leaves it.
& icacls $EnvPath /inheritance:r /grant:r "$($env:USERNAME):(M)" | Out-Null
if ($LASTEXITCODE -ne 0) { Fail "could not make $EnvPath private" }

# Docker Compose lets environment variables override .env. Clear every name .env sets, then check
# that Compose now sees the project checked above, before any database is touched.
$names = [regex]::Matches($text, '(?m)^([A-Za-z_][A-Za-z0-9_]*)=') | ForEach-Object { $_.Groups[1].Value }
foreach ($k in @($names) + 'COMPOSE_FILE', 'COMPOSE_PROFILES', 'COMPOSE_ENV_FILES') {
  Remove-Item -LiteralPath "Env:$k" -ErrorAction SilentlyContinue
}
$seen = ''
try { $seen = (@(Invoke-Docker compose config) | Where-Object { $_ -match '^name: ' } | Select-Object -First 1) -replace '^name: ', '' } catch { }
if ($seen -ne $Project) { Fail "Docker Compose sees the project '$seen', not $Project. Nothing in the databases was changed." }

try {
  # 3. The databases: roles first, then each database. Files are copied into the container, so
  #    PowerShell never re-encodes them. Any error stops the restore.
  Invoke-Docker compose up -d postgres | Out-Null
  $ready = $false
  for ($i = 0; $i -lt 90 -and -not $ready; $i++) {
    $old = $ErrorActionPreference; $ErrorActionPreference = 'Continue'
    & docker compose exec -T postgres pg_isready -U openldr *> $null
    $ready = ($LASTEXITCODE -eq 0)
    $ErrorActionPreference = $old
    if (-not $ready) { Start-Sleep -Seconds 2 }
  }
  if (-not $ready) { throw 'PostgreSQL did not start within 3 minutes' }
  Invoke-Docker compose cp (Join-Path $B 'globals.sql') postgres:/tmp/openldr-restore-globals.sql | Out-Null
  Invoke-Docker compose exec -T postgres sh -c `
    'grep -v ''^CREATE ROLE openldr;$'' /tmp/openldr-restore-globals.sql | psql -v ON_ERROR_STOP=1 -q -U openldr -d postgres' | Out-Null
  foreach ($db in $Dbs) {
    Invoke-Docker compose exec -T postgres dropdb -U openldr --if-exists $db | Out-Null
    Invoke-Docker compose exec -T postgres createdb -U openldr $db | Out-Null
    Invoke-Docker compose cp (Join-Path $B "$db.dump") "postgres:/tmp/openldr-restore-$db.dump" | Out-Null
    Invoke-Docker compose exec -T postgres pg_restore -U openldr -d $db --exit-on-error "/tmp/openldr-restore-$db.dump" | Out-Null
    Invoke-Docker compose exec -T postgres rm -f "/tmp/openldr-restore-$db.dump" | Out-Null
  }
  Invoke-Docker compose exec -T postgres rm -f /tmp/openldr-restore-globals.sql | Out-Null

  # 4. The file store.
  Invoke-Docker compose create storage | Out-Null
  $Image = Invoke-Docker inspect -f '{{.Config.Image}}' (Invoke-Docker compose ps -q postgres)
  $storageId = Invoke-Docker compose ps -aq storage
  Invoke-Docker run --rm --volumes-from $storageId -v "${B}:/backup:ro" $Image `
    tar xzf /backup/storage.tar.gz -C /var/lib/garage | Out-Null

  # 5. Start everything.
  Invoke-Docker compose up -d | Out-Null
} catch {
  Fail $_.Exception.Message
}
Write-Output "openldr restore OK in $Dir (project $Project). Now run .\openldr.ps1 health and .\openldr.ps1 doctor."
exit 0
```

Make an empty folder, and run it there with the full path of the dated backup folder:

```powershell
mkdir C:\openldr; cd C:\openldr
powershell -NoProfile -ExecutionPolicy Bypass -File C:\path\to\openldr-restore.ps1 C:\path\to\backups\2026-12-04-020000
```

It makes the same checks as the Linux script before it changes anything, and stops on any error. Then check it, and look for what step 3 of the Linux restore lists:

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\openldr.ps1 health
powershell -NoProfile -ExecutionPolicy Bypass -File .\openldr.ps1 doctor
```

#### 4. Test a restore every month

The rules for a drill are the same as above: a machine that cannot reach live systems, and the drill's own project and ports. In one PowerShell window:

```powershell
mkdir C:\openldr-drill; cd C:\openldr-drill
$env:OPENLDR_DRILL_PROJECT = 'openldr-drill'; $env:OPENLDR_DRILL_HTTP_PORT = '8080'; $env:OPENLDR_DRILL_HTTPS_PORT = '8443'
powershell -NoProfile -ExecutionPolicy Bypass -File C:\path\to\openldr-restore.ps1 C:\path\to\backups\2026-12-04-020000
docker compose config | Select-String '^name:'
```

The last line must show `name: openldr-drill`. If it shows another name, an error or nothing, open a new PowerShell window without `COMPOSE_PROJECT_NAME` or `COMPOSE_FILE` set, and check again. Then check `health`, `doctor` and a few records. Then remove the drill, from its folder only:

```powershell
docker compose -p openldr-drill -f docker-compose.yml down -v
```
