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
