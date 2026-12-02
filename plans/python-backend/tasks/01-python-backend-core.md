# Generate a FastAPI + Pydantic + SQLAlchemy + Alembic app with `--backend python`, and gate it

Type: task
Status: open
Blocked by: —
Test first: yes
Level: 3
Builder: backend
Acceptance: npm run build --silent && node --test plans/python-backend/acceptance/story_1_generate_a_python_backend_with_one_flag.test.mjs plans/python-backend/acceptance/story_2_the_python_app_keeps_the_http_contract.test.mjs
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
