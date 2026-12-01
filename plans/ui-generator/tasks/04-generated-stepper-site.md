# Generate the stepper page objects, glue actions and a smoke workflow for each app

Type: task
Status: resolved
Blocked by: 02, 03
Test first: yes
Level: 2
Acceptance: npm run build --silent && node --test plans/ui-generator/acceptance/story_1_generate_a_whole_app_and_open_it_on_one_port.test.mjs plans/ui-generator/acceptance/story_4_drive_the_generated_ui_from_stepper_actions.test.mjs
Touches: src/web/, trial/stepper.mjs, targets/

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
- `targets/` in `Touches:` is bookkeeping only: 04 and 05 were built as one batch, so resuming 04 from `016b5cc` puts 05's resolved commits (`targets/README.md`, `targets/*/workflows/*.json`) in 04's diff; 04 does not change `targets/`.

## Answer

Work started at `016b5cc4c3fc43edfb8f0d7813df2f2af0b47251`; the failing test was committed alone as `72c93e3`
(`test(ui-generator): 04 failing test`: 32 of 42 failing, every one on a missing `stepper-site/...` file).

Extra file: trial/stepper.mjs - the Done when's `run` prints `1 passed, 0 failed` only if `remove` succeeds, and the
stepper writes each run's screenshots to `stepper/sites/<site>/artifacts/`, `<site>` read off the workflow's path
(`_extract_site` in `stepper/main.py`). The smoke workflow's path is `.../stepper/sites/<t>/workflows/...`, so the
run wrote into the site folder install had created, and `remove` refused it ("a folder holds files install did not
create"), so the count line was never printed. `run` now moves `stepper/sites/<site>/artifacts/` of a site folder
it created to `out/stepper-run/artifacts/<site>/` before removing (also on SIGINT/SIGTERM). Nothing else changed.

**Built**

- `src/web/render-stepper.ts` (new): `renderStepperSite(model, name)` (every file under `stepper-site/`),
  `renderResourcePom` (one POM module per resource), `renderSmokeWorkflow`, `pomModule`.
- `src/web/stepper-site/` (new): the parts that are the same for every app, as real Python files with `__app__`,
  `__App__`, `__APP__` filled in: `config.py` (`Settings` with `base_url`, `headless`, `slow_mo_ms`;
  `load_settings()` via `load_config_data`; `<NAME>_BASE_URL`, `<NAME>_HEADLESS`, `<NAME>_SLOW_MO_MS`),
  `base_page.py` (`BasePage(SharedBasePage)`, `ListPage`, `FormPage`, `DetailPage`, and the `Field`, `Counter`,
  `Resource` descriptors), `resource_actions.py` (the glue: `<Name>ResourcePages(PageModule)`, `site = "<name>"`,
  eight `GlueAction`s registered through `register_actions`; the resource-to-POM-module map is filled in).
- Generated per app: `stepper-site/poms/<name>/{__init__.py, config.py, pages/__init__.py, pages/base_page.py,
  pages/<resource>_page.py}` and `stepper-site/stepper/sites/<name>/{__init__.py, register.py, pages/__init__.py,
  pages/resource_actions.py, workflows/<name>_smoke.json}`.
- `src/web/render.ts`: `renderWeb` adds the stepper site's files. `src/web/render-pages.ts`: `kind` exported.
- `src/web/stepper-site.test.ts` (new): 42 tests over the five example specs. After the test commit I fixed its
  step walker only (it took a counter step's `extra.action` for a step); no assertion was loosened.
- `trial/stepper.mjs`: the extra file above.

**Proof**

- The unit tests: `npm run build --silent && node --test dist/web/*.test.js dist/stepper-ext.test.js` → `# tests 93`,
  `# pass 93`, `# fail 0` (`stepper-site.test.js` 42/42). The whole Test command is left to the conductor's gate.
- `npm run build --silent && node dist/backend/build.js examples/http/blog.spec.json out/check-ui-04/blog --ui blog
  && node trial/stepper.mjs check out/check-ui-04/blog/stepper-site` → `ok: 2 resources, UI "blog" built, ...`,
  `before: 2174 passed, 3 failed`, `after: 2192 passed, 3 failed`, `stepper check: ok`, exit 0.
- `node trial/stepper.mjs run --sandbox out/check-ui-04/blog .../blog/workflows/blog_smoke.json` →
  `blog_smoke: passed`, `1 passed, 0 failed`, exit 0; CI summary `total_steps 16, passed 16, failed 0, healed 0,
  skipped 0` (create, list, row, detail for authors; create, list, row, detail, edit for posts; the author's nested
  list shows the post; delete post, then author).
- Inventory (built fresh, then run) → `inventory_smoke: passed`, `1 passed, 0 failed`, exit 0; CI summary 9/9 passed
  (create, list, row, detail, edit of `name`, counter `adjust`, delete; `sku` never edited).
- `git -C /home/claude/playwright-stepper-framework status --porcelain` printed nothing; no `out/stepper-installed.json` left.
- For information, the ticket's Acceptance files: Story 4 11 pass, 0 fail; Story 1 13 pass, 0 fail.
  Every generated `.py` of the five examples and the shop fixture byte-compiles with `python -W error -m py_compile`.

**Decisions**

- Generic actions over generated ones: every resource has the same three pages, so the glue is one fixed module
  and each resource's POM module declares only Locators, `FIELDS`/`FILTERS`/`COUNTERS` and a `RESOURCE` descriptor.
  The glue picks the module by `extra.resource` (a path-to-module map, imported lazily with `importlib`).
- Locators: `label=` for every field, filter and counter input; `role="button", name=` for New, Apply, Next, Create,
  Save, Edit, Delete, the dialog's Delete and counter buttons; `css` is the `data-testid`. Apply and Next have no
  testid of their own (panel-frame-ui's `FilterBar`/`Pagination` take no button props, and `web-runtime/` is
  outside this ticket), so their css is anchored on one: `form:has([data-testid='<p>-filter-<f>'])
  button[type='submit']` and `[data-testid='<p>-pagination'] button:last-of-type`.
- Selects (ref parents, boolean filters) are chosen by option text through `SharedBasePage._select_option` with the
  Locator's css, after reading the option's value; a ref waits for its options to load. Checkboxes are clicked
  through `_interact` only when their state differs. Every set value is read back.
- Each action checks the page after acting: create waits for the new row's URL and checks its detail page shows
  the id and every value (a resource without a detail page: the list shows a row with them, its id read from the
  row's testid); edit checks the detail page; delete checks the list no longer has the row (no list: reopening the
  row shows an error); counter checks the field now shows before + amount; open_list with filters waits until every
  row matches; open_detail checks the Id. `expect_error` is checked only after every interaction landed.
- Text is read with `textContent` (whitespace collapsed), not `innerText`: panel-frame-ui's table headers are
  uppercased by CSS, so `innerText` gave `NAME` for `Name`.
- Smoke workflow: ref values are the parent's display value at that point (after any edit), or `{{<parent>_id}}`
  when the parent has no list or no display field. The edit changes the first editable non-email string field
  (else email, a number one up within max, a boolean flipped). A counter moves by 1 (by -1 if 1 would pass the
  ceiling). After a child is created, a parent with `nestedList` is opened and the child's row asserted there.
  A parent is deleted only if no restricting child is left undeleted.

**Shortcuts taken**

- A resource with neither `list` nor `get` cannot be created by `<name>_create`: the form returns to itself and
  nothing on screen proves the row exists, so the step fails as "did not submit". None of the targets has one.
  Upgrade: confirm through the API, or give the UI a success notice.
- `open_list` with filters and a page > 1 clicks Next page-1 times (filters live in component state, not the URL).
- Waits poll every 0.1 s for up to 10 s (`WAIT_S` in base_page.py); a slower app would need it raised.
- `assert_row` reads the first `<p>-table` on screen; a page with two tables of one resource would need a scope.

**For later tickets**

- Ticket 05: actions and `extra` are as in spec.md § Interfaces. Values match labels or names case-insensitively;
  booleans show as `Yes`/`No`; a ref takes the parent's shown value; `id` takes `{{name}}`; `store_id_as` stores
  the new id. `<name>_assert_detail` and `<name>_assert_row` read what is on screen, so open the page first.
  Number values compare as the page shows them (`1.7`, `2` for `2.0`).
- Ticket 06: `trial/stepper.mjs run` now moves `stepper/sites/<site>/artifacts/` out of any site folder it
  installed. A workflow outside `sites/` (as targets' will be) writes to `stepper/sites/shared/artifacts/`, which is
  the stepper's own, gitignored folder.

## Review findings (round 1, footprint check)

the build changed paths outside the ticket's `Touches:` line (src/web/): trial/stepper.mjs. tickets run side by side because their Touches do not overlap, so change only what Touches names. if the ticket cannot be done inside it, say so in the Answer and stop: the plan has to change, not the footprint. one file the ticket truly needs (a test that pins the old behaviour, a generator) may be named in the Answer as `Extra file: <path> - <why>`, when it is the only one

## Answer (round 2)

Work started at `191bf194a2fcc41b77333e9d6bf510384b6789ea`. No code change in this round.

**Built**

- Nothing new. The round-1 build (`72c93e3` failing test, `b84f3c8` implementation) stands as described above.

**Review fixes**

- Footprint check (`trial/stepper.mjs` outside `Touches: src/web/`): the plan repair `191bf19` widened the
  ticket to `Touches: src/web/, trial/stepper.mjs`, so the change is now inside the footprint and the
  round-1 `Extra file:` line no longer applies. Why the file is needed is unchanged (see that line): without
  moving `stepper/sites/<site>/artifacts/` out, `remove` refuses the site folder and `run` never prints its
  count line. No file was edited to address this.

**Proof** (all re-run fresh at `191bf19`)

- The unit tests: `npm run build --silent && node --test "dist/**/*.test.js"` → `# tests 182`, `# pass 182`,
  `# fail 0`, exit 0 (the check block's line; `dist/web/stepper-site.test.js` alone: 42/42).
- `npm run build --silent && node dist/backend/build.js examples/http/blog.spec.json out/check-ui-04/blog --ui blog
  && node trial/stepper.mjs check out/check-ui-04/blog/stepper-site` → `ok: 2 resources, UI "blog" built, ...`,
  `before: 2174 passed, 3 failed`, `after: 2192 passed, 3 failed`, `stepper check: ok`, exit 0.
- `node trial/stepper.mjs run --sandbox out/check-ui-04/blog .../blog/workflows/blog_smoke.json` →
  `blog_smoke: passed`, `1 passed, 0 failed`, exit 0; CI summary 16 steps, 16 passed, 0 failed/healed/skipped.
- Inventory, built fresh then run → `inventory_smoke: passed`, `1 passed, 0 failed`, exit 0; CI summary 9 steps,
  9 passed, 0 failed/healed/skipped.
- Afterwards `git -C /home/claude/playwright-stepper-framework status --porcelain` printed nothing and
  `out/stepper-installed.json` does not exist.
- For information, the Acceptance files (Story 1 + Story 4): `# tests 24`, `# pass 24`, `# fail 0`.

**Decisions**

- None new.

**Shortcuts taken**

- None new; round 1's stand.

**For later tickets**

- As in round 1.

## Review findings (round 1, footprint check)

the build changed paths outside the ticket's `Touches:` line (src/web/ trial/stepper.mjs): targets/README.md, targets/blog/workflows/blog_authors_posts.json, targets/books/workflows/books_catalog.json, targets/contacts/workflows/contacts_address_book.json, targets/inventory/workflows/inventory_stock.json, targets/todo/workflows/todo_lifecycle.json. tickets run side by side because their Touches do not overlap, so change only what Touches names. if the ticket cannot be done inside it, say so in the Answer and stop: the plan has to change, not the footprint. one file the ticket truly needs (a test that pins the old behaviour, a generator) may be named in the Answer as `Extra file: <path> - <why>`, when it is the only one

## Answer (round 3)

Work started at `0f4102e92201c5fc515833db046df22f3b2a1c13`. No code change in this round.

**Built**

- Nothing new. The round-1 build (`72c93e3` failing test, `b84f3c8` implementation) stands.

**Review fixes**

- Footprint check (`targets/README.md`, `targets/*/workflows/*.json` outside `Touches: src/web/ trial/stepper.mjs`):
  the plan repair `0f4102e` widened the ticket to `Touches: src/web/, trial/stepper.mjs, targets/`, as
  bookkeeping. Those paths reach 04's diff only because 05 was built in the same batch:
  `git log --oneline 016b5cc..HEAD -- targets/` lists one commit, `ff9906f` (ticket 05); no ticket-04 commit
  touches `targets/`. `git diff 016b5cc HEAD --name-only` filtered for anything outside `src/web/`,
  `trial/stepper.mjs`, `targets/` and `plans/` prints nothing. No file was edited to address this.

**Proof** (all re-run fresh at `0f4102e`)

- The unit tests: `npm run build --silent && node --test "dist/**/*.test.js"` → `# tests 182`, `# pass 182`,
  `# fail 0`, exit 0.
- `npm run build --silent && node dist/backend/build.js examples/http/blog.spec.json out/check-ui-04/blog --ui blog
  && node trial/stepper.mjs check out/check-ui-04/blog/stepper-site` → `ok: 2 resources, UI "blog" built, ...`,
  `before: 2174 passed, 3 failed`, `after: 2192 passed, 3 failed`, `stepper check: ok`, exit 0.
- `node trial/stepper.mjs run --sandbox out/check-ui-04/blog .../blog/workflows/blog_smoke.json` →
  `blog_smoke: passed`, `1 passed, 0 failed`, exit 0; CI summary 16 steps, 16 passed, 0 failed/healed/skipped.
- Inventory, built fresh then run → `inventory_smoke: passed`, `1 passed, 0 failed`, exit 0; CI summary 9 steps,
  9 passed, 0 failed/healed/skipped.
- Afterwards `git -C /home/claude/playwright-stepper-framework status --porcelain` printed nothing and
  `out/stepper-installed.json` does not exist.

**Decisions**

- None new.

**Shortcuts taken**

- None new; round 1's stand.

**For later tickets**

- As in round 1.
