# Using seeded-codegen

How to go from a request to a running, checked app. For how the generator is built, see
[architecture.md](architecture.md).

1. [Install and build](#1-install-and-build)
2. [Write a spec](#2-write-a-spec)
3. [Generate the app](#3-generate-the-app)
4. [Pick a look: UI kits, themes, motion](#4-pick-a-look-ui-kits-themes-motion)
5. [Business rules](#5-business-rules)
6. [State management in the UI](#6-state-management-in-the-ui)
7. [Custom code: when the spec is not enough](#7-custom-code-when-the-spec-is-not-enough)
8. [Test it with playwright-stepper-framework](#8-test-it-with-playwright-stepper-framework)
9. [Python backend (FastAPI)](#9-python-backend-fastapi)
10. [Using it with an AI model](#10-using-it-with-an-ai-model)

## 1. Install and build

Node 24 (`.nvmrc`). The generator has no runtime dependencies.

```bash
npm ci
npm run build          # strict tsc into dist/
```

Generating an app runs `npm install` inside it, so it needs the npm registry.

## 2. Write a spec

A spec is a JSON file: a list of **resources**, each with fields, refs to parents, the operations it allows, and its
list options. The smallest useful one (`examples/http/todos.spec.json`):

```json
{ "resources": [ {
  "name": "Todo", "path": "todos",
  "fields": [
    { "name": "title", "type": "string" },
    { "name": "completed", "type": "boolean", "default": false }
  ],
  "refs": [], "operations": ["create", "list", "get", "replace", "delete"],
  "filters": [], "counters": []
} ] }
```

### Resources

| Key | Meaning |
| --- | --- |
| `name` | PascalCase, e.g. `BlogPost` |
| `path` | The URL path, kebab case, e.g. `blog-posts` → `/blog-posts` |
| `fields` | See below. `id` and timestamps are added for you; don't declare them |
| `refs` | Parents: `{ "resource": "Author", "field": "authorId", "onDelete": "restrict" \| "cascade", "nestedList": true }`. `nestedList` adds `GET /authors/:id/posts` and a list on the author's page |
| `operations` | Any of `create`, `list`, `get`, `replace` (PUT), `update` (PATCH), `delete` |
| `filters` | Field names usable as exact-match query parameters, and shown as a FilterBar |
| `sort` | `{ "field": "name", "caseInsensitive": true }` |
| `paginate` | `{ "defaultLimit": 20, "maxLimit": 100 }`: list takes `limit`/`offset` and returns `{ items, total }` |
| `counters` | `{ "action": "adjust", "field": "quantity", "input": "delta", "floor": 0 }`: `POST /items/:id/adjust` with `{"delta": n}` |
| `hooks`, `actions` | Hand-written code; see [section 7](#7-custom-code-when-the-spec-is-not-enough) |

### Fields

| Key | Meaning |
| --- | --- |
| `name`, `type` | camelCase; `string`, `number`, `integer` or `boolean` |
| `optional` | May be left out on create and replace |
| `default` | Used when left out on create (so not required) |
| `unique` | A second row with the same value is a `409` |
| `min`, `max` | Inclusive bounds for numbers |
| `format` | `email`, or `date` (`YYYY-MM-DD`) |
| `values` | The field takes only one of these (a select in the UI) |
| `immutable` | Set on create, refused on edit |
| `label` | The name shown for the field (default: the field name in sentence case) |
| `tones` | On a select field: `{ "<value>": "success" \| "neutral" \| "warning" \| "danger" \| "info" }`, shown as a badge |

A resource takes `"title": "<field>"` (or a list of up to three) to say which text identifies a record in lists,
selects and the delete dialog; left out, it is inferred. See the book chapter `book/chapters/copy.md`. Limits (`min`/`max`, lengths, compare rules) are in `book/chapters/limits.md`, and
`hookSets` (what a hook may set or refuse, so generated tests tolerate it) in `book/chapters/hooks.md`.

Business rules (state machines, computed fields, permissions, jobs, webhooks) add more keys; see
[section 5](#5-business-rules).

### Checks

A spec can carry `checks`: self-tests written as stepper workflow steps, which the app's stepper site ships as
`<name>_check_<check>.json`. They are validated against the stepper before anything is written. They are the agent's
own tests; they never replace workflows written from the request.

### Validation

Every problem is one plain sentence, printed as `- <message>`, for example:

```
- Invoice refers to unknown entity "Customer". Known: Invoice, Payment, Refund.
- Reference cycle: Payment -> Refund -> Payment.
```

The working examples are `examples/http/*.spec.json`, `targets/<t>/spec.json` and `examples/business/helpdesk.spec.json`.

## 3. Generate the app

```bash
node dist/backend/build.js <spec.json> <outDir>                 # backend only
node dist/backend/build.js <spec.json> <outDir> --ui <name>     # backend + UI + stepper site
node dist/backend/build.js <spec.json> <outDir> --backend python  # Python backend (section 9); default is typescript
```

`<name>` is the app's short name (lowercase); it prefixes the stepper actions (`<name>_create`, ...). The build writes the
app, then gates it. On the TypeScript backend the gate is `npm install`, migrations, strict `tsc`, the generated tests,
and with `--ui` the web `tsc` and `vite build`; the Python gate is in section 9. On success:

```
ok: 1 resources, strict tsc clean, generated tests passed -> out/inventory
```

Run it:

```bash
cd <outDir> && PORT=3000 npm start      # API on /, UI on /ui/
npm test                                 # the generated contract tests
```

| Exit | Means |
| --- | --- |
| 0 | Built and gated |
| 1 | Usage error |
| 2 | Invalid spec; nothing written |
| 3 | A gate step failed (`GATE FAILED (<step>):`) |
| 4 | Regenerating would lose a hand edit; nothing written (see [section 7](#7-custom-code-when-the-spec-is-not-enough)) |

Regenerating into the same folder after a spec change is safe: unchanged files stay, your custom files are never
touched, and an edited generated file stops the build unless you list it in `.codegen-keep` or pass `--force`.
`node dist/backend/check-layout.js <outDir>` checks the layout on its own (exit 5 on an edited, missing or stray file).

## 4. Pick a look: UI kits, themes, motion

```json
"ui": { "kit": "shadcn", "theme": "ocean", "motion": "full" }
```

- `kit`: `panel-frame-ui` (default), `shadcn` (Tailwind) or `mui` (Material UI)
- `theme`: `default`, `dark-compact`, `ocean`, `paper` or `terminal`
- `motion`: `none`, `subtle` (default) or `full`; reduced-motion users always get `none`

The same pages and the same stepper workflows work on every kit. Full detail, including how to add a kit or theme:
[ui-kits.md](ui-kits.md).

## 5. Business rules

The spec can declare the rules that kept recurring across apps, and the generator writes the routes, checks,
columns, UI buttons and tests for them:

- **State machines** on a status field: each transition is `POST /<path>/:id/<name>` with guards (child counts),
  an optional effect in custom code, and a button on the detail page.
- **Read-only, computed and aggregate fields**: server-set fields, Postgres generated columns from a formula, and
  `count`/`sum`/`min`/`max`/`avg` over children.
- **Permissions**: roles, an owner field, per-operation rules (`401`/`403`/`404`), and a sign-in bar in the UI.
- **Background jobs and webhooks**: scheduled transitions or custom jobs; signed, retried webhooks through an outbox.

Syntax and every rule: [business-rules.md](business-rules.md). Try `examples/business/helpdesk.spec.json`, which uses
all of them.

## 6. State management in the UI

You don't configure this; the generator handles it and the spec never mentions it.

- **Server state** (rows from the API) goes through one **TanStack Query** cache shared by all pages. Edits and deletes
  show at once and roll back if the server refuses. After a change, every list and row of that resource refetches.
- **UI state** (applied filters, the filter draft, ticked rows for **Delete selected**, a half-filled new-row form) lives
  in a small **Zustand** store per resource page. It survives moving between pages and is gone after a reload.

The runtime is in `src/web/runtime/` of the app (`cache.ts`, `queries.tsx`, `store.ts`); the per-resource store is made
in `src/web/<resource>.tsx`.

## 7. Custom code: when the spec is not enough

The order to try, for anything new:

1. **Say it in the spec**, if the spec can express it.
2. Otherwise, **hooks and custom actions** in `src/server/<resource>.custom.ts`.
3. Otherwise, a generated file you must change by hand, listed in **`.codegen-keep`**.

If the same custom code shows up in two or three apps, it should become a spec feature.

### Hooks and actions

Declare them on the resource:

```json
"hooks": ["beforeCreate", "beforeUpdate"],
"actions": [{ "name": "archive", "label": "Archive" }]
```

The first build writes a typed stub at `src/server/<resource>.custom.ts`; it is never overwritten. A stub hook does
nothing and a stub action answers `501`, so a rule nobody wrote fails visibly. The hooks:

| Hook | Runs | Can |
| --- | --- | --- |
| `beforeCreate(input, ctx)` | after validation, before insert | return a changed input, or throw `HttpError` to refuse |
| `afterCreate(row, ctx)` | after insert | follow-up work; throwing undoes the insert |
| `beforeUpdate(row, change, ctx)` | before PUT, PATCH or a counter | throw to refuse (`change.op` says which) |
| `afterUpdate(row, ctx)` | after the write | follow-up work |
| `beforeDelete(row, ctx)` | before delete | throw to refuse |

Each runs in the write's transaction (`ctx.db`). An action is `POST /<path>/:id/<name>`, handled by the export of the
same name (camelCase), and shows as a button on the detail page. From `targets/inventory/custom/`:

```ts
export async function beforeUpdate(row: Item, change: Change<UpdateItem>, _ctx: HookContext): Promise<void> {
  if (change.op === "counter" && row.archived) throw new HttpError(409, "the item is archived; its stock cannot be adjusted");
}

export async function archive(row: Item, _body: unknown, ctx: HookContext): Promise<Item> {
  const [updated] = await ctx.db.update(items).set({ archived: true }).where(eq(items.id, row.id)).returning();
  if (!updated) throw new HttpError(404, "Item not found");
  return updated;
}
```

Business rules add three more hand-written places: transition `effect`s (in `<resource>.custom.ts`), custom jobs
(`jobs.custom.ts`) and a custom `identify(req)` (`auth.custom.ts`). See [business-rules.md](business-rules.md).

### `.codegen-keep`

One path per line (`#` comments allowed). A listed file is skipped on every regeneration, so it is yours. Prefer the
custom files: a kept file no longer follows spec changes.

## 8. Test it with playwright-stepper-framework

Generated tests prove the code matches the spec. Only checks written **from the request** prove it does what was
asked. Those are [playwright-stepper-framework](https://github.com/hamilton-sky/playwright-stepper-framework)
workflows, which drive the UI in a browser and call the API over HTTP in the same run.

Every `--ui` app ships its own stepper site in `stepper-site/`: POMs, generic actions and a smoke workflow. A workflow
mixes the app's actions with the stepper's `http` domain:

```json
{ "name": "inventory: stock never goes below 0", "steps": [
  { "action": "inventory_create", "description": "UI: add an item",
    "extra": { "resource": "items", "values": { "SKU": "BOLT-M6", "Name": "Bolt M6", "Quantity": 3 }, "store_id_as": "item" } },
  { "action": "inventory_counter", "description": "UI: taking 5 is refused",
    "extra": { "resource": "items", "id": "{{item}}", "amount": -5, "expect_error": true } },
  { "action": "http_request", "description": "API: read it back", "extra": { "method": "GET", "path": "/items/{{item}}" } },
  { "action": "http_assert_json", "description": "API: still 3", "extra": { "path": "quantity", "equals": 3 } }
] }
```

| Action | Does |
| --- | --- |
| `<name>_open_list` | Opens a list, optionally with filters (a range is `{"min": .., "max": ..}`, an `any` filter a list), a sort and a page |
| `<name>_search`, `<name>_filter_range` | Types a query into the list's search box; sets one range filter. Both check the rows that come back |
| `<name>_create`, `<name>_edit` | Fills the form by field label; `expect_error` checks a refusal |
| `<name>_open_detail`, `<name>_assert_detail` | Opens a row; checks the values it shows |
| `<name>_assert_row` | A list row with these values is there (or, with `present: false`, is not) |
| `<name>_counter`, `<name>_action` | Uses a counter or a custom action from the detail page |
| `<name>_delete` | Deletes through the confirm dialog |
| `http_request`, `http_assert_status`, `http_assert_json`, `http_store` | The stepper's `http` domain |

Workflows take labels and values, never selectors. Run `python stepper/main.py book site/<name>` in the stepper
checkout (with the site installed) for each action's exact params.

### Running workflows

The easy way is the acceptance runner, which builds each target, installs its site into the stepper checkout, runs
`targets/<t>/workflows/*.json` with healing off, removes the site again, and takes screenshots:

```bash
STEPPER_DIR=../playwright-stepper-framework \
STEPPER_PYTHON=../.stepper-venv/bin/python \
BROWSER_EXECUTABLE_PATH=/opt/pw-browsers/chromium \
  node trial/accept-ui.mjs inventory
```

`npm run accept:ui` does this for every wired target (`node trial/accept-ui.mjs <t> ...` for some) and prints
`<t>: <W> workflows passed, <F> failed, <S> screenshots` per target, exiting 1 on any failure or missing screenshot. It
reads three variables:

- `STEPPER_DIR`: the stepper checkout (default `/home/claude/playwright-stepper-framework`), on the commit `ci.yml`
  pins or later. It refuses to start when a path it would install is already there.
- `STEPPER_PYTHON`: the stepper's Python, with playwright (default `/home/claude/.stepper-venv/bin/python`).
- `BROWSER_EXECUTABLE_PATH`: the browser (default `/opt/pw-browsers/chromium`).

Screenshots of every page, light and dark, land in `out/screenshots/<t>/`. `npm run accept:backend` does the same
for the HTTP acceptance files (`trial/acceptance/`), and `npm run accept:regen` checks that regenerating after a spec
change keeps the hand-written code.

By hand: copy `stepper-site/poms/<name>` and `stepper-site/stepper/sites/<name>` into the stepper checkout, start the
app, and run

```bash
<NAME>_BASE_URL=http://127.0.0.1:3000/ui STEPPER_HTTP_BASE_URL=http://127.0.0.1:3000 \
  python stepper/main.py run <workflow.json>
```

To make a new target, add `targets/<t>/requests.md` (the request in plain words), `target.json`, and workflows written
from `requests.md` only. See [targets/README.md](../targets/README.md).

## 9. Python backend (FastAPI)

```bash
node dist/backend/build.js <spec.json> <outDir> --backend python [--ui <name>]
```

The same spec, the same model (`buildApiModel`) and the same HTTP API as the TypeScript backend, written as a
Python 3.13 app: per resource a Pydantic v2 model (`server/models/<module>.py`), a SQLAlchemy 2 table
(`server/tables/<module>.py`) and a FastAPI router (`server/routers/<module>.py`), with `server/app.py`
(`create_app`), Alembic migrations (`alembic.ini`, `migrations/`), the pins in `requirements.txt` (`==` only),
ruff, mypy and pytest settings in `pyproject.toml`, and generated contract tests in `tests/test_app.py`, one
pytest test per test of the TypeScript app's `test/app.test.ts`, with the same titles. The hand-written runtime in
`python-runtime/server/` is copied as it is. `<module>` is the resource name in snake case (`OrderLine` →
`order_line`). The database is SQLite on one connection, every request inside one lock and one transaction, as
PGlite is one connection for the TypeScript app. `--backend typescript`, or no `--backend`, writes exactly what it
wrote before.

The gate makes `<outDir>/.venv` with `CODEGEN_PYTHON` (default `python3.13`; it must be 3.13), then runs, each named
in `GATE FAILED (<step>):` when it fails (exit 3): `python venv`, `pip install` (the pins, so it needs PyPI),
`alembic` (a scratch database to head, `alembic check`, and `alembic revision --autogenerate` only when the schema
changed: a spec change becomes a new revision in `migrations/versions/`), `ruff`, `mypy` (strict), with `--ui`
`npm install`, `tsc (web)`, `vite build` and `web tests`, and `pytest` last. It prints
`ok: <N> resources, Python backend, ruff and strict mypy clean, generated tests passed -> <outDir>` (with `--ui`,
`ok: <N> resources, UI "<name>" built, Python backend, ...`). Exit codes are the TypeScript backend's.

`npm start` in the app folder runs `.venv/bin/python -m server.main`, so every harness starts it as it starts a
TypeScript app. It listens on `PORT` (default 3000). `SQLITE_PATH` names the database file (unset: in memory); the
app applies every Alembic revision to it at start, and the gate never touches it.

Custom code goes in `server/<module>_custom.py`, written once as a stub for each resource that declares hooks or
actions, then never again (`wrote stub: <path>`). A stub hook does nothing; a stub action answers 501. The hooks
are `before_create(input, ctx)` (returns the input to write), `after_create(row, ctx)`,
`before_update(row, change, ctx)` (PUT, PATCH and counters; `change` is an `InputChange` or a `CounterChange`),
`after_update(row, before, ctx)` and `before_delete(row, ctx)`, and each action is a function named after it in
snake case, `(row, body, ctx)` returning the row (`POST /<path>/:id/<action>`). `ctx.db` is the SQLAlchemy
connection of the request's one transaction, shared with its write; raising `HttpError(status, message)` (from
`server.http`) anywhere in it answers that status and undoes every write of the request. Rows and inputs are the
Pydantic models (`server.models.<module>`; snake_case attributes, camelCase JSON), tables are
`server.tables.<module>`. Regeneration keeps every `*_custom.py`, and the layout check counts it as custom.

Business rules: the Python backend renders every one the TypeScript backend does: `aggregates`, `computed` (a stored
generated column, with a CHECK that refuses what Postgres would), `readOnly`, `stateMachine`, `whileParent`, `auth`,
`owner`, `permissions`, `jobs` and `webhooks`. A feature a backend does not render exits 2 with one `- ` line naming it
and the backend that has it, before anything is written. The check is `capabilityErrors` (`src/backend/target.ts`)
against the target's `supports` (`PYTHON_CAPABILITIES` in `src/backend/python/render.ts`).

Who is calling, and sign-in. `auth` renders `server/auth.py` (`identify()`, the `x-user-id` and `x-user-role` headers by
default, or `server/auth_custom.py` with `auth.custom`) and the routers' permission checks (401 without a user, 403 for
one the rule does not allow, 404 for a row they may not read), with the TypeScript app's status codes and bodies.
With `auth.providers`, `server/login.py` serves the same `/api/auth/*` routes as the TypeScript app (sign-up, sign-in,
sign-out, session, app-config and, under `AUTH_TEST_SIGNIN=1` outside production, test sign-in): passwords are
Argon2id (`argon2-cffi`), Google is OpenID Connect through Authlib (discovery, PKCE S256, state in a cookie and a
database row, the ID token's signature, issuer, audience, expiry and nonce checked), sessions are rows of
`auth_session` behind the signed `app.session_token` cookie. The app refuses to start without `AUTH_SECRET` and
`AUTH_BASE_URL` in production, without `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` when `google` is a provider, and
with `AUTH_TEST_SIGNIN` or `AUTH_GOOGLE_ISSUER` in production, as the TypeScript app does. The generated tests
(`tests/test_login.py`) carry the same titles as the TypeScript app's, from `src/model/auth-cases.ts`, and use a fake
OpenID provider (`tests/support/fake_oidc.py`).

Jobs and webhooks. A webhook event is queued in the transaction of the write it reports (`server/events.py`, the
`codegen_webhook_outbox` table) and delivered in the background: `POST` to the URL in the webhook's environment
variable with `x-webhook-id`, `x-webhook-event` and, with `WEBHOOK_SECRET`, `x-webhook-signature`, retried with backoff.
Each job runs on its own thread (`server/scheduler.py`; `JOBS=off` starts none); a transition job moves its rows through
the router's own move function, one transaction each. A custom job is a function of `server/jobs_custom.py`.

With `--ui <name>`, the UI is the TypeScript app's, byte for byte: the spec's `ui` (kit, theme, motion) applies as
on TypeScript, the kit tarball is vendored the same way, and the stepper site is the same. The app serves the built
UI under `/ui/` (`server/web.py`), `/` redirects there, and `tests/test_web.py` tests that serving.

The three accept runners take `--backend python`, and a `target.json` may name its `backend`
([targets/README.md](../targets/README.md)). `npm run accept:backend:python`, `npm run accept:ui:python` and
`npm run accept:regen:python` are the Python counterparts of the three `accept:` scripts; they write to
`out/accept-backend-python/`, `out/accept-ui-python/` (screenshots in `out/screenshots-python/`) and
`out/accept-regen-python/`, and need Python 3.13 (`CODEGEN_PYTHON`) and PyPI besides what the TypeScript ones need.

python-runtime's own tests (`python-runtime/tests/`) are not copied into apps. Run them with any generated app's
venv, which holds the pins:
`cd python-runtime && ../out/accept-backend-python/todo/app/.venv/bin/python -m pytest -p no:cacheprovider -q tests`.

What each spec concept becomes in Pydantic, SQLAlchemy and FastAPI, the SQLite error codes and the full file layout
are in [adapter-manifest.md](adapter-manifest.md).

## 10. Using it with an AI model

Give the model `HOUSE_SPEC_JSON_SCHEMA` (`src/http/spec.ts`; it accepts every spec this stack ships, `ui` and business rules included) as its structured-output or tool schema, plus the request.
Run the build; while it exits `2`, send the `- ` lines back and ask for a fixed spec. Keep its own code to the custom
files. `trial/phase4/HOUSE-STACK.md` is the brief the seeded agents get in the trials, and the trial reports
(`trial/REPORT*.md`) compare this loop with a plain coding agent.

### Creating the spec: one call

Keep spec creation to one structured-output call followed by validator retries. A builder tool API, an experiment
comparing the two (`trial/builder-experiment/`), and the research behind both are in the
[spec-authoring report](https://claude.ai/artifact/HtxKtffm147Bu4hCXMfn1e). In that experiment, every way of writing
the spec produced valid, complete specs, and one-shot cost about half as much.

The generator now handles two mistakes models make again and again:

- **A reserved name.** A transition, action or custom job whose name is a reserved word or a hook name
  (`return`, `delete`, `before-create`) is exported with a suffix: `returnAction` or `deleteJob`.
- **A handler the spec does not declare.** If a custom file exports a function the spec never calls, the gate fails
  with `GATE FAILED (custom exports)` before `npm install`. The trial runner then asks for the spec first, since the
  spec is usually what forgot the action.

### Changing an app: a patch, not a rewrite

To change an app the generator built, have the model return a patch to the spec, not a new spec:

```sh
node dist/backend/edit.js spec.json patch.json      # prints one line per change, rewrites spec.json
node dist/backend/build.js spec.json app            # regenerates; custom files are kept
```

- **The patch.** A patch is RFC 6902 operations. In a path, an array element may be named instead of numbered:
  `/resources/Ticket/fields/priority/default`, or `/resources/Comment/refs/ticketId` (a ref is named by its field).
  `PATCH_JSON_SCHEMA` in `src/http/patch.ts` is the structured-output schema for it.
- **The custom files.** The model then sees only the custom files the change touches.
- **The runner.** `trial/edit/run-edit.mjs` does all of it end to end.

For apps the generator did not build, see [existing-apps.md](existing-apps.md).
