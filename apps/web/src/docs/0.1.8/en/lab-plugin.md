# The Laboratory plugin

The Laboratory plugin (ID `lab-bench`) adds a **Laboratory** page to the studio. Reception registers patients, orders tests and receives specimens. Result entry records results, and a second person reviews them in Review. An accepted result is issued to CE as a report. A correction issues a new edition and marks the old one superseded. Quality records control measurements and their corrective actions. CE works the same without the plugin.

## What it needs

- This release of CE. The plugin reads facilities, tests and patients through CE's host functions.
- Facilities in the facility register, and the tests your lab runs switched on in the test catalog. Each test needs a sample type, or reception cannot receive a specimen for it.

## Install it

Install it from **Marketplace** in the studio: search for **lab-bench**, read its signature and permissions, then approve the install. The studio's Marketplace guide shows each step. Marketplace lists the current version.

To install a downloaded bundle from the command line instead:

```sh
openldr artifact publish <bundle-directory> --to <registry-folder> --install --approve
```

Then restart the server. An install from the command line reaches a running server only after a restart.

## Give people access

The plugin adds six permissions. Grant them on the **Roles** page, or with `openldr roles grant <role> <key>`. [Plugin permissions](/docs/plugin-permissions) says which roles get them at install.

- `bench.intake`, **Laboratory reception**: register patients, order tests and receive specimens.
- `bench.operate`, **Operate Lab Bench**: receive specimens and record bench work.
- `bench.review`, **Review bench results**: accept or return another person's result.
- `bench.configure`, **Configure laboratory**: set the performing facility and reception lists.
- `bench.referral_exchange`, **Exchange referrals**: send referrals and check their status.
- `bench.referral_poll`, **Poll referral status**: check pending referrals for an approved route.

## What reaches CE

When a result is issued, the plugin sends CE a ServiceRequest for the test, a Specimen, an Observation for each result, a DiagnosticReport and a Provenance. A newly registered patient reaches CE as a Patient. CE stores them like records from any other source, and the warehouse fills `lab_requests` and `lab_results`, so the results show in reports and dashboards.

Issuing to CE needs a CE account with no facility limit. A send that fails stays in Review until someone retries it.

## Correct an issued report

Open the test, enter the reason and choose **Amend report**. A second person reviews the corrected values, and the plugin issues the next edition. The original is marked superseded.

The **Guide** tab on the **Laboratory** page shows each task step by step.

## An issued edition is unavailable in CE Reports

The Laboratory plugin can open an edition when CE recorded its resource versions at issue. Earlier installations can have a DiagnosticReport with the same ID and no edition record. The laboratory sheet keeps its issued copy. A missing historical result or insufficient access also makes the edition unavailable. To read it in CE, the account needs unrestricted data access and permissions to view reports, issued clinical reports, patients and patient identifiers.
