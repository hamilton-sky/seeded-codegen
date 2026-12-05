---
id: audit
order: 87
title: Audit log (who changed what)
read_when: 'the request says "keep a history", "who changed this and when", "audit trail", "an activity log" or "we must be able to show what it looked like before"'
keys: [audit]
triggers: [audit, audit log, audit trail, history, who changed, who did, when was it changed, change log, activity log, track changes, before and after, compliance, accountability]
related: [workspaces, login, permissions, state-machines]
tokens: 1200
---
# Audit log (who changed what)

## What it is

`audit: true` records every create, update, delete, transition, custom action and counter of the covered resources in an **append-only** table, **in the same database transaction** as the change: a change that is undone leaves no entry and one that is kept is never missing. An entry says who (id and role), when, which workspace, the resource and row, the action, the names of the fields that changed and their values before and after. The log is read at `GET /audit` and, in the UI, in a **History** panel on a row's detail page.

Needs `auth` (the log says who). Both backends render it: the Python app writes the same entries through `server/audit.py`, with the same append-only trigger.

## When to use

| The request says | Key |
|---|---|
| "keep a history of every change" | `audit: true` |
| "only admins see the history" | `audit: { "readers": ["admin"] }` |
| "log only orders and payments" | `audit: { "resources": ["Order", "Payment"] }` |

## Spec example

```spec
{ "auth": { "roles": ["member", "manager"], "providers": ["password"], "defaultRole": "member" },
  "audit": { "readers": ["manager"] },
  "resources": [ { "name": "Note", "path": "notes",
    "fields": [ { "name": "text", "type": "string" } ],
    "refs": [], "operations": ["create", "list", "get", "update", "delete"], "filters": [], "counters": [] } ] }
```

## Rules

- `audit.readers`: the roles that may read the log. With `auth.workspaces` it defaults to `admin` (and only the open workspace's entries are shown); without workspaces it is required.
- `audit.resources`: names of the covered resources; default all.
- An update keeps only the changed fields (`changed`, `before`, `after`); a create and a delete keep the whole row. An update that changed nothing leaves no entry. A job's change is recorded as the actor `system`.
- No resource may use the path `audit`.

## Route

`GET /audit?resource=Task&id=<row id>&user=<id>&action=update&limit=&offset=` answers `{ items, total }`, newest first; 401 without a user, 403 for a role that is not a reader. There is no other method on it, and the database itself refuses an `UPDATE` or `DELETE` of an entry.

## What it generates

Table `codegen_audit_log` with its guard trigger, `src/server/audit.ts`, the History panel in every UI kit, stepper action `<app>_assert_history`, and `test/audit.test.ts` plus an entry test per resource.
