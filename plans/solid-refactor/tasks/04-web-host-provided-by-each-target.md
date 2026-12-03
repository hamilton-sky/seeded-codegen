# Render the UI from the model and UI options alone, and let each backend target host it

Type: task
Status: resolved
Blocked by: 03, 07
Test first: yes
Level: 2
Builder: backend
Acceptance: npm run build --silent && node --test plans/solid-refactor/acceptance/story_5_the_ui_renders_from_the_model_and_ui_options_the_backend_hosts_it.test.mjs
Touches: src/web/host.ts, src/web/packages.ts, src/web/render.ts, src/web/layering.test.ts, src/web/render-ui.test.ts, src/backend/typescript-web-host.ts, src/backend/typescript-target.ts, src/backend/python/web-host.ts, src/backend/python/target.ts, src/backend/python/render.ts, src/backend/render.ts, src/backend/target.ts, src/backend/targets.test.ts, src/model/features.ts, src/backend/typescript-web.ts, src/render-golden.test.ts, src/web/render.test.ts, src/web/pages.test.ts, src/web/stepper-site.test.ts, src/backend/python/render.test.ts, src/phase4-docs.test.ts, src/phase4-judge.test.ts, trial/accept-regen.mjs, trial/stepper.mjs, trial/phase4/judge.mjs, trial/phase4/driver.mjs, trial/phase4/run-seeded.mjs, plans/escape-hatches/acceptance/, plans/python-backend/acceptance/, plans/trial-all-targets/acceptance/, plans/trial-run-2/acceptance/

The review's P1-3 (spec.md § Story 5), built the way ticket 07's Answer says. Everything from
`src/backend/typescript-web.ts` (new under B) to the end of `Touches:` may change **only under option B**: under B,
`src/backend/typescript-web.ts` (new) is created, and each test, trial script and acceptance file changes only the line
that says where `renderWeb` comes from. For `plans/python-backend/acceptance/goal_and_the_bar.test.mjs`, that is
the line for the current build; its baseline still reads the old path. Under option A, none of them changes.

