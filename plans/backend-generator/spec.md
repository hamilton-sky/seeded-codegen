# Backend generator (house stack, Phases 0 and 1) — Spec

## Problem

v2 (`src/http/generate.ts`, CLI `src/http/build.ts`) turns an `ApiSpec` into one hand-rolled `node:http`
server with in-memory `Map` storage and hand-written field checks. The output works (the trial's five tasks
pass their 27 acceptance tests) but looks like nothing in a real project: no router library, no validation
library, no database, no migrations, and unique and foreign-key rules are checked in memory, so they would
not hold under concurrent writes.

`docs/PLAN-house-stack.md` plans v3 on the house stack (Express, zod, drizzle). Before any of that is built,
two Phase 0 pieces are missing: a written **adapter manifest** (which library piece each spec concept becomes)
and a **`targets/` folder** of sample projects that the generator will later be judged against.

## Goal and the bar

A second generator, next to v2 and leaving v2 untouched, turns the same `ApiSpec` into an Express + zod +
drizzle app that creates its own embedded Postgres database (PGlite) from generated migrations when it
starts, and keeps every HTTP behaviour v2 guarantees. One command proves it on the trial's five tasks.

**The bar.** `npm run accept:backend` generates all five example specs (`examples/http/*.spec.json`) with the
new generator, every generated app passes strict `tsc`, and it runs `trial/acceptance/*.test.mjs` against
each app. It prints `27 passed, 0 failed` and exits 0.

## Stories

### Story 1: Read the adapter manifest

**As a** developer of the generator, **I want** one page that says which zod, drizzle, Express and (later)
panel-frame-ui piece each spec concept becomes, **so that** every adapter is written against an agreed map.

- [ ] `docs/adapter-manifest.md` exists and has one table row per spec concept: resource, path, each field
      type (`string`, `number`, `integer`, `boolean`), `optional`, `default`, `unique`, `min`/`max`,
      `format: "email"`, `immutable`, ref (`field`, `onDelete: restrict`, `onDelete: cascade`,
      `nestedList`), each operation (`create`, `list`, `get`, `replace`, `update`, `delete`), `filters`,
      `sort` (with `caseInsensitive`), `paginate` and counters (with `floor`/`ceiling`).
- [ ] The table has the columns `zod`, `drizzle`, `Express` and `panel-frame-ui (Phase 2)`.
- [ ] It names the pinned library versions and the error mapping (which Postgres error code becomes which
      HTTP status).
- [ ] `README.md` and `docs/WHAT-WE-ARE-BUILDING.md` link to it (README links are added with the CLI docs).

### Story 2: Browse the sample targets

**As a** person judging the generator, **I want** a `targets/` folder of sample projects with requests in
plain words, **so that** the generator is tested against many projects, not one.

- [ ] `targets/README.md` explains what a target is and lists every subfolder.
- [ ] `targets/` has the subfolders `todo`, `inventory`, `blog`, `booking`, `realworld`, `sky-brain-ids`,
      `books` and `contacts`, and each holds a `requests.md` written in plain words (no spec, no code).
- [ ] The five trial tasks are wired as targets: `todo`, `books`, `contacts`, `inventory` and `blog` each hold
      a `target.json` of the shape `{"spec": "<repo path>", "acceptance": "<repo path>"}` pointing at the
      existing `examples/http/<name>.spec.json` and `trial/acceptance/0N-<name>.test.mjs`. Both paths exist.
- [ ] `booking`, `realworld` and `sky-brain-ids` have no `target.json` (requests only, for later phases).

### Story 3: Generate a house-stack backend with one command

**As an** agent driving the generator, **I want** `node dist/backend/build.js <spec.json> <outDir>` to
validate the spec, write the app, install it and gate it, **so that** I get either model-readable errors or
a checked app, exactly as with v2.

- [ ] Run with fewer than two arguments, it prints `usage: build <spec.json> <outDir>` and exits 1.
- [ ] A file that is not JSON prints `- The spec is not valid JSON: ...` and exits 2; a spec that fails
      `validateApiSpec` prints each message as `- <message>` and exits 2. Nothing is written in either case.
