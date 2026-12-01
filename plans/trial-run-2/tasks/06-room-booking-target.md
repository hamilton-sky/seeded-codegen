# Wire the room booking target

Type: task
Status: open
Blocked by: 02, 03, 05
Test first: no
Level: 2
Acceptance: npm run build --silent && node --test plans/trial-run-2/acceptance/story_6_room_booking_target.test.mjs
Touches: targets/booking/, trial/acceptance/06-booking.test.mjs, trial/accept-backend.mjs, targets/README.md

This ticket builds spec.md § Story 6. It is the first complex target, and it sets the pattern that
tickets 07 and 08 copy. `Test first: no`: its tests are the target's own acceptance file and workflow,
which `accept:backend` and `accept:ui` run (they need the network), not the unit Test command. The unit
requests test (ticket 03) holds `requests.md` to them as soon as `target.json` and `workflows/` exist.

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
  `nestedList`), with `start`, `end` and `status` as strings, `hooks: ["beforeCreate"]` on `Booking`, and
  `actions: [{ "name": "cancel" }]`.
- `targets/booking/custom/src/server/booking.custom.ts` (new), laid out as `targets/inventory/custom/`:
  - date format and order;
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
- A generator change to express dates, enums or overlap: out of scope; the custom file does it.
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
