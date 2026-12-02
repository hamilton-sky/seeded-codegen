# Add the spec's date and allowed-values options, then wire the room booking target

Type: task
Status: open
Blocked by: 02, 03, 04, 05
Test first: yes
Level: 3
Acceptance: npm run build --silent && node --test plans/trial-run-2/acceptance/story_6_room_booking_target.test.mjs
Touches: targets/booking/, trial/acceptance/06-booking.test.mjs, trial/accept-backend.mjs, targets/README.md, src/http/spec.ts, src/http/spec.test.ts, src/backend/render-zod.ts, src/backend/render-data.test.ts, src/backend/render-tests.ts, src/backend/render-tests.test.ts, src/web/render-pages.ts, src/web/pages.test.ts, src/web/samples.ts, src/web/render-stepper.ts, src/web/stepper-site/base_page.py, src/web/stepper-site.test.ts, src/web/render.test.ts, web-runtime/web/config.ts, web-runtime/web/form-page.tsx, src/render-golden.test.json, trial/phase4/run-seeded.mjs, src/phase4-seeded.test.ts, src/fixtures/field-options.spec.json, docs/adapter-manifest.md, src/phase4-plain.test.ts

This ticket builds, in this order:

1. spec.md § Interfaces, "The spec's field options", and § Decisions, "New targets and the generator":
   the house spec's `format: "date"` and `values`. It is the one generator change run 2 allows.
2. spec.md § Story 6: the room booking target, on top of part 1. It is the first complex target, and it
   sets the pattern that tickets 07 and 08 copy.

Plan repair 2: the first repair put part 1 in a separate ticket that this one was blocked on
(`10-date-and-allowed-values-in-the-spec.md`, now parked). The flow restarts a stopped ticket after a
repair without checking `Blocked by`, so that work is folded in here. Do part 1 first, with its
failing-test commit, then part 2 on top of it.

Level 3, the higher of the two parts: a spec is model output, and part 1 turns these options into zod
code and UI controls in the app. `Test first: yes` covers part 1, whose unit tests live in `src/`. Part 2's
tests are the target's own acceptance file and workflow. `accept:backend` and `accept:ui` run them, and
they need the network, so the unit Test command does not. Attempt 1 already wrote them (f693db6). The unit
requests test (ticket 03) holds `requests.md` to them as soon as `target.json` and `workflows/` exist.

Why part 1 exists: `build.js`'s gate runs the generated tests, and they sample every string field as
`<field>-<n>`. A custom `before*` hook that refuses a non-date `start` (booking) or a task `status` outside
`todo`/`doing`/`done` (projects) then makes the reference app fail its own gate (exit 3). A seeded cell
would fail it in the same way. With the two options below, the spec states those rules. The generated
code enforces them, and the generated samples obey them. See this ticket's Attempt note and Ask.

## Part 1: the spec's date and allowed-values options

**The spec language** (`src/http/spec.ts`)

- `Field.format` becomes `"email" | "date"`. Add `values?: string[]`. Give each a doc comment, so
  `specTypes()` shows the model what they mean:
  - `date`: a calendar date written `YYYY-MM-DD`;
  - `values`: the field takes only one of these strings.
- `validateHouseSpec` checks the options. It names the resource and field, and never crashes on a wrong
  shape:
  - `format` is `email` or `date`;
  - `values` only on a string field, never together with `format`, with 1 to 50 distinct non-blank
    strings;
  - a `default` must be one of the `values`, and must be a date for `format: "date"`;
  - a `unique` field with `values` needs at least two of them.
- `API_SPEC_JSON_SCHEMA` does not change, so `src/render-golden.test.ts`'s `schema` hash stays.
  `validateApiSpec` ignores `values`, as it ignores `hooks` and `checks`.

**The backend** (house stack)

- `src/backend/render-zod.ts`:
  - `format: "date"` adds the `YYYY-MM-DD` pattern and a calendar check (`2031-02-30` is refused), with the
    message `<field> must be a date written YYYY-MM-DD`;
  - `values` adds a check with the message `<field> must be one of <a>, <b>, <c>`.

  Both answer 400 through the existing zod path. Test both in `render-data.test.ts`.
