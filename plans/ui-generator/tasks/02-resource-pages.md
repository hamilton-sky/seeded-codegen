# Generate the list, form, detail and delete pages on a small UI runtime

Type: task
Status: resolved
Blocked by: 01
Test first: yes
Level: 2
Acceptance: npm run build --silent && node --test plans/ui-generator/acceptance/story_2_manage_records_in_the_generated_ui.test.mjs
Touches: web-runtime/, src/web/, docs/adapter-manifest.md

Fill the shell from ticket 01 with real pages for every resource (spec.md § Story 2, § UI). Everything that
is the same for every resource lives in the hand-written runtime (`web-runtime/`, copied to
`src/web/runtime/`); each resource's generated file holds only what differs, so per-resource output has no
duplicated blocks.

- **Runtime** (`web-runtime/web/`, new files): a router (match and build the four URL shapes under the
  Vite base, `pushState` + `popstate`, a `Link`); an API client core (`fetch` JSON, an `ApiError` carrying
  status and the server's `{"error"}` message); `fieldErrors(schema, values)` mapping zod issues to the
  first message per field; value coercion from form strings to the field types (a number field typed
  `12abc` is a field error, never `NaN`); and the components `ListPage` (Table, PageHeader, EmptyState,
  Skeleton, Alert, FilterBar, Pagination, Badge for booleans, ref columns showing the parent's display
  value), `FormPage` (Form, TextField, TextArea, Checkbox, SelectField for refs with options loaded from the
  parent list, page by page when it is paginated; immutable fields read-only on edit; client-side zod check
  before any request; each field control gets the id and `data-testid` `<p>-field-<f>` so panel-frame-ui's
  field error lands at `#<p>-field-<f>-error` with `aria-invalid` and `aria-describedby` on the control; server
  400/409 as the form error, passed to `Form`'s `error` as an element with `data-testid="<p>-form-error"`
  holding the message, since `Form` puts it in an `Alert` that takes no extra props), `DetailPage` (DescriptionList with the id, nested
  child tables for `nestedList` refs, one labelled number input and button per counter, Edit and Delete
  buttons, ConfirmDialog, refusals as Alert). Pure helpers stay in plain `.ts` files without DOM or JSX so
  runtime unit tests (copied to `test/web-*.test.ts`) run under `node --test`.
- **Generator** (`src/web/`): per resource `src/web/<kebab>.tsx` with its columns, fields (label rule and
  long-text rule of spec.md § Decisions), filters, pagination, counters, which operations exist, and its
  typed API calls (types from `src/shared/<n>.ts`'s `z.infer` types and `import type` of the drizzle table's
  `$inferSelect` for rows, so drizzle never enters the bundle); `routes.tsx` wiring every resource into the
  router; `main.tsx` rendering the routes in the shell and `/ui/` showing the first resource's list. Only the
  pages and buttons the operations allow are generated (spec.md § Edge cases). Every control gets the label
  and the `data-testid` listed in spec.md § Interfaces. The list states and pagination follow spec.md Story 2 to the letter, since
  the tester checks them from the spec: `<p>-loading` (a wrapper with `aria-busy="true"` around Skeletons),
  `<p>-empty` (a wrapper around EmptyState, which takes no extra props) with the heading `No records yet`, `<p>-badge-<f>` with `Yes`/`No`, and `?page=<n>` in the URL (Next enabled only
  when the last answer had `defaultLimit` rows).
- **`ui-pages.json`** (generated, app root): every page URL pattern per resource (`list`, `new`,
  `new-invalid`, `detail`, `edit`, `delete`, only those that exist) and one sample body per resource, parents
  first, with ref fields named in `refs` (format in spec.md § Interfaces). Sample values satisfy the spec
  (min/max, email format, unique). Put the sample builder in its own new module (`src/web/samples.ts`) so
  ticket 04's smoke workflow can reuse it.
- **`PFU_COMPONENTS`**: extend the list and the generated `test/ui-components.test.ts` (new in 01) so every
  panel-frame-ui component the pages import is rendered; the unit test from ticket 01 (every imported
  component is in the list) now covers the pages too.
- **`docs/adapter-manifest.md`**: fill the `panel-frame-ui (Phase 2)` column for every row the adapter now
  handles (including counters, filters, pagination, nestedList), add the UI packages to Pinned versions and
  the new files to File layout. Keep the column header `panel-frame-ui (Phase 2)` as it is: the Phase 1
  acceptance test `story_1_read_the_adapter_manifest` reads it.

## Not in this ticket

- Page objects, glue actions and the smoke workflow — ticket 04.
- Screenshots and the accept script — ticket 06.
- Spec v3 `ui` (custom labels, list columns, badge tones) and `enum` — out of scope (spec.md § Scope).

## Done when

- The unit tests pass, including tests of the rendered page files per example spec: blog gets a nested
  posts table on the author detail and an Author select on the post form; todos gets an edit page that sends
  `PUT`; contacts gets no edit page and has a pagination control; inventory gets an `adjust` counter control
  and a read-only SKU on edit; books gets an author filter.
- `node dist/backend/build.js examples/http/<t>.spec.json out/check-ui-02/<t> --ui <t>` prints `ok:` for
  blog and inventory (strict tsc for server and web, vite build, component and runtime tests).
- The manifest's `panel-frame-ui (Phase 2)` column has no `—` left in a row the adapter handles.

```check
# The conductor runs this block before review.
$ npm run build --silent && node --test "dist/**/*.test.js"
prints # fail 0
$ npm run build --silent && node dist/backend/build.js examples/http/blog.spec.json out/check-ui-02/blog --ui blog
prints ok:
needs network
$ npm run build --silent && node dist/backend/build.js examples/http/inventory.spec.json out/check-ui-02/inventory --ui inventory
prints ok:
needs network
```

## Reference

- spec.md § Story 2, § Edge cases, § Interfaces (`data-testid`, `ui-pages.json`), § UI, § Decisions (router,
  labels, long text, counters, UI tests)
- `docs/adapter-manifest.md` (the map), `docs/PLAN-house-stack.md` § "Spec concept | Component"
- `src/backend/render-zod.ts` (schema and type names), `src/backend/render-drizzle.ts` (table names),
  `src/backend/render-tests.ts` (how Phase 1 makes valid sample values), `src/http/generate.ts`
  (`buildApiModel`: `allFields`, `children`) — read-only
- `/home/claude/upstream-pfu/src/*.tsx` (props), read-only

## Answer

Work started at commit `613f11b08766867d1b0aab1c5705d4c1d4a11277`; failing tests committed alone as `e2740e7`.
Every Done when bullet passes. Round 2 (from `b92edc0`, after the architect's answer under `## Consulted (architect)`):
no code change. The architect ruled both remaining Story 2 acceptance failures (tests 2 and 24) test-side and
said to finish at 23 of 25; all Done when re-proved fresh at `b92edc0` (below). The two test changes are for the
tester, not this ticket (see **For later tickets**).

Round 3 (from `1a4ce0e`, after the checkpoint's `## Review findings (round 1, checkpoint, acceptance tests)`):
failing tests committed alone as `afbc04b`. Story 2 acceptance at the checkpoint was 22/25: tests 2 and 24 (both
ruled test-side by the architect; the acceptance file is unchanged since `1ed3c0d`, so the tester's fix never
landed) and a new one, test 18.

Round 4 (from `5f730e7`, after the product owner's answer under `## Consulted (po)` at the end): no code change.
The po chose option (a): both remaining failures are test-side, no page code changes, the tester changes the
acceptance file once this ticket is resolved, and the ticket resolves with tests 2 and 24 left failing. The
acceptance file is still unchanged since `1ed3c0d`. All Done when re-proved fresh at `5f730e7`:

- `npm run build --silent && node --test "dist/**/*.test.js"` → exit 0, `# tests 183`, `# pass 183`, `# fail 0`.
  `node --test dist/web/pages.test.js` alone → 24 pass, 0 fail, including `blog: the author detail page gets a
  nested posts table and the post form an Author select`, `todos: the edit page sends PUT ...`, `contacts: no edit
  page, a pagination control ...`, `inventory: an adjust counter control and a read-only SKU on edit`, `books: an
  author filter`.
- `rm -rf out/check-ui-02`, then blog → `ok: 2 resources, UI "blog" built, strict tsc clean (server and web),
  generated tests passed`; inventory → `ok: 1 resources, UI "inventory" built, strict tsc clean (server and web),
  generated tests passed`.
- Manifest: a script reading the `panel-frame-ui (Phase 2)` column found 31 rows, 0 with `—`.
- For information, Story 2 acceptance: `# tests 25`, `# pass 23`, `# fail 2` (exactly tests 2 and 24, as ruled by
  the architect and the po). Tester's changes are under **For later tickets** below.

**Review fixes (round 3)**

- Test 18 (`edit with update sends PATCH and shows immutable fields read-only`): fixed. The test reads
  `tid('teams-field-code').count()` once, without waiting; when the edit form had not loaded its row yet the count
  was 0 and it fell back to `expect(body).to_contain_text('IMM-1')`, which a read-only `<input>` can never meet (an
  input's value is not text). Now an immutable field on the edit page is shown as labelled text (a one-item
  `DescriptionList`, value in `<span id/data-testid="<p>-field-<f>">`) instead of a `readOnly`/`disabled` control,
  so both branches of the test hold whenever the form loads. New pure helper `readOnlyText` in
  `web-runtime/web/form.ts` (booleans `Yes`/`No`, a ref by its parent's display value). This also fixes an
  immutable ref, which was a `SelectField` with no read-only at all. `docs/adapter-manifest.md` `immutable` row says so.
- Tests 2 and 24: not fixable in the UI (evidence in `## Ask: architect` above, unchanged); re-checked fresh at
  this round's code: test 2 still `Route.continue_: Route is already handled!`, test 24 still the hidden native
  `<select aria-hidden="true">` of `ThemeSelect`. Raised as `## Ask: po` at the end, as the finding says.

**Proof (round 3)**, all run fresh after the last code change:

- `npm run build --silent && node --test "dist/**/*.test.js"` → `# tests 183`, `# pass 183`, `# fail 0` (before the
  fix, at `afbc04b`: `not ok 10 - an immutable field on the edit page is shown as text ...` in
  `dist/web/render.test.js`). After the first try the new test's `readOnly=` check also matched `<Control
  readOnly={...}>` (Control's own prop, which stays); narrowed to `readOnly={readOnly}`, i.e. handed to a
  panel-frame-ui control, which the old code did and the new code does not.
- `rm -rf out/check-ui-02`, then blog → `ok: 2 resources, UI "blog" built, strict tsc clean (server and web),
  generated tests passed`; inventory → `ok: 1 resources, UI "inventory" built, ...`. In the inventory app
  `node --test test/web-form.test.ts` → 8 pass, 0 fail, including the new `readOnlyText` test.
- Manifest: 31 rows under `panel-frame-ui (Phase 2)`, none with `—`.
- Story 2 acceptance: 23 pass, 2 fail (tests 2 and 24 only; test 18 passes).
- Regression (ticket 04's smoke, inventory has the immutable `sku`): `node trial/stepper.mjs run --sandbox
  out/check-ui-02/inventory .../inventory_smoke.json` → `inventory_smoke: passed`, `1 passed, 0 failed`.

**Built**

- `web-runtime/web/` (new, copied to `src/web/runtime/`): `router.ts` (pure: `BASE`, `matchRoute`, `routeUrl`,
  `pageParam`), `api.ts` (pure: `ApiError`, `request`, `errorText`, `resourceApi` with `list`, `listAll` page by
  page at `maxLimit`, `get`, `create`, `edit` (PUT or PATCH), `remove`, `children`, `counter`), `config.ts` (pure:
  `ResourceConfig`, `FieldConfig`, `displayOf`, `homeUrl`), `form.ts` (pure: `coerce`, `initialValues`,
  `formBody`, `fieldErrors`), `navigation.tsx` (`navigate`, `useLocation`, `Link`), `states.tsx` (`Loading`,
  `ErrorAlert`), `data-table.tsx` (`DataTable`, `FieldValue`, `useRefOptions`), `list-page.tsx`, `form-page.tsx`,
  `detail-page.tsx`, `pages.tsx` (`Pages`, `useCurrentPath`).
- `web-runtime/test/web-router.test.ts`, `web-api.test.ts`, `web-form.test.ts` (new, copied to `test/`).
- `src/web/render-pages.ts` (new): `renderResourcePage` (`src/web/<n>.tsx`: typed `api` and `<camel>Resource`
  config), `renderRoutes` (`src/web/routes.tsx`), `label`, `fieldLabel`, `displayField`, `editMethod`,
  `LONG_TEXT_NAMES`, `RESERVED_PAGE_FILES`.
- `src/web/samples.ts` (new): `uiPages`, `resourcePages`, `sampleBody`, `sampleValue` (for ticket 04).
- `src/web/render.ts`: copies `web-runtime/web/` (`.ts` and `.tsx`), writes the page files, `routes.tsx` and
  `ui-pages.json`; `main.tsx` now renders `<Pages resources={RESOURCES} />` with runtime `Link` nav (and
  `aria-current`); `PFU_COMPONENTS` covers all 19 components the web code imports; `tsconfig.web.json` types
  `["node"]`; `uiSpecErrors` refuses a resource whose page file would be `main.tsx` or `routes.tsx`.
- Tests: `src/web/pages.test.ts` (new), `src/web/render.test.ts` (runtime copy incl. `web/`, pure-helper rule,
  main.tsx, the `main`/`routes` refusal, PFU coverage of the page components).
- `docs/adapter-manifest.md`: `panel-frame-ui (Phase 2)` column filled for every row (header unchanged), UI
  packages in Pinned versions, the `--ui` files in File layout.

**Proof**

- Round 2, re-run fresh at `b92edc0`: `npm run build --silent && node --test "dist/**/*.test.js"` → `# tests 133`,
  `# pass 133`, `# fail 0` (`dist/web/pages.test.js` alone 24/24, the five per-spec tests named as in Done when);
  after `rm -rf out/check-ui-02`, blog → `ok: 2 resources, UI "blog" built, strict tsc clean (server and web),
  generated tests passed`, inventory → `ok: 1 resources, UI "inventory" built, ...`; the manifest script found 31
  rows under `panel-frame-ui (Phase 2)`, 0 with `—`; Story 2 acceptance 23 pass, 2 fail (tests 2 and 24, as ruled).
- Unit tests: `npm run build --silent && node --test "dist/**/*.test.js"` → `# tests 133`, `# pass 133`,
  `# fail 0`. Includes per example spec: blog author config `nested: [{ child: "posts", field: "authorId" }]` and
  post `{ name: "authorId", label: "Author", kind: "ref", ... ref: "authors" }`; todos `edit: "PUT"` with
  `replaceTodoSchema`; contacts `edit: null` and `paginate: { defaultLimit: 20, maxLimit: 100 }`; inventory
  `counters: [{ action: "adjust", ... }]` and `sku ... immutable: true`; books `filters: ["author"]`; plus
  ui-pages.json pages and valid samples for all five.
- `node dist/backend/build.js examples/http/blog.spec.json out/check-ui-02/blog --ui blog` (fresh folder) → exit 0,
  `ok: 2 resources, UI "blog" built, strict tsc clean (server and web), generated tests passed -> ...`.
  Same for inventory → `ok: 1 resources, UI "inventory" built, ...`, exit 0. In each app
  `node --test "test/**/*.test.ts"` → blog 75/75, inventory 70/70; the component and runtime tests alone
  (`ui-components`, `web-router`, `web-api`, `web-form`) → 43 pass, 0 fail in each.
- Manifest: a script splitting every row of the map table found no `—` in the last cell of any row.
- For information, Story 2 acceptance (`node --test plans/ui-generator/acceptance/story_2_...test.mjs`): 23 pass,
  2 fail (tests 2 and 24; see the Ask). It went 20/25 → 23/25 by fixing a table with no columns (a resource whose
  only field is long text) and the accessible name of selects (below).

**Decisions**

- Per-resource files hold data only (no JSX, under 60 lines): a `ResourceConfig` literal and
  `resourceApi<Row, Create, Edit>(path, { edit, paginate })`; `Row` is `import type` of the drizzle row,
  `Create`/`Edit` the `z.infer` types. `routes.tsx` lists the configs; the runtime looks up parents and children
  by path, so page files never import each other (no cycles).
- Edit uses PATCH when the spec has `update`, else PUT for `replace`. The edit page needs `get` too (it loads the
  row). Immutable fields are never sent on edit; an empty optional field is left out (PUT then clears it).
- Number fields are text inputs with `inputMode`: a `type="number"` input would hide `12abc` from zod. `coerce`
  keeps non-numbers as text so zod says `<f> must be a number`. The counter input is `type="number"` (spec).
- `panel-frame-ui` gaps worked around in the runtime, not by editing the package: `Table` takes no row props, so a
  layout effect sets `<p>-row-<id>` on its `<tr>`s; `ConfirmDialog` buttons take no props, so the same sets
  `<p>-confirm-delete`; `Pagination`, `EmptyState` and the loading Skeletons sit in testid wrappers. A
  `SelectField` sits inside its `<label>`, so its accessible name also held the chosen option (`Active Any`);
  `aria-label={label}` makes it the label (needed by `get_by_label(..., exact=True)`).
- `tsconfig.web.json` `types: ["node"]`: the drizzle row import makes tsc check `src/db/columns.ts`, which imports
  `node:crypto`. Only types; nothing of drizzle reaches the bundle.
- List columns leave out long-text fields unless that is all the resource has. The first column links to the
  detail page. Filters live in component state (Apply resets to page 1); the page lives in `?page=<n>`.
- Sample values: `<Label> <n>` for text, `user<n>@example.com`, `true`, numbers at `min` (or 1) clamped to `max`,
  whole for integers. Ref fields are left out of `body` and named in `refs`.

**Shortcuts taken**

- A parent without `list`: its ref shows and takes the raw id (text field, no select). None of the five targets
  has one; upgrade by loading parents through `get` when needed.
- A resource with `delete` but no `get` has no delete button (Delete lives on the detail page). None of the
  targets has one.
- Ref display values and select options load every parent row (`listAll`). Fine for small data; a large parent
  table would want a search select.
- The row and confirm testids are set by DOM effects; if panel-frame-ui grows row/button props, use them instead.

**For later tickets**

- Ticket 04: testids are as in spec.md § Interfaces, plus nested child tables reuse `<child p>-table` and
  `<child p>-row-<id>` on the parent's detail page. Counter input label is `<Action> <input>` (e.g. `Adjust
  delta`), button text `<Action>`. Submit buttons read `Create` / `Save`. The ref select has an empty first
  option `Choose…`; option text is the parent's display value. `sampleBody(r, model, n)` in `src/web/samples.ts`
  gives distinct valid bodies per `n`.
- Ticket 06: `ui-pages.json` `delete` and `new-invalid` pages share the detail and new URLs; the screenshot
  script must open the dialog / submit the empty form itself.
- Tester (per the architect's answer): Story 2 test 2 must call `r.continue_()` on each held route before
  `page.unroute_all()` (playwright 1.56 releases held routes on unroute); test 24 must check
  `tid('theme').get_by_role('combobox', name='Theme')` (count 1) and its opened `get_by_role('option')` texts
  `['System', 'Light', 'Dark']`, not the hidden native `<select>` of `ThemeSelect`. Until then the file is 23/25.

## Ask: architect

Two Story 2 acceptance tests fail, and I cannot make either pass inside this ticket. Everything else in the file
passes (23 of 25), as does every Done when bullet.

1. **Test 2, `while the list request is pending the page shows <p>-loading ...`** fails with
   `Route.continue_: Route is already handled!` at its `r.continue_()` line, after all its assertions about the
   loading state have passed. The test calls `page.unroute_all()` before `r.continue_()`. With the venv's
   playwright 1.56.0, removing the last route handler makes the driver release the held request itself, so the
   later `continue_()` is refused. I checked this against the running app with the same code: held 1 request,
   `<p>-loading` shown with `aria-busy="true"`, no table; then `unroute_all()` then `continue_()` raises
   `already handled`, while `continue_()` then `unroute_all()` passes, with the table shown afterwards. Nothing
   in the UI can change the order. Options: (a) the tester swaps the two lines (continue, then unroute);
   (b) accept this test as failing with this explanation.
2. **Test 24, `every page has a theme select labelled Theme with System, Light and Dark`** fails at
   `expect(tid('theme').locator('select')).to_have_accessible_name('Theme')`: the matched element is
   `<select tabindex="-1" aria-hidden="true" class="pf-select-native">`. spec.md § Decisions "The theme control"
   chose (A) panel-frame-ui's `ThemeSelect` (built in ticket 01). `ThemeSelect` renders a custom combobox
   (`role="combobox"`, accessible name `Theme`, visible label `Theme`) plus a hidden native `<select>` that has
   `aria-hidden="true"` and an extra first option `Choose an option` (`src/select.tsx` in the clone;
   `ThemeSelect` does not pass a placeholder through). So with ThemeSelect the test's native `select` can never
   have the name `Theme` or exactly the options `System, Light, Dark`. Test 25 (choosing Dark/Light, reload)
   passes. Options: (a) keep ThemeSelect (the spec's decision) and have the tester check the combobox
   (`get_by_role('combobox', name='Theme')` and its options); (b) change the decision: a native `SelectField`
   labelled `Theme` (with `aria-label="Theme"`, since a select inside its label otherwise gets the chosen option
   in its name) driven by `useTheme()` inside `data-testid="theme"`; a small change in `mainTsx` and the
   component test in `src/web/render.ts`; (c) ask panel-frame-ui for a ThemeSelect without the hidden
   placeholder (outside this feature's scope).

## Consulted (architect)

**Question:**

Two Story 2 acceptance tests fail, and I cannot make either pass inside this ticket. Everything else in the file
passes (23 of 25), as does every Done when bullet.

1. **Test 2, `while the list request is pending the page shows <p>-loading ...`** fails with
   `Route.continue_: Route is already handled!` at its `r.continue_()` line, after all its assertions about the
   loading state have passed. The test calls `page.unroute_all()` before `r.continue_()`. With the venv's
   playwright 1.56.0, removing the last route handler makes the driver release the held request itself, so the
   later `continue_()` is refused. I checked this against the running app with the same code: held 1 request,
   `<p>-loading` shown with `aria-busy="true"`, no table; then `unroute_all()` then `continue_()` raises
   `already handled`, while `continue_()` then `unroute_all()` passes, with the table shown afterwards. Nothing
   in the UI can change the order. Options: (a) the tester swaps the two lines (continue, then unroute);
   (b) accept this test as failing with this explanation.
2. **Test 24, `every page has a theme select labelled Theme with System, Light and Dark`** fails at
   `expect(tid('theme').locator('select')).to_have_accessible_name('Theme')`: the matched element is
   `<select tabindex="-1" aria-hidden="true" class="pf-select-native">`. spec.md § Decisions "The theme control"
   chose (A) panel-frame-ui's `ThemeSelect` (built in ticket 01). `ThemeSelect` renders a custom combobox
   (`role="combobox"`, accessible name `Theme`, visible label `Theme`) plus a hidden native `<select>` that has
   `aria-hidden="true"` and an extra first option `Choose an option` (`src/select.tsx` in the clone;
   `ThemeSelect` does not pass a placeholder through). So with ThemeSelect the test's native `select` can never
   have the name `Theme` or exactly the options `System, Light, Dark`. Test 25 (choosing Dark/Light, reload)
   passes. Options: (a) keep ThemeSelect (the spec's decision) and have the tester check the combobox
   (`get_by_role('combobox', name='Theme')` and its options); (b) change the decision: a native `SelectField`
   labelled `Theme` (with `aria-label="Theme"`, since a select inside its label otherwise gets the chosen option
   in its name) driven by `useTheme()` inside `data-testid="theme"`; a small change in `mainTsx` and the
   component test in `src/web/render.ts`; (c) ask panel-frame-ui for a ThemeSelect without the hidden
   placeholder (outside this feature's scope).

**Answer:**

Both failures come from how the tests are written, not from the UI. Keep the build as it is. Hand both fixes back to the tester. The builder should not edit the acceptance file.

1. Test 2: option (a). The tester swaps the two lines. Each held route gets `r.continue_()` first, and `page.unroute_all()` runs after that. The loading-state assertions above those lines stay as they are. Nothing in the app can change this. With playwright 1.56, `unroute_all()` releases the held requests itself, so the `continue_()` that follows is refused.

2. Test 24: option (a). Keep `ThemeSelect`, as spec.md § Decisions "The theme control" chose. The tester checks the combobox, not the hidden native `<select>`: `tid('theme').get_by_role('combobox', name='Theme')` has count 1; the visible `Theme` text check stays; the tester opens the combobox and reads `get_by_role('option')`, expecting exactly ['System', 'Light', 'Dark'] (ThemeSelect's fixed options in /home/claude/upstream-pfu/src/theme-select.tsx; the `Choose an option` placeholder exists only on the hidden native select). Test 25 passes and stays. Option (b) reverses a spec decision for a test-only reason; option (c) is outside this feature.

The builder should finish ticket 02 at 23 of 25 and pass both test changes to the tester with this explanation.

## Review findings (round 1, checkpoint, acceptance tests)

the acceptance tests its `Acceptance:` line maps to it fail at the checkpoint, with every ticket since the last one built.

the acceptance tests this ticket's `Acceptance:` line maps to it fail: `npm run build --silent && node --test plans/ui-generator/acceptance/story_2_manage_records_in_the_generated_ui.test.mjs`. the tester wrote them from spec.md, so make them pass; you cannot change them. if one asks for something spec.md does not say, add `## Ask: po` naming the test and the spec line, and stop. the last lines:

            ^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^
                name=name, ignoreCase=ignore_case, timeout=timeout
                ^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^
            )
            ^
        )
        ^
    AssertionError: Locator expected to have accessible name
    Actual value:  
    Call log:
      - Expect "to_have_accessible_name" with timeout 10000ms
      - waiting for get_by_test_id("theme").locator("select")
        14 × locator resolved to <select tabindex="-1" aria-hidden="true" class="pf-select-native">…</select>
           - unexpected value ""
    
    
  operator: 'strictEqual'
  stack: |-
    browse (file:///home/claude/seeded-codegen/plans/ui-generator/acceptance/helpers.mjs:200:10)
    process.processTicksAndRejections (node:internal/process/task_queues:103:5)
    async file:///home/claude/seeded-codegen/plans/ui-generator/acceptance/story_2_manage_records_in_the_generated_ui.test.mjs:491:3
    async withApp (file:///home/claude/seeded-codegen/plans/ui-generator/acceptance/story_2_manage_records_in_the_generated_ui.test.mjs:12:16)
    async Test.run (node:internal/test_runner/test:1054:7)
    async Test.processPendingSubtests (node:internal/test_runner/test:744:7)
  ...
# Subtest: with nothing chosen <html> has data-theme="system"; Dark and Light set it and it survives a reload
ok 25 - with nothing chosen <html> has data-theme="system"; Dark and Light set it and it survives a reload
  ---
  duration_ms: 2572.980209
  type: 'test'
  ...
1..25
# tests 25
# suites 0
# pass 22
# fail 3
# cancelled 0
# skipped 0
# todo 0
# duration_ms 104522.713866

## Ask: po

The checkpoint finding says to make every Story 2 acceptance test pass or ask. Two cannot pass with the UI
spec.md asks for, and the architect already ruled both test-side (`## Consulted (architect)` above), but the
acceptance file has not changed since `1ed3c0d`, so they still fail and the ticket keeps coming back. Everything
else passes (23 of 25), as does every Done when bullet.

1. **Test 2** (`while the list request is pending the page shows <p>-loading ...`, line 38): every loading-state
   assertion passes; it then calls `page.unroute_all()` before `r.continue_()`, and with the venv's playwright
   1.56.0 `unroute_all()` releases the held request itself, so `continue_()` raises `Route is already handled!`.
   spec.md Story 2 ("While the list request is pending the page shows
   `<p>-loading` ... and no table") says nothing about this order; no page can change it.
2. **Test 24** (`every page has a theme select labelled Theme with System, Light and Dark`, line 489) checks
   `tid('theme').locator('select')`: a native `<select>` with accessible name `Theme` and exactly the options
   `System, Light, Dark`. spec.md Story 2 line 96 says "a select inside the element `theme`, labelled `Theme`
   (visible label and accessible name), with the options `System`, `Light` and `Dark`", and spec.md § Decisions
   "The theme control" (line 317) chose (A) panel-frame-ui's `ThemeSelect`, which renders that select as a
   custom combobox (`role="combobox"`, name `Theme`) plus a hidden native `<select aria-hidden="true">` with an
   extra `Choose an option`. The test asks for a native select the spec's chosen component does not expose.

Options: (a) the tester applies the architect's two changes to the acceptance file (continue each held route,
then `unroute_all()`; check `get_by_role('combobox', name='Theme')` and its opened options); the ticket then
resolves with no code change. (b) accept tests 2 and 24 as known failures for this ticket with this
explanation. (c) for test 24 only, reverse spec.md § Decisions "The theme control" to a native `SelectField`
labelled `Theme` driven by `useTheme()` (the architect rejected this as reversing a spec decision for a test
reason; test 2 would still need (a) or (b)).

## Consulted (po)

**Question:**

The checkpoint finding says to make every Story 2 acceptance test pass or ask. Two cannot pass with the UI
spec.md asks for, and the architect already ruled both test-side (`## Consulted (architect)` above), but the
acceptance file has not changed since `1ed3c0d`, so they still fail and the ticket keeps coming back. Everything
else passes (23 of 25), as does every Done when bullet.

1. **Test 2** (`while the list request is pending the page shows <p>-loading ...`, line 38): every loading-state
   assertion passes; it then calls `page.unroute_all()` before `r.continue_()`, and with the venv's playwright
   1.56.0 `unroute_all()` releases the held request itself, so `continue_()` raises `Route is already handled!`.
   spec.md Story 2 ("While the list request is pending the page shows
   `<p>-loading` ... and no table") says nothing about this order; no page can change it.
2. **Test 24** (`every page has a theme select labelled Theme with System, Light and Dark`, line 489) checks
   `tid('theme').locator('select')`: a native `<select>` with accessible name `Theme` and exactly the options
   `System, Light, Dark`. spec.md Story 2 line 96 says "a select inside the element `theme`, labelled `Theme`
   (visible label and accessible name), with the options `System`, `Light` and `Dark`", and spec.md § Decisions
   "The theme control" (line 317) chose (A) panel-frame-ui's `ThemeSelect`, which renders that select as a
   custom combobox (`role="combobox"`, name `Theme`) plus a hidden native `<select aria-hidden="true">` with an
   extra `Choose an option`. The test asks for a native select the spec's chosen component does not expose.

Options: (a) the tester applies the architect's two changes to the acceptance file (continue each held route,
then `unroute_all()`; check `get_by_role('combobox', name='Theme')` and its opened options); the ticket then
resolves with no code change. (b) accept tests 2 and 24 as known failures for this ticket with this
explanation. (c) for test 24 only, reverse spec.md § Decisions "The theme control" to a native `SelectField`
labelled `Theme` driven by `useTheme()` (the architect rejected this as reversing a spec decision for a test
reason; test 2 would still need (a) or (b)).

**Answer:**

Go with option (a). Neither failure is a code problem, so no page code changes. Send both fixes to the tester, who should change the acceptance file:

1. Test 2 (line 38). Continue each held route first, then call `page.unroute_all()`. Keep every loading-state assertion as it is. The spec only asks what the page shows while the request is pending, and the code already meets that.
2. Test 24 (line 489). Stop looking for `tid('theme').locator('select')`. Find the control inside `theme` by role and name instead: `get_by_role('combobox', name='Theme')`. Check that the visible `Theme` label is there. Then open the control and check that its options are exactly `System`, `Light` and `Dark`. The spec decided on a `ThemeSelect` (a custom dropdown), not a native `<select>`.

Option (c) is rejected. Option (b) is not needed. Once the file is updated, rerun the acceptance command, then resolve the ticket.

The product owner ruled the test wrong: leave it failing and finish the rest. The tester changes it once this ticket is resolved.
