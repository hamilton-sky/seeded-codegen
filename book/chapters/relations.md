---
id: relations
order: 50
title: Relations
read_when: one thing belongs to another; "can't be removed while it has ..."; "deleting X deletes its Y"; "only while the parent is ..."
keys: [refs, resource, field, onDelete, nestedList, whileParent, links, label]
triggers: [belongs to, belong to, items on, lines of, children, parent, each order has, deleting, cascade, can't be removed, cannot be removed, only while, frozen, locked once, lines]
related: [state-machines, computed, resources, mistakes]
tokens: 1900
---
# Relations

## What it is

A **ref** says "this resource belongs to that one": an order line belongs to an order, a comment to a ticket. The child gets a field holding the parent's id (you do not declare it), a picker in its form that shows the parent by name, and a rule for what happens when the parent is deleted.

## When to use

| The request says | Key |
|---|---|
| "each line belongs to an order" | on the child: `refs: [{ resource, field, onDelete }]` |
| "an order can't be removed while it has lines" | `onDelete: "restrict"` |
| "deleting an order deletes its lines" | `onDelete: "cascade"` |
| "show an order's lines on its page" | `nestedList: true` |
| "lines can only change while the order is a draft" | `whileParent: { states: ["draft"] }` (the parent needs a state machine) |
| "a book has many tags, a tag many books" | on one side: `links: [{ resource: "Tag", field: "tagIds" }]` |

`field` is the id field the child gets, named for the parent: `orderId`. The parent should have `list`, or the child's form has nothing to pick from.

## Spec example

```spec
{ "resources": [
  { "name": "Order", "path": "orders",
    "fields": [ { "name": "reference", "type": "string", "unique": true },
                { "name": "status", "type": "string", "values": ["draft", "placed"], "default": "draft" } ],
    "refs": [], "operations": ["create", "list", "get", "update", "delete"], "filters": ["status"], "counters": [],
    "stateMachine": { "field": "status", "transitions": [ { "name": "place", "from": ["draft"], "to": "placed", "label": "Place order" } ] } },
  { "name": "OrderLine", "path": "order-lines",
    "fields": [ { "name": "product", "type": "string" },
                { "name": "quantity", "type": "integer", "min": 1 } ],
    "refs": [ { "resource": "Order", "field": "orderId", "onDelete": "cascade", "nestedList": true, "whileParent": { "states": ["draft"] } } ],
    "operations": ["create", "list", "get", "update", "delete"], "filters": [], "counters": [] } ] }
```

## Keys

<!-- gen:keys relations -->

## What it generates

- The child's table has a foreign key; `restrict` makes deleting a parent with children a **409** that names them; `cascade` deletes them in the same transaction.
- A parent picker on the child's form, labelled with the parent's naming field; a column that links to the parent.
- `nestedList` adds `GET /<parent path>/:id/<child path>` and a table of the children on the parent's detail page.
- `whileParent`: create, update and delete of a child (and counters or actions on it) are a **409** while the parent is in another state; the UI disables the buttons.

## Many to many

A **link** is a set both ways: a book has any number of tags, a tag is on any number of books. Declare it on **one** resource: `links: [{ "resource": "Tag", "field": "tagIds", "label": "tags" }]`. The other side needs nothing. A ref belongs to one parent, with a foreign key and a delete rule; a link has neither: it lives in a join table `books_tags`, and deleting either side only removes its pairs.

- The resource gets the array `tagIds` in every answer (sorted by id), and takes it on create, PUT and PATCH. It replaces the whole set in one transaction. **PUT** without it empties the set, **PATCH** without it leaves the set alone. A duplicate id counts once.
- An id that is not a row of the other resource is a **400** whose `field` is `tagIds`; nothing is stored. A value that is not an array of strings is the same 400.
- `GET /books/:id/tags` lists the tags of one book; `GET /books?tagIds=<id>` the books of one tag (repeat the parameter for any of several). List `tagIds` in `filters` to get the filter box.
- The form shows a multi-select of the other resource's titles; tables and pages show the titles as chips.
- Refused: a link to itself, two links to the same resource, a link to a resource with `permissions.read`, more than 5 links on a resource. A request carries at most 200 ids.
- There are no routes to add or remove a single pair: change the set with PATCH.

## Pitfalls

- A cascade removes data with no warning in the old dialog. Say so in the request's words, or use `restrict`. (lint `cascade_unannounced`)
- A parent without `list` leaves the child's form with a raw id box. (lint `ref_parent_unlisted`)
- `whileParent` needs the parent to have a `stateMachine`, and states that exist. (errors `while_parent_no_sm`, `while_parent_unknown_state`)
- A resource may not ref itself, and a child with two refs to the same parent makes guards and aggregates ambiguous. (errors `ref_self`, `children_ambiguous_ref`)

<!-- gen:pitfalls relations -->

## Related

`state-machines` · `computed` · `resources` · `filters` · `mistakes` · recipe `parent-children`
