---
id: parent-children
title: An order and its lines
use_when: one thing has many of another, with totals (orders and lines, projects and tasks)
triggers: [lines, line items, items on, tasks of, belongs to, children, order, invoice, basket, cart, total]
keys: [refs, onDelete, nestedList, computed, aggregates]
---
1. `book relations`.
2. Write the parent (`Order`), then the child (`OrderLine`) with `refs: [{ resource: "Order", field: "orderId", onDelete: "cascade", nestedList: true }]`.
3. Decide `onDelete`: `restrict` when the request says "can't be removed while it has ...", `cascade` when it says "deleting X deletes its Y".
4. Give the parent `list` (else the child's form takes a raw id).
5. `book computed`: add `computed` on the child (`quantity * unitPrice`) and `aggregates` on the parent (`count`, `sum`).
6. `check_spec`, then `build`.

**Pitfall:** an aggregate's `children` must have exactly one ref to the parent (error `children_ambiguous_ref`).
