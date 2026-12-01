# Let the house spec say a field is a date or one of a list of values

Type: task
Status: parked (folded into 06)
Blocked by: 04, 06
Test first: yes
Level: 3
Touches: src/http/spec.ts, src/http/spec.test.ts, src/backend/render-zod.ts, src/backend/render-data.test.ts, src/backend/render-tests.ts, src/backend/render-tests.test.ts, src/web/render-pages.ts, src/web/pages.test.ts, src/web/samples.ts, src/web/render-stepper.ts, src/web/stepper-site/base_page.py, src/web/stepper-site.test.ts, src/web/render.test.ts, web-runtime/web/config.ts, web-runtime/web/form-page.tsx, src/render-golden.test.json, trial/phase4/run-seeded.mjs, src/phase4-seeded.test.ts, src/fixtures/field-options.spec.json, docs/adapter-manifest.md

This ticket was added by a plan repair after ticket 06 stopped (its Attempt note and Ask). It builds
spec.md § Interfaces, "The spec's field options", and § Decisions, "New targets and the generator". It is
the one generator change run 2 allows.

Why it exists: `build.js`'s gate runs the generated tests, and they sample every string field as
`<field>-<n>`. A custom `before*` hook that refuses a non-date `start` (booking) or a task `status` outside
`todo`/`doing`/`done` (projects) then makes the reference app fail its own gate (exit 3). A seeded cell
would fail it in the same way. With the two options below, the spec states those rules. The generated
code enforces them, and the generated samples obey them.

Level 3: a spec is model output, and these options become zod code and UI controls in the app.
`Test first: yes`: everything here has unit tests in `src/`.

**The spec language** (`src/http/spec.ts`)

- `Field.format` becomes `"email" | "date"`. Add `values?: string[]`. Give each a doc comment, so
  `specTypes()` shows the model what they mean:
  - `date`: a calendar date written `YYYY-MM-DD`;
  - `values`: the field takes only one of these strings.
- `validateHouseSpec` checks the options. It names the resource and field, and never crashes on a wrong
  shape:
  - `format` is `email` or `date`;
  - `values` only on a string field, never together with `format`, with 1 to 50 distinct non-blank
    strings;
  - a `default` must be one of the `values`, and must be a date for `format: "date"`;
  - a `unique` field with `values` needs at least two of them.
- `API_SPEC_JSON_SCHEMA` does not change, so `src/render-golden.test.ts`'s `schema` hash stays.
  `validateApiSpec` ignores `values`, as it ignores `hooks` and `checks`.

**The backend** (house stack)

- `src/backend/render-zod.ts`:
  - `format: "date"` adds the `YYYY-MM-DD` pattern and a calendar check (`2031-02-30` is refused), with the
    message `<field> must be a date written YYYY-MM-DD`;
  - `values` adds a check with the message `<field> must be one of <a>, <b>, <c>`.

  Both answer 400 through the existing zod path. Test both in `render-data.test.ts`.