- `src/backend/render-tests.ts` `sampleValue()` / `holdsTwo()`:
  - Date field `i` (counted among the resource's date fields, in declaration order) of row `n` is
    2030-01-01 plus `n × K + i` days, where `K` is the number of date fields on the resource. This puts a
    row's dates in declaration order, and keeps two rows' date ranges apart. The reference hooks keep
    "end after start" and "no overlap" (spec.md § Decisions), so a single fixed date per row would still
    be refused. It is computed in UTC.
  - A `values` field takes its `default` when it has one, and its first value otherwise. A unique one
    cycles through the values.
  - Add one generated test for each rule: a field that is not a date is 400, and a value outside the
    list is 400.

  Cover the samples and the new tests in `render-tests.test.ts`.
- The v2 generator (`src/http/generate.ts`, `src/http/build.ts`) does not change. Its schema never offers
  these options.

**The UI and the stepper site**

- `src/web/render-pages.ts` `kind()`: a `date` field gets the kind `date`, and a `values` field gets
  `select`, with the values passed as `options`.
- `web-runtime/web/config.ts`: `FieldKind` gains `date` and `select`, and `FieldConfig` gains
  `options?: string[]`.
- `web-runtime/web/form-page.tsx`:
  - `date` renders a `TextField` with `type="date"`;
  - `select` renders a native `SelectField` of the options, whose text and value are both the option
    string, with the `Choose…` first option as for a ref.
- `src/web/samples.ts` `sampleValue()` (the bodies in `ui-pages.json`, which `trial/screenshots.py` POSTs)
  follows the same rules as the generated tests, so the sample rows pass the reference hooks. The rules
  are ordered dates (row `n` given), and the default or first value.
- `src/web/render-stepper.ts` `editValue()`: never pick a `date` or `values` field as the text field to
  edit. A next sample string would not be valid there.
- `src/web/stepper-site/base_page.py` `set_value()`: a `select` field is chosen with `_choose()` (no
  wait), as a ref is. Anything else is filled as today. Playwright's `fill` sets a date input with
  `YYYY-MM-DD`.
- `src/render-golden.test.json`: in each of the five specs, only the hashes of the copies of
  `web-runtime/web/config.ts`, `web-runtime/web/form-page.tsx` and `src/web/stepper-site/base_page.py`
  move. They are copied verbatim into every app. No per-resource file moves, because none of the five
  example specs uses the options. Ticket 01 did the same for `resource_actions.py`.

**The seeded arm** (`trial/phase4/run-seeded.mjs`)

- `specSchema()`'s copy gives the field object `format: { enum: ["email", "date"] }` and
  `values: { type: "array", minItems: 1, maxItems: 50, items: { type: "string" } }`.
  `API_SPEC_JSON_SCHEMA` itself is unchanged.
- `src/phase4-seeded.test.ts`:
  - update "the spec schema is API_SPEC_JSON_SCHEMA whose resources also allow hooks and actions" for the
    field options;
  - assert that the spec prompt shows `values?:` and `"date"`.

**Docs and fixture**

- `docs/adapter-manifest.md`: one row each for `format: "date"` and `values`, in the map's columns.
- `src/fixtures/field-options.spec.json` (new): one resource with:
  - two `format: "date"` fields;
  - one `values` field without a default, and one with a default;
  - create, list, get, update and delete.

  Put it in the code commit, not the failing-test commit (learnings.md, 02).

## Part 2: the room booking target

Resume from Attempt 1's files, committed in f693db6: `requests.md`, `06-booking.test.mjs` (10 tests),
`spec.json`, `target.json`, `booking.custom.ts`, `booking_overlaps.json` and `accept-backend.mjs`'s
`custom/` copy. Attempt 1 showed that all of them agree, and that only the gate stood in the way (Attempt
note). What is left:

- give `start` and `end` in `spec.json` `format: "date"`;
- take the three date format checks (`isDate()` and the two calls to it) out of the custom file, and keep
  end after start, the status, the overlap and `cancel` there. Its header comment and the `beforeCreate`
  doc comment stop claiming the date format;
- `targets/README.md`;
- then run every check below, and fix what they find within `Touches:`.

The full list for the target, as the files must end up:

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
  `nestedList`), with `start` and `end` as strings with `format: "date"` (part 1), `status` a plain string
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

