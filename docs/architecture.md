# Architecture

How seeded-codegen is built. For how to use it, see [guide.md](guide.md).

> **Keep this page current.** The SOLID refactor ([architecture-review.md](architecture-review.md), plan in
> `plans/solid-refactor/`) is done and this page describes the result. Each section names the files it describes. The
> [module map](#module-map) is the one table to update when a file moves.

## The pipeline

```mermaid
flowchart LR
  R[Request] --> A[Agent writes spec.json]
  A --> PA[parseArgs: --backend looked up in TARGETS]
  PA --> V{validate}
  V -- "- plain-word errors (exit 2)" --> A
  V -- ok --> M[buildApiModel: typed model]
  M --> CAP{capabilityErrors: does target.supports cover specFeatures?}
  CAP -- "no: names the features and a backend that has them (exit 2)" --> A
  CAP -- yes --> RT[target.render and target.stubs]
  REG[(TARGETS: typescript, python)] -.-> PA
  REG -.-> RT
  RT --> UI[renderUi, with --ui] --> WH[target.webHost composes the UI into the app]
  RT & WH --> P{plan: would a hand edit be lost?}
  P -- yes (exit 4) --> A
  P -- no --> O[Files written + .codegen-manifest.json]
  O --> G[target.gate: the backend's own tools; with --ui also the web build]
  G -- fails (exit 3) --> A
  G -- ok (exit 0) --> APP[Running app + stepper site]
  R --> WF[Stepper workflows written from the request]
  WF & APP --> ST[playwright-stepper-framework: browser + HTTP]
```

Every step is deterministic: the same spec gives byte-identical files (`render` runs the target twice and refuses to
continue if the results differ). The model never writes code; it only fills the spec, and every refusal is a sentence it can
act on.

The entry point is `src/backend/build.ts` (`node dist/backend/build.js <spec.json> <outDir> [--ui <name>]
[--backend typescript|python] [--force]`). It is thin: it runs the functions of `src/backend/pipeline.ts` in order, each
returning a `Step` (a value, or an exit code and the exact lines to print), then prints and exits. The target comes from
the registry (`targets.ts`), so the build has no `if (python)`. The stages:

| Stage | What it does | Where |
| --- | --- | --- |
| 1. Parse | `parseArgs` reads the arguments and finds the target in the registry; `checkUiName` checks the `--ui` name; `loadSpec` reads the JSON | `src/backend/pipeline.ts` (`parseArgs`, `checkUiName`, `loadSpec`) |
| 2. Validate | `validate` checks the rough shape, runs `validateHouseSpec` (field types and constraints, refs and cycles, operations, hooks, actions, checks, `ui`, business rules), builds the model, checks the `--ui` spec rules, then the capabilities | `pipeline.ts` (`validate`), `src/http/spec.ts` (`specShapeErrors`, `validateHouseSpec`, `HOUSE_VALIDATORS`), `src/http/business.ts`, `src/http/ui-options.ts` (`uiOptionErrors`), `src/web/render.ts` (`uiSpecErrors`) |
| 3. Model and capabilities | Fills the gaps: ref fields become fields, children are linked, parents ordered before children. Then the features the spec uses are compared with the target's `supports`; a feature the target does not render is refused before anything is rendered | `src/model/api-model.ts` (`buildApiModel`), `src/model/features.ts` (`specFeatures`), `src/backend/target.ts` (`capabilityErrors`) |
| 4. Render | `render` asks the target for one `Map<path, text>` for the whole app, and for its custom-file stubs | `pipeline.ts` (`render`), `src/backend/typescript-target.ts`, `src/backend/python/target.ts`, `src/backend/render*.ts`, `src/backend/python/render*.ts`, `src/web/render.ts` |
| 5. Checks and plan | `vendorTarball` reads the kit tarball; `validateChecks` runs the spec's `checks` through the stepper; `plan` compares with the last run's manifest and `.codegen-keep` and refuses to overwrite a hand edit | `pipeline.ts` (`vendorTarball`, `validateChecks`, `plan`), `src/backend/regen.ts`, `src/web/stepper-tools.ts` |
| 6. Write | `apply` applies the plan, writes custom stubs once, copies the vendored panel-frame-ui tarball when the kit needs it | `pipeline.ts` (`apply`), `src/backend/regen.ts` |
| 7. Gate | `gate` runs the target's own gate: TypeScript: `npm install`, `drizzle-kit generate`, strict `tsc`, the generated tests; Python: a 3.13 venv, pip, Alembic, ruff, strict mypy, pytest; with `--ui` also the web build | `pipeline.ts` (`gate`), the target's `gate` in `typescript-target.ts` or `python/target.ts` |

Exit codes: `0` ok, `1` usage, `2` invalid spec (or a spec the backend cannot render), `3` gate failed, `4` a hand edit
would be lost (or the write stopped halfway), `5` from the separate layout check (`dist/backend/check-layout.js <appDir>`).

## Backend targets

A backend is a `BackendTarget` (`src/backend/target.ts`): its `id` and `label`, the spec features it `supports`,
`render` and `stubs`, the rules for its custom files and tool output (`isCustomFile`, `customPattern`,
`sourceExtensions`, `customDirs`, `ignored`), its `gate`, and an optional `webHost`. The registry
(`src/backend/targets.ts`) is `TARGETS`, one line per backend, with `DEFAULT_TARGET` (TypeScript) and `targetById`.
The CLI's `--backend` choices and usage line, the layout check and regeneration all read it.

`supports` is a set of `SpecFeature`s (`auth`, `hooks`, `actions`, `stateMachine`, `readOnly`, `computed`,
`aggregates`, `owner`, `permissions`, `jobs`, `webhooks`, `whileParent`, `ui`). `ui` is supported exactly when the
target has a `webHost`.

| Target | Supports | Refuses (exit 2) |
| --- | --- | --- |
| `typescript` | every feature | nothing |
| `python` | every feature | nothing |

To add a backend: a folder `src/backend/<lang>/` with its renderers and a `target.ts`, and one line in `TARGETS`.

## Module map

| Path | Role |
| --- | --- |
| `src/model/api-model.ts` | `buildApiModel` (shared by every renderer) and the model types: `ApiModel`, `ModelResource`, `ModelField`, `ModelTransition`, `ModelStateMachine`, `ModelAggregate`, `ChildLink` |
| `src/model/features.ts` | `specFeatures(model)`: the features a spec uses (`SPEC_FEATURES`, `BUSINESS_FEATURES`), checked against each backend target's `supports` |
| `src/shared/` | What every backend and the web layer share: `naming.ts` (`kebab`, `snake`, `tableConst`, `tableSqlName`, `exportName`, `JS_RESERVED_WORDS`), `constants.ts` (`INT_MIN`, `INT_MAX`), `headers.ts` (the generated-file notices), `assets.ts` (`repoAsset`) |
| `src/http/spec.ts` | `ApiSpec` types, `API_SPEC_JSON_SCHEMA` (the model's structured-output schema), `HOUSE_SPEC_JSON_SCHEMA` (the house stack's spec, `ui` included), `validateApiSpec`, `HOUSE_VALIDATORS` (the list `validateHouseSpec` runs), `validateHouseSpec` |
| `src/http/validate-fields.ts`, `validate-hooks.ts`, `validate-checks.ts` | The house validators for field options, hooks and actions, and `checks` |
| `src/http/ui-options.ts` | The spec's `ui` options (kit, theme, motion): `KIT_IDS`, `THEME_IDS`, `MOTION_LEVELS`, `DEFAULT_UI`, `uiOptions`, `uiOptionErrors` |
| `src/http/validate-limits.ts`, `validate-presentation.ts` | Limits and compare rules (`min`, `max`, lengths, `compare`); `title`, `label` and `tones` |
| `src/model/messages.ts`, `src/model/hook-sets.ts` | The one wording of every refusal and field label, shared by both backends and the UI; what a hook may set or refuse (`hookSets`) |
| `src/backend/hook-tests.ts`, `src/backend/python/hook-pytest.ts` | The post-pass that makes generated tests tolerate hooks |
| `src/web/tones.ts` | `toneOf`, `tonesFor`: badge tones from the spec, the state machine or the value's name |
| `src/http/house-schema.ts` | `houseSpecJsonSchema`, which `spec.ts` calls to build `HOUSE_SPEC_JSON_SCHEMA` from the v2 schema |
| `src/http/business.ts` | Business rules: state machines, computed and aggregate fields, permissions, jobs and webhooks; their validation, rendering helpers and `businessFeatures(spec)` |
| `src/http/generate.ts` | The v2 zero-dependency server renderer (`renderApi`); re-exports `buildApiModel` for older callers |
| `src/http/build.ts` | v2 CLI (kept as is; the house stack does not use it) |
| `src/backend/build.ts` | The house-stack CLI (`node dist/backend/build.js`): runs the pipeline's steps in order, prints what they return and exits with their code |
| `src/backend/pipeline.ts` | The build's steps, each unit-tested and returning a `Step`: `parseArgs`, `checkUiName`, `loadSpec`, `validate`, `render`, `vendorTarball`, `validateChecks`, `plan`, `apply`, `gate` |
| `src/backend/target.ts` | The `BackendTarget` contract (`supports`, `render`, `stubs`, the custom-file rules, `gate`, `webHost`) and `capabilityErrors`, the refusal for a feature a target does not render |
| `src/backend/targets.ts` | The registry: `TARGETS` (one line per backend), `DEFAULT_TARGET`, `targetById`. The CLI's `--backend`, the layout check and regen read it |
| `src/backend/typescript-target.ts`, `src/backend/python/target.ts` | `TYPESCRIPT_TARGET` and `PYTHON_TARGET`: what each backend renders, its custom files and its gate |
| `src/backend/typescript-web-host.ts`, `src/backend/python/web-host.ts` | The two web hosts, `TYPESCRIPT_WEB_HOST` and `pythonWebHost` (built as `PYTHON_WEB_HOST` in `python/render.ts`): the files a backend adds to serve, build and test a `--ui` app |
| `src/backend/render.ts` | `renderBackend`: package.json, tsconfig, drizzle config, copies `backend-runtime/` |
| `src/backend/render-zod.ts` | Per resource: `src/shared/<r>.ts` (zod schemas and types) |
| `src/backend/render-drizzle.ts` | Per resource: `src/db/<r>-schema.ts`; `src/db/schema.ts` index |
| `src/backend/render-express.ts` | Per resource: `src/server/<r>-router.ts`; `src/server/app.ts` |
| `src/backend/render-tests.ts` | `test/app.test.ts`: contract tests from the same model |
| `src/backend/render-custom.ts` | The `*.custom.ts` stubs for hooks and actions |
| `src/backend/render-jobs.ts`, `render-rules.ts`, `render-tests-rules.ts` | TypeScript business rules: the jobs and webhook delivery code, the shared rule helpers, and the contract tests for rules |
| `src/backend/python/target.ts` | `PYTHON_TARGET` and the Python gate (venv, pip, Alembic, ruff, strict mypy, pytest) |
| `src/backend/python/render.ts` | `renderPythonBackend`: pins, `requirements.txt`, `pyproject.toml`, copies `python-runtime/`; `PYTHON_FEATURES`, `PYTHON_CAPABILITIES` (what the target `supports`), `PYTHON_WEB_HOST` |
| `src/backend/python/render-pydantic.ts` | Per resource: `server/models/<module>.py` (Pydantic v2 models) |
| `src/backend/python/render-sqlalchemy.ts` | Per resource: `server/tables/<module>.py` (SQLAlchemy 2 tables); the tables index; `checkPythonNames` |
| `src/backend/python/render-fastapi.ts` | Per resource: `server/routers/<module>.py`; the FastAPI app |
| `src/backend/python/render-rules.ts` | Python helpers for business rules: where-clauses, values, f-strings |
| `src/backend/python/render-pytest.ts` | `tests/test_app.py` (the same test titles as the TypeScript contract tests); `tests/test_web.py` with `--ui` |
| `src/backend/python/render-custom.ts` | The `server/<module>_custom.py` stubs |
| `src/backend/python/names.ts` | Python names: modules, attributes, columns, quoting, keyword-safe identifiers |
| `src/backend/python/web-host.ts` | `pythonWebHost`: serves, builds and tests a `--ui` app on the Python backend (`server/web.py`) |
| `python-runtime/` | Hand-written server runtime copied into every Python app (schema, db, paging, main), with its own tests |
| `src/backend/regen.ts`, `layout.ts`, `check-layout.ts` | Safe regeneration (manifest, keep list) and the layout check |
| `src/web/render.ts` | `renderUi`: the UI files, the kit, the stepper site, `ui-pages.json`, from the model and the UI options alone; `renderWeb` (`renderUi` plus the TypeScript web host, kept as a thin wrapper: `src/web/`'s one import from `src/backend/`); `uiSpecErrors` |
| `src/web/host.ts` | The `WebHost` contract each backend target provides, and `UiPackages` |
| `src/web/packages.ts` | `uiPackages`: the UI's npm packages and scripts, which a host merges into its `package.json` |
| `src/web/render-pages.ts` | Per resource: `src/web/<r>.tsx` (page config + Zustand store); routes |
| `src/web/render-stepper.ts` | The app's stepper site (POMs, glue, smoke workflow, spec `checks`) |
| `src/web/stepper-site/` | The Python templates every stepper site is filled from |
| `src/web/kits.ts`, `themes.ts`, `vendor.ts` | Kit registry (npm versions, vite plugins), the five themes, the panel-frame-ui tarball; `kits.ts` and `themes.ts` re-export the UI options from `src/http/ui-options.ts` |
| `src/web/samples.ts` | Sample rows and the page list for screenshots |
| `src/web/stepper-tools.ts` | Runs the stepper's `validate` on a spec's `checks` |
| `backend-runtime/` | Hand-written server runtime copied into every app (db client, columns, HttpError, list paging, main); `optional/` holds what only some apps get (auth, hooks, jobs, and for `auth.providers` `login.ts`, `auth-schema.ts` and the test-only `fake-oidc.ts`) |
| `src/backend/render-login-tests.ts` | `test/login.test.ts` and `test/support/env.ts` of an app with real sign-in |
| `src/backend/render-workspace-tests.ts`, `render-tests-workspaces.ts` | `test/workspaces.test.ts`, `test/workspace-scope.test.ts`, `test/audit.test.ts`, and the per-resource isolation and audit tests of `test/app.test.ts` |
| `web-runtime/optional/` | The sign-in page and session client (`auth.providers`), the workspace switcher and Workspaces page (`auth.workspaces`) and the History panel (`audit`), each copied into a `--ui` app only when the spec says so |
| `web-runtime/web/`, `web-runtime/server/`, `web-runtime/test/` | Hand-written React runtime (pages, router, TanStack Query cache, Zustand store helper), the static file server, and their tests, copied into every `--ui` app |
| `web-ui/contract.ts`, `web-ui/<kit>/`, `web-ui/shared/` | The UI component contract and one adapter per kit |
| `src/gate.ts`, `src/generate.ts`, `src/spec.ts`, `src/rng.ts` | v1, the seed-driven proof of concept (`node dist/gate.js 1000`) |
| `trial/` | Acceptance runners (`accept-backend.mjs`, `accept-ui.mjs`, `accept-regen.mjs`) and the plain-agent trials |
| `targets/` | The sample projects the generator is judged against |

## Generated vs hand-written

The design rule is that **the generator owns the app's file layout**, and code is one of three kinds:

1. **Generated per spec**: zod schemas, drizzle tables, Express routers, page configs, POMs. Rendered from the model as
   straight-line code, recorded with its sha256 in `.codegen-manifest.json`.
2. **Copied runtime**: `backend-runtime/`, `web-runtime/`, `web-ui/<kit>/`. Hand-written once, tested here and in every
   generated app (the `web-*.test.ts` files ship with the app), the same in every app.
3. **The app's own code**: `<resource>.custom.ts` (hooks, actions, transition effects), `jobs.custom.ts`,
   `auth.custom.ts`, and files listed in `.codegen-keep`. Written once as a stub, never overwritten.

The layout check refuses anything else: an edited generated file, a missing one, or a stray file.

## TypeScript backend

A generated app is Express 5 + zod 4 + drizzle on an embedded PGlite (Postgres in WASM), run with Node's type
stripping (`node src/server/main.ts`, no build step). The database is built from drizzle-kit migrations when the app
starts. Per resource:

```
src/shared/<r>.ts        zod: Create/Replace/Update schemas and types (shared with the UI)
src/db/<r>-schema.ts     drizzle pgTable, FKs with onDelete, unique indexes, generated columns
src/server/<r>-router.ts routes: CRUD, filters, sort, paging, counters, actions, transitions, nested lists
```

Errors are one shape everywhere: `{ "error": "<message>" }` with 400 (validation, naming the field), 404, 409
(unique, restrict, floor or ceiling, a disallowed transition), 401/403 (permissions). Hooks and transition effects run
in the same transaction as the write.

## Python backend

`--backend python` renders the same `ApiModel` as a Python 3.13 app; the renderers live in `src/backend/python/`
and the hand-written runtime, copied into every app, in `python-runtime/`.

| Spec concept | TypeScript backend | Python backend |
|---|---|---|
| request and row shapes | zod (`src/shared/<kebab>.ts`) | Pydantic v2 (`server/models/<module>.py`, `render-pydantic.ts`) |
| tables, constraints, migrations | drizzle + drizzle-kit on PGlite | SQLAlchemy 2 tables + Alembic on SQLite (`render-sqlalchemy.ts`, `python-runtime/server/schema.py`) |
| routes | Express routers | FastAPI routers (`server/routers/<module>.py`, `render-fastapi.ts`) |
| business rules | `render-express.ts`, `render-rules.ts` | `render-rules.ts`; computed fields as generated columns with CHECKs matching Postgres |
| contract tests | `test/app.test.ts` | `tests/test_app.py`, same titles (`render-pytest.ts`) |
| custom code | `src/server/<kebab>.custom.ts` | `server/<module>_custom.py` (`render-custom.ts`) |
| UI | served by `web-runtime/server/web.ts` | the same files, served by `server/web.py` |

`PYTHON_CAPABILITIES` in `src/backend/python/render.ts` is what `PYTHON_TARGET` supports (the business rules in
`PYTHON_FEATURES`: aggregates, computed, readOnly, stateMachine, whileParent; plus hooks, actions and ui). A spec using
anything else (auth, owner, permissions, jobs, webhooks) exits 2 naming them, before anything is written, from
`capabilityErrors`. The
database is SQLite on one connection with a process-wide lock around each request's transaction, as PGlite is one
connection for the TypeScript app. Regeneration compares the CREATE TABLE text SQLite stores with SQLAlchemy's DDL and
rebuilds a changed table, keeping its rows. How to use it: [guide §9](guide.md#9-python-backend-fastapi); the full
map, pins and SQLite error codes: [adapter-manifest.md](adapter-manifest.md).

## UI

With `--ui <name>`, the app also gets a React 19 + Vite UI served under `/ui/` on the same port.

```
src/web/<r>.tsx          generated: the resource's page config (fields, labels, kinds) and its Zustand store
src/web/routes.tsx       generated: the route table
src/web/runtime/*        copied: list, form and detail pages, router, api client, TanStack Query cache, store helper
src/web/ui/*             the chosen kit's adapter, contract, theme.css / theme.ts, motion
```

The generated part is data; the behaviour lives in the runtime, which is written and tested once.

- **Component contract.** The runtime imports only `src/web/ui/index.tsx`. Each kit's adapter implements
  `web-ui/contract.ts` and ends with `satisfies UiKit`, so a missing component fails `tsc`. The contract also fixes the
  DOM the stepper reads (testids on native controls, `#<id>-error`, native `<table>` and `<select>`,
  `data-pagination-status`, `alertdialog`). See [ui-kits.md](ui-kits.md).
- **Server state**: one TanStack Query cache (`runtime/cache.ts`, `runtime/queries.tsx`). Optimistic edits and deletes
  with rollback; any change invalidates every list, row and nested list of that resource; refused requests are not
  retried.
- **UI state**: one small Zustand store per resource page (`runtime/store.ts`): applied filters and the filter draft,
  ticked rows, a half-done new-row form. Lives while the tab is open.
- **HTTP calls are the same for both backends**, so either backend serves the same UI.

## Stepper site

Every `--ui` app ships a site for [playwright-stepper-framework](https://github.com/hamilton-sky/playwright-stepper-framework)
under `stepper-site/`, laid out as the stepper's `docs/adding-your-app.md` asks, and following its three-layer rules:

```
stepper-site/poms/<name>/pages/<r>_page.py           POM: Locator objects for every field and button
stepper-site/stepper/sites/<name>/pages/resource_actions.py   glue: generic <name>_* actions over every resource
stepper-site/stepper/sites/<name>/workflows/          <name>_smoke.json + one workflow per spec `check`
```

The generic actions are `<name>_open_list`, `_create`, `_edit`, `_open_detail`, `_assert_detail`, `_delete`,
`_counter`, `_assert_row`, `_search`, `_filter_range` and `_action`. They take labels and values, never selectors. HTTP checks use the stepper's own
`http` domain (`http_request`, `http_assert_status`, `http_assert_json`, `http_store`).

## Tests and CI

| Layer | What proves it | Where |
| --- | --- | --- |
| Generator | Unit and golden tests of every renderer and validator; 1,000 seed specs through v1's gate | `src/**/*.test.ts`, `src/render-golden.test.json` |
| Generated code matches the spec | Generated contract tests, run by the gate | `test/app.test.ts` in each app |
| Copied runtime | Its own tests, shipped in each app | `web-runtime/test/` |
| Kit DOM | Server-renders every component and checks the contract DOM | `test/ui-components.test.ts` in each app |
| App matches the request | HTTP acceptance files and stepper workflows, written from `requests.md` only | `trial/acceptance/`, `targets/<t>/workflows/` |
| Regeneration keeps hand edits | Regenerates after a spec change | `trial/accept-regen.mjs` |

CI (`.github/workflows/ci.yml`) runs four jobs on every PR: build + unit tests + gate, `accept:backend`, `accept:ui`
(stepper pinned to a commit, healing off, no AI key), and `accept:regen`. The README's CI section has the details.

## Where to change what

| To add | Change |
| --- | --- |
| A spec option | `src/http/spec.ts` (type, schema, validation: a validator file and one `HOUSE_VALIDATORS` entry), `src/http/house-schema.ts`, the renderers that use it, a golden test, [guide.md](guide.md) |
| A business rule | `src/http/business.ts` and its renderers; add a `SpecFeature` in `src/model/features.ts` so a target that does not list it refuses it; [business-rules.md](business-rules.md) |
| A UI kit | `web-ui/<kit>/index.tsx` + a `KITS` entry in `src/web/kits.ts`; [ui-kits.md](ui-kits.md) |
| A theme | `src/web/themes.ts` (the contrast test checks it) |
| A stepper action | `src/web/stepper-site/resource_actions.py` (keep its params declared; the stepper validates them) |
| A backend | `src/backend/<lang>/` with a `target.ts` implementing `BackendTarget`, and one line in `TARGETS` (`src/backend/targets.ts`); set its `supports` honestly, the capability check does the rest |
| A sample project | `targets/<t>/` with `requests.md`, `target.json`, `workflows/`; [targets/README.md](../targets/README.md) |
