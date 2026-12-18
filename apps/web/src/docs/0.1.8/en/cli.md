# Command-line interface (CLI)

<!-- operator-platform -->

Run maintenance on the OpenLDR host, from your installed Compose folder. The examples use `~/Downloads/openldr_ce` on Linux/macOS and `C:\openldr_ce` in PowerShell. Replace these paths with your installation. The blue prompt is already shown by the terminal. Type the command only. File illustrations show text to edit in the named file. Pictures are examples, not proof that maintenance succeeded. Sample data is optional.

## Use the installed launcher

Run on the computer hosting OpenLDR. A browser over Tailscale is not a terminal on that computer. For a remote host, use your configured remote terminal or SSH.

### 1. Find the real installation folder

Replace the example path. Look for docker-compose.yml, data, and openldr or openldr.ps1. Do not assume a global openldr executable exists.

```sh
{{operator:cli-find}}
```

![Find the real installation folder.](guide:operator-cli-find)

### 2. Read launcher help

Help lists commands without changing records. The launcher executes inside the api container, so that service and Docker must be available.

```sh
{{operator:cli-help}}
```

![Read launcher help.](guide:operator-cli-help)

### 3. Read the selected command’s options

Use --help at each command level. Most read commands support --json. Mutating examples below are alternatives, not a script to run in sequence. Most commands go through the running server, so sign in first with ./openldr login or an access key. On Windows, .\openldr.ps1 signs in with an access key only, so set OPENLDR_KEY. That was not run on Windows. See [CLI sign-in and access keys](/docs/cli-access).

```sh
{{operator:cli-group-help}}
```

![Read the selected command’s options.](guide:operator-cli-group-help)

## Pass a file to the installed CLI

File arguments inside the api container must use the shared data directory. Keep both inputs and outputs under data/. A host path outside it is not the same path inside the container.

### 1. Copy your approved file into data

Replace the source path and filename with your actual file. The account invoking the launcher must be able to write this folder. An installation created with sudo may leave it owned by root; use the intended owner or correct ownership deliberately, not blanket permissions.

```sh
{{operator:cli-file}}
```

![Copy your approved file into data.](guide:operator-cli-file)

### 2. Validate without importing

Validation reads this file; it does not import it. Resolve errors before proceeding. Do not include real patient identifiers in shared screenshots.

```sh
{{operator:cli-validate}}
```

![Validate without importing.](guide:operator-cli-validate)

### 3. Import only when ready to write

This writes to the installation’s configured database. Read the batch outcome and use pipeline status/logs as described in Load & push data. Always use data/ for --out paths too, even when running as root; root can otherwise write files that disappear with the container.

```sh
{{operator:cli-import}}
```

![Import only when ready to write.](guide:operator-cli-import)

## Use the development launcher

Use a source checkout with dependencies and .env already configured. It is not the installed Compose folder. See Development first.

### 1. Run workspace help from the repository root

The root contains package.json, pnpm-workspace.yaml, apps and packages. Recovery commands such as db migrate and health use the services configured in .env. Every other command goes to the API at OPENLDR_URL, by default http://127.0.0.1:3000, so start the API first. With AUTH_DEV_BYPASS=true the API signs these commands in for you.

```sh
{{operator:cli-dev-help}}
```

![Run workspace help from the repository root.](guide:operator-cli-dev-help)

### 2. Use an ordinary host file path

Replace files/your-file.json with your actual host path. Development is not restricted to the installed data share. Keep sample loading optional.

```sh
{{operator:cli-dev-validate}}
```

![Use an ordinary host file path.](guide:operator-cli-dev-validate)

## Recover from an installed CLI error

These cases were reproduced on Linux with the installed launcher and real CLI in an isolated stack. Windows and macOS were not tested natively. Start in your installation folder and match the error first.

| Error | What recovered in the test |
| --- | --- |
| `./openldr: not found` or `no configuration file provided: not found` | Return to the actual installation folder, then run `./openldr --help`. Check that the launcher and Compose file are there. |
| `failed to connect to the docker API` with an incorrect `DOCKER_HOST` address | Run `docker info`. If the override is wrong, clear it with `unset DOCKER_HOST`, then retry `docker info` and CLI help. In PowerShell, clear it with `$env:DOCKER_HOST = $null`. This does not start a stopped Docker engine. |
| `service "api" is not running` | Inspect `docker compose ps -a api`, run `docker compose up -d api`, then retry CLI help. The check proved launcher recovery, not full HTTP application startup. |
| `ingest failed: ENOENT`, or `Cannot find <file>.` since commands go through the app, when the file is beside the launcher | Move the file into the installation's `data` folder. Run `./openldr fhir validate data/my-file.json`, then import that same path when intended. The development CLI reads ordinary local paths instead. |
| `workflows` | List, export, import, copy, run and remove workflows, and inspect webhook receipts |
| `connectors` | List, inspect, test and diagnose host connectors |
| `import` | Allow sources and manage database-plugin imports |
| `doctor` | Read the same readiness checks as Setup checks |
| `auth` | Inspect and deliberately rebind a moved issuer |
| `roles` | Manage capability roles |
| `data-exposure` | Read or change analytics column exposure |
| `layouts` | Manage sidebar and start-page layouts |
| `report-design` | Manage report page designs |
| `report-def` | Manage saved report definitions |
| `export` | Export canonical data, tables and a manifest |


## Command groups

