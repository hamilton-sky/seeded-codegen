# Show each custom action as a detail-page button and drive it with <app>_action

Type: task
Status: open
Blocked by: 01, 02
Test first: yes
Level: 2
Acceptance: npm run build --silent && node --test plans/escape-hatches/acceptance/story_4_use_a_custom_action_from_the_ui_and_the_stepper.test.mjs
Touches: web-runtime/web/, web-runtime/optional/, src/web/, src/fixtures/, src/render-golden.test.json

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
