---
id: business-rules
order: 45
title: Rules between rows
read_when: "no two ... at the same time", a double booking, "already exists", a reference number like CT-2027-0042, archive and restore, "mine", a limit that comes from the parent (seats, hours), a reading that may not go down
keys: [unique, ignoreCase, noOverlap, number, pattern, resetYearly, archive, capacity, sum, each, max, monotonic, by, strict, user]
triggers: [double book, double-book, overlap, overlapping, clash, at the same time, already exists, no duplicates, only one, one per, same name, case, reference number, record number, ticket number, numbered, archive, archived, restore, soft delete, mine, my tickets, assigned to me, assignee, capacity, full, seats, places, hours in total, at most, odometer, meter reading, may not go down, never decrease, cumulative]
related: [limits, fields, relations, state-machines, permissions, copy]
tokens: 2600
---
# Rules between rows

Some rules are about **other rows**: no two bookings of a room overlap, a name is taken, a shift is full, a reading
may not go down. A hook can only check them by hand, and two requests at the same time can both pass. These keys are
checked by the database or inside the write's transaction, in the TypeScript and the Python backend alike, with the
same tests and the same messages. A refused write changes nothing.

| You want | Key | Refusal |
|---|---|---|
| a value, or a combination, used once | `unique`, `ignoreCase` | 409 |
| no two time spans overlap | `noOverlap` | 409 |
| a human number `CT-2027-0042` | `number` | (the server writes it) |
| delete that can be undone | `archive` | 409 on an archived row |
| "my" rows | `user: true` on a field (needs `auth`) | |
| a limit read from the parent row | `capacity` | 409, or 400 for `each` |
| a value that may not go down | `monotonic` | 400 |

```spec
{
  "resources": [
    {
      "name": "Room", "path": "rooms",
      "fields": [
        { "name": "name", "type": "string", "unique": true, "ignoreCase": true },
        { "name": "seats", "type": "integer", "min": 1, "default": 4 }
      ],
      "refs": [], "operations": ["create", "list", "get", "update"], "filters": [], "counters": [],
      "archive": true
    },
    {
      "name": "Booking", "path": "bookings",
      "fields": [
        { "name": "guest", "type": "string" },
        { "name": "startsOn", "type": "string", "format": "date" },
        { "name": "endsOn", "type": "string", "format": "date" },
        { "name": "status", "type": "string", "values": ["booked", "cancelled"], "default": "booked" },
        { "name": "code", "type": "string" }
      ],
      "refs": [ { "resource": "Room", "field": "roomId", "onDelete": "restrict" } ],
      "operations": ["create", "list", "get", "update"], "filters": ["roomId", "status"], "counters": [],
      "compare": [ { "left": "endsOn", "op": "gt", "right": "startsOn" } ],
      "number": { "field": "code", "pattern": "BK-{YYYY}-{NNNN}", "resetYearly": true },
      "noOverlap": { "start": "startsOn", "end": "endsOn", "per": ["roomId"], "where": { "status": "booked" } },
      "unique": [ { "fields": ["guest", "startsOn"], "where": { "status": "booked" }, "ignoreCase": true } ]
    }
  ]
}
```

## Unique: one field, together, with a condition, without case

- One field: `"unique": true` on the field, as before. Add `"ignoreCase": true` and `Ann@x.org` and `ann@x.org` are the
  same value (text fields only, an email counts).
- Several fields together: `"unique": [["roomId", "day"]]` on the resource.
- With a condition, or without case: an object, `{ "fields": ["guest", "startsOn"], "where": { "status": "booked" }, "ignoreCase": true }`.
  `where` makes the rule hold only for rows it matches ("one live application per candidate": `{ "stage": { "not": "rejected" } }`).
  It cannot use `"today"`: an index needs a condition that is the same every day.
- `name` names the database constraint; `message` replaces the generated 409 `A booking with this room and day already exists`.

The database holds the rule (a unique index, partial and on `lower(...)` where asked), so a raw insert cannot slip past
and two requests at once cannot both win. At most 10 rules a resource.

## noOverlap

```json
"noOverlap": { "start": "startsOn", "end": "endsOn", "per": ["roomId"], "where": { "status": "booked" } }
```

