# Emit one Express router per resource with v2's HTTP contract on the database

Type: task
Status: resolved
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
## Answer

Start commit: c586f79b9695f2720f7ff595f01a410299878766. Test-first commit: `test(backend-generator): 05 failing test` (415b4ed, only `src/backend/render-express.test.ts`); the build then failed with `src/backend/render-express.test.ts(8,21): error TS2305: Module '"./render-express"' has no exported member 'renderRouter'.`

**Built**

- `src/backend/render-express.ts`: new `renderRouter(r, model)` → `src/server/<kebab>-router.ts` exporting `<tableConst>Router(db: Db): express.Router` with only the declared routes; `renderApp` imports every router and mounts it at `/<path>` between `express.json()` and `notFound`.
- `src/backend/render.ts`: adds `src/server/<kebab>-router.ts` per resource to the map.
- `backend-runtime/http.ts` (Sensitive): `found(row, what)` (404), `validate(schema, body)`, `integerInput(body, key)`, and the database error mapping in `errorHandler`.
- `backend-runtime/list.ts` (new, copied to `src/server/list.ts` by ticket 04's runtime loop): `pageParams`, `parseFilter`, `filterWhere`.
- `src/backend/render-express.test.ts` (new): 19 tests.
- Round 2: `render-zod.ts` (NUL refine on string fields), `backend-runtime/list.ts` (NUL filter text), `backend-runtime/http.ts` (`idParam`, 22021/22P05), `render-express.ts` (`router.param`, counter re-load, `strict: false`), `render-express.test.ts` (4 tests). `render-drizzle.ts`, `names.ts`: unchanged. Ticket 03's output needed no fix; strict tsc passed on all five examples, the kitchen fixture and a counter/CHECK probe spec.
- Round 3: `render-zod.ts` (unique string fields capped at 800 characters), `backend-runtime/http.ts` (`dbStatus`: classes 22 and 54 → 400; 54000 → `<field> is too long`), `render-express.test.ts` (3 tests).

**Proof** (each run fresh after the last edit)

Round 2 (after the review): second test-first commit `test(backend-generator): 05 failing test` (3ce1f37, only `src/backend/render-express.test.ts`, 4 new tests) failed 4 of 23 for the right reason (no `idParam`, no re-load before 409, `express.json()` strict, no NUL refine). The numbers below are from round 2, run fresh after the last edit.

- render-express.test: `npm run build --silent && node --test dist/backend/render-express.test.js` → `# tests 23`, `# pass 23`, `# fail 0`. It checks the routes of every router of the five examples against a fixed list (blog's author router has `GET /:id/posts`, app has `app.use("/authors", authorsRouter(db))`; inventory has `POST /:id/adjust` with one `db.update(schema.items)`, `between 0 and 2147483647`, `.returning()`, `HttpError(409` and no select in the handler). It also checks that no two per-resource files (`src/shared/*`, `src/db/*-schema.ts`, `src/server/*-router.ts`) of blog, or of a three-resource spec in the test (Club, Member, Event: every field type, optional, default, unique, min/max, email, immutable, restrict and cascade refs, nestedList, all six operations, filters, sort with and without caseInsensitive, paginate, counters with floor and ceiling), share a run of 6 or more identical trimmed non-blank lines.
- Check block, second command: `npm run build --silent && node --test "dist/**/*.test.js"` → exit 0, `# tests 51`, `# pass 51`, `# fail 0`. The whole Test command is otherwise left to the conductor's gate.
- All five targets (check block, third command, needs network): printed `all five targets passed`; per target todos 6/6, books 6/6, contacts 5/5, inventory 5/5, blog 5/5 = 27 tests, 0 failures.
- Concurrent creates: the ticket's Acceptance line `npm run build --silent && node --test .../story_4_...test.mjs .../story_5_...test.mjs` → `# tests 34`, `# pass 34`, `# fail 0` (story 5 includes the 5 rounds of two concurrent creates giving 201 + 409). Round 1 also ran `edge_cases.test.mjs` + `happy_path.test.mjs` → `# tests 16`, `# pass 16`, `# fail 0` (6 concurrent creates → one 201, five 409; 10 concurrent `+1` counters → five 200, five 409, value 10).
- Probes on a generated kitchen app: duplicate → 409 `name must be unique`; ghost ref → 400 `teamId does not match an existing row in teams`; delete with a restrict child → 409 `the row still has head-coaches; delete them first`; counter `by` of `1e20`, `-1e300`, `9007199254740993` → 409 (no 500); `offset=99999999999999999999` → 400; `PATCH {}` → 200 with the row; `POST /tags` with no body → 400 `label is required`; `[]` body → 400. A probe spec with a counter floor (-5) below the field's min (0) → 400 `onHand is out of range` (23514), value unchanged.

**Review fixes** (round 1)

1. major, NUL bytes → 500: fixed at each place a caller's text reaches Postgres, plus a mapping behind them.
   - Ids: every router with an `/:id` route installs `router.param("id", idParam("<Name>"))` (new runtime helper in `backend-runtime/http.ts`): an id holding `\0` is that resource's 404 before any query. Probed on a fresh blog/inventory app: `GET /authors/x%00y` → 404 `Author not found`, `DELETE /posts/a%00` → 404, `GET /authors/a%00/posts` → 404, `POST /items/x%00/adjust` and `PATCH /items/x%00` → 404 `Item not found`.
   - Bodies: every string field's zod schema (`render-zod.ts`) now refuses `\u0000` first: `POST /authors {"name":"a\u0000b"}` → 400 `name must not contain a NUL character`; a ref `authorId` with NUL → 400 naming `authorId`. (v2 answered 201, but Postgres text cannot store NUL, so 400 is the closest honest answer.)
   - Filters: `parseFilter` treats string text holding NUL as a value that does not parse (no row matches, as v2's rule for unparseable values): `GET /posts?authorId=a%00` → 200 `[]`.
   - Backstop: `errorHandler` maps 22021 and 22P05 to 400 `a text value holds a character the database cannot store`. Proved by removing the zod refine from a generated app's `author.ts` and posting the NUL name: 400 with that message, nothing logged. Neither server log had an error line during the probes.
2. minor, counter on a row deleted mid-request: when the conditional UPDATE returns no row, the handler runs `load<Name>(id)` again, so a vanished row is 404 and only an existing row out of bounds is 409. Unit test `a counter whose row is gone by the UPDATE answers 404, not 409`; the inventory test's "one UPDATE, no select" checks still pass.
3. minor, `null` body message: `renderApp` now mounts `express.json({ strict: false })`, so `null`, `5`, `"s"` and `[]` reach `bodyObject`: all four → 400 `the body must be a JSON object`; `{bad` still → 400 `the body is not valid JSON`; no body → 400 `name is required`.

**Review fixes** (round 2)

1. major, a URL param that cannot be percent-decoded → 500: reproduced first on the reviewer's inventory app (`GET /items/%ZZ` and `DELETE /items/%E0%A4%A` → `{"error":"internal error"} [500]`, a `URIError: Failed to decode param '%ZZ'` stack in the log). Express's router passes a `URIError` with `status: 400` and no `expose`, so `clientBodyStatus` skipped it. `errorHandler` in `backend-runtime/http.ts` now answers 400 `the URL is not valid` for a `URIError` carrying status 400, before the body checks; nothing is logged. Test first: third test-only commit `test(backend-generator): 05 failing test` (f3b7e45, only `src/backend/render-express.test.ts`) adds a test that loads `backend-runtime/http.ts` (node strips its types) and calls `errorHandler` with that error; it failed with `status: 500, error: 'internal error'` and passes after the fix.
   - Proof, run fresh after the fix: `npm run build --silent && node --test dist/backend/render-express.test.js` → `# tests 24`, `# pass 24`, `# fail 0`; `node --test "dist/**/*.test.js"` → exit 0, `# tests 52`, `# pass 52`, `# fail 0`; the five-target check block → `all five targets passed` (todos 6, books 6, contacts 5, inventory 5, blog 5 = 27, 0 failures); the Acceptance line (story 4 + 5) → `# tests 34`, `# pass 34`, `# fail 0`.
   - Live probe on a freshly generated blog app: `GET /authors/%ZZ`, `DELETE /posts/%E0%A4%A`, `GET /authors/%ZZ/posts`, `PUT /authors/%ZZ` → 400 `the URL is not valid`; `GET /nothing/%ZZ` → 404 `not found` (as before); `GET /authors/x%00y` → 404 `Author not found` (round 1 fix still holds). The server log held only `listening on port 4993`.

**Review fixes** (round 3)

1. major, a unique text value too long to index (Postgres 54000) → 500 with the params logged: reproduced on a freshly generated inventory app before the fix was in the app (the reviewer's `inv-err-r4.log` shows `code: '54000'`, `constraint: 'items_sku_unique'` for 3,000 chars and no constraint for 90,000). Fixed in two layers, and the whole class looked for once, deliberately:
   - zod (`render-zod.ts`): every **unique** string field gets `.max(800, { error: "<f> must be at most 800 characters" })`. 800 UTF-16 units are at most 2,400 bytes of UTF-8, under btree's ~2,704-byte limit. Non-unique strings get no cap: Postgres stores any text, and `express.json()`'s 100 KB body limit (413) already bounds them, so v2's contract stays.
   - errorHandler (`backend-runtime/http.ts`): any Postgres data exception (class 22) or program limit (class 54) is now a 400 with a fixed message and nothing logged: 54000 with a `<table>_<column>_unique` constraint → `<field> is too long`, else `a value is too long`; other 54xxx → `a value is too large for the database`; other 22xxx → `a value is not valid for the database` (22021/22P05 keep their message). Other codes (42xxx, XX000) stay 500 and logged.
   - Rest of the class, checked: ids are `text` and compared by equality, so a long id (8,000 chars) is a 404, and a 90,000-char value in a `WHERE` on the unique column raises nothing (PGlite probe); numbers are `double precision` (any JSON number fits), integers clamped to int32 in zod and filters, counters computed in `numeric` and clamped; paging refuses digits past `MAX_SAFE_INTEGER`; a lone surrogate in JSON is stored as U+FFFD (201). NUL (22021) and bad percent-encoding were fixed in rounds 1 and 2.
   - Test first: fourth test-only commit `test(backend-generator): 05 failing test` (4572fe7, only `src/backend/render-express.test.ts`, 3 new tests) failed 3 of 27 for the right reason (54000 → `internal error`; 22xxx/54xxx → 500; no `.max(800` in the inventory sku schema).
   - Proof, run fresh after the last edit: `npm run build --silent && node --test dist/backend/render-express.test.js` → `# tests 27`, `# pass 27`, `# fail 0`; `node --test "dist/**/*.test.js"` → exit 0 (55 tests, 0 failures); the five-target check block → `all five targets passed` (todos 6, books 6, contacts 5, inventory 5, blog 5 = 27, 0 failures); the Acceptance line (story 4 + 5) → `# tests 34`, `# pass 34`, `# fail 0`; `edge_cases.test.mjs` → 15/15.
   - Live probe on a freshly generated inventory app: sku of 800 hex, 800 CJK chars (2,400 bytes) and 400 emoji → 201; sku of 801, 3,000 and 90,000 chars → 400 `sku must be at most 800 characters`; name of 90,000 chars on POST and PATCH → 201/200; `GET /items/<8,000 chars>` → 404. With the zod cap removed from the app's `item.ts` (backstop only): sku 3,000 → 400 `sku is too long`, 90,000 → 400 `a value is too long`. The server logs held only `listening on port ...`.
2. minor, `parseFilter` and `-0` / `1e3`: kept, and it does match v2. v2's runtime compares `String(row[f]) === value` (the text match this ticket's `String(n) === text` mirrors), so in v2 `?price=1e3` also matches no row where the price is 1000. No change.

**Decisions**

- Routers reach tables through `import * as schema from "../db/schema.ts"` (`schema.players`), so a resource path can never clash with an imported helper (`found`, `validate`, `eq`, ...). Per-resource names are `load<Name>` and `<tableConst>Router`, both unique per resource, and they put the resource into most lines, which keeps shared runs short.
- Every handler that takes an id runs `load<Name>(id)` first (404 before the body is read), as v2.
- Replace sets `<optional>: null` for optional fields, but not for an optional **immutable** field: it keeps its value (v2 cleared it, which changes an immutable field). With nothing to clear, an empty replace body returns the row (drizzle refuses an empty `set`).
- Counter: `UPDATE ... SET f = (f + delta::numeric)::integer WHERE id = ? AND f + delta::numeric between <floor> and <ceiling> RETURNING *`. Bounds are `counter.floor ?? field.min` and `counter.ceiling ?? field.max`, clamped to int32, so an unbounded counter gives 409 at the int32 edge instead of a 22003 500. `numeric` lets any JSON integer (`1e20`) be compared without overflow. The 409 message says below/above by the sign of delta. Input check is `Number.isInteger` as v2.
- Filters: `parseFilter` keeps v2's text match for numbers (`String(Number(text)) === text`, so `7.25` matches and `7.250`, `` and `abc` match no row); integers must also fit int32; `true`/`false` only; a repeated key uses its first value (v2's `URLSearchParams.get`). Query keys are read with `Object.hasOwn` (a filter named `constructor` works). An unparseable value makes the whole WHERE `false`.
- `pageParams` also refuses digits beyond `Number.MAX_SAFE_INTEGER` (400), which would otherwise reach Postgres's bigint OFFSET.
- Database error messages are built only from identifiers the driver reports (`detail`'s `Key (<column>)=`, `is not present in table "<t>"`, `is still referenced from table "<t>"`, `table`, `constraint`), each matched against `^[a-z][a-z0-9_]*$`; values and SQL never reach the body. Columns turn back into field names (`on_hand` → `onHand`) and tables into paths (`head_coaches` → `head-coaches`). With no identifier, a fixed message.

**Shortcuts taken**

- A child with two refs to the same parent, both `nestedList`, gets two `GET /:id/<child path>` routes on the parent router; the first wins (v2 does the same). Worth a spec check once a target needs two refs to one parent.
- The 23001 message names the child resource but not the parent (the driver's error names only the referencing table). Fine for callers; a generated constraint→message map would be the upgrade.
- List + `$count` run as two queries without a transaction, so `total` can be off by a concurrent write. Upgrade with a transaction if exact totals under writes matter.

**For later tickets**

- 06: routers answer 404 `"<Name> not found"`; validation messages are the zod ones (`<f> is required`, ...); counters 400 `<input> must be an integer`, 409 `<f> cannot go below|above <n>`. Unset optional fields come back as `null`. `src/server/list.ts` now exists in every app.
- 07: one generation still takes about 14 s with a warm cache.
- 06: a unique string field longer than 800 characters is 400 `<f> must be at most 800 characters`.

## Review findings (round 1, single review)

Reviewed backend-generator 05 over the range c586f79..d6c6e07. END is the same commit as HEAD, so no later commits were left out. I read the ticket as it stood at c586f79, cut off before the Answer, and never saw the Answer. To probe the change as a hostile caller I generated the blog and inventory apps into /tmp/claude-0/-home-claude/091cf26a-39d2-543a-930e-0867d802dc71/scratchpad/{blog,inv} and ran them on ports 4791 and 4792. I stopped both servers afterwards. The generated folders are still there.

SPEC
- render-express.test.ts checks the routers of the five example specs and that no two per-resource files share a run of 6 or more lines: MET (conductor)
- all five example specs generate and pass their trial acceptance files (27 tests, 0 failures): MET (conductor)
- two concurrent creates with the same unique value give one 201 and one 409 (story 5 acceptance): MET (conductor)
- scope: OK. plans/backend-generator/map.md and learnings.md are the flow's own notes, which the author commits along with the code.
- test first: OK. src/backend/render-express.test.ts is new and imports renderRouter, which did not exist before this change. The conductor saw 415b4ed fail.

QUALITY
1. major backend-runtime/http.ts (also src/backend/render-zod.ts): a NUL byte from the caller makes Postgres raise 22021, and the app answers 500. Reproduced:
   - `GET /authors/x%00y` gives `{"error":"internal error"} [500]`. The ticket says an unknown id is a 404.
   - `DELETE /posts/a%00` gives 500.
   - `POST /authors {"name":"a\u0000b"}` gives 500. v2 would answer 201.
   Each request also writes the full driver error to the server log, including the params. Anyone can trigger these, so the contract is broken and the log can be flooded.
   Fix: in errorHandler, map 22021 (and 22P05) to 400, or answer 404 for ids containing `\0`. Also make the zod string fields reject `\u0000` with a 400.
2. minor src/backend/render-express.ts (counter handler): if the row is deleted between `load<Name>` and the conditional UPDATE, the caller gets 409 ("cannot go above/below"), not 404. Fix: when no row comes back, check whether the row still exists before choosing 409.
3. minor backend-runtime/http.ts: a body of `null` answers 400 "the body is not valid JSON", because express.json in strict mode rejects it before bodyObject runs. The status matches the spec, but the message is misleading. Optional fix: pass `strict: false` so it gets "must be a JSON object".

Inputs probed, with the results that held:
- Body: an array gives 400, no body gives "name is required" 400, and unknown id/createdAt keys are stripped.
- Immutable sku on PATCH gives 400. quantity -1 on PATCH gives 400.
- Ref to a missing parent gives 400 with a message that names the field. Deleting a parent that still has restrict children gives 409. A duplicate unique value gives 409, and no SQL appears in the message.
- Filters: `published=yes` gives [], a repeated key uses its first value, and `published[a]` is ignored.
- Counter: a delta of 1.5 or "5" gives 400. A delta of 1e300 or one past the floor gives 409, and the value is unchanged. An unknown id gives 404 before the body is read.
- Nested list: an unknown parent gives 404.

The only way through I found is finding 1.

REVIEW: FAIL

## Review findings (round 2, single review)

Review of backend-generator 05 over c586f79..630b0ea. Using git log, END came out as 630b0eab, which is HEAD, so no later commits were left out. I read the ticket as it was at c586f79. I also read the round 1 `## Review findings` (lines 127 onward of the working copy). I did not read `## Answer`.

To probe the change as a hostile caller I ran `npm run build` (it rewrites dist/). I generated the blog, inventory and contacts apps into /tmp/claude-0/-home-claude/091cf26a-39d2-543a-930e-0867d802dc71/scratchpad/r05b/{blog,inv,con} and ran them on ports 4891, 4892 and 4893. The servers are stopped. The generated folders, the run logs and big.json are still there.

SPEC
- render-express.test.ts checks the routers of the five example specs and that no two per-resource files share a run of 6 or more lines: MET (conductor)
- All five example specs generate and pass their trial acceptance files (27 tests, 0 failures): MET (conductor)
- Two concurrent creates with the same unique value give one 201 and one 409 (story 5 acceptance): MET (conductor)
- scope: OK. map.md and learnings.md are the flow's own notes. Every other changed file is in the ticket's Touches list.
- test first: OK. src/backend/render-express.test.ts is new and depends on renderRouter, which did not exist before this change. The conductor saw 415b4ed fail. The round 2 tests check for idParam, the reload before a 409, `strict: false` and the NUL refine, and all of these fail without the fix.

QUALITY
1. major backend-runtime/http.ts (errorHandler), reached through the new `/:id` routes in src/backend/render-express.ts: an id with broken percent-encoding gives a 500, and each request writes a full stack trace to the server log. Reproduced:
   - `GET /items/%ZZ` gives `{"error":"internal error"} [500]`.
   - `GET /authors/%ZZ` gives 500.
   - `DELETE /posts/%E0%A4%A` gives 500.
   - inv-run.log shows `URIError: Failed to decode param '%ZZ' ... statusCode: 400, status: 400`.

   Express marks this as a 400 caused by the caller. errorHandler misses it because clientBodyStatus requires `expose: true`, which the router's URIError does not set. An unknown path such as `/nothing/%ZZ` still answers 404; the 500 only appears on the parameterised routes this ticket adds. This is the same class of bug as round 1 finding 1: anyone can break the contract with one request and flood the log.

   Fix: in errorHandler, answer 400 (for example "the URL is not valid") for a URIError that carries status 400. Add a unit or acceptance check for `GET /<path>/%ZZ`.

Inputs probed, with the results that held:
- Ids: a NUL in the id (`%00` on GET, DELETE and the nested list) gives the resource's 404. An unknown id on a counter gives 404 before the body is read.
- Bodies: `null`, `5`, `"x"` and `[]` give 400 "must be a JSON object". No body gives 400 "name is required". A 200 KB body gives 413. A NUL in a string field or a ref field gives a 400 that names the field.
- Refs, deletes and uniqueness: a ref to a missing parent gives 400 naming the field and table. Deleting a parent with restrict children gives 409. A duplicate sku gives 409 "sku must be unique", no SQL in any message.
- PATCH: changing immutable sku gives 400; `null` for a required field gives 400; integer above int32 gives 400; `{}` returns the row unchanged.
- Counter input: deltas of 1e300, -1e300, 1e999, "1" or `__proto__` give 400 or 409, value unchanged. 20 concurrent `-1` adjusts on quantity 4 gave four 200s and sixteen 409s, ending at 0.
- Filters: `published=yes`, an empty value, or a bare key gives []. A repeated key uses its first value.
- Paging: `limit=101`, `-1`, repeated `limit`, `offset=1.5` and an over-large offset give 400. `limit=0` gives 200. The total counts filtered rows.

The only way through I found is finding 1.

REVIEW: FAIL

## Review findings (round 3, single review)

Review of backend-generator 05 over c586f79..a87b12e. END is a87b12e, which is HEAD, so there are no later commits I left out. I read the ticket as it stood at c586f79 and the round 1 and round 2 `## Review findings` sections, and I did not read `## Answer`. To probe as a hostile caller I did two things:
- I ran the repo's current `backend-runtime/http.ts` through an inline express app using the express 5.3.0 install in /tmp/claude-0/-home-claude/091cf26a-39d2-543a-930e-0867d802dc71/scratchpad/r05b/inv.
- I ran the round 2 generated inventory app on port 4993 with an in-memory database. It is stopped now. It left one file: /tmp/claude-0/-home-claude/091cf26a-39d2-543a-930e-0867d802dc71/scratchpad/r05b/inv-err-r4.log.

SPEC
- render-express.test.ts checks the routers of the five example specs (only declared routes, blog `/authors/:id/posts`, inventory `POST /:id/adjust` with a conditional update) and that no per-resource files share a run of 6 or more lines: MET (conductor)
- All five example specs generate and pass their trial acceptance files (27 tests, 0 failures): MET (conductor)
- Two concurrent creates with the same unique value give one 201 and one 409 (story 5 acceptance): MET (conductor)
- scope: OK. plans/backend-generator/map.md and learnings.md are the flow's own notes. Every other changed file is in Touches.
- test first: OK. src/backend/render-express.test.ts is new and depends on renderRouter, which did not exist at the base. The conductor saw 415b4ed fail. The round 3 test feeds a URIError with status 400 into errorHandler and expects 400 with nothing logged. It would fail without the new isBadUrlParam branch.

QUALITY
1. major backend-runtime/http.ts (errorHandler), reached through the create, replace and update routes in src/backend/render-express.ts for any field with `unique`:
   - Problem: a long value in a unique text field makes Postgres raise 54000 ("index row size ... exceeds btree version 4 maximum 2704"). The app answers `{"error":"internal error"}` [500] and logs the full driver error, including every param, which can be up to about 100 KB per request.
   - Reproduced: `POST /items` with `sku` of 3,000, 20,000 and 90,000 random hex characters gave 500 each time. inv-err-r4.log shows `code: '54000'` three times.
   - Why it matters: the spec gives callers no length limit, and v2 would answer 201. Anyone can break the contract and flood the log with one request. This is the same class of bug as the NUL (round 1) and %ZZ (round 2) findings.
   - Fix: map 54000 to a 400 in DB_STATUS/dbMessage (for example "<field> is too long"). Better still, also give the zod schema of unique string fields a max length (about 2,000 bytes) so the 400 comes before the query. Add a test.
2. minor backend-runtime/list.ts (parseFilter): a number filter written `-0` or `1e3` never matches, because `String(n) !== text`. This is deliberate and documented, but check it matches v2 if v2 compares parsed values.

Inputs probed:
- URL params: `GET /items/%ZZ`, `/items/%E0%A4%A` and `POST /items/%ZZ/adjust` now give 400 "the URL is not valid", so the round 2 finding is fixed. `/items/a%00` gives 404 "Item not found". `/nothing/%ZZ` gives 404.
- Counter body: `null` gives 400 "the body must be a JSON object". `{"by":2}` is accepted.
- Unique string field: a value over about 2.7 KB gives 500 (finding 1).
- From reading the code: ids are text, so a non-UUID id gives 404. Counter bounds are clamped to int32, and the update is a single conditional statement. Filters and paging read only own keys and reject repeated or non-digit values. DB messages take only regex-checked identifiers from the driver's detail. FKs are only restrict or cascade, so a 23503 cannot come from a delete.

The only way through I found is finding 1.

REVIEW: FAIL
