---
id: csv
order: 63
title: CSV export and import
read_when: 'the request says "export to Excel/CSV/spreadsheet", "download the list", "import from a spreadsheet", "bulk upload rows"'
keys: [csv, export, import, exportRule, importRule]
triggers: [csv, export, excel, spreadsheet, download the list, import, bulk, bulk upload, upload rows, load from a file, accountant, finance export]
related: [resources, permissions, attachments, field-types]
tokens: 1400
---
# CSV export and import

## What it is

`csv` on a resource turns on two things: **export**, the list as a spreadsheet file, and **import**, rows created from one. Both follow RFC 4180 as Excel and Sheets write it.

## When to use

| The request says | Key |
|---|---|
| "finance wants to export the claims to Excel" | `csv: { "export": true }` |
| "load the project list from a spreadsheet" | `csv: { "import": true }` |
| "only finance may export" | `csv: { "export": true, "exportRule": ["finance"] }` (needs `auth`) |

Export needs the `list` operation and import needs `create`. Without an `exportRule` an export is open to whoever may list (and sees only what that person may see); without an `importRule` an import is open to whoever may create.

## Spec example

```spec
{ "resources": [ { "name": "Project", "path": "projects",
  "fields": [ { "name": "name", "type": "string", "unique": true }, { "name": "budget", "type": "number", "min": 0 } ],
  "refs": [], "operations": ["create", "list"], "filters": [], "counters": [],
  "csv": { "export": true, "import": true } } ] }
```

## Keys

<!-- gen:keys csv -->

## What it generates

- `GET /<path>.csv`: a header line, then a line per row in the list's order, columns `id`, each field, server-set fields, `createdAt`. It takes the list's filters (`?status=open`); it is the whole filtered list, not one page. Text that a spreadsheet would run as a formula (starting `=`, `+`, `-`, `@`) gets a leading `'`.
- `POST /<path>/import` with `Content-Type: text/csv`: the first line names the columns (every required field, no unknown column; `id`, `createdAt` and server-set columns are ignored). A ref column holds the parent's id or its title. An empty cell leaves the field out, so its default or its "required" message applies. Booleans read true/false/yes/no/1/0.
- **All or nothing**: every line is created in one transaction. A bad line answers 400 `Line 7, amount: "abc" is not a number` (the header is line 1; `field` is in the JSON) and nothing is created. Success is 201 `{ "imported": N }`. A file is at most 10 MB, UTF-8.
- The UI list page gets **Export CSV** and **Import CSV** buttons (the export keeps the page's filters).
- Both backends do this. An import runs `beforeCreate` and `afterCreate` hooks per line; a resource with a state machine imports its initial state only.

## Pitfalls

- `csv` with neither `export` nor `import` true does nothing. (error `csv_shape`)
- Export without `list`, import without `create`. (error `csv_needs_operation`)
- `exportRule` and `importRule` need `auth` and their `export` or `import` on. (error `csv_rule`)
- A file field exports as the upload's id; an import cannot upload files.

## Related

`resources` · `permissions` · `attachments` · `field-types`
