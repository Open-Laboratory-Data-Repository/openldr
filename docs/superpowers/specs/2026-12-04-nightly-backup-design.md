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

A Garage volume copied while it writes may not restore. The script stops the `storage` service for the
few seconds it takes to copy the volume with an image the install already pins, then starts it again.
A file upload during those seconds fails, so the guide says to run it at a quiet hour.

## The script

It does the following:

- writes into a dated folder;
- checks every step's exit code and stops at the first failure;
- keeps the last N days (default 14);
- prints one summary line.

It runs from cron on Linux and macOS. A PowerShell version for Windows Server runs from Task Scheduler.

## Proof

Each part is proven on a throwaway Docker install on the Linux box, made with the real installer under its
own folder, Compose project and ports:

1. Install with demo data, and add a known file.
2. Run the script.
3. Restore into a second, empty throwaway install.
4. Compare row counts in key tables, check that the known file opens, and check that a stored secret still
   decrypts.

The Windows version is not run on the Linux box. It stays marked as not yet run until the operator
approves a test on the Windows laptop.

## Not in scope

- An `openldr backup` command.
- Off-site copies. The guide says to copy the folder off the server, and leaves the tool to the lab.
- SQL Server and MySQL warehouse targets. The guide points to their own backup tools.
