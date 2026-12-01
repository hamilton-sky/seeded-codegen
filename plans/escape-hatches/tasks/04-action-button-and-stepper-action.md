# Show each custom action as a detail-page button and drive it with <app>_action

Type: task
Status: resolved
Blocked by: 01, 02
Test first: yes
Level: 2
Acceptance: npm run build --silent && node --test plans/escape-hatches/acceptance/story_4_use_a_custom_action_from_the_ui_and_the_stepper.test.mjs
Touches: web-runtime/web/, web-runtime/optional/, src/web/, src/fixtures/, src/render-golden.test.json, src/backend/render-express.ts, src/backend/render-express.test.ts

Build spec.md § Story 4, in the form ticket 01's Answer chose (A: change the four copied files once; B: leave
them and copy extra files only when a spec declares actions).

- Web: the resource's page config (`renderResourcePage` in `src/web/render-pages.ts`) carries its actions
  (name and label; label defaults to `label(name)`), emitted only when the resource has actions, so a resource
  without them renders byte-identically. The detail page renders one `Button` per action in the `PageHeader`
  actions with `data-testid="<p>-action-<name>"`, disabled while busy, calling `api.counter(id, name, {})`
  (the same `POST /<path>/<id>/<name>`) inside the page's existing `act(...)`, so the returned row is shown and
  an error lands in `<p>-alert`.
- Stepper: the resource's POM module (`renderResourcePom` in `src/web/render-stepper.ts`) gets one `Locator`
  per action (`role="button", name=<label>`, css `[data-testid='<p>-action-<name>']`, a description) and an
  `ACTIONS` tuple, emitted only when the resource has actions; the glue gains `<app>_action` (extra:
  `resource`, `id`, `action`, exactly one of `values` / `expect_error`), following the existing
  `CounterAction`: validate the input and fail listing known actions, open the row (`DetailPage.open_row`),
  click with a new POM method `click_action(action) -> bool` (one `self._interact(action.button,
  "click")`, its result returned): under option A on `DetailPage` in `src/web/stepper-site/base_page.py` with
  the glue in `resource_actions.py`; under option B on `ActionDetailPage` in `src/web/stepper-site/action_page.py` (new)
  with the glue in `src/web/stepper-site/custom_actions.py` (new) and the buttons in
  `web-runtime/optional/action-detail-page.tsx` (new), all three copied only when a spec declares actions (spec.md
  § Story 4), then wait for `values` on the detail page or for the expected error; every POM call's result checked; the
  failure names the action and the POM method.
- `src/render-golden.test.json` (the golden data, new in ticket 02): update the hashes of exactly the four web
  paths ticket 01's Answer names (spec.md § Story 1: the generated copies of `web-runtime/web/config.ts`,
  `web-runtime/web/detail-page.tsx`, `src/web/stepper-site/base_page.py` and
  `src/web/stepper-site/resource_actions.py`, for each example spec) and nothing else, because any other hash change fails `src/render-golden.test.ts`. It
  matches the test pattern, so the update belongs in this ticket's test-only commit.
