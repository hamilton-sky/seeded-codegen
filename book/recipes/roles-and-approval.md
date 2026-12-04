---
id: roles-and-approval
title: Staff roles that approve
use_when: customers submit and staff roles decide (claims, hiring, expenses)
triggers: [manager, only a manager, approver, staff, admin, role, roles, approve, signs off, sign off, decision]
keys: [auth, roles, permissions, actions, guards]
---
1. `book permissions`, then `book state-machines`.
2. `auth.roles`: the staff roles only. Customers are signed-in users with no role (`"user"`).
3. Write the transitions for each decision, and `permissions.actions.<transition>`: the roles that may make it.
4. "Before anyone approves, a receipt is needed": a guard on `approve` with `{ children: "Receipt", min: 1, message: "..." }`.
5. Give `read` to the owner and the staff role; give `delete` to staff only.
6. `check_spec`: `transition_rule_implicit` reminds you that an unlisted transition falls back to the `update` rule.
7. `build`.

**Pitfall:** a role no rule names does nothing (lint `role_unused`); list it where the request gives it power.
