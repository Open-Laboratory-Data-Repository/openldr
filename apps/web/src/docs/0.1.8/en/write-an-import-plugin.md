# Write an import plugin

An import plugin reads a lab system's SQL Server database and turns its rows into FHIR. CE runs the plugin's SQL through a connector, pages through the rows, and saves what the plugin returns. The plugin never sees the database password.

Read [Write a plugin](/docs/write-a-plugin) first. This page covers only what is different for an import plugin: the manifest, two entry points, and the `openldr import` commands.

## What you need

- Everything listed in [Write a plugin](/docs/write-a-plugin).
- A SQL Server database to read, and a login for it that can only read.
- Permission to manage connectors and run ingest on your CE. [CLI access](/docs/cli-access) lists who can run `import start`.

## How an import runs

1. CE calls the plugin's `queries` entry point once. It returns a key query and up to 12 detail queries.
2. CE runs the key query. It returns the next page of keys, one key per source record.
3. CE runs each detail query for the keys on that page.
4. CE calls the plugin's `map` entry point with the keys and the rows. It returns FHIR resources for each key.
5. CE saves each key's resources on their own, so one bad record fails only itself.
6. CE moves to the next page, after the last key it read, until the key query returns no rows.

CE remembers the last key it read. A stopped or failed run carries on from there with `openldr import resume`.

## 1. Scaffold the plugin

```shell
openldr artifact new plugin lab-import --publisher-id my-lab --sdk-git https://github.com/Open-Laboratory-Data-Repository/openldr
```

This is the same scaffold as a converter plugin. Replace the starter `convert` function in `src/lib.rs` with the two entry points below.

Keep the 64 zeros in `publisher.keyFingerprint`. `artifact pack` writes your key's fingerprint there. Without the field, `artifact build` fails with `publisher.keyFingerprint: Required`.

## 2. Declare the import in the manifest

Change `capabilities` and `payload` in `manifest.json`:

```json
"capabilities": [
  { "kind": "host:import" },
  { "kind": "emit-fhir", "resourceTypes": ["Patient", "ServiceRequest", "Specimen", "DiagnosticReport", "Observation"] }
],
"payload": {
  "kind": "plugin",
  "wasmSha256": "0000000000000000000000000000000000000000000000000000000000000000",
  "entrypoints": ["queries", "map"],
  "wasi": true,
  "importSource": {
    "connectorTypes": ["microsoft-sql"],
    "entrypoints": { "queries": "queries", "map": "map" },
    "sourceSystem": "lab-system"
  }
}
```

| Field | What it does |
| --- | --- |
| `host:import` | Lets the plugin drive an import. A manifest with `importSource` needs it. |
| `emit-fhir` | The resource types `map` may return. CE fails a record with any other type. |
| `payload.entrypoints` | Every function the plugin exports. Each name in `importSource.entrypoints` must be in this list. |
| `connectorTypes` | The connector types the SQL is written for. Only `microsoft-sql` is accepted. |
| `importSource.entrypoints` | Which exported function is `queries` and which is `map`. Give both. |
| `sourceSystem` | Saved on every record as its source system. Leave it out to use the plugin id. |

## 3. Write the queries entry point

`queries` gets `{ "options": { ... } }` and returns the SQL as JSON:

```json
{
  "keyQuery": { "sql": "SELECT TOP ({{limit}}) CAST(RequestID AS varchar(20)) AS k FROM dbo.Requests WHERE RequestID > CAST({{after}} AS int) ORDER BY RequestID" },
  "detailQueries": [
    { "name": "results", "sql": "SELECT CAST(RequestID AS varchar(20)) AS k, TestCode, Result, Units, ResultDate FROM dbo.Results WHERE RequestID IN ({{keys}})" }
  ]
}
```

Rules for the SQL:

- Each statement is one `SELECT`. CE refuses anything else before it opens a connection.
- Each statement is at most 20,000 characters. A detail query's name uses letters, digits and `_`, up to 40 characters.
- The key query returns one key per source record in its first column, in key order. Put `TOP ({{limit}})` and `> {{after}}` in it.
- A key is printable ASCII and at most 200 characters.
- Each detail query reads the rows for one page with `IN ({{keys}})`.

CE fills the tokens itself:

| Token | What CE puts there |
| --- | --- |
| `{{limit}}` | The page size, a number. |
| `{{after}}` | The last key read, as a quoted string. On the first page it is `''`. |
| `{{keys}}` | The page's keys, each as a quoted string, separated by commas. |

`{{after}}` is always a string. If your key is a number, cast it as in the example. In SQL Server, `CAST('' AS int)` is 0, so the first page starts at the lowest key.

