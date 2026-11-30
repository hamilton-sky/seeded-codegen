# UI generator (house stack, Phase 2) — Spec

## Problem

Phase 1 (`plans/backend-generator/`) turns an `ApiSpec` (`src/http/spec.ts`) into an Express + zod +
drizzle backend (`node dist/backend/build.js <spec.json> <outDir>`), proven by `npm run accept:backend`
(`27 passed, 0 failed`). There is no UI. A person cannot use the generated app without curl, and nothing
checks the app the way a person would.

`docs/PLAN-house-stack.md` Phase 2 asks for the rest of a whole app: a React UI built on our copy of
panel-frame-ui and served by the generated Express app, plus the "how" for the user's stepper framework
(`/home/claude/playwright-stepper-framework`, Python: page objects and glue actions) and an `http` domain for
the stepper, so request-based workflows can check the UI in a browser and the API over HTTP, with healing
off and never by reading the database.

## Goal and the bar

From the same `ApiSpec`, one CLI call writes a whole app: the Phase 1 backend, a React 19 + Vite UI that the
same Express process serves on the same port, and a stepper site (`poms/<app>/`, `stepper/sites/<app>/`).
A new stepper `http` domain (authored in `stepper-ext/`) lets one workflow mix browser steps and API checks.
The five wired targets are judged by stepper workflows written from each target's `requests.md` only.

**The bar.** `npm run accept:ui` exits 0: for all five targets (todo, books, contacts, inventory, blog)
every stepper workflow passes with healing off and every step reports it acted (no step `failed`, `healed`
or `skipped`), a screenshot exists for every generated page in light and dark mode under
`out/screenshots/<target>/`, every generated app passes strict `tsc` and its generated tests; and
`npm run accept:backend` still prints `27 passed, 0 failed`.

A person's sign-off on the look happens after this feature, from the screenshots (brief, Unsure line kept).

## Stories

### Story 1: Generate a whole app and open it on one port

**As a** developer of the generator, **I want** one command that writes the backend and a UI for a spec,
**so that** `npm start` gives me an app a person can use.

- [ ] `node dist/backend/build.js <spec.json> <outDir> --ui <name>` exits 0 and prints a line starting
      `ok:`; without `--ui` it behaves exactly as before (same files, same output).
- [ ] The CLI gate runs, in the app: `npm install`, drizzle-kit, strict `tsc` for the server and for the
      web code, `vite build`, and the generated tests; any failure prints `GATE FAILED (<step>)` and exits 3.
- [ ] After `npm start` (with `PORT`), `GET /ui/` answers 200 with an HTML page, `GET /` redirects to
      `/ui/`, and every API route answers exactly as in a backend-only app (for example `GET /todos` → 200 `[]`).
- [ ] A client route such as `GET /ui/todos/new` answers the same HTML page; a missing asset such as
      `GET /ui/assets/nope.js` answers 404 JSON `{"error": ...}`; a path that tries to leave the build
      folder (`/ui/..%2fpackage.json`, `/ui/%2e%2e/package.json`) never returns a file outside it.
- [ ] The app installs panel-frame-ui from a tarball inside the app
      (`<outDir>/vendor/panel-frame-ui-0.2.5-e7c7820.tgz`, `package.json` dependency
      `file:vendor/panel-frame-ui-0.2.5-e7c7820.tgz`), not from a registry or a git URL. The CLI reads the
      tarball from `vendor/panel-frame-ui/panel-frame-ui-0.2.5-e7c7820.tgz` in this repo, or from the file
      named by the env var `PFU_TARBALL` when it is set, and refuses one whose sha256 is not the pinned one
      (exit 2, a `- ` line naming the expected and the actual sha256, nothing written). A tester checks this
      without touching the repo: `PFU_TARBALL=<a copy with one byte changed> node dist/backend/build.js ...
      --ui todo`.
- [ ] `--ui` with a name that is not `^[a-z][a-z0-9]*$`, or is a reserved stepper name (`shared`, `http`,
      `db`, `mac`, `ti`, `pathly`, `openlibrary`, `saucedemo`, `phptravels`), exits 2 with a message; so does
      a spec with a resource whose `path` is `ui`.

### Story 2: Manage records in the generated UI

