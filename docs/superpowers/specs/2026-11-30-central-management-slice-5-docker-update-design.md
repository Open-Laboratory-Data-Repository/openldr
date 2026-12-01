# Central management slice 5: OpenLDR updates for Docker servers

Part of `2026-11-30-central-management-design.md`. That design said slice 5 gets its own design
first, because it touches backup, rollback and the Docker socket.

## Why

IT is called out to sites mostly for installs, updates, users and sync problems. Slice 4 lets a
desktop app or launcher update itself once the site admin approves a newer OpenLDR from central.
A site that runs OpenLDR in Docker still needs someone to run `upgrading.md` by hand. Today central
shows that site's update step with the problem "This server runs in Docker. Update it by hand"
(`packages/bootstrap/src/plan-difference.ts:160`).

## Decisions the operator made

- **The helper is off unless the installer turns it on** (2026-11-30). It needs the Docker
  socket, which is root on the host. A Docker install without it keeps today's behaviour: the
  update step shows a problem, and IT updates by hand.
- **Approach A, a helper container** (my pick, stated to the operator 2026-11-30). B, a host
  script run by cron or systemd, fails on Windows hosts with Docker Desktop and needs a scheduler
  set up on every host. C, giving the api container the socket, puts root on the host one bug
  away from the network.

## Goals

1. A Docker install with self-update turned on applies an approved OpenLDR update with nobody at
   the host: verify, back up, swap, start, and report.
2. If the new version does not start healthy in time, the install goes back to the old version
   and the old databases, and the site reports why, as slice 4 does.
3. The site admin sees the same Central changes page, the same restart warning, and the same
   result lines as on a desktop app.

## Non-goals

- Updating PostgreSQL, Garage or certbot. Their images are pinned by digest and stay as they are.
- Backing up object storage (Garage). Migrations change databases, not stored files. The guide's
  object copy stays a manual step for the MinIO to Garage move only.
- Proving a backup by restoring it on another machine, as `upgrading.md` asks. The helper checks
  that each dump opens, and restores it on a rollback. That is all it can do alone.
- SQL Server or MySQL warehouses. A plan update on such a site shows a problem and stays manual.
- A Docker install that is not the one `install.sh` made (other folder layout, Swarm, Kubernetes).

## Anti-goals

- A site left with no working OpenLDR and no way back.
- The api container getting the Docker socket, or anything the api can write that makes the
  helper run code it did not verify.
- An update that runs images central or a registry swapped behind a tag.

## How it works today (recon)

- The installed stack is `deploy/install/docker-compose.yml`. Application images are pulled by
  tag, `ghcr.io/open-laboratory-data-repository/openldr-<name>:${OPENLDR_VERSION}`, for api, studio,
  web, gateway and keycloak. PostgreSQL, Garage and certbot are pinned by digest.
- `install.sh` writes `OPENLDR_VERSION` and `MIGRATE_ON_START=true` into `.env`
  (`install/install.sh:1027`, `:1056`), and downloads `docker-compose.yml` from `main`, not from
  the release (`install/install.sh:887`).
- The api runs as uid 10001 and cannot write the host-owned `./data` folder on Linux (comment in
  `deploy/install/docker-compose.yml`, api volumes).
- Slice 4 already has the moving parts this slice reuses: the request, started and result files
  (`packages/bootstrap/src/update-files.ts`), `finishUpdate` at server start
  (`packages/bootstrap/src/finish-update.ts`), the signed `SHA256SUMS`
  (`packages/core/src/release-signature.ts`), and the download and check
  (`packages/self-update/src/prepare-update.ts`).
- The release signs `SHA256SUMS` before step 7 builds and pushes the five images
  (`scripts/release.ts:413`). Image digests are known only after the push.

## The design

### The release

A release publishes `IMAGES` beside `SHA256SUMS`. It lists:

- each application image, the `updater` image included: its name, tag and digest;
- each install file the release changes, with its SHA-256: `docker-compose.yml`,
  `docker-compose.updater.yml`, `garage.toml`, `renew-cert.sh`, the Keycloak realm file and the
  `init-*.sql` scripts, as `install.sh` downloads them (`install/install.sh:887-908`). Each is
  attached to the release under its install path;
- an optional line `manual: <reason>`. A release that needs a new `.env` key or a hand step (as
  0.1.11 needed `GARAGE_RPC_SECRET` and `GARAGE_ADMIN_TOKEN`) carries it. The helper refuses it,
  and the site sees the reason as the update step's problem.

The release signs `IMAGES` with the same offline release key, as `IMAGES.sig`. It does this after
the push and before the GitHub release and the tag, so a run that fails leaves no tag. An update
takes the install files of the version it installs, not of `main`.

### Turning it on

`install.sh --self-update` adds the overlay
`docker-compose.updater.yml` to the install's Compose files, on a new install or on an existing
install folder. The overlay:

- adds the `updater` service: image `openldr-updater:${OPENLDR_VERSION}`, the Docker socket, the
  install folder mounted at its own host path (Compose bind mounts like `./config` are read by the
  host, so the path must be the same inside), the volume `update`, and a second volume
  `updater-state` that only the helper mounts;
