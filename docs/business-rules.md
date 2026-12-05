# Business rules in the spec

The spec language covers the business rules that kept showing up across the targets. Each one is declared in the spec and
the generator writes the routes, the checks, the database columns, the UI buttons and the tests for it. Anything else
stays in hooks and custom actions (`<resource>.custom.ts`). When the same custom code appears in two or three apps, it is
promoted into the spec. `examples/business/helpdesk.spec.json` uses every feature below, and CI builds it with its UI.

The TypeScript backend supports all of these. `businessFeatures(spec)` in `src/http/business.ts` lists the ones a spec
uses, so a backend that lacks a feature (the Python one, for now) can refuse that spec with a clear message.

## State machines

```json
"stateMachine": {
  "field": "status",
  "editable": false,
  "transitions": [
    {"name": "place", "from": ["draft"], "to": "placed", "label": "Place order",
     "guards": [{"children": "OrderLine", "min": 1, "message": "the order has no line"}], "effect": true},
    {"name": "cancel", "from": ["draft", "placed"], "to": "cancelled"}
  ]
}
```

- `field` names a field with `values`. Its `default` (else its first value) is the initial state. The server owns the
  field: a value sent on create or edit is checked against `values`, then ignored.
- Each transition is `POST /<path>/:id/<name>`. It runs in a transaction and moves the row only if it is still in a
  `from` state. A move from any other state is a `409` that names the state.
- A guard counts the rows of a child resource that refer to this row. It can filter them with `where`, and it allows
  between `min` and `max` of them. A guard that fails is a `409` carrying its `message`.
- `effect: true` calls the export of the same name in `<resource>.custom.ts`, `(moved, before, body, ctx)`, inside the
  same transaction. Use it for side effects such as taking stock or totalling an order.
- `editable: true` also allows the state to change through PATCH or PUT, but only along a transition with no guard and no
  effect.
- In the UI, each transition is a button on the detail page. It is disabled outside its `from` states.

A ref can make a child depend on its parent's state:
`"whileParent": {"states": ["draft"], "operations": ["create", "update", "delete"]}`. A write to the child while the parent
is in another state is a `409`.

## Presentation of states

A state machine may carry `tones`, a map from each state to `success`, `neutral`, `warning`, `danger` or `info`; the
state shows as a badge of that tone (unmapped states are coloured by name). Set tones on the machine or on the state
field, not both. Transitions and custom actions are shown as their own group on the detail page, apart from Edit and Delete.

## Server-set, computed and aggregate fields

- `"readOnly": true` on a field: the client can't set it. Hooks and effects can.
- `"computed": [{"name": "cost", "type": "number", "formula": "estimateHours * rate"}]` is stored as a Postgres generated
  column. A formula uses `+ - * /`, parentheses, numbers and number fields of the same row. An integer formula may not divide.
- `"aggregates": [{"name": "lineCount", "op": "count", "children": "OrderLine"}]` adds a value to every response. `op`
  is one of `count`, `sum`, `min`, `max` or `avg`, over a child `field`, with an optional `where`.

## Who may do what

```json
"auth": {"roles": ["agent", "admin"]},
...
"owner": "reporterId",
"permissions": {"create": ["user"], "read": ["owner", "agent"], "delete": ["admin"], "actions": {"close": ["owner"]}}
```

- The caller is read from the `x-user-id` and `x-user-role` headers. Set `"auth": {"roles": [...], "custom": true}` to write
  `identify(req)` in `auth.custom.ts` yourself, for example to read a session or a token.
