---
id: resources
order: 20
title: Resources
read_when: you name things, choose paths and pick operations, filters, sort and pages
keys: [name, path, operations, filters, sort, paginate]
triggers: [list of, page, search, filter, sort, order by, newest first, alphabetical, read only, can't delete, cannot delete, cannot be removed, view only]
related: [fields, relations, layout, mistakes]
tokens: 1200
---
# Resources

## What it is

A resource is one kind of thing the app keeps: a contact, an order, a claim. Each becomes a table, a set of API routes, a list page, a detail page and a form. You declare its name, where it lives, what a record holds and what may be done with it.

## When to use

| The request says | Key |
|---|---|
| "we keep contacts", "track orders" | a resource: `name` `Contact`, `path` `contacts` |
| "can't be deleted", "read only", "no editing" | leave that operation out of `operations` |
| "newest first", "alphabetical" | `sort` |
| "filter by status", "show only open" | `filters` on a field with `values` (or a boolean, ref or date) |
| "hundreds of records" | `paginate` |

`name` is PascalCase and singular, `path` is kebab-case and plural (it is the URL and the menu label). `operations` are `create` (always required), `list`, `get`, `replace`, `update`, `delete`. `update` is PATCH and `replace` is PUT: pick `update` for an edit page.

## Spec example

```spec
{ "resources": [ { "name": "Ticket", "path": "support-tickets",
  "fields": [ { "name": "title", "type": "string" },
              { "name": "priority", "type": "string", "values": ["low", "normal", "high"], "default": "normal" },
              { "name": "resolved", "type": "boolean", "default": false } ],
  "refs": [], "operations": ["create", "list", "get", "update", "delete"],
  "filters": ["priority", "resolved"],
  "sort": { "field": "title", "caseInsensitive": true },
  "paginate": { "defaultLimit": 25, "maxLimit": 100 }, "counters": [] } ] }
```

## Keys

<!-- gen:keys resources -->

## What it generates

- Routes `POST/GET /<path>`, `GET/PATCH/PUT/DELETE /<path>/:id` for the operations you list, a zod (or Pydantic) schema, a migration and tests.
- A list page with a filter bar for each filter, a form for create and edit, and a detail page. Operations you leave out have no button.
- With `paginate`, list answers `{ items, total }` and the page shows paging; without it, a plain array.
- Filters are **exact match**: a filter on a fixed list or a boolean is a select; on free text it finds nothing unless the whole value is typed.

## Pitfalls

- Filters, sort and paginate need `list`. (error `list_options_without_list`)
- Two resources may not share a name or a path; the path `ui` is taken. (errors `resource_duplicate`, `path_duplicate`, `ui_path_reserved`)
- A filter on free text matches the whole value. (lint `filter_free_text`)
- `id` and `createdAt` are generated: never declare them. (error `field_id_declared`)

<!-- gen:pitfalls resources -->

## Related

`fields` · `relations` · `layout` · `mistakes`
