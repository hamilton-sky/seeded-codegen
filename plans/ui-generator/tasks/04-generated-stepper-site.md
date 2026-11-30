# Generate the stepper page objects, glue actions and a smoke workflow for each app

Type: task
Status: open
Blocked by: 02, 03
Test first: yes
Level: 2
Acceptance: npm run build --silent && node --test plans/ui-generator/acceptance/story_1_generate_a_whole_app_and_open_it_on_one_port.test.mjs plans/ui-generator/acceptance/story_4_drive_the_generated_ui_from_stepper_actions.test.mjs
Touches: src/web/

The generator also writes the "how" for the stepper (spec.md § Story 4). With `--ui <name>`, `renderWeb`
adds new files under `stepper-site/`, following the stepper's adding-your-app guide and its
POM, glue and three-layer rules (see Reference):

- `stepper-site/poms/<name>/` (all new): `__init__.py`, `config.py` (`Settings` with `base_url`, `headless`,
  `slow_mo_ms`; `load_settings()` via `load_config_data`, env `<NAME>_BASE_URL`), new `pages/__init__.py`,
  new `pages/base_page.py` (inherits `SharedBasePage`), and one POM module per resource with its page classes
  (list, form, detail). Every filled or clicked element is a `Locator` with `label` (or `role` + `name`) first
  and `css="[data-testid='...']"` as fallback, and a specific `description`. POM methods return whether they
  acted; read-only checks may use plain CSS. No assertions, no flow logic, no imports from `stepper`.
- `stepper-site/stepper/sites/<name>/` (all new): `__init__.py`, `register.py`, `pages/__init__.py`, glue modules
  with one `PageModule` (`site = "<name>"`) holding the generic actions of spec.md § Interfaces as
  `GlueAction` subclasses, registered through `register_actions`. A resource is chosen by `extra.resource`
  (its path); values are matched to fields by label or name, case-insensitively; an unknown resource or
  field fails the step and lists the known ones. Each action builds its POM with `self._build_pom(...,
  page=page, resolver=resolver, behaviour=behaviour)`, overrides `_execute` only, has a whole-sentence
  docstring, and returns `failed` naming the action and the POM method whenever a POM call returned False or
  the page does not show the expected fact afterwards (the detail page after create, the row gone after
  delete). `expect_error` inverts only the outcome check, never a missed interaction.
- `stepper-site/stepper/sites/<name>/workflows/<name>_smoke.json`: generated from the spec with the sample
  values of `src/web/samples.ts` (new in ticket 02): for every resource, parents first, create a row, open the
  list and assert the row, open its detail, edit it when an edit page exists, use each counter once, then
  delete children before parents. No selectors, no `when`.
- Unit tests in `src/web/` for the rendered Python text: every interactive locator is a `Locator` with a
  `data-testid` css, no `page.locator(` in glue, every POM call's result is checked, action names start with
  `<name>_`, and the smoke workflow uses only generated actions.

## Not in this ticket

- The http domain and `trial/stepper.mjs` (new in ticket 03) — used here, not changed.
- The request-based target workflows — ticket 05; the accept script — ticket 06.

## Done when

- The unit tests pass.
- For blog, `node trial/stepper.mjs check out/check-ui-04/blog/stepper-site` prints `stepper check: ok` (the
  stepper's failure-propagation, action-description and page-module rules hold for the generated site).
- The generated smoke workflows pass in a real browser with healing off: `node trial/stepper.mjs run
  --sandbox out/check-ui-04/<t> out/check-ui-04/<t>/stepper-site/stepper/sites/<t>/workflows/<t>_smoke.json`
  prints `1 passed, 0 failed` for blog (refs, nested list, restrict) and inventory (counter, immutable).

```check
# The conductor runs this block before review.
$ npm run build --silent && node --test "dist/**/*.test.js"
prints # fail 0
$ npm run build --silent && node dist/backend/build.js examples/http/blog.spec.json out/check-ui-04/blog --ui blog && node trial/stepper.mjs check out/check-ui-04/blog/stepper-site
prints stepper check: ok
needs network, the stepper checkout and /home/claude/.stepper-venv
$ node trial/stepper.mjs run --sandbox out/check-ui-04/blog out/check-ui-04/blog/stepper-site/stepper/sites/blog/workflows/blog_smoke.json
prints 1 passed, 0 failed
needs network, the stepper checkout, /home/claude/.stepper-venv and the browser at /opt/pw-browsers/chromium
$ npm run build --silent && node dist/backend/build.js examples/http/inventory.spec.json out/check-ui-04/inventory --ui inventory && node trial/stepper.mjs run --sandbox out/check-ui-04/inventory out/check-ui-04/inventory/stepper-site/stepper/sites/inventory/workflows/inventory_smoke.json
prints 1 passed, 0 failed
needs network, the stepper checkout, /home/claude/.stepper-venv and the browser at /opt/pw-browsers/chromium
```

## Reference

- spec.md § Story 4, § Interfaces (actions, `data-testid`), § Edge cases
- In the stepper checkout (read-only): `/home/claude/playwright-stepper-framework/docs/adding-your-app.md`,
  `/home/claude/playwright-stepper-framework/.claude/rules/pom-layer.md`,
  `/home/claude/playwright-stepper-framework/.claude/rules/glue-layer.md`,
  `/home/claude/playwright-stepper-framework/.claude/rules/three-layer-contract.md`,
  `/home/claude/playwright-stepper-framework/poms/shared/locator.py`,
  `/home/claude/playwright-stepper-framework/poms/shared/base_page.py`,
  `/home/claude/playwright-stepper-framework/stepper/engine/pages/glue_action.py`,
  `/home/claude/playwright-stepper-framework/stepper/sites/ti/` (a generated site),
  `/home/claude/playwright-stepper-framework/stepper/tests/unit/test_failure_propagation.py`,
  `/home/claude/playwright-stepper-framework/stepper/tests/unit/test_action_descriptions.py`,
  `/home/claude/playwright-stepper-framework/stepper/tests/unit/test_page_module_conventions.py`
- `src/web/render.ts`, `src/web/samples.ts` (new in tickets 01, 02)

## Answer
