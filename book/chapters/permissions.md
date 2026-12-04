---
id: permissions
order: 80
title: Permissions & auth
read_when: 'the request says "only a manager may ...", "you have to say who you are", "belongs to the person who ..."'
keys: [auth, roles, owner, permissions, actions, custom]
triggers: [only a manager, only managers, only the owner, only staff, only admins, sign in, signed in, log in, login, who you are, role, roles, manager, admin, staff, belongs to the person, their own, own records, permission, allowed to, may approve, can approve, private]
related: [state-machines, hooks, glossary, recipes]
tokens: 1500
---
# Permissions & auth

## What it is

**Auth** says who is calling: the caller's id and role arrive in the `x-user-id` and `x-user-role` headers (set by a proxy or the UI's sign-in bar), or by your own `identify` function. **Permissions** say who may create, read, update and delete each resource and who may press each transition button. A rule is a list of words: `anyone` (no sign-in needed), `user` (any signed-in caller), `owner` (the person who created the row) and your **staff role** names.

## When to use

| The request says | Key |
|---|---|
| "you have to be signed in" | top-level `auth: { roles: [] }`, and `["user"]` in rules |
| "managers and admins" | `auth.roles: ["manager", "admin"]` (staff only; customers are plain `user`s) |
| "each person sees only their own" | `owner: "ownerId"` and `read: ["owner"]` |
| "only a manager can delete" | `permissions.delete: ["manager"]` |
| "only a manager can approve" | `permissions.actions.approve: ["manager"]` (a transition, action or counter name) |
| "anyone may read, signed-in users write" | `read` left out (open), `create: ["user"]` |
| "check the login against our system" | `auth.custom: true` and `identify` (`hooks`) |

An operation left out of `permissions` is **open to anyone**. A transition, action or counter without its own rule uses the `update` rule. Do not declare the `owner` field in `fields`: it is added, set from the caller and never accepted from a client.

## Spec example

```spec
{ "auth": { "roles": ["manager"] },
  "resources": [ { "name": "Request", "path": "requests",
    "fields": [ { "name": "title", "type": "string" },
                { "name": "status", "type": "string", "values": ["open", "approved"], "default": "open" } ],
    "refs": [], "operations": ["create", "list", "get", "update", "delete"], "filters": ["status"], "counters": [],
    "owner": "ownerId",
    "stateMachine": { "field": "status", "transitions": [ { "name": "approve", "from": ["open"], "to": "approved", "label": "Approve" } ] },
    "permissions": { "create": ["user"], "read": ["owner", "manager"], "update": ["owner", "manager"], "delete": ["manager"],
                     "actions": { "approve": ["manager"] } } } ] }
```

## Keys

<!-- gen:keys permissions -->

## What it generates

- No user where a rule needs one is a **401**; a user the rule does not allow is a **403**. A row the caller may not read is a **404** and is left out of lists: that is correct, not a bug to fix in a hook.
- The UI gets a sign-in bar (user and role) and hides buttons the role may not press.
- Tests that call each operation as each role and as nobody.
- The Python backend does not render `auth`, `owner` or `permissions` yet (`backends`).

## Pitfalls

- `auth` with a resource that can be written but has no `permissions` leaves it open to anyone. (lint `writes_open_with_auth`)
- `owner` without `permissions` protects nothing, and `create` cannot be `anyone` on an owned resource. (errors `owner_without_permissions`, `create_open_with_owner`)
- `owner` in a rule needs the resource's `owner` field; `owner` cannot apply to create. (errors `rule_owner_without_owner`, `rule_owner_on_create`)
- A role named in no rule does nothing. (lint `role_unused`)
- A transition without its own rule falls back to the update rule, which may be open or owner-only. (lint `transition_rule_implicit`)
- Role names may not be `anyone`, `user` or `owner`. (error `role_reserved_word`)

<!-- gen:pitfalls permissions -->

## Related

`state-machines` · `hooks` · `glossary` · recipes `owner-only`, `roles-and-approval`
