# Map: escape-hatches

## Destination

A spec can declare `hooks` (`beforeCreate`, `afterCreate`, `beforeUpdate`, `afterUpdate`, `beforeDelete`) and
custom `actions` per resource. The generated router calls `src/server/<kebab>.custom.ts` through a small
runtime (`hooks.ts`, copied only when needed); the generator writes a typed stub of that file once (no-op hooks,
501 actions) and never touches it again. `build.js` writes `.codegen-manifest.json`, keeps custom files and
paths in `.codegen-keep`, never touches a file the manifest does not list, refuses (exit 4) to overwrite or
delete a generated file edited since the last run unless `--force`, refuses a broken manifest or a used
folder with no manifest even with `--force`, and deletes generated files the spec no longer produces. A custom action is a button on the
detail page and an `<app>_action` stepper action. The inventory target asks for archiving and solves it in
`targets/inventory/custom/src/server/item.custom.ts`, which `accept:ui` copies into the app before generating.

**The bar.** `npm run accept:ui` exits 0 with last line `accept:ui: 6 workflows passed, 0 failed, <S>
screenshots`; `npm run accept:backend` prints `27 passed, 0 failed`; the commands.md Test command passes; and
`npm run accept:regen` exits 0 with last line starting `accept:regen: ok`. Ticket 05 runs them.

## How to work this

- See what is ready: `python3 scripts/flow-status.py escape-hatches`. Take the lowest numbered READY ticket.
- Claim: set `Status: claimed` in the ticket and save before starting.
- Resolve: write the result under `## Answer`, set `Status: resolved`, then add one line to
  Decisions so far below.
- See the graph: `python3 scripts/flow-status.py escape-hatches --mermaid` (coloured by status, drawn on demand).
- Commands live in `commands.md` (frozen). Lessons live in `learnings.md` (append only).
- Status lives only in the ticket files. This map never repeats it.

## Decisions so far

Facts the plan relies on, read from the repository and the local stepper checkout before planning
(2026-12-01); no web source was needed, and each fact below names the file it was read from:

- `src/backend/build.ts` writes every rendered file unconditionally ("Rendered files are overwritten; drizzle/
  (migrations) and node_modules/ are left as they are"); exits 1 usage, 2 invalid spec, 3 gate failed.
- `renderBackend` (`src/backend/render.ts`) copies every `backend-runtime/*.ts` (top level only) into the app,
  and `src/backend/render.test.ts` asserts every such file is copied; so the optional hooks runtime lives in a
  subfolder, `backend-runtime/optional/`.
- `renderWeb` copies `web-runtime/web/` as is into every `--ui` app (`src/web/runtime/`), and the stepper site's
  `base_page.py` and `resource_actions.py` are templates copied into every app: changing them changes every
  `--ui` app's bytes. Ticket 01 settles whether that is allowed.
- `HttpError` (`backend-runtime/http.ts`) takes 400 to 599, so 501 works; `errorHandler` answers
  `{"error": message}` and logs any status >= 500. `found(row, "Item")` gives 404 `Item not found`.
- `web-runtime/web/api.ts` already has `counter(id, action, body)` = `POST /<path>/<id>/<action>`; the action
  button reuses it with `{}`.
- `examples/http/*.spec.json` are read by eight unit test files and by the Phase 4 trial, so the inventory
  requirement gets its own `targets/inventory/spec.json`; `trial/accept-backend.mjs` and
  `trial/accept-ui.mjs` both read the spec from `targets/<t>/target.json`, and
  `plans/backend-generator/acceptance/story_2_browse_the_sample_targets.test.mjs` asserts every wired
  target.json has exactly the keys `spec` and `acceptance` with `spec` in `examples/http/`. So target.json
  stays as it is and accept:ui prefers `targets/<t>/spec.json` when that file exists (spec.md § Decisions).
- `http_assert_json` checks one path of the body, so adding `archived` to inventory leaves
  `inventory_stock.json`'s checks intact; `trial/acceptance/04-inventory.test.mjs` never compares whole bodies.
- drizzle's transaction handle is a different type from the app's `Db`, which is why hooks get no transaction
  (spec.md § Decisions). Generated apps pin `drizzle-orm` `0.45.4` (`src/backend/render.ts`, `PACKAGE`) and
  `Db` is `Awaited<ReturnType<typeof openDb>>`, the `drizzle({ client })` database (`backend-runtime/client.ts`).
  The installed 0.45.4 types give the transaction callback a `PgliteTransaction`, not that database:
  source: `out/check-ui-02/inventory/node_modules/drizzle-orm/pglite/session.d.ts` line 49
  (`transaction<T>(transaction: (tx: PgliteTransaction<TFullSchema, TSchema>) => Promise<T>, ...)`), and
  `drizzle-orm/pg-core/db.d.ts` line 281 in the same install (`tx: PgTransaction<...>`).
- Stepper API facts the glue and POM rely on: a glue action builds its POM with `self._build_pom(...,
  page=page, resolver=resolver, behaviour=behaviour)`, `_execute` takes `behaviour=None`, and a step that did
  not act must return `failed` naming the action and the POM method — source:
  `/home/claude/playwright-stepper-framework/.claude/rules/glue-layer.md` ("Injection contract", "A step that
  did not act must not report passed"). Every clicked element is a `Locator` and a POM method returns the
  `bool` of `_interact` — source: `/home/claude/playwright-stepper-framework/.claude/rules/pom-layer.md` ("The
  Locator rule", "Report whether it happened"). `_interact(locator, action, **kwargs) -> bool` and `_hover(el)`
  are defined on `BasePage` — source: `/home/claude/playwright-stepper-framework/poms/shared/base_page.py`
  (`async def _interact`, `async def _hover`).
- `validateApiSpec` (`src/http/spec.ts`) never rejects a key it does not know, so the v2 CLI
  (`src/http/build.ts`) and the seeded trial (`trial/run-seeded.mjs`, which sends `API_SPEC_JSON_SCHEMA` to the
  model) stay unchanged when hooks and actions are checked by a separate `validateHouseSpec`. The schema's
  `sha256(JSON.stringify(...))` today is `36a1ef3d4edfe8ddc99db23cd1a334249dbceb40efa55add529752d5aac2e1d6`,
  measured from the current source compiled into a scratch folder.
- `src/backend/render-express.test.ts` already holds a byte-identical test ("renderApp without ui is
  byte-identical to before the ui option"), the precedent for the golden test in ticket 02.

## Open questions

- Ticket 01 (settle, for the user): may the four runtime/template files copied into every `--ui` app change once
  (recommended), or must `--ui` output of specs without actions stay literally byte-identical?
- Dropped in the lazy pass (overrule if wanted): a generator check that an existing custom file has every
  export the spec now asks for (the gate's `tsc` already fails naming the missing export); a `.gitignore` in
  generated apps (a new file in every app); generated tests for action routes (custom behaviour is unknown);
  copying `custom/` in `accept:backend` (its 27 tests do not touch archiving); transactions around hooks;
  separate tickets for docs and acceptance (folded into 05).
- 01 — Option A (user's choice, 2026-12-01): the four copied runtime/template files (`web-runtime/web/config.ts`, `web-runtime/web/detail-page.tsx`, `src/web/stepper-site/base_page.py`, `src/web/stepper-site/resource_actions.py`) change once for every `--ui` app; no second detail page.
- 02 — `validateHouseSpec` (spec.ts) checks hooks/actions for build.js only; routers call `src/server/<kebab>.custom.ts` via `import * as custom` and `backend-runtime/optional/hooks.ts` (`HookContext`, `Change`, `actionRoute`), copied only when declared; stubs from `renderCustomStubs` written only when absent; golden hashes in `src/render-golden.test.json` (moved from `src/fixtures/` in the 02 repair so its commit counts as test-only).
- 03 — `src/backend/regen.ts`: `planRegen(outDir, files, stubs, force)` reads the manifest and `.codegen-keep` and returns `{write, delete, refused, kept, refusals, stubs, notes}`; `applyRegen` writes, deletes, writes stubs with `wx`, then the manifest; build.ts prints `- ` refusals and exits 4, or applies then gates; `npm run accept:regen` proves it.
- 03 — router calls each hook through a local bound to its full § Interfaces type (`const h: (...) => ... = custom.h; await h(...)`), so a custom hook with fewer parameters compiles; example router bytes unchanged.
- 03 — (round 3) regen refuses any path under a symlinked or non-folder parent inside the app, even with --force; applyRegen rechecks each write/delete against the hash planRegen saw (`RegenPlan.seen`) and throws, build.ts exits 4
- 03 — (round 4) `.codegen-manifest.json` and `.codegen-keep` are read only as regular files (a symlink is refused, even with --force); the manifest is written via a `wx` temp file + rename; an apply that stops halfway records what it wrote in the manifest and says so (exit 4), so the same run again finishes
- 04 — option A: action buttons in the shared detail page via `resource.actions`; `<app>_action` glue (`CustomAction`) with `DetailPage.click_action`/`wait_for_action`; router hook bindings name their row parameter `current` (TS2502 fix)
- 05 — inventory archives via `targets/inventory/spec.json` + `custom/src/server/item.custom.ts` (hooks `beforeCreate` resets `archived`, `beforeUpdate` refuses counters on archived rows; architect option 1); accept:ui prefers `targets/<t>/spec.json` and copies `targets/<t>/custom/` into the app; the bar passes (6/0 UI, 27/0 backend, regen ok, 287 unit)
- 06 — on a resource with hooks or actions, the generated tests sample a non-unique defaulted boolean at its default (`render-tests.ts` `sampleValue`), so a person's hook keyed on `archived` passes the gate; example specs' output unchanged; acceptance 98/98