- `src/fixtures/hooks-action.workflow.json` (new): against the ticket 02 fixture app, create a row in the UI,
  then `hooks_action` on it with `expect_error` `not implemented` (the stub's 501), and a check over HTTP that
  the row is unchanged.
- Backend fix the hooks fixture needs (found in this ticket's first attempt): the typed hook bindings in
  `src/backend/render-express.ts` (the `bind("afterCreate" | "beforeUpdate" | "afterUpdate" | "beforeDelete", ...)`
  calls) render the parameter as `row`, so `(row: typeof row, ...)` makes the generated router fail the gate with
  TS2502 for any resource declaring one of those hooks (including `src/fixtures/hooks.spec.json` and ticket 05's
  inventory target). Rename that parameter in the four rendered function types (for example
  `(current: typeof row, ...)`, `(current: NonNullable<typeof row>, ...)`, `(current: typeof row, before: typeof row, ...)`)
  and update the strings `src/backend/render-express.test.ts` pins for them to the new text; no assertion is removed.
  No golden hash changes: none of the five example specs declares hooks.
- Unit tests in `src/web/` for the rendered page config, the POM locators and the glue (the existing
  stepper-site tests' rules hold for the new action: Locator with a testid css, no `page.locator(`, every POM
  result checked).

## Not in this ticket

- Server routes and stubs — ticket 02. The inventory workflow — ticket 05.
- Actions in the generated smoke workflow (a stub answers 501; see spec.md § Scope).

## Done when

- The unit tests pass, with the golden test changed only for the files ticket 01's Answer names.
- The generated site keeps the stepper's own rules: after `rm -rf out/check-eh-04` and generating the ticket 02
  fixture spec into it (no `--force`, a fresh folder), `node trial/stepper.mjs check out/check-eh-04/stepper-site`
  prints `stepper check: ok`.
- The fixture workflow passes in a real browser with healing off:
  `node trial/stepper.mjs run --sandbox out/check-eh-04 src/fixtures/hooks-action.workflow.json` prints
  `1 passed, 0 failed`.

```check
# The conductor runs this block before review.
$ npm run build --silent && node --test "dist/**/*.test.js"
prints # fail 0
$ rm -rf out/check-eh-04 && npm run build --silent && node dist/backend/build.js src/fixtures/hooks.spec.json out/check-eh-04 --ui hooks && node trial/stepper.mjs check out/check-eh-04/stepper-site
prints stepper check: ok
needs network, the stepper checkout and /home/claude/.stepper-venv
$ node trial/stepper.mjs run --sandbox out/check-eh-04 src/fixtures/hooks-action.workflow.json
prints 1 passed, 0 failed
needs network, the stepper checkout, /home/claude/.stepper-venv and the browser at /opt/pw-browsers/chromium
```

## Reference

- spec.md § Story 4, § Interfaces (UI, stepper), § Edge cases; ticket 01's Answer
- `web-runtime/web/detail-page.tsx` (`Counter`, `act`), `web-runtime/web/api.ts` (`counter`),
  `src/web/stepper-site/resource_actions.py` (`CounterAction`), `src/web/stepper-site/base_page.py`
  (`DetailPage.apply_counter`, `Resource`)
- In the stepper checkout (read-only): `/home/claude/playwright-stepper-framework/.claude/rules/glue-layer.md`,
  `/home/claude/playwright-stepper-framework/.claude/rules/pom-layer.md`,
  `/home/claude/playwright-stepper-framework/stepper/tests/unit/test_failure_propagation.py`

## Answer

Work started at `8914d988cbf387c21e7383f757effcf7339cc666` (first attempt); this round resumed at `0f0af3c`
(the plan repair that added the two `src/backend/render-express*` files to `Touches:`). The test-only commit is
`b890f13`; the feature code is in `9c95af4`; this round adds the router fix. Option A (ticket 01's Answer).

**Built**
- `web-runtime/web/config.ts`, `web-runtime/web/detail-page.tsx`: optional `actions` on the resource config and
  one `Button` per action in the `PageHeader` (`data-testid="<p>-action-<name>"`, disabled while busy,
  `api.counter(id, name, {})` inside `act`).
- `src/web/render-pages.ts`: `actions: [{ name, label }]` only when the resource has actions.
- `src/web/render-stepper.ts`, `src/web/stepper-site/base_page.py`: `ACTION_<NAME>` Locators, `ACTIONS` tuple,
  `Action`, `Resource.actions`, `DetailPage.click_action(action) -> bool` and `wait_for_action(action) -> bool`.
- `src/web/stepper-site/resource_actions.py`: `CustomAction` (`<app>_action`), registered.
- `src/fixtures/hooks-action.workflow.json`: create, `hooks_action archive` expecting `not implemented`, HTTP GET
  shows the row unchanged.
- `src/render-golden.test.json`: 20 hashes, the four ticket-01 paths for each of the five specs; `src/web/pages.test.ts`,
  `src/web/stepper-site.test.ts`: the new unit tests (commit `b890f13`).
- `src/backend/render-express.ts`: the four typed hook bindings name their first parameter `current` instead of
  `row` (`afterCreate`, `beforeUpdate`, `afterUpdate`, `beforeDelete`), ending TS2502. `src/backend/render-express.test.ts`:
  the four pinned `BIND` strings changed to the new text, no assertion removed (seen failing first: 7 tests failed
  on the old renderer).

**Proof**
- `npm run build --silent && node --test "dist/**/*.test.js"`: `# tests 287`, `# pass 287`, `# fail 0`. The
  golden diff (`git diff 8914d98 -- src/render-golden.test.json`) is only the four ticket-01 web paths per spec.
- `rm -rf out/check-eh-04 && npm run build --silent && node dist/backend/build.js src/fixtures/hooks.spec.json
  out/check-eh-04 --ui hooks` exited 0 (`ok: 1 resources, UI "hooks" built, strict tsc clean (server and web),
  generated tests passed`), then `node trial/stepper.mjs check out/check-eh-04/stepper-site`: `before: 2174 passed,
  3 failed`, `after: 2188 passed, 3 failed`, `stepper check: ok`.
- `node trial/stepper.mjs run --sandbox out/check-eh-04 src/fixtures/hooks-action.workflow.json`:
  `hooks-action.workflow: passed`, `1 passed, 0 failed`.
- Informational: the story 4 acceptance file gave `# tests 13`, `# pass 13`, `# fail 0`.

**Decisions**
- `click_action` checks the button's css is present before its one `_interact`, so the description-driven
  fuzzy fallback cannot click a different button when the action's button is missing.
- `wait_for_action` waits for the button to be enabled again before checking `values`, so a page that already
  met the values before the response cannot pass early.
- Parameter renamed to `current` in all four bindings (`afterUpdate`'s second stays `before`).

**Shortcuts taken**: none.

**For later tickets**
- 05: specs declaring `afterCreate`/`beforeUpdate`/`afterUpdate`/`beforeDelete` now pass the gate; the inventory
  target can declare them. `<app>_action` takes `resource`, `id`, `action` and exactly one of `values` / `expect_error`.

## Attempt note

Work started at `8914d988cbf387c21e7383f757effcf7339cc666`. Test-only commit `b890f13`
(`test(escape-hatches): 04 failing test`: `src/web/pages.test.ts`, `src/web/stepper-site.test.ts`,
`src/render-golden.test.json`). At that commit the Test command gave 287 tests, 272 pass, 15 fail, all for the
missing feature: the five golden web tests (the four ticket-01 paths moved), the three new page-config tests,
the five "registers the actions" tests (no `<app>_action`) and the three new stepper tests. The code is in the
commit after it. Not resolved, because one Done when is blocked by a bug in ticket 03's backend output, and fixing it
needs files outside this ticket's `Touches:`.

**What is built (option A, as ticket 01's Answer says):**
- `web-runtime/web/config.ts`: `ActionConfig = { name; label }` and an optional `actions?: ActionConfig[]` on `ResourceConfig`.
- `web-runtime/web/detail-page.tsx`: one `Button` per `resource.actions ?? []` in the `PageHeader` actions,
  `data-testid="<p>-action-<name>"`, `disabled={busy}`, calling `resource.api.counter(id, a.name, {})` inside
  `act(...)` and showing the returned row. Errors land in `<p>-alert` through `act`.
- `src/web/render-pages.ts`: `actions: [{ name, label }]` in the page config, only when the resource has actions
  (label defaults to `label(name)`).
- `src/web/render-stepper.ts`: per action an `ACTION_<NAME>` Locator (`role="button"`, `name=<label>`, testid css,
  a description), an `ACTIONS` tuple of `Action(...)`, `Action` in the import and `actions=<T>DetailPage.ACTIONS`
  on `RESOURCE`, all only for a resource with `get` and actions. A resource without them renders as before.
- `src/web/stepper-site/base_page.py`: `Action(name, label, button)`, `Resource.actions: tuple = ()`,
  `DetailPage.ACTIONS`, `click_action(action) -> bool`, and `wait_for_action(action) -> bool`.
  `click_action` checks the button's css is on the page, then makes one `_interact(action.button, "click")` and
  returns its result. The presence check keeps the description-driven fuzzy fallback from clicking a different
  button when the action's button is missing. `wait_for_action` waits until the button is enabled again. Without
  it, a `values` check that the page already met before the response came back would pass early.
- `src/web/stepper-site/resource_actions.py`: `CustomAction` (`<app>_action`). It validates resource, detail page,
  id and action (an unknown action fails listing the known ones), and requires exactly one of `values` /
  `expect_error`. Then `open_row`, `click_action`, `wait_for_action`. With `expect_error` it checks the alert and
  that the row is shown as before. With values it fails on an alert, then calls `wait_for_values`. Every failure
  names `<app>_action` and the `DetailPage.<method>()`. It is registered in `register()`.
- `src/render-golden.test.json`: 20 hashes changed, exactly the four ticket-01 paths for each of the five specs.
- `src/fixtures/hooks-action.workflow.json`: `hooks_create` an item, `hooks_action` `archive` with
  `expect_error: "not implemented"`, then GET over HTTP (200, `archived` false, name and quantity unchanged).

**Proof so far:**
- `npm run build --silent && node --test "dist/**/*.test.js"`: `# tests 287`, `# pass 287`, `# fail 0`.
- `rm -rf out/check-eh-04 && npm run build --silent && node dist/backend/build.js src/fixtures/hooks.spec.json
  out/check-eh-04 --ui hooks` **exits 3**: `GATE FAILED (tsc)`, eight lines of `src/server/item-router.ts(..):
  error TS2502: 'row' is referenced directly or indirectly in its own type annotation.` So the check block's
  `&&` chain stops there.
- Run alone on the files that run wrote, `node trial/stepper.mjs check out/check-eh-04/stepper-site` printed
  `before: 2174 passed, 3 failed`, `after: 2188 passed, 3 failed`, `stepper check: ok`.
- `node trial/stepper.mjs run --sandbox out/check-eh-04 src/fixtures/hooks-action.workflow.json` as generated:
  `0 passed, 1 failed` (`hooks_create: open_new() did not show the new item form`). The gate stopped before
  `vite build`, so the app has no UI bundle.
- Diagnostic only, in the gitignored `out/check-eh-04`: renaming the parameter in those eight bindings
  (`(row: typeof row` -> `(current: typeof row`), then `npm run typecheck` (clean) and `npx vite build`, then the
  same `run` command printed `hooks-action.workflow: passed`, `1 passed, 0 failed`. The CI summary showed 7/7 steps
  passed, 0 healed or skipped, `hooks_action` passed. So this ticket's code works once the router compiles.

**Cause (not this ticket's code):** ticket 03's round fix binds each hook to a typed local in
`src/backend/render-express.ts` (lines 79, 126, 129, 204). It renders the parameter as `row`:
`const beforeUpdate: (row: typeof row, change: ..., ctx: HookContext) => ... = custom.beforeUpdate;`. Inside that
function type, `typeof row` refers to the parameter itself, which is TS2502. Every spec whose resource declares
`afterCreate`, `beforeUpdate`, `afterUpdate` or `beforeDelete` now fails the gate. That includes
`src/fixtures/hooks.spec.json` and the inventory target in ticket 05. `beforeCreate` is unaffected because it
binds `(input: typeof body, ...)`. `git diff 8914d98 -- src/backend backend-runtime` is empty, so this
ticket's changes do not cause it.

**Needed:** rename the parameter in the four rendered function types (for example `(current: typeof row, ...)`,
`(current: NonNullable<typeof row>, ...)`, `(current: typeof row, before: typeof row, ...)`). That changes
`src/backend/render-express.ts` and the strings `src/backend/render-express.test.ts` pins (lines 444-447). That is
two files outside `Touches:` and ticket 03's code, more than the one Extra file allowed. Golden backend hashes
are not affected (no example spec declares hooks).

**Options:** (1) widen this ticket's `Touches:` with `src/backend/render-express.ts` and
`src/backend/render-express.test.ts`; (2) send it back to ticket 03 (or add a new ticket) and block 04 on it. With
the router fixed, 04's three Done when should pass as they are. Nothing else here is left to do.
