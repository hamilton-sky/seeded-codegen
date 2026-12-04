---
id: owner-only
title: Each user sees only their own rows
use_when: every signed-in person keeps private records (notes, expenses, requests)
triggers: [their own, own records, private, only the person who, belongs to the person, only see their own, personal, my own]
keys: [auth, owner, permissions]
---
1. `book permissions`.
2. Top level: `auth: { roles: [] }` (or the staff roles).
3. On the resource: `owner: "ownerId"` (do not add it to `fields`), and `permissions: { create: ["user"], read: ["owner"], update: ["owner"], delete: ["owner"] }`.
4. Add a staff role to any rule the request widens ("or a manager").
5. `check_spec`: `owner_without_permissions` and `create_open_with_owner` are errors; `role_unused` is a note.
6. `build`.

**Pitfall:** `read: ["owner"]` makes other users' rows a 404, not a 403, and drops them from lists. That is correct; do not "fix" it in a hook.