Do not put quotes around a token, or a token inside a comment. CE refuses the SQL.

## 4. Write the map entry point

`map` gets one page:

```json
{
  "keys": ["1001", "1002"],
  "rows": { "results": [ { "k": "1001", "TestCode": "HB", "Result": "12.1", "Units": "g/dL", "ResultDate": "2026-11-03T14:05:30.250" } ] },
  "options": {}
}
```

`rows` holds each detail query's rows under its name. All the page's rows come together, so put the key in each detail query's first column and group the rows by it.

It returns one group for each key:

```json
{
  "groups": [
    { "key": "1001", "resources": [ { "resourceType": "Patient", "id": "..." } ] },
    { "key": "1002", "error": "MISSING_RESULT_DATE" }
  ]
}
```

- A group with `resources` is saved. A group with `error` is recorded as a failure.
- Make `error` a code in capitals, digits and `_`, such as `MISSING_RESULT_DATE`. CE records any other text as `MAPPING_FAILED`, so an error never copies patient data into the log.
- A key with no group fails with `NO_GROUP`.
- Dates arrive as written in the source, with no time zone. Add the offset the lab's server uses before you write a FHIR date and time.

### Options

A run can pass options to both entry points, such as the lab's time zone. `queries` and `map` get them under `options`. A run takes up to 20 options. A name uses letters, digits and `_`, up to 40 characters. A value is at most 500 characters.

## 5. Build, pack and install

Build, pack and publish as in steps 3, 5 and 6 of [Write a plugin](/docs/write-a-plugin). `artifact test` calls a `convert` function, so it does not apply to an import plugin. Use a dry run instead, below.

## 6. Connect the database

Add the database in Studio, under **Settings**, **Connectors**, with the type **Microsoft SQL**. CE keeps the password. [Diagnose connections](/docs/connector-diagnose) helps when it cannot connect.

Then let the plugin read it. Use the connector id from `openldr connectors list`:

```shell
openldr import allow lab-import <connector-id>
```

`openldr import allowed lab-import` lists the connectors the plugin may read. `openldr import revoke` takes the access away.

## 7. Run an import

Try a few records first, without saving anything:

```shell
openldr import start --plugin lab-import --connector <connector-id> --limit 50 --dry-run
```

A dry run reads and maps the records and counts them. It saves nothing. When the counts look right, run it for real:

```shell
openldr import start --plugin lab-import --connector <connector-id> --option tz=+02:00
```

| Option | What it does |
| --- | --- |
| `--option name=value` | Passes an option to the plugin. Repeat it for more options. |
| `--limit <n>` | Stops after this many source records. |
| `--page-size <n>` | Source records per page, 1 to 2000. The default is 500. |
| `--dry-run` | Reads and maps, saves nothing. |
| `--json` | Prints JSON. |

The command waits for the run and prints its progress: the run id, its status, then `keys`, `imported`, `failed` and `resources`. It exits 0 only when the run completes with no failed record.

Ctrl+C stops the run at the next page. Carry on later with:

```shell
openldr import resume lab-import <run-id>
```

`openldr import status lab-import` lists every run of the plugin. `openldr import stop lab-import <run-id>` stops a run from another terminal.

## 8. Read the failures

```shell
openldr import failures lab-import <run-id>
```

This lists each failed source key with its error code. The key can be a lab number, so treat the list as patient data.

| Code | Meaning |
| --- | --- |
| `NO_GROUP` | `map` returned no group for the key. |
| `MAPPING_FAILED` | `map` returned an error that was not a bare code. |
| `RESOURCE_TYPE_NOT_ALLOWED` | `map` returned a type the `emit-fhir` capability does not list. |
| `SAVE_FAILED` | CE could not save the resources. |
| `SOURCE_TIMEOUT` | The source timed out three times on this one key, even read alone. CE moved past it. |
| Your own code | The `error` your `map` returned. |

## 9. Check the warehouse

Reports and dashboards read the analytics warehouse, which catches up after an import. Check how far behind it is:

```shell
openldr db warehouse-status
```

A big import can leave it behind for a while.

## Troubleshooting

**`payload.importSource requires the host:import capability`.** Add `{ "kind": "host:import" }` to `capabilities`.

**`import entrypoint 'map' is not in payload.entrypoints`.** List every function named in `importSource.entrypoints` in `payload.entrypoints` too.

**`publisher.keyFingerprint: Required`.** Put back the 64 zeros the scaffold wrote. Pack fills in the real value.

**`import SQL has a token inside quotes, a comment or a quoted name`.** Remove the quotes around the token. CE adds its own.

**Every record fails with `NO_GROUP`.** Check that each group's `key` matches the key exactly as CE sent it, as a string.
