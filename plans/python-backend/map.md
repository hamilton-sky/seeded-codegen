# Map: python-backend

## Destination

`node dist/backend/build.js <spec> <outDir> --backend python [--ui <name>]` writes a FastAPI + Pydantic v2 +
SQLAlchemy 2 + Alembic app on Python 3.13, from the same `buildApiModel` model the TypeScript backend uses, with
the same HTTP contract, the same escape hatches in Python (`server/<module>_custom.py`, one transaction with the
write, safe regeneration, the layout check), and with `--ui` the same React UI and stepper site, byte for byte.
The app passes its own gate (venv, pins, Alembic autogenerate, ruff, mypy strict, generated pytest tests). The
three accept runners take `--backend python`, a `target.json` may name its backend, the targets with custom
rules (booking, orders, inventory) have `custom-python/` counterparts, and CI runs every accept job for both backends. TypeScript stays the
default and its output does not move.

**The bar.** Ticket 05 runs all of these:

- `node trial/accept-backend.mjs --backend python` prints `66 passed, 0 failed`.
- `node trial/accept-ui.mjs --backend python` prints a last line starting `accept:ui: 9 workflows passed, 0 failed`.
- `node trial/accept-regen.mjs --backend python` prints a last line starting `accept:regen: ok`.
- `npm run accept:backend` prints `66 passed, 0 failed`; `npm run accept:ui` prints a last line starting
  `accept:ui: 9 workflows passed, 0 failed`; `npm run accept:regen` prints a last line starting `accept:regen: ok`.
- The commands.md Test command prints `# fail 0`.
- CI is green on the pull request, with the Python legs of the three accept jobs.

## How to work this

- See what is ready: `python3 scripts/flow-status.py python-backend`. Take the lowest numbered READY ticket.
- Claim: set `Status: claimed` in the ticket and save before starting.
- Resolve: write the result under `## Answer`, set `Status: resolved`, then add one line to
  Decisions so far below.
- See the graph: `python3 scripts/flow-status.py python-backend --mermaid` (coloured by status, drawn on demand).
- Commands live in `commands.md` (frozen). Lessons live in `learnings.md` (append only).
- Status lives only in the ticket files. This map never repeats it.

## Decisions so far

Read on 2026-12-02 from this repo (branch `feature/python-backend`, at 5a9ef86), from a local probe in a scratch
venv, and from the sources linked below.

- Every app is started with `npm start` in its folder: `trial/acceptance/harness.mjs` `startApp`,
  `trial/accept-ui.mjs` `startApp` and `trial/stepper.mjs` (which also refuses an app folder without
  `package.json`). So the Python app ships a `package.json` whose `start` runs `.venv/bin/python -m server.main`.
- The generated UI pages import `../db/<n>-schema.ts` (row type) and `../shared/<n>.ts` (zod schemas, used at
  run time by `web-runtime/web/form.ts` and `config.ts`): `src/web/render-pages.ts` `renderResourcePage`. The
  Python `--ui` app therefore carries those files (spec.md § Decisions).
- The acceptance files check only `typeof body.error === "string"` and statuses, and every workflow checks error
  bodies with `http_assert_json` `{"path": "error", "exists": true}`; the 400 messages are matched to zod's for
  the UI's sake, not for these tests.
- Two acceptance tests send writes at once: `06-booking.test.mjs` (two overlapping bookings) and
  `07-orders.test.mjs` (two orders placed for stock that covers one). Both need the lock of spec.md § Decisions.
- Acceptance totals: 6 + 6 + 5 + 5 + 5 + 11 + 14 + 14 = 66 tests over the 8 targets; 9 workflows under
  `targets/*/workflows/`.
- `express.json()`'s default body limit is 102400 bytes (`body-parser/lib/utils.js` in an installed app under
  `out/accept-backend/blog/app/node_modules/`).
