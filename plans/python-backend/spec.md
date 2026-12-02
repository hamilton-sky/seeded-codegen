# Python backend (house stack, Phase 5) — Spec

## Problem

`docs/PLAN-house-stack.md` promises that one spec produces two backends: the TypeScript one (Express, zod,
drizzle on PGlite), built in Phases 1 to 3, and a Python one (FastAPI, Pydantic, SQLAlchemy, Alembic), Phase 5.
Today only the first exists. `node dist/backend/build.js <spec.json> <outDir> [--ui <name>]` always writes the
TypeScript app, so a person or model who wants a Python service cannot get one from the same spec, and the plan's
claim that the spec and typed model (`src/http/generate.ts` `buildApiModel`) are language-neutral is unproven.

Phase 5 is the plan's last phase in the user's order of work (2026-12-01: Phase 4 run 2, then Phase 5, then a
SOLID review, docs and a final held-out trial; "go as fast as possible along the plan"). The plan's done-when for
it: the **same** stepper workflows pass against the Python backend with no change.

## Goal and the bar

`build` takes `--backend python` (TypeScript stays the default, and a target's `target.json` may name its
backend). With it, the generator writes a FastAPI + Pydantic v2 + SQLAlchemy 2 + Alembic app on Python 3.13
with the same HTTP contract as the TypeScript app, the same escape hatches in Python (`*_custom.py` hooks and
custom actions, safe regeneration, the layout check), and, with `--ui`, the same React UI (in the spec's `ui` kit,
theme and motion, since main's PR #12) and stepper site, byte for byte. The generated Python app passes its own gate: ruff, mypy and generated pytest
contract tests.

**The bar** (ticket 05 runs all of it):

- `node trial/accept-backend.mjs --backend python` prints `66 passed, 0 failed` (all 8 targets: todo, books,
  contacts, inventory, blog, booking, orders, projects), with no change to `trial/acceptance/`.
- `node trial/accept-ui.mjs --backend python` prints a last line starting
  `accept:ui: 9 workflows passed, 0 failed`, with no change to `targets/*/workflows/` or to any UI file the
  generator renders.
- `node trial/accept-regen.mjs --backend python` prints a last line starting `accept:regen: ok` (a spec change
  after an edit to a `*_custom.py` file regenerates the Python app without losing the edit).
- Every generation above passes the Python gate (ruff, mypy, the generated pytest tests); `build` exits 3
  otherwise, so the three lines above cannot print without it.
- The TypeScript suites are unchanged and pass: the commands.md Test command prints `# fail 0`, and
  `npm run accept:backend`, `npm run accept:ui` and `npm run accept:regen` pass as before.
- `.github/workflows/ci.yml` runs the three Python modes, and CI is green on the pull request.

## Stories

### Story 1: Generate a Python backend with one flag

**As a** person or model with a spec, **I want** `build` to write a Python app when I ask for one, **so that**
one spec serves either stack.

Story 1 to Story 3 are about a backend-only app (no `--ui`) for a spec without hooks or actions; hooks and
actions are Story 4, the UI is Story 6.

- [ ] `node dist/backend/build.js <spec.json> <outDir> --backend python` writes the Python app, gates it and
  prints one line starting `ok: ` that names the resource count and says `Python`, then exits 0.
- [ ] `--backend typescript` and no `--backend` at all both write exactly what `build` writes today
  (`src/render-golden.test.ts` still passes unchanged).
- [ ] `--backend` with any other value, or given twice, exits 1 with the usage line, which now reads
  `usage: build <spec.json> <outDir> [--ui <name>] [--backend typescript|python] [--force]`.
- [ ] An invalid spec exits 2 with the same `- ` lines as today and writes nothing, whatever the backend.
- [ ] A failing gate step prints `GATE FAILED (<step>):` with the step's output and exits 3; the Python steps are
  `python venv`, `pip install`, `alembic`, `ruff`, `mypy` and `pytest` (the `--ui` steps are Story 6).
- [ ] The app starts with `npm start` in its folder (the way `trial/acceptance/harness.mjs`, `trial/accept-ui.mjs`
  and `trial/stepper.mjs` start every app), listening on `PORT`; a `PORT` that is not a whole number from 0 to
  65535 makes it exit 1 with the message the TypeScript app prints.
- [ ] A `target.json` may hold `"backend": "python"` or `"backend": "typescript"`; `trial/accept-backend.mjs`
  builds that target with it unless `--backend` is given, which wins for every target. A target with no `backend` key is TypeScript, so every shipped target behaves as today.
  Any other value is that target's error line (`<file>: "backend" must be "typescript" or "python"`), counted as
  failed, and the other targets still run.
- [ ] `node trial/accept-backend.mjs --backend <other>` exits 1 naming the two backends, before it generates
  anything.

### Story 2: The Python app keeps the HTTP contract

**As** the UI, the stepper workflows and the acceptance tests, **I want** the Python app to answer every request
the way the TypeScript app does, **so that** none of us changes.

- [ ] Same routes, per resource and only for its declared operations: `POST /<path>` (201 and the row),
  `GET /<path>` (an array, or `{"items": [...], "total": N}` with `paginate`), `GET /<path>/:id`,
  `PUT /<path>/:id` (optional fields left out are cleared to `null`), `PATCH /<path>/:id`, `DELETE /<path>/:id`
  (204, empty body), `GET /<parent>/:id/<child path>` for a `nestedList` ref, `POST /<path>/:id/<counter action>`.
- [ ] A row is JSON with the spec's field names (camelCase, refs included), `id` (a string) and `createdAt` (an
  ISO 8601 UTC string, as the TypeScript app's); an optional field never set is `null`, never left out.
- [ ] Lists come back in creation order (`createdAt`, then `id`), or by the spec's `sort` field first
  (`caseInsensitive` compares lower case); `?limit=&offset=` and exact-match filters behave as
  `backend-runtime/list.ts` does, including its messages.
- [ ] Every error body is `{"error": "<message>"}`. The 400 messages are the zod output's, first failing rule
  first, fields in declaration order (fields, then refs): `<f> is required`, `<f> must be a string`,
  `<f> must be a number`, `<f> must be true or false`, `<f> must not contain a NUL character`,
  `<f> must be at most 800 characters` (unique strings), `<f> must not be blank`, `<f> must be an email`,
  `<f> must be a date written YYYY-MM-DD`, `<f> must be one of <a, b, c>`, `<f> must be an integer`,
  `<f> must be at least <n>`, `<f> must be at most <n>` (integers bounded to 32 bits as zod does),
  `<f> cannot be changed`, `the body must be a JSON object`, `the body is not valid JSON`; a counter's
  `<input> must be an integer`. Unknown body keys are ignored.
- [ ] 404: `<Name> not found` for an unknown id (on every route that takes one), `not found` for any path or
  method the app does not serve (never a 405). 409: `<f> must be unique`; `the row still has <child path>; delete
  them first` (restrict); `<f> cannot go below <floor>` / `<f> cannot go above <ceiling>` (counter, row
  unchanged). 400: `<f> does not match an existing row in <parent path>` (a ref to a missing row).
- [ ] A cascade ref's children go with their parent: after `DELETE /<parent path>/:id` answers 204,
  `GET /<child path>/:childId` of each of its children answers 404.
- [ ] The database itself holds the rules, not only the router. Started with `SQLITE_PATH=<file>`, the app
  creates its tables in that file: table `<path>` with `-` as `_` (`order-lines` → `order_lines`), columns `id`
  (text primary key) and `created_at`, then each field and ref in snake case (`roomId` → `room_id`). With the app
  stopped, raw SQL on that file through Python's `sqlite3` with `PRAGMA foreign_keys = ON` is refused with
  `sqlite3.IntegrityError` for: an `INSERT` repeating a `unique` column's value; an `INSERT` whose ref column names
  no parent `id`; a `DELETE` of a parent that a `restrict` ref's child row still names; an `INSERT` with a value
  below `min` or above `max` (constraint `<table>_<column>_min` / `_max`). A `DELETE` of a parent removes the rows
  of its `cascade` children.
- [ ] No response body ever holds a stack trace, SQL or a driver message; anything unexpected is
  `500 {"error": "internal error"}` and is logged.

### Story 3: The generated Python app passes its own gate

**As** the person who will maintain the app, **I want** it to pass a Python quality gate, **so that** the code is
held to the same bar as the TypeScript app's strict tsc and tests.

- [ ] The gate creates `<outDir>/.venv` with `CODEGEN_PYTHON` (default `python3.13`), installs the pinned
  `requirements.txt`, and runs: Alembic (bring a scratch database to head, `alembic check`, and
  `alembic revision --autogenerate` only when the schema changed), `ruff check`, `mypy` (strict, as
  `pyproject.toml` configures it), and `pytest`.
- [ ] `tests/test_app.py` is generated from the same model as the TypeScript `test/app.test.ts`, one pytest test
  per TypeScript test: for any spec without hooks or actions, the set of docstrings of the `test_*` functions in the
  Python app's `tests/test_app.py` equals, word for word, the set of titles of the `test(...)` calls in the
  TypeScript app's `test/app.test.ts` generated from the same spec, both without `--ui` (the `--ui` tests are
  Story 6). Each of those pytest tests passes in the gate (`pytest` reports no failure and no skip).
