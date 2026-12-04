# Goal audit, first pass (2026-12-04)

The computer-use checklist tests features we built, so a feature we never built can never fail a
row. K5 ("Open a workflow dataset") passed for both testers, yet in a team demo nobody could find
how to make a dataset, and a team member asked where the plugin-writing guide is. This audit starts
from what each kind of user comes to do, and checks each goal for a screen or command and a guide.

Method: Claude listed goals per role, then checked guide headings and the code, with `file:line`
proof. No screens were opened and no code was changed. Every gap is a hypothesis until proved
(AGENTS.md section 2).

Roles: lab technician, lab manager, data analyst, administrator, IT operator, central admin,
plugin developer, pack author. Lab technician daily work and central national reporting got only
a light look.

13 goals: 9 confirmed, 1 refuted, 2 convention-conflict, 1 deferred.

| ID | Goal, in the user's words | Verdict | Proof | Cost |
|----|------|---------|-------|------|
| G1 | "Make a dataset myself" | REFUTED | Workflows: add Materialize Dataset after SQL Query (`apps/studio/src/docs/0.1.8/en/report-pipeline.md:51`). The Query guide only points there (`query.md:353`). Hard to find, not missing. | Small: Query guide pointer |
| G2 | "Show my workflow's dataset on a dashboard" | CONFIRMED | Promised at `dashboard.md:611`. Works only with flag `workflow.dataset_publish_enabled`, default off (`packages/config/src/feature-flags.ts:34`), named in no guide. The copy is `wf_ds_<name>` with one `data jsonb` column (`packages/bootstrap/src/index.ts:1580`, `:481`), awkward to chart. | Medium |
| G3 | "Write and ship my own plugin" | CONFIRMED (docs) | Tools exist: `openldr artifact keygen/new/build/pack/sign/test/publish` (`packages/cli/src/program.ts:1958`). Docs give one table row (`apps/web/src/docs/0.1.8/en/cli.md:148`). `wasm/openldr-plugin-sdk` and `packages/plugin-ui-sdk` have no README. No scaffold-to-publish guide. | Medium: one guide, en/fr/pt |
| G4 | "Make a dashboard card or side panel" | CONFIRMED (docs) | Feature works; only route is the reference plugin from a source checkout (`apps/studio/src/docs/0.1.8/en/plugin-sites.md:163`). No author docs. Both testers failed O6. | Inside G3's guide |
| G5 | "Write a content pack" | CONFIRMED (docs) | CE installs 12 step kinds (`packages/bootstrap/src/content-pack-install.ts`). `apps/web/src/docs/0.1.8/en/profile-packs.md` documents 4 (role, layout, form, needs); `datasets`, `custom-queries`, `test-mappings`, `result-mappings`, `link-matching`, `value-set`, `code-system`, `facility-register` are named or absent (`profile-packs.md:13`). | Medium |
| G6 | "Set up the lab module" | CONFIRMED (stale) | `apps/web/src/docs/0.1.8/en/lab-plugin.md:1` describes the archived "lab" plugin, says "not in the marketplace yet", never names lab-bench (replaced it 2026-11-26). | Small |
| G7 | "Back up my server regularly" | CONFIRMED | Only backup steps are inside an upgrade (`apps/web/src/docs/0.1.8/en/upgrading.md:146`). No routine or scheduled backup guide for a server install; no `openldr` backup command. | Medium |
| G8 | "Remove OpenLDR from a server" | CONFIRMED | No remove/uninstall section in `install.md` or `windows-server.md`. Only the standalone has one. | Small |
| G9 | "Connect to a SQL Server in another install" | CONFIRMED | Both testers failed N3: the evaluation install publishes no port, no guide gives the address. | Small, docs |
| G10 | "Let lab-bench use a database connection" | DEFER-YAGNI | A database connection lists import plugins only (O8). Build only if a lab needs lab-bench to read an outside database. | |
| G11 | "Install a profile pack" | CONFIRMED (content) | Marketplace has two report packs, no profile pack (O10). | Content, no code |
| G12 | "Enter results without a plugin" | CONVENTION-CONFLICT | The lab module is a plugin by decision; CE works without it. | |
| G13 | "Edit a patient's details in CE" | CONVENTION-CONFLICT | `apps/studio/src/docs/0.1.8/en/patients.md:65`: corrections belong in the source system. | |

## Codex review (relay #865, 2026-12-04)

Codex agreed with all 13 verdicts and added six goals. 19 goals in all: 11 confirmed, 4 refuted,
3 convention-conflict, 1 deferred. Its notes on the first 13:

- G1: a direct link from Query to Materialize Dataset is justified by the demo.
- G2: the switch's label is at `apps/studio/src/i18n/en.ts:1133`; SQL can read the JSON column, a
  typed chart path is unproven.
- G3: `packages/marketplace/src/scaffold.ts:23` writes a starter README, so some guidance exists;
  no guide joins scaffold, permissions, signing and install.
