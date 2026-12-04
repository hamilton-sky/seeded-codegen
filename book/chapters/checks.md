---
id: checks
order: 140
title: Tests & checks (stepper)
read_when: you add `checks`; you want the request's rules proven in a browser
keys: [checks, name, description, steps, action, extra]
triggers: [test, tests, check, checks, prove, verify, make sure, end to end, regression, demonstrate]
related: [state-machines, permissions, hooks, recipes]
tokens: 1300
---
# Tests & checks (stepper)

## What it is

Every app ships with generated tests and a **stepper site**: a set of named, selector-free blocks that drive the app's UI and API (`<ui>_create`, `<ui>_open_list`, `http_request`, ...). `checks` are extra workflows **you** write, each one a short story that proves a rule of the request that a generated test cannot know. A check is the app's own: it is never used to judge the app, and leaving `checks` out costs nothing.

## When to use

| The request has | Write a check |
|---|---|
| a rule a guard or hook enforces ("can't be sent in with no items") | create the parent, try the move, expect the refusal message |
| a permission across two users | an API call as one user, an assertion on the status |
| a job or webhook outcome | create, wait, read back |
| a multi-step flow ("create an order, add lines, place it") | the whole path, once |

The generated tests already cover each limit, unique, immutable, each transition and each guard on its own. Do not repeat them.

## Spec example

```spec
{ "resources": [ { "name": "Task", "path": "tasks",
    "fields": [ { "name": "title", "type": "string" } ],
    "refs": [], "operations": ["create", "list", "get", "delete"], "filters": [], "counters": [] } ],
  "checks": [ { "name": "task_roundtrip", "description": "A new task can be created and is then in the list.",
    "steps": [
      { "action": "http_request", "description": "Create a task through the API",
        "extra": { "method": "POST", "path": "/tasks", "json": { "title": "Buy milk" } } },
      { "action": "http_assert_status", "description": "The API says created", "extra": { "expected": 201 } } ] } ] }
```

## Keys

<!-- gen:keys checks -->

## What it generates

- Each check is written as a stepper workflow `<ui>_check_<name>.json` in the app's stepper site; it needs `--ui <name>`.
- Steps use the app's own blocks by label and value, never selectors, and the `http_*` blocks for the API. A step is `{ action, description, extra? }`; `extra` holds the block's params.
- `check_spec` checks the **shape** of `checks`; with `STEPPER_DIR` (or `--stepper-dir`) it also runs the stepper's validation, which reports an unknown block or a missing param. The build does the same.

## Pitfalls

- A check name is lower-case letters, digits and underscores, and unique. (errors `check_name_pattern`, `check_name_duplicate`)
- A step has only `action`, `description` and `extra`: put a block's params in `extra`. (error `check_step_key_unknown`)
- Checks need `--ui`; a build without it refuses a spec that has them. (error `checks_need_ui`)
- Rules enforced only by hooks, guards or permissions with no check prove nothing. (lint `no_checks_for_rules`)

<!-- gen:pitfalls checks -->

## Related

`state-machines` · `permissions` · `hooks` · recipe `self-checks`
