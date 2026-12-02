# Serve the unchanged UI from the Python app, and run the stepper workflows against it

Type: task
Status: resolved
Blocked by: 03
Test first: yes
Level: 3
Builder: backend
Acceptance: npm run build --silent && node --test plans/python-backend/acceptance/story_6_the_same_ui_and_stepper_workflows_on_the_python_backend.test.mjs
Touches: src/backend/python/, python-runtime/, src/backend/build.ts, src/backend/build.test.ts, trial/accept-ui.mjs, trial/accept-regen.mjs, src/stepper-mjs.test.ts

Builds spec.md § Story 6, with the decisions "The UI keeps its TypeScript type sources" and "The UI's look, packages
and kit tarball come from the TypeScript path, unchanged" (spec.md § Decisions), on main as merged at b8f3ffe.
Blocked by 03: the booking, orders and inventory workflows need the hooks and `custom-python/` files. The projects
workflow needs the business rules (state machine, computed, aggregates) on Python, which were built outside the flow
(spec.md § Decisions, "Business rules on Python"); build on them, do not redo them.

What main changed under this ticket (map.md § Decisions, repair): `renderWeb` is now
`renderWeb(model, name, checks, ui?: Partial<UiOptions>)` (`src/web/kits.ts`: kit, theme, motion), its
`package.json` carries the kit's packages, TanStack Query and Zustand, and `build.ts` copies the kit tarball
(`vendor/<PFU_TARBALL_NAME>`) when `KITS[uiOptions(spec.ui).kit].tarball` is set. Four targets set `ui`
(booking and inventory shadcn, orders mui, projects panel-frame-ui).

- `src/backend/python/render.ts` (new in 01): `renderPythonBackend(model, { ui, checks, uiOptions })` (spec.md
  § Interfaces, Renderer) merges `renderWeb(model, ui, checks, uiOptions)`'s files minus the Express ones, which a
  new Python app never gets (`src/server/*`, `test/app.test.ts`, `test/web-serve.test.ts`, `tsconfig.json`), adds
  `renderZod`'s `src/shared/<kebab>.ts`, `renderDrizzle`'s `src/db/<kebab>-schema.ts` and `backend-runtime/columns.ts`
  as the app's new `src/db/columns.ts` (the pages' type and schema imports), and a `package.json` with the Python
  `start`, the `build` (vite) script and the UI's dependencies only: the `dependencies` and `devDependencies` of the
  `package.json` that same `renderWeb` call returns (so the kit's packages, React, TanStack Query and Zustand come
  from the one place the TypeScript app takes them), without `express`, `@electric-sql/pglite`, `drizzle-kit` and
  `@types/express`. Import the existing renderers and read their output; do not copy them or their package lists.
  A unit test checks the byte-equality of spec.md § Story 6's first bullet for the five examples and for one spec
  per kit (`targets/inventory/spec.json` shadcn, `targets/orders/spec.json` mui, an example with no `ui`:
  panel-frame-ui), each with its own `ui`; another checks those `package.json` dependency lists against the
  TypeScript `--ui` app's, for each kit.