**As a** person using a generated app, **I want** list, create, edit, detail and delete pages for every
resource, **so that** I can do in a browser everything the API lets me do.

- [ ] Every resource has a list page at `/ui/<path>` with a table (`<p>-table`, a `Table`) and a button
      named `New` (`<p>-new`). While the list request is pending the page shows `<p>-loading` (a block with
      `aria-busy="true"` holding `Skeleton`s) and no table; with no rows it shows `<p>-empty` (a block holding an
      `EmptyState` whose heading is `No records yet` and whose action is the `New` button) instead of the table; when the
      request fails it shows `<p>-alert` with the server's message. A boolean cell holds a `Badge`
      `<p>-badge-<f>` whose text is `Yes` or `No`; a ref column shows the parent's display value (its first
      required string field, else its id).
- [ ] When the spec has `filters`, the list has a `FilterBar` with one labelled control per filter
      (`<p>-filter-<f>`: text for strings and numbers, a select with `Any`, `Yes`, `No` for booleans) and a
      button named `Apply`; the table then shows only matching rows. When the spec has `paginate`,
      `<p>-pagination` (a `Pagination`, a `nav` landmark) sits under the table with buttons named `Previous`
      and `Next` and a status text starting `Page <n>`; the table shows at most `defaultLimit` rows, `Next`
      shows the following rows and is disabled when the API returned fewer than `defaultLimit` rows,
      `Previous` is disabled on page 1. The current page is in the URL as `?page=<n>`, so
      `/ui/<p>?page=2` opens page 2.
- [ ] `/ui/<path>/new` is a `Form` with one labelled control per field (`TextField`, `TextArea` for a
      string field named `body`, `content`, `description`, `notes`, `summary` or `text`, `Checkbox` for booleans, `SelectField` listing the parent rows
      for a ref). Submitting checks the values with the same zod schema the server uses and, without
      sending a request, shows each problem as that field's error: the control `<p>-field-<f>` gets
      `aria-invalid="true"`, and its `aria-describedby` names the element with id `<p>-field-<f>-error`,
      whose text is the message (for example `title must not be blank`). A 400 or 409 from the server shows
      as the form's error: `<p>-form-error`, inside the form's `Alert` (`role="alert"`), holds the server's message, and no
      control is marked invalid. Success opens the new row's detail page.
- [ ] `/ui/<path>/<id>` shows the row in a `DescriptionList` (including its id); for a ref declared with
      `nestedList` the parent's detail page also lists its children in a table; for each counter there is a
      labelled number input and a button named after the counter's action that applies it and shows the
      updated row, or the server's error.
- [ ] `/ui/<path>/<id>/edit` exists only when the spec has `replace` (sends `PUT` with every field) or
      `update` (sends `PATCH`); immutable fields are shown read-only there.
- [ ] Delete (only with the `delete` operation) asks in a `ConfirmDialog`; confirming deletes and returns
      to the list; a refusal (for example 409) shows as an `Alert` and the row stays.
- [ ] Every control has a visible label and a `data-testid`.
- [ ] Every page has a theme control: a select inside the element `theme`, labelled `Theme` (visible label
      and accessible name), with the options `System`, `Light` and `Dark`. Choosing `Dark` sets
      `data-theme="dark"` on the `<html>` element; choosing `Light` sets
      `data-theme="light"`. After a reload the `<html>` element still has the chosen `data-theme` before any
      click, and the control shows the chosen option. With nothing chosen yet, `<html>` has
      `data-theme="system"`.

### Story 3: Check the API from a stepper workflow

**As a** tester, **I want** an `http` stepper domain, **so that** a workflow can send requests to the app
and check the answers next to browser steps, without reading the database.

- [ ] `stepper-ext/` holds the domain laid out as in the stepper (`stepper/sites/http/`: register, session,
      preflight, config, actions) plus its unit tests (`stepper/tests/unit/test_http_domain.py`), standard
      library only.
