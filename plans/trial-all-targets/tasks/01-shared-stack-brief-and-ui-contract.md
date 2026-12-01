# Write the shared stack brief and UI contract both arms get

Type: task
Status: resolved
Blocked by: —
Test first: yes
Level: 2
Builder: docs
Acceptance: npm run build --silent && node --test plans/trial-all-targets/acceptance/story_1_shared_instructions_for_both_arms.test.mjs
Touches: trial/phase4/HOUSE-STACK.md, trial/phase4/UI-CONTRACT.md, src/phase4-docs.test.ts, docs/PLAN-house-stack.md

Build spec.md § Story 1. Both documents are prompt text that every plain and seeded run gets, word for word,
with `targets/<t>/requests.md`; nothing in them may name a target.

- `trial/phase4/HOUSE-STACK.md` (new): how a house-stack app is built, read off what the generator produces
  today. Node 22; Express (one router per resource), zod (`400` with `{"error": ...}` on invalid input),
  drizzle-orm on an embedded PGlite database created from drizzle-kit migrations when the server starts;
  React 19 + Vite UI using panel-frame-ui, installed from the tarball `panel-frame-ui-0.2.5-e7c7820.tgz`
  that the run puts in the app's `vendor/` folder; the `package.json` scripts `start`, `test` (`node --test`), `typecheck`
  and `build`; one server on `PORT` answering the API at the root, the built UI under `/ui/`, and `/`
  redirecting to `/ui/`. Say plainly how the app is judged: `npm run build` runs once, then `npm start`
  must serve the UI that build produced (a generated app serves `dist/web/`, see `web()` in a generated
  `src/server/`), with no other build step. Name every package and every script of a `--ui` app's `package.json` with its
  exact version or command: that is `PACKAGE` (`src/backend/render.ts`, the backend) plus the UI half in
  `PACKAGE_UI` (`src/web/render.ts`, not exported, written by `renderWeb` as `package.json`): react and
  react-dom 19.3.1, vite 8.4.0, @vitejs/plugin-react 6.3.0, @types/react, @types/react-dom, panel-frame-ui
  from the tarball, `build: "vite build"`, `typecheck: "tsc -p tsconfig.json && tsc -p tsconfig.web.json"`.
  Read a generated app (for example `node dist/backend/build.js examples/http/todos.spec.json
  <tmp> --ui todo`, or `out/accept-ui/<t>/app/` when present) rather than guessing.
- `trial/phase4/UI-CONTRACT.md` (new): what a page must carry so the generated stepper site's page objects can
  drive it. Write it from `src/web/render-stepper.ts`, `src/web/stepper-site/base_page.py`,
  `src/web/stepper-site/resource_actions.py`, `label()`/`fieldLabel()`/`kind()` in
  `src/web/render-pages.ts`, `trial/screenshots.py` and `trial/stepper.mjs` (`<NAME>_BASE_URL` is
  `<base>/ui`). Per resource at `/<path>`: the four routes; every `data-testid` with placeholders
  (`<path>-table`, `<path>-row-<id>`, `<path>-empty`, `<path>-new`, `<path>-filter-<field>`,
  `<path>-pagination` and its `.pf-pagination-status`, `<path>-submit`, `<path>-field-<field>`,
  `<path>-form-error`, `<path>-alert`, `<path>-detail`, `<path>-edit`, `<path>-delete`,
  `<path>-confirm-delete`, `<path>-counter-<action>-input`, `<path>-counter-<action>-button`,
  `<path>-action-<action>`); how labels and headers are derived from JSON field names; which control each
  field kind gets; `aria-busy="true"` while loading and `aria-invalid` on a bad field; where the browser
  lands after a create, an edit, a delete; how the detail page lists label and value; the theme switch the
  screenshots set (`localStorage["panel-frame-theme"]`, `document.documentElement.dataset.theme`). Generic
  wording only: `<path>` is the request's collection path, `<field>` the JSON field name.
- `src/phase4-docs.test.ts` (new): every testid template in `src/web/render-stepper.ts` and every
  `data-testid='...'` in `src/web/stepper-site/*.py`, with its interpolations turned into the contract's
  placeholders, appears in `UI-CONTRACT.md`; for both `PACKAGE` (`dist/backend/render.js`) and the
  `package.json` that `renderWeb(buildApiModel(spec), name)` (`dist/web/render.js`,
  `dist/http/generate.js`, any example spec) writes, every dependency and dev dependency appears in
  `HOUSE-STACK.md` with its exact version (panel-frame-ui by its tarball name), and every script name with
  its exact command; `HOUSE-STACK.md` contains both `npm run build` and `npm start` and says `npm start`
  serves the built UI; and neither document breaks spec.md § Story 1's target-specific rule, with the target
  names and resource paths read from `targets/` and the reference specs at test time (never hard-coded):
  no target name as a whole word (case-insensitive), no `/<path>` not followed by a letter, digit or `-`,
  no `<path>-` at the start of a word. Field names are not checked.
- `docs/PLAN-house-stack.md`: replace "In Phase 4 the plain agent's app gets hand-mapped page objects" with
  the shared UI contract (one sentence, linking the new `trial/phase4/UI-CONTRACT.md`).

## Not in this ticket

- Reading the documents into a prompt: tickets 02 and 03 do.
- Any change to the page objects, the generator or the workflows to make the contract simpler: out of scope.

## Done when

