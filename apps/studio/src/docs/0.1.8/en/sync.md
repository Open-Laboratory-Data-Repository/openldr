# Distributed sync

Distributed sync links a lab installation to a central OpenLDR installation. The lab pushes its clinical records. Central supplies shared configuration and terminology for the lab to read.

You need **View sync** to read status and events. **Manage sync** permits configuration, site management and divergence decisions. Central enrolls labs under Settings, Sites. A lab configures its link under Settings, Distributed sync.

For a live link, obtain the site id, central URL, OIDC issuer, client id and one-time client secret through central enrollment. Central enrollment requires Keycloak client administration. Keep these values private and use HTTPS.

The pictures show the real settings and a deliberately unavailable local central. The examples verify configuration and failure inspection. They do not show a successful lab-to-central transfer or invent enrollment credentials. No documentation sample data is required.

## Enroll the lab on central

The central administrator enrolls the lab first. The lab's operator then enters the values central shows.

### 1. Open Sites on central

Open **Settings**, then **Sites**.

![Central manages enrolled labs under Settings, Sites.](sync-guide-sites.png)

### 2. Open Enroll site

Open the dots menu at the top right of the list and select **Enroll site**. While the list is empty, the page also shows an **Enroll site** button.

If the menu has no **Enroll site**, the page says that site enrollment is not available with this server's sign-in setup. Central then needs Keycloak client administration first. See [Troubleshooting](#troubleshooting).

![A central without Keycloak client administration says that site enrollment is not available.](sync-guide-admin-unavailable.png)

### 3. Fill in the site