- [ ] `node trial/stepper.mjs check stepper-ext` copies `STEPPER_DIR` to a sandbox, installs the domain and
      its tests there, runs the stepper's unit suite before and after, and prints `stepper check: ok` when
      the install adds no failing test (the suite's existing failures on this host are not counted).
- [ ] `node trial/stepper.mjs run --sandbox <appDir> <workflow.json>...` starts the app fresh for each
      workflow, runs it with `--heal 0`, and prints `<workflow>: passed` per workflow and
      `<P> passed, <F> failed` last; it exits 1 when any step is `failed`, `healed` or `skipped`.
- [ ] `http_request` with no base URL configured, a relative path that does not start with `/`, or a body
      that is not JSON fails the step with a message naming the action; a 4xx answer is not a failure of
      `http_request` (the assertions judge it).

### Story 4: Drive the generated UI from stepper actions

**As a** tester, **I want** the generator to write the page objects and glue actions for each app, **so
that** a workflow names what to do (`todo_create`) and never a selector.

- [ ] A `--ui <name>` app has `stepper-site/poms/<name>/` and `stepper-site/stepper/sites/<name>/` following
      the stepper's three layers: `Locator` objects (label or role first, `data-testid` css fallback),
      `GlueAction` subclasses that build POMs with `_build_pom`, `register.py`, and `config.py` whose
      `load_settings()` reads `<NAME>_BASE_URL`.
- [ ] Installed in a stepper checkout, `python stepper/main.py actions --site <name>` lists the actions in
      Interfaces, and the stepper's own rule tests (failure propagation, action descriptions, page-module
      conventions) still pass.
- [ ] A generated smoke workflow (`stepper/sites/<name>/workflows/<name>_smoke.json`) that creates, opens,
      edits (when possible) and deletes a row of every resource passes with healing off.
- [ ] An action that did not act fails the step, naming the action and what was missing (an absent
      control, a form that did not submit, a row that is still there after delete).

### Story 5: Judge all five targets in one command

**As a** developer of the generator, **I want** `npm run accept:ui`, **so that** one command proves the
whole app for every wired target.

- [ ] Each wired target has `targets/<t>/workflows/*.json`, written from `targets/<t>/requests.md` only,
      mixing `<t>_` web steps with `http_` steps that check the API agrees.
- [ ] `npm run accept:ui` generates each target with `--ui <t>`, installs the generated site and the http
      domain into `STEPPER_DIR` (default `/home/claude/playwright-stepper-framework`), runs every workflow
      with `--heal 0`, removes everything it installed, and prints `<t>: <W> workflows passed, <F> failed,
      <S> screenshots` per target and `accept:ui: <W> workflows passed, <F> failed, <S> screenshots` last.
- [ ] It saves a full-page PNG for every page in `ui-pages.json`, in light and dark, to
      `out/screenshots/<t>/<resource-path>-<page>-<theme>.png`.
- [ ] After it ends, pass or fail (and after Ctrl-C), `git -C $STEPPER_DIR status --porcelain` prints the
      same as before it started; it refuses to start when a path it would install already exists there.
- [ ] `node trial/accept-ui.mjs <target> ...` runs only the named targets; an unknown name exits 1 and
      lists the known ones.

### Story 6: The backend generator is unchanged

**As a** developer, **I want** Phase 1 to keep working, **so that** the UI never costs the API.

- [ ] `npm run accept:backend` prints `27 passed, 0 failed` and exits 0.
- [ ] `node dist/backend/build.js <spec> <outDir>` without `--ui` writes the same files as before this
      feature (no `src/web/`, no `vendor/`, no `stepper-site/`).

## Scope

In: the `--ui <name>` CLI flag; the web adapter (`src/web/`) and the hand-written UI runtime
(`web-runtime/`); the vendored panel-frame-ui tarball and the script that rebuilds it from commit
`e7c7820`; static serving of the UI by the generated Express app; the generated stepper site and smoke
workflow; the stepper `http` domain in `stepper-ext/`; `trial/stepper.mjs` (install, remove, check, run);
request-based workflows for the five wired targets; `npm run accept:ui` with screenshots; README and
manifest updates.

Not in scope: `*.custom.ts` escape hatches and hooks (Phase 3); the plain-agent comparison (Phase 4); the
Python backend (Phase 5); spec v3 additions (`ui`, `scope`, `enum`): labels come from field names; the
booking, realworld and sky-brain-ids targets; any commit to the stepper or panel-frame-ui repos (the stepper
PR comes later); jscpd, knip and eslint in the generated app (Phase 1 left them out too; tracked by the
house-stack plan); a person's sign-off on the look (after this feature, from the screenshots); changing the
backend's HTTP behaviour.