- `python-runtime/optional/web.py` (new), copied to `server/web.py` with `--ui`: `/ui` serves `dist/web` with
  the fallback and refusals of `web-runtime/server/web.ts` (spec.md § Story 6's second bullet), never building a
  filesystem path from the URL itself; the app's `server/app.py` (new in 01) with `ui` redirects `GET /` to `/ui/`.
- `src/backend/python/render-pytest.ts` (new in 01): with `ui`, the app's `tests/test_app.py` (new in 01) has the redirect as its root test
  (as `rootTests(true)`), so its docstrings still equal `renderTests(model, { ui: true })`'s titles; and a new
  app file `tests/test_web.py` (new), rendered only with `ui`, ports `web-runtime/test/web-serve.test.ts` one test per test, each
  docstring that test's title word for word (spec.md § Story 6).
- `src/backend/build.ts`: allow `--backend python --ui <name>` (ticket 01 refused it) and pass `spec.ui` to
  `renderPythonBackend` as `uiOptions`, as `render()` passes it to `renderWeb` for TypeScript; the kit-tarball step
  (read before rendering, added to the plan as `vendor/<PFU_TARBALL_NAME>`) is already backend-neutral and must
  run for Python too, with `PFU_TARBALL` and the sha256 check as for TypeScript. Do not add a `BackendTarget` or
  move that step (map.md § Decisions). The gate adds, before
  `pytest`, `npm install`, `tsc (web)`, `vite build` and `web tests` (`node --test` over the `test/*.test.ts`
  the app has), and the `ok:` line names the UI as the TypeScript one does. A spec's `checks` work as with
  TypeScript.
- `trial/accept-ui.mjs`: `--backend typescript|python` and `target.json`'s `backend` key, as
  `accept-backend.mjs` has them; with `python`: `out/accept-ui-python/<t>/`, `custom-python/` copied, `--backend
  python` passed, screenshots into `out/screenshots-python/<t>/`. Its refusals before anything else stay as they
  are (`src/stepper-mjs.test.ts` keeps passing; add a test there for an unknown `--backend`).
- `trial/accept-regen.mjs`: the Python mode generates with `--ui todo`, as the TypeScript mode does (its `render()`
  passes the UI to `renderPythonBackend`, and its skipped folders gain `node_modules` and `dist` for Python).

## Not in this ticket

- Any change to `src/web/`, `web-runtime/` or the stepper site renderer: the UI must not move.
- npm scripts, CI and docs — ticket 05.

## Done when

- The unit tests pass, the byte-equality test, `src/render-golden.test.ts` and a parity test among them: for the
  five examples with `ui`, the docstrings of the app's `tests/test_app.py` (new in 01) equal `renderTests(model, { ui: true })`'s titles, and
  those of the new `tests/test_web.py` equal the `test(...)` titles of `web-runtime/test/web-serve.test.ts`.
- The byte-equality test covers the spec's `ui` for each kit (shadcn, mui, panel-frame-ui), and the Python `--ui`
  app's `package.json` `dependencies` and `devDependencies` equal the TypeScript `--ui` app's minus `express`,
  `@electric-sql/pglite`, `drizzle-kit` and `@types/express`, for each kit.
- The kit tarball reaches Python apps through `build.ts`'s one step: a `src/backend/build.test.ts` test gives
  `--backend python --ui` on a panel-frame-ui spec an unreadable `PFU_TARBALL` and gets the same refusal, before
  anything is written, as `--ui` without `--backend`; the story 6 acceptance file's byte-equality test (kitchen
  spec, panel-frame-ui) finds `vendor/<PFU_TARBALL_NAME>` in the Python app.
- Nothing under `src/web/` or `web-runtime/` changes (`git diff --name-only a1ce2c7 -- src/web web-runtime` is
  empty), and no `BackendTarget` is added.
- `--backend python --ui todo` on the todos example generates, builds the UI and passes the gate.
- The 9 workflows of the 8 targets pass on Python, with every screenshot taken.
- `node trial/accept-regen.mjs --backend python` (now with the UI) prints `accept:regen: ok`.

```check
# The conductor runs this block before review.
$ npm run build --silent && node --test "dist/**/*.test.js"
prints # fail 0
$ sh -c 'test -z "$(git diff --name-only a1ce2c7 -- src/web web-runtime)$(git ls-files --others --exclude-standard -- src/web web-runtime)" && echo ui-unmoved'
prints ui-unmoved
$ rm -rf out/check-py-04 && npm run build --silent && node dist/backend/build.js examples/http/todos.spec.json out/check-py-04 --backend python --ui todo
prints UI "todo" built
needs the network (pip install, npm install) and python3.13
$ npm run build --silent && node trial/accept-ui.mjs --backend python
prints accept:ui: 9 workflows passed, 0 failed
needs the network, python3.13, the stepper checkout, /home/claude/.stepper-venv and the browser at /opt/pw-browsers/chromium
$ npm run build --silent && node trial/accept-regen.mjs --backend python
prints accept:regen: ok
needs the network (pip install, npm install) and python3.13
```

## Reference

