---
id: workflow-resource
title: A record with a lifecycle
use_when: a record moves through states with buttons (claim, ticket, booking, application)
triggers: [status, workflow, approve, approved, submit, send in, sent in, draft, reject, close, reopen, lifecycle, stages]
keys: [stateMachine, transitions, guards, whileParent, values, default]
---
1. `book state-machines`.
2. Write the status field: `string`, `values` (every state, kebab-case), `default` (the first state). Do not make it `readOnly`, `immutable` or `optional`.
3. Write `stateMachine.transitions`: one per verb in the request ("send in" becomes `submit`), each with `from`, `to` and a human `label`.
4. For "can't be sent in with nothing on it": a `guard` `{ children, min: 1, message }`, and write the message as a sentence a user reads.
5. For "frozen once sent": on the child's ref, `whileParent: { states: ["draft"] }`.
6. `check_spec`: watch `unreachable_state` and `status_field_without_machine`.
7. `book checks`: add one check that walks the main path (optional).
8. `build`.

**Pitfall:** a guard with no message answers a bare 409 (lint `guard_message_missing`), and a transition is named for its verb (`approve`, not `approved`): the name is the route, the permission key and the webhook event.
