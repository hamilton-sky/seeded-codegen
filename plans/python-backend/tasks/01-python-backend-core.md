# Generate a FastAPI + Pydantic + SQLAlchemy + Alembic app with `--backend python`, and gate it

Type: task
Status: resolved
Blocked by: —
Test first: yes
Level: 3
Builder: backend
Acceptance: npm run build --silent && node --test plans/python-backend/acceptance/story_2_the_python_app_keeps_the_http_contract.test.mjs
Touches: src/backend/build.ts, src/backend/build.test.ts, src/backend/python/, python-runtime/, src/backend/layout.ts, src/backend/layout.test.ts, src/fixtures/python-kitchen.spec.json, trial/accept-backend.mjs, src/accept-backend.test.ts

Builds spec.md § Story 1 and § Story 2 for specs without hooks or actions, with the layout, pins and decisions in
spec.md § Design. The HTTP behaviour to match is the TypeScript app's: read `src/backend/render-zod.ts`,
`render-drizzle.ts`, `render-express.ts` and `backend-runtime/*.ts` first (read-only here); every rule, message
and status there has a Python counterpart, and every row of spec.md § Edge cases marked 01 holds.

- `src/backend/python/` (new; compiled to `dist/backend/python/`):
  - `names.ts`: the module name of a resource (snake case, `_` after a Python keyword), the Python attribute of
    a field (snake case, safe against keywords and Pydantic's own attributes), column and table names as
    `src/backend/names.ts` gives them (`snake`, `tableSqlName`; import them, do not copy).
  - `render-pydantic.ts`: `server/models/<module>.py` — the row model `<T>` (camelCase JSON aliases,
    `createdAt` written as the TypeScript app writes it) and the create, replace and update inputs with zod's
    rules and messages, first failing rule first (spec.md § Story 2's list). Exact JSON type checks, written as the
    model's own validators rather than Pydantic's strict mode, which refuses `1.0` for an `int` (map.md) (a `bool` is
    not a number; `1.0` is the integer 1; `null` is a wrong type), and `re.fullmatch` with ASCII classes for the
    regexes.
  - `render-sqlalchemy.ts`: the app's new `server/tables/<module>.py` and `server/tables/__init__.py`: one Core `Table` per
    resource on a `MetaData` with a naming convention: `id` (text primary key, a uuid4), `created_at`
    (microsecond UTC timestamp), the columns with NOT NULL, defaults, unique, FK `ondelete`, and the min/max
    CHECKs named `<table>_<column>_min|max` as `render-drizzle.ts` names them.
  - `render-fastapi.ts`: the app's new `server/routers/<module>.py` and `server/app.py` (`create_app()`): the routes of
    spec.md § Story 2, sync `def` handlers, each database request inside the lock of the new `server/db.py` and one
    transaction; refs checked before a write (the 400 naming the field and the parent path), restrict children
    checked before a delete (409), counters as one conditional UPDATE with the TypeScript bounds.
  - `render-pytest.ts`: the app's new `tests/test_app.py` with its fixtures (an in-memory app through FastAPI's
    `TestClient`, every table emptied before each test) and the file-level tests of `render-tests.ts`: the root
    404, a body that is not JSON, every table exists and starts empty. Ticket 02 adds the per-resource tests.
  - `render.ts`: `renderPythonBackend(model)` (spec.md § Interfaces; the `ui` option arrives in ticket 04):
    every generated file plus `package.json` (only `start`), `pyproject.toml` (ruff, mypy strict, pytest; both
    tools skip `migrations/versions/`), `requirements.txt` (the pins), `alembic.ini`, a new `migrations/env.py`
    (`render_as_batch=True`, the shared-connection recipe, the scratch database path from the environment for
    the gate) and a new `migrations/script.py.mako`, and the runtime copied from `python-runtime/` (as
    `src/backend/render.ts` copies `backend-runtime/`).
  - Unit tests beside each file (`*.test.ts`), offline: text tests per rule and route, and determinism.
- `python-runtime/` (new): `server/main.py` (PORT check with the TypeScript message, open the database, uvicorn),
  the new `server/db.py` (engine: `StaticPool` in memory, or `SQLITE_PATH`; foreign keys on; `autocommit=False`; the
  process-wide lock; Alembic upgrade at start on the app's own connection), the new `server/http.py` (`HttpError`; body
  reading with the edge cases of spec.md, a 102400-byte limit, strict JSON; the exception handlers: `HttpError`,
  `IntegrityError` by `sqlite_errorcode`, 404 and 405 → `{"error": "not found"}`, anything else logged and 500),
  the new `server/listing.py` (`page_params`, filter parsing as `backend-runtime/list.ts`, JavaScript's number-to-text
  rule included). Every file passes ruff and mypy strict as copied.
- `src/backend/build.ts`: parse `--backend typescript|python` (once; anything else is the usage error, with the
  usage line of spec.md § Story 1; update `USAGE` in `src/backend/build.test.ts`). With `python`: render with
  `renderPythonBackend`, write through the same `planRegen`/`applyRegen` (custom stubs are ticket 03), then the
  Python gate of spec.md § Story 3 with the step names of § Story 1 (`CODEGEN_PYTHON`, default `python3.13`;
  reuse `.venv/` when it exists), and the `ok:` line naming Python. `typescript` and no flag run exactly the
  code path of today.
- `src/backend/layout.ts`: the layout check of spec.md § Story 4 for Python apps (a custom file is `*.custom.ts`
  or `*_custom.py`; the Python tool output is ignored; a stray `.py` file's message suggests `*_custom.py`, and
  every other message keeps its text, so a TypeScript app's output does not move), so
  `trial/accept-backend.mjs`'s layout check passes on a Python app. Tests in `layout.test.ts` for each new rule;
  the existing tests unchanged.
- `src/fixtures/python-kitchen.spec.json` (new): one spec using every field type, `format` (email, date),
  `values`, `unique`, `immutable`, `optional`, `default`, `min`/`max`, refs (restrict, cascade, `nestedList`),
  filters of each type, `sort` with `caseInsensitive`, `paginate` and a counter, and names that are Python
  keywords or Pydantic attributes (a resource `Class`, fields `from` and `json`); no hooks or actions.
- `trial/accept-backend.mjs`: `--backend typescript|python` before the target names (anything else exits 1 naming
  both); `target.json`'s optional `backend` key (spec.md § Story 1); with `python` the folder is
  `out/accept-backend-python/<t>/` and `--backend python` is passed to `build.js`. Copy `targets/<t>/custom-python/`
  instead of `custom/` for a Python build (the folders arrive in ticket 03). Offline tests of the argument and
  `backend` key errors in `src/accept-backend.test.ts` (new).

## Not in this ticket

- The per-resource, ref and counter pytest tests — ticket 02.
- Hooks, custom actions, `*_custom.py` stubs, the regeneration rules for Python custom files, the targets'
  `custom-python/` — ticket 03. (So booking, orders and projects cannot pass here.)
- `--ui` with `--backend python`, and `trial/accept-ui.mjs` — ticket 04 (until then `--backend python --ui` exits
  1 with a message saying it is not supported yet).
- npm scripts, CI and docs — ticket 05.

## Done when

- The unit tests pass, `src/render-golden.test.ts` among them, unchanged.
- `--backend ruby` exits 1 with the new usage line.
- The kitchen fixture and the todos example each generate and pass the Python gate.
- The five targets without hooks pass their acceptance files on Python: `27 passed, 0 failed`.

```check
# The conductor runs this block before review.
$ npm run build --silent && node --test "dist/**/*.test.js"
prints # fail 0
$ npm run build --silent && node dist/backend/build.js examples/http/todos.spec.json out/check-py-01-bad --backend ruby
exit 1
prints usage: build <spec.json> <outDir> [--ui <name>] [--backend typescript|python] [--force]
$ rm -rf out/check-py-01 && npm run build --silent && node dist/backend/build.js src/fixtures/python-kitchen.spec.json out/check-py-01 --backend python
prints ok:
needs the network (pip install) and python3.13
$ rm -rf out/check-py-01-todos && npm run build --silent && node dist/backend/build.js examples/http/todos.spec.json out/check-py-01-todos --backend python
prints ok:
needs the network (pip install) and python3.13
$ npm run build --silent && node trial/accept-backend.mjs --backend python todo books contacts inventory blog
prints 27 passed, 0 failed
needs the network (pip install) and python3.13
```

## Reference

- spec.md § Story 1, § Story 2, § Edge cases (rows marked 01), § Design, § Decisions, § Interfaces
- `src/backend/build.ts`, `src/backend/render.ts`, `src/backend/render-zod.ts`, `src/backend/render-drizzle.ts`,
  `src/backend/render-express.ts`, `src/backend/render-tests.ts`, `backend-runtime/` (read-only: the reference
  behaviour; the TypeScript output must not move)
- `trial/acceptance/harness.mjs` (read-only: starts the app with `npm start`)
- map.md § Decisions so far (SQLite, FastAPI and Alembic facts, with sources)

## Answer

Work started at `08d72408829d23849524ec1877090582e7c0cc98`.

**Built**

- `src/backend/python/` (new): `names.ts`, `render-pydantic.ts`, `render-sqlalchemy.ts`, `render-fastapi.ts`,
  `render-pytest.ts`, `render.ts` (`renderPythonBackend(model)`), each with a `*.test.ts` beside it (offline text
  tests per rule and route, plus determinism).
- `python-runtime/server/` (new): `main.py`, `db.py`, `http.py`, `listing.py`. `render.ts` copies them as they are
  and skips `python-runtime/optional/`, which does not exist yet (tickets 03 and 04), and `python-runtime/tests/`
  (the runtime's own pytest file, added in the review round).
- `src/backend/build.ts`: `--backend typescript|python`, the Python gate, and the `ok:` line naming Python.
  `src/backend/build.test.ts`: the new `USAGE` line plus 7 tests.
- `src/backend/layout.ts` and `layout.test.ts`: `*_custom.py` counts as custom; the Python tool output is ignored;
  the stray line for a `.py` file now says `*_custom.py`; every other line keeps its text.
- `src/fixtures/python-kitchen.spec.json` (new): 4 resources covering every field type and option, both ref kinds,
  `nestedList`, filters of each type, a case-insensitive sort, `paginate`, a counter, and the resource `Class` with
  fields `from`, `json`, `import` and `schema`.
- `trial/accept-backend.mjs`: `--backend`; the `backend` key in `target.json`; `out/accept-backend-python/`;
  `custom-python/`. `src/accept-backend.test.ts` (new) tests these offline against a recording stand-in `build.js`.

**Proof** (the check block, run fresh after the last code change)

- Unit tests: `npm run build --silent && node --test "dist/**/*.test.js"` printed `# tests 581`, `# pass 581`,
  `# fail 0`, exit 0. `git diff --stat 08d7240 -- src/render-golden.test.ts src/render-golden.test.json` is empty.
- `node dist/backend/build.js examples/http/todos.spec.json out/check-py-01-bad --backend ruby` printed
  `usage: build <spec.json> <outDir> [--ui <name>] [--backend typescript|python] [--force]` and exited 1.
- The kitchen fixture printed `ok: 4 resources, Python backend, ruff and strict mypy clean, generated tests passed
  -> .../out/check-py-01` (exit 0). Todos printed `ok: 1 resources, Python backend, ...` (exit 0).
- `node trial/accept-backend.mjs --backend python todo books contacts inventory blog` printed blog 5/0, books 6/0,
  contacts 5/0, inventory 5/0, todo 6/0, then `27 passed, 0 failed`, exit 0. The layout check passed for each.
- The acceptance files, run as a progress check (not changed):
  - story_2: `# pass 17`, `# fail 0`.
  - story_1: 13 pass. The 3 that fail are the ruff, mypy and pytest gate-failure tests. They build a spec with
    hooks, which this ticket refuses with exit 1 (ticket 03).
  - edge_cases: 19 pass, and every row marked 01 is among them. The 8 that fail are rows marked 03 and 04.
  - story_3: 6 pass. The one that fails is the docstring-set test, which needs ticket 02's per-resource tests.

**Decisions**

- **Test first, done late.** I wrote the renderers and the runtime before the tests. Before committing the tests,
  I moved that code out of the tree. Then I wrote the tests from spec.md and committed them alone (`2a62703`).
  `tsc` failed with `Cannot find module './render…'`, and the build, layout and accept-backend tests failed 13 of
  46. After that I put the code back. It was moved aside, not deleted and rewritten. After the commit I fixed one
  mistake in a test: wrong expected indentation in render-fastapi.test.ts. The check is no weaker.
- **Validation is the model's own `model_validator(mode="before")`.** It runs straight-line rules per field, in
  zod's order, and raises `PydanticCustomError` with the exact message. The primitives live in `server/http.py`
  (`rule`, `is_number`, `is_safe_integer`, `js_length`, `js_blank`, `is_email`, `is_date`), as `validate()` lives
  in the TypeScript app's `http.ts`.
- **JSON numbers are read as JavaScript reads them** (`parse_int`/`parse_float`). A value is a double; a whole one
  within ±2^53 becomes an `int`. That makes `1.0`/`1e2` the integers 1 and 100, makes a 400-digit literal infinite
  (`must be a number`), and keeps the TypeScript answers for oversized literals. I measured the TypeScript app:
  zod's `.int()` is `Number.isSafeInteger`, so `1.23e29` and `9007199254740993` give `must be an integer`, while
  the counter's input check is `Number.isInteger`, so they give 409.
- **The body is read before routing**, by an ASGI middleware (`BodyReader`), as `express.json()` reads it. So
  `POST /` with bad JSON or bad gzip is 400 rather than 404, which the ported file-level tests need. It handles
  only `application/json` (any case), a 102400-byte limit before and after inflating, gzip and deflate (anything
  else is 415), charsets that are not `utf-*` (415), BOM stripping, an empty body as `{}`, and refusing
  NaN/Infinity. It drops one trailing slash, as Express does.
- **An id is decoded from `raw_path` the way `decodeURIComponent` decodes it** (`path_id`). A bad escape is 400
  `the URL is not valid`; NUL is the resource's 404.
- **Lone surrogates are refused in the body reader** with 400 `a text value holds a character the database cannot
  store`, as spec.md's row asks. The TypeScript app does not do this: it stores U+FFFD (measured).
- **Migrations run on one connection inside the lock** (`migration_connection`), with foreign keys off while they
  run and `PRAGMA foreign_key_check` before commit. The point is that a batch rebuild of a parent table cannot
  cascade-delete child rows. `env.py` uses the same function from the command line. I checked by hand that data
  survives a restart on a `SQLITE_PATH` file: a team and a player were still there after a restart.
- **Imports are module-qualified** (`team_model.Team`, `team_table.teams`) so a resource name can never clash with
  an imported name. Model files import only modules. `attrName` adds a trailing `_` after Python keywords,
  BaseModel's public attributes, and the names used in annotations (`str`, `datetime`, …).
- **Ruff 0.17's default rule set is wide** (it includes isort, PYI, PLR, BLE, B and others). I did not configure
  it; the generated code meets it. Import names follow isort's order-by-type (`importNames`).
- **GET routes also answer HEAD**, as Express does. `create_app` turns off the docs routes and
  `redirect_slashes`.
- **A spec with hooks or actions under `--backend python` exits 1** with `--backend python does not support hooks
  or actions yet (...)`. `--backend python --ui` also exits 1 with a "not yet" message. Both write nothing.

**Express behaviour the edge-case table missed, and what the Python app does**

- Trailing slash: Express ignores it. Matched, by dropping it in the middleware.
- An encoded slash (`GET /teams/a%2Fb`): Express routes on the raw path, so it is the `:id` route and answers
  `Team not found`. Matched since the review round (see Review fixes, 4).
- HEAD on a GET route: Express answers 200. Matched.
- Not matched:
  - Express routes case-insensitively (`GET /TEAMS` is the list); the Python app answers 404.
  - `OPTIONS /teams`: Express answers 200 `GET, HEAD, POST`; the Python app answers 404.
  - JSON nested 5000 to 50000 deep: Express answers `name must be a string`; the Python app answers 400 `the body
    is not valid JSON` (RecursionError).
  - `content-encoding: br`: Express decodes it; the Python app answers 415.
  - A body with both a duplicate unique value and a missing ref: Postgres answers 409 first; the Python app
    answers 400 first, because the ticket says refs are checked before the write.

**Shortcuts taken**

- `whole()` and the number rules assume values from the body reader (ints within ±2^53, or floats). A hook could
  call `model_validate` with a huge Python `int`. That still fails as `must be an integer`, but a counter delta
  given as an `int` above 2^63 would overflow SQLite's bind. This only matters once ticket 03 lets hooks call the
  rules.
- `caseInsensitive` sorts with SQLite's ASCII-only `lower()`, the risk spec.md names. No Unicode `lower` is
  registered. It is worth adding if a target sorts non-ASCII text.
- The Express differences listed above are not matched.

**For later tickets**

- 02: add the per-resource tests in `render-pytest.ts`. `pyTest(title, fixtures, body, used)` gives a test with
  its docstring and a unique name. The fixtures are `client` (TestClient, `raise_server_exceptions=False`) and
  `db` (`with db.transaction() as conn`). Every table is emptied before each test.
- 03:
  - Remove the hooks/actions refusal in `build.ts`. Pass `renderPythonCustomStubs` instead of the empty stub map.
  - Put `hooks.py` in `python-runtime/optional/`. `render.ts` skips `optional/` today.
  - Routers take everything inside one `with db.transaction() as conn:`. `ctx.db` should be that `conn`.
  - `planRegen`'s custom rule (`regen.ts` `isCustom`) still knows only `*.custom.ts`.
- 04: `--backend python --ui` exits 1 in `build.ts` today; `renderPythonBackend` takes no options yet.
- The Python gate runs `pip install` against PyPI. `--backend python` needs the network the first time, and
  again for any new `.venv`.

**Review fixes** (round 1, single review; work for this round started at `54ceb03`)

1. **charset (major).** `parse_json` in `python-runtime/server/http.py` now refuses any charset that does not
   start with `utf-` with 415 `the body could not be read`, the check `express.json()` makes
   (`body-parser/lib/types/json.js` `isValidCharset`, read in `out/accept-backend/blog/app/node_modules/`). It also
   catches `UnicodeError` and `ValueError` from the decode, besides `LookupError`. Test:
   `python-runtime/tests/test_runtime.py` covers `idna`, `undefined`, `latin-1`, `iso-8859-1`, `utf8`, `ascii`,
   `cp1252` and the empty charset (415, nothing logged), and `utf-9` (415). It also checks that `utf-8`, `UTF-8`,
   `"utf-8"`, `utf-16le` and `utf-16be` are still read. Before the fix, 7 of those cases failed: `idna` and
   `undefined` gave 500, the rest 201. Proof against real servers, with curl on the todos app: the TypeScript app
   (`out/accept-backend/todo/app`) and the Python app gave the same status and body for `idna`, `undefined`,
   `latin-1`, `utf8` and `utf-9`: 415 `{"error":"the body could not be read"}`. The Python log had 0 ERROR lines.
2. **module names (minor).** `names.ts` has a new `PACKAGE_TAKEN`: every name `server/tables/__init__.py` binds
   (`metadata`, `new_id`, `now`, `uuid`, `datetime`, `UTC`, `sa`). `moduleName` adds `_` after these, as it does
   after keywords, so `Metadata` becomes `metadata_`. Tests:
   - `names.test.ts` checks the six names.
   - `render-sqlalchemy.test.ts` parses the rendered `__init__.py` for every name it binds and requires each to be
     in `PACKAGE_TAKEN`, so the two cannot drift apart. It also renders a spec with all six resources.
   Both tests failed with the old `moduleName` (2 failures) and pass now. Proof through the gate: a scratch spec
   with resources `Metadata`, `Now` (cascade ref to Metadata, `nestedList`), `NewId`, `Uuid`, `Datetime` and `Sa`
   printed `ok: 6 resources, Python backend, ruff and strict mypy clean, generated tests passed`.
3. **SQLITE_PATH (minor).** `database_url` in `python-runtime/server/db.py` now returns
   `URL.create("sqlite+pysqlite", database=path or None)`. `env.py` passes it to `context.configure(url=...)`,
   which takes a `URL`. Test: `test_runtime.py` creates a table through `database_url` on `a?b.db`, `a#b.db`,
   `a%20b.db` and `a b.db` and reads it back from that exact file with `sqlite3`. Before the fix, `?` and `%20`
   failed. By hand: `open_db` on `.../a?b#c%20.db` wrote a row, reopened the file (migrations ran again) and read
   the row back. The file on disk had exactly that name.
4. **`/players/a%2Fb` (minor).** The cause was routing, not `path_id`. Starlette routes on the decoded path
   (`/players/a/b`), which matches no route, so the answer was the app's `not found`. The test client also decodes
   `%252F` twice. `BodyReader` now builds the path to route on from `raw_path` (`_route_path`): it splits at the
   raw path's own `/`, decodes each segment once and keeps a `/` inside a segment as `%2F`. This is how Express
   routes. So `/players/a%2Fb` reaches the `:id` route and `path_id` answers `Player not found`. `/players%2F` is
   no longer read as a trailing slash, so it is `not found`, as in Express. Test: `test_runtime.py` covers
   `a%2Fb`, `a%2fb`, `a%252Fb`, `a%2F` and `%2F` inside the id, `/items%2F` as 404, and that plain paths, a
   trailing slash, `%20` and a bad escape (400) behave as before. Before the fix, 5 of these failed. Proof with
   curl against both real servers: `/todos/a%2Fb`, `/todos/a%252Fb` and `/todos/a%2F` gave
   `{"error":"Todo not found"}` 404, and `/todos%2F` gave `{"error":"not found"}` 404. The bodies were identical
   on both apps.

Where the runtime tests live: `python-runtime/tests/test_runtime.py` is new. `render.ts` skips `tests/` as it
skips `optional/`, so no generated app gets it. A generated app's `tests/` must hold only `test_app.py`, whose
docstrings must equal the TypeScript titles (spec.md § Story 3). `render.test.ts` has a new test for this. To run
them: `cd python-runtime && <app>/.venv/bin/python -m pytest -p no:cacheprovider tests`. Result: 28 passed. The
unit suite cannot run them, because commands.md says Test needs no Python. Ticket 05 could add them to CI. The
updated runtime and this file are clean under ruff and strict mypy inside a rendered todos app (`All checks
passed!`, `Success: no issues found in 15 source files`).

**Proof after the review fixes** (the check block, run fresh after the last code change)

- `npm run build --silent && node --test "dist/**/*.test.js"`: `# tests 585`, `# pass 585`, `# fail 0`,
  exit 0. `git diff --stat 08d7240 -- src/render-golden.test.ts src/render-golden.test.json` is empty.
- `--backend ruby`: printed the usage line, exit 1, `out/check-py-01-bad` not created.
- Kitchen: `ok: 4 resources, Python backend, ruff and strict mypy clean, generated tests passed`, exit 0. Todos:
  `ok: 1 resources, ...`, exit 0.
- `node trial/accept-backend.mjs --backend python todo books contacts inventory blog`: blog 5/0, books 6/0,
  contacts 5/0, inventory 5/0, todo 6/0, `27 passed, 0 failed`, exit 0.
- Acceptance (story 2): `# tests 17`, `# pass 17`, `# fail 0`.

## Review findings (round 1, acceptance tests)

the acceptance tests this ticket's `Acceptance:` line maps to it fail: `npm run build --silent && node --test plans/python-backend/acceptance/story_1_generate_a_python_backend_with_one_flag.test.mjs plans/python-backend/acceptance/story_2_the_python_app_keeps_the_http_contract.test.mjs`. the tester wrote them from spec.md, so make them pass; you cannot change them. if one asks for something spec.md does not say, add `## Ask: po` naming the test and the spec line, and stop. the last lines:

  ...
# Subtest: 409 for a unique value taken, a restricted delete and a counter out of bounds (row unchanged); 400 for a ref to a missing row
ok 29 - 409 for a unique value taken, a restricted delete and a counter out of bounds (row unchanged); 400 for a ref to a missing row
  ---
  duration_ms: 45.37713
  type: 'test'
  ...
# Subtest: a cascade ref's children go with their parent
ok 30 - a cascade ref's children go with their parent
  ---
  duration_ms: 20.595107
  type: 'test'
  ...
# Subtest: the database itself holds the rules: SQLITE_PATH tables, columns and constraints refuse raw SQL
ok 31 - the database itself holds the rules: SQLITE_PATH tables, columns and constraints refuse raw SQL
  ---
  duration_ms: 897.695168
  type: 'test'
  ...
# Subtest: anything unexpected is 500 {"error": "internal error"}, logged, with no stack trace, SQL or driver message
ok 32 - anything unexpected is 500 {"error": "internal error"}, logged, with no stack trace, SQL or driver message
  ---
  duration_ms: 1329.816687
  type: 'test'
  ...
# Subtest: no error body holds a stack trace, SQL or a driver message
ok 33 - no error body holds a stack trace, SQL or a driver message
  ---
  duration_ms: 19.497027
  type: 'test'
  ...
1..33
# tests 33
# suites 0
# pass 30
# fail 3
# cancelled 0
# skipped 0
# todo 0
# duration_ms 139153.366959

**After the plan repair** (story 1's acceptance moved to ticket 03, where hooks arrive): no code changed. Story 2's
acceptance file passes 17/17 (run by the builder, unchanged since).

## Review findings (round 1, single review)

SPEC
- The unit tests pass, `src/render-golden.test.ts` among them, unchanged: MET (conductor)
- `--backend ruby` exits 1 with the new usage line: MET (conductor)
- The kitchen fixture and the todos example each generate and pass the Python gate: MET (conductor)
- The five targets without hooks pass their acceptance files on Python with `27 passed, 0 failed`: MET (conductor)
- scope: OK
- test first: OK

QUALITY
1. major python-runtime/server/http.py (`parse_json` / `_media`): the caller-controlled `charset` of the content type goes straight to `codecs.lookup()` and `bytes.decode(..., "replace")`, catching only `LookupError`. `Content-Type: application/json; charset=idna` or `charset=undefined` raises `UnicodeError` and the caller gets 500 `internal error` with an ERROR traceback log per request (reproduced on the todos app); `charset=latin-1` is accepted and creates the row (201). The TypeScript app (express.json) answers 415 `the body could not be read` for any charset not starting with `utf-`. Fix: refuse any charset that does not start with `utf-` with `HttpError(415, "the body could not be read")`, and catch `UnicodeError`/`ValueError` from the decode too; add a test for `charset=idna` and `charset=latin-1`.
2. minor src/backend/python/names.ts / render-sqlalchemy.ts: `moduleName` guards only Python keywords; a resource whose module name is `metadata`, `now` or `new_id` writes `server/tables/<that>.py`, shadowing those names in `server/tables/__init__.py`, and the gate fails. Fix: add those names (and `__init__`-level names generally) to the set `safe()` checks for module names.
3. minor python-runtime/server/db.py `database_url`: `SQLITE_PATH` is pasted into a URL string, so a path containing `?` or `#` is misread. Fix: `sqlalchemy.URL.create("sqlite+pysqlite", database=path)`.
4. minor python-runtime/server/http.py `path_id`: `/players/a%2Fb` answers 404 `not found` where TypeScript answers 404 `Player not found`; only the message differs.

REVIEW: FAIL
