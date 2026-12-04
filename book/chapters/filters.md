---
id: filters
order: 52
title: Search, filters and sorting
read_when: a list should be searched, narrowed by a status, a shelf, a price or a date range, or sorted; "find books by author"; "between two dates"
keys: [filters, search, fields, sortable]
triggers: [search, find, look for, filter, narrow, between, from, to, range, at least, at most, under, over, sort, order by, newest, cheapest, contains, part of the name, any of, one or more]
related: [relations, fields, resources, mistakes]
tokens: 1500
---
# Search, filters and sorting

## What it is

A list can be asked three things: **which rows** (filters), **which rows contain these words** (search), and **in what order** (sort). All three are query parameters on `GET /<path>`, the same in the TypeScript and the Python backend, and all three are boxes above the table in the UI.

## When to use

| The request says | Key |
|---|---|
| "filter by status" | `filters: ["status"]` (exact match; a field with `values` is a select) |
| "show open or in-progress" | `{ "field": "status", "match": "any" }`: `?status=open&status=done` |
| "between two prices / dates" | `{ "field": "price", "match": "range" }`: `?priceMin=5&priceMax=20`, both ends included, either may be left out |
| "by part of the author's name" | `{ "field": "author", "match": "contains" }`: `?authorContains=gui` |
| "search the books" | nothing: every list with a text title has `?q=`; `search: { "fields": ["title", "author"] }` chooses the fields |
| "sort by price, newest first" | `sortable: ["price", "publishedOn"]`: `?sort=price`, `?sort=-publishedOn` |
| "by shelf" / "by tag" | `filters: ["shelfId", "tagIds"]`: a ref's id field, a link's id field |

A range works on any field whose kind has an order: `number`, `integer`, `date`, and the money and datetime kinds. A text field cannot be a range; use `contains`.

## Spec example

```spec
{ "resources": [
  { "name": "Book", "path": "books",
    "fields": [ { "name": "title", "type": "string", "maxLength": 120 },
                { "name": "author", "type": "string", "maxLength": 80 },
                { "name": "price", "type": "number", "min": 0, "max": 1000 },
                { "name": "status", "type": "string", "values": ["available", "lost"], "default": "available" } ],
    "refs": [], "operations": ["create", "list", "get", "update", "delete"], "counters": [],
    "filters": [ { "field": "status", "match": "any" }, { "field": "price", "match": "range" }, { "field": "author", "match": "contains" } ],
    "search": { "fields": ["title", "author"] },
    "sortable": ["title", "price"] } ] }
```

## Keys

<!-- gen:keys filters -->

## What it generates

- **Search**: `?q=` is split into words (8 at most). A row matches when **every** word is found in **any** of the search fields, ignoring case. `%`, `_` and `\` are plain text, never wildcards. Postgres uses `ILIKE`, SQLite `LIKE ... ESCAPE`.
- **Ranges** read `?<field>Min` and `?<field>Max`. A bad value is a **400** whose `field` is the parameter (`pagesMin`). An empty value means no bound.
- **Sort**: `?sort=field` or `?sort=-field`; a field not in `sortable` is a **400**. Rows with no value sort last, text sorts without regard to case, and the list's default order breaks ties.
- A `limit`/`offset` list answers `{ items, total }` after the filters, so `total` counts what matched.
- The UI: a search box (a `role="search"` form), a pair of From/To boxes per range, a multi-select per `any` filter, a select per `values`, ref or link filter, a **Sort by** select and **Apply** / **Clear**. An empty result says "No books match these filters" and offers to clear them.
- The stepper site: `<name>_open_list` takes `filters` (a range is `{"min": .., "max": ..}`, an `any` filter a list) and `sort`; `<name>_search` and `<name>_filter_range` also check the rows that came back.

## Pitfalls

- An exact filter on free text only matches the whole value; people expect "contains" or search. (lint `filter_free_text`)
- Names the list reads itself (`q`, `sort`, `limit`, `offset`) cannot be a filter's field, and `<field>Min`, `<field>Max` and `<field>Contains` cannot be fields of the same resource.
- `search.fields` are text fields; a date or a field with `values` is a filter, not a search field.
- A range or `contains` on a link is refused: a link matches rows linked to an id (`exact`, or `any` for several).

<!-- gen:pitfalls filters -->

## Related

`relations` · `fields` · `resources` · `mistakes`