## Happy path

1. Developer runs `node dist/backend/build.js examples/http/blog.spec.json out/blog --ui blog` → the CLI
   writes the backend, `src/web/`, `vendor/panel-frame-ui-0.2.5-e7c7820.tgz`, `ui-pages.json` and
   `stepper-site/`, then gates it → prints `ok: 2 resources, ... -> out/blog`.
2. `cd out/blog && PORT=3000 npm start` → one process serves `/ui/` and `/authors`, `/posts`.
3. A person opens `http://127.0.0.1:3000/` → redirected to `/ui/` → the Authors list (empty state) with
   navigation to Posts and a theme control.
4. They add an author, then a post choosing that author in the Author select → the post's detail page;
   the author's detail page lists the post; deleting the author shows the refusal (409) in an alert.
5. `npm run accept:ui` → for each target: generate, install into the stepper checkout, run the target's
   workflows with healing off against a fresh app each, take light and dark screenshots of every page,
   remove the installed files → `accept:ui: <W> workflows passed, 0 failed, <S> screenshots`, exit 0.

## Edge cases

| Trigger | Expected behaviour | Handled in ticket |
|---|---|---|
| Spec without `--ui` | Output and gate exactly as Phase 1 | 01 |
| `--ui` name invalid or reserved; resource path `ui` | Exit 2 with a message, nothing written | 01 |
| Tarball changed (`PFU_TARBALL` pointing at a changed copy, or the repo file edited) | CLI exits 2 naming the expected and actual sha256, nothing written | 01 |
| `/ui/..%2f...`, `/ui/%2e%2e/...`, `/ui/assets/missing.js` | Never a file outside `dist/web`; missing asset is 404 JSON | 01 |
| UI not built (`dist/web` missing) | `/ui/` is 404 JSON; the API still works | 01 |
| Resource without `get`, `list`, `replace`/`update` or `delete` | That page or button is not generated; links to it are left out | 02 |
| Form value fails zod (blank required string, number out of range, bad email) | `#<p>-field-<f>-error` holds the message, the control has `aria-invalid="true"` and `aria-describedby` naming it, no request sent | 02 |
| Server answers 409 (duplicate unique, restrict delete, counter past floor) | Form or page `Alert` with the server's message; data unchanged | 02 |
| Number field typed as text (`12abc`) | Field error, no request | 02 |
| Ref select when the parent list is paginated | Options loaded page by page up to the parent's `maxLimit` | 02 |
| `http_request` to an unreachable app | Step fails naming the URL and the error | 03 |
| Unresolved `{{name}}` in an http step | Step fails naming the missing name (as the db domain does) | 03 |
| A path already present in `STEPPER_DIR` | `trial/stepper.mjs install` refuses before copying anything | 03 |
| Install interrupted (error, Ctrl-C) | Everything installed so far is removed | 03, 06 |
| Glue action whose control is missing or whose submit does not land | Step `failed`, naming the action and the method | 04 |
| `<app>_delete` when the page shows an error | Step `failed` unless `expect_error` was given | 04 |
| A workflow step skipped by `when` | Counted as not acted: the run fails | 03, 06 |

## Design

```mermaid
flowchart LR
  SPEC[ApiSpec] --> CLI["dist/backend/build.js --ui name"]
  CLI --> BE["renderBackend (Phase 1, unchanged)"]
  CLI --> WEB["src/web: renderWeb"]
  WEB --> APPWEB["app/src/web: per-resource config + routes"]
  RT[web-runtime/] -->|copied| APPWEB
  WEB --> ST["app/stepper-site: poms + glue + smoke workflow"]
  WEB --> PAGES[app/ui-pages.json]
  V["vendor/panel-frame-ui tgz (sha256 pinned)"] -->|copied| APP[app/vendor]
  CLI --> GATE["gate: npm install, drizzle-kit, tsc x2, vite build, tests"]
  GATE -- fails --> X["GATE FAILED, exit 3"]
  ACC[npm run accept:ui] --> CLI
  ACC --> TS[trial/stepper.mjs]
  TS -->|install / remove| STEP[STEPPER_DIR]
  EXT["stepper-ext: http domain"] --> TS
  WF["targets/t/workflows (from requests.md)"] --> TS
  TS -->|"run --heal 0"| STEP
  STEP -->|web steps| UI["app /ui/"]
  STEP -->|http steps| API["app /path"]
  ACC --> SHOT["trial/screenshots.py"] --> OUT[out/screenshots/t]
```