- G4: author docs and a published test plugin with a card are two separate gaps.
- G6: the marketplace lists lab-bench 0.7.0 (`openldr_ce-marketplace/index.json:77`), and
  `lab-plugin.md:58` wrongly says authorised results cannot be amended.
- G9: true for the bundled SQL Server demo (`deploy/install/docker-compose.mssql.yml` publishes no
  port), not for an outside SQL Server.

Added:

| ID | Goal | Verdict | Proof | Cost |
|----|------|---------|-------|------|
| G14 | Lab technician: amend an issued report and keep the original | REFUTED | `openldr-ce-plugin-lab-bench/docs/en.md:28` documents it for 0.7.0. The stale CE page belongs to G6. | Goal row only |
| G15 | Lab manager: record a quality exception and its fix | REFUTED | `openldr-ce-plugin-lab-bench/docs/en.md:34`. | Goal row only |
| G16 | Analyst: run a report schedule at a chosen local hour | CONFIRMED | Fixed at 06:00 UTC (`packages/reporting/src/schedule-period.ts:6`); `reports.md:413` says there is no time setting. Claude checked both lines. | Medium |
| G17 | Site admin: know when central gets my decision | CONFIRMED (docs) | `central-changes.md:24` and `sync.md:224` say "next sync"; `packages/bootstrap/src/site-change.ts:70` sends it at once. Claude checked both. | Small |
| G18 | IT operator: recover a local admin's lost password | REFUTED | `apps/web/src/docs/0.1.8/en/cli.md:324`, `cli-access.md:52`. | Goal row only |
| G19 | Central: send DHIS2 data from CE core | CONVENTION-CONFLICT | AGENTS.md section 8: product integrations live in their plugin. | Plugin check |

Next: confirmed goals become checklist rows that state only the goal, with no steps, so a tester
must find the way alone.

## CLI commands with no Studio action (Codex relay #867)

Codex matched all 265 `openldr` commands at bc6461b56: 197 have a Studio path, 24 partly, 44 none.
Its full list: `/home/fredrick/.codex/visualizations/2026/12/02/01a23749-4ff3-75c2-addf-bf3ed98c493a/cli-studio-inventory.md`.
Grouped here by goal. Most CLI-only commands are server, recovery or authoring work, where the CLI
is the right place. AGENTS.md section 6 asks every Studio feature to have a CLI command, not the
other way round.

12 groups: 3 confirmed, 2 convention-conflict, 7 deferred.

| ID | Goal | Verdict | Proof | Cost |
|----|------|---------|-------|------|
| C1 | "Download the GLASS-AMR submission file from Studio" | CONFIRMED | `/api/reports/glass/ris.csv` exists (`apps/server/src/reports-routes.ts:65`) and `openldr report glass-export`; no Studio action calls it (Claude checked). | Small UI |
| C2 | "Give a user two roles in Studio" | CONFIRMED | Users saves one role: `apps/studio/src/users/UserDialog.tsx:298` sends `[selectedRoleId]`, while the CLI adds several. The C4 BUG in both runs. Claude checked. | Medium |
| C3 | "See, clear or retry held sync records at central" | CONFIRMED | The site report shows counts only (`apps/studio/src/pages/settings/SiteReportSheet.tsx:166`, Claude checked); `sync divergence` and `sync quarantine` are CLI only. | Medium |
| C4 | "Check a code or translate it against a value set" | DEFER-YAGNI | `terminology validate-code` and `translate`. No lab has asked; terminology admins have the CLI. | |
| C5 | "See every register import run and its conflicts" | DEFER-YAGNI | `facilities import-runs`, `facilities conflicts`. | |
| C6 | "Run direct import jobs from Studio" | CONVENTION-CONFLICT | `import start/stop/status/resume/failures`: CDR Source's own pages cover its copy and check jobs; product UI lives in plugins (AGENTS.md section 8). | |
| C7 | Server, recovery and authoring commands | CONVENTION-CONFLICT | `db migrate/reset/reproject`, `auth setup-code`, `auth rebind-issuer`, `storage copy`, `export`, `sync export/import`, `lab requisitions rebuild`, `artifact *`, `plugin install/run/test`, `ingest`, `login/logout/whoami`, `commands`, `errors list`: they need the server or a terminal by nature. | |
| C8 | "See queue counts, retry a batch, find records with no provenance, check roles" | DEFER-YAGNI | `queue status`, `pipeline retry`, `provenance audit`, `roles doctor`. Revisit if support keeps asking for them. | |
| C9 | "Load the WHONET AMR database from Studio" | DEFER-YAGNI | `terminology import` WHONET loader is CLI only. | |
| C10 | "Amend a site's result or merge patients at central" | DEFER-YAGNI | `sync amend`, `sync merge-patient`. | |
| C11 | "Change another user's preferences" | DEFER-YAGNI | `user preferences set/show` for another user. | |
| C12 | "Rebuild every pack dataset at once" | DEFER-YAGNI | `db datasets rebuild`; Studio rebuilds one at a time. | |
