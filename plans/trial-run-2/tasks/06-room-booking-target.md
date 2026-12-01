# Wire the room booking target

Type: task
Status: open
Blocked by: 02, 03, 05, 10
Test first: no
Level: 2
Acceptance: npm run build --silent && node --test plans/trial-run-2/acceptance/story_6_room_booking_target.test.mjs
Touches: targets/booking/, trial/acceptance/06-booking.test.mjs, trial/accept-backend.mjs, targets/README.md

This ticket builds spec.md § Story 6. It is the first complex target, and it sets the pattern that
tickets 07 and 08 copy. `Test first: no`: its tests are the target's own acceptance file and workflow,
which `accept:backend` and `accept:ui` run (they need the network), not the unit Test command. The unit
requests test (ticket 03) holds `requests.md` to them as soon as `target.json` and `workflows/` exist.

Plan repair, after Attempt 1's Ask: the dates' format now lives in the spec (`format: "date"`, ticket 10), so the
generated tests sample real, ordered dates and the gate passes. Resume from Attempt 1's files: take the three date
format checks out of the custom file, and keep end after start, the status, the overlap and `cancel` there.

- `targets/booking/requests.md`: rewrite the existing draft (drop "No spec or workflow exists ... later
  phase") with the rules of spec.md § Interfaces (booking) and the common rules. Write it in the user's
  voice, as the other five, with every field, query parameter, path segment and status in the form the
  requests test needs.
- `trial/acceptance/06-booking.test.mjs` (new): written from `requests.md` alone, on the house style of
  `04-inventory.test.mjs`, starting with `startApp(APP_DIR, '/rooms')`. One `test` per rule:
  - room create and validation;
  - booking date validation;
  - overlap refused, and nothing stored;
  - back-to-back is not an overlap;
  - cancel, and the dates freed;
  - cancelling twice is 409;
  - the nested list, and 404s;
  - room delete refused while it has bookings;
  - a delete answers 204.
- `targets/booking/spec.json` (new): the reference spec. `Room` and `Booking` (ref `roomId`, restrict,
  `nestedList`), with `start` and `end` as strings with `format: "date"` (ticket 10), `status` a plain string
  with the default `active` (no `values`: requests.md says a status in the create body is ignored, and a list
  would make an unknown one a 400), `hooks: ["beforeCreate"]` on `Booking`, and `actions: [{ "name": "cancel" }]`.
- `targets/booking/custom/src/server/booking.custom.ts` (new), laid out as `targets/inventory/custom/`:
  - `end` after `start` (the format itself is the spec's `format: "date"`);
  - status forced to `active`;
  - overlap against the room's active bookings through `ctx.db`;
  - `cancel` writing `status` and refusing a cancelled booking.
- `targets/booking/target.json` (new):
  `{"spec": "targets/booking/spec.json", "acceptance": "trial/acceptance/06-booking.test.mjs"}`.
- `targets/booking/workflows/booking_overlaps.json` (new): request-based, built with the book's blocks and
  checked with `node trial/stepper.mjs validate --spec targets/booking/spec.json --name booking ...`.
  - In the UI: add a room and a booking, and cancel through the `cancel` action button.
  - Over HTTP: the overlapping booking answers 409, the back-to-back one 201, and after the cancel the
    freed dates book again.
  - Steps the contract leaves unambiguous only. Every description starts `UI:` or `API:`.
- `trial/accept-backend.mjs`: copy `targets/<t>/custom/` into the app folder before generating, whenever
  the spec it builds declares hooks or actions (spec.md § Decisions). Inventory stays as it is.
- `targets/README.md`: in the table, booking becomes wired ("Yes: phase 4 run 2"). Mention the `custom/`
  rule for `accept:backend`.

## Not in this ticket

- Orders and projects: tickets 07 and 08.
- The `format: "date"` and `values` field options: ticket 10. Overlap and end after start stay in the custom
  file (spec.md § Decisions).
- The driver's `RULE_WORKFLOWS` entry: already there (ticket 05).

## Done when

- The unit tests pass, the requests test with booking wired included.
- `node trial/accept-backend.mjs booking` prints `booking: <N> passed, 0 failed`, with N the number of
  tests in `06-booking.test.mjs`.
- `node trial/stepper.mjs validate --spec targets/booking/spec.json --name booking targets/booking/workflows/booking_overlaps.json`
  prints `1 valid, 0 invalid`.
- `node trial/accept-ui.mjs booking` prints `booking: 1 workflows passed, 0 failed` and every screenshot.
- Every booking rule in spec.md § Interfaces has a test in `06-booking.test.mjs` (the reviewer checks by
  reading).

```check
# The conductor runs this block before review.
$ npm run build --silent && node --test "dist/**/*.test.js"
prints # fail 0
$ npm run build --silent && node trial/accept-backend.mjs booking
prints passed, 0 failed
needs the network
$ npm run build --silent && node trial/stepper.mjs validate --spec targets/booking/spec.json --name booking targets/booking/workflows/booking_overlaps.json
prints 1 valid, 0 invalid
needs the stepper checkout on main 491814f or later and /home/claude/.stepper-venv
$ npm run build --silent && node trial/accept-ui.mjs booking
prints 1 workflows passed, 0 failed
needs the network, the stepper checkout, /home/claude/.stepper-venv and the browser at /opt/pw-browsers/chromium
```

## Reference

- spec.md § Story 6, § Interfaces (the three targets' requests: common and booking), § Decisions
  (cancelling a booking; `accept-backend.mjs` and `custom/`)
- `targets/inventory/` (spec.json, custom/, workflows/) and `trial/acceptance/04-inventory.test.mjs`
  (read-only patterns)
- Book chapters: `node trial/stepper.mjs book --spec targets/booking/spec.json --name booking site/booking rules`

## Answer

## Attempt note

Attempt 1, auto, started at 6d1a08229c087006bedaed9fb6cb70d1e17a0900. Stopped on a design question (below), not on
a bug.

Written, all inside `Touches:`:

- `targets/booking/requests.md` (rewritten in the user's voice from spec.md § Interfaces, every name in backticks),
  `trial/acceptance/06-booking.test.mjs` (10 tests, written from requests.md alone, `startApp(APP_DIR, '/rooms')`;
  the ticket's nine plus "a booking cannot be changed or deleted"), `targets/booking/spec.json`,
  `targets/booking/target.json`, `targets/booking/custom/src/server/booking.custom.ts` (date format and calendar
  check, end after start, status forced to `active`, overlap through `ctx.db` against the room's active bookings,
  `cancel` refusing a cancelled booking), `targets/booking/workflows/booking_overlaps.json` (24 steps, UI:/API:).
- `trial/accept-backend.mjs`: copies `targets/<t>/custom/` into the app before generating when target.json's spec
  declares hooks or actions. Inventory's (examples/http/inventory.spec.json) declares none.
- Not done yet: `targets/README.md`.

What runs, now:

- `node --test dist/phase4-requests.test.js dist/phase4-docs.test.js` (booking wired): 16/16 pass.
  `dist/phase4-driver.test.js dist/phase4-judge.test.js`: 52/52. Story 6's "holds the target" block: 3/3.
- `node trial/stepper.mjs validate --spec targets/booking/spec.json --name booking targets/booking/workflows/booking_overlaps.json`:
  `booking_overlaps: valid` / `1 valid, 0 invalid`, exit 0.
- `node trial/accept-backend.mjs inventory booking`: `inventory: 5 passed, 0 failed`; `booking: generation failed
  (exit 3)` / `GATE FAILED (generated tests)` / `booking: 0 passed, 10 failed`.

The blocker: `node dist/backend/build.js targets/booking/spec.json <app>` exits 3 at the gate's "generated tests". The
generated `test/app.test.ts` samples every string field as `` `<field>-${n}` ``, so its Booking create posts
`{ start: "start-1", end: "end-1", ... }`, which the custom `beforeCreate` rightly answers 400
(`start must be a date written YYYY-MM-DD`). 5 generated tests fail (Booking create, GET /:id, list, restrict
delete, nested list). Evidence, in scratch copies only:

- The app the build wrote before the gate stopped passes the acceptance file: `APP_DIR=<that app> node --test
  trial/acceptance/06-booking.test.mjs` gives `# tests 10, # pass 10, # fail 0`. So requests.md, the acceptance
  file and the custom file agree; only the gate stands in the way.
- With the three date checks taken out of the hook (overlap, status and cancel left in), the build passes the gate
  (`ok: 2 resources, strict tsc clean, generated tests passed`). It is exactly the date rule.
- Workaround tried: a hand-owned `test/app.test.ts` (the generated one with date samples, 237 lines) listed in
  `.codegen-keep`, both put in the app before generating. The build and `check-layout` then pass. But the file differs
  between a backend build and a `--ui` build (`GET /` is 404 vs 302 to `/ui/`), so one kept file cannot serve both
  accept-backend and accept-ui. With the `--ui` version, `node trial/stepper.mjs run --sandbox <app>
  targets/booking/workflows/booking_overlaps.json` gave `booking_overlaps: passed`, `1 passed, 0 failed`.

## Ask: architect

The reference booking app cannot pass the generator's gate, and neither could a seeded cell. Any custom hook that
checks a string's format (booking's `YYYY-MM-DD` dates, end after start) rejects the generated tests' sample values
(`start-1`, `end-1`), so `build.js` exits 3 before the app is usable. spec.md § Decisions ("New targets and the
generator") assumed custom files can carry date checks under the current generator. Ticket 08 will meet the same
thing: a `beforeUpdate` refusing a task `status` outside the three gets the generated PATCH's `status-<n>`.

What I checked: `src/backend/render-tests.ts` `sampleValue()` (strings are always `<field>-<n>`; only booleans with a
default are special-cased for custom resources); `src/backend/build.ts` (the "generated tests" gate always runs; no
flag skips it); `src/backend/regen.ts` / `layout.ts` (`.codegen-keep` lets a person own a generated file). Experiments
are in the Attempt note.

Options I see:

- A. Inside this ticket: ship `custom/.codegen-keep` and a hand-owned `custom/test/app.test.ts` with date samples. It
  needs one kept file that passes in both backend and `--ui` builds (or a way to pick one). The reference stops
  being the generator's own output in one file. The seeded arm still cannot do this (it writes `*.custom.ts` only),
  so seeded booking cells fail their gate on any honest date rule. Ticket 09's report would have to say so, and the
  measure on booking becomes "the generator cannot host this rule".
- B. A generator change, outside this ticket (`src/backend/render-tests.ts`): for a resource with a before* hook,
  the generated tests take sample rows from the custom file (for example an exported `sample(n)`), or drop the
  create-success tests the hook may refuse. It touches the golden hashes and the seeded prompt. spec.md § Scope puts
  "growing the generator to fit the new targets" out of scope, so this is a plan change: a new ticket that 06 (and 08)
  is blocked on.
- C. Weaken the rule: drop the date-format check from the reference so the gate passes (overlap still works on
  strings). Not acceptable as I read it: requests.md and spec.md § Interfaces make a non-date `start` a 400, and the
  acceptance file checks it.

I lean to B as a small new ticket ahead of 06 and 08 (a spec-level or custom-file sample hook in render-tests), since
A only fixes the reference and leaves the seeded arm measuring a generator limit, not the model. That is your call,
and possibly the user's, since § Scope rules it out today.
