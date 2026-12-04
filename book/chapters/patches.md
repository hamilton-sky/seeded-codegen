---
id: patches
order: 160
title: Changing a spec
read_when: you change an app that already exists
keys: []
triggers: [change, update the app, add a field to, rename, modify, edit the app, already built, existing app, regenerate, migrate]
related: [errors, hooks, backends]
tokens: 1000
---
# Changing a spec

## What it is

An existing app is changed by changing its spec and generating again. Generating keeps every custom file you wrote, rewrites the generated files, and refuses to overwrite a generated file someone edited by hand. To change a spec without rewriting it, send a **patch**: a list of RFC 6902 operations (`add`, `remove`, `replace`, `move`, `copy`, `test`) where an array segment may be a **name** instead of an index.

## When to use

| You want | Do |
|---|---|
| a new field | `{ "op": "add", "path": "/resources/Ticket/fields/-", "value": { ... } }` |
| change a field's default | `{ "op": "replace", "path": "/resources/Ticket/fields/priority/default", "value": "normal" }` |
| a new resource | `{ "op": "add", "path": "/resources/-", "value": { ... } }` |
| drop a limit | `{ "op": "remove", "path": "/resources/Ticket/fields/priority/max" }` |
| the whole change in one answer | `{ "ops": [ ... ] }`: it applies whole or not at all |

Name array elements (`/resources/Order/fields/total`), never count them: `/resources/1/fields/3` breaks the day a field is added above it. An element is found by its `name` (a ref by its `field`).

## Spec example

```spec
{ "resources": [ { "name": "Ticket", "path": "tickets",
    "fields": [ { "name": "title", "type": "string" },
                { "name": "priority", "type": "string", "values": ["low", "normal", "high"], "default": "normal" } ],
    "refs": [], "operations": ["create", "list", "get", "update"], "filters": ["priority"], "counters": [] } ] }
```

A patch for it:

```patch
[ { "op": "add", "path": "/resources/Ticket/fields/-", "value": { "name": "dueDate", "type": "string", "format": "date", "optional": true } },
  { "op": "replace", "path": "/resources/Ticket/fields/priority/default", "value": "high" } ]
```

## What it generates

- The edited spec is validated like a new one; a refused operation or an invalid result prints what is wrong and **changes nothing**.
- Generating again writes new files and updates changed ones. A hand-edited generated file is refused (exit 4) unless the path is listed in `.codegen-keep` (it is then yours) or you pass `--force`.
- Custom files are never overwritten; a stub is written only for a resource that newly declares hooks or actions.
- Renaming a field or resource is a drop and an add to the database: say so before you do it.

## Pitfalls

- Patch paths use names; a wrong name is refused with what is there instead.
- A hand-edited generated file blocks regeneration. (error `regen_hand_edit`)
- Changing a status field's `values` can strand rows in a state that no longer exists.

## Related

`errors` · `hooks` · `backends`