- [ ] A valid spec writes, per resource `<name>` (the resource name in kebab case, e.g. `author`):
      `src/shared/<name>.ts`, `src/db/<name>-schema.ts` and `src/server/<name>-router.ts`; plus
      `package.json`, `tsconfig.json`, `drizzle.config.ts`, the shared runtime files and `test/app.test.ts`.
- [ ] It then runs `npm install`, writes the migration SQL into `drizzle/` with drizzle-kit, runs strict
      `tsc` over the app and runs the generated tests. If any step fails it prints `GATE FAILED (<step>):`
      and the step's output, and exits 3.
- [ ] On success it prints `ok: <N> resources, strict tsc clean, generated tests passed -> <outDir>` and
      exits 0.
- [ ] Rendering is deterministic: the CLI renders twice and fails if the two results differ.

### Story 4: The generated app keeps v2's HTTP contract

**As a** caller of a generated app, **I want** the same HTTP behaviour v2 guarantees, **so that** requests
v2 met are still met.

- [ ] `npm start` in the app starts the server on the port in `PORT` (3000 when unset), and answers any
      unknown route, including `GET /`, with 404 and `{"error": "..."}`.
- [ ] `POST /<path>` creates a row and returns 201 with the row, including a server-made string `id`;
      fields with a `default` take it when left out.
- [ ] `GET /<path>/:id` returns 200 with the row; `GET`, `PUT`, `PATCH`, `DELETE` and counter actions on an
      unknown id return 404 with `{"error"}`. Any string is accepted as an id (`/todos/nope` is 404, not 400).
- [ ] Invalid input returns 400 with `{"error": "<message>"}`: a missing required field, a wrong type, an
      integer field given `1.5`, a number outside `min`/`max`, a bad email, a required string that is blank
      after trimming, a body that is not a JSON object, an immutable field sent to `PUT` or `PATCH`, a ref
      field that names no existing parent row.
- [ ] `PUT` needs every required field and every field with a default (an immutable field may be left out);
      optional fields left out are cleared. `PATCH` changes only the fields sent.
- [ ] `DELETE` returns 204 with no body; the row is gone afterwards.
- [ ] 409 with `{"error"}` for: a duplicate value in a `unique` field (on create, replace and update; a row
      may keep its own value), deleting a parent that still has `restrict` children, and a counter that would
      pass its floor or ceiling (the value is left unchanged).
- [ ] Deleting a parent with `cascade` children deletes the children too.
- [ ] `list` returns an array; with `filters`, `?<field>=<value>` keeps exact matches (booleans as
      `true`/`false`, numbers as decimals); with `sort`, rows are ordered by that field
      (case-insensitively when asked); with `paginate`, `?limit=&offset=` returns `{items, total}`, the
      default limit applies when `limit` is left out, and a limit above the maximum or a value that is not a
      non-negative integer is 400.
- [ ] A ref with `nestedList` adds `GET /<parent path>/:id/<path>` listing that parent's rows (404 for an
      unknown parent).
- [ ] A counter adds `POST /<path>/:id/<action>` with `{"<input>": <integer>}`; a non-integer or missing
      input is 400; the updated row is returned with 200.

### Story 5: The database builds itself and enforces the rules

**As a** maintainer of a generated app, **I want** the app to own its database schema, **so that** a fresh
database is created from the spec and the database itself enforces unique and foreign-key rules.

- [ ] The generated app holds the migration SQL under `drizzle/` (written by drizzle-kit from the drizzle
      tables), with a `UNIQUE` constraint for each `unique` field and a `FOREIGN KEY ... ON DELETE RESTRICT`
      or `ON DELETE CASCADE` for each ref.
- [ ] On start the app applies the migrations to an embedded PGlite database before it listens; no external
      database or hand-written SQL is needed. With `PGLITE_DATA_DIR` set the data lives in that folder;
      unset, the database is in memory and starts empty.