The generated app (only the parts this feature adds):

```
package.json        + react, react-dom 19.3.1, zod (already), panel-frame-ui file:vendor/...tgz;
                    dev: vite 8.4.0, @vitejs/plugin-react 6.3.0, @types/react 19.3.3, @types/react-dom 19.3.0
                    scripts: build (vite build), typecheck (both tsconfigs)
tsconfig.json       as Phase 1, excluding src/web
tsconfig.web.json   strict, jsx react-jsx, moduleResolution bundler, lib DOM, include src/web
vite.config.ts      root src/web, base /ui/, outDir dist/web
vendor/panel-frame-ui-0.2.5-e7c7820.tgz
src/server/app.ts   + mounts web() at /ui and redirects / to /ui/, before notFound (generated)
src/server/web.ts   static serving of dist/web with index.html for client routes      (runtime)
src/web/index.html, main.tsx, routes.tsx                                              (generated)
src/web/<n>.tsx     per resource: columns, fields, filters, counters, api calls        (generated)
src/web/runtime/    router, api client core, ListPage, FormPage, DetailPage, Shell     (runtime)
test/ui-components.test.ts  renders every panel-frame-ui component the adapter uses   (generated)
test/web-*.test.ts  runtime unit tests (pure helpers)                                  (runtime)
ui-pages.json       every page URL pattern and a sample body per resource (for screenshots)
stepper-site/poms/<name>/ and stepper-site/stepper/sites/<name>/                       (generated)
```

### Decisions

- **How the CLI grows a UI** — options: (A) an optional `--ui <name>` flag on `dist/backend/build.js`;
  (B) a second CLI that duplicates the spec checks and the gate. Chosen: A. Why: one gate code path, and
  without the flag the output is byte-identical, which Story 6 tests.
- **Where the UI lives on the port** — options: (A) under `/ui/` with path routing, `/` redirecting there;
  (B) at `/` with hash routing (`/#/todos`). Chosen: A. Why: resource paths like `/todos` are API routes and
  must keep answering JSON; a fixed prefix cannot clash with any path the spec allows except `ui`, which
  `--ui` refuses. B would leave `/` serving HTML where Phase 1 answers JSON 404.
- **How generated apps get panel-frame-ui** — options: (A) a tarball packed once from commit `e7c7820`,
  kept in this repo under `vendor/panel-frame-ui/` with its sha256, copied into each app and installed as
  `file:vendor/...tgz`; (B) a `git+https` dependency at that commit. Chosen: A. Why: the package's `dist` is
  not committed upstream and its `prepack` needs pnpm, so B would build on every install and needs the
  network; the tarball is 31 KB (spike) and works offline.
- **Routing in the browser** — options: (A) a ~50 line router in the UI runtime (`pushState` + `popstate`
  over four URL shapes); (B) `react-router`. Chosen: A. Why: four fixed route shapes do not need a library
  and its version churn; the runtime has a unit test for its matcher.
- **Where the adapter's component test runs** — options: (A) a generated `test/ui-components.test.ts` in
  every app, rendering each component with `react-dom/server` under `node --test` (no DOM needed); (B) a test
  in this repo, which would add React and panel-frame-ui to this repo's dependencies. Chosen: A. Why: it runs
  against the exact versions the app pins, inside the existing gate; a unit test here checks that the
  list of rendered components covers every component the generated pages import. Spike: SSR of
  `TextField`, `Checkbox`, `Table`, `ConfirmDialog`, `Pagination` under `node --test` passed, and caught a
  wrong prop name (`rowKey`).
- **UI tests in the app** — options: (A) `node --test` only, with JSX kept out of tested files (runtime
  helpers are plain `.ts`); (B) add vitest + jsdom. Chosen: A. Why: Phase 1 apps already test with
  `node --test`; page behaviour is proven in a real browser by the stepper workflows.
- **Counters in the UI** — options: (A) a labelled number input and a button per counter on the detail
  page; (B) API only. Chosen: A. Why: inventory's request says a person can adjust stock; a whole app a
  person accepts needs it. A person may overrule this (see map.md Open questions).
