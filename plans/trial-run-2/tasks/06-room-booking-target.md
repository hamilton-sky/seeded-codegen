# Add the spec's date and allowed-values options, then wire the room booking target

Type: task
Status: resolved
Blocked by: 02, 03, 04, 05
Test first: yes
Level: 3
Acceptance: npm run build --silent && node --test plans/trial-run-2/acceptance/story_6_room_booking_target.test.mjs
Touches: targets/booking/, trial/acceptance/06-booking.test.mjs, trial/accept-backend.mjs, targets/README.md, src/http/spec.ts, src/http/spec.test.ts, src/backend/render-zod.ts, src/backend/render-data.test.ts, src/backend/render-tests.ts, src/backend/render-tests.test.ts, src/web/render-pages.ts, src/web/pages.test.ts, src/web/samples.ts, src/web/render-stepper.ts, src/web/stepper-site/base_page.py, src/web/stepper-site.test.ts, src/web/render.test.ts, web-runtime/web/config.ts, web-runtime/web/form-page.tsx, src/render-golden.test.json, trial/phase4/run-seeded.mjs, src/phase4-seeded.test.ts, src/fixtures/field-options.spec.json, docs/adapter-manifest.md, src/phase4-plain.test.ts, src/backend/render-express.ts, src/backend/render-express.test.ts, backend-runtime/optional/hooks.ts, src/backend/render-custom.ts, src/backend/render-custom.test.ts

This ticket builds, in this order:

1. spec.md § Interfaces, "The spec's field options", and § Decisions, "New targets and the generator":
   the house spec's `format: "date"` and `values`. It is the one generator change run 2 allows.
2. spec.md § Story 6: the room booking target, on top of part 1. It is the first complex target, and it
   sets the pattern that tickets 07 and 08 copy.
3. spec.md § Decisions, "Hooks and their write in one transaction": every generated handler that calls a hook or a
   custom action runs the hook(s) and the write in one transaction, and the hooks get that transaction as `ctx.db`.
4. Review round 1's minor finding 2: `validateHouseSpec` refuses a `values` entry with leading, trailing or repeated
   whitespace.

Plan repair 4: parts 1 and 2 are built and reviewed (see the Answer, and round 1 of the single review). The review
failed on a race that no file in the old `Touches:` could close: two concurrent `POST /bookings` for the same room
can both pass the overlap check in `beforeCreate` before either inserts, because the generated router runs the hook
and the insert as separate statements (`backend-runtime/optional/hooks.ts`: "There is no transaction"). The
architect's call, made by the conductor: fix it in the generator, not as a known limit, because ticket 07's `place`
meets the same limit. Keep everything parts 1 and 2 built as it is. Do parts 3 and 4 with one more failing-test
commit (`test(trial-run-2): 06 failing test`, holding only `src/backend/render-express.test.ts`,
`src/backend/render-custom.test.ts` and `src/http/spec.test.ts`), then the code commit.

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

## Part 3: hooks and their write run in one transaction

What is true today (`src/backend/render-express.ts`, `renderRouter`): a resource that declares hooks or actions
gets one router-level `const ctx: HookContext = { db };`. Its hooks run on the app's `db`, and the write after them
is a separate statement. `backend-runtime/optional/hooks.ts` says so: "There is no transaction: a write a hook makes
stands on its own." The stubs (`src/backend/render-custom.ts`) say an error thrown in `afterCreate` or `afterUpdate`
"does not undo" the write, and `src/backend/render-custom.test.ts` pins that wording.

**Does a PGlite transaction serialise concurrent requests? Yes**, and that is why no lock of our own is needed.
Generated apps pin `@electric-sql/pglite` 0.6.1 and `drizzle-orm` 0.45.4 (`src/backend/render.ts`, `PACKAGE`).
Read from the installed copies in `out/check-06/node_modules/`:

- drizzle's `PgliteSession.transaction` hands the callback to `client.transaction` (`out/check-06/node_modules/drizzle-orm/pglite/session.js`, `transaction()`);
- PGlite's `transaction()` holds its transaction mutex from `BEGIN` to `COMMIT`/`ROLLBACK`, and its public `query()`
  and `exec()`, which every plain drizzle call goes through, wait on that same mutex. Its own comment: "only one
  query can be executed at a time and not concurrently with a transaction". Source: PGlite's own base.ts and
  pglite.ts (`_runExclusiveTransaction`), as embedded in the source maps of
  `out/check-06/node_modules/@electric-sql/pglite/dist/chunk-BMPCZ74R.js.map` and `chunk-GE4YWJAD.js.map`.

So while one request's hook and write run, every other query in the process waits. Two consequences the builder must
respect:

- **Inside a transaction, every query goes through `tx`.** A query on the outer `db` inside the callback waits for
  the mutex its own transaction holds, so the request hangs for good. That includes the loader, the restrict-delete
  guards and a counter's 404 re-check.
- **The guarantee is PGlite's (one connection).** On a server Postgres at its default READ COMMITTED, two
  transactions could still both pass an overlap check. `backend-runtime/client.ts` calls itself "the one place to
  switch to a real Postgres later", so the new `hooks.ts` comment says this.

Experiments (planner, in a scratch copy of `out/accept-backend/booking/app`, not committed):

- As generated today, with `await new Promise((r) => setTimeout(r, 20))` added to `beforeCreate` between the overlap
  SELECT and its return, 8 concurrent overlapping `POST /bookings` stored 8 bookings in each of 20 rooms. With the
  reference hook as it is (no yield), the same burst gave one 201 and seven 409s every time: in-memory PGlite runs the
  check and the insert without yielding to the event loop. So **a concurrency test against the reference booking app
  passes with or without the fix**. The test that fails without it uses a hook that yields (the plan's story 6
  acceptance test, below).
- With the router and `hooks.ts` hand-written in the shape below: strict `tsc` clean, including the unchanged
  `booking.custom.ts`; the generated tests 24/24; `trial/acceptance/06-booking.test.mjs` 10/10; the yielding burst
  gave one 201 and the rest 409 in all 20 rooms. On the story 6 race fixture, the same shape gave 201+409 for each
  pair, and a refusing `afterCreate` left no row. On `src/fixtures/hooks.spec.json` (all five hooks, the `adjust`
  counter and the `archive` action), the whole shape below, written by hand into the built app, gave strict `tsc`
  clean and the generated tests 16/16.

**Options for what `ctx.db` is**

- A. `HookContext = { db: Tx }`, where `Tx` is drizzle's transaction handle, derived in `hooks.ts` as
  `Parameters<Parameters<Db["transaction"]>[0]>[0]`. A transaction is a `PgDatabase` (select, insert, update, delete,
  `$count`, nested `transaction`), so hand-written hooks keep compiling. Verified with booking's and inventory's
  custom files.
- B. Keep `HookContext = { db: Db }` and pass `tx as unknown as Db`. No type change, but the type lies: a transaction
  has no `$client`, and a hook that uses it compiles and then fails at run time.

Chosen: A. The escape-hatches plan rejected the transaction only because the handle's type differs from `Db`
(`plans/escape-hatches/spec.md`, "No transaction around hooks"). Changing the context's type is the honest form of
the fix. `Tx` lives in `hooks.ts`, not in `backend-runtime/client.ts`. `client.ts` is copied into every app, so its
hash is in all five golden specs, while `hooks.ts` is copied only when a resource declares hooks or actions.

**Options for what serialises**

- A. drizzle's `db.transaction` on PGlite, as read above.
- B. A per-process mutex in the generated router around every hook path.

Chosen: A. B would add code that duplicates what PGlite already does. It would also not roll back the write when an
after-hook throws, which the transaction gives for free.

**The generated shape** (`renderRouter`; only for a resource that declares hooks or actions)

