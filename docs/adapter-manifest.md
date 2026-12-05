# Adapter manifest: spec concept to library piece

Use this page to see what each spec concept becomes in a generated backend. Every backend adapter (zod,
drizzle, Express) is written against it, and so is the later web adapter (panel-frame-ui, Phase 2).

The spec is the v2 `ApiSpec` in `src/http/spec.ts`. The generated app's files are listed under
[File layout](#file-layout). `<n>` is the resource name in kebab case, `<p>` is its `path`, and `t` is its
drizzle table.

A "—" means the concept has no piece in that layer.

## The map

| Spec concept | zod | drizzle | Express | panel-frame-ui (Phase 2) |
| --- | --- | --- | --- | --- |
| resource | One module `src/shared/<n>.ts`: create, replace and update schemas plus their `z.infer` types | One `pgTable` in `src/db/<n>-schema.ts`, re-exported from `src/db/schema.ts` | One router `src/server/<n>-router.ts`, mounted by `createApp(db)` in `src/server/app.ts` | List, new, detail and edit pages from one config `src/web/<n>.tsx` on the runtime in `src/web/runtime/`; a nav link `nav-<p>` in `DashboardShell` |
| id (generated, not in the spec) | — (never read from a body) | `id()` from `src/db/columns.ts`: `text` primary key filled with `randomUUID()` | `:id` accepts any string; an unknown id is 404 | The `Id` row of the detail page's `DescriptionList`; the row testids `<p>-row-<id>` and the detail URL `/ui/<p>/<id>` |
| createdAt (generated, not in the spec) | — | `createdAt()` from `src/db/columns.ts` | Default list order is `createdAt`, then `id` | Not shown; the `Table` keeps the API's order |
| path | — | — | The route base `/<p>` | The page URLs `/ui/<p>`, `/ui/<p>/new`, `/ui/<p>/<id>`, `/ui/<p>/<id>/edit`, and the `<p>-` prefix of every `data-testid` |
| field type `string` | `z.string()`; a required string must not be blank after trimming | `text()` | — | `TextField` (`TextArea` for long text: `body`, `content`, `description`, `notes`, `summary`, `text`; an email input for `format: "email"`) |
| field type `number` | `z.number()` | `doublePrecision()` (JSON gets a number back) | — | `TextField` (typed as text, so `12abc` is a field error, never `NaN`) |
| field type `integer` | `z.number().int()` | `integer()` | — | `TextField` (typed as text, so `12abc` is a field error, never `NaN`) |
| field type `boolean` | `z.boolean()` | `boolean()` | — | `Checkbox`; `Badge` `Yes`/`No` in the list |
| `optional` | `.optional()` in every schema | Column without `.notNull()`; an unset field comes back as `null` | `PUT` without the field clears it to `null` | An empty control is left out of the body (on `PUT` that clears the field) |
| `default` | Left out on create takes the default; required on `PUT` | `.default(<value>)` | — | The new page's control starts with the default |
| `unique` | — | `.unique()` (a `UNIQUE` constraint) | Postgres 23505 → 409 | A 409 shows as the form error `<p>-form-error` |
| `min` / `max` | `.min(<min>)` / `.max(<max>)`: 400 outside the bounds | `check()` constraint on the bounds (Postgres 23514 → 400, a backstop) | — | `TextField` error from zod |
| `format: "email"` | `z.string().regex()` with v2's regex `^[^\s@]+@[^\s@]+\.[^\s@]+$` (not `z.email()`) | — | — | `TextField` error from zod |
| `format: "date"` (house stack only) | `z.string()` with one check: the `YYYY-MM-DD` pattern and the same day read back in UTC, so `2031-02-30` is 400 too; message `<field> must be a date written YYYY-MM-DD` | `text()` (the string as sent) | — | `TextField` of type `date`; its value is always `YYYY-MM-DD` |
| `values` (house stack only, strings) | `z.string()` with a check that the value is one of the list; message `<field> must be one of <a>, <b>, ...` | `text()` | — | A native `SelectField` of the values (text and value both the value) after `Choose…`; the new page starts at the default |
| `immutable` | In the create schema only; sent to `PUT` or `PATCH` it is 400 | — | — | Shown as labelled text (`<p>-field-<f>`) on the edit page, not as a control, and never sent there |
| ref `field` | A required `z.string()` | `text().notNull().references(() => <parent>.id, { onDelete })` | Postgres 23503 → 400 (no such parent) | `SelectField` of the parent's rows (loaded page by page up to `maxLimit`); the list's ref column and the detail page show the parent's display value (its first required string field, else its id) |
| ref `onDelete: restrict` | — | `.references(..., { onDelete: "restrict" })` (`FOREIGN KEY ... ON DELETE RESTRICT`) | Postgres 23001 → 409 on deleting the parent | Deleting the parent: the 409 shows as an `Alert` (`<p>-alert`) and the row stays |
| ref `onDelete: cascade` | — | `.references(..., { onDelete: "cascade" })` (`FOREIGN KEY ... ON DELETE CASCADE`) | — (the database deletes the children) | Deleting the parent: the same `ConfirmDialog`; the children are gone from the lists |
| ref `nestedList` | — | `db.select().from(t).where(eq(t.<field>, id))` | `GET /<parent path>/:id/<p>`; 404 for an unknown parent | A `Table` of the children (without the ref column) on the parent's detail page |
| operation `create` | Create schema | `db.insert(t).values(...).returning()` | `POST /<p>` → 201 with the row (always present) | `Form` at `/ui/<p>/new`: zod check before any request, a 400/409 as the form error, success opens the detail page |
| operation `list` | — | `db.select().from(t)` | `GET /<p>` → 200 with an array | `Table` at `/ui/<p>` under a `PageHeader` with `New`; `EmptyState` (`No records yet`) when empty, `Skeleton`s while loading, `Alert` on failure; `Badge` `Yes`/`No` for booleans |
| operation `get` | — | `db.select().from(t).where(eq(t.id, id))` | `GET /<p>/:id` → 200, or 404 | `DescriptionList` at `/ui/<p>/<id>` |
| operation `replace` | Replace schema: every required field and every field with a default | `db.update(t).set(...).where(eq(t.id, id)).returning()` | `PUT /<p>/:id` → 200, or 404 | `Form` at `/ui/<p>/<id>/edit` sending `PUT` with every field but the immutable ones |
| operation `update` | Update schema: every field `.optional()` | `db.update(t).set(...).where(eq(t.id, id)).returning()` | `PATCH /<p>/:id` → 200, or 404 | `Form` at `/ui/<p>/<id>/edit` sending `PATCH` (preferred when the spec has both) |
| operation `delete` | — | `db.delete(t).where(eq(t.id, id))` | `DELETE /<p>/:id` → 204 with no body, or 404 | `ConfirmDialog` from the detail page's `Delete`; confirming returns to the list, a refusal shows as an `Alert` |
| `filters` | — | `and(eq(t.<field>, value), ...)` in the list's `where` | `?<field>=<value>`, parsed in `src/server/list.ts` (booleans `true`/`false`, numbers as decimals; an unparseable value matches no rows) | `FilterBar` with one control per filter (`TextField`; a `SelectField` `Any`/`Yes`/`No` for booleans) and `Apply` |
| `sort` | — | `orderBy(t.<field>, t.id)` | — | The `Table` keeps the API's order |
| `sort` with `caseInsensitive` | — | `` orderBy(sql`lower(...)`, t.id) `` | — | The `Table` keeps the API's order |
| `paginate` | — | `.limit(limit).offset(offset)` plus a `count()` | `?limit=&offset=` through `pageParams()` in `src/server/list.ts` → `{items, total}`; a bad value or a limit above `maxLimit` is 400 | `Pagination` under the table (`Next` while a page is full); the page is `?page=<n>` in the URL |
| counter | Body `{"<input>": z.number().int()}` | One conditional `UPDATE ... SET <field> = <field> + delta WHERE id = ... RETURNING *` | `POST /<p>/:id/<action>` → 200 with the row; 404 for an unknown id | On the detail page: a labelled number `TextField` (`<p>-counter-<a>-input`) and a `Button` named after the action (`<p>-counter-<a>-button`); the updated row shows in the `DescriptionList` |
| counter `floor` | — | `<field> + delta >= floor` in the `UPDATE`'s `WHERE` | 409 when it would pass the floor; the value is unchanged | The 409 shows as an `Alert` (`<p>-alert`); the value shown is unchanged |
| counter `ceiling` | — | `<field> + delta <= ceiling` in the `UPDATE`'s `WHERE` | 409 when it would pass the ceiling; the value is unchanged | The 409 shows as an `Alert` (`<p>-alert`); the value shown is unchanged |

All errors answer `{"error": "<message>"}`. Messages never contain SQL. Unknown keys in a body are stripped
by zod, as in v2.

The panel-frame-ui pieces come from the "Spec concept | Component" table in
[PLAN-house-stack.md](PLAN-house-stack.md). Generated apps use our copy,
`hamilton-sky/hamilton-sky-panel-frame-ui`. The column names panel-frame-ui because it is the default kit: the pages
render through the UI component contract (`web-ui/contract.ts`), and the shadcn and MUI kits draw the same pieces.
The spec's `ui` picks the kit, theme and motion level; see [ui-kits.md](ui-kits.md).

## Pinned versions

Every generated app pins these exact versions in its `package.json`.

| Package | Version | Kind |
| --- | --- | --- |
| `express` | 5.3.0 | dependency |
| `zod` | 4.6.7 | dependency |
| `drizzle-orm` | 0.45.4 | dependency |
| `@electric-sql/pglite` | 0.6.1 | dependency |
| `drizzle-kit` | 0.31.11 | devDependency |
| `typescript` | 5.9.3 | devDependency |
| `@types/node` | 24.19.4 | devDependency |
| `@types/express` | 5.0.6 | devDependency |
| `react` | 19.3.1 | dependency (with `--ui`) |
| `react-dom` | 19.3.1 | dependency (with `--ui`) |
| `lucide-react` | 1.87.0 (ISC), icons in every kit; `web-ui/lucide-icons.json` lists its names | dependency (with `--ui`) |
| `panel-frame-ui` | 0.2.5 from commit `9a38c04`, `file:vendor/panel-frame-ui-0.2.5-9a38c04.tgz` (sha256 pinned in `src/web/vendor.ts`) | dependency (with `--ui`, kit `panel-frame-ui`) |
| `motion` | 12.43.0 | dependency (with `--ui` and kit `shadcn` or `mui`; panel-frame-ui brings its own) |
| `tailwindcss`, `@tailwindcss/vite` | 4.3.5 | devDependency (kit `shadcn`) |
| `class-variance-authority` / `clsx` / `tailwind-merge` | 0.7.1 / 2.1.1 / 3.7.0 | dependency (kit `shadcn`) |
| `@mui/material` / `@emotion/react` / `@emotion/styled` | 9.5.0 / 11.14.0 / 11.14.1 | dependency (kit `mui`) |
| `vite` | 8.4.0 | devDependency (with `--ui`) |
| `@vitejs/plugin-react` | 6.3.0 | devDependency (with `--ui`) |
| `@types/react` | 19.3.3 | devDependency (with `--ui`) |
| `@types/react-dom` | 19.3.0 | devDependency (with `--ui`) |

## Postgres error code to HTTP status

Drizzle wraps the driver's error, so the code is read from `error.cause.code`.

| Postgres code | Name | When | HTTP status |
| --- | --- | --- | --- |
| 23505 | unique_violation | A duplicate value in a `unique` field → 409 | 409 |
| 23001 | restrict_violation | Deleting a parent that still has `restrict` children → 409 | 409 |
| 23503 | foreign_key_violation | A ref field names no existing parent row → 400 | 400 |
| 23514 | check_violation | A `min`/`max` check fails (only if validation were bypassed) → 400 | 400 |

Why 23503 is 400 and not 409: under `ON DELETE RESTRICT` deleting a parent raises 23001, so 23503 only comes
from an insert or update that names a missing parent. That is bad input, and the blog acceptance test
expects 400 for it.

## File layout

The generated app, with `<n>` the resource name in kebab case:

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

Runtime files are copied as they are from `backend-runtime/` in this repo.

Nothing else belongs in the app folder. `node dist/backend/check-layout.js <appDir>` checks that every file is
one of: listed in `.codegen-manifest.json` with an unchanged sha256, a `*.custom.ts` file, a path listed in
`.codegen-keep`, or tool output (`node_modules/`, `dist/`, `drizzle/`, `.git/`, `package-lock.json`,
`*.tsbuildinfo`). It prints one `- ` line per problem (edited, missing or stray file, or no usable manifest)
with the way on, and exits 5.

With `--ui <name>` the app also has (web runtime files are copied as they are from `web-runtime/`):

```
tsconfig.web.json   strict, jsx react-jsx, bundler resolution, DOM + node types, include src/web
vite.config.ts      root src/web, base /ui/, outDir dist/web; inlines the theme bootstrap in <head>
vendor/panel-frame-ui-0.2.5-9a38c04.tgz   the vendored panel-frame-ui tarball (panel-frame-ui kit only)
ui-pages.json       every page URL pattern per resource and one valid sample body each (generated)
src/server/web.ts   serves dist/web at /ui, index.html for client routes                (runtime)
src/web/index.html, src/web/main.tsx   the shell: the kit's Shell, nav links, ModeControl   (generated)
src/web/routes.tsx  RESOURCES: every page config, parents first                           (generated)
src/web/<n>.tsx     one resource's page config and its typed API calls                   (generated)
src/web/runtime/router.ts, navigation.tsx   the four URL shapes under /ui, pushState     (runtime)
src/web/runtime/api.ts      fetch JSON, ApiError, resourceApi()                           (runtime)
src/web/runtime/config.ts   ResourceConfig, displayOf(), homeUrl()                        (runtime)
src/web/runtime/form.ts     coerce(), initialValues(), formBody(), fieldErrors()          (runtime)
src/web/runtime/list-page.tsx, form-page.tsx, detail-page.tsx, data-table.tsx, states.tsx, pages.tsx  (runtime)
src/web/ui/contract.ts      the UI component contract every kit implements                (web-ui/, copied)
src/web/ui/index.tsx, ...   the spec's kit: its adapter and CSS (web-ui/<kit>/), plus web-ui/shared/ files it uses
src/web/ui/theme.ts, theme.css   the spec's theme as tokens and --ui-* properties, and the motion level (generated)
dist/ui-ssr/index.js        the kit built for the server by test/ui-components.test.ts
test/ui-components.test.ts  renders every contract component of the kit and checks its DOM (generated)
test/web-serve.test.ts, web-router.test.ts, web-api.test.ts, web-form.test.ts            (runtime)
```

## Python backend (`--backend python`)

The same spec and model, built with `--backend python`: Pydantic v2 in place of zod, SQLAlchemy 2 and Alembic in
place of drizzle and drizzle-kit, FastAPI in place of Express, on SQLite and Python 3.13. The HTTP API, the
statuses and the messages are the TypeScript app's, so the UI and the stepper workflows do not change. The UI
column above holds for both backends. `<module>` is the resource name in snake case with a trailing `_` after a
Python keyword or a name `server/tables/__init__.py` binds (`OrderLine` → `order_line`, `Class` → `class_`), `<T>`
is the resource name, and `<table>` is the path with `_` for `-` (`order-lines` → `order_lines`).

### The map, Python column

| Spec concept | Pydantic | SQLAlchemy (Alembic migrates it) | FastAPI |
| --- | --- | --- | --- |
| resource | One module `server/models/<module>.py`: the row model `<T>` and the inputs `Create<T>`, `Replace<T>`, `Update<T>`; snake_case attributes, camelCase JSON (aliases) | One `Table` `<table>` in `server/tables/<module>.py` on the shared `metadata` of `server/tables/__init__.py` (its naming convention names every constraint) | One `APIRouter` in `server/routers/<module>.py`, built by `router(db)` and included by `create_app(db)` in `server/app.py` |
| id (generated) | `id: str` on the row model, never read from a body | `Column("id", Text, primary_key=True, default=new_id)`: a random UUID as text | `{id}` takes any string, decoded from the raw path as `decodeURIComponent` decodes it; an unknown id is 404 `<T> not found` |
| createdAt (generated) | `created_at`, written as `createdAt` the way JavaScript's `toISOString()` writes it | `created_at` `DateTime`, UTC to the microsecond | Default list order is `created_at`, then `id` |
| path | — | The table name `<table>` | The route base `/<p>` |
| field type `string` | A check that it is a `str` with no NUL; a required string must not be blank after trimming | `Text` | — |
| field type `number` | A JSON number (never a bool); whole values are written as JavaScript writes them (`5`, not `5.0`) | `Float` | — |
| field type `integer` | A safe integer (`Number.isSafeInteger`), bounded to 32 bits as zod's `.int()` | `Integer` | — |
| field type `boolean` | `true` or `false` only | `Boolean` | — |
| `optional` | Not required in any input; `None` on the row | `nullable=True`; an unset field comes back as `null` | `PUT` without the field clears it to `null` |
| `default` | Left out on create takes the default; required on `PUT` | `server_default` | — |
| `unique` | At most 800 characters for a string (as on TypeScript) | `unique=True` (`<table>_<column>_unique`) | SQLite 2067 → 409 `<f> must be unique` |
| `min` / `max` | 400 `<f> must be at least <n>` / `at most <n>` | `CheckConstraint` `<table>_<column>_min` / `_max` (a backstop) | SQLite 275 → 400 |
| `format: "email"` | v2's regex, `<f> must be an email` | — | — |
| `format: "date"` | `YYYY-MM-DD` in ASCII digits, and the same day read back, else `<f> must be a date written YYYY-MM-DD` | `Text` | — |
| `values` | One of the list, else `<f> must be one of <a>, <b>, ...` | `Text` | — |
| `immutable` | In `Create<T>` only; sent to `PUT` or `PATCH`, 400 `<f> cannot be changed` | — | — |
| ref `field` | A required string | `ForeignKey("<parent table>.id", ondelete=...)`, `nullable=False` | The router checks the parent exists first: 400 `<f> does not match an existing row in <parent path>` |
| ref `onDelete: restrict` | — | `ondelete="RESTRICT"` | The router checks for children first: 409 `the row still has <child path>; delete them first` (SQLite 1811 behind it) |
| ref `onDelete: cascade` | — | `ondelete="CASCADE"` (foreign keys are switched on for the connection) | — (the database deletes the children) |
| ref `nestedList` | — | `select(<child>).where(<child>.c[<ref column>] == id)` | `GET /<parent path>/{id}/<p>`; 404 for an unknown parent |
| operation `create` | `Create<T>` | `insert(...).returning(...)` | `POST /<p>` → 201 with the row |
| operation `list` | `<T>` per row | `select(...)` | `GET /<p>` (and `HEAD`) → 200 with an array |
| operation `get` | `<T>` | `select(...).where(id == ...)` | `GET /<p>/{id}` → 200, or 404 |
| operation `replace` | `Replace<T>` | `update(...).returning(...)` | `PUT /<p>/{id}` → 200, or 404 |
| operation `update` | `Update<T>` (every field optional) | `update(...).returning(...)` | `PATCH /<p>/{id}` → 200, or 404 |
| operation `delete` | — | `delete(...).returning(id)` | `DELETE /<p>/{id}` → 204 with no body, or 404 |
| `filters` | — | `and_(column == value, ...)` from `filter_where()` in `server/listing.py` | `?<field>=<value>`, parsed as `src/server/list.ts` parses it |
| `sort` / `caseInsensitive` | — | `order_by(column, created_at, id)`; `func.lower(column)` for `caseInsensitive` (SQLite folds ASCII only) | — |
| `paginate` | — | `.limit(limit).offset(offset)` plus a `func.count()` | `page_params()` in `server/listing.py` → `{"items": [...], "total": N}`; a bad value or a limit above `maxLimit` is 400 |
| counter | A whole-number input, else 400 `<input> must be an integer` | One conditional `UPDATE ... SET <field> = <field> + delta WHERE id = ... AND <bounds> RETURNING *` | `POST /<p>/{id}/<action>` → 200 with the row; 404 for an unknown id |
| counter `floor` / `ceiling` | — | The bounds in the `UPDATE`'s `WHERE` | 409 `<f> cannot go below <floor>` / `above <ceiling>`; the value is unchanged |

Every request's database work runs inside one process-wide lock and one transaction on one SQLite connection
(`server/db.py`), as PGlite is one connection for the TypeScript app; hooks and actions share that transaction
(`ctx.db`). Errors answer `{"error": "<message>"}`, never with SQL, a driver message or a stack trace; anything
unexpected is 500 `internal error` and is logged. Unknown keys in a body are ignored.

**Alembic.** The gate brings a scratch database to head, runs `alembic check`, and writes a new revision into
`migrations/versions/` (`alembic revision --autogenerate`) only when the schema changed, so a spec change is a new
incremental revision and a `SQLITE_PATH` database upgrades instead of breaking. `migrations/env.py` hands the
revision to `server/schema.py`: a new table is created by its exact SQLAlchemy DDL, and a table whose stored
`CREATE TABLE` differs from its DDL is rebuilt with its rows copied back (Alembic itself never compares CHECKs or
generated columns). The app applies every revision to its database at start.

### Python pinned versions

`requirements.txt`, `==` only (`PINS` in `src/backend/python/render.ts`), installed by the gate into the app's
`.venv` with Python 3.13 (`CODEGEN_PYTHON`, default `python3.13`).

| Package | Version | Why |
| --- | --- | --- |
| `fastapi` | 0.165.0 | routes |
| `starlette` | 1.10.0 | FastAPI's own, pinned with it |
| `pydantic` | 2.14.4 | models and rules |
| `sqlalchemy` | 2.1.9 | tables and queries |
| `alembic` | 1.20.1 | migrations |
| `uvicorn` | 0.55.0 | the server `npm start` runs |
| `ruff` | 0.17.6 | gate: lint (its default rule set) |
| `mypy` | 2.4.1 | gate: strict type check |
| `pytest` | 9.2.0 | gate: the generated tests |
| `httpx2` | 2.17.0 | Starlette 1.10's `TestClient` refuses to load without it |

A `--ui` app also has a `package.json` with the UI's packages: the TypeScript `--ui` app's dependencies and
devDependencies minus `express`, `@electric-sql/pglite`, `drizzle-kit` and `@types/express`.

### SQLite error code to HTTP status

SQLAlchemy wraps the driver's error, so the extended code is read from `IntegrityError.orig.sqlite_errorcode`
(`server/http.py`). The routers check refs and restrict children themselves first, so the field and the path are
named; the codes are the backstop.

| SQLite code | Name | When | HTTP status |
| --- | --- | --- | --- |
| 2067 (and 1555) | SQLITE_CONSTRAINT_UNIQUE (_PRIMARYKEY) | A duplicate value in a `unique` field: `<f> must be unique` | 409 |
| 1811 | SQLITE_CONSTRAINT_TRIGGER | Deleting a parent that still has `restrict` children | 409 |
| 787 | SQLITE_CONSTRAINT_FOREIGNKEY | A ref names no existing parent row (the message names no column) | 400 |
| 275 | SQLITE_CONSTRAINT_CHECK | A `min`/`max` check (`<table>_<column>_min`/`_max`): `<f> is out of range`; a computed field's (`<table>_<column>_computed`): `a value is not valid for the database` | 400 |
| 1299 | SQLITE_CONSTRAINT_NOTNULL | A required column left empty (only if validation were bypassed) | 400 |

### Python file layout

```
package.json            scripts.start runs .venv/bin/python -m server.main (with --ui also build, and the UI packages)
pyproject.toml          ruff, mypy (strict; files server, tests, migrations/env.py) and pytest settings
requirements.txt        the pins above                                                    (generated)
alembic.ini, migrations/env.py, migrations/script.py.mako                                  (generated)
migrations/versions/    written by the gate's alembic autogenerate (tool output, like drizzle/)
server/__init__.py, server/models/__init__.py, server/routers/__init__.py                  (generated)
server/tables/__init__.py  metadata with its naming convention, new_id(), now()           (generated)
server/models/<module>.py   the row model and the create, replace and update inputs       (generated)
server/tables/<module>.py   the SQLAlchemy Table                                         (generated)
server/routers/<module>.py  the FastAPI router for one resource                          (generated)
server/app.py           create_app(db): every router plus the runtime's handlers          (generated)
server/main.py          PORT, open_db(SQLITE_PATH), uvicorn                                (runtime)
server/db.py            one connection, the lock, transactions, migrating at start        (runtime)
server/http.py          HttpError, the body reader, validate(), path_id(), errors to JSON (runtime)
server/listing.py       page_params(), filter_where()                                      (runtime)
server/schema.py        the migrations' table create and rebuild                           (runtime)
server/hooks.py         HookContext, the changes, action_route() (only with hooks or actions)  (runtime, optional/)
server/web.py           serves dist/web at /ui (only with --ui)                            (runtime, optional/)
server/<module>_custom.py   the person's hooks and actions (a stub written once)          (custom)
tests/test_app.py       generated contract tests, one per test of the TypeScript app's test/app.test.ts
tests/test_web.py       with --ui: the /ui serving tests, one per test of web-serve.test.ts   (generated)
```

Runtime files are copied as they are from `python-runtime/server/` (and `python-runtime/optional/`);
`python-runtime/tests/` holds the runtime's own tests and is not copied. The layout check treats `*_custom.py` as
custom and ignores the Python tool output (`.venv/`, `migrations/versions/`, `__pycache__/` and `*.pyc`,
`.mypy_cache/`, `.ruff_cache/`, `.pytest_cache/`).

With `--ui <name>` the app also has every UI file of the TypeScript `--ui` app listed above, byte for byte
(`src/web/`, `stepper-site/`, `vendor/`, `ui-pages.json`, `vite.config.ts`, `tsconfig.web.json` and the web tests
under `test/`), but not `test/app.test.ts`, `test/web-serve.test.ts` or `src/server/`, which test and serve
Express. It also has `src/shared/<n>.ts`, `src/db/<n>-schema.ts` and `src/db/columns.ts`.

**Why a Python `--ui` app carries `src/shared/` and `src/db/*-schema.ts`.** The generated pages import the zod
schemas from `src/shared/<n>.ts` (the forms check a body with them before any request) and the row type from
`src/db/<n>-schema.ts`. Keeping those files, rendered by the same `renderZod` and `renderDrizzle`, keeps the UI
byte-equal to the TypeScript app's and the TypeScript output untouched; rendering a UI-only types file instead
would change the page imports for both backends. They are used only by the web build: the Python server never
reads them, and `package.json` keeps `zod` and `drizzle-orm` for that build alone.

## Not yet

Spec v3 adds these. None of the five trial targets needs them, so no adapter handles them yet:

- `ui` per resource: list columns, badge tones, form order, labels and hints.
- `scope: workspace`: a `workspaceId` with a cascade FK on every table, and every query filtered by it.
- `enum` fields: `z.enum`, a text column with a check constraint, a `SelectField`, a `Badge`.
- `audit: true`: a `createdBy()` column.