- Orders and projects: tickets 07 and 08. Ticket 08 uses `values` for a task's status.
- A rule across fields or rows (end after start, overlap, allowed moves, stock, closing): these stay in
  custom files (spec.md § Decisions).
- `trial/phase4/UI-CONTRACT.md`. No judge workflow sets a `values` field in the UI (ticket 08 keeps task
  status on HTTP), and `fill` sets a date input and a text input alike.
- The v2 generator, and `API_SPEC_JSON_SCHEMA`.
- The driver's `RULE_WORKFLOWS` entry: already there (ticket 05).
- A hand-owned `custom/test/app.test.ts` with `.codegen-keep` (the Ask's option A): not chosen (spec.md
  § Decisions).

## Done when

Part 1:

- The unit tests pass. This includes:
  - the new spec, zod, generated-test, samples, pages, stepper-site and seeded-schema cases;
  - `render-golden.test.js`, with only the hashes named above moved and `schema` unchanged.
- `node dist/backend/build.js src/fixtures/field-options.spec.json out/check-06 --ui fieldopts --force`
  prints `generated tests passed`.
- That app's own smoke workflow passes on the new stepper main. It creates a row through the date inputs
  and the select, and edits it.
- `git diff` of `src/render-golden.test.json` shows only the three copied files' hashes, in each of the
  five specs (the reviewer checks).

Part 2:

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
$ npm run build --silent && node --test dist/http/spec.test.js dist/backend/render-data.test.js dist/backend/render-tests.test.js dist/web/pages.test.js dist/web/stepper-site.test.js dist/phase4-seeded.test.js dist/render-golden.test.js
prints # fail 0
$ npm run build --silent && node dist/backend/build.js src/fixtures/field-options.spec.json out/check-06 --ui fieldopts --force
prints generated tests passed
needs the network
$ npm run build --silent && node trial/stepper.mjs run out/check-06 out/check-06/stepper-site/stepper/sites/fieldopts/workflows/fieldopts_smoke.json
prints 1 passed, 0 failed
needs the network, the stepper checkout on main 491814f or later, /home/claude/.stepper-venv and the browser at /opt/pw-browsers/chromium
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

- spec.md § Story 6, § Interfaces ("The spec's field options"; the three targets' requests: common,
  booking and projects), § Decisions ("New targets and the generator"; cancelling a booking;
  `accept-backend.mjs` and `custom/`)
- This ticket's Attempt note and Ask (the gate failure, and the experiments behind it)
- How `format: "email"` runs through every layer today: `src/backend/render-zod.ts`,
  `src/backend/render-tests.ts`, `src/web/samples.ts`, `src/web/render-pages.ts`, `src/web/render-stepper.ts`
- How `checks` were added as house-only options with an unchanged `API_SPEC_JSON_SCHEMA`: ticket 04
- `targets/inventory/` (spec.json, custom/, workflows/) and `trial/acceptance/04-inventory.test.mjs`
  (read-only patterns)