- **Installing into the stepper** — options: (A) copy into `STEPPER_DIR`'s working tree, remove afterwards
  (the brief); (B) load from an outside path (the stepper only globs `stepper/sites/*/register.py`, so B
  would need a stepper change). Chosen: A, with a `--sandbox` mode used by ticket checks that first copies
  `STEPPER_DIR` (9 MB without `.git`) to `out/stepper-sandbox/` so a check never writes to the real checkout.
- **Healing off** — `python stepper/main.py run <workflow> --heal 0` (`--heal` defaults to 0 in
  `stepper/cli.py`; passed explicitly so a changed default cannot turn it on). A `healed` step makes `run`
  exit 1 anyway.
- **"Every step reports it acted"** — read from `--ci-output <file>` (`_build_ci_summary` in
  `stepper/main.py`): `failed`, `healed` and `skipped` must all be 0 and `passed` must equal `total_steps`.
- **One fresh app per workflow** — `trial/stepper.mjs run` restarts the app (in-memory PGlite) for each
  workflow so workflows never depend on each other's data.
- **Screenshots** — options: (A) a small Playwright Python script (`trial/screenshots.py`, the venv's
  playwright 1.56.0) driven by `ui-pages.json`; (B) a generated stepper workflow per app. Chosen: A. Why:
  screenshots are not a judgement and need no page objects; the theme is set through the
  `panel-frame-theme` localStorage key that `ThemeProvider` reads (`src/theme-provider.tsx` in the clone).
- **Long text** — options: (A) `TextArea` for string fields with a long-text name (`body`, `content`,
  `description`, `notes`, `summary`, `text`); (B) `TextField` everywhere until spec v3's `ui` says otherwise.
  Chosen: A. Why: the blog's post body is the only long text in the five targets and a one-line input for it
  would not pass a person's look; the list is one constant in `src/web/`.
- **The generated root test with `--ui`** — Phase 1's generated `test/app.test.ts` asserts `GET /` is a
  JSON 404, which a `--ui` app's redirect breaks. Options: (A) `renderTests(model, { ui: true })` emits
  instead "GET / redirects to /ui/" (302, `Location: /ui/`, fetched with `redirect: "manual"`) and moves the
  JSON-404 check to an unknown path (`/no-such-route`); (B) `renderWeb` string-replaces that block in
  Phase 1's output. Chosen: A. Why: the generator owns its test text instead of patching it, and with no
  option the text stays byte-identical, which a test pins.
- **The theme control** — options: (A) panel-frame-ui's `ThemeSelect` driven by `useTheme()`, given
  `aria-label="Theme"` so its accessible name is its visible label (its default is `Color theme`), inside a
  wrapper `data-testid="theme"` (it takes no extra props); (B) `ThemeControl`, which takes only `label` and
  `className`, so its accessible name stays `Color theme`. Chosen: A.
- **Labels** — from field names: camelCase split and capitalised (`isbn` → "Isbn", `phone` → "Phone"); a
  ref field takes its parent's name (`authorId` → "Author"). Workflows match values to controls by label or
  field name, case-insensitively, so a workflow can say "ISBN".

## Interfaces

**CLI.** `node dist/backend/build.js <spec.json> <outDir> [--ui <name>]`. Exit 0 prints `ok: ...`; 1 usage;
2 invalid spec, name or tarball (lines starting `- `); 3 `GATE FAILED (<step>)`. Gate steps with `--ui`:
`npm install`, `drizzle-kit`, `tsc`, `tsc (web)`, `vite build`, `generated tests`.

**Generated app with `--ui <name>`.** `npm start` with `PORT` serves:

| URL | Answer |
|---|---|
| `GET /` | 302 with `Location: /ui/` |
| `GET /ui/`, `/ui/<path>`, `/ui/<path>/new`, `/ui/<path>/<id>`, `/ui/<path>/<id>/edit` | 200 `index.html` |
| `GET /ui/assets/<file>` | the built file, or 404 JSON |
| every API route | unchanged from Phase 1 |