- spec.md § Story 6, § Decisions ("The UI keeps its TypeScript type sources", "Business rules on Python", "The UI's
  look, packages and kit tarball come from the TypeScript path, unchanged"), § Interfaces (Renderer), § Edge cases
  (rows marked 04); map.md § Decisions (the repair lines)
- `src/web/render.ts` `renderWeb`, `src/web/kits.ts` `KITS` and `uiOptions`, `src/web/vendor.ts`,
  `src/backend/build.ts` `render()` and the tarball step, `src/web/render-pages.ts`, `web-runtime/server/web.ts`,
  `web-runtime/test/web-serve.test.ts` (read-only: what the Express side serves and refuses)
- `trial/accept-ui.mjs`, `trial/stepper.mjs` (`stepper.mjs` read-only: it starts the app with `npm start`)

## Answer

Work started at `6565279aa26811ae32be6b9dc17493c2b3c30946` (the plan repair, on top of `bed8be8`). Test-only commit:
`e4aef12`.

**Built**

- `src/backend/python/render.ts`: `renderPythonBackend(model, { ui, checks, uiOptions })` (`PythonRenderOptions`).
  With `ui` it calls `renderWeb(model, ui, checks, uiOptions)` once and keeps its files. It leaves out
  `package.json`, `tsconfig.json`, `src/server/*`, `test/app.test.ts` and `test/web-serve.test.ts`. It adds
  `renderZod`'s `src/shared/<kebab>.ts`, `renderDrizzle`'s `src/db/<kebab>-schema.ts` and `backend-runtime/columns.ts`
  as `src/db/columns.ts`. It also adds `server/web.py` (copied from `python-runtime/optional/web.py`) and
  `tests/test_web.py`. `package.json` gets the Python `start`, renderWeb's `build` and `type`, and renderWeb's
  `dependencies` and `devDependencies` minus `express`, `@electric-sql/pglite`, `drizzle-kit` and `@types/express`.
  With `--ui`, `pyproject.toml`'s ruff `extend-exclude` also lists `stepper-site` (see Decisions). Without `ui` the
  output is unchanged.
- `python-runtime/optional/web.py` (new): `router()` serves `GET`/`HEAD` `/ui` and `/ui/{rest:path}`.
  - `built_files()` lists `dist/web` with `os.walk`, skipping dot files as express.static does.
  - `pick()` looks the URL's name up in that list. It never builds a filesystem path from the URL. A name with no
    extension gets `index.html`. Anything else is `HttpError(404, "not found")`, and so is everything when
    `dist/web` is missing.
- `src/backend/python/render-fastapi.ts`: `renderApp(model, { ui })`. With `ui`, app.py imports `RedirectResponse`
  and `server.web`, defines `to_ui()` (a 302 to `/ui/`), registers it for `GET`/`HEAD` `/`, and includes
  `web.router()` after the resource routers.
- `src/backend/python/render-pytest.ts`:
  - `renderPytest(model, { ui })`: with `ui` the root test is `rootTests(true)`'s pair ("GET / redirects to /ui/",
    "an unknown path is 404 with a JSON error").
  - `renderPytestWeb()` (new) renders `tests/test_web.py`: 8 tests, one per `test(...)` of `web-serve.test.ts`, in
    the same order, each docstring its title. A module fixture serves `create_app(open_db(None))` with uvicorn in a
    thread on a socket bound to 127.0.0.1:0. Requests go out through `http.client`, so `..` and `%2e%2e` reach the
    app as written.
- `src/backend/build.ts`: the `--backend python --ui` refusal is gone. `render()` passes `{ ui, checks: spec.checks,
  uiOptions: spec.ui }` to `renderPythonBackend`. The kit-tarball step is untouched and now runs for Python too.
  With `--ui`, `pythonGate` runs `npm install`, `tsc (web)`, `vite build` and `web tests` (`node --test
  "test/**/*.test.ts"`) after mypy and before pytest, with the same commands as the TypeScript gate. The `ok:` line
  is `ok: N resources, UI "<name>" built, Python backend, ruff and strict mypy clean, web and generated tests passed
  -> <dir>`.
