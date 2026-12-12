# Fixtures for the computer-use checklist

Every input file a checklist row needs, so both testers use the same ones. All values are made up:
no real patients, places or country codes.

Most files are the repo's own examples. A repo test runs each file in `examples/` through the same
checks as its import, so they import without change on the release they ship with. Use the copy in
the checkout of the release under test (0.1.31), not a newer one.

| Row | File | What it is |
|-----|------|------------|
| D2 | `docs/testing/fixtures/lab-logo.png` | A 128 x 128 PNG logo (blue square, white cross). |
| E6 | `examples/terminology/terms.csv` | Three terms (`code`, `display`). Import into the code system made in E4. |
| E8 | `examples/terminology/value-set.json` | A value set with the same three codes, for reference. |
| F5 | `examples/test-catalog/test-catalog.csv` | Three tests (`code`, `name`, `short_name`). |
| G4 | `examples/facilities/facilities.csv` | Three facilities (`national_code`, `name`). Use the source registered in G1. |
| G5 | `apps/web/public/docs-samples/example-facilities.csv` | A second register file, for the refresh. |
| H1 to H5 | `apps/web/public/docs-samples/user-guide/patients/example-patients.json` | Fictional patients, if the sample data has too few for the duplicate rows. |
| I7 | `examples/forms/lab-order.form.json` | A lab order form, as a second import besides the run's own export. |
| J2 | `examples/workflows/payload.json` | One practice row for the Ingest webhook. The in-app guide "Workflows" has the same row and the `curl` command. |
| J7 | `examples/workflows/ingest-lab-rows.workflow.json` | A workflow with a saved mapping, to import. |
| J8 | `apps/web/public/docs-samples/user-guide/workflows/example-patient.json` | A FHIR transaction bundle with one patient, for the CLI load. Copy it into the install's shared `data` folder first, as the web guide "Load data" says. |
| O3 | `bundles/lab-bench-0.6.2/` in the marketplace repository (`Open-Laboratory-Data-Repository/openldr_ce-marketplace`; on this computer `~/Projects/Repositories/openldr_ce-marketplace`) | lab-bench 0.6.2, signed by the reference publisher, installed as a local bundle so O5 can update it to 0.7.0 from the registry and roll back. |
| O6 | `ui-reference` 0.1.0 from Default registry (Marketplace) | The reference plugin, signed by the reference publisher. It has a dashboard card (Reference card), a side panel (Reference panel) and a page. Install it for O6; remove it afterward. |
| O10 | `bundles/collection-site-0.3.0/` in the marketplace repository (same repository as O3) | The collection-site profile pack, signed by the reference publisher: one role (Sample Clerk), one layout (Collection site) and a Lab request form, with no `needs` step. It is a local bundle only; Default registry does not list it. |
| K4 | `examples/queries/queries.json` | Saved queries, as a second import besides the run's own export. |
| L4 | `examples/dashboards/one-widget.dashboard.json` | A one-widget dashboard, as a second import besides the run's own export. |

Rows that import a file the run exported earlier (I7, K4, L4, J7, F4 and others) use that export
first; the files above are a second check.

## LOINC and SNOMED CT (read only, not copied)

The official distributions (licensed). They stay where they are; testers read them and never change,
move or copy them into the repo.

`cu-browser` may read files anywhere on this computer, so E9 and E10 upload each zip from the path
below. Nothing is copied.

| Row | File | What it is |
|-----|------|------------|
| E9 | `/home/fredrick/Projects/Repositories/corlix/fixtures/Loinc/Loinc_2.82.zip` | LOINC 2.82, official zip. |
| E10 | `/home/fredrick/Projects/Repositories/corlix/fixtures/SnomedCT/SnomedCT_InternationalRF2_PRODUCTION_20260601T120000Z.zip` | SNOMED CT international release, June 2026, RF2. |
