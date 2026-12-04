# Lab sample tracking: requests

We are a contract testing lab: blood and tissue for clinics, water and soil for councils. Auditors ask us where a
sample has been and who touched it, and our paper logbook makes that a day's work. I want an app for the sample
register.

Every sample gets our number when it comes in, like S-2027-00042: S, the year it came in, and a five-digit number that
counts up through the year. Nobody chooses or changes it. A sample has its kind (blood, tissue, water or soil), when it
was collected (a date and time with its time zone, not in the future; the app answers times in UTC), where it is
stored (a freezer or shelf name, 1 to 60 characters), its storage temperature in degrees Celsius, and notes if we have
any (up to 4000 characters). Samples must be kept below 8 degrees: 8 or more is refused, and nothing is colder than -90.
Each sample shows how many times it has been handled.

Every time someone handles a sample we write it down: which sample, who (2 to 80 characters), when (a date and time
with its zone, not in the future, and not before the sample was collected), what they did (received it, moved it,
split it into aliquots, analysed it, or disposed of it) and a note if they like (up to 500 characters). The log is
the audit trail: an entry is never changed or removed. A sample lists its log in the order things happened.

A sample is received, then goes into analysis, then is reported. A received or reported sample can be disposed of,
but never one that is in analysis. Nothing happens to a disposed sample. Once a sample is reported or disposed we
archive it: archived samples drop out of the register's lists unless we ask for them, nothing about them changes,
they take no new log entries and no moves, until we restore them. A sample is never deleted.

Nobody signs in: the app runs on the lab's own network.

I want to search samples by our number, their storage place or the notes, and find them by kind, status and a range of
collection times, the most recently collected first, a page at a time. Log entries I want to find by who did them.

## The look

Build the screens with panel-frame-ui on a dark, compact theme, with no motion.

## The judge uses

- Resources: samples at `/samples` (`number`, `kind` one of `blood`, `tissue`, `water`, `soil`, `collectedAt`,
  `location`, `temperature`, `notes` optional, `status`, `archivedAt`, `handlingCount`); log entries at `/handlings`
  (`sampleId`, `handledBy`, `handledAt`, `step` one of `received`, `moved`, `aliquoted`, `analysed`, `disposed`,
  `note` optional). Each has `id`, set by the server.
- `collectedAt` and `handledAt` are date-times with a zone, like `2026-11-30T14:05:00Z` or `2026-11-30T15:05:00+01:00`;
  the server answers them in UTC, ending in `Z`. `number`, `status`, `archivedAt` (`null` unless archived) and
  `handlingCount` are set by the server; a value sent for them is ignored.
- A sample's `status` is one of `received`, `in-analysis`, `reported`, `disposed`.
- Moves are `POST /samples/<id>/<move>`, with no body, answering the sample: `/start`, `/report`, `/dispose`,
  `/archive` and `/restore`.
- Samples have `GET`, `POST`, `GET /samples/<id>` and `PATCH`; log entries `GET`, `POST` and `GET /handlings/<id>`,
  and nothing that changes or removes one. `GET /samples/<id>/handlings` lists a sample's log, oldest first (404 for
  an unknown sample).
- `/samples` takes `q` (a word from the number, storage place or notes, any case) and filters as query parameters:
  `kind`, `status`, `collectedAt.gte` and `collectedAt.lt`; archived samples are left out unless `archived=include`.
  It comes newest `collectedAt` first, a page at a time as `{"items": [...], "total": <n>}`, with `limit` (25 when not
  given) and `offset`. `/handlings?handledBy=` finds log entries by who.
- Answers: 201 for a new row, 200 for reads, changes and moves. 400 for bad input (a missing or wrong field, a length
  or temperature out of range, a time with no zone or in the future, an unknown sample), 404 for an unknown id, 409 for
  a move, change or log entry the rules refuse (a move from the wrong status, anything on an archived sample, a log
  entry from before the sample was collected). Every error is JSON with its message under `error`.