- mounts the volume `update` into the api at `/var/lib/openldr/update`, and sets
  `OPENLDR_DATA_DIR=/var/lib/openldr` on the api, so the slice 4 files land in a place both can
  write;
- gives the api no socket and no access to the install folder.

`install.sh` writes the install folder's absolute path into `.env` as `OPENLDR_INSTALL_DIR` for
that mount. The first `updater` image is pulled by tag when self-update is turned on; every later
one comes by digest from `IMAGES`.

The `updater` image is a sixth release image: Node, the Docker CLI with its Compose plugin, the
PostgreSQL client tools matching the pinned server, and one script built from
`packages/self-update`. Its release key list is the one built into that image, as for the
desktop app.

### Knowing the helper is there

The helper writes `update/updater.json` every minute: its version and the time. The api treats a
Docker install as able to update itself only while that file is less than 3 minutes old.
Otherwise the update step shows a problem: with no file, "Self-update is off on this server. Turn
it on with install.sh --self-update, or update by hand as the upgrading guide says."; with an old
file, "The self-update helper on this server is not running."

### One update

1. The site admin approves. The api writes `update/request.json` and holds the revision as
   `updating`, as slice 4 does. The api keeps running.
2. The helper sees the request, and:
   - downloads `IMAGES`, `IMAGES.sig` and `docker-compose.yml` for the version, checks the
     signature against its built-in keys, and checks the Compose file's hash;
   - refuses a version older than the running one, a release marked `manual`, a warehouse that
     is not a database on the bundled `postgres` service (another engine, or `TARGET_DATABASE_URL`
     naming another server), and too little free disk space (1.2 times the size of the
     databases it dumps);
   - pulls each application image by digest and tags it locally as the version.

   Any failure here writes `result.json` as failed. Nothing has stopped yet.
3. The helper stops the api, studio, web and gateway (the api with its stop grace period), and
   Keycloak when that profile is on. PostgreSQL keeps running.
4. It dumps the internal, warehouse and Keycloak databases with `pg_dump -Fc` into
   `updater-state/backup-<attempt>/`, checks each with `pg_restore --list`, and records there the
   old `OPENLDR_VERSION`, the old install files and the old image ids. The api cannot write
   `updater-state`: a changed file there would run as root on the next rollback.
5. It writes the new install files, sets `OPENLDR_VERSION` in `.env`, and starts the services with
   `docker compose up -d --pull never`. The api migrates on start (`MIGRATE_ON_START=true`).
6. The new api writes `started-<attempt>` once it listens (`finishUpdate`, as in slice 4). The
   helper waits up to 10 minutes, longer than slice 4's 180 s, because a Docker site may have a
   large database to migrate.
7. **Started:** `finishUpdate` records `applied` and runs the rest of the plan, as in slice 4. The
   helper keeps the last backup and removes older ones.
8. **Not started in time:** the helper stops the services, puts the old install files and
   `OPENLDR_VERSION` back, restores each database from its dump (`pg_restore --clean
   --if-exists`), starts the old version, and writes `result.json` as rolled back, with the
   reason. The old api's `finishUpdate` records `failed`. If a restore fails, the helper leaves
   the services stopped and the result says so, as slice 4 does when its database copy cannot be
   put back.

**The helper stops mid-update.** If the helper dies or is not running while a revision is
`updating`, nothing else ends it. The api checks, at start and every minute, and fails an
`updating` revision once `updater.json` is more than 10 minutes old: "The self-update helper
stopped during the update. OpenLDR still runs the version it had." This is new api code beside
`finishUpdate`.

The helper writes the files the api reads (`result.json`, `updater.json`) so the api user (uid
10001) can read them.

The helper updates itself last, after the result is written: it starts a one-off container from
the new `updater` image to run `docker compose up -d updater`, so the command does not die with
the container it replaces.

### What the site and central see

No change to the Studio page, the CLI or central from slice 4, except the problem lines above and
the longer wait. The site admin sees "Updating to 0.1.16", then Applied or Failed with the reason.

## Calls I made after the builder check

The five questions a fresh reader raised, settled here: rollback state in a helper-only volume;
the install folder mounted at its own host path, Linux only; release install files and a `manual`
marker listed in the signed `IMAGES`; only databases on the bundled `postgres` dumped; the api
failing a revision whose helper went quiet for 10 minutes.

## Left to the builder

- The exact `IMAGES` line format and where its parser lives (`packages/release` beside the
  manifest).
- How the helper finds the Compose project name and overlays (from `/install`, as the `openldr`
  wrapper does).
- Whether the PostgreSQL client in the helper image is a pinned Alpine package or copied from the
  pinned server image.

## Linux only in this slice

The host-path mount and the socket work differently on Docker Desktop for Windows and macOS.
`install.ps1` gets no self-update flag in this slice. The docs say Docker self-update is for Linux
hosts. A Windows design waits for a Windows run.
