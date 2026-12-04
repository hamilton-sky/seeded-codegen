---
id: scheduled-and-notified
title: Timers and notifications
use_when: the request says "every night ...", "after N days ...", or "tell our X system when ..."
triggers: [every night, every day, nightly, daily, hourly, overnight, after 30 days, expire, overdue, lapse, tell our, notify, webhook, let our system know]
keys: [jobs, every, transition, webhooks, urlEnv, events]
---
1. `book jobs-webhooks`.
2. For the timer, `jobs: [{ name: "lapse-overdue", every: "1d", transition: { resource: "Claim", name: "lapse", where: { fileBy: { lt: "today" } } } }]`. The transition must exist (`book state-machines`).
3. For the notice, `webhooks: [{ name: "payments", urlEnv: "PAYMENTS_WEBHOOK_URL", events: ["Claim.approve"] }]`.
4. `check_spec`, then `build`.

**Pitfall:** an event is the transition's **name** (`Claim.approve`), not its target state (`Claim.approved`) (error `webhook_event_unknown`).
