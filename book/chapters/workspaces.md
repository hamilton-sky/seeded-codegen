---
id: workspaces
order: 86
title: Workspaces (many teams in one app)
read_when: 'the request says "each team has its own", "companies / organizations / workspaces", "people belong to several teams", "switch between teams" or "one customer must never see another''s data"'
keys: [workspaces]
triggers: [workspace, workspaces, team, teams, organization, organisation, tenant, multi-tenant, multitenant, each company, each customer, switch team, switch workspace, invite, invite a colleague, separate data, never see another]
related: [login, audit, permissions, glossary]
tokens: 1400
---
# Workspaces (many teams in one app)

## What it is

`auth.workspaces: true` makes the app multi-tenant. Every row of every resource belongs to one workspace; a person belongs to any number of workspaces with **a role in each**; a signed-in person has one workspace open and sees, changes and counts only that one's rows. A row of another workspace is not found (404), is not in lists, filters or aggregates, and cannot be named by a ref field (400). Every query goes through one helper, `scoped()`, and a generated test reads the routers and fails if one does not.

Workspaces need real sign-in (`auth.providers`): they belong to people who signed in. Both backends render it: the Python app has the same routes, tables, titles of generated tests and the same `scoped()` guard (`server/workspaces.py`, `tests/test_workspace_scope.py`).

## When to use

| The request says | Key |
|---|---|
| "each company only sees its own data" | `auth.workspaces: true` |
| "people can be in several teams and switch" | the same: the switcher is in the page's top bar |
| "an admin invites colleagues by email" | the same: Workspaces page, "Add a person" |
| "who changed what" | add `audit` (see `audit`) |

## Spec example

```spec
{ "auth": { "roles": ["member"], "providers": ["password"], "defaultRole": "member", "workspaces": true },
  "resources": [ { "name": "Project", "path": "projects",
    "fields": [ { "name": "name", "type": "string", "unique": true } ],
    "refs": [], "operations": ["create", "list", "get", "update", "delete"], "filters": [], "counters": [],
    "permissions": { "delete": ["admin"] } } ] }
```

## What it changes

- **Roles per workspace.** `role` is the person's role in the open workspace, so a rule (`["admin"]`, `["member"]`) means "in this workspace". The role `admin` always exists with workspaces (do not list it in `auth.roles` unless you like); whoever creates a workspace is its admin. `auth.defaultRole` is the role a new person gets when added without one.
- **A workspace of your own.** Signing up creates "<name>'s workspace" with the person as admin, already open.
- **Unique means unique per workspace.** `unique: true` on a field is per workspace: two workspaces may both have a project called "Alpha".
- **Reserved.** No resource may use the path `workspaces`, a field named `workspaceId`, or the table names `workspace`, `membership`.

## Routes

`GET /api/workspaces` (mine, with my role and the open one), `POST /api/workspaces { name }` (creates, makes me admin, opens it), `POST /api/workspaces/switch { workspaceId }` (404 when I am not in it), `GET /api/workspaces/members`, `POST /api/workspaces/members { email, role? }` (an admin adds a person who already has an account, by email; 404 when there is none). The open workspace is kept per session.

## Testing

`AUTH_TEST_SIGNIN=1` sign-in takes `{ id, role, workspace? }`; without `workspace` everyone joins the one shared `test-workspace`. The generated tests prove, for every resource, that a row of another workspace cannot be read, listed, filtered, counted, changed, deleted or referenced.

## What it generates

Tables `auth_workspace`, `auth_membership`, `auth_active_workspace`, a `workspace_id` column on every resource, `src/server/workspaces.ts` (`scoped`, `assertRefs`, the routes), the switcher in the top bar and a Workspaces page in every UI kit, stepper actions `<app>_create_workspace`, `<app>_switch_workspace`, `<app>_add_member`, and `test/workspaces.test.ts`, `test/workspace-scope.test.ts`.