- `trial/accept-ui.mjs`:
  - `--backend typescript|python`, once. Anything else exits 1 naming both, before the stepper refusals and before
    anything is built.
  - `target.json` `backend`: a value other than the two is that target's error line, counted as all of its
    workflows failed.
  - Python goes into `out/accept-ui-python/<t>/`, copies `custom-python/`, passes `--backend python`, and puts
    screenshots in `out/screenshots-python/<t>/`.
  - The existing refusals are unchanged.
- `trial/accept-regen.mjs`: the Python mode builds with `--backend python --ui todo`. Its `render()` passes `{ ui:
  "todo" }`. Its skipped folders gain `node_modules` and `dist`.
- Tests:
  - `src/backend/python/render.test.ts`: byte-equality for 7 specs, the package.json dependency test per kit,
    no-UI-without-`--ui`, and web.py/test_web.py only with `--ui`.
  - `render-pytest.test.ts`: `--ui` parity for the five examples, the redirect test's body, and test_web.py parity
    with `web-serve.test.ts`.
  - `render-fastapi.test.ts`: create_app with `--ui`.
  - `src/backend/build.test.ts`: the tarball refusal is the same for both backends; the UI files, tarball and
    manifest are written; the gate order. The old test "--backend python with --ui exits 1 saying it is not
    supported yet" pinned the refusal this ticket removes, so the test-only commit replaced it.
  - `src/stepper-mjs.test.ts`: an unknown, missing or repeated `--backend` on accept-ui.

**Proof** (run fresh after the last code change)

- Unit tests: `npm run build --silent && node --test "dist/**/*.test.js"` printed `# tests 735`, `# pass 735`,
  `# fail 0`, `# skipped 0`, exit 0. Among the passes:
  - render-golden: 12/12 (`API_SPEC_JSON_SCHEMA is unchanged`, every renderBackend/renderWeb hash for the five
    examples).
  - byte-equality: 7/7 (blog, books, contacts, inventory, todos examples; `targets/inventory/spec.json`;
    `targets/orders/spec.json`).
  - parity: 5/5 `--ui` test_app.py parity, 1/1 test_web.py parity.
  At the test-only commit `e4aef12`, 20 of 88 python render tests failed, 3 of 34 build tests and the new accept-ui
  test failed, and `tsc` reported `renderPytestWeb` missing and the extra arguments.
- Each kit: the byte-equality specs are panel-frame-ui (the five examples, no `ui`), shadcn
  (`targets/inventory/spec.json`) and mui (`targets/orders/spec.json`); a test asserts all three are covered. The
  package.json test passed for todos (panel-frame-ui), inventory (shadcn) and orders (mui). Python
  `dependencies`/`devDependencies` deep-equal the TypeScript `--ui` app's minus the four packages.
- Tarball: the build.test.ts test "--backend python --ui on a panel-frame-ui spec with an unreadable PFU_TARBALL
  exits 2 …" passed. Both backends printed the same `- … missing.tgz …` stdout and wrote nothing. The story 6
  acceptance test "every UI file … is byte-equal" (kitchen spec, panel-frame-ui) passed, and it checks
  `vendor/panel-frame-ui-0.2.5-2bf131c.tgz` against `REPO_PFU_TARBALL`.
- UI unmoved: the check printed `ui-unmoved`. `git grep -c BackendTarget -- src trial python-runtime` found nothing.
- `rm -rf out/check-py-04 && npm run build --silent && node dist/backend/build.js examples/http/todos.spec.json
  out/check-py-04 --backend python --ui todo` printed `ok: 1 resources, UI "todo" built, Python backend, ruff and
  strict mypy clean, web and generated tests passed -> …/out/check-py-04`, exit 0. `node dist/backend/check-layout.js
  out/check-py-04` printed `ok: layout clean`.
- `npm run build --silent && node trial/accept-ui.mjs --backend python` printed, per target:

  | target | workflows passed, failed | screenshots |
  |---|---|---|
  | blog | 1, 0 | 22 |
  | booking | 1, 0 | 18 |
  | books | 1, 0 | 12 |
  | contacts | 1, 0 | 10 |
  | inventory | 2, 0 | 12 |
  | orders | 1, 0 | 28 |
  | projects | 1, 0 | 22 |
  | todo | 1, 0 | 12 |

  The last line was `accept:ui: 9 workflows passed, 0 failed, 136 screenshots`, exit 0, with 136 PNGs under
  `out/screenshots-python/`. A missing screenshot would make it exit 1.
