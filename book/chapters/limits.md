---
id: limits
order: 40
title: Limits and rules between fields
read_when: a field has a smallest or largest allowed value, a length limit, or must be compared with another field (an end date after a start date)
---

# Limits and rules between fields

A field can say how much of a value is allowed. Every limit is checked in three places that never disagree: the API
(a 400 naming the field), the database (a CHECK constraint, so a raw insert cannot slip past), and the generated tests
(one refusal test per limit, with the same title in the TypeScript and the Python backend).

## On a field

| Key | On | Meaning |
|---|---|---|
| `min`, `max` | number, integer | the value may equal the bound |
| `exclusiveMin`, `exclusiveMax` | number, integer | the value must be more than / less than the bound |
| `minLength`, `maxLength` | string | counted in characters; `maxLength` is 1 to 10000, `minLength` 0 to 10000 |

```json
{ "name": "capacityKg", "type": "number", "exclusiveMin": 0 }
{ "name": "reference",  "type": "string", "unique": true, "minLength": 3, "maxLength": 20 }
```

Use `exclusiveMin: 0` for "more than nothing". Do not write `min: 1` for a number: 0.5 kg is more than nothing and is
refused by it.

A spec is refused, with a line that says how to fix it, when:

- `min` and `exclusiveMin` (or `max` and `exclusiveMax`) are both given;
- the limits leave no value ("no integer is more than 1 and less than 2");
- a `default` breaks the limits;
- a length limit is on a number, a date, or a field with `values`;
- `minLength` is above `maxLength`, or a `unique` string has `maxLength` above 800 (it is indexed).

## Between two fields: `compare`

A resource may carry rules between two of its fields.

```json
"compare": [
  { "left": "arrives", "op": "gte", "right": "departs" },
  { "left": "destination", "op": "ne", "right": "origin", "message": "Choose a destination other than the origin" }
]
```

`op` is `lt`, `lte`, `gt`, `gte` or `ne`. Both fields must be numbers, or both dates; text can only be compared with
`ne`. A field the server sets (read-only, the state field, a computed value) cannot be a side. At most 10 rules.

The rule holds when either side is empty (an optional field left out cannot break it). It is checked:

- on create and replace, against the body;
- on update (PATCH), against the **stored row with the body merged over it**, so changing only `departs` cannot
  leave an arrival before it;
- by a CHECK constraint named `<table>_cmp_<n>`.

Without a `message`, the 400 reads `Arrival date must be on or after departs`, and its body carries the left field:
`{ "error": "...", "field": "arrives" }`.

## What the 400 looks like

Every refusal says what to do or what is allowed, names the field by its label, starts with a capital and has no full
stop:

- `Quantity must be between 1 and 99` (both bounds the spec's own, inclusive)
- `Quantity must be 1 or more`, `Length must be more than 0`, `Discount must be less than 100`
- `Shipment reference needs at least 3 characters`, `Notes can be at most 120 characters`
- `Arrival date must be on or after departs`

The words come from one module (`src/model/messages.ts`) that both backends render from, so they are the same by
construction. Messages of a database constraint are registered with the app (`registerDbMessages` in TypeScript,
`metadata.info["db_messages"]` in Python): a raw 23514 still answers with the field's words and `field`.