`data-testid` values (`<p>` = resource path, `<f>` = field name, `<a>` = counter action):
`<p>-table`, `<p>-row-<id>`, `<p>-badge-<f>` (inside a row), `<p>-loading`, `<p>-empty`, `<p>-new`, `<p>-field-<f>`, `<p>-submit`, `<p>-form-error`, `<p>-detail`,
`<p>-edit`, `<p>-delete`, `<p>-confirm-delete`, `<p>-filter-<f>`, `<p>-pagination`, `<p>-counter-<a>-input`,
`<p>-counter-<a>-button`, `<p>-alert`, `nav-<p>`, `theme`.

Not a `data-testid`, because panel-frame-ui's field components render their error text with no room for
extra props: a field's error is the element with the HTML id `<p>-field-<f>-error` (the adapter gives each
field control the id `<p>-field-<f>`, the same text as its `data-testid`, and panel-frame-ui derives the error
id from it); while it is shown the control has `aria-invalid="true"` and an `aria-describedby` that contains
that id. The theme in force is the `data-theme` attribute of `<html>` (`light`, `dark` or `system`), and the
choice is kept in `localStorage` under `panel-frame-theme`.

`ui-pages.json`: `{"pages": [{"resource": "<p>", "page": "list|new|new-invalid|detail|edit|delete", "url":
"/ui/<p>/:id"}], "samples": [{"resource": "<p>", "body": {...}, "refs": {"<field>": "<parent path>"}}]}`,
samples ordered parents first.

**Generated stepper site `<name>`** (installed as `poms/<name>/` and `stepper/sites/<name>/`). Settings:
`<NAME>_BASE_URL` (for example `TODO_BASE_URL=http://127.0.0.1:3000/ui`). Every action takes
`extra.resource`, the resource's URL path as the request names it (`todos`, `books`, `items`, `authors`,
`posts`). `values` maps a field's label or name (case-insensitive) to a value; a ref takes the parent's
display value. `id` accepts `{{name}}` from the context.

| Action | extra | Passes when |
|---|---|---|
| `<name>_open_list` | `resource`, `filters?` {label: value}, `page?` (1-based) | the list table (or its empty state) is shown with those filters and page |
| `<name>_create` | `resource`, `values`, `store_id_as?`, `expect_error?` (true or text) | the new row's detail page is shown and its id stored; with `expect_error`, an error containing the text is shown and nothing was created |
| `<name>_edit` | `resource`, `id`, `values`, `expect_error?` | the detail page shows the new values; with `expect_error`, as for create |
| `<name>_open_detail` | `resource`, `id` | the detail page of that row is shown |
| `<name>_assert_detail` | `resource`, `values` | the shown detail page has every value |
| `<name>_delete` | `resource`, `id`, `expect_error?` | the list is shown without the row; with `expect_error`, the error is shown and the row is still there |
| `<name>_counter` | `resource`, `id`, `amount`, `action?` (needed only when the resource has more than one counter), `expect_error?` | the detail page shows the updated row; with `expect_error`, the error is shown |
| `<name>_assert_row` | `resource`, `values`, `present?` (default true) | a row of that resource's table on screen (list page or nested list on a detail page) has every value, or none has when `present` is false |

**Stepper `http` domain** (`stepper-ext/stepper/sites/http/`, installed as `stepper/sites/http/`). Setting:
`STEPPER_HTTP_BASE_URL` (for example `http://127.0.0.1:3000`), optional `STEPPER_HTTP_TIMEOUT` (seconds,
default 10). The session keeps the last response.

| Action | extra | Passes when |
|---|---|---|
| `http_request` | `method`, `path` (starts with `/`), `json?`, `store_as?` | a response arrived (any status); `store_as` stores the parsed body |
| `http_assert_status` | `expected` (int) | the last status equals it |
| `http_assert_json` | `path` (dot path, `items.0.title`; `""` is the whole body), one of `equals`, `contains` (text), `length` (int), `exists` (bool) | the last body matches |
| `http_store` | `path`, `store_as` | the value exists in the last body and is stored |

**`trial/stepper.mjs`** (env `STEPPER_DIR`, default `/home/claude/playwright-stepper-framework`;
`STEPPER_PYTHON`, default `/home/claude/.stepper-venv/bin/python`; `BROWSER_EXECUTABLE_PATH`, default
`/opt/pw-browsers/chromium`):

