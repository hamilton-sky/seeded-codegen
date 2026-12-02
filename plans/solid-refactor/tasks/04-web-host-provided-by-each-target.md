# Render the UI from the model and UI options alone, and let each backend target host it

Type: task
Status: open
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
