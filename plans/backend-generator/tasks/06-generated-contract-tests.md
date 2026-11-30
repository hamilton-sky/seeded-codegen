# Generate each app's contract tests from the model

Type: task
Status: resolved
Blocked by: 05
Test first: yes
Level: 2
Builder: backend
Acceptance: npm run build --silent && node --test plans/backend-generator/acceptance/story_3_generate_a_house_stack_backend_with_one_command.test.mjs
Touches: src/backend/render-tests.ts, src/backend/render-tests.test.ts
Floor: allow suppress (only `render-tests.test.ts` names the markers, in a regex that forbids them in `render-tests.ts` and its output; neither of those may hold one)

Grow `renderTests(model)` in `src/backend/render-tests.ts` (new in ticket 04) into the generated app's own
gate, as v2's `renderTests` in `src/http/generate.ts` does for v2: the CLI already runs `node --test test/`,
so every generated app proves it matches its spec before it is handed over (spec.md § Story 3).

The app's `test/app.test.ts` (new in ticket 04) keeps the setup from ticket 04 (in-memory `openDb()`, `createApp(db)` on port 0, a small
`call(method, path, body)` client) and adds:

- a `make<Name>()` helper per resource that creates a valid row, creating its parents first, with unique
  values per call (sample values within `min`/`max`, emails for `format: "email"`);
- per resource, only for declared operations: create is 201 with a string `id`; `GET /:id` returns the
  created row and an unknown id is 404; list contains the row (paged lists through `items`); leaving out
  each required field is 400; a blank required string is 400; a duplicate of each `unique` field is 409;
  sending an `immutable` field to `PATCH`/`PUT` is 400; delete is 204 and then 404;
- per ref: a ref naming a missing parent is 400; deleting a parent with a `restrict` child is 409; deleting
  a parent with a `cascade` child removes the child; a `nestedList` returns the child and 404 for an
  unknown parent;
- per counter: a step within bounds returns the new value, a step past the floor or ceiling is 409 and
  leaves the value unchanged, a non-integer input is 400;
- per paginated resource: `limit` above the maximum is 400.

## Not in this ticket

- The trial acceptance runs — ticket 07's script; these generated tests prove spec conformance only.
- Changes to routers or runtime — ticket 05. If a generated test exposes a router bug, record it in the
  Answer and stop; do not widen this ticket.
- Lint-suppression comments (`eslint-disable`, `@ts-ignore`, `@ts-expect-error`) in `render-tests.ts` or in
  the text it emits. Generated apps have no eslint and are checked by strict `tsc`, so type the client's
  body as `unknown` or a plain type instead; the floor guard rejects such comments and this ticket does not
  allow them.

## Done when

- `src/backend/render-tests.test.ts` (new) checks the rendered test text for blog (restrict test, nested-list test, missing-parent 400), inventory (counter floor 409, immutable `sku` 400) and contacts (limit over 100 is 400), and that rendering is deterministic.
- All five example specs generate with the CLI, which runs these tests as its last gate step: each prints `ok:`.
- `src/backend/render-tests.ts` holds no `eslint-disable`, `@ts-ignore` or `@ts-expect-error`.

```check
# The conductor runs this block before review.
$ npm run build --silent && node --test dist/backend/render-tests.test.js
prints # fail 0
$ npm run build --silent && node --test "dist/**/*.test.js"
exit 0
$ npm run build --silent && for s in todos books contacts inventory blog; do d=$(mktemp -d); node dist/backend/build.js examples/http/$s.spec.json $d/app || exit 1; done; echo "five apps gated"
prints five apps gated
needs network
$ grep -n -E "eslint-disable|@ts-ignore|@ts-expect-error" src/backend/render-tests.ts
exit nonzero
```

## Reference

- spec.md § Story 3, § Story 4, § Story 5
- `src/http/generate.ts` (read-only): v2's `renderTests` and `sampleValue`
- `src/backend/render-tests.ts` (new in ticket 04)
## Answer