- `npm run build --silent && node --test dist/phase4-docs.test.js` prints `# fail 0`.
- Removing one testid line from `UI-CONTRACT.md` makes that test fail (the reviewer checks by reading the
  test's extraction, which must not hard-code the list).
- Both documents read as instructions to an agent that has never seen this repo.

```check
# The conductor runs this block before review.
$ npm run build --silent && node --test dist/phase4-docs.test.js
prints # fail 0
```

## Reference

- spec.md § Story 1, § Decisions (fits the stack)
- map.md § Decisions so far (testids, PACKAGE)
- `src/web/render-stepper.ts`, `src/web/stepper-site/*.py`, `src/web/render-pages.ts`, `web-runtime/web/`
  (read-only)

## Answer

- **Built**
  - `trial/phase4/HOUSE-STACK.md` (new): how the judge runs an app (`npm install` if needed, `npm run build`
    once, then `npm start` serving the built UI, then HTTP, browser, screenshots, typecheck, test, dependency
    check), the runtime (Node 22 running `.ts` directly, one server on `PORT`, API at `/<path>`, UI under
    `/ui/`, `/` redirecting), backend (Express, zod `400` `{"error": ...}`, drizzle-orm on PGlite, drizzle-kit
    migrations in `drizzle/` applied at start), UI (React 19 + Vite, `base` `/ui/`, `dist/web/`, panel-frame-ui
    from `vendor/panel-frame-ui-0.2.5-e7c7820.tgz`), the full `--ui` `package.json` to copy, a script table,
    the folder layout and a pre-finish checklist.
  - `trial/phase4/UI-CONTRACT.md` (new): placeholders, base URL `<server>/ui`, the four routes, a table with
    one row per `data-testid`, label/header/shown-value rules (`label()`, `fieldLabel()`, display value),
    list (table structure, filters, pagination + `.pf-pagination-status`), form (control per `kind()`, field
    error `#<path>-field-<field>-error` + `aria-invalid`, `<path>-form-error`), where the browser lands after
    create / edit / delete / counter / action, the detail `<dl>`, the delete `<dialog>`, `aria-busy`, the
    theme switch, and a short HTML example on a neutral resource.
  - `src/phase4-docs.test.ts` (new): 6 tests.
  - `docs/PLAN-house-stack.md`: the "hand-mapped page objects" sentence now names the shared UI contract and
    links it.
- **Proof**
  - `npm run build --silent && node --test dist/phase4-docs.test.js`: `# tests 6`, `# pass 6`, `# fail 0`,
    exit 0 (run fresh after the last edit).
  - Removing one testid line: each of the 17 rows of the contract's testid table was deleted in turn (sed on
    a copy, then the test); every one gave `# fail 1`, and the restored file `# fail 0`. Further one-off
    mutations, each `# fail 1`: `5.3.0` -> `5.3.9`; every line with `@types/react-dom` removed; `vite build`
    -> `vite bundle`; `npm start` -> `npm run serve`; "the Inventory app" appended to HOUSE-STACK.md;
    `/ui/posts/new` and `` `todos-new` `` appended to UI-CONTRACT.md; a new
    `f"[data-testid='{self.PATH}-acceptance-drift']"` in `base_page.py` (reported as missing
    `<path>-acceptance-drift`; file restored with `git checkout`). The extraction (`renderStepperTestids`,
    `stepperSiteTestids`, `placeholders`) reads `testid(\`...\`)` calls and `data-testid='...'` at test time;
    no testid list is written in the test.
  - Acceptance (ticket's line): `npm run build --silent && node --test
    plans/trial-all-targets/acceptance/story_1_shared_instructions_for_both_arms.test.mjs`: `# pass 11`,
    `# fail 0`.
  - Read as an outsider: neither document names a repo file, the generator, the stepper or a target; both
    say what to build and what is checked, and HOUSE-STACK.md ends with the commands to run before finishing.
- **Decisions**
  - Placeholders by position: the first interpolation of a testid is `<path>`; a later one is named by the
    word before it (`filter`/`field` -> `<field>`, `counter`/`action` -> `<action>`, `row` -> `<id>`). An
    interpolation after any other word fails the test with a message saying to add a placeholder, so a new
    shape cannot slip through as a wrong string.
  - The test checks that each testid has its own row in the contract's table (first cell), not just that it
    appears somewhere: most testids also appear in the prose, so a whole-document search would not fail when
    one table line is removed (measured: 14 of 17 removals still passed with the whole-document check).
  - `<path>-row-<id>` is not a `data-testid='...'` in the Python (it is the `f"{p}-row-"` prefix rows are
    matched by), so the extraction also takes any Python f-string made only of fields joined by dashed
    words, a trailing dash standing for one more field. In today's `*.py` that matches exactly `{p}-row-`.
  - HOUSE-STACK.md gives the `--ui` `package.json` as one JSON block (name `app`) plus a script table; the
    `--ui` `typecheck` line also holds `PACKAGE`'s backend `tsc -p tsconfig.json`, so both packages pass
    with one file. panel-frame-ui is checked by the basename of its `file:` version, not a hard-coded name.
  - Number fields are documented as `<input type="text">`: a workflow types `1.5` into an integer field and
    the page object reads the value back, which a `type="number"` input would not keep for text like
    `12abc`.
- **Shortcuts taken**: none.
- **For later tickets**: tickets 02 and 03 read the two files as they are; neither contains a target name,
  route or testid of a target, and the test fails if one is added. If the page objects gain a testid, add a
  row `| \`<testid>\` | page | element |` to UI-CONTRACT.md's table. The test's `PLACEHOLDER_AFTER` map is the
  one place to extend if a testid ever interpolates after a new word.
