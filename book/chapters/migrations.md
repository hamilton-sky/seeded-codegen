---
id: migrations
order: 90
title: Changing an app that has data
read_when: the app is already running with real rows and the request changes a field, renames something, removes something, or makes a rule stricter
keys: [renamedFrom, deprecated, backfillFrom]
related: [fields, limits, mistakes]
---
# Changing an app that has data

Once an app holds real rows, every spec change is also a change to those rows. The generator reads your new spec against
the last one it applied (`.codegen/applied-spec.json`), sorts every change into a class, and tells you before it writes
anything. `build` does this on its own (no separate command), on both backends; the plan is printed first. A change that could lose or break data is refused with exit code 7 and a sentence that names the safe way.

## The four classes

| Class | What it is | What happens |
|---|---|---|
| safe | a new resource; a new optional field; a new field with a `default`; a wider `min`/`max`/`minLength`/`maxLength`; a new entry in `values`; dropping `unique`, a limit or a `compare` rule | migrates, no question |
| needs-default | a new required field with no `default` | refused (7): old rows would have no value |
| destructive | removing a field or resource; changing a type; optional to required; adding `unique`; a tighter limit (`min`, `max`, `exclusiveMin`, `exclusiveMax`, `minLength`, `maxLength`); removing a value from `values`; adding a `compare` rule | refused (7) unless `--allow-destructive` |
| rename | `renamedFrom` on a field or resource | migrates, every value kept |

## Which key for which request

| The request says | You write |
|---|---|
| "call it X instead of Y" | `renamedFrom: "<old name>"` on the field (or resource). Remove it from the spec once the change has been built: it is used once. |
| "we don't need X any more" | `deprecated: true` on the field now. The column stays and every value is kept; it leaves the API and the UI. Remove the field in a later change with `--allow-destructive`. |
| "turn X into another type" | add a new field with `backfillFrom: "X"`, set `deprecated: true` on X, drop X later |
| "X is required now" | keep it optional, fill the gaps, then make it required; or give it a `default` |
| "no two the same" | check the data first, then add `unique: true` (destructive: needs `--allow-destructive`) |

## Rules

- Never rename by removing a field and adding another: that is a drop plus an add, and it is refused. The refusal names
  `renamedFrom` when it sees one.
- `deprecated` keeps the data. Dropping is a second, separate change.
- `backfillFrom` runs once, when the new column is added: `UPDATE ... SET new = CAST(old AS type)`. It names a field of
  the previous version. Remove it afterwards.
- Never edit or delete a file in `drizzle/`: history is append-only. `.codegen/migration-history.json` holds their hashes,
  and both the layout check and `build` refuse an edited or missing one (exit 5). (`migrations/versions/` on the Python
  backend is Alembic's; the planner and its exit 7 are the same.)
- A deprecated field cannot be used anywhere else in the spec (a filter, `title`, a `unique` rule, a formula...): the spec is refused until you take it out there. It cannot be `unique`, the owner, the state or the record number either.
- A `renamedFrom` or `backfillFrom` left in after the change was built is only a note; remove it.

## Reading a refusal

```
- Ticket.notes would be dropped. To keep the data, set "deprecated": true on the field now (the column stays, hidden from the API) and drop it in a later change with --allow-destructive.
```

Do what the sentence says. Only pass `--allow-destructive` when losing the data is the point of the request.
