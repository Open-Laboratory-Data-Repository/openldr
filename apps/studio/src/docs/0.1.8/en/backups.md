# Backups

Backups keep a copy of this install: every database, the stored files, and the install's settings and keys. An administrator turns on the nightly backup once, then copies backups off the server. You need the **Manage backups** permission.

## Turn on the nightly backup

1. Open **Settings**, then **Backups**.
2. Open the dots menu at the top right and select **Nightly schedule**.
3. Turn on **Nightly backup**.
4. In **Start time**, type a quiet hour, such as `02:00`.
5. In **Keep days**, type how many days of backups to keep, such as `14`.
6. Open the dots menu in the sheet and select **Save**.

**Expected result:** the line above the table reads **Nightly backup: on at 02:00**, with the time zone and the days kept.

The time is in the lab time zone. With no lab time zone set, it is in UTC. Set the zone in **Settings**, then **Laboratory**.

From the command line on a Docker install:

```
openldr backup schedule --on --time 02:00 --keep-days 14
```

## Take a backup now

Do this before an upgrade, or before a big change to settings or data.

1. Open **Settings**, then **Backups**.
2. Open the dots menu at the top right and select **Back up now**.
3. Wait for the message that the backup is complete. This can take several minutes.

**Expected result:** a new row at the top of the table, with the **Status** **Complete** and its size.

From the command line: `openldr backup now`.

## Copy a backup off the server

A backup on the server is lost with the server. Copy one off at least once a week.

1. Open **Settings**, then **Backups**.
2. In the row of a complete backup, open the dots menu and select **Download**.
3. Save the `.tar` file to a disk or a machine away from the server.

**Expected result:** your browser saves a file named for the backup, such as `2026-12-11-020005.tar`.

From the command line, the file goes in the install's `data` folder:

```
openldr backup list
openldr backup export 2026-12-11-020005 --out data/2026-12-11-020005.tar
```

The file holds every record and the install's keys. Keep it as private as the server.

## Limits

- Backups cover the PostgreSQL that comes with OpenLDR. An install whose warehouse is SQL Server, MySQL or another PostgreSQL server cannot take one. Back that warehouse up with its own tools.
- One backup runs at a time. A second **Back up now** during a run is refused.
- After a complete backup, backups older than the days you keep are removed. The newest complete backup always stays.
- A restore makes a new install from a downloaded `.tar`. It runs from the installer, not from this page. The website's **Nightly backups** guide shows how, and how to test a restore every month.

## Troubleshooting

- **The page says backups could not be read.** Backups run on a Docker server install with this release's `docker-compose.yml`. The desktop app and the standalone launcher have none. An install upgraded by hand with its old compose file needs the new one: download it into the install folder, then run `docker compose up -d`.
- **Backup failed: a backup is already running.** Wait a few minutes, then select **Refresh** from the dots menu.
- **A row shows Failed.** The text after **Failed** gives the reason. A failed backup has no **Download**. Fix the reason, then select **Back up now**.
- **Backup failed: the mounted .env does not match the running install.** The `.env` file changed after OpenLDR started. In the install folder, run `docker compose up -d`, then back up again.

## Related guides

- [Settings](/docs/settings)
- [Upgrading](/docs/upgrading)
