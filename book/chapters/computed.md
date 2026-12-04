---
id: computed
order: 70
title: Computed & server-set fields
read_when: the request says "the amount is the number times the price", "shows how many" or "the total", or a value is "set by the system"
keys: [computed, aggregates, formula, op, children, readOnly]
triggers: [times, multiplied by, total, sum of, how many, count of, average, lowest, highest, subtotal, worked out, calculated, automatically, line total]
related: [relations, fields, hooks, state-machines]
tokens: 1350
---
# Computed & server-set fields

## What it is

Two kinds of number the user never types. A **computed** field is worked out from the *same row's* other numbers ("line total is quantity times unit price"). An **aggregate** is worked out from the row's *children* ("an order's item count and total"). Both are read-only, always up to date and added to every response.

## When to use

| The request says | Key |
|---|---|
| "the line total is quantity times price" | `computed: [{ name, type, formula: "quantity * unitPrice" }]` on the child |
| "the order shows its total" | `aggregates: [{ name: "total", op: "sum", children: "OrderLine", field: "lineTotal" }]` on the parent |
| "how many lines" | `aggregates` with `op: "count"` (no `field`) |
| "the largest / smallest / average" | `op: "max"`, `"min"`, `"avg"` |
| "only count the unpaid ones" | `where` on the aggregate |
| "set by the system at some moment" | a `readOnly` field with a `default`, changed by a transition `effect` (`hooks`) |

A formula uses field names of the same row, numbers, `+ - * /` and parentheses. An `integer` formula may only use integer fields and may not divide: make it a `number` then.

**Money stays money.** A `money` computed field (`"type": "money", "currency": "EUR"`) adds and subtracts amounts and multiplies an amount by a whole number (`"amount * seats"`, `"price - fee"`); it never divides and never multiplies two amounts, so it is always whole minor units and exact. An aggregate over a `money` field is money too: `sum`, `min` and `max` are exact, `avg` rounds half to even to the currency's smallest unit (0.015 is 0.02, and so is 0.025); with no children `sum` is `"0.00"` and the others are null. They are answered as text, like every amount.

## Spec example

```spec
{ "resources": [
  { "name": "Order", "path": "orders",
    "fields": [ { "name": "reference", "type": "string", "unique": true } ],
    "refs": [], "operations": ["create", "list", "get", "delete"], "filters": [], "counters": [],
    "aggregates": [ { "name": "lineCount", "op": "count", "children": "OrderLine" },
                    { "name": "total", "op": "sum", "children": "OrderLine", "field": "lineTotal" } ] },
  { "name": "OrderLine", "path": "order-lines",
    "fields": [ { "name": "product", "type": "string" },
                { "name": "quantity", "type": "integer", "min": 1 },
                { "name": "unitPrice", "type": "number", "min": 0 } ],
    "refs": [ { "resource": "Order", "field": "orderId", "onDelete": "cascade", "nestedList": true } ],
    "operations": ["create", "list", "get", "update", "delete"], "filters": [], "counters": [],
    "computed": [ { "name": "lineTotal", "type": "number", "formula": "quantity * unitPrice" } ] } ] }
```

## Keys

<!-- gen:keys computed -->

## What it generates

- A computed field is a stored database column the database keeps current; it is empty when a field it uses is empty. It is shown read-only, never in a form.
- An aggregate is added to every response that holds the row, under its name. `count` and `sum` of no children are 0; `min`, `max`, `avg` of none are null. It is not filterable.
- Both are numbers in the UI (right-aligned columns and detail rows), or amounts in their currency for money; tests check the arithmetic.

## Pitfalls

- A computed or aggregate name may not be `id`, `createdAt` or the name of a field. (errors `name_generated`, `name_taken`)
- `count` takes no `field`; every other op needs a number, integer or money field of the child. (errors `aggregate_count_field`, `aggregate_field_not_numeric`)
- An aggregate's `children` needs exactly one ref back to this resource. (errors `children_no_ref`, `children_ambiguous_ref`)
- An integer formula that divides is refused. (error `formula_integer_divides`)
- A money formula that divides, multiplies two amounts, mixes an amount with a whole number in `+` or `-`, or uses another currency is refused. (error `formula_money`)

<!-- gen:pitfalls computed -->

## Related

`relations` · `fields` · `hooks` · recipe `parent-children`