- [ ] Every generated Python file and every runtime file passes ruff and mypy as generated (the `*_custom.py`
  stubs are Story 4).

### Story 4: Hooks, custom actions and safe regeneration in Python

**As** a person whose rules the spec cannot express, **I want** to write them in Python next to the generated
code, **so that** they run with the write and survive regeneration.

- [ ] For a resource that declares hooks or actions, the generator writes `server/<module>_custom.py` once, as a
  stub (`wrote stub: <path>`), and never writes it again. A stub hook does nothing; a stub action answers
  `501 {"error": "<name> is not implemented: write it in server/<module>_custom.py"}`. Every stub passes ruff
  and mypy as written, so a spec with hooks and actions passes the gate before anyone edits a stub.
- [ ] The router calls each declared hook where the TypeScript router does (§ Interfaces), and adds
  `POST /<path>/:id/<action>` per action (404 before the handler for an unknown id). The hook or action and its
  write run in one transaction whose connection is `ctx.db`; an `HttpError` raised anywhere in it, an after-hook
  included, answers that status and undoes every write of the request.
- [ ] Two requests that each check and write (two overlapping bookings, two orders placed at once for stock that
  covers one) never both succeed.
- [ ] Regeneration keeps `*_custom.py` files and `.codegen-keep` paths, refuses (exit 4) to overwrite a generated
  file edited by hand unless `--force`, deletes generated files the new spec no longer produces, and prints
  `note:` for a `server/*_custom.py` no resource uses any more, as for the TypeScript app.