- Local probe (Python 3.13.18, SQLite 3.53.1, SQLAlchemy 2.1.9, scratch venv): constraint errors carry
  `sqlite_errorcode` — unique 2067 (`UNIQUE constraint failed: <table>.<column>`), foreign key on insert 787
  (`FOREIGN KEY constraint failed`, no column), restricted delete 1811 (`SQLITE_CONSTRAINT_TRIGGER`), check 275
  (`CHECK constraint failed: <constraint name>`). SQLite stores a NUL inside text, so the NUL rule is kept for
  parity, not need.
- Local probe: `pip install` of all nine pins into a fresh Python 3.13 venv took 7 s cold and 5 s from cache;
  the pins resolve together (`starlette==1.10.0`, `pydantic_core==2.50.5` come with them). Python 3.13, uv, ruff,
  mypy and pyright are installed on this host; PyPI is reachable.
- SQLite does not enforce foreign keys unless `PRAGMA foreign_keys = ON` is set on every connection; the sqlite3
  driver will not apply it while `autocommit=False`, so the connect listener switches autocommit on around it.
  The driver's legacy transaction mode emits no BEGIN before a SELECT, so reads are not in the transaction;
  `connect_args={"autocommit": False}` (Python 3.12+) gives PEP 249 behaviour. For `:memory:` the default pool is
  `SingletonThreadPool`; `StaticPool` keeps one connection. docs: https://docs.sqlalchemy.org/en/21/dialects/sqlite.html
- FastAPI runs a `def` path operation in an external threadpool that is then awaited.
  docs: https://fastapi.tiangolo.com/async/
- Alembic autogenerate detects added and removed tables and columns, nullable changes, explicitly named unique
  constraints and basic foreign key changes; CHECK expressions are never compared and server defaults are off by
  default; `alembic check` (1.9.0+) exits with an error when autogenerate would write a revision.
  docs: https://alembic.sqlalchemy.org/en/latest/autogenerate.html
- Alembic batch mode (`render_as_batch=True` in `env.py`) works around SQLite's few ALTER operations by move and
  copy; a naming convention is needed to drop an unnamed constraint. docs: https://alembic.sqlalchemy.org/en/latest/batch.html
- A Connection can be passed to `env.py` through `Config.attributes["connection"]` and `command.upgrade(cfg,
  "head")` then runs on it: how the app migrates its in-memory database at start.
  docs: https://alembic.sqlalchemy.org/en/latest/cookbook.html
- The `pyright` PyPI package uses Node.js from PATH or downloads it at run time. docs: https://pypi.org/project/pyright/
- Local probe, Pydantic 2.14.4 / FastAPI 0.165.0 / Starlette 1.10.0, scratch venv on Python 3.13.18, 2026-12-02
  (script run with `.venv/bin/python probe2.py`; each line is the command's effect, then its output):
  - A model with `ConfigDict(alias_generator=to_camel, validate_by_name=True, validate_by_alias=True)` and
    attributes `room_id`, `created_at`: `Row.model_validate({"room_id": "r", "created_at": "t"}).model_dump(by_alias=True)`
    printed `{'roomId': 'r', 'createdAt': 't'}`. So a model fills from a query row's `_mapping` (snake_case keys,
    the column names) and writes camelCase JSON.
  - `ConfigDict(strict=True)` with `n: int`: `{"n": True}`, `{"n": 1.0}` and `{"n": "1"}` each printed
    `['int_type']`. Strict mode refuses `1.0`, which zod accepts, so the exact JSON type checks are the model's
    own validators, not strict mode.
  - `Two(a: int, b: int).model_validate({"a": "x", "b": "y"})` printed the error locations `[('a',), ('b',)]`:
    errors come in field declaration order. Which rule comes first inside one field follows the validator order
    the generator writes, so "first failing rule first" is the emitter's job.
  - `json.loads('{"x": NaN, "y": Infinity}')` printed `{'x': nan, 'y': inf}`; with
    `parse_constant=<a function that raises>` it was refused (`NaN`). Node's `JSON.parse('{"x": NaN}')` threw
    `Unexpected token 'N' ... is not valid JSON`.
  - `re.match(r"^\d{4}-\d{2}-\d{2}$", "2031-01-01\n")` printed `True` and `re.fullmatch(...)` printed `False`;
    `re.fullmatch(r"\d{4}", "١٢٣٤")` (Arabic-Indic digits) printed `True`, and `False` with `re.ASCII`. Node's
    `/^\d{4}-\d{2}-\d{2}$/.test("2031-01-01\n")` and `/^\d{4}$/.test("١٢٣٤")` both printed `false`.
  - A FastAPI app with only `GET /items`: `POST /items` answered `405 {'detail': 'Method Not Allowed'}` and
    `GET /nope` `{'detail': 'Not Found'}`. With `@app.exception_handler(starlette.exceptions.HTTPException)`
    registered before the first request, both answered `404 {'error': 'not found'}` (`probe3.py`). Registered
    after the test client's first request, the handler did not take effect: register handlers in `create_app()`.
  - In a fresh venv with only `fastapi==0.165.0`, `from fastapi.testclient import TestClient` failed with
    `RuntimeError: The starlette.testclient module requires the httpx2 package to be installed.` With `httpx`
    installed instead it loads but warns `Using httpx with starlette.testclient is deprecated; install httpx2
    instead.` With `httpx2==2.17.0` (`pip index versions httpx2`) the same app ran under
    `python -W error::DeprecationWarning` with no warning. Hence the `httpx2` pin, not `httpx`.
