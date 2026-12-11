# OpenLDR backup command: design

Date: 2026-12-11. Status: draft for the operator.

Follows `2026-12-04-nightly-backup-design.md`, which made backups a web guide with scripts and put
"an `openldr backup` command" out of scope. The operator asked for the command on 2026-12-11.

## Why

A lab has to copy long scripts out of the web guide "Nightly backups" to get a backup, add a cron
line, and copy another script to restore. Checklist row Y9 ("Back up the site every night and keep
a week of backups") failed on 2026-12-11 because that was the only way. AGENTS.md section 6 wants
maintenance features in the CLI and in Studio. Labs run headless, so a backup they cannot set up
from `openldr` is a backup most of them will not have.

## Goals

- `openldr backup now` takes a full backup that a restore can bring back.
- `openldr backup schedule` turns on a nightly backup that OpenLDR runs itself, keeping a set number
  of days. No cron and no Task Scheduler, so it is the same on Linux and Windows.
- `openldr backup list` shows each backup, its size, and whether it is complete.
- A restore brings a backup back into an empty folder. A restore drill does it beside the live
  install without touching it.
- Studio offers the same under Settings, phone width included.

## Non-goals

- Copying backups off the server. The guide's "Copy backups off the server" step stays.
- Point-in-time recovery, and backups of SQL Server, MySQL or outside PostgreSQL warehouse targets.
  An install whose warehouse is not the bundled PostgreSQL is refused with a message, as self-update
  refuses it (`install/install.sh:146-163`).
- Restoring a backup made by the guide's scripts. Those keep the guide's restore script.
- Restoring from Studio or from `openldr` inside a running install. A restore replaces the database
  the api runs on, so it runs from the installer.

## Anti-goals

- No Docker socket in any container that has none today. A backup feature must not give every lab
  root on its host.
- No backup that looks complete but cannot be restored. A folder without `COMPLETE` is never listed
  as good, never kept in place of a complete one, and never used by a restore.
- Never delete anything outside the backups folder, and never the newest complete backup.

## Approaches considered

| | Where the backup runs | Cost |
|---|---|---|
| **A (chosen)** | In the api container. `pg_dump` over the network, the file store copied through its S3 interface, `.env` read from a read-only mount of that one file. Backups kept in a Docker volume the api owns. The api's scheduler runs it nightly. | The api image grows by the PostgreSQL 16 client. Copying a backup off the server takes an export command. |
| B | In the updater container, which has the Docker socket, added to every install, running the guide's steps. | Every lab gets a container with root on its host, including labs that turned self-update down. |
| C | From the `openldr` launcher on the host, scheduled by cron or Task Scheduler. | Shell code twice (sh and ps1), and the operator still edits a crontab. |

On 2026-12-11 the operator chose "OpenLDR runs the schedule", which rules out C, then chose A.

## What changes from the 2026-12-04 design

- The command exists now, and the scripts become the way for installs older than its release.
- The file store is no longer stopped. The 2026-12-04 design stopped Garage because a raw volume
  copied while Garage writes may not restore. A copy through the S3 interface reads whole objects
  that Garage serves, so there is no half-written file to copy. An object written during the copy
  may or may not be in the backup. The gap between the database dumps and the files stays, as the
  2026-12-04 design said, and the guide keeps pointing to the upgrade guide's writer pause for a copy
  with no gap.
- Kept as decided then: the contents, the lock, a new dated folder each run, `COMPLETE` last, stop
  at the first failure, keep 14 days by default, one summary line, the drill rules.

## What a backup holds

One dated folder per run, `YYYY-MM-DD-HHMMSS/`, in the `backups` Docker volume mounted into the api
at `/var/lib/openldr-backups`:

- `globals.sql`: database roles, from `pg_dumpall --globals-only`.
- `<db>.dump` for each of `openldr`, `openldr_target` and `keycloak` that exists (`pg_dump -Fc`),
  and `databases.txt` naming them. `openldr` and `openldr_target` must exist. `keycloak` must exist
  when `.env` turns its profile on. A missing one fails the run.
- `storage/`: every object in the bucket (`S3_BUCKET`), stored under its key, and `storage.txt`
  listing each key, size and checksum.
- `install/.env` and `install/config/trust/`. `.env` holds `SECRETS_ENCRYPTION_KEY` and the
  passwords. The rest of `config/` (gateway certificates and key, Garage and database init files) is
  made again by the installer on restore, so the gateway's private key never reaches the api.
- `version.txt`: the running release, so a restore installs the same one.
- `COMPLETE`: written last.

Folder 0700, files 0600, owned by the api's user (uid 10001). The api's user cannot write the
install's `data/` folder on Linux (`install/install.sh:170-177`), which is why backups live in a
volume the api owns. The CLI and Studio say where a backup is taken that it holds the keys.

## How it works

- **Databases.** The api image adds `postgresql-client-16` from the PostgreSQL apt repository.
  Bookworm's own client is 15, and it refuses to dump a 16 server. The dumps use the database
  connection the api already has.
- **File store.** The api lists the bucket and streams each object to `storage/`. Garage keeps
  running. An object deleted during the copy is skipped, with a line in the run's log.
- **`.env`.** The compose file mounts `./.env` read-only into the api at `/etc/openldr/install.env`,
  and the `backups` volume at `/var/lib/openldr-backups`. The api already holds every `.env` value in
  its environment, so the mount gives it no new secret. The operator allowed this one exception to
  the rule that the api never gets the install folder (`deploy/install/docker-compose.updater.yml:6-8`)
  on 2026-12-11; that note gets a line naming it. A single-file mount does not follow a file replaced
  by rename (`deploy/install/docker-compose.yml:25-28`), so a backup checks that the mounted file's
  `SECRETS_ENCRYPTION_KEY` equals the one the api runs with, and fails if not. Ships with the
  feature's release; an install updated from an older release gets it through the update.
- **Who runs it.** Always the api. `openldr backup now` calls the api route and waits for the
  result, so a manual backup and a nightly one are made the same way, by the same user.
- **One at a time.** A database advisory lock. A second run is refused with "a backup is already
  running".
- **Keep days.** After `COMPLETE`, dated folders older than the keep days are deleted, never the
  newest complete one. Folders whose name is not a backup date are left alone.
- **Schedule.** Kept in settings: on or off, time of day in the lab's time zone, keep days. Default
  off, 02:00, 14. The api's scheduler runs it. Each run's result (time, size, ok or the error) is
  kept for `list` and Studio.
- **Shared code.** One backups service in `@openldr/bootstrap`, used by the Fastify routes and the
  CLI. Every run and schedule change is audited: `cliActor()` from the CLI, the signed-in user from
  Studio, `system` for a scheduled run.

## Commands

```
openldr backup now                      take a backup, print its folder and size
openldr backup list [--json]            date, size, complete or failed, who started it
openldr backup schedule                 show the schedule
openldr backup schedule --on [--time 02:00] [--keep-days 14]
openldr backup schedule --off
openldr backup export <name> --out data/<name>.tar   copy one off the server
```

`export` streams the backup from the api as a tar, and the CLI writes it as the operator's own
user into `data/`, where the operator can copy it elsewhere.

None deletes anything the operator names, so none needs `--force`. Old backups go only by the keep
days.

## Restore

`install.sh --restore <backup tar>` and `install.ps1 -Restore <tar>`, into an empty `--dir`. The tar
is what `export` wrote. A backup is not tied to Linux or Windows: it holds dumps and objects, not
a raw volume.

1. Refuse a tar without `COMPLETE`, or a non-empty target.
2. Install the release in `version.txt` with the backup's `.env`, and put `config/trust` back. The
   installer makes the rest of `config/` as on a new install.
3. Start Postgres only. Load `globals.sql`, then each dump. Any error stops the restore.
4. Start the file store and put every object back.
5. Start everything and print the address.

A drill is the same with another `--dir`, compose project and ports, without the updater. The guide
says to run it on a machine that cannot reach live peers, as before.

## Studio

Settings > Backups, copied from `pages/settings/Connectors.tsx`:
- A table of backups (date, size, status, started by) with `TablePagination`, `StripedEmpty` when
  empty, `LoadingState` while loading.
- Page `⋯` menu: Back up now, Schedule. Row `⋯` menu: Download, the same tar as `export`. Schedule opens a Sheet with label-left fields (on or off,
  time, keep days) and its own `⋯` Save.
- Results in sonner toasts. Works at 375 px.

## Docs

- In-app guide "Backups" in en, fr and pt, following `HOW-TO-TEMPLATE.md`.
- The web guide "Nightly backups" leads with the commands in en, fr and pt. The scripts move to a
  section for installs older than this release.
- Landing changelog after the merge.

## Proof

As the 2026-12-04 design: a throwaway install with demo data and a known file, `openldr backup now`,
`install.sh --restore` into a second empty install, then compare row counts, open the known file, and
check that a stored secret still decrypts. Failure paths: an overlapping run, a missing database, a
folder without `COMPLETE`, a non-empty target, a drill beside a live install. pg-mem cannot run
`pg_dump`, so dump and restore are proven only on a real install. Route tests pin the wire shape.

## Left to the builder

- The settings keys and how the scheduler calls the service.
- What to do when the lab time zone is unset (`packages/bootstrap/src/lab-identity.ts:25`).
- How the object copy streams, so no whole object sits in memory.