- [ ] Two concurrent creates with the same unique value give exactly one 201 and one 409.
- [ ] The app's `package.json` has a `db:generate` script that rewrites the migrations with drizzle-kit, and
      running it again with no schema change adds no new migration file.

### Story 6: Prove the backend against the trial in one command

**As the** owner of the plan, **I want** `npm run accept:backend`, **so that** Phase 1's done-when is one
command.

- [ ] `npm run accept:backend` builds the repo, generates every target that has a `target.json` with the new
      generator into a fresh folder under `out/accept-backend/`, and runs that target's acceptance file
      against it.
- [ ] It prints one line per target (`<target>: <pass> passed, <fail> failed`) and a final total line
      `<P> passed, <F> failed`; on the current five targets the total is `27 passed, 0 failed`.
- [ ] It exits non-zero when any generation fails (the CLI's output is printed) or any test fails.
- [ ] `node trial/accept-backend.mjs <target> ...` runs only the named targets.

## Scope

In:
- `docs/adapter-manifest.md` (Phase 0).
- `targets/` with a README and eight subfolders, five of them wired to the trial.
- A new generator under `src/backend/` that reuses `validateApiSpec` (`src/http/spec.ts`) and
  `buildApiModel` (`src/http/generate.ts`) and emits per resource a zod module, a drizzle table and an
  Express router, plus a small hand-written runtime copied into every app.
- Migrations written by drizzle-kit at generation time and applied at startup on PGlite.
- The CLI `dist/backend/build.js` with v2's exit codes, and `npm run accept:backend`.

Not in scope:
- UI generator, stepper page objects, stepper `http` domain — Phase 2.
- `*.custom.ts` escape hatches and safe regeneration — Phase 3.
- The plain-agent comparison — Phase 4.
- The Python backend — Phase 5.
- Spec v3 (`ui`, `scope`, `enum`, `audit`/`createdBy`) — none of the five targets needs it.
- Specs and workflows for `booking`, `realworld`, `sky-brain-ids` — later phases; only `requests.md` now.
- eslint, vitest, jscpd and knip in generated apps — PLAN Phase 1 lists them, the brief's bar does not;
  the "no duplicated blocks" rule is checked by a generator unit test instead (see Decisions).
- Real Postgres through `DATABASE_URL` — a later switch (the runtime's `openDb()` is the one place to add it).
- Any change to v2 (`src/http/`, `dist/http/`) or to `trial/run-seeded.mjs`.

## Happy path

1. Agent runs `node dist/backend/build.js examples/http/blog.spec.json out/blog` → the CLI validates the
   spec, renders the files, runs `npm install`, `drizzle-kit generate`, strict `tsc` and `node --test` →
   prints `ok: 2 resources, strict tsc clean, generated tests passed -> .../out/blog`.
2. Person runs `PORT=4000 npm start` in `out/blog` → the app opens PGlite, applies `drizzle/*.sql`, listens.
3. `POST /authors {"name":"Ada"}` → 201 `{"id":"…","createdAt":"…","name":"Ada"}`.
4. `POST /posts {"authorId":"ghost","title":"T","body":"B"}` → 400 `{"error": "..."}` naming `authorId`
   (the foreign key refused it: Postgres 23503).
5. `DELETE /authors/<id>` while a post exists → 409 `{"error": "..."}` (the restrict foreign key refused it:
   Postgres 23001). Messages never contain SQL.
6. Owner runs `npm run accept:backend` → five targets generated and tested → `27 passed, 0 failed`.

## Edge cases

| Trigger | Expected behaviour | Handled in ticket |
|---|---|---|
| Body is not JSON | 400 `{"error"}` (not Express's HTML page) | 04 |
| Body is JSON but not an object (an array, `null`, a number) | 400 `{"error"}` | 05 |
| No body / no content-type on POST | treated as `{}`, so missing required fields give 400 | 05 |
| Unknown keys in the body | ignored (stripped by zod), as in v2 | 03 |
| Required string `"   "` | 400 | 03 |
| Ref field naming a missing parent (Postgres 23503 on insert/update) | 400 | 05 |
| Delete a parent with restrict children (Postgres 23001) | 409 | 05 |
| Duplicate unique value (Postgres 23505) | 409, also under concurrent creates | 05 |
| A check constraint fails (Postgres 23514; only reachable if validation were bypassed) | 400 | 05 |
| Counter result past floor/ceiling | 409, value unchanged (one conditional `UPDATE`) | 05 |
| Unparseable filter value, e.g. `?published=yes` | 200 with no matching rows, as in v2 | 05 |
| `limit=101` (max 100), `limit=-1`, `limit=abc`, `offset=1.5` | 400 | 05 |
| Unknown route, including `GET /` | 404 JSON | 04 |
| Rows created in the same millisecond | list order stays stable (tie broken by `id`) | 05 |
| CLI run twice into the same folder, spec unchanged | no new migration file | 04 |
| `npm install` fails (no network) | `GATE FAILED (npm install)`, exit 3 | 04 |
| Unexpected error in a handler | 500 `{"error":"internal error"}`, details only in the server log | 04 |

## Design

```
 spec.json ──► validateApiSpec ──► buildApiModel ──► ApiModel (src/http, reused)
                     │ errors                           │
                     ▼                                  ▼
               "- msg", exit 2            renderBackend(model): Map<path,text>
                                            ├─ render-zod      src/shared/<n>.ts
                                            ├─ render-drizzle  src/db/<n>-schema.ts, schema.ts
                                            ├─ render-express  src/server/<n>-router.ts, app.ts
                                            ├─ render-tests    test/app.test.ts
                                            └─ backend-runtime/* copied as is
                                                        │ write
                                                        ▼
            npm install ─► drizzle-kit generate ─► tsc (strict) ─► node --test
                  │ any step fails: "GATE FAILED (<step>)", exit 3
                  ▼
            app: npm start ─► openDb(): PGlite + migrate(drizzle/) ─► Express on PORT
```

Generated app layout (`<n>` is the resource name in kebab case):

```
package.json        type module; scripts start, test, typecheck, db:generate; pinned deps
tsconfig.json       strict, noUncheckedIndexedAccess, nodenext, noEmit, skipLibCheck
drizzle.config.ts   dialect postgresql, schema src/db/schema.ts, out drizzle
drizzle/            migration SQL + meta (written by drizzle-kit at build)
src/shared/<n>.ts   zod create/replace/update schemas + z.infer types   (generated)
src/db/<n>-schema.ts  pgTable with id(), createdAt(), columns, FK, checks (generated)
src/db/schema.ts    re-exports every table                              (generated)
src/server/<n>-router.ts  Express router for one resource                (generated)
src/server/app.ts   createApp(db): mounts every router + runtime handlers (generated)
src/db/columns.ts   id(), createdAt()                                   (runtime)
src/db/client.ts    openDb(): PGlite + drizzle + migrate                (runtime)
src/server/http.ts  HttpError, validate(), notFound, errorHandler       (runtime)
src/server/list.ts  pageParams(), filter value parsing                  (runtime)
src/server/main.ts  openDb() then createApp(db).listen(PORT)            (runtime)
test/app.test.ts    generated contract tests on an in-memory database   (generated)
```

Runtime files live in the repo as real TypeScript under `backend-runtime/` (outside the repo's `src`, so the
repo's commonjs build does not compile them) and are copied into every app, where the app's strict `tsc`
checks them.

### Decisions

- **Where the new generator lives** — options: a new folder `src/backend/` beside v2; extending
  `src/http/generate.ts`. Chosen: `src/backend/`. Why: the brief keeps v2 and the trial scripts working
  (`trial/run-seeded.mjs` imports `dist/http/spec.js`); a separate folder cannot break them.
- **Reuse v2's model** — options: import `buildApiModel` from `src/http/generate.ts`; write a new IR.
  Chosen: import it. Why: it already orders parents before children, turns refs into required string fields
  and links children; nothing the new adapters need is missing.
- **Runtime as files or strings** — options: real `.ts` files in `backend-runtime/` copied into the app;
  template strings inside the generator like v2's `RUNTIME`. Chosen: real files. Why: they are code a
  person reads and edits, and every generated app type-checks them; strings hide errors until generation.
- **Router style** — options: explicit Express handlers per resource that call small runtime helpers;
  one generic `crudRouter(config)` factory with per-resource config only. Chosen: explicit handlers.
  Why: PLAN's convention is one readable router per resource ("validate(), drizzle queries"); the
  helpers (`validate`, `findOr404`, `pageParams`, the error handler) remove the repeated blocks.
- **Duplicate check without jscpd** — options: a generator unit test that fails when two generated
  per-resource files share a run of 6 or more identical non-blank lines; install jscpd in every app.
  Chosen: the unit test. Why: the brief asks for no duplicated blocks, not for jscpd; the test needs no
  install or network.
- **Generated tests run on node:test** — options: `node --test` (as v2); vitest (PLAN). Chosen: node:test.
  Why: no extra install per app, and Node 22 runs `.ts` directly; vitest can come with the Phase 2 gate.
- **Ids** — options: `text` primary key filled with `crypto.randomUUID()`; a `uuid` column. Chosen: text.
  Why: the acceptance tests call `/todos/nope`, which must be 404; a `uuid` column makes Postgres reject
  `nope` (invalid input syntax) before the lookup.
- **Numbers** — `number` fields are `doublePrecision`, `integer` fields are `integer`, so JSON gets numbers
  back (a `numeric` column comes back from the driver as a string).
- **Database error mapping** — the brief says "23505/23503 to 409". The spike (see map.md) showed that
  `ON DELETE RESTRICT` raises **23001** (restrict_violation), and a bad ref on insert raises **23503**, which
  the blog acceptance test requires to be **400**. Chosen: 23505 → 409, 23001 → 409, 23503 → 400,
  23514 → 400. Drizzle wraps the driver error, so the code is read from `error.cause.code`.
- **Counters** — options: one conditional `UPDATE ... SET f = f + $delta WHERE id = $id AND f + $delta`
  within bounds `RETURNING *`, then a lookup to tell 404 from 409 when no row came back; read, check, write.
  Chosen: the conditional update. Why: atomic, so the floor holds under concurrent adjusts.
- **Where drizzle-kit runs** — options: as a devDependency of the generated app, run by the CLI after
  `npm install` (`npm run db:generate`); as a devDependency of this repo pointed at the app. Chosen: the
  app. Why: the app owns its database and can regenerate its migrations on its own, as a real project
  would; the repo keeps no new dependencies. (Brief Unsure line kept: drizzle-kit runs at generation time.)
- **Database location** — options: in memory unless `PGLITE_DATA_DIR` is set; a `./data` folder by default.
  Chosen: in memory by default. Why: matches v2 (data in memory), keeps every start fresh so the
  acceptance tests' fixed values (`isbn: 'dup-1'`, `sku: 'DUP'`) do not collide with an earlier run, and the
  env var gives persistence when wanted. Overrule here if a folder should be the default.
- **Strict tsc and library types** — the app's `tsconfig.json` is `strict` + `noUncheckedIndexedAccess`
  with `skipLibCheck: true`. Why: the spike showed drizzle-orm 0.45.4's and PGlite 0.6.1's own `.d.ts` files
  fail a full lib check (missing `gel`, `mysql2`, Emscripten types); `skipLibCheck` checks all generated and
  runtime code strictly and skips only `node_modules`.
- **Which tsc** — the app's own `typescript` devDependency (`node_modules/.bin/tsc` in the app), so the app
  type-checks the same way on its own; v2's `--typeRoots` trick is not needed.
- **Email rule** — options: v2's regex `^[^\s@]+@[^\s@]+\.[^\s@]+$` through `z.string().regex()`;
  `z.email()`. Chosen: v2's regex. Why: the brief asks for v2's behaviour; zod's email rule accepts and
  rejects a different set of strings.
- **Optional fields in responses** — an unset optional field comes back as `null` (the drizzle row as is),
  where v2 left the key out. Callers that read the field see "no value" either way; the trial tests do not
  depend on it.
- **books and contacts in `targets/`** — options: their own `targets/books` and `targets/contacts`; one
  `targets/trial/` folder. Chosen: their own folders. Why: one subfolder per sample keeps every target the
  same shape, and the accept script needs no special case.
- **Wiring targets to specs** — `target.json` points at the existing spec and acceptance file instead of
  copying them, so there is one copy of each.
- **Rejected:** a generic CRUD factory (above), a repo-level drizzle-kit, jscpd/knip/eslint/vitest in the
  gate, a `uuid` id column, `numeric` columns, a read-check-write counter.

## Interfaces

**CLI** `node dist/backend/build.js <spec.json> <outDir>` (after `npm run build`). Exit codes: 0 ok, 1 usage,
2 invalid spec (messages on stdout as `- <message>`), 3 gate failed (`GATE FAILED (<step>):` on stderr,
step one of `npm install`, `drizzle-kit`, `tsc`, `generated tests`).

**Library** (`src/backend/`, compiled to `dist/backend/`):
- `renderBackend(model: ApiModel): Map<string, string>` in `src/backend/render.ts` — every file of the app
  except `drizzle/` and `node_modules/`, paths relative to the app folder.
- `renderZod(r, model)`, `renderDrizzle(r, model)`, `renderRouter(r, model)`, `renderTests(model)` — one
  file's text each.

**Generated app**:
- `npm start` → `node src/server/main.ts`; env `PORT` (default 3000), `PGLITE_DATA_DIR` (default in memory).
- `npm test` → `node --test test/`; `npm run typecheck` → `tsc -p tsconfig.json`;
  `npm run db:generate` → `drizzle-kit generate`.
- `createApp(db)` exported from `src/server/app.ts`; `openDb(dataDir?)` from `src/db/client.ts`.
- HTTP routes per resource with path `p` (only the declared operations): `POST /p` (always), `GET /p`,
  `GET /p/:id`, `PUT /p/:id`, `PATCH /p/:id`, `DELETE /p/:id`, `GET /<parent>/:id/p` (nestedList),
  `POST /p/:id/<action>` (counter). Errors are `{"error": "<message>"}`.
- Pinned dependencies: `express` 5.3.0, `zod` 4.6.7, `drizzle-orm` 0.45.4, `@electric-sql/pglite` 0.6.1;
  dev: `drizzle-kit` 0.31.11, `typescript` 5.9.3, `@types/node` 24.19.4, `@types/express` 5.0.6.

**Targets**: `targets/<name>/requests.md`; `targets/<name>/target.json` = `{"spec": string, "acceptance": string}`,
repo-relative paths.

**Accept script**: `npm run accept:backend` = `npm run build && node trial/accept-backend.mjs`; optional
target names as arguments; output and exit code as in Story 6.

## Migration and compatibility

Nothing existing changes behaviour. v2 (`src/http/`, `dist/http/`), `trial/run-seeded.mjs`, `npm run build`
and `npm run gate` keep working. The repo gains no runtime or dev dependency: the house-stack packages are
installed inside each generated app. `package.json` gains one script, `accept:backend`.

## Risks

- **Network for `npm install`** — every generation installs packages. Checks that generate an app carry a
  `needs network` line; the CLI reports a failed install as exit 3, not a crash.
- **drizzle-kit output is not deterministic** (the journal's `when` timestamp, the snapshot id) — the
  determinism check covers rendered files only; `drizzle/` is produced by the gate, like `node_modules/`.
- **Startup time** — the harness waits 60 s; the spike applied migrations in under 2 s.
- **Library upgrades** — versions are pinned exactly in the generated `package.json` and named in the manifest.
- **Hostile input reaches the runtime** — `backend-runtime/http.ts` and the routers are level 3 tickets.