- [ ] `node dist/backend/check-layout.js <appDir>` passes on a fresh Python app, treats `*_custom.py` as custom
  and the Python tool output (`.venv/`, `migrations/versions/`, `__pycache__/` and `*.pyc` at any depth,
  `.mypy_cache/`, `.ruff_cache/`, `.pytest_cache/`) as ignored, and fails (exit 5) on an edited generated file or a
  stray file, as today.
- [ ] `node trial/accept-regen.mjs --backend python` prints `accept:regen: ok — ...`.

### Story 5: Every target's HTTP acceptance passes on Python

**As** the plan's judge, **I want** each wired target's acceptance file to pass against its Python app,
**so that** the contract is proven on real requests, not only on generated tests.

- [ ] `targets/<t>/custom-python/` exists for exactly the targets that have `targets/<t>/custom/` (booking, orders
  and inventory: main's PR #14 moved projects' rules into its spec, and projects has neither folder now), and holds
  their Python counterparts (the same rules, laid out as in the Python app: `server/<module>_custom.py`).
- [ ] `node trial/accept-backend.mjs --backend python [<target> ...]` generates each target with
  `--backend python` into `out/accept-backend-python/<t>/app/` (copying `custom-python/` first when the spec
  declares hooks or actions), runs the layout check and the target's acceptance file, and prints the same
  per-target and total lines as today; all 8 targets give `66 passed, 0 failed`.

### Story 6: The same UI and stepper workflows on the Python backend

**As** a user of the generated UI, **I want** it to work unchanged on the Python backend, **so that** the backend
is a choice, not a rewrite.

- [ ] With `--backend python --ui <name>` and the spec's `ui` (kit, theme, motion) as given, every UI file the
  TypeScript `--ui` app has under `src/web/`, `stepper-site/` and `vendor/` (the kit tarball, when `KITS[kit].tarball`
  is set), plus `ui-pages.json`, `vite.config.ts`, `tsconfig.web.json`, `test/ui-components.test.ts`,
  `test/web-api.test.ts`, `test/web-cache.test.ts`, `test/web-form.test.ts`, `test/web-router.test.ts` and
  `test/web-store.test.ts`, is byte-equal to it, and so are the `src/shared/*.ts` and `src/db/*.ts` files the pages import their types and
  schemas from. `test/app.test.ts` and `test/web-serve.test.ts` test the Express server and are not in the Python
  app; two pytest files take their place.
