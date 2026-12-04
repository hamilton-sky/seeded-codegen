# Fleet mileage log: requests

We are a bakery with 14 delivery vans. Drivers note fuel and the odometer on a paper card in each van, and once a
month someone types the cards into a spreadsheet. The numbers are full of typos and I can't trust the fuel figures. I
want an app for the log, and I want last year's spreadsheet in it.

A van has its plate (2 to 10 characters: capital letters, digits and dashes, like AB-123-CD; no two vans share one), its
make (1 to 60 characters), its fuel (diesel, petrol or electric) and the size of its tank in litres (20 to 200).
Electric vans have no tank, and every other van must have one. Each van shows its latest odometer reading (nothing
before the first), how many readings it has, and the litres and money of fuel it has taken in total. A van with
readings can't be removed.

A reading is a van, when it was taken (a date and time with its time zone, never in the future; the app answers times
in UTC), the odometer in whole kilometres (0 to 2,000,000), the litres put in if the driver filled up (more than zero,
and never more than the van's tank; an electric van takes none), what the fuel cost in euros if they filled up (0 to
1000, in whole cents), and who drove (2 to 80 characters).

The odometer only goes up: a reading can't be lower than any earlier reading for that van, or higher than any later
one. That holds when a reading is changed, too. A reading can be corrected or removed.

Last year's spreadsheet comes in as a CSV file: one row per reading, with the van given by its plate. Either every
row goes in or none does: if any row is wrong, nothing is imported and we're told which line (the header is line 1).
The same rules hold for imported readings as for typed ones, including between the rows of the file.

Nobody signs in: it's for me and the office manager.

I want to find readings by van, by driver, by a range of times and a range of odometer values, in time order, a page
at a time; and vans by fuel.

## The look

Build the screens with Material UI (MUI) on a dark, compact theme, with subtle motion.

## The judge uses

- Resources: vans at `/vans` (`plate`, `make`, `fuel` one of `diesel`, `petrol`, `electric`, `tankLitres` (left out or
  `null` for an electric van), `odometerKm`, `readingCount`, `litresTotal`, `costTotal`); readings at `/readings`
  (`vanId`, `readAt`, `odometerKm`, `litres` optional, `cost` optional, `driver`). Each has `id`, set by the server.
  Money is a JSON number of euros, like `61.5`.
- A van's `odometerKm` (`null` before its first reading), `readingCount`, `litresTotal` and `costTotal` are set by the
  server.
- `readAt` is a date-time with a zone, like `2026-03-02T07:45:00Z` or `2026-03-02T08:45:00+01:00`; the server answers
  it in UTC, ending in `Z`.
- Import: `POST /readings/import` with a `text/csv` body whose header line is `plate,readAt,odometerKm,litres,cost,driver`
  (an empty `litres` or `cost` means none). It answers 201 with `{"imported": <n>}`, or 400 with an `error` that names
  the bad line's number, and then imports nothing.
- Both collections have `GET`, `POST`, `GET /<path>/<id>`, `PATCH` and `DELETE`. `GET /vans/<id>/readings` lists a
  van's readings in time order (404 for an unknown van).
- Filters are query parameters: `/vans?fuel=`; `/readings?vanId=`, `driver`, `readAt.gte`, `readAt.lt`,
  `odometerKm.gte` and `odometerKm.lte`. `/readings` comes sorted by `readAt`, a page at a time as
  `{"items": [...], "total": <n>}`, with `limit` (50 when not given) and `offset`.
- Answers: 201 for a new row or an import, 200 for reads and changes, 204 with no body for a delete. 400 for bad input
  (a missing or wrong field, a plate not like AB-123-CD, a number or length out of range, a tank on an electric van or
  none on another, a time with no zone or in the future, an unknown van, any bad row in an import), 404 for an unknown
  id, 409 for a reading the rules refuse (an odometer out of order, more litres than the tank, litres for an electric
  van), and for a plate already taken or a van with readings. Every error is JSON with its message under `error`.
