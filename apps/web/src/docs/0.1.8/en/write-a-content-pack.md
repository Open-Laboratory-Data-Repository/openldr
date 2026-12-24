# Write a content pack

A content pack sets up an OpenLDR CE without code. One signed install can add code systems and value sets, a facility register, test and result mappings, datasets, saved queries, roles, sidebar layouts and forms.

A pack is two files: `pack.json`, which lists the steps, and `manifest.json`, which names the pack and its publisher. You sign them with the same `openldr` commands as a plugin.

[Profile packs](/docs/profile-packs) covers the four profile steps in full: `needs`, `role`, `layout` and `form`. This page lists every step kind and shows how to build, test and ship a pack.

## What you need

- The `openldr` command line.
- A publisher key. Step 1 of [Write a plugin](/docs/write-a-plugin) makes one. Use the same key for every pack and plugin you publish.
- A test install of CE to try the pack on.

## 1. Write pack.json

`pack.json` is one object with `"formatVersion": 1` and a `steps` list. The steps run in the order they are listed.

```json
{
  "formatVersion": 1,
  "steps": [
    { "kind": "code-system", "resource": { "resourceType": "CodeSystem", "url": "urn:my-lab:cs:sample-quality", "name": "SampleQuality", "status": "active", "content": "complete", "concept": [] } }
  ]
}
```

A CE that does not know a step kind refuses the whole pack with `this pack needs a newer CE`, before it writes anything.

## The step kinds

### code-system and value-set

Each loads one FHIR resource into the terminology service. `resource` is the whole CodeSystem or ValueSet, with its `url`.

```json
{ "kind": "code-system", "resource": {
  "resourceType": "CodeSystem", "url": "urn:my-lab:cs:sample-quality", "name": "SampleQuality",
  "title": "Sample quality", "status": "active", "content": "complete",
  "concept": [ { "code": "OK", "display": "Good" }, { "code": "HEM", "display": "Haemolysed" } ] } }
```

```json
{ "kind": "value-set", "resource": {
  "resourceType": "ValueSet", "url": "urn:my-lab:vs:sample-quality", "name": "SampleQuality",
  "title": "Sample quality", "status": "active",
  "compose": { "include": [ { "system": "urn:my-lab:cs:sample-quality" } ] },
  "expansion": { "timestamp": "2026-12-01T00:00:00Z", "contains": [
    { "system": "urn:my-lab:cs:sample-quality", "code": "OK", "display": "Good" },
    { "system": "urn:my-lab:cs:sample-quality", "code": "HEM", "display": "Haemolysed" } ] } } }
```

List the codes in `expansion.contains` as well as `compose`. The warehouse table `terminology_codes` takes its rows only from `expansion.contains`. A ValueSet with only a `compose` adds no rows there, so a SQL query or dashboard on the warehouse finds none of its codes.

### facility-register

Loads a list of facilities as a register. `url` names the register, and `name` and `code` label it. `csv` holds the whole file as text.

```json
{ "kind": "facility-register", "url": "urn:my-lab:facilities", "name": "My lab's facilities", "code": "MYFAC",
  "csv": "national_code,name,region,district\nF001,Central Clinic,North,City\nF002,River Health Post,North,Riverside\n" }
```

The file needs a `national_code` and a `name` column. It may also have `level`, `ownership`, `status`, `country`, `zone`, `region`, `district`, `council`, `ward`, `village`, `address`, `phone`, `latitude` and `longitude`. Any other column is refused, unless you list it in `extraColumns`. Its values are then kept with each row.

Installing a newer version of the file reports facilities that it no longer lists. It does not retire them.

### link-matching

Links the facility codes your data already uses to the register, by code. Put it after the `facility-register` step it names.

```json
{ "kind": "link-matching", "registerUrl": "urn:my-lab:facilities" }
```

### test-mappings and result-mappings

Map your lab's own test codes to tests in the test catalog, and your result codes to result fields, by LOINC code.

```json
{ "kind": "test-mappings", "mappings": [ { "system": "urn:my-lab:tests", "code": "HB", "loinc": "718-7" } ] }
```

`result-mappings` has the same shape. A code is mapped only when a catalog test, or a result field, is already linked to that LOINC code. Other codes are skipped and listed, and the install still goes on.

### datasets

Each dataset is a name and one `SELECT` over the warehouse. CE keeps the result as a table, `dataset.<name>`, and rebuilds it after the warehouse changes. A query can then read the table instead of doing the same heavy work on every run.

```json
{ "kind": "datasets", "tables": [ {
  "name": "my_requests_by_month",
  "sql": "select left(authored_at, 7) as month, count(*) as requests from lab_requests group by 1",
  "indexes": [ ["month"] ] } ] }
```

A name is 3 to 48 characters: lowercase letters, digits and underscores, starting with a letter, never two underscores in a row. `indexes` is optional, one list of columns per index. Several warehouse date columns are text, such as `authored_at`, so use text functions on them, or cast them first.

### custom-queries

Saved queries for the Query page and for reports. `file` is a file exported from the Query page, as it is:

