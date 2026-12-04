---
id: jobs-webhooks
order: 90
title: Jobs & webhooks
read_when: 'the request says "every night", "after N days", "tell our X system when ..."'
keys: [jobs, every, transition, webhooks, urlEnv, events]
triggers: [every night, every day, every hour, nightly, daily, hourly, overnight, after 30 days, after days, automatically close, automatically, expire, overdue, lapse, tell our, notify our, webhook, let our system know, send to our, integration]
related: [state-machines, hooks, backends, recipes]
tokens: 1200
---
# Jobs & webhooks

## What it is

A **job** is work the server does on a timer: "every night, close claims that are past their file-by date". A **webhook** tells another system when something happens: "tell our payments system when a claim is approved". Both use the state machine's transitions, so they run the same guards and effects a button does.

## When to use

| The request says | Key |
|---|---|
| "every night, mark overdue bookings complete" | `jobs: [{ name, every: "1d", transition: { resource, name, where } }]` |
| "every hour, send the reminders" | a job with `custom: true` (you write it: `hooks`) |
| "tell our payments system when a claim is approved" | `webhooks: [{ name, urlEnv, events: ["Claim.approve"] }]` |
| "tell us whenever an order is created" | event `Order.created` (also `.updated`, `.deleted`) |

`every` is a number and a unit: `30s`, `5m`, `1h`, `1d`, from one second to seven days. A transition job moves every row in one of the transition's `from` states that matches `where`; a row a guard refuses is left alone. A date compare may use `"today"`.

An event is `<Resource>.created`, `.updated`, `.deleted` or `.<transition or action name>`: the **verb** (`Claim.approve`), not the target state (`Claim.approved`).

## Spec example

```spec
{ "jobs": [ { "name": "lapse-overdue", "every": "1d",
              "transition": { "resource": "Claim", "name": "lapse", "where": { "fileBy": { "lt": "today" } } } } ],
  "webhooks": [ { "name": "payments", "urlEnv": "PAYMENTS_WEBHOOK_URL", "events": ["Claim.approve", "Claim.created"] } ],
  "resources": [ { "name": "Claim", "path": "claims",
    "fields": [ { "name": "reference", "type": "string", "unique": true },
                { "name": "fileBy", "type": "string", "format": "date" },
                { "name": "status", "type": "string", "values": ["open", "approved", "lapsed"], "default": "open" } ],
    "refs": [], "operations": ["create", "list", "get"], "filters": ["status"], "counters": [],
    "stateMachine": { "field": "status", "transitions": [
      { "name": "approve", "from": ["open"], "to": "approved" },
      { "name": "lapse", "from": ["open"], "to": "lapsed" } ] } } ] }
```

## Keys

<!-- gen:keys jobs-webhooks -->

## What it generates

- A scheduler in the server that runs each job on its timer (`JOBS=off` stops it). Each run is one transaction per row.
- Events are written to an outbox table **in the same transaction** as the change (never lost, never sent for a write that was undone), then POSTed in the background to the URL in the environment variable `urlEnv`, as JSON `{ id, event, webhook, resource, row, at }`, retried with backoff up to 8 times. With `WEBHOOK_SECRET` set, each carries `x-webhook-signature: sha256=<HMAC of the body>`.
- You supply the URL when you run the app; the spec holds only the variable's name.
- The Python backend does not render jobs or webhooks yet (`backends`).

## Pitfalls

- An event names a transition, not a state. (error `webhook_event_unknown`)
- `every` outside `30s`..`7d` units is refused. (error `job_every`)
- A job has exactly one of `transition` and `custom: true`. (error `job_kind`)
- A job's transition must exist on that resource. (error `job_transition_unknown`)
- `urlEnv` is an UPPER_SNAKE variable name, not a URL. (error `webhook_url_env`)

<!-- gen:pitfalls jobs-webhooks -->

## Related

`state-machines` · `hooks` · `backends` · recipe `scheduled-and-notified`
