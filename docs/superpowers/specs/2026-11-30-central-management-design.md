# Central management of site installs: design

Date: 2026-11-30. Status: approved by the operator 2026-11-30. Builder check done the same day.

## Why

The operator works in ICT supporting labs that run OpenLDR CE. IT at central is called out
mostly for four things: installs, updates, adding users and fixing sync. Sites have thin IT
support. On 2026-11-30 a two-PC lab was set up by hand: install lab-bench, make four roles, a
sidebar layout, users, facilities, a performing lab and a test. That hand work, repeated at every
site, is what central should do instead.

Success: IT at central can set up a new site, keep every site on the right versions, see which
sites are unhealthy, and add or reset a site user, without travelling and without a site
technician typing commands.

## Decisions the operator made

- **Full remote management.** A fresh site takes its setup from central. Central says which
  OpenLDR and plugin versions each site runs, and the site updates itself. IT at central sees each
  site's health and can do maintenance.
- **Sites work offline.** Nothing at a site needs central to keep working.
- **Big hospitals are not held back.** A well-connected site gets changes in seconds. A small site
  gets them when its next call gets through. Same changes and same audit, only the delay differs.
- **Users stay stored at each site.** Users do not sync. IT can add, disable or reset a site user
  from central.
- **Consent.** "Site admin approves, central can't act alone." Nothing central sends takes effect
  until a site administrator approves it at the site.
- **Approach: a plan per site, plus a short job list.** Picked over a command list (see
  Approaches).
- **Order: slices 1 to 6 as listed below.**

## Goals

1. Central sees, for every enrolled site: OpenLDR version, install kind, plugins and content packs
   with versions, sync state, disk space, and when it last reported.
2. Central keeps a plan per site: OpenLDR version, plugin versions, content packs (profile packs
   included) and settings. The site shows its admin the difference and, on approval, makes itself
   match.
3. Central sends one-off jobs: add, disable or reset a site user. Rerun sync and send logs come
   later, by name, if IT asks for them.
4. The desktop app and the launcher update OpenLDR itself when the approved plan names a newer
   version.
5. A Docker server does the same through a helper that has Docker access.
6. A site with a good link can hold a live link so changes arrive in seconds.

## Non-goals

- Central reaching into a site network. Sites always call out, as sync does.
- Central acting without the site admin's approval. No auto-approve in this design.
- Syncing users between sites, or a central user store.
- Managing a site with no link at all through offline bundles. Sync's offline bundles stay as they
  are. Plans and jobs need a link, however slow.
- Shared plans with per-site exceptions. Each site has its own plan. Copying one site's plan to
  another is a convenience on central, not a second layer.
- A screen-sharing or remote shell tool.

## Anti-goals (a failure even if it works)

- A site that stops working, or cannot sign in, because central is down or unreachable.
- A change applied at a site that its admin did not see and approve.
- An update that leaves a site with no working OpenLDR and no way back.
- Product-specific code in core (AGENTS.md section 8). Plans name plugins and packs by id and
  version. Core knows nothing about lab-bench or any other plugin.

## What exists today (recon, cited)

- **Site registry and login.** Central keeps one row per enrolled site with its own machine login
  (`packages/db/src/migrations/internal/051_sync_sites.ts:9`). Enrolment, rotate and revoke share
  code between CLI and API (`packages/bootstrap/src/enrollment.ts:9`). Studio has a Sites page
  (`apps/studio/src/pages/settings/Sites.tsx`).
- **Sites call out.** A site's sync runs every 15 minutes by default, 1 to 1440
  (`packages/sync/src/config.ts:106-111`). Central's sync routes check the site's token with
  `sitePrincipal` and scope by site id (`apps/server/src/sync-routes.ts:197-199`).
- **What central learns about a site.** Only how far it has read each stream, and when
  (`057_sync_site_cursors.ts:23-30`, written at `sync-routes.ts:214-219`). No version, no plugins,
  no health.
- **What central sends.** Eleven kinds of shared setup, the same to every site
  (`packages/db/src/reference-change-log.ts:28-31`). Roles, layouts, plugins and users are not
  among them, and nothing is aimed at one site.
- **Profile packs.** One signed content pack can make roles, layouts and forms and require plugins
  at version ranges (`apps/web/src/docs/0.1.8/en/profile-packs.md`). This is how a plan sets up
  roles and layouts: the plan names a profile pack, not roles one by one. The lab profile pack in
  `openldr-ce-content-pack-lab` is still written for the archived `lab` plugin. It needs a rewrite
  for lab-bench before it is useful. That is content work, outside this design.
- **Marketplace install.** The install logic sits in the Fastify route
  (`apps/server/src/marketplace-routes.ts:228-260`), not in `@openldr/bootstrap`. A plan apply
  needs it in bootstrap, so the route, the CLI and the plan call one function.