- `npm run build --silent && node trial/accept-regen.mjs --backend python` printed `accept:regen: ok — custom edit
  kept, 10 generated files changed, app built and tested; computed fields regenerated 3 times, the database's row
  kept and its schema a fresh build's`, exit 0.
- Not in Done when (progress checks; nothing changed under `plans/`):
  - The story 6 acceptance file: `# pass 15`, `# fail 0`.
  - The edge_cases rows marked 04: 2/2.
  - TypeScript default still passes: `node trial/accept-regen.mjs` printed `accept:regen: ok — custom edit kept, 8
    generated files changed …`, and `node trial/accept-ui.mjs todo` printed `accept:ui: 1 workflows passed, 0
    failed, 12 screenshots`.
  - Mutation check: I made `server/web.py` serve the normalised path when it is a file. test_web.py's "a path that
    tries to leave dist/web never returns a file outside it" then failed. I reverted the change.

**Decisions**

- **ruff leaves `stepper-site/` alone in a `--ui` app** (`extend-exclude = ["migrations/versions",
  "stepper-site"]`, only with `--ui`). The stepper site is byte-equal to the TypeScript app's and must not move. It
  is code for the stepper checkout, and ruff's wide default set reports 13 findings in it (BLE001, I001). mypy never
  read it (`files` is `server`, `tests`, `migrations/env.py`). This is the generated app's own settings, not the
  repo's lint config.
- **`/ui` and `/ui/` both serve index.html.** The body reader drops one trailing slash, so the app cannot tell them
  apart. Express answers `/ui` with a 301 to `/ui/` (see Shortcuts).
- **The web listing is read on every request**, as express.static checks the disk each time. A UI built after the
  app starts is served, and a removed `dist/web` is the 404 at once.
- **test_web.py uses a real uvicorn server and `http.client`, not TestClient.** web-serve.test.ts does the same with
  `http.request`, and a URL library could normalise the dot segments away before they reach the app.
- **package.json takes `type` from renderWeb's** (`module`). The web tests use top-level await, and the TypeScript
  app is an ES module package. Scripts are only `start` and `build`: `typecheck` names a `tsconfig.json` the Python
  app does not have.
- **Gate env**: the UI steps run with `process.env`, as in the TypeScript gate. The Python steps keep their env
  (no `SQLITE_PATH`, `PYTHONDONTWRITEBYTECODE`).
- **Test fixes after the test-only commit** (none weakens a check):
  - render-pytest.test.ts looked for a triple-quoted docstring, but `pyTest` writes a one-line string literal. The
    search now matches that literal.
  - In build.test.ts, the stand-in `tsc` was written by `printf` inside the stand-in `npm`, which broke its shebang.
    It is now copied from a file. The test also drops `NODE_TEST_CONTEXT` for the CLI it spawns: with it, the gate's
    inner `node --test` reports to the outer runner and exits 0.
  - render.test.ts gained the `stepper-site` exclude assertion.

**Shortcuts taken**

- `GET /ui` (no slash) gets index.html instead of Express's 301 to `/ui/`. The UI links to `/ui/...` and vite's base
  is `/ui/`, so no page depends on it. It is worth changing only if a client checks the redirect. The fix would be to
  keep the trailing slash for `/ui` in the body reader.
- A file in `dist/web` whose name holds a literal `%2F` cannot be served. Encoded slashes stay `%2F` after routing,
  and the lookup does not decode them. Vite never writes such names.

**For later tickets**

- 05: the three Python modes now pass here: `accept-backend` (03), `accept-ui --backend python` (9/9, about 13
  minutes) and `accept-regen --backend python` (now with `--ui todo`, about 2 minutes). Still needed: the npm
  scripts `accept:ui:python` and `accept:regen:python`, and the CI legs.
  - The Python `accept-ui` leg needs Node and npm as well as Python 3.13.
  - The Python `accept-regen` leg now also runs `npm install`.

**Review fixes**