Today `renderWeb` (`src/web/render.ts`) re-renders the TypeScript backend's `package.json` (`PACKAGE`), `tsconfig.json`
(`TSCONFIG`), the app's src/server/app.ts (`renderApp(model, { ui: true })`) and test/app.test.ts (`renderTests(model,
{ ui: true })`), and copies `web-runtime/server/web.ts` (Express static serving) and `web-runtime/test/web-serve.test.ts`.
`renderPythonBackend` calls `renderWeb` and throws away the Express files (`isExpressFile`, `EXPRESS_PACKAGES`,
`packageUi(web.get("package.json"))`).

Build (unquoted paths such as src/server/app.ts are paths inside a generated app):

- `src/web/host.ts` (new): the `WebHost` and `UiPackages` types of spec.md § Story 5, defined by the web side
  (dependency inversion). `src/web/packages.ts` (new): `uiPackages(ui?)`, the UI's own package needs (React, TanStack
  Query, Zustand, Vite, the kit's packages, and the `build` script) that `packageUi` in `render.ts` adds today. It
  does not import `render.ts`, so the TypeScript host can import it without a cycle.
- `renderUi(model, name, checks?, ui?)` in `src/web/render.ts`: everything `renderWeb` returns today except
  `package.json`, `tsconfig.json`, src/server/app.ts, src/server/web.ts, test/app.test.ts and
  test/web-serve.test.ts. It reaches nothing in `src/backend/`.
- `src/backend/typescript-web-host.ts` (new): the TypeScript host. Its `compose` produces those six files exactly as
  today (`package.json` from `PACKAGE` plus `uiPackages`, sorted as today; `tsconfig.json` with `exclude:
  ["src/web"]`; the `ui` variants of `app.ts` and the app test; `web-runtime/server/web.ts` and
  `web-runtime/test/web-serve.test.ts` copied as today). The TypeScript target's `webHost` is it, and its `render`
  for `--ui` is the backend's files, then `renderUi`'s, then the host's.
- `renderWeb(model, name, checks?, ui?)` keeps today's signature and output (`renderUi(...)` composed with the
  TypeScript host), where ticket 07 says. Under A it stays in `src/web/render.ts`, and its import of
  `../backend/typescript-web-host` is the only import from `src/backend/` left in `src/web/` (none of `PACKAGE`,
  `TSCONFIG`, `renderApp`, `renderTests`). Under B it moves to `src/backend/typescript-web.ts` (new), and `src/web/`
  imports nothing from `src/backend/`.
- `src/backend/python/web-host.ts` (new): the Python host, holding what `renderPythonBackend` does for `--ui` today
  (the Python `package.json` from its `PACKAGE` plus `uiPackages` and the type sources' packages, `pyproject.toml`'s
  `stepper-site` exclude, server/web.py, tests/test_web.py, the zod and drizzle type sources and src/db/columns.ts,
  with today's "would overwrite" guards). `renderPythonBackend(model, { ui, checks, uiOptions })` keeps its signature
  and output and composes `renderUi` through it; `isExpressFile` and `EXPRESS_PACKAGES` go.
- A target supports `ui` exactly when it has a `webHost`; `capabilityErrors` gives the `--ui` refusal of spec.md §
  Edge cases for a target without one.

Tests first: `src/web/layering.test.ts` (new) reads every non-test `.ts` under `src/web/` and fails on any import
from `../backend/`; under option A it allows exactly `render.ts`'s one import of `../backend/typescript-web-host`,
and under B it allows none. It fails today.
`src/web/render-ui.test.ts` (new): `renderUi` returns none of the six host files and nothing under src/server/; for
every kit, `renderUi`'s files plus the TypeScript host's equal `renderWeb`'s. `src/backend/targets.test.ts` (extend; the registry ticket makes it new):
both targets have a `webHost` and support `ui`; a stand-in target without one, passed as
`validate(spec, { ...args, ui: "app", target: standIn }, [TYPESCRIPT_TARGET, standIn])`, fails with exit 2 and one
`- ` line naming `ui`, the stand-in's label and `typescript`.

## Not in this ticket

- The UI option types and `uiOptionErrors` moving to the spec side: the spec-side ticket (validators and schema);
  here `src/web/kits.ts` is used as is.
- Dropping the `{ ui }` flag from `renderApp`/`renderTests`/`renderPytest`: not in this feature (the output must not
  change).

## Done when

- The commands.md Test command prints `# fail 0`. Under option A, no existing test file changes. Under B, the
  listed tests change only their `renderWeb` import line.
- `npm run build --silent && node trial/compare-generated.mjs` prints `cases identical` and exits 0.
- `node --test dist/web/layering.test.js dist/web/render-ui.test.js dist/backend/targets.test.js` prints `# fail 0`.
- Both targets host the UI: the `node -e` below prints `typescript:true,python:true`.
- `src/backend/python/render.ts` no longer filters Express files out of `renderWeb`'s output (reviewer reads it).

```check
# The conductor runs this block before review.
$ npm run build --silent && node --test "dist/**/*.test.js"
prints # fail 0
$ npm run build --silent && node trial/compare-generated.mjs
exit 0
prints cases identical
$ npm run build --silent && node --test dist/web/layering.test.js dist/web/render-ui.test.js dist/backend/targets.test.js
prints # fail 0
$ node -e "console.log(require('./dist/backend/targets.js').TARGETS.map((t) => t.id + ':' + Boolean(t.webHost)).join(','))"
prints typescript:true,python:true
```

## Reference

- spec.md § Story 5, § Edge cases, § Design, § Interfaces; tasks/07 Answer (A or B)
- docs/architecture-review.md § P1-3 (read-only)
- src/web/render.ts, src/backend/python/render.ts (the two compositions this replaces)
- src/render-golden.test.ts, src/web/render.test.ts, src/backend/python/render.test.ts (read-only: they must pass)

## Answer

Built under ticket 07's A. Work started at `6bebe970e01106aadb59d84652414a6548fb21c0`. Test-only commit: `0ba7c0f`
(`npm run build` failed there with `Cannot find module '../backend/typescript-web-host'`, `'./packages'`, `'./render'
has no exported member 'renderUi'` and `Property 'compose' does not exist on type '{}'`; the emitted
`dist/web/layering.test.js` failed with `got ["render.ts: ../backend/render","render.ts: ../backend/render-express",
"render.ts: ../backend/render-tests"]`).

