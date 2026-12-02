# Serve the unchanged UI from the Python app, and run the stepper workflows against it

Type: task
Status: open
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
