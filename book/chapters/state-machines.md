---
id: state-machines
order: 60
title: State machines
read_when: a record "starts as", "moves to", is "sent in", "approved", "closed"; a button changes a status
keys: [stateMachine, field, transitions, from, to, guards, editable, where]
triggers: [starts as, moves to, status, state, workflow, lifecycle, approve, approved, reject, submit, send in, sent in, close, closed, cancel, reopen, draft, can't be sent, cannot be sent, button, only when, before it can, must have at least one]
related: [relations, copy, permissions, hooks, recipes]
tokens: 1600
---
# State machines

## What it is

Many records have a status that only moves along allowed steps: a claim is drafted, sent in, approved, paid. A **state machine** names the status field and lists the moves. Each move becomes a route, a button on the detail page (enabled only in the states it starts from) and a test. The status is **server-set**: a client cannot write it, only press a button.

## When to use

| The request says | Key |
|---|---|
| "a claim starts as a draft" | the status field: `string`, `values: [...]`, `default: "draft"` |
| "it can be sent in, approved, rejected" | one transition per verb: `name`, `from`, `to`, `label` |
| "can't be sent in with nothing on it" | a `guard`: `{ children, min: 1, message }` |
| "can't be closed while a task is open" | a guard with `where` and `max: 0` |
| "taking an order reserves stock" | `effect: true` and a custom function (`hooks`) |
| "staff can fix a status by hand" | `editable: true` (no guards, no effects on the path) |

States are lower-case words (kebab-case for two: `on-hold`). The first state is the `default`. A transition `name` is a plain verb (`submit`, `approve`): it is the route, the permission key and the webhook event.

## Spec example

```spec
{ "resources": [
  { "name": "Claim", "path": "claims",
    "fields": [ { "name": "reference", "type": "string", "unique": true },
                { "name": "status", "type": "string", "values": ["draft", "submitted", "approved", "rejected"], "default": "draft" } ],
    "refs": [], "operations": ["create", "list", "get", "update"], "filters": ["status"], "counters": [],
    "stateMachine": { "field": "status", "transitions": [
      { "name": "submit", "from": ["draft"], "to": "submitted", "label": "Send in",
        "guards": [ { "children": "ClaimItem", "min": 1, "message": "Add at least one item before sending the claim in." } ] },
      { "name": "approve", "from": ["submitted"], "to": "approved" },
      { "name": "reject", "from": ["submitted"], "to": "rejected" } ] } },
  { "name": "ClaimItem", "path": "claim-items",
    "fields": [ { "name": "item", "type": "string" }, { "name": "amount", "type": "number", "min": 0 } ],
    "refs": [ { "resource": "Claim", "field": "claimId", "onDelete": "cascade", "nestedList": true, "whileParent": { "states": ["draft"] } } ],
    "operations": ["create", "list", "get", "update", "delete"], "filters": [], "counters": [] } ] }
```

A guard counts a row's children (matching an optional `where`) and needs `min <= count <= max`. `where` maps a field to a value or one condition: `{ "status": { "not": "done" } }`, `{ "kind": { "in": ["a", "b"] } }`, `{ "dueDate": { "lt": "today" } }` (`lt lte gt gte` on numbers and dates; `"today"` is the server's UTC date).

## Keys

<!-- gen:keys state-machines -->

## What it generates

- `POST /<path>/:id/<transition>` answers the moved row. A row in a state not listed in `from`, or a failed guard, is a **409** and nothing is written; a guard's `message` is what the user sees.
- A button per transition on the detail page, disabled outside its `from` states, away from Edit and Delete. A state badge in lists and a filter on the status.
- The status is left out of create and update bodies (a value sent is ignored), unless `editable`.
- A test per transition: allowed move, refused move, each guard.

## Pitfalls

- A status with `values` and an `update` but no machine can be set to anything by PATCH. (lint `status_field_without_machine`)
- A state no transition leads to can never be reached. (lint `unreachable_state`)
- The status field must be a string with `values` and a `default`, and may not be `readOnly`, `immutable` or `optional`. (errors `sm_field_not_enum`, `sm_field_readonly`, `sm_field_immutable`, `sm_field_optional`)
- Guard messages are sentences for the user, not codes. (lint `guard_message_missing`)
- Transition names are unique across transitions, actions and counters of the resource. (error `transition_name_clash`)

<!-- gen:pitfalls state-machines -->

## Related

`relations` (`whileParent`) · `copy` · `permissions` · `hooks` · recipe `workflow-resource`