Type a stable lowercase **Site ID** and the public **Central URL**. **Name (optional)** helps you find the site in the list. For two installs on one computer, see [Central on the same computer](#central-on-the-same-computer).

### 4. Enroll and copy the values

Select **Enroll**. Copy the client id, client secret, OIDC issuer and central URL to a private place. The secret appears only once.

### 5. Close the credentials

Select **Done**.

**Expected result:** the lab is in the Sites list, and you have the five values its operator needs: site id, central URL, OIDC issuer, client id and client secret.

## Enter the enrollment values on the lab

Use the values issued by your central administrator. The screenshot values point only to a nonexistent local test service.

### 1. Open Distributed sync

On the lab, open **Settings**, then **Distributed sync**.

![A lab configures its link under Settings, Distributed sync.](sync-guide-open.png)

### 2. Choose Settings

Stay on the **Settings** tab.

![Stay on the Settings tab to configure the lab.](sync-guide-settings.png)

### 3. Check Enable sync

Keep **Enable sync** off while entering the enrollment values. Turn it on when they are ready. Off leaves both workers dormant.

![Enable sync controls whether the push and pull workers run.](sync-guide-enabled.png)

### 4. Choose Direction

Use Push to central for lab data only, Pull from central for shared configuration only, or **Bidirectional** for both.

![Choose Push to central, Pull from central or Bidirectional.](sync-guide-direction.png)

### 5. Enter Central URL

Use the public HTTPS address supplied at enrollment. The picture uses an absent local HTTP test address and is not a production configuration.

![Use the reachable central address from enrollment. This picture uses an absent local test address.](sync-guide-central.png)

### 6. Enter Site ID

Use the stable site identifier assigned by central. Do not invent another id for an enrolled client.

![Use the exact enrolled site id.](sync-guide-site.png)

## Enter the site credentials and save

Continue in the Sync Settings tab. Use credentials supplied for this lab by central. Leave an existing secret blank only when keeping it.

### 1. Enter issuer and client id

Copy **OIDC issuer URL** and **Client ID** exactly from central enrollment.

![Use the OIDC issuer and client id supplied by central.](sync-guide-issuer.png)

### 2. Enter the one-time secret

Fill **Client secret**. The field is masked and write-only. The screenshot contains a fictional value that cannot authenticate.

![Enter the one-time secret. It remains masked. This is a fictional unusable value.](sync-guide-secret.png)

### 3. Set the interval

Choose **Sync interval (minutes)** between 1 and 1440. The default is 15.

![Choose a sync interval between 1 and 1440 minutes.](sync-guide-interval.png)

Below it, turn on **Keep a live link to central** if this site has a steady connection. Plans and user jobs from central then arrive within seconds, not at the next sync. The site keeps one call open to central for this. Each change still waits for a site administrator to approve it. With it off, changes arrive at the next sync. Set from the command line with `openldr settings sync set liveLink true`, it takes effect when the server next starts.

### 4. Open the tab actions

Turn Enable sync on when ready. **Save** is in the dots menu at the right end of the tab strip. While you have unsaved changes, a bar under the tabs shows a **Save** button too.

![The tab-strip dots contain Save.](sync-guide-actions.png)

### 5. Save the configuration

Select **Save** in the bar or in the dots menu. Until you save, nothing on this page applies, and Studio asks before you leave the page. Changes start, stop or reconfigure workers immediately, without an API restart.

![Save applies the configuration without restarting the API.](sync-guide-save.png)

**Expected result:** A valid link can authenticate and transfer data. A save notification proves the settings were accepted, not that central was reached.

If the lab was used before it was linked, the save gives those earlier records the site id, and the notification says how many will be sent. Terminology stays central's and is never sent.

## Read live sync activity

Use Activity to establish whether the saved link actually works.

### 1. Open Activity

Select the **Activity** tab. Read push and pull state, Pending push, Last checked and Last success.

![Activity shows the live worker state and events.](sync-guide-activity.png)

### 2. Request a pass

Open the tab dots and choose **Sync now** to request an immediate pass. It does not run a pass while sync is off.

![Sync now asks for a pass immediately.](sync-guide-now.png)

### 3. Read the event row

Read event, direction, record count and detail. This example records a real failure because its local central does not exist.

![The absent local central produces a real failed event, not a successful link.](sync-guide-failed-row.png)

### 4. Open the event

Select its row to open the **Sync event** sheet.

![Open an event to read its full error and metadata.](sync-guide-detail.png)

### 5. Read the full error

Read the error and metadata. Correct the specific connection, identity or data issue before retrying.

![Read the actual network failure before changing settings.](sync-guide-error.png)

**Expected result:** A successful live link shows successful events, advancing cursors and a falling pending backlog. The example establishes failure visibility only.

## Stop sync and edit safely

Use the master switch to pause both workers without removing the saved connection values.

### 1. Save with Enable sync off

Close the event, return to Settings, switch Enable sync off, then open the dots and Save.

![Save with Enable sync off stops both workers.](sync-guide-disable-save.png)

### 2. Keep the stored secret when editing

Reopen or reload Settings. The secret remains blank with its stored-secret placeholder. Leave it blank to keep it when changing other fields.

![A saved secret stays blank when editing other fields.](sync-guide-secret-kept.png)

**Expected result:** Both workers stop. The fictional test link remains disabled after the demonstration.

## Use sync settings on a phone

The settings form scrolls vertically at phone width. Wide event tables can scroll within their own pane.

### 1. Read the connection fields

Open Distributed sync, Settings and scroll to the required field.

![The settings fields stack at phone width.](sync-guide-phone-settings.png)

### 2. Check Activity

Use Activity for current state and events. Open a row for its complete detail.

![Activity remains available on a phone.](sync-guide-phone-activity.png)

## What central enrollment supplies

On a central with Keycloak client administration configured, open Sites, then its dots and Enroll site. Supply a stable lowercase Site ID, an optional Name and the public Central URL. Enrollment creates a client named sync-<siteId> and its site_id token mapping.

The enrollment result shows client id, client secret, OIDC issuer and central URL. Copy the secret privately before closing. It appears only once. A lost secret requires Rotate secret on that site row and an update on the lab. Revoke deletes the client and marks the site revoked.

The central service account needs manage-clients and view-clients in the Keycloak realm.

## See each site's health

On central, IT can see each enrolled site's latest report: its OpenLDR version, the kind of install, its plugins and its sync state. You need **Manage sites from central**. The Administrator role has it. With that permission alone, Sites is a read-only list with each site's health. Enrolling a site and changing its credentials need **Manage sync**.

### 1. Open Sites on central

Open **Settings**, then **Sites**. The table shows **Health**, **Version** and **Last report** for each site.

### 2. Read the health badge

- **Healthy**: central received a report recently, and the site reports no failed send or receive, quarantine or divergence.
- **Needs a look**: a send or receive failed after its last success, or a record is quarantined or diverged.
- **Not heard from**: no report for longer than three of the site's sync intervals.
- **Never reported**: central has no report from this site yet.

### 3. Open the report

Open the site's dots menu and choose **View report**. The sheet shows the version, the install, the last send and receive with any error, what waits to be sent, free disk, and the plugins and packs installed.

**Expected result:** A site with sync on shows its version and a recent **Last report**. A site sends its report only while sync is on: once when OpenLDR starts, then once per sync interval.

## Set a site's plan

On central, IT can plan which plugins, content packs and sync settings a site should have. You need **Manage sites from central**. Nothing changes at the site until its administrator approves the plan there. The [Central changes](/docs/central-changes) guide shows the site's side.

### 1. Open the site's plan

Open **Settings**, then **Sites**. Open the site's dots menu, choose **View report**, then choose the **Plan** tab.

### 2. Add or change what the site should have

Open the dots menu beside the tabs and choose **Add plugin**, **Add content pack** or **Add setting**. Type the ID and the version, then open the dots menu in that sheet and choose **Done**. To change or remove a row, use the row's dots menu.

### 3. Save the plan

Open the dots menu beside the tabs and choose **Save plan**.

**Expected result:** A message gives the new revision. **Site answer** shows that central waits for the site to approve it. After the site approves or declines, its answer shows here within seconds, with any failed step and its error. If the site cannot reach central at that moment, the answer comes with its next sync.

To give a site the same plan as another, choose **Copy plan from another site** and pick the site.

To update OpenLDR at the site, open the dots menu beside the tabs and choose **Set OpenLDR version**. Type a version such as `0.1.16`, or leave it empty for none. The site updates only after its administrator approves. A plan never moves OpenLDR back.

A plan cannot remove a plugin or a pack. Taking one out of the plan leaves it installed at the site.

## Ask a site to add or reset a user

On central, IT can ask a site to add a user, disable a user, or reset a user's password. You need **Manage sites from central**. Nothing happens until the site's administrator approves the request there.

### 1. Open the site's users

Open **Settings**, then **Sites**. Open the site's dots menu, choose **View report**, then choose the **Users** tab.

### 2. Send a request

Open the dots menu beside the tabs and choose **Add user**, **Disable user** or **Reset password**. Type the username, and for a new user the role it gets at the site. Open the dots menu in that sheet and choose **Send**. A disable or a reset asks you to confirm first.

### 3. Read the new password

When the site has approved a new user or a reset, open the request's dots menu and choose **Show password**. Only you, who asked, see it, and only once, within 7 days of central receiving the site's answer. A disable has no password.

**Expected result:** The request shows **Waiting at the site** until its administrator acts, then **Done**, **Declined** or **Failed** with the reason.

## Trust central TLS on the lab server

A browser accepting a self-signed certificate does not make the lab server trust it. The lab server keeps its own list.

On the lab, open **Settings**, then **Network**, and add central's certificate. Compare its fingerprint with the one central's administrator gives you, then save and restart OpenLDR. The [Network](/docs/network) guide has the steps.

The certificate must match the central hostname or IP address, including its Subject Alternative Name. Keep normal certificate validation enabled.

An install made before the Network page may show the list as set outside OpenLDR. It then still trusts the file its `NODE_EXTRA_CA_CERTS` setting names, as before. The website's environment guide explains how to move it.

## Central on the same computer

For a test, central and the lab can be two installs on one computer. Inside the lab's server, `localhost` is the lab itself, so central is not there. Use `host.docker.internal`, a name for this computer. The certificate the installer makes for central lists it. If central uses a certificate of your own, use a name that certificate lists and that the lab's server can reach, instead:

- At central, enroll the site with the Central URL `https://host.docker.internal:<central's HTTPS port>`.
- At the lab, enter that Central URL. For **OIDC issuer URL**, use the one from enrollment with `localhost` changed to `host.docker.internal`.
- Trust central's certificate on the lab, as the section above says.

An install made before this name was set up may not know it on Linux, and sync then shows **fetch failed**. Run the installer again in that install's folder: it updates the install's `docker-compose.yml`.

## Use the CLI

Follow [Start here](/docs/start-here) for CLI setup. From `openldr_ce`, central uses sync enroll, list, rotate and revoke. These credentials are real secrets. Do not put their output in shared logs or screenshots.

On the lab, settings sync show masks the stored secret. Set one field at a time with settings sync set. Sync status and sync now inspect or request live work. When the last sync failed, sync status also prints when it failed and the error.

```shell
pnpm openldr settings sync show
pnpm openldr sync status
pnpm openldr sync now
pnpm openldr settings sync set enabled false
```

On central, sync health lists every site with its health, and sync site prints one site's report. Both need **Manage sites from central**.

```shell
pnpm openldr sync health
pnpm openldr sync site lab-a
```

On central, sync plan sets and reads a site's plan. Set replaces the whole plan.

```shell
pnpm openldr sync plan show lab-a
pnpm openldr sync plan set lab-a --plugin lab-bench@0.6.7 --pack lab-profile@0.1.0 --sync-interval 30
pnpm openldr sync plan copy lab-a lab-b
pnpm openldr sync plan set lab-a --plugin lab-bench@0.6.7 --openldr 0.1.16
```

On central, sync job sends and reads user requests. Disable and reset need --force.

```shell
pnpm openldr sync job add-user lab-a ana --role lab-technician --name "Ana M"
pnpm openldr sync job disable-user lab-a ben --force
pnpm openldr sync job reset-password lab-a ana --force
pnpm openldr sync job list lab-a
pnpm openldr sync job list lab-a --offset 50
pnpm openldr sync job password lab-a 7f0b2c1e-3a4d-4b5c-8d9e-0f1a2b3c4d5e
```

## Troubleshooting

**Enrollment is unavailable.** Check central Keycloak administration capabilities and its service-account roles. Generic OIDC does not provision sync clients.

**Authentication fails.** Match site id, issuer, client id and current secret to central enrollment. Rotate a lost secret, then update the lab.

**Certificate error.** Check trust on the lab API server and certificate address matching. The browser's exception does not configure the server.

**Activity contains failed, quarantined or diverged events.** Open the event and read its full reason. Do not treat every failure as a network problem. Resolve the reported condition before repeating changes.

**Pending push remains high.** Read Last success and recent failures. Sync now requests a pass but does not prove it succeeded.

**A site shows Not heard from.** Check on the site that sync is on and that its last sync worked. A site on an older OpenLDR sends no report, so it shows Never reported.

## Related guides

[Authentication providers](/docs/auth-providers), [Environment variables](/docs/environment) and [Settings](/docs/settings).