- A rule is a list of `anyone`, `user` (any signed-in caller), `owner` (the row's owner field) or role names. An operation
  left out of `permissions` is open to anyone. A transition, action or counter falls back to the `update` rule.
- If the rule needs a user and there is none, the request is a `401`. If there is a user the rule does not allow, it is a
  `403`. A row the caller may not read is a `404`, and lists only show the rows the caller may read.
- The owner field is set to the caller on create and is never accepted from the client.
- The UI gets a sign-in bar (user and role) that it sends as those headers.

## Real sign-in

```json
"auth": {"roles": ["member", "editor"], "providers": ["password", "google"], "defaultRole": "member"}
```

With `providers`, people sign in for real instead of by header: an email and password the app keeps (`"password"`)
and/or "Continue with Google" (`"google"`). Better Auth (TypeScript backend only) keeps the users and sessions in four
tables (`auth_user`, `auth_session`, `auth_account`, `auth_verification`) and serves `/api/auth/*`; its session is the
app's `identify`, so `user`, `owner` and role rules work unchanged and the `x-user-*` headers are no longer read. A
person who signs up gets `defaultRole` (or no role); a client cannot choose it. `providers` and `custom` cannot go
together. The UI gets a sign-in page (`/ui/sign-in`), a Sign out button and the signed-in name in the top bar, in every
kit.

The person who runs the app sets, and the app refuses to start without (naming what is missing):

| Variable | |
|---|---|
| `AUTH_SECRET` | 32+ random characters; required when `NODE_ENV=production` |
| `AUTH_BASE_URL` | where the app is reached; required when `NODE_ENV=production` |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | with `google`: an OAuth client (type Web application) created in Google Cloud Console, with `<AUTH_BASE_URL>/api/auth/callback/google` as its redirect URI |

Testing: `AUTH_TEST_SIGNIN=1` adds `POST /api/auth/test/sign-in {id, role?}` (sign in as anyone, no password), which the
generated tests and the stepper's `<app>_sign_in_as` use. The app refuses to start with it while `NODE_ENV=production`.
`AUTH_GOOGLE_ISSUER` points Google's sign-in at a fake provider, only for tests (also refused in production). The
generated `test/login.test.ts` runs the whole Google code flow against `test/support/fake-oidc.ts`.

The Python backend renders it too: `server/login.py` (Argon2id passwords, Google through Authlib), with the same `/api/auth/*` routes, cookie semantics, startup refusals and test titles; see docs/guide.md section 9.

## Workspaces

```json
"auth": {"roles": ["member"], "providers": ["password"], "defaultRole": "member", "workspaces": true}
```

`auth.workspaces` (needs `providers`) makes the app multi-tenant. Every resource gets a `workspace_id` column; a person
belongs to any number of workspaces with a role in each (`auth_workspace`, `auth_membership`, and `auth_active_workspace`
for the one a session has open), and `identify` returns the role *in the open workspace*, so permission rules mean "in
this workspace". `admin` always exists as a role; whoever creates a workspace is its admin, and signing up creates a
personal one. Every query a router makes goes through `scoped()` (`src/server/workspaces.ts`): another workspace's row is
a 404 to get, change and delete, absent from lists, filters and aggregates, and a ref field naming it is a 400
(`assertRefs`). `unique` fields are unique per workspace. Routes: `GET/POST /api/workspaces`, `POST /api/workspaces/switch`,
`GET/POST /api/workspaces/members` (an admin adds someone who already has an account, by email). The UI gets a switcher in
the top bar and a Workspaces page; the stepper gets `<app>_create_workspace`, `_switch_workspace`, `_add_member` and
`_assert_workspace`. Jobs work each row in its own workspace. The generated tests prove the isolation of every resource
operation by operation, and `test/workspace-scope.test.ts` fails if a router has a query that is not scoped. The Python backend has the same tables, routes and test titles: `server/workspaces.py` (`scoped()`, `Workspaces`), `tests/test_workspaces.py`, and `tests/test_workspace_scope.py` as the guard.

## Audit log

```json
"audit": true            // or { "readers": ["manager"], "resources": ["Order"] }
```

Needs `auth`. Every create, update, delete, transition, action and counter of the covered resources is appended to
`codegen_audit_log` **in the same transaction** as the change (who, role, when, workspace, resource, row, action, the
names of the changed fields, and their values before and after). A trigger makes the table refuse `UPDATE` and
`DELETE`; `GET /audit?resource=&id=&user=&action=` (newest first, `{items, total}`) is the only route, for `audit.readers`
(default `admin` with workspaces; otherwise required) and scoped to the open workspace. The UI shows a History panel on
the detail page; the stepper has `<app>_assert_history`. The Python backend writes the same entries (`server/audit.py`, the trigger applied after the migrations) and answers the same route.

## Background jobs and webhooks

```json
"jobs": [
  {"name": "close-overdue", "every": "1h", "transition": {"resource": "Ticket", "name": "close", "where": {"dueDate": {"lt": "today"}}}},
  {"name": "daily-digest", "every": "1d", "custom": true}
],
"webhooks": [{"name": "ticket-events", "urlEnv": "TICKET_WEBHOOK_URL", "events": ["Ticket.created", "Ticket.resolve"]}]
```

- A transition job moves every matching row through the transition, with its guards. A custom job calls the export of
  the same name (camel case) in `jobs.custom.ts`. `JOBS=off` stops the scheduler.
- An event is `<Resource>.created`, `.updated`, `.deleted` or `.<transition>`. Events are written to an outbox table in
  the same transaction as the change, then delivered to the URL in `urlEnv` by a background job. Each delivery is signed
  with an HMAC-SHA256 of the body in `x-webhook-signature` when `WEBHOOK_SECRET` is set, and retried with backoff, up to 8
  times.

## Where conditions

`where` (used in guards, aggregates and jobs) maps a field to a value or a condition: `{"not": v}`, `{"in": [...]}`,
`{"lt" | "lte" | "gt" | "gte": v}`. For a `format: "date"` field, `"today"` means the server's current date in UTC.