- `src/backend/render-tests.ts` `sampleValue()` / `holdsTwo()`:
  - Date field `i` (counted among the resource's date fields, in declaration order) of row `n` is
    2030-01-01 plus `n × K + i` days, where `K` is the number of date fields on the resource. This puts a
    row's dates in declaration order, and keeps two rows' date ranges apart. The reference hooks keep
    "end after start" and "no overlap" (spec.md § Decisions), so a single fixed date per row would still
    be refused. It is computed in UTC.
  - A `values` field takes its `default` when it has one, and its first value otherwise. A unique one
    cycles through the values.
  - Add one generated test for each rule: a field that is not a date is 400, and a value outside the
    list is 400.

  Cover the samples and the new tests in `render-tests.test.ts`.
- The v2 generator (`src/http/generate.ts`, `src/http/build.ts`) does not change. Its schema never offers
  these options.

**The UI and the stepper site**

- `src/web/render-pages.ts` `kind()`: a `date` field gets the kind `date`, and a `values` field gets
  `select`, with the values passed as `options`.
- `web-runtime/web/config.ts`: `FieldKind` gains `date` and `select`, and `FieldConfig` gains
  `options?: string[]`.
- `web-runtime/web/form-page.tsx`:
  - `date` renders a `TextField` with `type="date"`;
  - `select` renders a native `SelectField` of the options, whose text and value are both the option
    string, with the `Choose…` first option as for a ref.
- `src/web/samples.ts` `sampleValue()` (the bodies in `ui-pages.json`, which `trial/screenshots.py` POSTs)
  follows the same rules as the generated tests, so the sample rows pass the reference hooks. The rules
  are ordered dates (row `n` given), and the default or first value.
- `src/web/render-stepper.ts` `editValue()`: never pick a `date` or `values` field as the text field to
  edit. A next sample string would not be valid there.
- `src/web/stepper-site/base_page.py` `set_value()`: a `select` field is chosen with `_choose()` (no
  wait), as a ref is. Anything else is filled as today. Playwright's `fill` sets a date input with
  `YYYY-MM-DD`.
- `src/render-golden.test.json`: in each of the five specs, only the hashes of the copies of
  `web-runtime/web/config.ts`, `web-runtime/web/form-page.tsx` and `src/web/stepper-site/base_page.py`
  move. They are copied verbatim into every app. No per-resource file moves, because none of the five
  example specs uses the options. Ticket 01 did the same for `resource_actions.py`.

**The seeded arm** (`trial/phase4/run-seeded.mjs`)

- `specSchema()`'s copy gives the field object `format: { enum: ["email", "date"] }` and
  `values: { type: "array", minItems: 1, maxItems: 50, items: { type: "string" } }`.
  `API_SPEC_JSON_SCHEMA` itself is unchanged.
- `src/phase4-seeded.test.ts`:
  - update "the spec schema is API_SPEC_JSON_SCHEMA whose resources also allow hooks and actions" for the
    field options;
  - assert that the spec prompt shows `values?:` and `"date"`.

**Docs and fixture**

- `docs/adapter-manifest.md`: one row each for `format: "date"` and `values`, in the map's columns.
- `src/fixtures/field-options.spec.json` (new): one resource with:
  - two `format: "date"` fields;
  - one `values` field without a default, and one with a default;
  - create, list, get, update and delete.

  Put it in the code commit, not the failing-test commit (learnings.md, 02).

## Not in this ticket

- The booking and projects reference specs and custom files: tickets 06 and 08 use these options there.
- A rule across fields or rows (end after start, overlap, allowed moves, stock, closing): these stay in
  custom files (spec.md § Decisions).
- `trial/phase4/UI-CONTRACT.md`. No judge workflow sets a `values` field in the UI (ticket 08 keeps task
  status on HTTP), and `fill` sets a date input and a text input alike.
- The v2 generator, and `API_SPEC_JSON_SCHEMA`.

## Done when

- The unit tests pass. This includes:
  - the new spec, zod, generated-test, samples, pages, stepper-site and seeded-schema cases;
  - `render-golden.test.js`, with only the hashes named above moved and `schema` unchanged.
- `node dist/backend/build.js src/fixtures/field-options.spec.json out/check-10 --ui fieldopts --force`
  prints `generated tests passed`.
- That app's own smoke workflow passes on the new stepper main. It creates a row through the date inputs
  and the select, and edits it.
- `git diff` of `src/render-golden.test.json` shows only the three copied files' hashes, in each of the
  five specs (the reviewer checks).

```check
# The conductor runs this block before review.
$ npm run build --silent && node --test "dist/**/*.test.js"
prints # fail 0
$ npm run build --silent && node --test dist/http/spec.test.js dist/backend/render-data.test.js dist/backend/render-tests.test.js dist/web/pages.test.js dist/web/stepper-site.test.js dist/phase4-seeded.test.js dist/render-golden.test.js
prints # fail 0
$ npm run build --silent && node dist/backend/build.js src/fixtures/field-options.spec.json out/check-10 --ui fieldopts --force
prints generated tests passed
needs the network
$ npm run build --silent && node trial/stepper.mjs run out/check-10 out/check-10/stepper-site/stepper/sites/fieldopts/workflows/fieldopts_smoke.json
prints 1 passed, 0 failed
needs the network, the stepper checkout on main 491814f or later, /home/claude/.stepper-venv and the browser at /opt/pw-browsers/chromium
```

## Reference

- Ticket 06's Attempt note and Ask (the gate failure, and the experiments behind it)
- spec.md § Interfaces ("The spec's field options"; the booking and projects requests), § Decisions
  ("New targets and the generator")
- How `format: "email"` runs through every layer today: `src/backend/render-zod.ts`,
  `src/backend/render-tests.ts`, `src/web/samples.ts`, `src/web/render-pages.ts`, `src/web/render-stepper.ts`
- How `checks` were added as house-only options with an unchanged `API_SPEC_JSON_SCHEMA`: ticket 04
- Outside facts:
  - Playwright's input guide fills a date input with `fill('2020-02-02')`
    (https://docs.w3cub.com/playwright/input, a mirror of playwright.dev/docs/input);
  - a date input's value is always written `yyyy-mm-dd`, whatever the locale shows
    (https://developer.mozilla.org/docs/Web/HTML/Element/input/date).

## Answer