Round 3 start commit: 6dbdcad (the plan repair that added the `Floor: allow suppress` line; the build's start commit stays 1db8966b318269d6366485d803d8b39e6253539a). Round 3 changed no code: the code and the test-first commit (ffc13b3) from round 2 already meet the repaired ticket, and every Done when was proved again fresh in round 3 (see Proof, round 3).

Round 2 start commit: 1db8966b318269d6366485d803d8b39e6253539a (the plan repair 24c14cd followed it). Round 2 test-first commit: `test(backend-generator): 06 failing test` (ffc13b3, only `src/backend/render-tests.test.ts`). At that commit `node --test dist/backend/render-tests.test.js` gave `# pass 7`, `# fail 2`: the new suppression test failed on `render-tests.ts holds a suppression comment`, and the counter test failed because the emitted text still read `r.body.quantity`. Round 1 (start d8396246, test-first 3e61ce9) is described below where it still holds.

**Built**

- `src/backend/render-tests.ts`: `renderTests(model)` keeps ticket 04's setup and its four runtime tests. It adds a `call(method, path, body)` client, a `post(path, body)` that asserts 201 and a string id, and per resource an `input<Name>()` (a fresh valid body that creates its parents first) and a `make<Name>()`. It then emits one `test(...)` per contract rule:
  - per resource: create, get and unknown id, list (paged lists are walked through `items` until the row is found), each required field left out, each required string blank, each unique field duplicated, each immutable field sent to PATCH and to PUT, delete then 404 (through GET, or through a second DELETE when there is no get);
  - per ref: a missing parent is 400, restrict is 409 with both rows still there, cascade removes the child, and the nested list includes the child, with 404 for an unknown parent;
  - per counter: a step within bounds, a step past the floor and one past the ceiling are 409 with the value unchanged (read back from the db), and `1.5` is 400;
  - per paginated resource: `limit=max+1` is 400.
- `src/backend/render-tests.test.ts` (new): 9 tests (round 2 added the suppression test).

**Proof** (each run fresh after the last edit)

- Unit tests: `npm run build --silent && node --test dist/backend/render-tests.test.js` gave `# tests 9`, `# pass 9`, `# fail 0` (round 2, after the last edit). They check the rendered text:
  - blog: the restrict block (`DELETE /authors/${parent.id}` is 409 and the parent is still in `schema.authors`), the nested-list block (`/authors/${parent.id}/posts` includes the child, and `/authors/missing/posts` is 404), and the missing-parent block (`b.authorId = "missing"` is 400);
  - inventory: below floor 0 is `{ delta: -1 - v }` 409 with quantity read back unchanged; above the ceiling is `{ delta: 2147483648 - v }`; PATCH `{ sku: row.sku }` is 400;
  - contacts: `/contacts?limit=101` is 400;
  - rendering twice gives the same text for all five examples;
  - (round 2) neither `render-tests.ts` nor the text it renders for the five examples holds `eslint-disable`, `@ts-ignore` or `@ts-expect-error`, the rendered text has no `any`, and the client is typed `Promise<{ status: number; body: unknown }>`.
- Check block, second command (round 2): `node --test "dist/**/*.test.js"` exited 0 with `# tests 64`, `# pass 64`, `# fail 0`. The whole Test command is otherwise left to the conductor's gate.
- All five examples (check block, third command, needs network, rerun in round 2 exactly as written): each printed `ok: <N> resources, strict tsc clean, generated tests passed -> ...`, then `five apps gated`. Strict `tsc` in each app accepts the `unknown` body with its casts. Generated test counts (round 1; round 2 added no tests): todos 10, books 16, contacts 13, inventory 18, blog 23.
- No suppression (check block, fourth command, round 2): `grep -n -E "eslint-disable|@ts-ignore|@ts-expect-error" src/backend/render-tests.ts` printed nothing and exited 1.
- Extra checks:
  - The acceptance kitchen fixture (5 resources, every feature) generated `ok:` with 54 generated tests passing, including cascade, restrict, nested list, counter floor 0 and ceiling 10, immutable to PATCH and PUT, and paging.
  - Mutation check: in the kitchen app I changed the counter's `between 0 and 10` to `between 0 and 11`. `Player: score above the ceiling 10 ...` then failed; after restoring the file, all 54 passed again.
  - The ticket's Acceptance line (story 3) gave `# tests 9`, `# pass 9`, `# fail 0` (rerun in round 2).
  - The kitchen-fixture and mutation checks above are from round 1; round 2 changed only the client's body type and its casts.

- Proof, round 3 (all run fresh, after the Status edit only):
  - `npm run build --silent && node --test dist/backend/render-tests.test.js`: `# tests 9`, `# pass 9`, `# fail 0`.
  - `npm run build --silent && node --test "dist/**/*.test.js"`: exit 0, `# tests 64`, `# pass 64`, `# fail 0`.
  - The five-example loop (needs network): todos, books, contacts, inventory each printed `ok: 1 resources, strict tsc clean, generated tests passed -> ...`, blog printed `ok: 2 resources, ...`, then `five apps gated`.
  - `grep -n -E "eslint-disable|@ts-ignore|@ts-expect-error" src/backend/render-tests.ts`: no output, exit 1.
  - `python3 scripts/floor-guard.py backend-generator 06 1db8966b318269d6366485d803d8b39e6253539a 6dbdcad` (plan read from the repaired plan): `floor guard: clean`, exit 0.

**Decisions**

- Bodies come from a fresh `input<Name>()`, not from a copy of the created row. In the duplicate test this means only the field under test repeats an existing value. Setting a ref field to a chosen parent is `b.<field> = parent.id` on a fresh input.
- Sample values:
  - Strings are `` `<field>-${n}` ``, emails `` `user${n}@example.com` ``, booleans `true`.
  - Every field is set, optional fields too, so counters work on optional fields.
  - Numbers start at `min ?? 1`, clamped into the field's range. For integers that range is whole numbers within int32. For a counter field it is narrowed to the counter's step range when the two overlap.
  - Unique numbers vary with `n` inside that range. A unique boolean alternates.
- Counter bounds are computed exactly as render-express does (`counter.floor ?? field.min`, clamped to int32). The "past" target is `ceil(floor) - 1` or `floor(ceiling) + 1`, so the input is always an integer. `delta` is computed at run time from the row's value. The within-bounds step is +1, -1 or 0 inside the counter's and the field's bounds. It is left out when no such value exists.
- After a 409, "unchanged", "still there" and "gone" are read straight from the database (`db.select().from(schema.<table>)`), so they do not depend on the resource declaring `get`.
- Restrict and cascade tests are emitted only when the parent declares `delete`. Missing-parent and nested-list tests are always emitted.

- (round 2) The client's body is `unknown`; each emitted use casts it where it is read: `r.body as Row` in `post` and the counter step, `as Row[]` for plain and nested lists, `as { items: Row[]; total: number }` for a page. `deepEqual` and `JSON.stringify` take it as is.

**Shortcuts taken**

- Some specs pass `validateApiSpec` but cannot hold several distinct rows: a unique boolean, a unique integer with a tiny range (e.g. min 1, max 2), a unique number near 1e300, or an integer field with no whole number between min and max. For these the generated tests hit a 409 or 400 in `make<Name>()`, and the CLI fails with `GATE FAILED (generated tests)`. That is worth handling, with a spec check, only if a real target needs such a field.
- The paged list check walks pages of `maxLimit`. This is slow only if a test run created thousands of rows.

**Review fixes**

- Floor guard, round 1 (`// eslint-disable-next-line @typescript-eslint/no-explicit-any` in `render-tests.ts`): removed. `call` now returns `{ status: number; body: unknown }`, and the emitted tests cast at each read (see Decisions). A unit test now fails if the source or the rendered text holds a suppression comment or the type `any`.

- Floor guard, round 1, second finding (`const suppress = /eslint-disable|@ts-ignore|@ts-expect-error/;` in `render-tests.test.ts`): kept on purpose. It is the check that forbids the markers in `render-tests.ts` and its output, and the repaired plan's `Floor: allow suppress (...)` line allows exactly this. Neither `render-tests.ts` nor the rendered text holds a marker (grep exit 1; the unit test passes). The floor guard is clean when it reads the plan from 6dbdcad.

**For later tickets**

- 07/08: `generated tests passed` now means the full contract. A whole blog generation still takes about 12-15 s.
- Generated test titles start with the resource name (`Item: adjust below the floor 0 ...`), so a failing gate names the rule that broke.

## Review findings (round 1, floor guard)

floor guard: the diff weakens the bar instead of meeting it
suppress: src/backend/render-tests.ts: `// eslint-disable-next-line @typescript-eslint/no-explicit-any`,
if a finding is intended, the ticket needs a line like: Floor: allow <category>

## Review findings (round 1, floor guard)

floor guard: the diff weakens the bar instead of meeting it
suppress: src/backend/render-tests.test.ts: const suppress = /eslint-disable|@ts-ignore|@ts-expect-error/;
if a finding is intended, the ticket needs a line like: Floor: allow <category>
