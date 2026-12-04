---
id: validated-form
title: Bounded numbers, dates and fixed lists
use_when: the request gives limits (at least, up to, between, a day, an email, one of a set, never shared)
triggers: [at least, at most, more than, up to, between, positive, unique, never shared, one of, email, date, day, deadline, capacity, seats, weight]
keys: [min, max, unique, values, format, default, optional, immutable]
---
1. `book limits`, then `book field-types`.
2. For each noun in the request, choose a type: a day is `string` with `format: "date"`, an email `format: "email"`, a fixed set `values`, a count `integer`, an amount `number`.
3. Read each number's words literally: "at least one" is `integer`, `min: 1`; "no more than 40" is `max: 40`. "More than nothing" is never `min: 0` on a whole-number count.
4. "Each has its own" is `unique: true`; "set once, never changed" is `immutable: true`; a starting value is `default`, and "may be blank" is `optional`, never both.
5. `check_spec`: read `inclusive_zero_bound`, `unbounded_number`, `date_without_format`, `email_without_format`.
6. `build`.

**Pitfall:** `min` and `max` include the bound: `min: 0` accepts 0 (lint `inclusive_zero_bound`).