```json
{ "kind": "custom-queries", "file": {
  "format": "openldr.custom-queries", "version": 1, "exportedAt": "2026-12-04T00:00:00.000Z",
  "queries": [ { "name": "Requests by month", "sql": "select month, requests from dataset.my_requests_by_month order by month", "params": [] } ] } }
```

Every query needs `params`, even an empty list. A query replaces the query with the same name. A query with no `group` goes in a Query page group named after the pack's id. A query that names a group keeps it.

### needs, role, layout and form

The profile steps. `needs` lists plugins and packs that must be installed first. `role` makes a role from capabilities, `layout` sets which pages a role sees in the sidebar, and `form` installs a form and says who may open and submit it.

```json
{ "kind": "needs", "bundles": [ { "id": "lab-hello", "version": ">=0.1.0" } ] }
```

```json
{ "kind": "role", "slug": "report-reader", "name": "Report reader", "capabilities": ["reports.view", "reports.run"] }
```

```json
{ "kind": "layout", "key": "reports-desk", "name": "Reports desk", "startPage": "/reports", "pages": ["/reports"], "roles": ["report-reader"] }
```

A `form` step carries a whole FHIR Questionnaire, and its rules take a page of their own. [Profile packs](/docs/profile-packs) shows a full `form` step, and the rules for all four profile steps.

## 2. Write manifest.json

```json
{
  "schemaVersion": 1,
  "type": "content-pack",
  "id": "my-pack",
  "version": "0.1.0",
  "description": "What the pack sets up.",
  "license": "UNLICENSED",
  "publisher": { "id": "my-lab", "name": "My lab", "keyFingerprint": "0000000000000000000000000000000000000000000000000000000000000000" },
  "compatibility": { "ceVersion": "*" },
  "capabilities": [],
  "payload": {
    "kind": "content-pack",
    "steps": [
      { "kind": "code-system", "label": "SampleQuality", "count": 1 }
    ]
  }
}
```

A content pack declares no capabilities, and must name a publisher. Pack fills in `keyFingerprint` and the hash of `pack.json`.

`payload.steps` repeats each step as one line, in the same order as `pack.json`. The install screen shows this list. CE works it out again from `pack.json`, and refuses the pack with `step list does not match pack.json` when the two differ.

| Step | `label` | `count` |
| --- | --- | --- |
| `code-system`, `value-set` | The resource's `name`, else its `url` | 1 |
| `facility-register` | The register's `name` | The rows in `csv`, without the header and blank lines |
| `link-matching` | The `registerUrl` | 1 |
| `test-mappings` | `Test mappings` | How many mappings |
| `result-mappings` | `Result mappings` | How many mappings |
| `datasets` | The dataset names, joined by `, ` | How many datasets |
| `custom-queries` | The query names, joined by `, ` | How many queries |
| `needs` | The bundle ids, joined by `, ` | How many bundles |
| `role` | The role's `name` | How many capabilities |
| `layout` | The layout's `name` | How many pages |
| `form` | The Questionnaire's `title`, else the form `key` | 1 |

## 3. Pack and sign it

Put `pack.json` and `manifest.json` in one folder, then:

```shell
openldr artifact pack my-pack --key keys/publisher.priv --out dist
```

`dist` holds the signed bundle: `manifest.json`, `pack.json` and `publisher.pub`.

## 4. Try it on a test install

Sign in with `openldr login`, as an account that may manage the marketplace. Check the pack first:

```shell
openldr market install dist --dry-run
```

`--dry-run` writes nothing. It lists each step with its count, and says which mappings would be skipped and why. Then install it:

```shell
openldr market install dist
```

Look at what it made: the queries on the Query page, the datasets, the register on the Facilities page, and the roles and layouts.

## When a step fails

The steps before it stay installed, and the pack is marked failed with the step's number and the reason, for example `failed at step 8: dataset my_requests_by_month: ...`. `openldr market list` shows it. Fix the pack, pack it again, and install the same version again.

Each step is safe to run twice. A query replaces the query with the same name, a dataset is rebuilt only when its definition changed, and a role, layout or form is found again by its key.

## Update and remove

An installed version installs again only with `--force`. For a newer version, raise `version` in `manifest.json`, pack again, and run:

```shell
openldr market update dist
```

`openldr market remove my-pack` lists what it would remove and changes nothing. Add `--force` to remove it. Removing a pack removes its roles and layouts. Its forms, queries, datasets, code systems and register stay.

## Publish it

Copy the bundle into a registry folder, as for a plugin:

```shell
openldr artifact publish dist --to registry
```

Labs that add the registry in **Settings** can install the pack from **Marketplace**, or with `openldr market add my-pack`.

## Troubleshooting

**`step list does not match pack.json`.** A line in `payload.steps` is missing, out of order, or has a different label or count. Use the table in step 2.

**`invalid custom query file: queries.0.params: Required`.** Add `"params": []` to the query.

**`the form ... could never be saved`.** A form must be bound to an order, or mark a field as a result. [Profile packs](/docs/profile-packs) shows a form bound to an order.

**`... is already installed; use --force to install again`.** Add `--force`, or raise the version and use `market update`.

**`this pack needs a newer CE`.** The pack uses a step kind this CE does not know. Update CE first.