- Round 1, acceptance test 13 ("accept-ui --backend python <target> builds into out/accept-ui-python/<t>/app/ …"),
  `GATE FAILED (npm install): … ENOSPC: no space left on device`. **The cause was the environment, not the code**: the
  machine's disk was full while that run went. About 31 GB of throwaway apps were then deleted, and `df -h /` now
  shows `252G 36G 33G 53%`. No code was changed. Rerun at HEAD `128e163`:
  - `npm run build --silent && node --test plans/python-backend/acceptance/story_6_the_same_ui_and_stepper_workflows_on_the_python_backend.test.mjs`
    printed `ok 13 - accept-ui --backend python <target> builds into out/accept-ui-python/<t>/app/, runs the
    workflows and screenshots into out/screenshots-python/<t>/` and `# tests 15`, `# pass 15`, `# fail 0`,
    `# skipped 0`, exit 0.
  - I then ran the Done when again in full:
    - unit tests: `# tests 735`, `# pass 735`, `# fail 0`.
    - `ui-unmoved`, and no `BackendTarget` (`git grep` exit 1).
    - the todos `--backend python --ui todo` build printed `ok: 1 resources, UI "todo" built, Python backend, ruff and
      strict mypy clean, web and generated tests passed -> …/out/check-py-04`.
    - `node trial/accept-regen.mjs --backend python` printed `accept:regen: ok — custom edit kept, 10 generated files
      changed, …`.
    - `node trial/accept-ui.mjs --backend python` printed `accept:ui: 9 workflows passed, 0 failed, 136 screenshots`,
      exit 0, with blog 22, booking 18, books 12, contacts 10, inventory 12 (2 workflows), orders 28, projects 22
      and todo 12.

## Review findings (round 1, acceptance tests)

the acceptance tests this ticket's `Acceptance:` line maps to it fail: `npm run build --silent && node --test plans/python-backend/acceptance/story_6_the_same_ui_and_stepper_workflows_on_the_python_backend.test.mjs`. the tester wrote them from spec.md, so make them pass; you cannot change them. if one asks for something spec.md does not say, add `## Ask: po` naming the test and the spec line, and stop. the last lines:

  duration_ms: 1597.790868
  type: 'test'
  ...
# Subtest: a missing asset and a path that tries to leave dist/web are the JSON 404
ok 11 - a missing asset and a path that tries to leave dist/web are the JSON 404
  ---
  duration_ms: 15.204469
  type: 'test'
  ...
# Subtest: everything under /ui is the JSON 404 when the UI is not built
ok 12 - everything under /ui is the JSON 404 when the UI is not built
  ---
  duration_ms: 1053.135917
  type: 'test'
  ...
# Subtest: accept-ui --backend python <target> builds into out/accept-ui-python/<t>/app/, runs the workflows and screenshots into out/screenshots-python/<t>/
not ok 13 - accept-ui --backend python <target> builds into out/accept-ui-python/<t>/app/, runs the workflows and screenshots into out/screenshots-python/<t>/
  ---
  duration_ms: 21884.199025
  type: 'test'
  location: '/home/claude/seeded-codegen/plans/python-backend/acceptance/story_6_the_same_ui_and_stepper_workflows_on_the_python_backend.test.mjs:214:1'
  failureType: 'testCodeFailure'
  error: |-
    the last line should start "accept:ui: 1 workflows passed, 0 failed"; got:
    booking: generation failed (exit 3); see out/accept-ui-python/booking/generate.log:
    GATE FAILED (npm install):
    npm warn tar TAR_ENTRY_ERROR ENOSPC: no space left on device, write
    npm error A complete log of this run can be found in: /root/.npm/_logs/2026-12-02T16_23_33_466Z-debug-0.log
    booking: 0 workflows passed, 1 failed, 0 screenshots
    accept:ui: 0 workflows passed, 1 failed, 0 screenshots
    
  code: 'ERR_ASSERTION'
  name: 'AssertionError'
  expected: true
  actual: false
  operator: '=='
  stack: |-
    TestContext.<anonymous> (file:///home/claude/seeded-codegen/plans/python-backend/acceptance/story_6_the_same_ui_and_stepper_workflows_on_the_python_backend.test.mjs:218:10)
    process.processTicksAndRejections (node:internal/process/task_queues:103:5)
    asyn
