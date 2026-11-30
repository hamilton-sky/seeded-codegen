# Generate the list, form, detail and delete pages on a small UI runtime

Type: task
Status: open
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