| Group | What it does |
| --- | --- |
| `health` | Report service health (auth, storage, eventing, target store). |
| `db` | `migrate`, `reset`, `seed` the database; `reproject` the warehouse read model. |
| `patients` | `list` and `show` patients (masked unless `--identifiers`, which is audited); `identifier-systems list` and `set` labels. |
| `settings` | Feature `flags list` / `flags set`, `danger <action>`, `sync show` / `sync set` (lab⇄central sync config), and `lab show` / `lab set` for the laboratory's identity, with its country (`--country`). `update-check on` or `off` turns this install's automatic update check on or off. |
| `terminology` | Import and query CodeSystems, ValueSets, ConceptMaps, ontologies. `mapping add` maps a term to a code in another system. `term add`, `term set` and `term import` add, change and import terms. `valueset import` loads a FHIR value set the Terminology page lists. |
| `fhir` | Validate FHIR R4 resources. |
| `dashboards` | `list` the dashboards you may see with their ids, `export` one to a JSON file, `import` one from a file, and `share` to show or set which roles may see a dashboard and its data. |
| `forms` | List form definitions; extract answers from a QuestionnaireResponse; set which roles may open and submit a form; submit an entry; import, publish, archive, copy, delete and export a form. |
| `ingest` | Ingest a file through the pipeline (optionally via a plugin). |
| `facilities` | Add or change one facility: `add`, `set`. Import a national facility register: `suggest-map`, `suggest-values`, `import` (column and value mapping; see **Facilities** in the studio's Docs). |
| `test-catalog` | The national test catalog: `list` the tests, `import` a list from CSV or Excel, `export` it as CSV, `enable` or `disable` one at this lab, and `retire` or `restore` one where this install owns the catalog, `set` a test's Test code (`--test-code`), turnaround times, review and additional codings (`--codings`), `params` to read or replace its result parameters, `loinc-hints` for a LOINC code, and `result-fields` to link, add or make result fields from LOINC. `add` adds one test, and `lab` sets this lab's local name and specimens for a test. |
| `lab` | `requisitions rebuild --force` rebuilds the index that finds an order by its requisition number. Needs **Danger zone**. |
| `query` | Custom queries: `export` them to a JSON file, `import` them from one (`--force` replaces existing names and needs **Manage saved queries**; without it, an import adds new queries with no group). `dataset "<query name>" --name <name>` saves a query as the warehouse table `dataset.q_<name>`, as Save as dataset on the Query page does. `run "<query name>"` runs a saved query and prints its rows. |
| `pipeline` | Inspect ingest batches: `status`, `retry`, `logs`. |
| `queue` | Inspect the event queue. |
| `provenance` | Provenance audit tooling. |
| `plugin` | Manage WASM ingest plugins: `install`, `list`, `test`, `run`, `remove`, `call`. |
| `report` | `list` and `run` analytics reports; `glass-export`. |
| `audit` | Read the append-only audit log. |
| `user` | Manage users: `list`, `show`, `create`, `set-role`, `activate`, `deactivate`. Status changes also update linked provider accounts. `export` is a top-level dataset command. |
| `users` | List users; show or set a user's data limit (`scope`). |
| `market` | Marketplace artifacts: `verify`, `install`, `update`, `list`, `rollback`, `enable`, `disable`, `remove`. `registry list`, `registry add` and `registry set` manage the registries packages come from. |
| `artifact` | Author artifacts: `keygen`, `new`, `build`, `pack`, `sign`, `test`, `publish`. |
| `sync` | Distributed (lab⇄central) sync: `status`, `now`, and central-side `enroll`, `list`, `rotate`, `revoke`. |
| `errors` | List the error-code catalog. |
| `update` | `check` whether a newer OpenLDR version has been published (exit 0 = up to date, 1 = an update is available, 2 = the check failed). |
| `storage` | `copy` the objects of another S3 bucket into this install's storage. |
| `target-store` | Test the target warehouse connection. |

Mutating CLI commands (`sync enroll/rotate/revoke`, `user create/set-role/activate/deactivate`,
`settings … set`, `settings danger …`, `db reset`, `db reproject`, `terminology import/create`, `query import`) record an audit
event. A command that goes through the app records the account that signed in, and `--actor` is
refused there. A recovery command, such as `db reset`, records actor type **`cli`** with the
operator's name on that machine, or the global `--actor <name>`. On a Docker install that name is
looked up inside the container, so it is often `node` or `cli`. They appear on the Audit page
alongside UI actions. [CLI sign-in and access keys](/docs/cli-access) lists the kind of each command.

## Common tasks

Bring a database up to date after pulling new migrations (non-destructive, keeps data):

### 1. Apply pending database migrations

```
{{operator:cli-en-1}}
```

![Apply pending database migrations.](guide:operator-cli-en-1)

Reset and seed a development database (`db reset` **drops and recreates** the schema):

### 2. Reset only an intended disposable database

```
{{operator:cli-en-2}}
```

![Reset only an intended disposable database.](guide:operator-cli-en-2)

`db seed` refuses to run when migrations are pending, naming what is outstanding — run
`db migrate` first.

Rebuild the warehouse read model from the canonical FHIR store (`db reproject` **rewrites every
projected row**, so it refuses without `--force`):

### 3. Rebuild the warehouse only when required

```
{{operator:cli-en-3}}
```

![Rebuild the warehouse only when required.](guide:operator-cli-en-3)

It prints two separate counts: the canonical resources it rewrote, and the arrivals it recorded in
the ingest ledger (one per version of a clinical resource — they are different units, not the same
number). Like `db seed`, it refuses when migrations are pending rather than running to completion
against a schema that is behind. Use it to backfill after an upgrade adds a warehouse table.

The old `terminology reproject` command has been removed. It ran the same full rebuild. Use
`db reproject --force` instead.

Install and run an ingest plugin, then ingest a file with it:

### 4. Install an approved converter and ingest your file

```
{{operator:cli-en-4}}
```

![Install an approved converter and ingest your file.](guide:operator-cli-en-4)

Create a local user and assign roles:

### 5. Choose the intended user operation

```
{{operator:cli-en-5}}
```

![Choose the intended user operation.](guide:operator-cli-en-5)

Toggle a feature flag:

### 6. Read or change a selected feature flag

```
{{operator:cli-en-6}}
```

![Read or change a selected feature flag.](guide:operator-cli-en-6)

Run a report:

### 7. Run a report or export into the shared folder

```
{{operator:cli-en-7}}
```

![Run a report or export into the shared folder.](guide:operator-cli-en-7)

For a report with a Date range filter, pass both dates with `--param from=2026-01-01 --param to=2026-11-12`. The reporting service binds these values to the saved query's declared date range. Choose dates for your own report.

`--lang` prints the translations stored on the design, including the dates. The built-in reports
ship with French and Portuguese, so this works on them with no setup. Text with no translation for
that language prints as authored, and data is never translated.

Enroll a lab on the central server, then connect a lab to it:

### 8. Configure the intended sync peer

```
{{operator:cli-en-8}}
```

![Configure the intended sync peer.](guide:operator-cli-en-8)

> Distributed sync links labs to a central server: operational data pushes up to a
> read-only mirror, reference config and terminology pull down. Enrollment mints a
> per-lab Keycloak client and needs the central realm's admin service account to hold
> `manage-clients`/`view-clients`.

> Anything under `settings danger` is destructive (reset dashboards, clear audit,
> factory reset). Those commands require `--force` and mirror the Studio danger zone.

## Turn a workflow on or off

`openldr workflows enable <workflow-id>` and `openldr workflows disable <workflow-id>` do what **Enable** and **Disable** do in the Studio's workflow list. Only that changes: the workflow's steps, name and description stay as they are. Enabling is refused when another enabled workflow uses the same webhook path, and the message names that workflow. A webhook and a schedule follow the change at once. Restart the server for listeners, ingest and event triggers to follow. Run locally, the CLI records the actor as `cli`. Signed in, it records your account.

```
openldr workflows disable wf_example
openldr workflows enable wf_example
```

## Manage workflows

These do what the actions on the Workflows page do, through the same code, and each change is audited as it is in Studio.

```text
Usage: openldr workflows list [options]
Usage: openldr workflows export [options] <workflowId>
Usage: openldr workflows import [options] <file>
Usage: openldr workflows copy [options] <workflowId>
Usage: openldr workflows delete [options] <workflowId>
Usage: openldr workflows reset [options] <workflowId>
Usage: openldr workflows run [options] <workflowId>
Usage: openldr workflows runs list [options] <workflowId>
Usage: openldr workflows runs show [options] <runId>
Usage: openldr workflows set-secret [options] <workflowId> <secretFile>
```

```
openldr workflows list
openldr workflows export wf_example --out example.workflow.json
openldr workflows import example.workflow.json
openldr workflows copy wf_example
openldr workflows delete wf_example --force
openldr workflows reset wf-ingest --force
openldr workflows run wf_example --input input.json
openldr workflows runs list wf_example --limit 25
openldr workflows runs show RUN_ID
openldr workflows set-secret wf-ingest secret.txt --force
```

- `workflows list` lists every workflow with its id, whether it is enabled, and `system` for a shipped workflow. Secrets are hidden. Needs `workflows.view`.
- `workflows export <id> --out <file>` writes the workflow as a `.workflow.json` file, as **Export** does. Every secret is left out, and the command names the fields it left out. Needs `workflows.view`.
- `workflows import <file>` adds a workflow from such a file, as **Import** does. A secret written in the file is stored sealed. A sealed secret from another workflow is dropped, because it only works there; the workflow is then imported disabled, and the command names what was left out. A webhook with no secret refuses every request until you set one. Needs `workflows.edit`.
- `workflows copy <id>` makes a copy, as **Duplicate** does. The copy starts disabled, with a new webhook secret. Change its webhook path, then run `workflows enable`. Needs `workflows.edit`.
- `workflows delete <id>` deletes a workflow with its secrets and schedules. Without `--force` it changes nothing. A shipped workflow is refused; reset it instead. Needs `workflows.edit`.
- `workflows reset <id>` puts a shipped workflow back to its default, as **Reset to default** does. Without `--force` it changes nothing. It keeps the webhook secret when there is one. When there is none, it prints a warning: a new secret is in force, so set one you can give your senders. Needs `workflows.edit`.
- `workflows run <id>` runs a saved workflow now, as **Run** does, with the same limits. `--input <file>` passes a JSON file as the trigger input. Its steps do what they always do, so a step that saves records or calls another system does so. It prints the run id and exits 1 when the run failed. Needs `workflows.run`.
- `workflows runs list <id>` lists a workflow's runs, newest first, 1 to 100 at a time with `--limit` and `--offset`. `workflows runs show <run id>` prints one run with each step's result. Both need `workflows.view`.
- `workflows set-secret <id> <file>` gives the webhook trigger a new secret, read from the file. One trailing line break is ignored. A sender still using the old secret is refused from the next request, so it needs `--force`. When a workflow has more than one webhook trigger, name it with `--node`. The secret is never printed or written to the audit log. Needs `workflows.edit`.

After import, copy, delete and reset, webhooks and schedules follow at once. Restart the server for listeners, ingest and event triggers to follow. `--json` prints the result as JSON.

## Manage the report library

These do what the Reports page and Report Designer do, through the same code. Each change is audited as it is in Studio.

```text
Usage: openldr report-def add [options]
Usage: openldr report-def set-status [options] <id> <status>
Usage: openldr report-def categories list [options]
Usage: openldr report-def categories add [options] <categoryId> <label>
Usage: openldr report-def categories remove [options] <categoryId>
Usage: openldr report-design copy [options] <id>
```

```
openldr report-design copy DESIGN_ID --name "Monthly TB summary"
openldr report-def categories list
openldr report-def categories add tb "TB programme"
openldr report-def add --name "Monthly TB summary" --design DESIGN_ID --query QUERY_ID --category tb
openldr report-def set-status REPORT_ID draft
openldr report-def categories remove tb --force
```

- `report-def add` adds a report to the library, as **New report** does. `--design`, `--query` and `--category` must name a design, a saved query and a category on this install, or nothing is saved. The report is published at once, as in Studio. Add `--draft` to keep it a draft. `--description` sets the text shown on the Reports page. Needs `reports.edit_templates`.
- `report-def set-status <id> draft|published` unpublishes or publishes a library report. Only its status changes, so an edit someone saves at the same time is kept. Needs `reports.edit_templates`.
- `report-def categories list` lists the categories the Reports page groups reports by. Needs `reports.view`.
- `report-def categories add <id> <label>` adds a category at the end of the list. An id already in use is refused. Needs `reports.edit_templates`.
- `report-def categories remove <id>` removes a category. Without `--force` it changes nothing. It is refused while a report uses the category, and the message names those reports. Change their category in Studio, or delete them, first. Needs `reports.edit_templates`.
- `report-design copy <id>` copies a design under a new id, as **Duplicate** does. The copy is a draft named "Copy of" the original, or the name given with `--name`. It goes through the same checks as a design saved in Studio. Needs `reports.edit_templates`.

`--json` prints the result as JSON.

## Report schedules

`openldr report schedules` does what the Schedules sheet on the Reports page does. `add` and `change` check the hour and timezone the same way Studio does. `add`, `change`, `remove` and `run` each write an audit entry; `list` only reads. Run locally, the CLI records the actor as `cli`. Signed in, it records your account.

| Command | What it does |
| --- | --- |
| `list [--report <id>]` | Lists schedules, with each one's hour, timezone and next run in that timezone. |
| `add <report-id> --frequency <f> --format <fmt>` | Adds a schedule. The hour defaults to 6 and the timezone to this machine's timezone. |
| `change <schedule-id>` | Changes only the flags you give. A new hour or timezone sets the next run again. |
| `remove <schedule-id> --force` | Removes a schedule. Its past runs stay listed. |
| `run <schedule-id>` | Runs the schedule now and waits for its result. It exits non-zero when the run failed. |

`add` and `change` take `--hour <0-23>`, `--timezone <zone>`, `--day-of-week <0-6>` (0 is Sunday), `--day-of-month <1-28>` and `--param key=value`. A timezone is a name such as `Africa/Maputo`, never an offset such as `+03:00`. `--param` replaces the schedule's parameters, so give every one you want to keep. Add `--json` for JSON output.

```
openldr report schedules list --report r-monthly-tb
openldr report schedules add r-monthly-tb --frequency monthly --day-of-month 1 --format pdf --hour 7 --timezone Africa/Dar_es_Salaam
openldr report schedules change 6f1c2a9e-0000-4000-8000-000000000000 --hour 8
openldr report schedules run 6f1c2a9e-0000-4000-8000-000000000000
openldr report schedules remove 6f1c2a9e-0000-4000-8000-000000000000 --force
```

Use `list` to find a schedule's id. `remove` refuses without `--force`.

## Copy files between S3 stores

`openldr storage copy` copies every object from another S3 bucket into this install's storage. Use it to move off MinIO, as the [upgrading guide](/docs/upgrading) describes. It reads the source and never changes it. It skips a key that is already on the target with the same size, so you can run it again to resume. A same-size object with different content is not copied again. It prints object counts and bytes for both sides, then checks that every source object is on the target at the same size. It exits non-zero if any is missing. Extra objects on the target are expected while the api runs, because it keeps writing new files there. They do not fail the check. The CLI records the actor as `cli`.

| Flag | What it does |
| --- | --- |
| `--from-endpoint <url>` | Endpoint of the source store, for example `http://minio:9000`. |
| `--from-key <key>` | Access key of the source store. |
| `--from-secret <secret>` | Secret key of the source store. It shows in your shell history and the process list, so clear that history line afterwards. |
| `--from-bucket <bucket>` | Bucket to copy from. |
| `--from-region <region>` | Region of the source store. Default `us-east-1`. |
| `--json` | Print the report as JSON. |

## Projection retries

The projection worker saves failed resource writes and arrival-ledger writes for automatic retry.
Retries survive a restart and reread the current canonical resource, including deletions.
A cycle retries at most 100 queued resources, then handles new changes.
Repeated failures wait 1, 2, 4 seconds and so on, up to five minutes.
Retries continue until successful; a failing resource does not hold later valid changes.
A new change to that resource can trigger an attempt before the delay expires.
If saving a retry fails, the worker leaves its cursor unchanged.
Successful projection clears the retry. Ancillary capture-hook errors are logged without scheduling retries.
No operator action is required after a temporary outage clears.
For a deliberate full rebuild, use `openldr db reproject --force`.

## Disable or enable access

Open the account row's **Actions** menu to disable or enable it. Disabling writes the local access block before updating the identity provider. The next authenticated API request returns `403 account disabled`, including requests with an already-issued token. A screen already loaded in the browser may remain visible.

Accounts that have never signed in also receive a local block. Enabling updates the provider first, then lifts that block. If either write fails, the action reports an error. A failed disable can leave the provider enabled while OpenLDR blocks access. A failed enable can leave the provider enabled while the local block remains. Restore the failing connection and retry the same action. Audit records use `user.status.failed` for failures and `user.status` for success.

For the CLI, use `openldr user deactivate <local-id>` or `openldr user activate <local-id>`. Find the local ID with `openldr users list`. Linked accounts update both systems using their provider subject. Accounts created only in the local store change locally. The audit records name the signed-in account.

If another status change is in progress for this account, the API returns `409`. Wait for that action to finish, then retry. This also applies when Studio and the CLI change the same account.

## Local sign-in accounts

These commands are for an install with `AUTH_ADAPTER=local`. See [Authentication providers](/docs/auth-providers). The usage lines below are copied from each command's `--help`:

```text
Usage: openldr auth setup-code [options]
Usage: openldr user create [options]
Usage: openldr user assign-role [options] <subject> <slug>
Usage: openldr user reset-password [options] <username>
Usage: openldr user end-sessions [options] <username>
```

- `openldr auth setup-code` prints a one-time code for creating the first administrator in Studio. It is valid for 30 minutes, and a new code replaces the earlier one. Once an administrator exists, it refuses with `an administrator already exists`. The code is never written to the audit log.
- `openldr user create --username <u>` makes an account that can sign in. It prints the new user's ID and a temporary password, once. The person must change that password at first sign-in. `--role` takes a role slug such as `lab_technician`. A role that does not exist makes the command refuse with `no role named <slug>`, and nothing is created. It goes through the app, so sign in first as an account with `users.manage`. Create the first administrator in Studio with a setup code. `--no-password` makes an account that cannot sign in, for an access key.
- `openldr user assign-role <subject> <slug>` adds a role. Under local sign-in the subject is the user ID that `user create` prints. Given a name that matches no account, the command refuses and grants nothing. A new role goes after the account's other roles, so Studio's Users sheet keeps showing the role it set.
- `openldr user reset-password <username> --force` sets a new temporary password, prints it once, and ends the user's sessions. The user must choose a new password at the next sign-in. Without `--force` it refuses and changes nothing. This is how a forgotten administrator password is recovered.
- `openldr user end-sessions <username>` signs the user out everywhere. The password does not change.

`reset-password` and `end-sessions` match the username exactly, including capital letters. Under Keycloak or OIDC they refuse with `local sign-in is not enabled`. `reset-password` writes an audit event with actor type `cli`. `user create` and `end-sessions` go through the app, and their audit events name the signed-in account. A temporary password never appears in the audit log.

```
./openldr user create --username amina --name "Amina Hassan" --role lab_technician
./openldr user reset-password amina --force
./openldr user end-sessions amina
```

`user create` prints three lines: `created amina (<id>)`, `temporary password: <password>`, and `amina must change it at first sign-in.` Give the password to the person directly.

## Keycloak accounts and roles

With Keycloak, `openldr user create --username <u>` makes the account in Keycloak, as Studio's Users page does. It prints the account's Keycloak ID and a temporary password, once. Each `--role` is set in OpenLDR under that ID. The account is created disabled, and is enabled only once its roles are set. If a later step fails after Keycloak has made the account, the command prints the ID and says whether the account is still disabled. If Keycloak fails, or its answer is lost, there may be no ID to print. Check Studio's Users page before you try again. Then check the account and its roles on Studio's Users page.

If OpenLDR has no admin access to the identity provider (OIDC, or Keycloak without an admin client), `user create` makes only OpenLDR's own user row. That row links to the account with the same username at first sign-in. The command refuses `--role` there, because those roles would be lost at first sign-in.

- `openldr user show <id>` and `openldr users list` show the roles that grant permissions. `<id>` is the OpenLDR user ID or the Keycloak ID. An account appears after its first sign-in, or once Studio makes an access key for it. `set-role` still waits for the first sign-in.
- `openldr user set-role <id> <slug>... --force` replaces every role the user has. Without `--force` it refuses. It also refuses an account that has not signed in yet, because the first sign-in can add roles. It refuses a change that would leave nobody able to manage roles.

## User directory paging

Users starts with active accounts. Search matches provider usernames, names, and email addresses across the directory. Select All statuses to include disabled accounts. Changing search, status, or page size returns to the first page.

Use Next to reach accounts beyond the first 100. Each request returns at most 100 accounts. The footer shows the visible range without claiming a total. Columns remain configurable. Arbitrary column filters and sorting are unavailable because the provider does not support them. The provider controls order. Accounts added or removed between requests can shift pages.

For headless access, run:

### 9. Choose the intended user operation

```sh
{{operator:cli-en-9}}
```

![Choose the intended user operation.](guide:operator-cli-en-9)

The JSON contains `rows`, `offset`, `limit`, `total: null`, and `hasMore`. Add `limit` to `offset` while `hasMore` is true. Omit `--enabled` to include both statuses. `openldr user list` still lists local accounts.

When provider administration is unconfigured, directory listing uses local accounts. Local search matches username, display name, and email as substrings. Local results use username and ID order. Provider search follows the identity provider's search rules.

## Test catalog

The test catalog is the national list of tests. It is a code system on the Terminology page, **Test catalog**. Its categories are a second code system, **Test categories**, with five to start: Chemistry, Haematology, Microbiology, Serology and Molecular. Edit categories on the Terminology page.

Central keeps the catalog. A lab receives it through terminology sync and cannot change its tests. Each lab records its own settings for a test: whether it runs it, a shorter specimen list, and a local name. Sync never sends those settings.

List the catalog from the command line:

### 10. Use the catalog command for your own codes

```sh
{{operator:cli-en-10}}
```

![Use the catalog command for your own codes.](guide:operator-cli-en-10)

Retired tests are hidden unless you pass `--status retired` or `--status all`. `--loinc none` lists tests with no LOINC code. `--limit` is 25 by default and 200 at most. Page with `--offset`. The JSON holds `rows`, `total` and `ownedHere`. `ownedHere` is false when this install received its catalog from central.

Switch a test on or off at this lab, or retire and restore it, by code:

### 11. Use the catalog command for your own codes

```sh
{{operator:cli-en-11}}
```

![Use the catalog command for your own codes.](guide:operator-cli-en-11)

`enable` and `disable` work on any install. `retire` and `restore` work only where this install owns the catalog. Retiring is reversible, so none of them takes `--force`. Each is recorded in the audit log as the signed-in account.

Import a test list from a CSV or Excel (.xlsx) file:

### 12. Use the catalog command for your own codes

```sh
{{operator:cli-en-12}}
```

![Use the catalog command for your own codes.](guide:operator-cli-en-12)

Without `--apply` nothing is written. The command prints the counts of new, changed, unchanged and refused rows, each refusal with its row number, and any category or specimen text that matched nothing. Columns are matched by their header. To name them yourself, pass `--column-map` with a JSON file such as `{"code": "Test code", "name": "Test name"}`. Answer unmatched text with `--value-map`:

### 13. Save the mapping in the named JSON file

```json
{{operator:cli-en-13}}
```

![Save the mapping in the named JSON file.](guide:operator-cli-en-13)

A category answer is `"kind": "existing"` with a `code`, or `"kind": "new"` with a `code` and a `display`. Only an install that owns the catalog can import. An apply is recorded in the audit log as the signed-in account. Export the active tests as CSV, to standard output or to a file:

### 14. Use the catalog command for your own codes

```sh
{{operator:cli-en-14}}
```

![Use the catalog command for your own codes.](guide:operator-cli-en-14)

The `id` column holds each test's internal id, which never changes. The `code` column holds its Test code, which can. An import matches a row on `id` when the file has one, else on the Test code. An earlier Test code stays reserved for its test.

Map lab test codes to catalog tests. See **Mapping lab test codes** in the in-app Test catalog guide. The system is a URN, as shown in the System column of the Observed tab. For DISA data it is `urn:openldr:disa`:

### 15. Use the catalog command for your own codes

```sh
{{operator:cli-en-15}}
```

![Use the catalog command for your own codes.](guide:operator-cli-en-15)

- `map list` lists the lab test codes in the warehouse with their catalog mapping. A catalog test shows by its Test code. `--status` takes `unmapped`, `mapped`, `ambiguous` or `all`. `--search`, `--limit` (1 to 200, 25 by default) and `--offset` narrow and page the list.
- `map set <system> <code> <catalog-code>` maps one code to a catalog test.
- `map clear <system> <code>` removes a mapping. It refuses without `--force`.
- `map export` writes every observed code and its mapping as CSV, in the layout `map import` reads. `--out` names a file. Without it the CSV goes to standard output.
- `map import <file>` shows what would change and writes nothing. `--apply --force` writes it. It refuses without both.
- `map rebuild` shows what the warehouse copy `test_map` would hold. `--apply` writes it.

Result codes use the same commands with `--level result`. The target is a result field code:

### 16. Use the catalog command for your own codes

```sh
{{operator:cli-en-16}}
```

![Use the catalog command for your own codes.](guide:operator-cli-en-16)

- `--level result` on `map list`, `set`, `clear`, `export` and `import` works on result codes. The result CSV has the columns `system, code, description, results, parameter_code, loinc`.
- `map match <system>` lists every unmapped result code of that lab system that equals a result field code. `--apply --force` maps them. It refuses `--apply` without `--force`.

Link result fields to LOINC:

### 17. Use the catalog command for your own codes

```sh
{{operator:cli-en-17}}
```

![Use the catalog command for your own codes.](guide:operator-cli-en-17)

- `result-fields list` lists the fields with their role, units and LOINC link. `--loinc` takes `linked`, `none` or `all`, and `--role` takes `result`, `specimen`, `metadata` or `admin`.
- `result-fields unlink` refuses without `--force`. `result-fields import` previews unless `--apply --force` is given. A lab that receives its dictionary from central cannot change links.
- `openldr terminology import resource <file>` loads a FHIR CodeSystem. When its `url` is `urn:openldr:default_result`, it is the result dictionary: each concept carries a `result_role` property, and may carry `parm_units`. The command then rebuilds `test_map`.

Each change is recorded in the audit log as the signed-in account.

Set a test's turnaround times and review:

### 18. Set turnaround and review for one test

```sh
{{operator:cli-en-19}}
```

![Set turnaround and review for one test.](guide:operator-cli-en-19)

- `--expected-tat` is the hours from receipt to release that the lab aims for. `--critical-tat` is the hours after which the test is overdue. Each takes a number above 0, or `none` to clear it.
- `--requires-verification` takes `true` or `false`. A test without it set reads `true`.
- `set` changes only the flags you give. It works only where this install owns the catalog. CE stores these values. The lab plugin does not use them yet.
- `export` and `import` carry the same values in the columns `expected_tat_hours`, `critical_tat_hours` and `requires_verification`. Verification is written `yes` or `no`. An import reads yes, no, true or false.
- `--codings <file.json>` replaces the test's additional codings with the JSON list in the file. Each entry has a `system`, a `code`, a `purpose` and an optional `note`. The purpose is `ADDITIONAL`, `INDICATION`, `PROCEDURE` or `CATEGORY`, and `ADDITIONAL` when left out. The system must be loaded on this install and hold the code. `[]` clears them. `export` and `import` carry them in the `codings` column, as the same JSON list.

LOINC hints and result fields from LOINC need LOINC loaded, with its ontology built. Load it from a folder that holds the unzipped LOINC release:

### 19. Load LOINC and build its ontology

```sh
{{operator:cli-en-20}}
```

![Load LOINC and build its ontology.](guide:operator-cli-en-20)

An install that loaded LOINC before LOINC hints were added must import it again. Until then, the hints suggest no unit.

Read the hints for a LOINC code, and make result fields from LOINC:

### 20. Read LOINC hints and make result fields

```sh
{{operator:cli-en-21}}
```

![Read LOINC hints and make result fields.](guide:operator-cli-en-21)

- `loinc-hints <code>` prints LOINC's name, its short name and component, the class and the category it matches, the result type and unit, the specimens, the answers and, for a panel, its member tests. `--json` prints the same as JSON. Without LOINC and its ontology, it says there are no hints. An install that loaded LOINC before short names were added prints no short name until it runs `terminology import loinc` again.
- `result-fields from-loinc <code...>` makes a result field for each code. With `--panel`, it makes one for each member test of each panel. A field or answer set that is already there is reused, so running it again makes nothing new.
- `result-fields add --display <text>` adds one field to the result dictionary. `--code` sets its code. Without it, the code is made from the name, such as `HAEMOGLOBIN_A1C`. `--unit` sets its UCUM unit. A code that is already there is refused.
- Neither command ticks the field on a test. Tick it in the test sheet, or with `test-catalog params --set`. A lab that receives its dictionary from central cannot add fields.

`test-catalog params <code>` prints a test's result parameters with their type, whether each is required, and their settings. `--set <file>` replaces them from a JSON list. Each entry may carry:

- `resultType`: `numeric`, `coded`, `text`, `boolean` (yes/no), `date` or `multicoded` (several answers). `coded` and `multicoded` need a `valueSetUrl`.
- `required`: `false` for a field that may stay empty. Left out, the field is required.
- Entry limits for the type: `min`, `max` and `decimals` for `numeric`, `minLength` and `maxLength` for `text`, and `dateLimit` (`any`, `past` or `future`) for `date`. Limits of another type are refused.
- On each band in `bands`: `pregnancy` (`pregnant` or `not-pregnant`), `country` (an alpha-3 code from the country list, such as `TZA`), `validFrom` and `validTo` (`YYYY-MM-DD`), `source` (`WHO`, `CLSI`, `EUCAST`, `national` or `facility`) and `scope` (`global`, `national` or `facility`).

A band with a country fits only when the lab's country matches. Set it with `openldr settings lab set --country TZA`, using your own code. An empty string clears it.

## Add one test and set this lab's choices

```text
Usage: openldr test-catalog add [options]
Usage: openldr test-catalog lab [options] <code>
```

```
./openldr test-catalog add --test-code <code> --display "<name>" --category <category code> --specimens <specimen code>,<specimen code>
./openldr test-catalog lab <code> --local-display "<local name>" --specimens <specimen code>
```

- `test-catalog add` needs `--test-code` and `--display`. It prints the new test's id, its Test code and its name. It works only where this install owns the catalog. It refuses a Test code already in use, a category not in the category list, and a specimen not in the specimen type list, in the same words as the test sheet.
- `--specimens` takes specimen codes separated by commas. Where two systems share a code, write it as `system|code`. `--short-name`, `--loinc`, `--expected-tat`, `--critical-tat` and `--requires-verification` set the other fields. Set result parameters afterwards with `test-catalog params --set`, and additional codings with `test-catalog set --codings`.
- `test-catalog lab <code>` changes only the options you give. `--local-display` sets the name this lab shows, and `none` clears it. `--specimens` takes codes from the test's catalog list. A lab can narrow that list but not add to it. `catalog` follows the whole catalog list again. `none` saves an empty list, so the lab takes none of them.
- `lab` works on any install, including a lab that receives its catalog from central. Switch the test on or off with `test-catalog enable` or `disable`.
- Each is recorded in the audit log as the signed-in account, with the same entry as the same change in Studio.

## Add or change one facility

```text
Usage: openldr facilities add [options]
Usage: openldr facilities set [options] <id>
```

```
./openldr facilities add --set facilitySystem=<register url> --set facilityCode=<code> --set name="<name>" --set district=<district>
./openldr facilities set <facility id> --set name="<new name>" --clear council --force
```

- Both read the one published form that targets the Facilities page, as the Add and Edit sheets do. If no form, or more than one, targets the page, they refuse and name the forms.
- `--set <field>=<value>` names a field by its form field id or its `apiProperty` (for example `name`, `facilityCode` or `district`). Repeat it for each field. A key that matches two fields is refused; use the field id. A number field takes a number, a yes/no field takes `true` or `false`, and a multi-pick field takes values split by commas. A latitude or longitude that is not a number is refused. A picker field, such as country, status or level, takes a code from its list. If the list holds that code under more than one system, give `<system>|<code>`. A field that points at another record cannot be set from the CLI; set it on the Facilities page. The form's own checks (allowed options, number limits, text length) run on the fields you give, as the sheet runs them. Two flags that change the same stored field are refused.
- `facilities add` needs every required field of the form. A facility with a register and a code gets the same id an import would give it. It never replaces a facility already here: if the register already holds that code, it refuses.
- `facilities set` changes only the fields you name. `--clear <field>` empties a field. Other fields, and changes made meanwhile by someone else, stay as they are. The name and the facility code cannot be cleared, nor can a required field. It changes a stored facility, so it refuses without `--force`.
- Each is recorded in the audit log as the signed-in account, with the same entry as the same change in Studio.

## Run a saved query

```text
Usage: openldr query run [options] <query>
```

```
./openldr query run "<query name>" --param "<id>=<value>"
./openldr query run "<query name>" --param when=2026-01-01..2026-06-30 --limit 100 --offset 100 --csv > page.csv
```

- `<query>` is the name or id of a query saved on the Query page. It runs on the query's own connector, as Run does on the Query page. Only a SELECT runs, and at most 1000 rows come back at a time.
- `--param <id>=<value>` fills one parameter. Repeat it for each. A date range takes `<id>=<from>..<to>`, and either side may be left blank. An id the query does not declare is refused, and the message lists the ids it has. A required parameter left out is refused.
- `--limit` sets the page size, from 1 to 1000. The default is 1000. `--offset` skips that many rows.
- Paging with `--offset` is steady only when the saved query has an `ORDER BY` that ends in a unique column, such as an id. Without one, the database may return rows in a different order on each run, and a page can repeat or skip rows.
- The table ends with a line saying how many rows came back. When more exist, it says so and gives the `--offset` for the next page. On SQL Server the total is not counted, so the line says only that more rows follow.
- `--json` prints the columns, the rows and the counts. `--csv` prints the rows as CSV. Give one, not both.
- It needs the `query.run` permission, as the Query page does. It reads only, so it writes no audit entry.

## Terms and value sets

```text
Usage: openldr terminology term add [options] <system> <code>
Usage: openldr terminology term set [options] <system> <code>
Usage: openldr terminology term import [options] <system> <file>
Usage: openldr terminology valueset import [options] <file>
```

```
./openldr terminology term add <system> <code> --display "<name>"
./openldr terminology term set <system> <code> --status DEPRECATED --unit none --force
./openldr terminology term import <system> <file.csv> --force
./openldr terminology valueset import <valueset.json> --publisher <publisher id> --force
```

- `<system>` is the code system's id, as the Terminology page lists it, or its canonical URL.
- `term add` adds a term only when the system does not hold the code yet. It never changes a term that is already there, and says so. `--status` is `ACTIVE` when left out. `--short-name`, `--class`, `--unit` and `--replaced-by` are optional.
- `term set` changes only the options you give. `none` clears `--short-name`, `--class`, `--unit` or `--replaced-by`. Other fields, and changes made meanwhile by someone else, stay as they are. It changes a stored term, so it refuses without `--force`.
- `term import` reads the files the Terminology page imports: a CSV with `code` and `display` columns, or a LOINC, SNOMED or RxNorm file. A row adds a term or replaces the term with the same code, so it refuses without `--force`. It prints how many terms it imported.
- `valueset import` reads a FHIR ValueSet file, or a catalog with a `valueSets` list. The value set then shows on the Terminology page. `--publisher` lists it under that publisher. A catalog skips the value sets already here. A single value set replaces the one with the same URL, if there is one, so it refuses without `--force`.
- Each is recorded in the audit log as the signed-in account, with the same entry as the same change in Studio.

## Map a term to another code

```text
Usage: openldr terminology mapping add [options] <system> <code>
```

```
./openldr terminology mapping add <source system url> <source code> --to-system <target system url> --to-code <target code>
```

- `<system>` and `<code>` name the source term. `--to-system` and `--to-code` name the target. `--to-display`, `--relationship` and `--owner` are optional.
- `--map-type` is `SAME-AS` when left out. It also takes `NARROWER-THAN`, `BROADER-THAN`, `RELATED-TO` and `UNMAPPED-FROM`. `--inactive` saves the mapping switched off.
- A facility mapping links a facility code received in lab data to a facility in a register. Its `--to-system` is always `urn:openldr:cs:facility-registry`, whichever register holds the facility. Use it rather than the register's own URL.
- `--to-code` is the facility's code, as `facilities list` shows it. If another facility on the install has the same code, in any register, use the facility's `id` from `facilities list --json` instead. The source term is the received code and the system it arrived under, as the Observed tab on the Facilities page lists them.
- A facility mapping must be `SAME-AS`, because facility matching reads only `SAME-AS`. Any other type is refused with `FAC0010`. A facility mapping replaces or changes the code's active facility mapping, if it has one, so the command refuses any facility mapping without `--force`. It then names the mapping it replaced.
- A `--to-system` that is a facility register's own URL, such as one `facilities import-sources` lists, is refused with `FAC0011`. The message names `urn:openldr:cs:facility-registry` as the target to use. The Terminology page refuses it the same way. A mapping saved onto a register URL before this check still matches its facility.
- To check a facility mapping, open the Observed tab. The code's row names the facility it now matches. `facilities link-matching --register <register url> --json` lists the code as `already-linked` when it now matches the facility with the same code in that register. It lists it as `kept` when it has any other active mapping, including one that matches no facility, so `kept` alone does not prove the mapping works.
- It saves the mapping the way the Terminology page does, and records the same audit entry as the signed-in account.

For example, the sample lab data reports the code `SAMPLE-LAB` under `urn:openldr:sample:facility`. To match it to `EXAMPLE-LAB` in the Example facility register:

```
./openldr terminology mapping add urn:openldr:sample:facility SAMPLE-LAB --to-system urn:openldr:cs:facility-registry --to-code EXAMPLE-LAB --force
```

## Marketplace registries

```text
Usage: openldr market registry list [options]
Usage: openldr market registry add [options]
Usage: openldr market registry set [options] <id>
```

```
./openldr market registry list
./openldr market registry add --name "<name>" --kind http --location <address>
./openldr market registry set <id> --enabled false
```

- `list` prints each registry's id, name, kind, location and whether it is on. It needs **View marketplace**. `add` and `set` need **Manage marketplace**.
- `--kind` is `http` or `local`. For `local`, `--location` is a folder on the server, not on the computer that runs the command. When `MARKETPLACE_LOCAL_REGISTRY_ROOT` is set, the folder must be inside it.
- `add --disabled` adds the registry switched off. `set` changes only the options you give: `--name`, `--kind`, `--location` and `--enabled true` or `false`.
- Adding a registry installs nothing. Each change is recorded in the audit log as the signed-in account.

## Automatic update check

```
./openldr settings update-check off
./openldr settings update-check on
```

- This is the **Auto update check** switch in Studio, under Settings, About. `on` lets this server check for new releases. It never installs one.
- When the check is off, `openldr update` says so and names this command. The change is recorded in the audit log as the signed-in account.

## Install a content pack

### 21. Preview an approved content pack before installing

```sh
{{operator:cli-en-18}}
```

![Preview an approved content pack before installing.](guide:operator-cli-en-18)

`--dry-run` runs the checks and prints the steps. For each link-matching step it prints how many codes it would link. For each test-mappings or result-mappings step it lists the mappings it would map, keep and skip. It writes nothing. A content pack must be signed by a publisher. Installing a pack that is already installed needs `--force`. A pack whose last install failed installs again without it. `openldr market update` takes the same flags. It installs a newer version of an installed pack without `--force`. It refuses the same or an older version, and a pack that is not installed, unless you pass `--force`. `--json` prints machine-readable output. `openldr market list` shows packs with their status. The audit log names the signed-in account.

## Personal preferences

Studio's **Your preferences** guide is under **Personal settings**. It shows language, theme, start page and sidebar choices, with a screenshot for each step. Preferences save to each user's account. A personal start page takes priority over a layout's start page; Dashboard is the fallback.

For operators, `user preferences show <user-id>` reads the saved values and `user preferences set <user-id> startPage none` clears the personal start-page choice. Use the installed or development command form described above. Clearing the choice lets the layout's start page apply again when one is configured.

## How far a copy has got

`openldr import copy status <plugin> [copy]` prints one line per copy. While a copy is not finished, the line gives how many of the source's keys it has read, as a percentage, such as `45.2% of 2342719 keys`. While it runs, it adds the time left, such as `about 31 min left`. Each set shows `total=` beside its own counts. `--json` gives the same numbers in `estimate`: `done`, `total`, `percent` and `secondsLeft`.

CE counts each set's keys on the source when a copy starts or carries on. The time left is the keys still to read at the average speed since then. It is a guess. It is shown only after a minute of reading. It changes when the source gets busier, when older and newer requests carry different numbers of rows, and after a restart, which starts the average again. When the source could not count a set in 30 seconds, the line gives no percentage and the copy carries on.

## Interrupted jobs

A long job cut off by a restart records it. Most carry on by themselves; these commands show the record and continue a job that waits.

- `openldr terminology job <system>` shows the latest distribution import and its interruptions. `openldr terminology job-continue <id>` continues one that waits after three cuts.
- `openldr workflows receipts list <workflowId>` shows each run's interruptions. `openldr workflows run-continue <workflowId> <requestId>` starts a new run from an interrupted one; a workflow run never restarts by itself.
- `openldr facilities jobs --retry <id>` continues an interrupted facility map rebuild.
- `openldr facilities import-run-continue <runId>` continues a waiting register import from its saved file. Add `--json` for JSON output. A previously confirmed apply runs again without another confirmation. A file check stops at the usual confirmation.
- `openldr import status`, `import copy status`, `import check status`, `facilities import-run <id>` and `pipeline status` list the interruptions of each run.

## Correcting held requests

A source check holds a request back when its rules find an error. Someone with the **Correct held requests** permission can correct the request's fields and check it again. The source rows stay as they are; the correction is kept beside them with who, when and why.

- `openldr import check correct <plugin> <copy> <key> --set field=value --reason "why"` corrects one or more fields. Repeat `--set` for each field. An empty value clears the field. The plugin decides which fields can be corrected.
- `openldr import check choices <plugin> <copy> [--field specimen]` lists the values a field may be corrected to, such as the source's specimen codes. Use a code from it in `--set`.
- `openldr import check recheck <plugin> <copy> <key>` checks the request again in the run that held it. If it now passes it is saved and leaves the held list. Run `import check held` to see the result.
- `openldr import check codes <plugin> <copy>` lists the finding codes of the held requests, each with how many requests carry it. `openldr import check held <plugin> <copy> --finding <code>` lists only the requests with one of them.

## Who may open and submit a form

`openldr forms access <form-id>` shows which roles may open and submit a form. It is the CLI side of the form builder's **Access** sheet. A list left empty means every role with the permission. To submit, a person must also be able to open the form. A role manager always opens every form. You need the `forms.edit` permission.

| Flag | What it does |
| --- | --- |
| `--open <roles>` | Roles that may open the form, as slugs or ids, comma separated. Replaces the open list. |
| `--submit <roles>` | Roles that may submit the form, as slugs or ids, comma separated. Replaces the submit list. |
| `--clear` | Empty both lists, so every role with the permission may open and submit again. |
| `--json` | Print the lists as JSON, as role ids. |

A list you do not name stays as it is. An unknown role or form is refused and nothing changes. Each change is audited as `form.access.set`. Run locally, the CLI records the actor as `cli`.

```
openldr forms access form-sample-order
openldr forms access form-sample-order --open lab_technician,lab_manager --submit lab_manager
openldr forms access form-sample-order --clear
```

## Add, publish and remove forms

These do what the actions on the Forms page do, through the same code, and each change is audited as it is in Studio.

```text
Usage: openldr forms import [options] <file>
Usage: openldr forms publish [options] <id>
Usage: openldr forms set-status [options] <id> <state>
Usage: openldr forms copy [options] <id>
Usage: openldr forms delete [options] <id>
Usage: openldr forms export [options] <id>
Usage: openldr forms export-bundle [options] <id>
```

```
openldr forms import lab-order.form.json
openldr forms publish form-sample-order --label v2
openldr forms set-status form-sample-order archived --force
openldr forms copy form-sample-order
openldr forms delete FORM_ID --force
openldr forms export form-sample-order --out lab-order.questionnaire.json
openldr forms export-bundle form-sample-order --out lab-order.zip
```

- `forms import <file>` adds a form from a form definition file, as **Import** does. The file needs a text `name` and the `fields` and `sections` lists, as in [examples/forms](https://github.com/Open-Laboratory-Data-Repository/openldr/tree/v{{version}}/examples/forms). The form lands as a draft. Needs `forms.edit`.
- `forms publish <id>` publishes the current draft as a new version. `--label` sets the version label. Needs `forms.publish`.
- `forms set-status <id> <state>` sets a form back to `draft`, or `archived`. Archiving takes the form off every lab that syncs forms from this server, so it needs `--force`; without it nothing changes. Use `forms publish` to publish. Needs `forms.publish`.
- `forms copy <id>` copies a form to a new draft. Needs `forms.edit`.
- `forms delete <id>` deletes a form. Without `--force` it changes nothing. Needs `forms.edit`.
- `forms export <id> --out <file>` writes the form as a FHIR Questionnaire. Each list field's allowed codes are in the file: the item's `answerValueSet` is `#vs-1` (for example), and the `contained` ValueSet with that id lists the codes under `expansion.contains`. Import reads the file back with the same lists. A form you may not open is refused as missing. Needs `forms.view`.
- `forms export-bundle <id> --out <file>` writes the latest published version as a form-template zip, as **Export as marketplace bundle** does. A form never published is refused. Needs `forms.edit`.

`--json` prints the form as JSON. For the two exports it prints where the file went.

## Submit a form entry

```text
Usage: openldr forms submit [options] <id> <answersFile>
```

```
openldr forms submit form-sample-order answers.json
```

- `forms submit` saves one entry to a form, as the form page does when you submit it. `<id>` is the form id that `forms list` shows. `<answersFile>` is a JSON file with one object of answers keyed by field id, for example `{"fld-ord-priority": "routine", "fld-ord-notes": "Repeat sample"}` for part of the seeded Lab order form, `form-sample-order`. The field ids are the `id` of each entry in the form definition's `fields` list. The seeded forms are in [packages/forms/src/samples/forms.ts](https://github.com/Open-Laboratory-Data-Repository/openldr/blob/v{{version}}/packages/forms/src/samples/forms.ts). A test on a lab order is answered with the catalog's own id, not the short test code: `{"system": "urn:openldr:codesystem:test-catalog", "code": "tst-..."}`. `openldr test-catalog list --json` shows it as `code`, beside the short code in `testCode`. On an installed server, copy the file into the data folder first, as in [Pass a file to the installed CLI](#pass-a-file-to-the-installed-cli).
- The answers are checked as in Studio: required fields, options, codes and reference ranges. A refused answer prints each field and its reason, and nothing is saved. A key that is not a field id on the form is refused too, so a typo is not dropped without a word.
- A requisition number that was already entered is refused. The message says who entered it and when.
- If the save fails part way, the message says how many records were stored and gives the run id. When it says not to submit again, do not: a second submit stores a second copy.
- You need the `forms.submit` permission, and the form must take one of your roles (see [Who may open and submit a form](#who-may-open-and-submit-a-form)). Signed in, the entry is yours and your data limit applies. Run locally on the server, the entry is recorded as `<OS user> (CLI)` and every form takes it. Each saved entry is audited as `form.response.submit`. `--json` prints the result as JSON.

## List, export and import dashboards

```text
Usage: openldr dashboards list [options]
Usage: openldr dashboards export [options] <id>
Usage: openldr dashboards import [options] <file>
```

```
openldr dashboards list
openldr dashboards export "<dashboard id>" --out general.json
openldr dashboards import general.json
```

- `dashboards list` shows the dashboards you may see: the id, the name and the number of widgets. The default dashboard is marked. The id is what `dashboards share` and `dashboards export` take. Run locally on the server, it lists every dashboard.
- `dashboards export <id> --out <file>` writes one dashboard to a JSON file, the same file **Export** on the dashboard page writes. The file holds the name, layout, widgets, filters and refresh time. It does not hold the id, the owner or who may see it. A dashboard you may not see is refused as missing.
- `dashboards import <file>` adds a dashboard from such a file, as **Import** on the dashboard page does. It gets a new id. If you already see a dashboard with that name, it gets " (2)" or the next free number. It never replaces a dashboard. A file exported from Corlix is read too. A file without a text `name` and a `widgets` list is refused, so another JSON file never becomes an empty dashboard.
- Signed in, you own the dashboard you import. Run locally on the server, it has no owner. Import needs the `dashboards.create` permission. While the `dashboard.raw_sql` flag is off, a file with SQL widgets or filter options SQL is refused, as it is in Studio. Each import is audited as `dashboard.create`.

## Who may see a dashboard

`openldr dashboards share <dashboard-id>` shows which roles may see a dashboard and its data. It is the CLI side of the dashboard's **Share** sheet. A list left empty means every role with the permission. The owner and admins always see it.

| Flag | What it does |
| --- | --- |
| `--roles <roles>` | Roles that may see it, as slugs or ids, comma separated. Replaces the list. |
| `--clear` | Empty the list, so every role with the permission may see it again. |
| `--json` | Print the list as JSON, as role ids. |

Signed in, you see only dashboards you may see, and only the owner or an admin may change the list. Run locally on the server, the CLI acts as an admin and records the actor as `cli`. An unknown role or dashboard is refused and nothing changes. Each change is audited as `dashboard.share.set`.

A person who can only view dashboards sees data only through the dashboards shared with them. Their widgets run as saved. Writing a query of their own needs `dashboards.edit`.

```
openldr dashboards share default
openldr dashboards share default --roles lab_manager,data_analyst
openldr dashboards share default --clear
```

## A user's data limit

`openldr users scope <subject>` shows a user's data limit. It is the CLI side of the **Data** row in the Users sheet. The subject is the user's sign-in subject, or the user id for an account that has none. With a limit, dashboards count only requests sent from the listed places, or tested at them.

| Flag | What it does |
| --- | --- |
| `--facility <ids>` | Register facility ids, comma separated. |
| `--district <pairs>` | Districts as `Region/District`, comma separated, because district names repeat across regions. |
| `--region <regions>` | Regions, comma separated. |
| `--none` | Limited with nothing listed, so the user sees no dashboard numbers. Needs `--force`. |
| `--force` | Needed to set a limit, because it takes permissions away. |
| `--all` | Remove the limit, so the user sees everything. |
| `--json` | Print the limit as JSON. |

It needs `roles.manage`. One limit lists at most 300 places. Every place must be in the facility register, or the command is refused and nothing changes. Run locally on the server, the actor is recorded as `cli`. Each change is audited as `user.data_scope.set`.

A limited user loses reports, patients, queries, exports, workflows, connectors, audit, activity, held corrections, the facility register and sync, and cannot create or edit dashboards. They never run SQL widgets. They keep forms, including patient search inside a form, which the limit does not cover. A new facility code counts only after the facility map is rebuilt.

```
openldr users scope 3f2a9c1e
openldr users scope 3f2a9c1e --region Dodoma --district Arusha/Arumeru --force
openldr users scope 3f2a9c1e --all
```

## Rebuild the requisition index

OpenLDR keeps an index that finds an order by its requisition number. It keeps the index current as orders arrive, from forms and from other systems. Rebuild it only if an error kept an order out of the index, or after orders were deleted from the store. A lab plugin is planned that will use this index for reception.

```
openldr lab requisitions rebuild --force
```

It empties the index and indexes every current order again. It prints `Indexed <n> orders by requisition number.`, and `--json` prints `{"indexed":<n>}`. It refuses without `--force`, with `Refusing to rebuild the requisition index without --force.`, because it rewrites the whole index. Signed in, the account needs **Danger zone**. Each rebuild is audited as `lab.requisitions.rebuild`.

## Call a plugin action

`openldr plugin call <plugin> <action> --input '<json>'` runs one action of an installed plugin, as the plugin's page does. Use it for a plugin's settings on a lab that runs without a browser. For example, `openldr plugin call lab lab_settings_get` prints the lab plugin's settings.

- The action's own permission applies. On this machine, the CLI holds every permission. Through the server, it holds only the signed-in account's permissions and data limit, and the account also needs **View marketplace**.
- `--input` is the action's input as JSON. Without it the action gets `{}`.
- The command prints the plugin's answer. It exits 1 when the plugin or CE refuses, and says why. `--json` prints the answer as JSON.