Two rows with the same `per` values may not have spans `[start, end)` that overlap; one that ends the day the next
starts is fine. `start` and `end` are required fields of the same kind (dates, or numbers, or integers); `per` are the
fields that name the scope (a ref, a text, a value from a list; none: every row); `where` limits the rule to rows it
matches, so a cancelled booking frees its slot. The 409 names the start field. The rule is checked after the write in its
transaction, after taking a lock for the scope: two overlapping requests at once give one 201 and one 409, and an update
that moves a row into another row's span is refused with the row unchanged. Put `compare` on `end` after `start` too
(`book limits`): it is a separate rule and not implied.

## number

`"number": { "field": "code", "pattern": "CT-{YYYY}-{NNNN}", "resetYearly": true }`: the server writes `CT-2027-0042` into
`code` on create. The field is a required plain text field the spec declares; a client cannot send or change it, and the
UI shows it read-only. One run of `N` is the counter (its width is the zero padding, a longer number keeps all its digits);
`{YYYY}` and `{YY}` are the year (UTC). The counter is taken inside the create's transaction: no two rows share a number,
and a refused create gives its number back. With `resetYearly` the counter starts again at 1 each year, and then the
pattern must have a year. No gaps are promised after a delete.

## archive

`"archive": true` gives the resource `POST /:id/archive` and `POST /:id/restore` and an `archivedAt` column.
Archived rows are left out of the list; `?archived=true` lists only them and `?archived=all` both (any other value is 400).
An archived row is read-only: update, counters, transitions and actions answer 409 `This room is archived, so it can't be
changed. Restore it first`, and a child cannot be added to an archived parent. Archiving twice, or restoring a live row, is 409.
Archived rows still count for `unique`, `noOverlap` and `capacity` (restoring must always be possible); archive a booking
by moving it to a `cancelled` state and `where` it out instead when it should free its slot.

## "Mine": a field that holds the signed-in user

`{ "name": "assigneeId", "type": "string", "optional": true, "user": true }` (needs `auth`, and the field in `filters`):
`GET /tasks?assigneeId=me` lists the signed-in user's rows (401 when nobody is signed in). The UI offers a "Mine" choice.
The field is a plain text field a client sets; to pin it to the creator use `owner`.

## capacity: a limit from the parent

```json
"capacity": [
  { "per": "shiftId", "max": { "parent": "slots" }, "message": "This shift is full ({max} places)" },
  { "per": "shiftId", "sum": "hours", "max": { "parent": "maxHours" }, "message": "This shift is limited to {max} hours in total" }
]
```

For the rows with the same `per` value: leave `sum` and `each` out to **count** them, `sum` a number field to **add it up**
(409 when over `max`), or `each` to bound **each row's own value** (400 naming the field, as `Litres can be at most {max}
for this vehicle`). `max` is a number or `{ "parent": "<number field of the parent>" }`; `per` is then the ref to that
parent, and a parent with no limit set allows any. `where` limits which rows count. `message` may use `{max}` and `{total}`.
Limits are checked when a row is written, not when the parent's limit is lowered later.

Recipe, a child bounded by its parent: `Reading.litres` at most `Vehicle.tank` is `{ "per": "vehicleId", "each": "litres",
"max": { "parent": "tank" } }`; seats left on a trip is the count form; hours booked against a project's budget is `sum`.

## monotonic: a value that may not go down

```json
"monotonic": [ { "field": "odometer", "per": ["vehicleId"], "by": "readOn", "message": "The odometer cannot go below {previous}" } ]
```

Among the rows with the same `per` values, in the order of `by` (a date or number field; leave it out for the order the
rows were created in), `field` may not go down (`strict: true`: must go up). A new row, or an edit, has to fit between its
neighbours: a reading of 90 000 between 80 000 and 85 000 is refused and so is an edit that would pass the next reading.
The 400 names `field`; `{previous}` and `{next}` are the neighbour's value.

## Mistakes these keys prevent

- A rule written in a hook (`beforeCreate` that reads the other rows): racy and untested. Use the key.
- `noOverlap` with an optional start or end: refused; make them required.
- A `number` field with `unique`, `optional` or `readOnly`: remove them, the server owns the field.
- `archive: true` together with a transition called `archive`: rename the transition.
- Python: everything here is rendered except `user: true`, which needs `auth` (TypeScript only today).