- The floor guard counts a change to `package.json` `scripts` and to `.github/workflows/*` as `config`
  (`.feature-flow/feature_flow/verify/floorguard.py`), so the npm scripts and CI edits live in ticket 05, which
  allows it.
- 01 — `--backend python` renders FastAPI + Pydantic + SQLAlchemy + Alembic from `src/backend/python/` and gates it (venv, pip, alembic, ruff, mypy, pytest); runtime in `python-runtime/server/`; body read before routing by an ASGI middleware; JSON numbers read as JavaScript reads them; hooks/actions and `--ui` refused with exit 1 until tickets 03 and 04.
- 01 (review) — runtime tests live in `python-runtime/tests/` (not copied into apps); only `utf-` charsets are read; routing splits on the raw path so `%2F` stays in the id; resource modules avoid the names `server/tables/__init__.py` binds.
- 02 — `tests/test_app.py` ports every per-resource, per-ref and per-counter test of render-tests.ts with the same sample values (rules copied into render-pytest.ts); helpers take `client`, db reads sit inside `db.transaction()`; no emitter or runtime fix was needed.
- 03 — hooks and actions in Python: `server/<module>_custom.py` stubs through planRegen; routers call hooks in the request's one `db.transaction()` with `HookContext(db=conn)`; actions via `server/hooks.py` `action_route`; `*_custom.py` is custom at any depth and noted orphans are left out of ruff/mypy; targets have `custom-python/`.
- business rules (after merging main's PR #14) — Python renders stateMachine (guards, effects, editable), readOnly, computed (SQLite stored generated column), aggregates and whileParent, as render-express does (`src/backend/python/render-rules.ts`, fixture `src/fixtures/python-rules.spec.json`); auth, owner, permissions, jobs and webhooks are refused by `renderPythonBackend` (`PYTHON_FEATURES`), exit 2 with one `- ` line; projects has no `custom-python/` any more, like its `custom/`.
- business rules (review) — a computed column has a CHECK `<table>_<column>_computed` refusing what Postgres refuses (`business.ts` `formulaType`/`formulaFails`: division by zero, int4/int8/float8 out of range, float8 underflow), mapped by the runtime to 400 `a value is not valid for the database`; both test renderers add `<T>: a POST whose <c> cannot be worked out is 400`.
- business rules (re-review) — migrations go through `server/schema.py` (env.py `process_revision_directives`): a new table is created by its exact SQLAlchemy DDL (CHECKs in table-module order, computed first), and a table whose stored CREATE TABLE differs from its DDL is rebuilt (rows copied aside, table recreated, non-generated common columns copied back); Alembic's own ops for existing tables are dropped. Tables created by older apps get one rebuild on their next regeneration. `formulaType` folds a minus into a literal, as Postgres does.

- Repair (2026-12-02, after main was merged at b8f3ffe, the user's "Merge main now, move baseline"): the
  acceptance tests' "unchanged since the start" checks (`helpers.mjs` `START`, used by `changedSinceStart` and
  `baseline()`) compare against a1ce2c7, main's tip as merged, not bf08c97: main's PRs #12 to #14 moved
  `renderWeb` (kits, themes, Motion, TanStack Query, Zustand), `src/render-golden.test.json` and the targets after
  bf08c97, which this feature did not do. Checked here: `trial/acceptance/`, `targets/*/workflows/`, the golden
  files, `src/web/` and `web-runtime/` are unchanged from a1ce2c7 to bed8be8, and `renderWeb` with each target's
  `spec.ui` renders the same files at both. The same repair makes `renderTs` and the goal test pass `spec.ui`, as
  `build.ts` does, and adds `test/web-cache.test.ts` and `test/web-store.test.ts` (main's PR #13) to Story 6's
  byte-equal list.
- Repair: Story 5's custom-python test now asks that the targets with `custom-python/` be exactly those with
  `custom/` (at least one), each mirrored file for file as before; projects has neither since PR #14.
- Business rules on Python were done outside the flow and reviewed by hand (commits 9b05309, 8c5b979, e34e4db,
  33581c9, 98d6052, then 47593ad, 1fc7cf5, bed8be8): see the three "business rules" lines above and spec.md
  § Decisions. Tickets 04 and 05 build on it; nothing of it is re-done.
- Ticket 04 on the merged main: `renderWeb(model, name, checks, spec.ui)`; the Python renderer passes the spec's
  `ui` through (`uiOptions`), takes its UI dependencies from that call's `package.json`, and `build.ts`'s kit
  tarball step (already outside the TypeScript-only branch: `tarball` is read before rendering and added to the
  plan for any `--ui`) serves both backends once `--backend python --ui` is allowed. No `BackendTarget` (review
  P1-1) or `WebHost` (P1-3): neither is needed to avoid copying `build.ts` or `renderWeb` logic (spec.md § Decisions).
- Ticket 05: CI also runs python-runtime's own tests (`python-runtime/tests/`, followups.md 01-1) in the Python leg
  of `accept-backend`, with the venv the accept run made (`out/accept-backend-python/todo/app/.venv`, the pins),
  as learnings.md (01) runs them.
- 04 — `--backend python --ui`: `renderPythonBackend(model, { ui, checks, uiOptions })` keeps `renderWeb`'s UI files minus the Express ones, adds the zod/drizzle type sources and `src/db/columns.ts`, takes the UI deps from renderWeb's package.json minus the four Express-only packages; `server/web.py` serves `/ui` from a listing of `dist/web` (never a path built from the URL); `tests/test_web.py` ports web-serve.test.ts against a real uvicorn; the gate adds npm install, tsc (web), vite build, web tests before pytest; ruff excludes `stepper-site/` in `--ui` apps; accept-ui and accept-regen take the Python UI path.
- 05 — CI's three accept jobs are matrices over `backend: [typescript, python]` (run steps guarded per backend so `npm run accept:<x>:python` is literal; 3.13 via the pinned setup-python, `CODEGEN_PYTHON` from its python-path, pip cache keyed on render.ts); python-runtime/tests run in the Python accept-backend leg with the todo app's venv; README, targets/README, adapter-manifest and PLAN document the Python backend in self-contained sections.
- 05 (review round 1) — accept-ui's Python leg caches pip once, in the 3.13 step keyed on render.ts; the 3.11 step caches only on the TypeScript leg (`cache: ${{ matrix.backend == 'typescript' && 'pip' || '' }}`).

## Open questions

- none that block the plan. The builder of 01 records here any Express behaviour the edge-case table missed and
  how the Python app matches it.