- **Update check.** It fetches `latest.json` and stores a newer version for a banner
  (`packages/bootstrap/src/update-check.ts:45-60`). The manifest has three fields: version, date
  and notes link (`packages/core/src/release-manifest.ts:4-8`). There is no file hash and no
  signature, so nothing can check a downloaded release today.
- **Nothing updates itself.** No self-update code exists in `apps/desktop`, `apps/standalone` or
  any package. A Docker upgrade is a long manual guide (`apps/web/src/docs/0.1.8/en/upgrading.md`).
- **Backups.** No install records when it was last backed up, so backup age cannot be reported
  until something records it.
- **Users.** Local accounts live at each site (`packages/bootstrap/src/local-accounts.ts`). One
  role per person.

## Approaches

1. **A command list per site.** Central queues commands ("install lab-bench 0.6.7", "update to
   0.1.16"). The site admin approves each, and the site runs them in order. Simple to explain. A
   site offline for a month returns to a backlog of old steps that may clash with what changed
   since.
2. **A plan per site, plus a short job list. (Picked.)** Central keeps the state each site should
   be in. The site works out the difference itself, shows it, and matches it on approval. Things
   that are not a lasting state go in a job list. A site back after a month sees only the latest
   plan. A fresh install is the same plan applied to an empty site.
3. **An outside fleet tool** (Ansible, Salt, remote desktop). Dropped. Most need central to reach
   into the site, approval would live outside OpenLDR, and site IT would need skills they lack.

The operator picked 2 on 2026-11-30.

## The design

### Words used here

- **Site**: one enrolled OpenLDR install, as in `sync_sites`.
- **Report**: what a site tells central about itself on each call.
- **Plan**: the state central wants one site in. One plan per site, with a revision number that
  goes up on every save.
- **Job**: a one-off task for one site, such as resetting a user.
- **Difference**: what the site would change to match the plan, worked out at the site.

### How the link works

Every call goes from the site to central over the same HTTPS address, with the same site token
sync uses. There are three calls, added beside the sync routes and all scoped by `sitePrincipal`:

- `POST /api/sync/report`: the site sends its report. Central stores the latest one per site.
- `POST /api/sync/plan`: the site sends the plan revision it last saw. Central answers with the
  plan if it is newer, and the site's open jobs.
- `POST /api/sync/job-result`: the site sends the outcome of a plan apply or a job.

The site makes these calls on the same timer as sync, after the sync cycle. If sync is off at a
site, management is off too. A site with the live link (slice 6) holds the plan call open, so
central can answer the moment IT saves a change.

### Approval at the site

A site admin sees a **Central changes** page in Studio settings. It lists the plan difference and
open jobs, each with who at central asked for it and when. The admin approves or declines from the
row's dots menu. The difference opens in a sheet that lists each change in plain words, for
example "Update lab-bench 0.6.2 to 0.6.7" or "Set sync interval to 30 minutes".

- Approving a plan difference applies all of it, in a fixed order: plugins, then content packs,
  then settings, then the OpenLDR version last. One approval per plan revision, not per line.
- **My call:** when a plugin in the plan needs a newer OpenLDR than the site runs (the install
  refuses it today, `packages/plugins/src/runtime.ts:219-223`), the OpenLDR update goes first. After
  the restart the rest of the plan applies under the same approval. Until slice 4 ships, such a
  plan stops at that plugin and the site reports why.
- A plugin's new capabilities are shown in the sheet before approval, as the marketplace install
  does now. Approval counts as acknowledging them.
- Declining keeps the site as it is. Central sees "declined by <admin> at <time>". A newer plan
  revision brings it back.
- Nothing runs while waiting. A site whose admin never approves stays as it is, and central sees
  that.
- Studio shows site admins a small notice when changes wait for approval.

A new capability, `central.approve`, guards the page. The built-in administrator role holds it.

**My call:** at central, a new capability `central.manage` guards the site reports (slice 1), plan
edits (slice 2) and jobs (slice 3). Slice 1 adds it, so later slices do not change who can open
the screens slice 1 builds. The built-in administrator role holds it.

### Slice 1: sites report to central

The site sends, on each call:

- OpenLDR version and install kind (desktop app, launcher, Docker).
- Plugins and content packs with versions and status.
- Sync state: last push and pull outcome and time, quarantine count, divergence count, how many
  records wait to be sent and the age of the oldest.
- Free disk space where the data folder is.
- The time the report was made.

The report also carries the site's sync interval and whether it is the desktop app or the
launcher (my call), so central can work out "Not heard from". A central older than the site has no
report route and answers 404. The site then skips the report quietly until the next cycle.

Central keeps the latest report per site in a new table: one row per site, overwritten. The Sites
page gets columns for version, last report and a health badge, and a row action that opens a sheet
with the whole report. A site that has not reported for longer than three of its own intervals is
shown as **Not heard from**.

CLI: `openldr sync list` gains the same columns, and a new `openldr sync site <id>` prints the
report.

### Slice 2: plan per site

Central's site sheet gets a **Plan** tab: OpenLDR version, plugins with versions, content packs with
versions, and a short list of settings. IT edits it and saves. Each save is a new revision and is
audited. A dots-menu action copies a plan from another site.

At the site, the plan call returns the plan. The site works out the difference against what it
has, and the Central changes page shows it. On approval the site applies it in the order above,
using the same bootstrap functions as the marketplace and settings pages. The marketplace install
logic moves from the route into `@openldr/bootstrap` first.

Rules:

- Plugins and packs are fetched from the site's own marketplace registries. Central sends ids and
  versions, not files. A site that cannot reach the registry reports the failure.
- A plan never removes a plugin or pack the site installed itself unless the plan says so
  explicitly. "Not in the plan" means "central has no view", not "remove".
- Settings in a plan are limited to a named list of keys that are safe to set from central. The
  first list is the sync interval and the update check switch. Others are added by name later.
- If one step fails, later steps are not run. The site reports which step failed and why. The
  difference stays open, so the admin can approve again once the cause is fixed.

### Slice 3: user jobs

Central's site sheet gets a **Users** tab with add, disable and reset password actions. Each is a
job. On approval at the site:

- **Add** makes a local account with the role named in the job. The role must exist at the site.
- **Disable** turns the account off.
- **Reset** sets a temporary password that must be changed at first sign-in.

**My call:** user jobs call the same code the site's own Users page calls. So they work for local
sign-in (desktop app and launcher, `apps/standalone/src/environment.ts:64`) and for Keycloak
sign-in (Docker default), whose reset goes through `AuthPort.resetPassword`
(`packages/ports/src/auth.ts:61`).

For add and reset, the site makes the temporary password itself. It shows it once to the site
admin who approved. It also sends it back to central over the same HTTPS link, where it is shown
once to the IT user who asked and then deleted. If nobody opens it within 7 days, central deletes
it anyway (my call). It is never written to a log or the audit.

### Slice 4: updates for the desktop app and the launcher

When an approved plan names a newer OpenLDR version, the server writes an update request to a file
in the data folder and stops cleanly. The desktop app or launcher outlives the server. It reads the
request, downloads the release archive, checks it, swaps it in, starts the new version, and keeps
the old one. If the new version does not answer its health check in time, it starts the old one
again and the site reports the failure.

**My call:** the launcher runs the server inside its own process
(`apps/standalone/src/index.ts:91`), so on a launcher-only install nothing outlives the server. Slice
4 first covers desktop app installs, which is what small sites and two-PC labs use. A small
separate updater program for launcher-only installs follows in the same slice.

**My call:** a desktop app in connect mode, a screen onto another PC, gets no plan. When it sees
its server run a newer version, it offers its own update to the person at that PC. It keeps
working on the old version until then, because it only shows the server's Studio.

This needs the release to publish a SHA-256 for each archive and a signature over that list, and
the desktop app and launcher to carry the public key. Today's `latest.json` has neither, so the
release tooling changes first.

The operator decided on 2026-11-30: a new release key, used only to sign releases and held
offline by the operator. It is not the marketplace publisher key, so a leaked marketplace key
cannot push a fake OpenLDR update.

### Slice 5: updates for Docker servers

A small helper runs beside the Compose services with access to Docker. It watches the same update
request file, pulls the new images by tag, runs the database backup steps from `upgrading.md`,
restarts the services, and rolls back to the recorded image ids if the health check fails. It gets
its own design before its plan, because it touches backup, rollback and the Docker socket.

### Slice 6: live link

A site that turns on **Keep a live link to central** holds the plan call open for a few minutes.
Central answers at once when IT saves a plan or adds a job for that site. Otherwise it answers "no
change" when the time runs out, and the site calls again. Same calls, same approval.

### Audit

At central: every plan save, job and site result, with the IT user. At the site: every approval,
decline and applied change, with the site admin, and "requested by <central user>" in the details.

### Definition of done for each slice

Each slice lands in the five places AGENTS.md section 6 names: Studio UI with a mobile view, CLI
parity through `@openldr/bootstrap`, in-app and web docs in en, fr and pt, and the changelog after
merging.

## Left to the builder

- Table and column names, and migration numbers. Check unmerged branches for the next free number.
- The health badge rules beyond "Not heard from".
- How long the live link waits before answering "no change".
- Where the update request file lives in the data folder, and its format.
