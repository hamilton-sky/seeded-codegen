# Map: backend-generator

## Destination

A second generator, `src/backend/` (CLI `dist/backend/build.js`), turns the existing `ApiSpec` into an
Express + zod + drizzle app that creates its own PGlite database from drizzle-kit migrations when it starts,
with the same HTTP behaviour as v2, which stays in place untouched. `docs/adapter-manifest.md` maps every spec
concept to its zod, drizzle, Express and (Phase 2) panel-frame-ui piece, and `targets/` holds eight sample
projects with plain-word requests, five of them wired to the trial's specs and acceptance tests.

**The bar.** `npm run accept:backend` generates all five example specs with the new generator (each passes
strict `tsc` inside the CLI gate) and runs `trial/acceptance/*.test.mjs` against each app; it prints
`27 passed, 0 failed` and exits 0. Ticket 08 runs it.

## How to work this

- See what is ready: `python3 scripts/flow-status.py backend-generator`. Take the lowest numbered READY ticket.
- Claim: set `Status: claimed` in the ticket and save before starting.
- Resolve: write the result under `## Answer`, set `Status: resolved`, then add one line to
  Decisions so far below.
- See the graph: `python3 scripts/flow-status.py backend-generator --mermaid` (coloured by status, drawn on demand).
- Commands live in `commands.md` (frozen). Lessons live in `learnings.md` (append only).
- Status lives only in the ticket files. This map never repeats it.

## Decisions so far

Facts the plan relies on, checked before planning:

- Library versions current on the npm registry on 2026-11-30 and pinned in the plan: express 5.3.0, zod
  4.6.7, drizzle-orm 0.45.4, drizzle-kit 0.31.11, @electric-sql/pglite 0.6.1, @types/express 5.0.6; the repo
  already pins typescript 5.9.3 and @types/node 24.19.4 (`package-lock.json`). (docs: https://www.npmjs.com/package/drizzle-orm, read with `npm view`)
- drizzle-orm 0.45.4's package exports include `./pglite/migrator`, and its peer range for
  `@electric-sql/pglite` is `>=0.2.0`. (docs: `npm view drizzle-orm@0.45.4 exports peerDependencies`)
- Spike in a scratch folder with exactly those versions on Node 22.23.5: `drizzle-kit generate --name init`
  read a schema split over files that import each other with `.ts` extensions and wrote
  `drizzle/0000_init.sql` (UNIQUE, CHECK, `FOREIGN KEY ... ON DELETE restrict`) in under 1 s, with no
  database; `migrate(db, { migrationsFolder })` from `drizzle-orm/pglite/migrator` applied it to an in-memory
  `new PGlite()` in about 1.7 s; Node ran the `.ts` files directly (type stripping) with Express 5.
- Same spike: drizzle throws `DrizzleQueryError` with the Postgres code on `error.cause.code`: a bad FK on
  insert is 23503, a duplicate is 23505, deleting a parent under `ON DELETE RESTRICT` is **23001** (not
  23503), a failed CHECK is 23514. (docs: https://www.postgresql.org/docs/current/errcodes-appendix.html)
- Same spike: strict `tsc` over the app fails inside `node_modules` (drizzle-orm's `gel`/`mysql2` types,
  PGlite's Emscripten types) unless `skipLibCheck` is on; with it the app's own code passes.
- Same spike: Express 5's default 404 and JSON-parse 400 answer with HTML, so the runtime must add a JSON
  404 and an error handler. Express 5 passes a rejected promise from an async handler to `next(err)`.
  (docs: https://expressjs.com/en/guide/error-handling.html)
- `drizzle-kit generate` writes a journal with a `when` timestamp and a random snapshot id, so `drizzle/` is
  not byte-for-byte deterministic. (spike)
- Drizzle's PGlite setup: `drizzle({ client: new PGlite() })` from `drizzle-orm/pglite`.
  (docs: https://orm.drizzle.team/docs/get-started/pglite-new)
- `npm install` of the four runtime and four dev packages took about 12 s on a warm cache in the spike;
  `node --test` with a glob that matches nothing exits 0.

## Open questions

- None blocking. Choices a person may want to overrule are in `spec.md` § Decisions: in-memory database by
  default (`PGLITE_DATA_DIR` for a folder), 23503 → 400 and 23001 → 409 instead of "23503 → 409",
  `null` for unset optional fields, books and contacts as their own targets, node:test instead of vitest.
- 01 — docs/adapter-manifest.md is the agreed spec-concept → zod/drizzle/Express/panel-frame-ui map; error mapping 23505/23001 → 409, 23503/23514 → 400; linked from WHAT-WE-ARE-BUILDING (README link left to 07).
- 02 — targets/ holds eight subfolders with plain-word requests.md; todo, books, contacts, inventory, blog have target.json pointing at examples/http/*.spec.json and trial/acceptance/0N-*.test.mjs (repo-relative); targets/README.md says accept:backend comes with 07.
- 03 — zod modules use a `fields` object and v2's messages via zod 4 `{ error }`; immutable on replace/update is `z.never().optional()`; drizzle files are `pgTable(sql, { id: id(), createdAt: createdAt(), ... }, (t) => [check(...)])` importing parents with `.ts`; names.ts kebab/snake are one-to-one, table-const clashes and a `createdAt` field throw.
- 03 (round 2) — integer zod schemas are clamped to int32; a field or ref named `id`/`createdAt` and a path whose table const is not an identifier (`a--b`) throw in render-drizzle.
- 04 — CLI dist/backend/build.js gates npm install, drizzle-kit, strict tsc (app's own), generated tests; app test script is `node --test "test/**/*.test.ts"` (Node 22 cannot take `test/`); runtime client/main/http in backend-runtime/, exposed 4xx body errors keep their status.
- 05 — one router per resource (`src/server/<kebab>-router.ts`, tables via `import * as schema`, `load<Name>` 404 first); counters are one conditional UPDATE in numeric clamped to int32; DB errors 23505/23001 → 409, 23503/23514 → 400 with messages from driver identifiers only; replace keeps optional immutable fields.
- 05 (round 2) — NUL in caller text: ids → 404 via `router.param("id", idParam(...))`, string fields → zod 400, string filters match nothing, 22021/22P05 → 400 backstop; counters re-load before 409; app uses `express.json({ strict: false })`.
- 05 (round 3) — a URL param express cannot percent-decode (`/items/%ZZ`, a URIError with status 400 and no `expose`) → 400 `the URL is not valid` in errorHandler, not logged.
- 05 (round 4) — unique string fields capped at 800 chars in zod (fits the btree index); errorHandler maps every Postgres class 22 and 54 code to 400 with a fixed message, not logged (54000 on a unique index → `<field> is too long`).
- 06 — generated test/app.test.ts proves the full v2 contract per declared operation, ref and counter; bodies come from `input<Name>()` (fresh unique values, parents first), and 409 "unchanged"/cascade "gone" are read from the db, not via GET.
- 07 — `trial/accept-backend.mjs` runs each target's generation and acceptance TAP (child env without NODE_TEST_CONTEXT); a failed generation counts the acceptance file's `test(` calls as failed, and a run that reports no test counts as 1 failure.
- 06 (round 2) — the generated client's body is `unknown` and each emitted read casts it (`as Row`, `as Row[]`, `as { items: Row[]; total: number }`); no lint or type suppression in render-tests.ts or its output.
- 06 (round 3) — no code change: the test regex naming the suppression markers is allowed by the repaired plan's `Floor: allow suppress` line; floor guard clean with the plan read from 6dbdcad.
- 07 (round 2) — targets/README.md no longer says the accept script does not exist; package.json's accept:backend is covered by the plan's Floor: allow config.
- 08 — acceptance on 7cae348: accept:backend 27 passed, 0 failed; v2 todos CLI ok with src/http unchanged; gate and 64 unit tests pass; no code changed.
- 08 (round 2) — no code change: removed the blank line before ## Answer that the floor guard read as a frozen-text edit; bar re-run green (27 passed, gate, 64 unit tests).
- 09 — generated tests TRUNCATE every table before each test and count sample values per resource (unique boolean / small integer ranges now pass); unique fields also get PATCH/PUT duplicate 409 and keep-own 200 tests.
- 10 — generated tests make each parent once per test (`shared<Name>()`, cleared in beforeEach), so a parent's unique boolean or one-value integer no longer fails child tests; PUT duplicate body takes other's unique values.
- 11 — DELETE checks each restrict child before deleting (409 like v2, even when the child also cascades from the same parent); the generated cascade test gives other restrict refs to that parent a second parent, or is left out when the parent holds one row.