- [ ] With `--ui`, the gate adds `npm install`, `tsc (web)`, `vite build` and `web tests` (the `node --test` run of
  the app's `test/*.test.ts`) before `pytest`, each named in `GATE FAILED (<step>):` when it fails, and the `ok:`
  line names the UI as the TypeScript one does (`UI "<name>" built`).
- [ ] With `--ui` on both backends and a spec without hooks or actions: the set of docstrings of the `test_*`
  functions in the Python app's `tests/test_app.py` equals, word for word, the set of `test(...)` titles in the
  TypeScript app's `test/app.test.ts`; and the Python app's `tests/test_web.py` (only in a `--ui` app) has one
  `test_*` function per `test(...)` title in `web-runtime/test/web-serve.test.ts`, its docstring that title word
  for word. All of them pass in the gate.
- [ ] `GET /` redirects to `/ui/`; `/ui/` serves the built UI (`dist/web`); a GET for a client route with no file
  extension gets `index.html`; a missing asset, a path that tries to leave `dist/web`, and everything when the UI
  is not built are the JSON 404.
- [ ] `node trial/accept-ui.mjs --backend python [<target> ...]` builds each target with `--backend python --ui
  <t>` into `out/accept-ui-python/<t>/app/` (copying `custom-python/` first), runs `targets/<t>/workflows/*.json`
  and takes the screenshots into `out/screenshots-python/<t>/`; it prints the same lines as today and the last
  line starts `accept:ui: 9 workflows passed, 0 failed`. Without `--backend`, a target's `target.json` `backend`
  decides, as for `accept-backend.mjs` (Story 1), and any other value is that target's error line;
  `--backend <other>` exits 1 naming the two backends before anything is built.

## Scope

In:
- `--backend typescript|python` on `build`, the optional `backend` key in `target.json`, and `--backend python`
  on `trial/accept-backend.mjs`, `trial/accept-ui.mjs` and `trial/accept-regen.mjs` (with npm scripts
  `accept:backend:python`, `accept:ui:python`, `accept:regen:python`).
- Python emitters from `buildApiModel`: Pydantic models, SQLAlchemy tables, FastAPI routers, the Alembic setup,
  generated pytest tests, `*_custom.py` stubs; a hand-written `python-runtime/` copied into apps as
  `backend-runtime/` is.
- Python counterparts of the targets' custom files (booking, orders, inventory); the regeneration manifest, `.codegen-keep` and
  check-layout for Python apps; CI jobs; README, `targets/README.md` and `docs/adapter-manifest.md`.

Not in scope:
- Any change to the TypeScript backend's output or behaviour (held by `src/render-golden.test.ts`).
- A Python frontend; the UI stays the React UI `renderWeb` writes, in the spec's kit.
- A trial cell or a model run against the Python backend: the final held-out trial is a later feature.
- The `realworld` and `sky-brain-ids` targets (no spec yet), and authentication.
- A server database (Postgres) for the Python app: SQLite only (see Decisions).

## Happy path

1. `node dist/backend/build.js targets/booking/spec.json out/b --backend python` (with
   `targets/booking/custom-python/` copied into `out/b` first) → validates the spec, renders the Python app,
   writes it through the regeneration plan, creates `out/b/.venv`, installs the pins, autogenerates the first
   Alembic migration, runs ruff, mypy and pytest → prints `ok: 2 resources, Python backend ... -> out/b`.
2. `PORT=8080 npm start` in `out/b` → applies the migrations to an in-memory SQLite database and listens →
   `POST /rooms {"name": "Blue"}` answers `201` with `{"id": ..., "createdAt": ..., "name": "Blue"}`.
3. Two overlapping `POST /bookings` sent at once → the custom `before_create` hook checks for an overlap inside
   the request's transaction → one `201`, one `409 {"error": "the room is already booked for some of these dates"}`.
4. The spec gains a field; `build` runs again → the edited `server/booking_custom.py` is untouched, the changed
   generated files are rewritten, a second Alembic revision adds the column.

## Edge cases

| Trigger | Expected behaviour | Handled in ticket |
|---|---|---|
| `--backend ruby`, or `--backend` twice | exit 1, usage line | 01 |
| Python 3.13 not found (or `CODEGEN_PYTHON` names something older) | `GATE FAILED (python venv):` saying which interpreter and that 3.13 is needed, exit 3 | 01 |
| A body with `NaN`, `Infinity` or `-Infinity` (Python's json accepts them, JSON does not) | 400 `the body is not valid JSON` | 01 |
| JSON nested deeper than the parser can take | 400 with a JSON error, never 500 | 01 |
| A body over 102400 bytes (express.json's default limit) | 413 `the body is too large` | 01 |
| A body with a `content-encoding` the app cannot decode | a 4xx JSON error, never 500 | 01 |
| No body, or a body without a JSON content type | read as `{}` (then the required-field 400s), as Express does | 01 |
| `true` for a number or integer field (Python's `bool` is an `int`) | 400 `<f> must be a number` | 01 |
| `1.0` or `1e2` for an integer field | accepted as 1 and 100 (JSON cannot tell them apart; zod accepts them) | 01 |
| An integer literal too large for a float or for SQLite, for a field or a counter input | the field's 400 (`must be a number` / `must be at most`), or the counter's 409; never 500 | 01 |
| `null` for an optional field | 400 `<f> must be a <type>`, as zod (`.optional()` does not take `null`) | 01 |
| A string with a lone surrogate (`"\ud800"`), which SQLite cannot encode | 400 with a JSON error, never 500 | 01 |
| `"2031-01-01\n"` for a date, `"a@b.c\n"` for an email, non-ASCII digits in a date | refused, as the JS regexes refuse them (Python's `$` and `\d` differ) | 01 |
| `0000-01-01` for a date | accepted, as the TypeScript app accepts it | 01 |
| `?price=7.0` on a number filter, `?done=yes` on a boolean filter | matches nothing, as `backend-runtime/list.ts` | 01 |
| An id holding NUL in the URL, or one that cannot be percent-decoded | 404 for NUL, 400 `the URL is not valid` for a bad escape, as Express | 01 |
| A method a resource does not have (`PATCH` on a resource without `update`) | 404 `not found`, not 405 | 01 |
| A resource or field name that is a Python keyword or clashes with a Pydantic attribute (`Class`, `from`, `json`) | the app generates and passes the gate; JSON names are unchanged | 01 |
| An action name that is a Python keyword (`"pass"`) | its Python function takes a trailing `_` (`pass_`); the route is unchanged | 03 |
| Two overlapping bookings, or two orders placed at once, sent together | one succeeds, one 409; stock taken once | 03 |
| A hook raises something other than `HttpError` | 500 `internal error`, the write undone, the error logged | 03 |
| Regenerating with a spec that no longer declares hooks for a resource whose `_custom.py` exists | `note:` line; the file is left as it is | 03 |
| A Python app regenerated with `--backend typescript` (or the reverse) | the regeneration plan replaces the listed, unedited files of the other stack; custom files stay | 03 |
| A spec change that only moves a field's `min`/`max` | Pydantic enforces the new bound at once; the database check of an existing database is not migrated (Alembic does not compare CHECK expressions) | 01 |
| `GET /ui/../package.json` (encoded or not) | JSON 404, no file outside `dist/web` | 04 |
| `--backend python --ui` before `vite build` ran | `/ui/` answers the JSON 404 | 04 |

## Design

```
spec.json ──► validateHouseSpec ──► buildApiModel
                                         │
                 ┌───────────────────────┴───────────────────┐
     --backend typescript (default)              --backend python
                 │                                           │
  renderBackend (unchanged)           renderPythonBackend(model, {ui})
  [+ renderWeb]                       models/ tables/ routers/ app.py
                 │                    tests/test_app.py, alembic, pins,
                 │                    python-runtime/ copied as is
                 │                    [+ renderWeb's UI files, kept TS
                 │                       types, minus Express ones]
                 │                                           │
                 └──────────► planRegen / applyRegen ◄───────┘
                              (.codegen-manifest.json, custom files:
                               *.custom.ts or *_custom.py)
                                         │
              TS gate: npm, drizzle,     │   Python gate: venv, pip,
              tsc, node --test           │   alembic, ruff, mypy,
                                         │   [npm, tsc web, vite, node
                                         │    --test web], pytest
                                         ▼
                        ok: ... (exit 0)  │  GATE FAILED (<step>) (exit 3)

 npm start ──► .venv/bin/python -m server.main ──► uvicorn(PORT)
   request ──► FastAPI router ─ DB lock ─► one transaction ──► SQLite
                  │ hooks / actions (ctx.db = that connection)
                  └─ IntegrityError ──► 409 / 400 {"error"}
```

The Python app's layout (paths relative to the app folder):

```
package.json            scripts.start runs .venv/bin/python -m server.main (+ the UI build with --ui)
pyproject.toml          ruff, mypy (strict) and pytest settings
requirements.txt        the pins below, == only
alembic.ini, migrations/env.py, migrations/script.py.mako     generated
migrations/versions/    written by the gate's alembic autogenerate (tool output, like drizzle/)
server/__init__.py, server/app.py (create_app), server/models/, server/tables/, server/routers/   generated
server/main.py, server/db.py, server/http.py, server/listing.py   python-runtime/, copied as is
server/hooks.py         python-runtime/optional/, only when some resource declares hooks or actions
server/web.py           python-runtime/optional/, only with --ui
server/<module>_custom.py   the person's (stub written once)
tests/test_app.py       generated pytest contract tests
tests/test_web.py       generated with --ui: the /ui serving tests (web-serve.test.ts's counterpart)
```

`<module>` is the resource name in snake case (`OrderLine` → `order_line`), with a trailing `_` when that is a
Python keyword.

### Decisions

- **Database: SQLite through SQLAlchemy, one connection, one lock.** Options: (a) SQLite in memory on one
  connection (`StaticPool`), every database request inside one process-wide lock; (b) a SQLite file with WAL and
  `BEGIN IMMEDIATE` per write, many connections; (c) Postgres. Chosen: (a). Why: it is what the TypeScript app
  already is — PGlite is one in-process connection on which transactions run one at a time
  (`backend-runtime/optional/hooks.ts`) — so the check-then-write hooks (booking overlap, orders placing) serialise
  the same way with no new failure mode, and no server or temp file is needed. `SQLITE_PATH` (unset: in memory)
  plays `PGLITE_DATA_DIR`'s part; the generated tests always use memory. Foreign keys are switched on for the
  connection (SQLite leaves them off), and the driver runs in PEP 249 mode (`autocommit=False`) so reads in a hook
  are inside the transaction. Evidence (local probe on SQLite 3.53.1, SQLAlchemy 2.1.9, 2026-12-02): a duplicate
  unique value raises `IntegrityError` with `sqlite_errorcode` 2067 `SQLITE_CONSTRAINT_UNIQUE` and the message
  `UNIQUE constraint failed: authors.name` (→ 409 naming the field); a missing parent on insert raises 787
  `SQLITE_CONSTRAINT_FOREIGNKEY` (→ 400; the message names no column, so the router checks refs itself first to
  name the field, as v2 did); a restricted delete raises 1811 `SQLITE_CONSTRAINT_TRIGGER` (→ 409, behind the
  router's own child check, as the TypeScript router does); a min/max check raises 275 `SQLITE_CONSTRAINT_CHECK`
  with the constraint name (→ 400 `<f> is out of range`). (b) is rejected: concurrency semantics unlike PGlite,
  busy timeouts and a file to manage; (c): the brief wants no server.
- **Sync routes.** Options: sync SQLAlchemy with `def` routes, or async SQLAlchemy with aiosqlite. Chosen: sync.
  FastAPI runs `def` routes in a threadpool, so the lock serialises them without blocking the event loop; custom
  code stays plain functions; one dependency fewer.
- **Migrations: Alembic autogenerate in the gate.** Options: (a) the gate brings a scratch SQLite file to the
  current head, runs `alembic check`, and runs `alembic revision --autogenerate` only when it reports a change,
  into `migrations/versions/` (tool output, like `drizzle/`); (b) the generator renders one migration from the
  model each time. Chosen: (a), the drizzle-kit counterpart: a spec change becomes a new incremental revision, so a
  `SQLITE_PATH` database upgrades instead of breaking. `env.py` uses `render_as_batch=True` (SQLite can ALTER
  little) and a naming convention on the metadata (autogenerate only matches named unique constraints). The app
  applies every revision at start on its own connection.
- **Type checker: mypy, strict.** Options: mypy or pyright. Chosen: mypy. It installs from PyPI into the app's
  venv like every other pin; the `pyright` PyPI package needs Node.js or downloads it at first run.
- **A venv per app.** Options: `<outDir>/.venv` per app, or one shared venv. Chosen: per app, the `node_modules/`
  counterpart: `npm start` finds `.venv/bin/python` in the app folder, two targets never share state, and a cold
  install of all pins took 7 s here (5 s from pip's cache).
- **`npm start` starts the Python app.** Options: the Python app ships a `package.json` whose `start` runs
  the venv's Python; or every harness learns to start Python apps. Chosen: the first. `harness.mjs`,
  `accept-ui.mjs` and `stepper.mjs` start apps with `npm start` and must not change.
- **The UI keeps its TypeScript type sources.** The generated pages import `src/shared/<n>.ts` (zod schemas,
  used for client-side validation at run time) and the row type from `src/db/<n>-schema.ts`. Options: (a) the
  Python `--ui` app carries those files, rendered by the existing `renderZod` and `renderDrizzle`, plus
  `src/db/columns.ts`, used only by the UI build; (b) render a UI-only types file and change the page imports.
  Chosen: (a): the UI stays byte-equal and the TypeScript output is untouched; (b) would change the UI for both
  backends. The app's `package.json` keeps `zod` and `drizzle-orm` for the web build only.
- **Python custom files for targets live in `targets/<t>/custom-python/`.** Options: beside the TypeScript ones
  in `custom/`, filtered by extension, or a sibling folder. Chosen: the sibling folder: the TypeScript runners keep
  copying `custom/` exactly as today.
- **One custom-file rule for both stacks.** Options: the layout check and the regeneration plan treat
  `*.custom.ts` and `*_custom.py` as custom everywhere, or the manifest records the backend. Chosen: the first;
  the manifest's bytes for a TypeScript app do not move. A `*_custom.py` in a TypeScript app is the person's file
  either way.
- **CI runs each accept job for both backends as a matrix.** Options: a matrix leg per backend, or three new
  jobs. Chosen: the matrix: one copy of each job's steps.
- **Business rules on Python were built outside the flow, after main was merged (b8f3ffe).** Main's PR #14 put
  business rules in the spec (`src/http/business.ts`; `ApiModel.allFields` is client fields only, beside
  `serverFields`, `sm`, `aggs`, `auth`, `jobs`, `webhooks`). Commits 9b05309, 8c5b979, e34e4db, 33581c9 and 98d6052
  (plus 47593ad, 1fc7cf5, bed8be8), reviewed by hand: the Python backend renders aggregates, computed, readOnly,
  stateMachine and whileParent (`src/backend/python/render-rules.ts`), and refuses the rest with exit 2
  (`PYTHON_FEATURES`); a computed field has a CHECK refusing what Postgres refuses, and both test renderers add a
  test for it (the only change to TypeScript output, in the generated tests of specs with computed fields;
  `src/render-golden.test.json` did not move); `targets/*/custom-python/` were re-ported, and projects has no custom
  code on either backend. Python `accept-backend` gives 66/66. Stories 5 and 6 and tickets 04 and 05 build on it.
- **The UI's look, packages and kit tarball come from the TypeScript path, unchanged.** Options: (a) the Python
  renderer calls `renderWeb(model, ui, checks, spec.ui)`, keeps its UI files, takes the UI dependencies from the
  `package.json` that call renders (minus the Express-only packages), and `build.ts`'s existing kit-tarball step
  (`KITS[uiOptions(spec.ui).kit].tarball`) runs for both backends; (b) a `BackendTarget` registry with a `WebHost`
  per backend (`docs/architecture-review.md` P1-1, P1-3). Chosen: (a): nothing in `src/web/` or `web-runtime/`
  moves, no composition logic is copied (the web files, `package.json` and tarball all come from the code that
  makes them for TypeScript), and (b) would restructure `src/web/render.ts` and `build.ts`, which this feature
  must not move.

Pins (`requirements.txt`; read from PyPI with `pip index versions` and installed together on Python 3.13.18,
2026-12-02): `fastapi==0.165.0` (with `starlette==1.10.0`), `pydantic==2.14.4`, `sqlalchemy==2.1.9`,
`alembic==1.20.1`, `uvicorn==0.55.0`, `ruff==0.17.6`, `mypy==2.4.1`, `pytest==9.2.0`, `httpx2==2.17.0` (FastAPI's `TestClient`
is Starlette's, which on 1.10 refuses to load without `httpx2`; map.md). The builder may add a transitive pin the install needs, `==` only.

## Interfaces

**CLI.** `node dist/backend/build.js <spec.json> <outDir> [--ui <name>] [--backend typescript|python] [--force]`,
options at most once each, in any order. Exit codes as today: 0 `ok: ...`, 1 usage, 2 spec, 3 gate, 4 regeneration
refused. With `--backend python`, a spec using a business rule the Python backend does not render (auth, owner,
permissions, jobs, webhooks: everything outside `PYTHON_FEATURES` in `src/backend/python/render.ts`) exits 2 with
one `- ` line naming them and `--backend typescript`, before anything is written. Env: `CODEGEN_PYTHON` (default `python3.13`), the interpreter the gate makes the venv with.

`node dist/backend/check-layout.js <appDir>`: unchanged interface; Python apps per Story 4.

**Accept runners.** `node trial/accept-backend.mjs [--backend typescript|python] [<target> ...]`,
`node trial/accept-ui.mjs [--backend typescript|python] [<target> ...]`,
`node trial/accept-regen.mjs [--backend typescript|python]`. Output folders with `python`:
`out/accept-backend-python/`, `out/accept-ui-python/`, `out/screenshots-python/`, `out/accept-regen-python/`.
Without `--backend`, a target's `target.json` `backend` decides, else TypeScript; output lines and exit codes are
as today. npm scripts: `accept:backend:python`, `accept:ui:python`, `accept:regen:python`.

**`target.json`.** `{"spec": "...", "acceptance": "...", "backend": "typescript" | "python"}`; `backend` optional.

**Renderer.** `renderPythonBackend(model: ApiModel, options?: { ui?: string; checks?: Check[]; uiOptions?: Partial<UiOptions> }): Map<string, string>`
in `src/backend/python/render.ts` (compiled to `dist/backend/python/render.js`): every file of the Python app
except tool output and the kit tarball (which `build.ts` adds, for both backends), with the UI files merged when `ui`
is given: `renderWeb(model, ui, checks, uiOptions)`'s, where `uiOptions` is the spec's `ui` as `build.ts` passes it
to the TypeScript side. `renderPythonCustomStubs(model): Map<string,
string>`: one `server/<module>_custom.py` per resource with hooks or actions.

**Running app.** `npm start` (needs `.venv/`, made by the gate). Env: `PORT` (default 3000), `SQLITE_PATH`
(unset: in memory).

**Custom file API** (`server/<module>_custom.py`; `<T>` is the resource name, e.g. `Booking`):

```python
from server.hooks import Change, CounterChange, HookContext, InputChange   # runtime, copied when needed
from server.http import HttpError                    # HttpError(status: int, message: str)
from server.models.booking import Booking, CreateBooking   # Pydantic v2; snake_case attributes, camelCase JSON
from server.tables.booking import bookings           # SQLAlchemy Table; columns named as in the TS app (room_id)

# HookContext(db=<sqlalchemy.Connection>): the transaction the hook and its write share.
# Change[I] = InputChange[I] (op "update" | "replace", input: I) | CounterChange (op "counter", action, delta)

def before_create(input: CreateBooking, ctx: HookContext) -> CreateBooking: ...       # POST, before the insert
def after_create(row: Booking, ctx: HookContext) -> None: ...                         # POST, after the insert
def before_update(row: Booking, change: Change[ReplaceBooking | UpdateBooking], ctx: HookContext) -> None: ...
                                                     # PUT, PATCH and counters, before the write
def after_update(row: Booking, before: Booking, ctx: HookContext) -> None: ...       # after the write
def before_delete(row: Booking, ctx: HookContext) -> None: ...                       # DELETE, before it
def cancel(row: Booking, body: object, ctx: HookContext) -> Booking: ...             # POST /bookings/:id/cancel
```

Only the hooks a resource declares are called. An action's function name is the action name in snake case
(`mark-done` → `mark_done`), with a trailing `_` when that is a Python keyword. `Booking.model_validate(result_row._mapping)`
builds a row model from a query result. `before_update`'s input type is `Never` when the resource has neither
`replace` nor `update`.

## Migration and compatibility

Nothing existing changes: `--backend` defaults to TypeScript, `target.json` without `backend` is TypeScript, and
the TypeScript render output is pinned by `src/render-golden.test.ts`. `check-layout` and the regeneration plan
only gain rules for paths a TypeScript app never has (`*_custom.py`, the Python tool folders), so a TypeScript
app's results do not move; `src/backend/layout.test.ts` and `src/backend/regen.test.ts` keep passing. CI's accept
jobs become matrix jobs, so their check names gain the backend (`accept:ui (typescript)`); the required check,
"Build and unit tests", keeps its name.

## Risks

- Parity gaps between Express and FastAPI surface only on some request — mitigation: the edge-case table, the
  generated pytest tests ported from the TypeScript ones, and the 66 acceptance tests and 9 workflows on all 8
  targets.
- `caseInsensitive` sort uses SQLite's `lower()`, which folds ASCII only — mitigation: none needed for the
  targets (ASCII data); the builder may register a Unicode `lower` on the connection, and notes what it did.
- Alembic does not compare CHECK expressions, so moving a `min`/`max` does not migrate an existing
  `SQLITE_PATH` database — mitigation: Pydantic enforces the new bound; the in-memory default rebuilds every start.
- A Python app carries `src/db/*-schema.ts` drizzle files as UI type sources, which looks odd — mitigation: their
  header says they are generated; `docs/adapter-manifest.md` says why.
- CI time grows by a matrix leg per accept job — mitigation: pip's cache; the legs run in parallel.
