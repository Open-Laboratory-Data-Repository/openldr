# Dashboard widget from a dataset

Checklist row Y2: "Put that dataset on a dashboard." It passes today only through a widget written
in SQL (`select ... from dataset.<name>`), with Dashboard raw SQL turned on. The visual widget
editor lists no datasets.

## Why

Two kinds of lab want to chart a saved dataset (operator, 2026-12-11):

- staff who build dashboards but do not write SQL;
- labs that keep Dashboard raw SQL off.

Success: someone picks a dataset in the widget editor and sees its numbers in a chart, with no SQL
typed and raw SQL off.

## Goals

- A third source in the widget editor, beside Builder and SQL: **Dataset**.
- Pick a dataset, a label column, one or more number columns, and a chart type.
- The widget shows the dataset's rows as they are. It does not group or count them again.
- Works with `dashboard.raw_sql` off.

## Non-goals

- Grouping, counting, or summing a dataset in the editor. Most datasets are already summed, and
  summing them again gives wrong numbers without warning. Approach B below, not chosen.
- Dashboard filters (date range, facility) reaching a dataset widget. A dataset is built ahead of
  time and has no such columns we can rely on.
- Building or rebuilding datasets from the dashboard. That stays on the Query page.

## Anti-goals

- A new way for a person to read data they cannot read today.
- Any SQL text from the browser in this mode. The server writes the query from the picks.

## Approaches

- **A. Dataset as its own widget source (chosen).** Smallest correct change. No SQL. Shown as is.
  Costs: dashboard filters do not apply.
- B. Datasets as Builder models, with their columns as group, count and sum choices. Filters and
  date grains would work, but re-counting summed data gives wrong numbers. Bigger change.
- C. Raw SQL that may only read `dataset.*`. Still needs SQL, so it fails half the reason.

The operator chose A on 2026-12-11.

## How it works

### Stored widget

`WidgetQuerySchema` (`packages/dashboards/src/types.ts`) gains a third mode:

```
{ mode: 'dataset', dataset: string, label: string, values: string[] }
```

`dataset` is the dataset name. `label` and `values` are column names of `dataset.<name>`.

### Running it

`ctx.dashboards.query` handles `mode: 'dataset'`:

1. Check the name against the dataset name rule (`assertName`) and that the dataset exists.
2. Read its columns from `information_schema.columns` for schema `dataset`. Refuse a label or value
   column that is not there, and a value column that is not a number type.
3. Run `select "<label>", "<v1>", ... from dataset."<name>" limit <row cap>` with quoted
   identifiers, through the same warehouse connection, timeout and row cap the Builder uses.
   No text from the request goes into the SQL except checked identifiers.

Datasets are built on a PostgreSQL warehouse only (`warehouse-dataset-build.ts`). On another
warehouse engine the editor does not offer Dataset, and a stored dataset widget answers "datasets
need a PostgreSQL warehouse".

Errors a person can see: "the dataset `<name>` no longer exists", "the dataset has no column
`<col>`", "`<col>` is not a number column".

### Who may do what

- **Pick a dataset in the editor:** needs `dashboards.edit` (as today) and `query.run`. `query.run`
  is what the Query page already asks to list datasets (`/api/query/warehouse-datasets`). So an editor
  who cannot see datasets today still cannot. This keeps the anti-goal.
- **View a saved dataset widget:** `dashboards.view` and access to that dashboard, as every saved
  widget. The viewer sees what the editor chose to chart, as with Builder widgets.
- **A person with a data limit** (per-facility scope): a dataset cannot be cut to one facility, so a
  dataset widget refuses for them with the same error a Builder model with no facility link gives
  (`NO_SCOPE_LINK`). The editor does not offer Dataset to them.

### Editor

`WidgetEditorDialog.tsx` mode switch gains Dataset. Its form follows the label-left grid:

```
Dataset     [ q_requests_by_priority      v ]
Label       [ priority                    v ]
Numbers     [ count  x ] [ + ]
Chart       (existing chart picker)
```

The preview runs as the other modes do. A new endpoint lists datasets and their columns for the
editor: `GET /api/dashboards/datasets` (`dashboards.edit` + `query.run`), returning
`{ name, label, columns: { name, type }[] }[]`.

## Definition of done (AGENTS.md section 6)

1. UI: the editor mode, in `apps/studio`, per section 5.
2. CLI parity: not needed. This is dashboard authoring, not an admin, settings or maintenance
   feature. Dashboards have no CLI authoring today.
3. Docs: in-app how-to and web docs, en, fr and pt, for "chart a dataset".
4. Mobile: the editor at 375 wide.
5. Landing changelog after the merge.

## Left to the builder

- Which number types count as numbers (the integer and numeric families).
- The dataset's display label in the picker: its pack label if it has one, else its name.
- Test names and file placement.

## Calls I made (operator may overrule)

- Requiring `query.run` to pick a dataset, so no new reader of dataset data appears.
- Refusing dataset widgets for people with a data limit, rather than showing them all facilities.
- No dashboard filters on dataset widgets.
