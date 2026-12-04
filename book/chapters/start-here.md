---
id: start-here
order: 10
title: Start here
read_when: you are new, or about to write your first spec
keys: [resources, ui, auth, jobs, webhooks, checks]
triggers: [build, app, create an app, system, tool, track, manage]
related: [five-rules, fields, limits, recipes, mistakes]
tokens: 1400
---
# Start here

You write one JSON object, the **spec**. The generator writes the whole app from it: the API server with its database and migrations, the generated tests, the React UI in the chosen kit and theme, and a stepper site that can drive the UI. You never write the app's code. The one exception is a small `*.custom.ts` file for a resource that declares `hooks` or `actions`: the build writes a stub and you are asked for its body.

## What a spec holds

| key | what | chapter |
|---|---|---|
| `resources` | the things the app keeps: fields, refs to parents, operations, list options, rules | `resources`, `fields` |
| `ui` | the look: kit, theme, motion | `style` |
| `auth` | who is calling, and the staff roles | `permissions` |
| `jobs`, `webhooks` | what runs on a timer; who is told when something happens | `jobs-webhooks` |
| `checks` | the app's own browser and API tests, as stepper workflows | `checks` |

The smallest spec that builds:

```spec
{ "resources": [ { "name": "Contact", "path": "contacts",
  "fields": [ { "name": "name", "type": "string" },
              { "name": "email", "type": "string", "format": "email", "unique": true } ],
  "refs": [], "operations": ["create", "list", "get", "update", "delete"],
  "filters": [], "counters": [], "sort": { "field": "name", "caseInsensitive": true } } ] }
```

Every resource needs all five arrays (`fields`, `refs`, `operations`, `filters`, `counters`), empty ones included.

## The five rules

<!-- gen:five-rules -->

## Your first spec, step by step

1. List the request's nouns: each kept thing is a resource. "Items on a claim" is a child resource with a ref (`relations`).
2. For each resource: `name` (PascalCase, singular), `path` (kebab-case, plural), `operations` (`create` is required; leave out what the request forbids).
3. Fields: the naming field first, then the rest in the request's order, each bounded (`limits`, `field-types`).
4. Behaviour, in this order: states (`state-machines`), totals (`computed`), who may do what (`permissions`), timers and notifications (`jobs-webhooks`). Then hooks for what is left (`hooks`).
5. The look: `ui` (`style`). Leave it out if the request does not mention one.
6. `check_spec`, fix, repeat. Then build.

## Where the tools are

| | MCP | CLI | TypeScript |
|---|---|---|---|
| read the book | `book` | `book <id>` | `book()` |
| find the key for a rule | `find_topic` | `topic <words>` | `findTopic()` |
| check a spec | `check_spec` | `check <spec> [--request r]` | `checkSpec()` |

A bare key, error code or recipe name works as an id, for example `book whileParent`, `book guard_message_missing`, `book recipe/owner-only`. The root page lists every chapter.

## Pitfalls

- A key the spec does not have is ignored by the build with no error. (lint `unknown_key`)
- A resource with nothing to name its rows by shows ids as headings. (lint `no_display_field`)
- Rules that only code enforces have no check proving them. (lint `no_checks_for_rules`)

## Related

`five-rules` · `fields` · `limits` · `recipes` · `mistakes`
