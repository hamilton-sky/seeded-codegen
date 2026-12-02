# Serve the unchanged UI from the Python app, and run the stepper workflows against it

Type: task
Status: open
Blocked by: 03
Test first: yes
Level: 3
Builder: backend
Acceptance: npm run build --silent && node --test plans/python-backend/acceptance/story_6_the_same_ui_and_stepper_workflows_on_the_python_backend.test.mjs
Touches: src/backend/python/, python-runtime/, src/backend/build.ts, src/backend/build.test.ts, trial/accept-ui.mjs, trial/accept-regen.mjs, src/stepper-mjs.test.ts

Builds spec.md § Story 6, with the decision "The UI keeps its TypeScript type sources" (spec.md § Decisions).
Blocked by 03: the booking, orders, projects and inventory workflows need the hooks and `custom-python/` files.

- `src/backend/python/render.ts` (new in 01): `renderPythonBackend(model, { ui, checks })` merges `renderWeb(model, ui,
  checks)`'s files minus the Express ones, which a new Python app never gets (`src/server/*`, `test/app.test.ts`, `test/web-serve.test.ts`,
  `tsconfig.json`), adds `renderZod`'s `src/shared/<kebab>.ts`, `renderDrizzle`'s `src/db/<kebab>-schema.ts` and
  `backend-runtime/columns.ts` as the app's new `src/db/columns.ts` (the pages' type and schema imports), and a `package.json`
  with the Python `start`, the `build` (vite) script and the UI's dependencies only (`PACKAGE_UI`'s, without
  `express`, `@electric-sql/pglite`, `drizzle-kit` and `@types/express`). Import the existing renderers; do not
  copy them. A unit test checks the byte-equality of spec.md § Story 6's first bullet for the five examples.
- `python-runtime/optional/web.py` (new), copied to `server/web.py` with `--ui`: `/ui` serves `dist/web` with
  the fallback and refusals of `web-runtime/server/web.ts` (spec.md § Story 6's second bullet), never building a
  filesystem path from the URL itself; the app's `server/app.py` (new in 01) with `ui` redirects `GET /` to `/ui/`.
- `src/backend/python/render-pytest.ts` (new in 01): with `ui`, the app's `tests/test_app.py` (new in 01) has the redirect as its root test
  (as `rootTests(true)`), so its docstrings still equal `renderTests(model, { ui: true })`'s titles; and a new
  app file `tests/test_web.py` (new), rendered only with `ui`, ports `web-runtime/test/web-serve.test.ts` one test per test, each
  docstring that test's title word for word (spec.md § Story 6).
- `src/backend/build.ts`: allow `--backend python --ui <name>` (ticket 01 refused it); the gate adds, before
  `pytest`, `npm install`, `tsc (web)`, `vite build` and `web tests` (`node --test` over the `test/*.test.ts`
  the app has), and the `ok:` line names the UI as the TypeScript one does. A spec's `checks` work as with
  TypeScript.
- `trial/accept-ui.mjs`: `--backend typescript|python` and `target.json`'s `backend` key, as
  `accept-backend.mjs` has them; with `python`: `out/accept-ui-python/<t>/`, `custom-python/` copied, `--backend
  python` passed, screenshots into `out/screenshots-python/<t>/`. Its refusals before anything else stay as they
  are (`src/stepper-mjs.test.ts` keeps passing; add a test there for an unknown `--backend`).
- `trial/accept-regen.mjs`: the Python mode generates with `--ui todo`, as the TypeScript mode does.

## Not in this ticket

- Any change to `src/web/`, `web-runtime/` or the stepper site renderer: the UI must not move.
- npm scripts, CI and docs — ticket 05.

## Done when

- The unit tests pass, the byte-equality test, `src/render-golden.test.ts` and a parity test among them: for the
  five examples with `ui`, the docstrings of the app's `tests/test_app.py` (new in 01) equal `renderTests(model, { ui: true })`'s titles, and
  those of the new `tests/test_web.py` equal the `test(...)` titles of `web-runtime/test/web-serve.test.ts`.
- `--backend python --ui todo` on the todos example generates, builds the UI and passes the gate.
- The 9 workflows of the 8 targets pass on Python, with every screenshot taken.
- `node trial/accept-regen.mjs --backend python` (now with the UI) prints `accept:regen: ok`.

```check
# The conductor runs this block before review.
$ npm run build --silent && node --test "dist/**/*.test.js"
prints # fail 0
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

- spec.md § Story 6, § Decisions ("The UI keeps its TypeScript type sources"), § Edge cases (rows marked 04)
- `src/web/render.ts` `renderWeb`, `src/web/render-pages.ts`, `web-runtime/server/web.ts`,
  `web-runtime/test/web-serve.test.ts` (read-only: what the Express side serves and refuses)
- `trial/accept-ui.mjs`, `trial/stepper.mjs` (`stepper.mjs` read-only: it starts the app with `npm start`)

## Answer
