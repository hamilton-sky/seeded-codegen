# Emit one Express router per resource with v2's HTTP contract on the database

Type: task
Status: open
Blocked by: 04
Test first: yes
Level: 3
Builder: backend
Acceptance: npm run build --silent && node --test plans/backend-generator/acceptance/story_4_the_generated_app_keeps_v2_s_http_contract.test.mjs plans/backend-generator/acceptance/story_5_the_database_builds_itself_and_enforces_the_rules.test.mjs
Touches: src/backend/render-express.ts, src/backend/render.ts, src/backend/render-zod.ts, src/backend/render-drizzle.ts, src/backend/names.ts, backend-runtime/http.ts, backend-runtime/list.ts, src/backend/render-express.test.ts

The routes (spec.md § Story 4 and § Story 5, every row of § Edge cases marked 05). Level 3: every input
and route here is reached by a hostile caller, and deletes can cascade.

- `src/backend/render-express.ts` (new in ticket 04): `renderRouter(r, model)` → `src/server/<kebab>-router.ts` exporting a
  function that takes the database and returns an Express `Router` with only the declared operations
  (create is always there): `POST /`, `GET /`, `GET /:id`, `PUT /:id`, `PATCH /:id`, `DELETE /:id`, one
  `GET /:id/<child path>` per child ref with `nestedList` (mounted so the URL is
  `/<parent path>/:id/<child path>`), and `POST /:id/<action>` per counter. `renderApp` mounts every router
  at `/<path>` before the 404 handler. `render.ts` adds the router files to the map.
- Handlers are explicit, short and use runtime helpers, so no block repeats across resources:
  - an unknown id is 404 before the body is validated (as v2);
  - create/replace/update validate with the ticket 03 schemas through `validate(schema, body)`; replace
    sets optional fields left out to `null`; update with an empty body returns the row unchanged;
  - list: filters as exact matches (`parseFilter` turns `true`/`false` and decimals into values; a value
    that does not parse matches no rows), order by the sort field (`lower(...)` when `caseInsensitive`)
    and then `createdAt`, `id`, or by `createdAt`, `id` with no sort; with `paginate`,
    `pageParams(query, defaultLimit, maxLimit)` and `{ items, total }` where `total` counts the filtered rows;
  - delete: `DELETE ... RETURNING id`, no row → 404; restrict and cascade are left to the foreign keys;
  - nested list: 404 for an unknown parent, else that parent's rows in `createdAt`, `id` order;
  - counter: the input must be an integer (400), then one conditional
    `UPDATE ... SET f = f + delta WHERE id = ? AND <bounds> RETURNING *`, with bounds
    `counter.floor ?? field.min` and `counter.ceiling ?? field.max`; no row back → 409 (value unchanged)
    because the row exists.
- `backend-runtime/http.ts` (new in ticket 04): add `validate(schema, body)` (a body that is not a plain object, or a missing
  body, is treated as described in spec.md § Edge cases; a zod failure throws `HttpError(400, <first issue's
  message>)`), and map database errors in the error handler from `error.cause?.code ?? error.code`:
  23505 → 409, 23001 → 409, 23503 → 400, 23514 → 400, with a message that names the field or resource when
  the constraint name tells it, never SQL.
- `backend-runtime/list.ts` (new): `pageParams` (v2's rules: `^\d+$`, limit at most `maxLimit`, 400
  otherwise) and `parseFilter`.
- Fix in `render-zod.ts` / `render-drizzle.ts` whatever the routes need from ticket 03's output.

## Not in this ticket

- The generated contract tests inside each app — ticket 06 (this ticket proves behaviour with the trial's
  acceptance files instead).
- The `accept:backend` script — ticket 07.

## Done when

- `src/backend/render-express.test.ts` (new) checks the rendered routers for the five example specs (only declared routes appear; blog mounts `/authors/:id/posts`; inventory has `POST /:id/adjust` with a conditional update) and that no two per-resource generated files (`src/shared/*`, `src/db/*-schema.ts`, `src/server/*-router.ts`) of the blog spec, or of a test spec with three resources using every spec feature, share a run of 6 or more identical non-blank lines.
- All five example specs generate and pass their trial acceptance files: 27 tests, 0 failures.
- Two concurrent creates with the same unique value give one 201 and one 409 (covered by the story 5 acceptance test).

```check
# The conductor runs this block before review.
$ npm run build --silent && node --test dist/backend/render-express.test.js
prints # fail 0
$ npm run build --silent && node --test "dist/**/*.test.js"
exit 0
$ npm run build --silent && for t in todos:01-todos books:02-books contacts:03-contacts inventory:04-inventory blog:05-blog; do d=$(mktemp -d); node dist/backend/build.js examples/http/${t%%:*}.spec.json $d/app > /dev/null || exit 1; out=$(APP_DIR=$d/app node --test trial/acceptance/${t#*:}.test.mjs) || { echo "$out"; exit 1; }; done; echo "all five targets passed"
prints all five targets passed
needs network
```

## Reference

- spec.md § Story 4, § Story 5, § Edge cases, § Decisions (router style, database error mapping, counters, optional fields)
- `src/http/generate.ts` (read-only): v2's `renderResource` and the RUNTIME stamp — the behaviour to match
- `trial/acceptance/*.test.mjs` (read-only): the behaviour that must pass
- map.md § Decisions so far: error codes seen in the spike (23001 for restrict)