- The loader takes the handle to read through:
  `const load<T> = async (id: string, q: Db | Tx = db) => found((await q.select()...`. `type Tx` joins the
  `hooks.ts` import. A resource without hooks or actions keeps today's loader byte for byte.
- The router-level `const ctx: HookContext = { db };` goes away.
- Every handler that calls a hook gets this body:
  ```ts
  const result = await db.transaction(async (tx) => {
    const ctx: HookContext = { db: tx };
    // today's lines, in today's order: every db. becomes tx., every load<T>(id) becomes load<T>(id, tx),
    // and the res.json / res.status(...).json / early return becomes `return <value>;`
  });
  res.<status>.json(result); // DELETE: res.status(204).end();
  ```
  The handlers are:
  - `POST /` with `beforeCreate` and/or `afterCreate`;
  - `PATCH /:id` and `PUT /:id` with `beforeUpdate` and/or `afterUpdate`. The empty-body early answer becomes
    `return row;` inside the callback;
  - each counter's `POST /:id/<action>` with `beforeUpdate` and/or `afterUpdate`. Its `if (!updated)` 404 re-check reads
    through `tx`;
  - `DELETE /:id` with `beforeDelete`, with its restrict guards inside the callback.

  The response is sent only after the transaction resolves, so a failed `COMMIT` never follows a 2xx.
- A handler that calls no hook (list, get, and any route of a resource whose declared hooks it does not call) stays
  exactly as it is.