**Built**

- `src/web/host.ts` (new): `UiPackages` and `WebHost` (`compose(model, { name, files, packages })`), as spec.md § Story 5.
- `src/web/packages.ts` (new): `uiPackages(ui?)` (the kit's packages, React, TanStack Query, Zustand, the React types,
  the Vite plugin, Vite; `scripts: { build: "vite build" }`). Imports `./kits` and the `./host` type only.
- `src/web/render.ts`: `renderUi(model, name, checks?, ui?)` is today's `renderWeb` minus `package.json`,
  `tsconfig.json`, `src/server/app.ts`, `test/app.test.ts` and the web runtime's `server/` folder and
  `test/web-serve.test.ts` (`HOSTED_RUNTIME_FILES`). `renderWeb` (same signature) is `renderUi` with
  `TYPESCRIPT_WEB_HOST.compose(...)` set over it; `packageUi` and the imports of `PACKAGE`, `TSCONFIG`, `renderApp`,
  `renderTests` are gone, leaving `../backend/typescript-web-host` as the one import from `src/backend/`.
- `src/backend/typescript-web-host.ts` (new): `TYPESCRIPT_WEB_HOST`, composing the six files exactly as before
  (`package.json` = `PACKAGE` + `uiPackages` + the two-step `typecheck`, deps sorted with `localeCompare` as before;
  `tsconfig.json` with `exclude: ["src/web"]`; the `ui` variants of `app.ts` and the app test; `web-runtime/server/web.ts`
  and `web-runtime/test/web-serve.test.ts` copied, refusing to write over one of `renderUi`'s files).
- `src/backend/typescript-target.ts`: `render` with `--ui` is `renderBackend`, then `renderUi`'s files, then the
  host's; `webHost: TYPESCRIPT_WEB_HOST`.
- `src/backend/python/web-host.ts` (new): `pythonWebHost(app)` and `PYTHON_HOST_REPLACES` (`package.json`,
  `pyproject.toml`). Its `compose` returns the Python `package.json` (the app's `start` + `uiPackages`' scripts; deps =
  `uiPackages` + zod and drizzle-orm, devDeps = `uiPackages` + `@types/node` and typescript, at `src/backend/render.ts`
  `PACKAGE`'s versions, `type` from it too), `pyproject.toml` with the `stepper-site` exclude, `server/web.py`,
  `tests/test_web.py`, the zod and drizzle sources and `src/db/columns.ts`, with the "would overwrite" guards (against
  its own files and `renderUi`'s, with today's messages).
- `src/backend/python/render.ts`: `PYTHON_WEB_HOST = pythonWebHost({ package: PACKAGE, pyproject: PYPROJECT })`;
  `renderPythonBackend` (same signature) renders `renderUi` where it rendered `renderWeb`, then merges the host's files
  (only `PYTHON_HOST_REPLACES` may replace an app file) and `renderUi`'s (none may replace one). `isExpressFile`,
  `EXPRESS_PACKAGES`, `packageUi`, `WebPackage` and `BACKEND_RUNTIME_DIR` are gone; it no longer filters anything out
  of a `renderWeb` output (it does not call `renderWeb`).
- `src/backend/python/target.ts`: `webHost: PYTHON_WEB_HOST`.
- `src/backend/target.ts`: `webHost?: WebHost` (was `unknown`); `supports`' doc says "ui" exactly when `webHost` is set.
- Tests: `src/web/layering.test.ts` (new, 2), `src/web/render-ui.test.ts` (new, 5: no host file and nothing under
  src/server/ from `renderUi`; the TypeScript host composes exactly the six; for every kit and the spec's own `ui` and
  none, `renderUi` + the host equals `renderWeb` over the 5 examples, the 4 `targets/*/spec.json` and
  `src/fixtures/checks.spec.json`; `compose` leaves its input alone), `src/backend/targets.test.ts` (+3: both targets
  have a `webHost` and support `ui` exactly then; the stand-in without one refused by `validate` with exit 2 and the
  one line; the hosts' overwrite guards and the Python host's file list).

**Proof**

- Test command `# fail 0`: left to the conductor's gate. The tests of every module changed ran after the last edit:
  `node --test dist/render-golden.test.js "dist/web/*.test.js" "dist/backend/**/*.test.js" dist/phase4-judge.test.js
  dist/phase4-docs.test.js` -> `# tests 564`, `# pass 564`, `# fail 0` (golden, `web/render.test`, `pages.test`,
  `stepper-site.test`, `python/render.test` included). Under A no existing test changed:
  `git diff --stat 6bebe97 -- '*.test.ts' '*.test.mjs' 'plans/*/acceptance/' 'trial/'` lists only
  `src/backend/targets.test.ts` (extended, as the ticket asks; one import line widened) and the two new test files.
- `npm run build --silent && node trial/compare-generated.mjs` -> `compare: 103 of 103 cases identical (187 trees)`,
  exit 0 (base `0e6b345`, `git merge-base HEAD main`).
- `npm run build --silent && node --test dist/web/layering.test.js dist/web/render-ui.test.js
  dist/backend/targets.test.js` -> `# tests 18`, `# pass 18`, `# fail 0`.
- The `node -e` -> `typescript:true,python:true`.
- `grep -n "isExpressFile\|EXPRESS_PACKAGES\|renderWeb" src/backend/python/render.ts` -> nothing.
- Acceptance: `node --test "plans/solid-refactor/acceptance/*.test.mjs"` -> `# tests 62`, `# pass 62`, `# fail 0`
  (story 5's six included).

**Decisions**

- The Python host is built by a factory, `pythonWebHost({ package, pyproject })`, called in `python/render.ts`:
  `renderPythonBackend` composes through the host, so `web-host.ts` cannot import `render.ts` for the Python
  `PACKAGE`/`PYPROJECT` without a CommonJS cycle (the walk in `targets.test.ts` stays green).
- `compose` returns only the host's files, for both hosts (as story 5's acceptance composes `[...backend, ...ui,
  ...host]`). The Python host's guards check its files against each other and `renderUi`'s; the check against the
  Python app's own files moved to the merge in `renderPythonBackend`, which is the only place that sees them, with
  `PYTHON_HOST_REPLACES` naming the two files the host may replace. The two merge-time messages say `the Python web
  host's <path>` and `renderUi's <path>` (was `renderWeb's <path>` and the per-source names); no shipped spec reaches
  any of them.
- "The type sources' packages" are named, not filtered: zod and drizzle-orm, `@types/node` and typescript, picked from
  the TypeScript `PACKAGE` so their versions stay in step as today. Together with `uiPackages` that is exactly today's
  set (the compare and `python/render.test`'s package test agree).
- `test/web-serve.test.ts` tests the Express serving, so it is the TypeScript host's; `renderUi` skips it by name
  (`HOSTED_RUNTIME_FILES`) and skips `web-runtime/server/` entirely.
- "A target supports ui exactly when it has a webHost" holds by declaration (both declare `ui` and have a host) and
  is enforced by a test over `TARGETS`; `capabilityErrors` is unchanged and refuses a stand-in that lacks `ui`.
- Map insertion order of the composed `--ui` apps changed (the host's added files now come after `renderUi`'s); paths
  and bytes did not, and nothing reads the order but the twice-rendered determinism check.
- Two fixes to `render-ui.test.ts` after the test-only commit: not every `targets/*/` folder has a `spec.json`
  (`existsSync`), and the spec count floor became 10 (there are 10).
- The Python host's `pyproject.toml` throws when the line it extends is missing, where `String.replace` silently did
  nothing.

**Shortcuts taken**

- `HOSTED_RUNTIME_FILES` names `test/web-serve.test.ts` in `src/web/render.ts`: if `web-runtime/` gains another
  host-side file, it must be added there and copied by the host. Moving host-side runtime files into their own
  `web-runtime/` folder would make that structural.

**For later tickets**

- 06: the layering rule's test is `src/web/layering.test.ts`; `src/web/` still loads `src/backend/render.ts`,
  `render-express.ts` and `render-tests.ts` at run time through `typescript-web-host` (option A's one import), so
  `dist/web/render.js` is not loadable without the TypeScript backend.
- 06 / docs: the module map gains `src/web/host.ts`, `src/web/packages.ts`, `src/backend/typescript-web-host.ts`,
  `src/backend/python/web-host.ts`.
