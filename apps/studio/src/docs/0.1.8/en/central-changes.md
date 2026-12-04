# Central changes

Central can plan which plugins, content packs and sync settings your site should have. Nothing changes on your site until a site administrator approves it here. You need **Approve changes from central**. The Administrator role has it.

## See what central plans

When central sends a new plan, you get a notification that changes wait for approval. With **Keep a live link to central** on in Distributed sync, it shows within seconds of central saving it. Otherwise it shows at the next sync.

1. Open **Settings**, then **Central changes**.
2. Read the row: **Request** (such as Plan revision 3), **Received**, **State** and **Changes**.
3. Open the row's dots menu and choose **View changes**.
4. Read each change, such as `Update lab-bench 0.6.2 to 0.6.7` or `Set sync interval to 30 minutes`.
5. Read **Permissions** under a plugin. Approving gives the plugin these permissions.
6. Read any problem in red under a change. That change will fail until it is fixed.

**Expected result:** The sheet lists every change in the order it would run.

## Approve the changes

1. Open the row's dots menu and choose **Approve**.
2. Read the permissions the plugins get.
3. Select **Approve**.

**Expected result:** A message says the revision was applied, and **State** shows **Applied**. The site sends the result to central at once. If central cannot be reached, the next sync sends it.

Changes run in order: plugins, then content packs, then settings. The first failure stops the rest.

## Decline the changes

1. Open the row's dots menu and choose **Decline**.
2. Select **Decline**.

**Expected result:** **State** shows **Declined**. Nothing changes on your site. Central sees that you declined.

## Approve again after a failure

1. Open the row's dots menu and choose **View changes**.
2. Read the failed step and its error at the bottom of the sheet.
3. Fix the cause, such as a missing registry or a missing plugin.
4. Open the dots menu and choose **Approve** again.

**Expected result:** Steps that already worked show no change. The rest run.

If a plugin now asks for more permissions than you were shown, the step fails and asks you to look at the changes again. Open **View changes** and approve again.

## Approve an OpenLDR update

A plan can ask this site to run a newer OpenLDR. The site downloads it, checks its signature, and restarts into it. Only the desktop app and the launcher can do this.

1. Open the row's dots menu and choose **View changes**.
2. Find `Update OpenLDR 0.1.14 to 0.1.16`. It comes last. If a plugin needs the new version, it comes first, as `Update OpenLDR 0.1.14 to 0.1.16, then the rest after the restart`.
3. Open the dots menu and choose **Approve**.
4. Read **OpenLDR will restart. Sign-ins end for a few minutes.** Then select **Approve**.

**Expected result:** A message says OpenLDR is updating. **State** shows **Updating to 0.1.16**. OpenLDR stops, the desktop app shows **Updating OpenLDR to 0.1.16**, and OpenLDR starts again on the new version. Sign in again. **State** then shows **Applied**. Central sees the new version at the next sync.

OpenLDR stops first. Then it downloads the release, checks its signature, and copies its database. Sign-ins end for that whole time, so a slow link means a longer stop. The copy needs free disk space of 1.2 times the size of the database.

## If an update fails

If the new version does not start within 3 minutes, OpenLDR puts back the old version and the copy of the database, then starts the old version. **State** shows **Failed**, and the error under it says what happened, such as `OpenLDR 0.1.16: OpenLDR 0.1.16 did not start within 180 seconds, so 0.1.14 was put back.`

1. Open the row's dots menu and choose **View changes**.
2. Read the error at the bottom of the sheet.
3. Fix the cause, or ask central for a newer release.
4. Open the dots menu and choose **Approve** again.

A download that fails, a release whose signature this install does not trust, or too little free disk space, fails the update. OpenLDR then starts again on the old version, and **State** shows **Failed** with the reason.

If the copy of the database cannot be put back, OpenLDR stays stopped and the error says so. Put the copy back by hand before you start the old version. It is in the `update` folder inside the data folder.

## On a Docker server

A Docker server updates itself the same way once IT has turned self-update on (`install.sh --self-update`), with two differences. It downloads and checks the release, and copies the databases, before anything stops, so sign-ins end only once the services stop. And the new version can take up to 10 minutes to start, because a large database may need time to change. If it does not start in time, the old version and its databases are put back.

Without self-update, the update step shows one of these problems:

- `Self-update is off on this server. Turn it on with install.sh --self-update, or update by hand as the upgrading guide says.` IT has not turned it on.
- `The self-update helper on this server is not running.` It is on, but its helper container has stopped. Ask IT to start it again.

If the helper stops during an update while OpenLDR keeps running, **State** shows **Failed** after 10 minutes with `The self-update helper stopped during the update. OpenLDR still runs the version it had.` While OpenLDR itself is stopped, nothing can show until it runs again.

## Approve a user request

IT at central can ask this site to add a user, turn a user off, or give a user a new password. Each request is its own row on **Central changes**, such as `Add user ana as lab-technician`. To approve one, you also need **Manage users**, or **Reset passwords** for a password request.

1. Open **Settings**, then **Central changes**.
2. Open the request's dots menu and choose **Approve**.
3. Read who at central asked for it, then select **Approve**.
4. For a new user or a new password, copy the password from the sheet and give it to the user.

**Expected result:** The request shows **Done**. The user must change the password at first sign-in. The sheet shows it once; after you close it, only the person at central who asked can read it, once, within 7 days of central receiving the result.

To refuse a request, choose **Decline** instead. Nothing changes at this site, and central sees that you declined.

## Use the CLI

Follow [Start here](/docs/start-here) for CLI setup. `central changes` prints the changes and the exact command to approve them. The `--seen` value proves you approve what you saw. If the changes differ, the command refuses.

```shell
pnpm openldr central changes
pnpm openldr central approve 3 --seen 1a2b3c4d5e6f
pnpm openldr central decline 3
```

When the changes include an OpenLDR update, `central changes` prints **OpenLDR will restart. Sign-ins end for a few minutes.** While it runs, the revision line says `Updating to 0.1.16`.

For a user request, `central changes` prints its id. Approving an add or a reset that works prints the new password once. A disable prints none.

```shell
pnpm openldr central approve-job 7f0b2c1e-3a4d-4b5c-8d9e-0f1a2b3c4d5e
pnpm openldr central decline-job 7f0b2c1e-3a4d-4b5c-8d9e-0f1a2b3c4d5e
```

## Limits

- A Docker server updates itself only with self-update turned on, and only on Linux. A copy run from source code never does. Their update step shows a problem; update them by hand.
- A plan never moves OpenLDR back to an older version.
- A plan cannot remove a plugin or a pack. Taking one out of the plan leaves it installed.
- A plan sets only the sync interval and the update check.

## Troubleshooting

**A message says a newer revision arrived.** Central sent another plan while you looked. The page reloads with the new one. Read it again before you approve.

**A message says an apply is already running.** Another administrator, or the CLI, is applying. Wait, then reload the page.

**A revision stays Applying.** An approval made with the CLI may still be running. Wait for it to finish. If OpenLDR was stopped during an apply, it marks the revision Failed when it starts again, unless a CLI apply is still running. Then approve it again.

## Related guides

[Distributed Sync](/docs/sync), [Marketplace](/docs/marketplace) and [Roles](/docs/roles).