- Custom actions: `router.post("/:id/<name>", actionRoute(load<T>, custom.<export>, db));`. In
  `backend-runtime/optional/hooks.ts`, `actionRoute(load, handler, db)` opens the transaction, loads the row through
  `tx` (the loader's 404 still comes first and the handler is not called), calls the handler with `{ db: tx }`, and
  answers 200 with its row after the commit.
- Errors: nothing new to write. A throw inside the callback rolls the transaction back (PGlite's `transaction()`
  catches, runs `ROLLBACK` and rethrows), and Express 5 hands the rejected handler to the app's error handler. An
  `HttpError` still answers its status, and a database error still maps through `http.ts`.

**`backend-runtime/optional/hooks.ts`**: export `type Tx`, `HookContext = { db: Tx }`, and the new `actionRoute`.
The doc comment on `HookContext` says what is now true:

- `db` is the transaction the hook and its write share;
- a throw anywhere in it, an after-hook included, undoes the write;
- on PGlite (one connection) transactions run one at a time, so a check a hook makes holds until the write;
- on a server Postgres that would need `SERIALIZABLE` or a lock.

**`src/backend/render-custom.ts`**: the `afterCreate` and `afterUpdate` stub comments say that an error thrown there
answers the request with it and undoes the insert (the write), because the hook and the write run in one
transaction. The `before*` and action comments may say `ctx.db` is that transaction. Nothing else in the stubs changes.

**Unit tests** (failing-test commit), in `src/backend/render-express.test.ts`. Update the cases that pin today's shape:
"one ctx per router", the `db.insert(...)` / `db.update(` / `db.delete(` order checks, and the `actionRoute(..., ctx)`
line. Add:

- for `hooked({ hooks: [...HOOK_NAMES], actions: [...] })`, each hook route (`POST /`, `PATCH /:id`, `PUT /:id`,
  `POST /:id/lend`, `DELETE /:id`) contains `await db.transaction(async (tx) => {` and `const ctx: HookContext = { db: tx };`,
  with the hook call and the `tx.insert(` / `tx.update(` / `tx.delete(` write inside the callback;
- inside each callback, no query names the outer `db` (no `db.` that is not `tx.`), and the loader is called with
  `tx`;
- `res.` appears in that route only after the callback closes;
- routes that call no hook have no `transaction`: `GET /` and `GET /:id` always, and `PATCH`/`PUT`/`DELETE`/the
  counter when only `afterCreate` is declared;
- `actionRoute(loadBook, custom.archive, db)`, and the loader is `(id: string, q: Db | Tx = db)` with `type Tx` imported;
- a resource without hooks or actions renders no `transaction` and no `Tx` (the golden test holds the bytes).

In `src/backend/render-custom.test.ts`, the `afterCreate`/`afterUpdate` comment case now asserts that the comment
says the error undoes the write (`/undoes the (insert|write)/i`), and that "not undo" is gone.

**Golden hashes**: none move. The five example specs (`examples/http/*.spec.json`) declare no hooks and no actions
(checked), `hooks.ts` is not rendered for them, and every file they render keeps its bytes: client.ts, http.ts,
their routers (no custom resource, so the same loader and handlers). `git diff` of `src/render-golden.test.json`
across part 3's commits must be empty. If a hash moves, the change leaked into the hook-free path. Fix the code, not
the hash.

**Proof beyond the unit tests**

- `plans/trial-run-2/acceptance/story_6_room_booking_target.test.mjs` (the plan's, already written):
  - "a hook and its write share one transaction ...": builds a one-resource spec (`Slot`, hooks `beforeCreate` and
    `afterCreate`). Its custom file checks, waits 50 ms and refuses a taken day, and its `afterCreate` refuses one
    day. The test fires three pairs of concurrent creates (each must give one 201 and one 409), then posts the
    refused day (409) and checks that no row of it is stored. It fails today (both of each pair answer 201) and passed
    against the hand-written shape above;
  - "two overlapping bookings sent at once ..." against the reference app (passes with or without the fix; it guards
    the rule).
- `trial/acceptance/06-booking.test.mjs`: add one test, written from requests.md's overlap rule: two overlapping
  `POST /bookings` for one room sent at once (`Promise.all`) give one 201 and one 409, and the room's list has one
  booking. Put it in the code commit. It passes before the fix too (see Experiments), so it is not the failing test.
- `src/fixtures/hooks.spec.json` (all five hooks, a counter and an action; escape-hatches) builds clean: strict `tsc`
  over every hook path in the new shape, and the gate's generated tests.
- `node trial/accept-ui.mjs inventory`: `targets/inventory/spec.json` declares `beforeCreate`, `beforeUpdate` on the
  `adjust` counter and the `archive` action, so its workflows drive the counter and action paths through the
  transaction in a running app.

## Part 4: no stray whitespace in `values` (review round 1, minor finding 2)

`src/http/spec.ts` `fieldOptionErrors`: a `values` entry whose trimmed, whitespace-collapsed form
(`v.trim().replace(/\s+/g, " ")`) differs from itself is refused, naming the entry:
`<Resource>.<field>: values[<i>] <json> has leading, trailing or repeated whitespace.`. The UI renders a value as
`<option>` text, which the DOM collapses, and the stepper site's `_choose` compares `text.trim()`, so such a value can
never be chosen. Check it after the blank check and before the duplicate check. Test it in `src/http/spec.test.ts`
with `" talk"`, `"talk "`, `"a  b"` and `"a\tb"` refused, and `"a b"` accepted.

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
- A transaction around handlers that call no hook: the list and its `$count`, and the restrict-delete guard of a
  resource without `beforeDelete`. They stay as they are, and the golden hashes hold them.
- Server-Postgres isolation (`SERIALIZABLE`, retries on 40001): the apps run on PGlite. The `hooks.ts` comment names
  the limit.
- `docs/adapter-manifest.md` for part 3: it does not describe hooks (checked).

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

Part 3:

- The unit tests pass, with the new and updated `render-express.test.ts` and `render-custom.test.ts` cases, and the
  failing-test commit showed exactly those failing.
- `render-golden.test.js` passes, and `git diff` of `src/render-golden.test.json` across part 3's commits is empty.
- The plan's story 6 test "a hook and its write share one transaction ..." passes: each concurrent pair gives one
  201 and one 409, and the day refused by `afterCreate` is not stored.
- `node trial/accept-backend.mjs booking` still prints `booking: <N> passed, 0 failed`, with N now 11.
- `node dist/backend/build.js src/fixtures/hooks.spec.json out/check-06-hooks` (after `rm -rf out/check-06-hooks`)
  prints `generated tests passed`.
- `node trial/accept-ui.mjs inventory` prints `inventory: <W> workflows passed, 0 failed`.
- `backend-runtime/optional/hooks.ts` no longer says "There is no transaction", and its `HookContext` comment says
  what part 3 makes true (the reviewer checks by reading).
- In each hook route of a generated router, no query inside the transaction names the outer `db` (the unit test, and
  the reviewer reads the item router the hooks fixture check writes under out/check-06-hooks).

Part 4:

- `validateHouseSpec` refuses a `values` entry with leading, trailing or repeated whitespace, naming
  `<Resource>.<field>` and `values[<i>]`, and the new `spec.test.ts` cases pass.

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
$ npm run build --silent && node --test dist/backend/render-express.test.js dist/backend/render-custom.test.js dist/backend/render.test.js dist/http/spec.test.js dist/render-golden.test.js
prints # fail 0
$ git diff --quiet 180f8c4 -- src/render-golden.test.json && echo golden unchanged since part 1
prints golden unchanged since part 1
$ rm -rf out/check-06-hooks && npm run build --silent && node dist/backend/build.js src/fixtures/hooks.spec.json out/check-06-hooks
prints generated tests passed
needs the network
$ npm run build --silent && node --test --test-name-pattern="share one transaction" plans/trial-run-2/acceptance/story_6_room_booking_target.test.mjs
prints # fail 0
needs the network
$ npm run build --silent && node trial/accept-ui.mjs inventory
prints workflows passed, 0 failed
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
- Part 3: `src/backend/render-express.ts` (`renderRouter`: `custom`, `bind`, `beforeUpdate`, `answerUpdate`, the counter
  and delete blocks, the action loop), `backend-runtime/optional/hooks.ts`, `src/backend/render-custom.ts` (`hook()`),
  `src/backend/render-express.test.ts` (`hooked()`, `route()`, `inOrder()`, `BIND`), `src/fixtures/hooks.spec.json`,
  `plans/escape-hatches/spec.md` § Decisions ("No transaction around hooks", the choice this reverses)
- Installed dependency facts (part 3), from `out/check-06/node_modules/` (PGlite 0.6.1, drizzle-orm 0.45.4, the
  versions `src/backend/render.ts` pins): PGlite's `query()`, `exec()` and `transaction()` in its base.ts and
  `_runExclusiveTransaction` in its pglite.ts (from the dist source maps), and drizzle's
  `out/check-06/node_modules/drizzle-orm/pglite/session.js` `transaction()`. No web search was needed.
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

**Parts 3 and 4 (plan repair 4)**

Claimed at 1de081e. Commits: 565b414 `test(trial-run-2): 06 failing test` (only `src/backend/render-express.test.ts`,
`src/backend/render-custom.test.ts` and `src/http/spec.test.ts`), then the code commit with this Answer.

Built:

- `backend-runtime/optional/hooks.ts`: `export type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0]`,
  `HookContext = { db: Tx }`. The `HookContext` comment now says `db` is the transaction the hook and its write share,
  that a throw anywhere in it (an after-hook included) undoes the write, that on PGlite transactions run one at a time
  so a hook's check holds until the write, and that a server Postgres would need SERIALIZABLE or a lock. "There is no
  transaction" is gone. `actionRoute(load, handler, db)` opens the transaction, loads through `tx` (404 first, handler
  not called), calls the handler with `{ db: tx }` and answers 200 after the commit.
- `src/backend/render-express.ts` `renderRouter`:
  - new `transaction(lines, answer, returns = true)`: `const result = await db.transaction(async (tx) => {`,
    `const ctx: HookContext = { db: tx };`, the lines, `});`, then the answer;
  - the router-level `const ctx: HookContext = { db };` is gone;
  - a custom resource's loader is `(id: string, q: Db | Tx = db)` reading through `q`, and `type Tx` is imported;
    a resource without hooks or actions keeps the old loader byte for byte;
  - `POST /` (before/afterCreate), `PATCH` and `PUT` (before/afterUpdate; the empty-body answer is `return row;`),
    the counter (before/afterUpdate; its 404 re-check loads through `tx`) and `DELETE` (beforeDelete; the restrict
    guards inside, through `tx`) run in the transaction and answer after it;
  - a route that calls no hook is unchanged;
  - `actionRoute(load<T>, custom.<export>, db)`;
  - `type HookContext` is imported when the resource declares hooks (an actions-only router no longer names it).
- `src/backend/render-custom.ts`: the `afterCreate`/`afterUpdate` comments say an error thrown there answers the
  request with it and undoes the insert/write, because the hook and the write run in one transaction (ctx.db). The
  `before*` and action comments say `ctx.db` is that transaction.
- `src/http/spec.ts` `fieldOptionErrors`: after the blank check and before the duplicate check, a value whose
  `v.trim().replace(/\s+/g, " ")` differs from itself is `<Resource>.<field>: values[<i>] <json> has leading, trailing or
  repeated whitespace.`
- `trial/acceptance/06-booking.test.mjs`: one more test, two overlapping `POST /bookings` for one room sent at once
  (`Promise.all`) give one 201 and one 409 (with an `error`), and the room lists one booking. 11 tests now.
- Tests (565b414): `render-express.test.ts` updates the cases that pinned the old shape (router-level ctx, `db.insert`
  / `db.update` / `db.delete`, the loader calls, `actionRoute(..., ctx)`, the Tag loader) and adds six: hooks and the
  write inside one transaction with `ctx.db = tx`; no outer `db.` inside any callback and the loader (and the counter's
  re-check and a restrict guard) through `tx`; `res.` only after the callback; no transaction in hook-free routes;
  `actionRoute(loadBook, custom.archive, db)` with the `q: Db | Tx` loader and `type Tx`; no `transaction`/`Tx` in any
  example spec's router. `render-custom.test.ts` asserts `/undoes the (insert|write)/i` and no "not undo".
  `spec.test.ts` refuses `" talk"`, `"talk "`, `"a  b"`, `"a\tb"` and accepts `"a b"`.

Proof (all run after the last code edit):

- Part 3, unit tests: `node --test dist/backend/render-express.test.js dist/backend/render-custom.test.js
  dist/backend/render.test.js dist/http/spec.test.js dist/render-golden.test.js`: `# tests 128`, `# pass 128`,
  `# fail 0`. Also `dist/backend/*.test.js dist/http/*.test.js dist/phase4-seeded.test.js dist/render-golden.test.js`:
  257/257. At the test-only state (565b414, built) exactly the changed and new cases failed: 14 of 128 (12 in
  render-express, the comment case in render-custom, the whitespace case in spec). The hook-free guard case passed
  there, as it should. The whole Test command: left to the conductor's gate.
- `render-golden.test.js` passes (in the runs above), and `git diff --quiet 180f8c4 -- src/render-golden.test.json`
  printed `golden unchanged since part 1`.
- `node --test --test-name-pattern="share one transaction" plans/trial-run-2/acceptance/story_6_room_booking_target.test.mjs`:
  `ok 1 - a hook and its write share one transaction ...`, `# pass 1`, `# fail 0`.
- `node trial/accept-backend.mjs booking`: `booking: 11 passed, 0 failed`.
- `rm -rf out/check-06-hooks && node dist/backend/build.js src/fixtures/hooks.spec.json out/check-06-hooks`:
  `ok: 1 resources, strict tsc clean, generated tests passed`.
- `node trial/accept-ui.mjs inventory`: `inventory: 2 workflows passed, 0 failed, 12 screenshots` (the `adjust` counter
  and the `archive` action through the transaction).
- No outer `db` inside a transaction: the unit test above, and an awk over
  `out/check-06-hooks/src/server/item-router.ts` (5 `db.transaction` callbacks) found no `db.` inside any of them.
  `out/check-06-hooks/src/server/hooks.ts` has no "There is no transaction".
- Part 4: the `spec.test.ts` case passes in the runs above.
- The rest of the check block, rerun: the part 1 unit command 203/203; field-options build `generated tests passed`;
  `fieldopts_smoke` `1 passed, 0 failed`; booking validate `1 valid, 0 invalid`; `node trial/accept-ui.mjs booking`
  `booking: 1 workflows passed, 0 failed, 18 screenshots`.

Decisions:

- `validate` (and everything else the handler did before) runs inside the transaction, as the ticket's "today's
  lines, in today's order" says. A 400 then costs a BEGIN/ROLLBACK, no more.
- `DELETE` writes `await db.transaction(...)` with no `const result`, since it answers 204 with no body.
- `type HookContext` is imported only when the resource declares hooks. With the router-level ctx gone, an
  actions-only router does not use it, and the generator already leaves out an unused `Change`.
- `type Tx` is imported only when the loader is rendered (a custom resource always has one in practice, but a
  hooks-only resource with just `create` would not).

Shortcuts taken:

- The serialisation is PGlite's one connection, as planned. On a server Postgres at READ COMMITTED two hook paths
  could still both pass a check. `hooks.ts` says so. Worth upgrading (SERIALIZABLE plus a retry on 40001, or a
  lock) only when an app moves off PGlite.

Review fixes:

- Round 1 (single review), finding 1 (major, double booking): Part 3. The overlap check and the insert run in one
  transaction. Proven by the story 6 yielding-hook test, and by the new `06-booking.test.mjs` concurrency test.
- Round 1 (single review), finding 2 (minor, whitespace in `values`): Part 4.
- Rounds 1 and 2 (footprint): already handled by the `Extra file` line below. Nothing outside `Touches:` changed in
  parts 3 and 4.

For later tickets (parts 3 and 4):

- 07: `place` can rely on `ctx.db` being the transaction. A stock check in `beforeCreate` or the action holds until
  the write, and a throw after a partial write undoes it all. Run every query in a hook or action through `ctx.db`,
  never through anything else: a query outside the transaction waits for its lock and hangs.
- 08: a `values` entry must have no leading, trailing or repeated whitespace (`todo`, `doing`, `done` are fine).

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

## Review findings (round 1, gate (full))

gate: output in /home/claude/seeded-codegen/.feature-flow/state/gate-trial-run-2.log
gate: Build: npm run build
gate: Test: npm run build && node --test "dist/**/*.test.js"
gate: Test failed after 1m08s. the last lines of its output:
  ...
# Subtest: a site file that is already in the checkout is refused, and the copy is removed
ok 502 - a site file that is already in the checkout is refused, and the copy is removed
  ---
  duration_ms: 9.5288
  type: 'test'
  ...
# Subtest: a workflow that is not a file is refused before anything is copied
ok 503 - a workflow that is not a file is refused before anything is copied
  ---
  duration_ms: 3.899548
  type: 'test'
  ...
# Subtest: readBook: each chapter in turn, with the site installed, and the copy removed
ok 504 - readBook: each chapter in turn, with the site installed, and the copy removed
  ---
  duration_ms: 62.906941
  type: 'test'
  ...
# Subtest: readBook: an unknown chapter throws UnknownChapter with the stepper's suggestion, and the copy is removed
ok 505 - readBook: an unknown chapter throws UnknownChapter with the stepper's suggestion, and the copy is removed
  ---
  duration_ms: 34.426848
  type: 'test'
  ...
# Subtest: readBook: a stepper that answers with garbage is StepperUnavailable; a chapter that looks like an option is refused
ok 506 - readBook: a stepper that answers with garbage is StepperUnavailable; a chapter that looks like an option is refused
  ---
  duration_ms: 40.164809
  type: 'test'
  ...
1..506
# tests 506
# suites 0
# pass 505
# fail 1
# cancelled 0
# skipped 0
# todo 0
# duration_ms 64224.285025
