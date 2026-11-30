# Generate each app's contract tests from the model

Type: task
Status: open
Blocked by: 05
Test first: yes
Level: 2
Builder: backend
Acceptance: npm run build --silent && node --test plans/backend-generator/acceptance/story_3_generate_a_house_stack_backend_with_one_command.test.mjs
Touches: src/backend/render-tests.ts, src/backend/render-tests.test.ts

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

## Done when

- `src/backend/render-tests.test.ts` (new) checks the rendered test text for blog (restrict test, nested-list test, missing-parent 400), inventory (counter floor 409, immutable `sku` 400) and contacts (limit over 100 is 400), and that rendering is deterministic.
- All five example specs generate with the CLI, which runs these tests as its last gate step: each prints `ok:`.

```check
# The conductor runs this block before review.
$ npm run build --silent && node --test dist/backend/render-tests.test.js
prints # fail 0
$ npm run build --silent && node --test "dist/**/*.test.js"
exit 0
$ npm run build --silent && for s in todos books contacts inventory blog; do d=$(mktemp -d); node dist/backend/build.js examples/http/$s.spec.json $d/app || exit 1; done; echo "five apps gated"
prints five apps gated
needs network
```

## Reference

- spec.md § Story 3, § Story 4, § Story 5
- `src/http/generate.ts` (read-only): v2's `renderTests` and `sampleValue`
- `src/backend/render-tests.ts` (new in ticket 04)