- `install <src>...` / `remove`: copy every file under each `<src>/poms/` and `<src>/stepper/` into
  `STEPPER_DIR`, refusing if any target path exists; `remove` deletes exactly what was installed (recorded in
  `out/stepper-installed.json`) and the folders it created.
- `check <src>...`: sandbox copy, unit suite before and after install, `stepper check: ok`.
- `run [--sandbox] <appDir> <workflow.json>...`: installs `stepper-ext` and `<appDir>/stepper-site` (if
  any), runs each workflow against a fresh `npm start` of `<appDir>`, removes what it installed, prints
  `<workflow>: passed` or `<workflow>: failed (<why>)` and `<P> passed, <F> failed`.

**Accept script.** `npm run accept:ui` = `npm run build && node trial/accept-ui.mjs`;
`node trial/accept-ui.mjs [<target> ...]`. Output and screenshot paths as in Story 5; app and CI summaries
under `out/accept-ui/<target>/`.

**For tests that need a browser:** `/home/claude/.stepper-venv/bin/python` has playwright 1.56.0; the
browser is `BROWSER_EXECUTABLE_PATH=/opt/pw-browsers/chromium`.

## Migration and compatibility

No breaking change. Without `--ui` the CLI's files and output are unchanged; `renderApp(model)` and
`renderTests(model)` with no option return the same text as today. `accept:backend` generates without `--ui`.

## Risks

- **panel-frame-ui props differ from what the adapter assumes** — the generated component test renders each
  one with the props the pages use, and fails the gate first.
- **The stepper's unit suite has failures on this host before we touch it** (3 of 2177: `anthropic` and
  `setuptools` are not in the venv) — `check` compares before and after instead of requiring all green.
- **Writing into the user's stepper checkout** — install refuses existing paths, removes exactly what it
  wrote, also on error and Ctrl-C, and `PYTHONDONTWRITEBYTECODE=1` keeps `__pycache__` out of its folders;
  checks use `--sandbox`. Level 3 tickets.
- **Static serving is reachable by a hostile caller** — `express.static` (its `send` refuses any decoded
  path with a `..` segment, and with the default `fallthrough` passes that 4xx on to the next handler; see
  map.md § Decisions so far for the source), a fallback that only ever sends `index.html`, tests for
  encoded traversal. Level 3 ticket.
- **Workflows written from requests might not match the generated labels** — labels and values are matched
  case-insensitively by label or field name, and resources by the path the request names.
- **`accept:ui` is slow** (5 × npm install, ~30 workflow runs with a browser) — one fresh app per workflow
  keeps failures local; `node trial/accept-ui.mjs <target>` runs one target.

## UI

Every page sits in `DashboardShell`: brand = the app name, navigation = one link per resource
(`nav-<p>`), toolbar = `ThemeSelect` (`theme`).

```
+--------------------------------------------------------------------+
| blog            |  Posts                               [New post]   |
| > Authors       |  Filter: Published [Any v]  [Apply]               |
| > Posts         |  +--------------+--------------+-----------+      |
|                 |  | Title        | Author       | Published |      |
| Theme [Light v] |  | Hello        | Ada          | (Yes)     |      |
|                 |  +--------------+--------------+-----------+      |
+--------------------------------------------------------------------+
```

```
+--------------------------------------------------------------------+
| blog            |  New post                                         |
|                 |  Title  [__________]  "title must not be blank"   |
|                 |  Body   [__________]                              |
|                 |  [x] Published                                    |
|                 |  Author [Ada        v]                            |
|                 |  (Alert: form error from the server)              |
|                 |  [Create]  [Cancel]                               |
+--------------------------------------------------------------------+
```

```
+--------------------------------------------------------------------+
| blog            |  Author: Ada                 [Edit] [Delete]     |
|                 |  Id      5f0c...                                  |
|                 |  Name    Ada                                      |
|                 |  Posts                                            |
|                 |  | Title | Published |                            |
|                 |  ConfirmDialog: "Delete this author?" [Delete]    |
+--------------------------------------------------------------------+
```

States per page: loading (`Skeleton`, `<p>-loading`), empty (`EmptyState` `<p>-empty`, heading
`No records yet`, with the `New` action), error (`Alert`, `<p>-alert`), busy form (`Form busy`).
