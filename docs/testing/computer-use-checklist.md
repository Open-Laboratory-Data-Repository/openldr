# OpenLDR CE: computer-use feature checklist

Draft for agreement, 2026-12-03. Revised after Codex review #843 (8 findings, all taken). Nothing is
run until the operator approves it. Calls marked "Claude's call" are open to the operator.

Testers: read `docs/testing/TESTER-BRIEF.md` first. It says how to act, how to use the virtual
screen, and how to keep your place.

## How a run works

- One tester runs the whole list from the top: first Claude, then Codex. The operator then compares
  the two columns.
- Models (operator's rule, agreed 2026-12-03): Claude runs on Claude Sonnet 5.5 (`claude-sonnet-5-5`)
  only. Codex runs on GPT-6.2 Sol (`gpt-6.2-sol`) only, OpenAI's tier match for Sonnet as Codex
  proposed and the operator approved. Write the exact model ID in "Where a run is". A run on any
  other model does not count.
- How a tester acts (operator's decision 2026-12-03):
  - Studio and every web page: through a browser, by clicking and typing, like a person.
  - Terminal steps: through the tester's own shell, running only the exact commands a guide gives
    (the installer, the `openldr` CLI, the webhook call in "Load data", the backup commands in
    "Upgrading"), with only the values the guide says to fill in changed.
  - Not allowed: writing your own scripts or code, reading OpenLDR's source to find an answer, or
    using the database in a way no guide describes.
  - Data goes in only from the files in `docs/testing/fixtures/README.md`, and only the ways a
    guide gives: Studio's import pages, the webhook command in the guides, the scripts shipped in
    `examples/` (run as their README says; they are part of the release, not the tester's own), and
    the `openldr` import and load commands. So both runs load the same data the same way.
  - The desktop app's own window and tray: through the shared virtual screen only
    (`docs/testing/vscreen/vscreen`: `shot` to look, `click`, `rclick`, `type`, `key` to act, `run`
    to start a program). Both testers use the same commands, so they have the same eyes and hands,
    and nothing reaches the operator's own desktop.
- Scratch environment on this computer (the operator's Linux box). Everything runs here: both
  OpenLDR server installs (site and central), the desktop app, the standalone launcher, SQL Server.
  It can be wiped and reinstalled between runs. Make whatever users, data and settings a step needs.
- No help from the operator during a run, from install to the last row. If the tester needs the
  operator for anything (a password, a click, a fix), that row is FAIL for the tester. Host
  preparation agreed before the run, the same for both testers, is not help.
- Leave everything else on this computer alone: the operator's dev stack (ports 3000, 5173, 5174,
  4173, its Postgres and Keycloak containers) and the other Docker containers. Ports 80 and 443 are
  taken by another container, so every install here uses its own ports (below). Stop and remove only
  what a run itself started.
- Each run starts from a clean machine and writes its scores in its own column.
- Both runs use the same inputs, so the scores compare: OpenLDR 0.1.17 (installer `--version 0.1.17`,
  desktop app and launcher 0.1.17), the installer flags below, the same plugin and content-pack
  versions, and the input files listed in `docs/testing/fixtures/README.md`. Record them in "Where a
  run is".
- Install flags (Claude's call): the site is `install.sh --auth local --seedless --dir ~/cu-test/site
  --http-port 8081 --https-port 8444`, so A7 tests loading sample data. Section R adds central:
  `install.sh --auth keycloak --dir ~/cu-test/central --http-port 8082 --https-port 8445`, because
  enrolling a site needs Keycloak. Change a port only if it is taken, and record the change.
- Each row gets at most 15 minutes, except the LOINC and SNOMED CT imports (E9, E10), which get
  90 minutes each. Past that, score it FAIL ("ran out of time") unless OpenLDR is at fault.

## Scores

Write one of these in your column for every row:

| Write | Score | When |
|-------|-------|------|
| `PASS` | +1 | The step worked and the result matches "Pass when". |
| `FAIL: <what went wrong>` | -1 | The tester could not do the step, but OpenLDR was not at fault: a wrong click, misread screen, gave up, ran out of time. |
| `BUG: <what OpenLDR did wrong>` | 0 | A real OpenLDR error or blocker. Say what you saw, the page, and the exact message. |
| `BLOCKED by <id> (<cause>)` | none | A row this one needs scored FAIL or BUG, or was itself BLOCKED, so it was not tried. Name the first row that broke the chain. |

Stop rule: rows marked **root** are needed by everything after them (A1 to A5 are the common roots).
A failure in any other row, A7 included, blocks only the rows whose Needs list it. If a root row scores
FAIL or BUG, stop the run there, write the reason, and mark nothing else. Otherwise mark every row
that needs it, directly or through another row, BLOCKED and carry on.

A step is PASS only when every part of "Pass when" holds. Partly working is BUG (or FAIL), with the
reason.

## Before each run (preflight, not scored)

Check these and write the result in "Where a run is". If one is missing, do not start: it is a
setup gap, not a score.

- OpenLDR 0.1.17 is published (GitHub release `v0.1.17`, images `:0.1.17`) and signed with the
  release key trusted in `packages/core/src/release-keys.ts`.
- OpenLDR 0.1.18 is published and signed with the same key: the update rows (V6, X2) update 0.1.17
  to it. The refusal row (X3) needs no newer release.
- Ports free on this computer: 8081, 8444 (site), 8082, 8445 (central), 8083, 8446 (SQL Server
  evaluation install), 3100 (standalone launcher). The operator's dev API already uses 3000.
- `~/cu-runs/<tester>.log` is empty or moved aside, so `cu-watch` reads only this run.
- `~/cu-test/` does not exist yet (a fresh start), and no desktop app or launcher data folder from
  an earlier run is left (see V8 and U6).

## Where a run is

Each run keeps this block up to date, so a power cut or a new session can pick it up:

| | Claude | Codex |
|---|---|---|
| Model (exact ID) | claude-sonnet-5-5 | gpt-6.2-sol |
| Started (date, time) | | |
| Install kind and settings | | |
| Last row done | | |
| Stopped at (if stopped) | | |
| OpenLDR build (version, image tag) | | |
| Plugin, pack and fixture versions | | |
| Rows attempted | | |
| Total score | | |
| PASS / FAIL / BUG / BLOCKED counts | | |

Run order is the order of this file. "Needs" lists the rows a row depends on; A rows are needed by
everything.

---

## A. Install and first start (root)

| ID | Step | Pass when | Needs | Claude | Codex |
|----|------|-----------|-------|--------|-------|
| A1 | Prepare the host as the web guide "Install" says (Linux, Docker). **root** | Docker runs; the host meets "Requirements". | | | |
| A2 | Install the server edition: `install.sh --version 0.1.17 --auth local --seedless` with the folder and ports below. **root** | The installer finishes with no error and prints the address. | A1 | | |
| A3 | Open Studio at the printed address in a browser. **root** | The Studio sign-in or setup page shows. The certificate warning, if any, is handled as the guide says. | A2 | | |
| A4 | Get a setup code (`openldr auth setup-code`) and create the first administrator. **root** | The admin is created and lands in Studio. | A3 | | |
| A5 | Sign out, then sign in again as the admin. **root** | Sign-in works; the dashboard shows. | A4 | | |
| A6 | First run: name the laboratory. | The name shows where the guide says. | A5 | | |
| A7 | First run: load the sample data (the install was seedless). | Sample data loads; dashboards show numbers. | A5 | | |
| A9 | Sign in to the CLI as the admin (web guide "CLI access", `openldr login`). | `openldr whoami` names the admin. | A5 | | |
| A8 | Read the setup checks, follow one warning, run the checks again. | The report shows; the fixed warning clears. | A5 | | |

## B. Your own account

| ID | Step | Pass when | Needs | Claude | Codex |
|----|------|-----------|-------|--------|-------|
| B1 | Change your password, sign out, sign in with the new one. | The old password is refused, the new one works. | A5 | | |
| B2 | Sign in with a wrong password several times. | Sign-in is refused; the lock message matches the guide. | A5 | | |
| B3 | Change language to French, then Portuguese, then back to English. | The whole UI switches each time; no raw `{keys}` show. | A5 | | |
| B4 | Switch light and dark theme. | The theme changes and stays after a reload. | A5 | | |
| B5 | Choose which page opens first; sign out and in. | That page opens after sign-in. | A5 | | |
| B6 | Collapse and expand the sidebar for more room. | The page widens; the choice is remembered. | A5 | | |

## C. Users, roles and layouts

| ID | Step | Pass when | Needs | Claude | Codex |
|----|------|-----------|-------|--------|-------|
| C1 | Create a user `tech1` with role Lab technician and a temporary password. | The user is listed with that role. | A5 | | |
| C2 | Sign in as `tech1` with the temporary password. | Studio asks for a new password before anything else. | C1 | | |
| C3 | Set the new password as `tech1`. | Sign-in works; only lab-technician pages show. | C2 | | |
| C4 | As admin, edit `tech1`'s profile and add a second role. | The change saves and shows on the user. | C1 | | |
| C5 | Disable `tech1`; try to sign in as `tech1`. | Sign-in is refused. | C1 | | |
| C6 | Restore `tech1`; sign in again. | Sign-in works. | C5 | | |
| C7 | Reset `tech1`'s password. | A new temporary password is shown once; it works and forces a change. | C1 | | |
| C8 | End `tech1`'s sessions while `tech1` is signed in (second browser). | `tech1`'s open session stops working. | C1 | | |
| C9 | Make an access key for a user; revoke it. | The key shows once; after revoke, the check the guide gives refuses it. | C1, A9 | | |
| C11 | Inspect a role before changing it. | Its permissions and members show. | A5 | | |
| C12 | Create a role with chosen permissions; give it to a user. | The user sees only what the role allows. | C1 | | |
| C13 | Change the role's description and permissions. | The change takes effect for its user. | C12 | | |
| C16 | Create a sidebar layout for a team; give it to a role. | Users with that role see that sidebar. | C12 | | |
| C17 | Change the layout; choose a layout for yourself; return to the role default. | Each change shows in the sidebar. | C16 | | |
| C18 | Remove the unused layout. | It is gone from the list. | C16 | | |
| C19 | Create a throwaway role `temp-role`, give it to a user, then delete the role. | It is gone; its user falls back as the guide says. | C1 | | |

## D. Laboratory, settings and data exposure

| ID | Step | Pass when | Needs | Claude | Codex |
|----|------|-----------|-------|--------|-------|
| D1 | Save the laboratory details (name, address, contact, country, timezone). | They save and show again after reload. | A5 | | |
| D2 | Upload a laboratory logo; remove it; upload again. | The logo shows and is removed as asked. | D1 | | |
| D3 | Read the running version and update state. | Version and update state show. | A5 | | |
| D4 | Turn automatic update checks off and on. | The setting changes and stays. | A5 | | |
| D5 | Change a runtime limit. | The new value saves and shows. | A5 | | |
| D6 | Change incoming-data validation level. | The level saves; it is shown as set. | A5 | | |
| D7 | Hide an extra dashboard column in Data exposure; discard an unsaved change. | The hide saves; the discarded change does not. | A5 | | |
| D8 | Show a personally identifying column (with the PII approval), then hide it again. | The warning appears; both changes save. | A5 | | |
| D9 | Read the Environment page. | The install's values show; secrets are not shown. | A5 | | |
| D10 | Feature flags: turn "Dashboard raw SQL" on, check the save message; turn it off; turn it on again for L3. | Each change saves and takes effect. | A5 | | |

## E. Terminology

| ID | Step | Pass when | Needs | Claude | Codex |
|----|------|-----------|-------|--------|-------|
| E1 | Open the ontology browser and search for a term. | Results show. | A7 | | |
| E2 | Browse a hierarchy; read and copy a concept. | The concept's details show; copy works. | E1 | | |
| E3 | Find a code and read its details. | Code details show. | A7 | | |
| E4 | Create a code system for your own list. | It is listed. | A5 | | |
| E5 | Add a term; change its display name. | The term shows with the new name. | E4 | | |
| E6 | Import several terms from a file. | The terms are added; the count matches the file. | E4 | | |
| E7 | See which codes a value set allows. | The codes show. | A7 | | |
| E8 | Create an allowed-code list (value set). | It is listed with the chosen codes. | E5 | | |
| E9 | Import LOINC 2.82 with Studio's "Import distribution" (in-app guide "Terminology"), from the LOINC zip in the fixtures; accept the licence as the importer asks. | The import finishes; a LOINC code (for example 718-7) can be found with its name. | A5 | | |
| E10 | Import SNOMED CT (international, June 2026) the same way, from its zip in the fixtures. | The import finishes; the ontology browser finds a SNOMED concept (for example 119297000, Blood specimen) and shows its hierarchy. | A5 | | |

## F. Test catalog

| ID | Step | Pass when | Needs | Claude | Codex |
|----|------|-----------|-------|--------|-------|
| F1 | Add a test; finish and save it. | The test is listed. | A5 | | |
| F2 | Make the test available at this lab; set this lab's name and specimen choices. | The lab-specific values save. | F1 | | |
| F3 | Change a test's Test code. | The new code shows. | F1 | | |
| F4 | Find tests and export them. | The export file downloads with the tests. | F1 | | |
| F5 | Import a test-list file: map columns, resolve values, review, apply. | The tests are added as the review said. | A5 | | |
| F6 | Choose the result fields for a test. | They save. | F1 | | |
| F7 | Set a reference band; limit a range by country, dates or pregnancy. | The ranges save and show. | F6 | | |
| F8 | Add critical limits to a reference band. | They save and show. | F7 | | |
| F9 | Set the turnaround time; review. | It saves. | F1 | | |
| F10 | Add a new test and fill it from LOINC 2093-3 (Cholesterol), as "Fill a test from LOINC" says; then add a result field from the test and link a result field to LOINC. | Name and short name fill from LOINC; a category is chosen or shown as suggested; the matching specimen types (Serum, Plasma) are ticked or shown as suggested; the Cholesterol result field is added with LOINC's unit; all of it saves. | F1, E9 | | |
| F11 | Add another code for the test. | The code shows on the test. | F1 | | |
| F12 | Link a received test code to the catalog; match received result codes to the dictionary. | The links save. | A7, F1 | | |
| F13 | Rebuild the requisition index. | It finishes as the guide says. | A5 | | |
| F14 | Specimen suggestions through SNOMED: add a specimen type the 15 built-in ones do not include (Vaginal swab), and map it to its SNOMED code, found with the SNOMED CT browser, as "Specimen types and SNOMED" in the in-app guide "Test catalog" says. Then add a new test and pick a LOINC code for a vaginal specimen. | The SNOMED code is found in the browser and the link saves; the LOINC pick ticks Vaginal swab or shows it as suggested. | E9, E10, F10 | | |

## G. Facilities

| ID | Step | Pass when | Needs | Claude | Codex |
|----|------|-----------|-------|--------|-------|
| G1 | Register the source of your facility list. | The source saves. | A5 | | |
| G2 | Start a facility record, finish and save it. | It is listed. | G1 | | |
| G3 | Find and change a facility; see what changed. | The change and its history show. | G2 | | |
| G4 | Import a register file: choose file, map columns and fixed values, decide unrecognised values, review, apply. | The facilities are added as the review said. | G1 | | |
| G5 | Refresh an existing register. | Changes apply as reviewed. | G4 | | |
| G6 | Link received codes that match the register; link a code that differs in the source. | The links save. | A7, G4 | | |
| G7 | Limit user `tech1`'s data to some places (facilities). | `tech1` sees only those places in patients and dashboards. | C1, G2 | | |

## H. Patients

| ID | Step | Pass when | Needs | Claude | Codex |
|----|------|-----------|-------|--------|-------|
| H1 | Find a patient and read their details. | Details show. | A7 | | |
| H2 | Name an identifier system and show it in the list; find a patient by it. | The column shows; search finds the patient. | H1 | | |
| H3 | Find records marked Merged; follow a replacement reported by the source. | They show as the guide says. | A7 | | |
| H4 | Inspect a possible duplicate group; record that it holds different people; show it again. | Each action works and shows. | A7 | | |
| H5 | Export open duplicate groups. | The file downloads. | A7 | | |

## I. Forms and lab orders

| ID | Step | Pass when | Needs | Claude | Codex |
|----|------|-----------|-------|--------|-------|
| I1 | Start a request-form design; choose starter-pack fields; save a draft. | The draft is listed. | A5 | | |
| I2 | Change a field's wording; try the design without capturing data. | The preview shows the change; nothing is stored. | I1 | | |
| I3 | Save and publish the design. | It is published with a version. | I1 | | |
| I4 | Make a later change and publish it; compare with the earlier version. | Both versions show; the difference shows. | I3 | | |
| I5 | Restore the content of a published snapshot; publish it. | The restored content is published. | I4 | | |
| I6 | Choose who may open and submit the form. | A user without access cannot open it. | I3, C1 | | |
| I7 | Export the form; import it from the file. | The imported form matches. | I3 | | |
| I8 | Make a separate draft; archive or delete an unused copy. | The copy is archived or deleted. | I3 | | |
| I9 | Lab order: choose the patient, test and specimen; review and submit. | The order is saved and listed. | A7, F1 | | |
| I10 | Enter a form at your own site; see its entries. | The entry is listed. | I3 | | |
| I11 | Fix a repeated requisition number. | The fix saves as the guide says. | I9 | | |
| I12 | Mark an entry as entered in error; choose which answers the entries list shows. | Both changes show. | I10 | | |

## J. Workflows and loading data

| ID | Step | Pass when | Needs | Claude | Codex |
|----|------|-----------|-------|--------|-------|
| J1 | Find the shipped Ingest workflow; set its webhook secret. | The secret saves. | A5 | | |
| J2 | Send a practice row to Ingest; map it; save the mapping; send it again. | The run succeeds; the records are stored. | J1 | | |
| J3 | Find the stored practice records. | They show where the guide says. | J2 | | |
| J4 | Read a run and its webhook receipt. | The run detail and receipt show. | J2 | | |
| J5 | Map to FHIR: get a sample, pick a column per field, add a rule, test, inspect records, save. | The mapping saves and its test passes. | J1 | | |
| J6 | Build and run a warehouse-count workflow. | The run finishes with a count. | A7 | | |
| J7 | Export a workflow; make a copy; import the export; remove the custom one; restore a shipped one. | Each action works. | J6 | | |
| J8 | Load a file through the installed CLI (web guide "Load data"). | The records arrive. | J1, A9 | | |
| J9 | Import the example workflow `examples/workflows/ingest-lab-rows.workflow.json`, set its webhook secret, turn it on, then send `examples/workflows/payload.json` with `examples/workflows/send.sh` as `examples/workflows/README.md` says. | The run stores the three made-up patients (surname Example, IDs starting `EXAMPLE-`) with their results; nothing is held. | J1 | | |

## K. Query

| ID | Step | Pass when | Needs | Claude | Codex |
|----|------|-----------|-------|--------|-------|
| K1 | Browse a source table. | Rows show. | A7 | | |
| K2 | Run a warehouse count; add a required date-range parameter; run with chosen dates. | Results show and change with the dates. | A7 | | |
| K3 | Save the query; rename it; put it in a group. | It is listed, renamed, grouped. | K2 | | |
| K4 | Export selected queries; review and import the file. | The imported queries match. | K3 | | |
| K5 | Open a workflow dataset. | Its rows show. | J6 | | |
| K6 | Remove a group and keep its queries; remove a saved query. | Both work as the guide says. | K3 | | |

## L. Dashboards

| ID | Step | Pass when | Needs | Claude | Codex |
|----|------|-----------|-------|--------|-------|
| L1 | Create a dashboard; add a widget. | The widget shows data. | A7 | | |
| L2 | Move and resize widgets; add a dashboard filter. | The layout saves; the filter changes the widgets. | L1 | | |
| L3 | Add a widget written in SQL. | It shows its result. | L1, D10 | | |
| L4 | Export, import and copy a dashboard. | The copies match. | L1 | | |
| L5 | Share a dashboard with some roles. | A user without those roles cannot see it. | L1, C12 | | |
| L6 | Sign in as the data-limited user `tech1` and open the dashboard. | Only that user's places count. | G7, L1 | | |
| L7 | Delete a dashboard. | It is gone. | L4 | | |

## M. Reports

| ID | Step | Pass when | Needs | Claude | Codex |
|----|------|-----------|-------|--------|-------|
| M1 | Find and open a report; choose filters; run it. | The result shows. | A7 | | |
| M2 | Download the document and spreadsheet. | Both files download and open. | M1 | | |
| M3 | Filter and arrange spreadsheet rows; refresh; read run history. | Each works. | M1 | | |
| M4 | Create a schedule; run it now; download its saved output; disable, change, remove it. | Each works. | M1 | | |
| M5 | Report designer: inspect a design; create a table design; choose its query, filter and preview defaults; choose a printed column. | The preview shows. | A7 | | |
| M6 | Save and inspect the PDF; publish a revision; inspect versions. | PDF opens; versions list. | M5 | | |
| M7 | Create the report library entry; export from the designer. | The report is in the library; export downloads. | M6 | | |
| M8 | Unpublish and delete a library report. | It is gone from the library. | M7 | | |
| M9 | Report pipeline: summary query, save as dataset, download rows, build workbook workflow, run it, set a rebuild schedule. | The workbook builds; the schedule saves. | K2 | | |
| M10 | Run a report from the CLI. | The CLI produces the report. | M1, A9 | | |

## N. Connectors

| ID | Step | Pass when | Needs | Claude | Codex |
|----|------|-----------|-------|--------|-------|
| N1 | Add a PostgreSQL connection to the site install's own analytics database (details as the in-app guide "Connectors" says where to find them); test it. | The test passes. | A5 | | |
| N2 | Change its settings; disable it; enable it again. | Each works. The connection stays for O8. | N1 | | |
| N3 | Make the SQL Server evaluation install from the web guide "Install" (Try SQL Server for evaluation) as its own install: `--dir ~/cu-test/mssql`, ports 8083/8446. At the site, add a SQL Server connection to that SQL Server (address and password as the guide shows) and diagnose it. Then stop and remove the evaluation install. | The diagnosis shows each check passing; the evaluation install is gone afterwards. | N1 | | |
| N4 | Add a second, throwaway connection and remove it. | It is gone; the first one is untouched. | N1 | | |

## O. Marketplace, plugins and profile packs

| ID | Step | Pass when | Needs | Claude | Codex |
|----|------|-----------|-------|--------|-------|
| O1 | Find a package; read it before installing. | Its details and permissions show. | A5 | | |
| O2 | Add a registry; change it. | It is listed and changes save. | A5 | | |
| O3 | Install lab-bench 0.6.2 from its local bundle, as the marketplace guide's "Use a local bundle from the CLI" says (bundle in `docs/testing/fixtures/README.md`); approve its permissions. | lab-bench 0.6.2 is installed and its pages show. | O1, A9 | | |
| O4 | Disable and enable the plugin. | Its pages go and come back. | O3 | | |
| O5 | Update lab-bench to 0.7.0 from the default registry; roll back to 0.6.2. | The version shows 0.7.0, then 0.6.2. | O3 | | |
| O6 | Plugin cards and panels: read a card, open a panel, switch them off and on. | Each works. | O3 | | |
| O7 | Give a role a plugin's permissions. | The plugin's pages appear for users of that role. | C12, O3 | | |
| O8 | Let the plugin use a connection. | The plugin is allowed. | N1, O3 | | |
| O9 | Remove the plugin. | It is gone. | O3 | | |
| O10 | Install a profile pack; read its summary; remove it. | Its roles and layouts appear, then go. | O1 | | |

## P. Network

| ID | Step | Pass when | Needs | Claude | Codex |
|----|------|-----------|-------|--------|-------|
| P1 | Share this OpenLDR on the network; open it by this computer's network address in a second browser profile (stands in for another PC). | Studio opens there over the network address. | A5 | | |
| P2 | Trust another OpenLDR's certificate; remove it. | It is listed, then gone. | A5 | | |
| P3 | Let a workflow call another host; unlock the list. | The host is allowed. | A5 | | |

## Q. Audit, activity and notifications

| ID | Step | Pass when | Needs | Claude | Codex |
|----|------|-----------|-------|--------|-------|
| Q1 | Find audit events for an action done earlier (for example C1); read one. | The event and its values show. | C1 | | |
| Q2 | Activity: follow one payload; show complete payloads; check whether the warehouse is up to date. | Each shows. | J2 | | |
| Q3 | Open notifications; read one. | They show. | A5 | | |

## R. Sync and central management (needs a second install)

The install from section A is the site. Central is a second install with Keycloak, because
enrolling a site needs Keycloak client administration (in-app guide "Distributed sync").

| ID | Step | Pass when | Needs | Claude | Codex |
|----|------|-----------|-------|--------|-------|
| R0 | Install central: `install.sh --auth keycloak --dir <other folder> --http-port <n> --https-port <n>`; sign in to its Studio as its admin. | Central's Studio opens and its Sites page loads. Setup only: a missing service here is FAIL, not BUG, unless OpenLDR is at fault. | A1 | | |
| R1 | At central, enroll the site. | The enrollment values show once. | R0 | | |
| R2 | At the site, enter the values in Distributed sync; save. | Sync runs; Activity shows no error. | R1 | | |
| R3 | At central, see the site's health. | The site shows its version and last report. | R2 | | |
| R4 | At central, set a plan for the site (revision 1). | The site's Central changes shows it, waiting. | R2 | | |
| R5 | At the site, decline revision 1. Then save a changed plan at central (revision 2) and approve it at the site. | Central shows "declined" for 1 and "applied" for 2. | R4 | | |
| R6 | At central, ask the site to add a user; approve at the site. | The user signs in with the temporary password and must change it; central sees "done". | R2 | | |
| R7 | Ask the site to reset and to disable that user; approve each. | The reset works; after disable, sign-in is refused. | R6 | | |
| R8 | Turn on "Keep a live link to central"; save a plan at central. | The site shows it within seconds. | R2 | | |
| R9 | Set the site's sync interval to 60 minutes and turn the live link off. At central, add two user jobs; wait until both show at the site (Sync now if needed). Then approve one in Studio and decline the other with the CLI (`openldr central approve-job`, `decline-job`). Time from each decision to central showing its result. | Each result shows at central within 10 seconds of its decision. | R6, A9 | | |
| R10 | At central, save a new plan revision; at the site, decline it with the CLI (`openldr central decline`); save another; approve it with the CLI (`openldr central approve`). | Central shows each result. | R5, A9 | | |
| R11 | At central, rotate the site's secret; put the new secret in the site's sync settings. | Sync works again with the new secret; the old one is refused. | R2 | | |

## S. Command line

| ID | Step | Pass when | Needs | Claude | Codex |
|----|------|-----------|-------|--------|-------|
| S1 | `openldr doctor`. | It reports the install's state. | A9 | | |
| S2 | List users and roles from the CLI. | They match Studio. | C1, A9 | | |
| S3 | Change a setting from the CLI. | Studio shows the new value. | A9 | | |
| S4 | Sign out of the CLI; run `whoami`; sign in again. | After sign-out the CLI says you are not signed in; after sign-in `whoami` names you. | A9 | | |

## T. Help and phone view

| ID | Step | Pass when | Needs | Claude | Codex |
|----|------|-----------|-------|--------|-------|
| T1 | Open the in-app docs; search; open a guide. | The guide shows, no broken images or raw keys. | A5 | | |
| T2 | Phone width: open Users, Dashboards, a report and Central changes at phone size. | Nothing is cut off; menus open on screen. | A5 | | |

## V. Desktop app (Linux)

| ID | Step | Pass when | Needs | Claude | Codex |
|----|------|-----------|-------|--------|-------|
| V1 | Install the desktop app with the Linux command in the web guide "Desktop app". | The installer finishes and the app is installed. On this computer it asks for the administrator password once (AppArmor profile); see "Host preparation" below. | A1 | | |
| V2 | Start the virtual screen (`vscreen start`). First run: start the app on it (`vscreen run` with the app's command from the guide); it starts its own OpenLDR; sign in. | Studio shows in the app window on the virtual screen. | V1 | | |
| V3 | The window and the tray: hide to tray, open again, quit from the tray. | Each works as the guide says. | V2 | | |
| V4 | Share on the lab network from the tray; open the shown address in a browser. | Studio opens there. | V2 | | |
| V5 | Connect mode: change the app to connect to the site server from section A; check its certificate. | The app shows the site's Studio. | V2, A5 | | |
| V6 | Update the app from 0.1.17 to 0.1.18 (web guide "Update"). | The app updates and starts on 0.1.18. | V2 | | |
| V7 | Lock this PC to OpenLDR: lock with a PIN; check that closing the window does nothing; unlock with `Ctrl+Shift+L` and the PIN; check a wrong PIN is refused; quit. Then check the app no longer starts at sign-in: no OpenLDR entry is left in `~/.config/autostart/`. | Each part works as the guide says, and no autostart entry is left. If one is left, remove it and write BUG. | V2 | | |
| V8 | Remove the app as the guide says, then delete its data folder as the guide's "Where the data is" says, so W starts clean. Stop the virtual screen (`vscreen stop`). | The app is gone and its data folder too. Removing the app also tries to remove the AppArmor profile with `sudo`; without a password that part ends with a warning and the profile stays. That warning is expected: score on the app and its data folder. | V1 | | |

## W. Standalone launcher (Linux)

| ID | Step | Pass when | Needs | Claude | Codex |
|----|------|-----------|-------|--------|-------|
| W1 | Build it as the web guide "Standalone" says (clone to `~/cu-test/standalone`, install, build). | The build finishes. | A1 | | |
| W2 | Before the first start, set the launcher's port to 3100 as "Change a setting" says (3000 is the operator's dev API). Start OpenLDR; find the data folder; create the first admin; sign in. | Studio opens on port 3100. | W1, V8 | | |
| W3 | Check, stop and restart it. | Each command does what the guide says. | W2 | | |
| W4 | Run a CLI command against it; change a setting. | Both work. | W2 | | |
| W5 | Share it on the lab network; open it in a second browser profile. | Studio opens there. | W2 | | |
| W6 | Back up and restore it. | The restore brings back a change made before the backup. | W2 | | |

## X. Self-update

The site install from section A is the update target: it is enrolled at central (R2) and still
active, because the revoke and the danger-zone rows come after this section.

| ID | Step | Pass when | Needs | Claude | Codex |
|----|------|-----------|-------|--------|-------|
| X1 | Add the Docker self-update helper to the site install: `install.sh --self-update --dir ~/cu-test/site` (with the site's ports). | The helper runs beside the site's services. | A2 | | |
| X2 | At central, put OpenLDR 0.1.18 in the site's plan; approve it at the site. | The site updates to 0.1.18 and comes back; central shows 0.1.18 for the site. | X1, R4 | | |
| X3 | At central, put OpenLDR 0.1.18 in the plan for a site that cannot self-update: enroll the standalone launcher from W (a source build), or use the guide's own refusal case. | The site refuses with the reason the guide gives (a source build cannot update itself); nothing changes. | W2, R1 | | |

## U. Danger zone and upgrade (last)

| ID | Step | Pass when | Needs | Claude | Codex |
|----|------|-----------|-------|--------|-------|
| U1 | Back up and prove the backup restores (web guide "Upgrading"). | The restore check passes. | A5 | | |
| U2 | Reset all dashboards to the sample. | Dashboards return to the sample. | L1 | | |
| U3 | Clear audit events and workflow run history. | Both lists empty, as the guide says. | Q1 | | |
| U4 | Restore internal factory defaults. | The install returns to its first state. | A5 | | |
| U5 | At central, revoke the site. | The site's next sync is refused. | R2 | | |
| U6 | Stop it and delete `~/cu-test/standalone` and its data folder. | Nothing of it is left running. | W2 | | |

## Host preparation (before both runs, the same for both)

The operator does these once, as `docs/testing/vscreen/HOST-SETUP.md` says:

- Install the virtual screen (`xvfb`, `fluxbox`, `stalonetray`, `imagemagick`, `xdotool`).
- Check the desktop app's AppArmor profile is already in place and matches what the installer
  writes (the check is in `HOST-SETUP.md`). Then V1 needs no password and runs unattended.
- Docker installed, and the run's user in the `docker` group (true on this computer today).
- Releases: 0.1.17 and 0.1.18 published and signed (see "Before each run").

## Not in this list

- Windows and macOS: this computer is Linux, and every row runs on this computer.
- Desktop app serial ports: no published plugin asks for a serial port, so nothing can open the
  port chooser.