- Book chapters: `node trial/stepper.mjs book --spec targets/booking/spec.json --name booking site/booking rules`
- Outside facts:
  - Playwright's input guide fills a date input with `fill('2020-02-02')`
    (https://docs.w3cub.com/playwright/input, a mirror of playwright.dev/docs/input);
  - a date input's value is always written `yyyy-mm-dd`, whatever the locale shows
    (https://developer.mozilla.org/docs/Web/HTML/Element/input/date).

## Answer

Work started at 6d1a08229c087006bedaed9fb6cb70d1e17a0900 (attempt 2 claimed at bc6fcec). Commits: 7507ab4 reverts
f693db6's production files and its acceptance file to 6d1a082; 8183944 `test(trial-run-2): 06 failing test` (test files
only); 180f8c4 part 1's code; the last commit part 2 and this Answer.

**Built**

Part 1, the field options:

- `src/http/spec.ts`: `Field.format?: "email" | "date"` and `values?: string[]`, with the doc comments of spec.md
  § Interfaces (inside the section `specTypes()` shows). `isDateString()` (exported, outside that section).
  `validateHouseSpec` adds `fieldOptionErrors()`. It reports:
  - a format that is not email or date;
  - values on a non-string field, or together with `format`;
  - values that are not an array of 1 to 50;
  - each non-string, blank or repeated entry, as `values[i]`;
  - a default outside the values;
  - a date field's default that is not `YYYY-MM-DD`;
  - a unique field with one value.

  Every message names `<Resource>.<field>`. Any shape is a message, never a crash, and a format on a non-string field
  stays validateApiSpec's one message. `API_SPEC_JSON_SCHEMA` and `validateApiSpec` are untouched.
- `src/backend/render-zod.ts`: `format: "date"` adds one `.refine` holding the pattern and the calendar check
  (`DATE_CHECK`, message `<field> must be a date written YYYY-MM-DD`). `values` adds
  `.refine((v) => [...].includes(v), ...)` with `<field> must be one of a, b, c`. Both live in `fields`, so create,
  replace and update use them, and the type stays `string`.
- `src/backend/render-tests.ts`:
  - samples: date field `i` of row `n` is `new Date(Date.UTC(2030, 0, 1 + n * K + i)).toISOString().slice(0, 10)`;
    a values field takes its default, else its first value; a unique one is `[...][n % len]`;
  - `holdsTwo()`: a values field holds two when it has two values;
  - new generated tests: `<T>: a|an <f> that is not a date is 400` (`"not-a-date"` and `"2031-02-30"`) and
    `<T>: a|an <f> outside its values is 400`.
- `src/web/samples.ts`: `sampleValue(f, n, r)` now takes the resource and follows the same date and values rules.
- `src/web/render-pages.ts`: `kind()` gives `select` for values and `date` for a date; a values field's page config
  gets `options: [...]`.
- `src/web/render-stepper.ts`: `editValue()` never picks a date or values field.
- `src/web/stepper-site/base_page.py`: `set_value()` uses `_choose(field.locator, str(value))` (no wait) for
  `select`. The kind comment is updated.
- `web-runtime/web/config.ts`: `FieldKind` gains `date` and `select`; `FieldConfig.options?: string[]`.
- `web-runtime/web/form-page.tsx`: a native `SelectField` of the options after `Choose…`, and `type="date"` for a
  date.
- `trial/phase4/run-seeded.mjs` `specSchema()`: the copy's field object gets `format: { enum: ["email", "date"] }` and
  `values: { type: "array", minItems: 1, maxItems: 50, items: { type: "string" } }`.
- `src/render-golden.test.json`: 15 hashes, the three copied files in each of the five specs.
- `docs/adapter-manifest.md`: one map row each.
- `src/fixtures/field-options.spec.json` (new, code commit): Event with `name`, two date fields, `kind` (values, no
  default) and `level` (values, default `medium`), create/list/get/update/delete.
- Tests: `src/http/spec.test.ts` (10 new), `src/backend/render-data.test.ts` (3 new; the generated predicates are run
  with `new Function`), `src/backend/render-tests.test.ts` (4 new; the generated `input<T>()` literal is run),
  `src/web/pages.test.ts` (4 new), `src/web/stepper-site.test.ts` (3 new), `src/phase4-seeded.test.ts` (the schema test
  updated for the field options, and the prompt test asserts `values?: string[]`, `format?: "email" | "date"` and
  `YYYY-MM-DD`).

Part 2, the booking target, resumed from f693db6:

- `targets/booking/spec.json`: `start` and `end` get `format: "date"`. Everything else is as attempt 1 wrote it.
- `targets/booking/custom/src/server/booking.custom.ts`: `isDate()` and its two calls are removed. The header and the
  `beforeCreate` comments now leave the date format to the spec. End after start, status forced `active`, overlap and
  `cancel` stay.
- `targets/README.md`: booking is "Yes: phase 4 run 2" in the table. The paragraph under the table now names booking's
  spec, `custom/` and acceptance file. "How to run them" states the `custom/` rule for `accept:backend`.
- Unchanged from f693db6: `requests.md`, `target.json`, `workflows/booking_overlaps.json`,
  `trial/accept-backend.mjs`. `trial/acceptance/06-booking.test.mjs` is as attempt 1 wrote it, plus one more refused
  date, `2031-02-30`.

**Proof** (all run after the last code edit; stepper checkout at 44b0d51, its status still only `?? stepper/sites/db/`)

Part 1:

- Unit tests: `npm run build --silent && node --test dist/http/spec.test.js dist/backend/render-data.test.js
  dist/backend/render-tests.test.js dist/web/pages.test.js dist/web/stepper-site.test.js dist/phase4-seeded.test.js
  dist/render-golden.test.js` gave `# tests 202`, `# pass 202`, `# fail 0`.
  - Also `dist/backend/*.test.js dist/web/*.test.js dist/http/*.test.js`: 332/332.
  - At 8183944 (the test commit, after `rm -rf dist`) the build passed and exactly the new cases failed: 20 of 166 in
    the five unit files, and 2 of 24 in the seeded file (the schema test and the prompt test).
  - The whole Test command: left to the conductor's gate.
- `render-golden.test.js`: 12/12. Before the update exactly 15 paths moved: `src/web/runtime/config.ts`,
  `src/web/runtime/form-page.tsx` and `stepper-site/poms/<stem>/pages/base_page.py` × 5. `git diff
  src/render-golden.test.json` shows 15 lines out and 15 in, exactly those paths. `schema` is unchanged.
- `node dist/backend/build.js src/fixtures/field-options.spec.json out/check-06 --ui fieldopts --force` printed `ok: 1
  resources, UI "fieldopts" built, strict tsc clean (server and web), generated tests passed`, exit 0. The generated
  `test/app.test.ts` holds `Event: a start that is not a date is 400`, `an end ...`, `a kind outside its values ...` and
  `a level outside its values ...`.
- `node trial/stepper.mjs run out/check-06 .../fieldopts_smoke.json` printed `fieldopts_smoke: passed` and `1 passed,
  0 failed`. Its `fieldopts_create` fills `start` 2030-01-03 and `end` 2030-01-04 into the date inputs, chooses `kind`
  `talk` and `level` `medium` in the selects, and the `fieldopts_edit` step changes `name` to `Name 2`.

Part 2:

- `node --test dist/phase4-requests.test.js dist/phase4-docs.test.js` (booking wired): 16/16.
  `dist/phase4-driver.test.js dist/phase4-judge.test.js dist/phase4-plain.test.js`: 90/90.
- `node trial/accept-backend.mjs booking` printed `booking: 10 passed, 0 failed` and `10 passed, 0 failed`.
  `06-booking.test.mjs` has 10 `test(`. `inventory` (no `custom/` copy) still gives `inventory: 5 passed, 0 failed`.
- `node trial/stepper.mjs validate --spec targets/booking/spec.json --name booking
  targets/booking/workflows/booking_overlaps.json` printed `booking_overlaps: valid` and `1 valid, 0 invalid`, exit 0.
- `node trial/accept-ui.mjs booking` printed `booking_overlaps: passed`, `booking: 1 workflows passed, 0 failed, 18
  screenshots`, exit 0. That is every page in both themes: rooms list/new/new-invalid/detail/delete and bookings
  list/new/new-invalid/detail.
- Extra: `node --test plans/trial-run-2/acceptance/story_6_room_booking_target.test.mjs` gave `# tests 16`, `# pass 16`,
  `# fail 0`.

**Decisions**

- One `.refine` holds both the pattern and the calendar check, rather than a `.regex` and a `.refine`. Both would fail
  on `tomorrow` with the same message. The predicate reads the date back through `new Date(Date.parse(v) || 0)`:
  `Date.parse` of a date not on the calendar is NaN or another day, and `|| 0` keeps `toISOString()` from throwing,
  which would be a 500.
- The date check in the generated code is `Date.parse` of the ES date-only form. That form is UTC in every engine, so
  the browser's zod check and the server agree.
- The new generated tests use "a"/"an" by the field's first letter (`an end`), as the ref test already does. The
  test-commit expectation `a end` was corrected in the code commit.
- A unique values sample is `[...][n % len]`. Row 1 takes the second value, and two consecutive rows always differ.
- The UI samples (`ui-pages.json`, smoke workflow) use the default or first value even for a unique values field, as
  the ticket says. Each makes one row per resource.
- The acceptance file also refuses `2031-02-30`. requests.md says the dates are dates, and attempt 1's file had no
  check that a date is on the calendar.
- `validateHouseSpec` checks a date default against the calendar too (`2031-02-30` is refused), with the same
  `isDateString` the spec module exports.

**Shortcuts taken**

- The generated tests' date sample starts at 2030-01-01 and moves 1 day per date field per row. A hook that refuses
  dates in the past stays fine until 2030. Past that, a "not in the past" rule would fail the gate. The fix then is a
  start date computed from today.
- The values check is a `.refine(... .includes(v))`, not `z.enum`, so the zod type stays `string` and custom files
  compare plain strings. The cost is that the UI's TypeScript does not narrow the field. It is worth `z.enum` only if a
  custom file ever needs the union type.
- `isDateString` exists only for the default check. render-zod writes its own copy of the predicate, because the
  generated app does not import the generator.

**For later tickets**

- 07 and 08 copy booking's pattern:
  - a `custom/` folder;
  - `target.json` pointing at `targets/<t>/spec.json`;
  - `accept-backend.mjs` copies `custom/` because that spec declares hooks or actions.
- 08: a task's `status` can be `values: ["todo", "doing", "done"]` with `default: "todo"`. The generated tests then
  sample `todo` (the default) and generate `a status outside its values is 400`, and zod answers
  `status must be one of todo, doing, done`.
  - A `beforeUpdate` that allows only some moves will see the generated PATCH tests send the row's own values. Those
    only touch unique and immutable fields, so a `status` that is neither unique nor immutable is not sent there.
  - The stepper site chooses a select with `_choose`, but judge workflows keep status on HTTP (Not in this ticket).
- 10 (parked): its whole scope is built here.
- 09: once booking is wired, run 1's `report.mjs --check` (without `--compare`) reports the booking cells missing, as
  spec.md § Decisions expects.

Extra file: src/phase4-plain.test.ts - booking is now a wired target, so the plain runner's unknown-target case moved from booking to realworld (commit 992ace9, a test-only change made while repairing the plan).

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

## Review findings (round 1, footprint check)

the build changed paths outside the ticket's `Touches:` line (targets/booking/ trial/acceptance/06-booking.test.mjs trial/accept-backend.mjs targets/README.md src/http/spec.ts src/http/spec.test.ts src/backend/render-zod.ts src/backend/render-data.test.ts src/backend/render-tests.ts src/backend/render-tests.test.ts src/web/render-pages.ts src/web/pages.test.ts src/web/samples.ts src/web/render-stepper.ts src/web/stepper-site/base_page.py src/web/stepper-site.test.ts src/web/render.test.ts web-runtime/web/config.ts web-runtime/web/form-page.tsx src/render-golden.test.json trial/phase4/run-seeded.mjs src/phase4-seeded.test.ts src/fixtures/field-options.spec.json docs/adapter-manifest.md): src/phase4-plain.test.ts. tickets run side by side because their Touches do not overlap, so change only what Touches names. if the ticket cannot be done inside it, say so in the Answer and stop: the plan has to change, not the footprint. one file the ticket truly needs (a test that pins the old behaviour, a generator) may be named in the Answer as `Extra file: <path> - <why>`, when it is the only one

## Review findings (round 2, footprint check)

the build changed paths outside the ticket's `Touches:` line (targets/booking/ trial/acceptance/06-booking.test.mjs trial/accept-backend.mjs targets/README.md src/http/spec.ts src/http/spec.test.ts src/backend/render-zod.ts src/backend/render-data.test.ts src/backend/render-tests.ts src/backend/render-tests.test.ts src/web/render-pages.ts src/web/pages.test.ts src/web/samples.ts src/web/render-stepper.ts src/web/stepper-site/base_page.py src/web/stepper-site.test.ts src/web/render.test.ts web-runtime/web/config.ts web-runtime/web/form-page.tsx src/render-golden.test.json trial/phase4/run-seeded.mjs src/phase4-seeded.test.ts src/fixtures/field-options.spec.json docs/adapter-manifest.md): src/phase4-plain.test.ts. tickets run side by side because their Touches do not overlap, so change only what Touches names. if the ticket cannot be done inside it, say so in the Answer and stop: the plan has to change, not the footprint. one file the ticket truly needs (a test that pins the old behaviour, a generator) may be named in the Answer as `Extra file: <path> - <why>`, when it is the only one

## Review findings (round 1, single review)

SPEC
- Part 1, the unit tests pass (new spec, zod, generated-test, samples, pages, stepper-site and seeded-schema cases; `render-golden` with only the named hashes moved and `schema` unchanged): MET (conductor). Check-block commands 1 and 2.
- Part 1, `node dist/backend/build.js src/fixtures/field-options.spec.json out/check-06 --ui fieldopts --force` prints `generated tests passed`: MET (conductor).
- Part 1, that app's smoke workflow passes on the new stepper main, creating a row through the date inputs and the select and then editing it: MET (conductor). I also read /home/claude/seeded-codegen/out/check-06/stepper-site/stepper/sites/fieldopts/workflows/fieldopts_smoke.json. `fieldopts_create` sets `start`/`end` to `2030-01-03`/`2030-01-04` and `kind`/`level` to `talk`/`medium`, and `fieldopts_edit` changes `name`.
- Part 1, the `git diff` of `src/render-golden.test.json` shows only the three copied files' hashes in each of the five specs: MET. I walked both JSON trees. The only changed keys are `web/src/web/runtime/config.ts`, `web/src/web/runtime/form-page.tsx` and `web/stepper-site/poms/<spec>/pages/base_page.py`, for each of blog, books, contacts, inventory and todos. `schema` and all other entries are unchanged.
- Part 2, the unit tests pass, with the requests test and booking wired: MET (conductor).
- Part 2, `node trial/accept-backend.mjs booking` prints `booking: <N> passed, 0 failed`: MET (conductor). N is 10 tests in `06-booking.test.mjs`.
- Part 2, `node trial/stepper.mjs validate ... booking_overlaps.json` prints `1 valid, 0 invalid`: MET (conductor).
- Part 2, `node trial/accept-ui.mjs booking` prints `booking: 1 workflows passed, 0 failed`: MET (conductor).
- Every booking rule in spec.md § Interfaces has a test in `06-booking.test.mjs`: MET, checked by reading. Each rule maps to a test:
  - room `name` required, and add, list, look up and delete;
  - delete refused while the room has any booking, active or cancelled (409);
  - unknown `roomId` is 400;
  - missing, malformed or non-calendar `start`/`end` is 400;
  - `end` on or before `start` is 400;
  - `status` forced to `active`;
  - overlap is 409 and nothing is stored;
  - back-to-back is allowed;
  - the three GETs, and 404 for an unknown room;
  - cancel answers `cancelled`, a second cancel is 409, and the freed dates book again;
  - a booking cannot be changed or deleted;
  - common rules: `error` body, 201, 200, 204 with no body, 404.
- scope: OK. Every code file is in the repaired `Touches:`. `plans/trial-run-2/{learnings,map}.md` are flow bookkeeping. `src/phase4-plain.test.ts` is the conductor's 992ace9 and is now in Touches. The f693db6 build was undone by its revert 7507ab4. The plan files come from the conductor's plan-repair commits. `$END` is 89e78c5, which is HEAD, so no later commits were left out.
- test first: OK. 8183944 adds the spec, zod, generated-test, pages, stepper-site and seeded-schema tests ahead of the code in 180f8c4. They check real behaviour: for example, the generated zod `.refine` predicates are pulled out and run against valid and invalid dates. They cannot pass without the production change, and the conductor saw them fail.

QUALITY
1. major /home/claude/seeded-codegen/targets/booking/custom/src/server/booking.custom.ts: a client can double-book a room by racing two requests.
   - The overlap rule is checked, then written, in two separate steps. `beforeCreate` runs a SELECT for a clashing active booking and returns. The generated router (/home/claude/seeded-codegen/src/backend/render-express.ts, around line 74) then runs the INSERT as a separate statement.
   - There is no transaction around the two. /home/claude/seeded-codegen/backend-runtime/optional/hooks.ts says so outright: "There is no transaction".
   - The app is async Express on PGlite, so two concurrent `POST /bookings` for the same room and overlapping dates can interleave as select A, select B, insert A, insert B. Both answer 201 and the room is booked twice for the same days, which breaks requests.md's "A room can't be booked twice for the same time".
   - This is from reading the code. I did not start the app to demonstrate it, because that is outside my allowed commands.
   - By contrast, `cancel` is race-safe: its conditional `UPDATE ... WHERE status = 'active'` makes a second concurrent cancel a 409.
   - The fix is outside this ticket's Touches. Either the router runs `beforeCreate` and the insert in one `db.transaction` and passes the transaction as `ctx.db` (PGlite serializes a transaction), or the database gets an exclusion constraint. Both are generator or contract changes, so this needs a plan decision by the architect: make the fix, or record it as a known limit of the reference and of every seeded booking cell in the plan's Risks and follow-ups. Ticket 07's `place`/stock rule will hit the same limit.
2. minor /home/claude/seeded-codegen/src/http/spec.ts (`fieldOptionErrors`): `values` entries with leading, trailing or repeated inner whitespace (`" talk"`, `"a  b"`) pass validation. The UI renders them as `<option>` text, which the DOM collapses, and the stepper site's `_choose` matches `x.text.trim() === option_text`. So such a value can never be chosen in the UI. Fix: refuse a value whose whitespace-collapsed, trimmed form differs from itself.

Inputs probed as a hostile caller (level 3), none exploitable except finding 1:
- Spec `values` and `format` strings (model output) flowing into generated TS, TSX, tests and Python: every one goes through `JSON.stringify` (`q()`, `_js_str`), so none can inject code.
- Wrong shapes reaching `validateHouseSpec`: `build.ts` `shapeErrors` runs first, and the new checks only report errors, never crash.
- Generated sample dates and cycled unique values: they stay valid for the number of rows the generated tests create.
- An empty optional select or date: `formBody` omits it.
- The `POST /bookings` body, including a client `status`: overwritten by the hook.
- The `cancel` route: checked above, race-safe.
- The `accept-backend.mjs` target-name argument feeding `cpSync`: limited to the directories listed under `targets/`.

Notes:
- I did not read `## Answer`. I did read the ticket's "Attempt note", "Ask: architect" and both "Review findings" sections, which follow the Answer in the file. I took them only by line range, skipping the Answer.
- The ticket was repaired three times inside the range, so I reviewed against its current pre-Answer text (Level 3, Test first: yes) rather than the base-commit version.
- I created no files.

REVIEW: FAIL
