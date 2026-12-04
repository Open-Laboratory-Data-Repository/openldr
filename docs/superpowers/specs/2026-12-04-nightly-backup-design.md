# Nightly backup of a server install

Date: 2026-12-04. Status: the approach was approved by the operator on 2026-12-04 ("Script, short storage stop").

## Why

Goal audit G7 (`docs/testing/goal-audit-2026-12-04.md`). The only backup steps today are part of a planned
upgrade (`apps/web/src/docs/0.1.8/en/upgrading.md`, "Back up and prove restoration"). They assume the
server is stopped. There is no routine backup guide, and no `openldr` backup command.

## Goal

A web-doc page, in en, fr and pt, with a script a lab runs every night on its server install, and a
restore procedure. Nothing in the product changes.

## What a backup holds

Everything the backup needs is in the install folder made by `install/install.sh`, or in its Compose
volumes:

- the `openldr`, `openldr_target` and `keycloak` databases, as `pg_dump -Fc` files, taken while the
  server runs;
- the database roles, from `pg_dumpall --globals-only`;
- the file store: the `storagedata` volume of the `storage` (Garage) service;
- `.env`, which holds `SECRETS_ENCRYPTION_KEY` and the passwords, and the `config/` and `data/` folders.

## The file store (operator's decision)

A Garage volume copied while it writes may not restore. The script stops the `storage` service while it
copies the volume with an image the install already pins, then starts it again. The stop lasts as long
as the copy. A file upload during it fails, so the guide says to run it at a quiet hour. The database
and file copies are seconds apart, so the guide says a restore can show a gap between them, and points
to the upgrade guide's writer pause for a copy with no gap.

## The script

It does the following:

- holds a lock, so only one run works at a time;
- writes into a new dated folder, never an earlier one;
- stops at the first failure, and starts storage again even then;
- writes `COMPLETE` only when every step worked;
- keeps the last N days (default 14);
- prints one summary line.

It runs from cron on Linux and macOS. A restore script checks the backup and the target before it changes
anything, and stops on any error. A drill mode gives a restore its own Compose project and ports, and
leaves out the updater. The guide says to run a drill on a machine that cannot reach live peers.

A PowerShell pair (`openldr-backup.ps1`, `openldr-restore.ps1`) covers an install made with `install.ps1` on a
Windows computer with Docker Desktop, run from Task Scheduler. It moves dumps with `docker compose cp`, so
PowerShell 5.1 never re-encodes them. A Windows Server install runs inside Linux and uses the Linux scripts.
Each restore script refuses a backup made by the other system. Proven on a throwaway install on the
Windows laptop, Keycloak sign-in included.

## Proof

Each part is proven on a throwaway Docker install on the Linux box, made with the real installer under its
own folder, Compose project and ports:

1. Install with demo data, and add a known file.
2. Run the script.
3. Restore into a second, empty throwaway install.
4. Compare row counts in key tables, check that the known file opens, and check that a stored secret still
   decrypts.

Failure paths are proven too: an overlapping run, a second run in the same second, every restore refusal,
a bad roles file, a cut dump, and a drill beside a live install. Let's Encrypt is not tested here.

## Not in scope

- An `openldr backup` command.
- Off-site copies. The guide says to copy the folder off the server, and leaves the tool to the lab.
- SQL Server and MySQL warehouse targets. The guide points to their own backup tools.
