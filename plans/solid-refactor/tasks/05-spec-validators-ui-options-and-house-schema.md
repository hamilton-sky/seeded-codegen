# Make the house validators a list, move the UI options to the spec side, and add the house-stack JSON Schema

Type: task
Status: resolved
Blocked by: 01
Test first: yes
Level: 2
Builder: backend
Acceptance: npm run build --silent && node --test plans/solid-refactor/acceptance/story_6_spec_validation_is_a_list_and_the_spec_layer_does_not_depend_on_the_ui_layer.test.mjs plans/solid-refactor/acceptance/story_7_the_house_stack_json_schema_accepts_every_spec_we_ship.test.mjs
Touches: src/http/spec.ts, src/http/validate-fields.ts, src/http/validate-hooks.ts, src/http/validate-checks.ts, src/http/ui-options.ts, src/http/house-schema.ts, src/http/validators.test.ts, src/http/ui-options.test.ts, src/http/house-schema.test.ts, src/http/layering.test.ts, src/web/kits.ts, src/web/themes.ts, package.json, package-lock.json

The review's P1-4 and P1-5, which touch only the spec side (spec.md § Stories 6 and 7, § Decisions "The house schema
is a new export", "Which validator", "Message order in the validator list", "Theme ids on the spec side").

**Validators as a list (P1-4).** `validateHouseSpec` becomes the concatenation of `HOUSE_VALIDATORS`, functions
named, in order, `validateApiSpec` (stays in `spec.ts`), `businessErrors` (stays in `business.ts`),
`resourceOptionErrors`, `checkErrors` (to `validate-checks.ts`) and `uiOptionErrors` (to `ui-options.ts`). Today the
field-option and hook/action messages interleave resource by resource, so `resourceOptionErrors` runs
`RESOURCE_VALIDATORS`, `(resource, spec) => string[]` functions named `fieldOptionErrors` (to `validate-fields.ts`)
and `hookAndActionErrors` (the loop in `validateHouseSpec` today, to `validate-hooks.ts`), for each resource in turn.
Every input gets the same messages in the same order (spec.md § Story 6 has the exact names). `spec.ts` keeps the types, `API_SPEC_JSON_SCHEMA`,
`validateApiSpec`, `specShapeErrors`, `HOOK_NAMES`, and re-exports `isDateString` and `actionExportName` (callers
import them from `./spec`).

**UI options on the spec side.** `src/http/ui-options.ts` (new): `KitId`, `MotionLevel`, `UiOptions`, `KIT_IDS`,
`MOTION_LEVELS`, `THEME_IDS` (today's five theme ids, in `THEMES`' order), `DEFAULT_UI`, `uiOptions`, `uiOptionErrors`
with today's messages. `src/web/kits.ts` imports them and re-exports each (tests and `src/backend/python/render.ts`
import them from `./kits`); `src/web/themes.ts` may type its ids from `THEME_IDS`. `spec.ts` imports nothing from
`src/web/`.

**The house-stack schema (P1-5).** `src/http/house-schema.ts` (new): `HOUSE_SPEC_JSON_SCHEMA`, re-exported by `spec.ts`,
built from a deep copy of `API_SPEC_JSON_SCHEMA` plus the house stack's additions (spec.md § Story 7), from the
declarations the validators use: `HOOK_NAMES`, the action-name pattern, `BUSINESS_JSON_SCHEMA`'s field, ref, resource
and top parts, the check-name pattern and step shape, and `ui` as `{ kit: enum KIT_IDS, theme: enum THEME_IDS,
motion: enum MOTION_LEVELS }` with no other keys. Without `ui` it is what `trial/phase4/run-seeded.mjs`'s
`specSchema()` builds today. `API_SPEC_JSON_SCHEMA` does not change (its golden hash). If a shipped spec fails, fix
the schema, never the spec.

Add `ajv` (8.x) as a devDependency with `npm install --save-dev ajv`, so `package.json` and `package-lock.json` change
in `devDependencies` only (scripts untouched).

Tests first (they fail before the code): `src/http/house-schema.test.ts`: with `new Ajv({ allowUnionTypes: true })`,
`HOUSE_SPEC_JSON_SCHEMA` compiles, and every `targets/*/spec.json`, `examples/http/*.spec.json`,
`examples/business/*.spec.json` and every `src/fixtures/*.spec.json` that `specShapeErrors` and `validateHouseSpec`
accept validates against it (the test also asserts it checked at least the four target specs and the
business-rules fixtures, so an empty glob cannot pass); a spec with an unknown top-level key or an unknown `ui.kit`
does not. `src/http/validators.test.ts` (new): `HOUSE_VALIDATORS.map((v) => v.name)` and
`RESOURCE_VALIDATORS.map((v) => v.name)` are the names above, in order; a spec with field-option and
hook errors in two resources, plus bad checks and a bad `ui`, gives exactly today's message list (write the expected
list from the code as it is before the change); every shipped spec gives the same messages through the list as
`validateHouseSpec`. `src/http/ui-options.test.ts` (new): `THEME_IDS` equals `THEMES.map((t) => t.id)` in order, and
`kits.ts` re-exports the same `KIT_IDS`, `uiOptions` and `uiOptionErrors`. `src/http/layering.test.ts` (new): `spec.ts`
and every new `src/http/` file but tests import nothing from `../web/`.

## Not in this ticket

- `trial/phase4/run-seeded.mjs` sending `HOUSE_SPEC_JSON_SCHEMA` to the model: after this feature, with the trial
  (map.md, Open questions).
- Changing `API_SPEC_JSON_SCHEMA` or what the v2 generator validates: not in this feature.
- `edit.ts`: it calls `validateHouseSpec` and is unchanged.

## Done when

- The commands.md Test command prints `# fail 0` with no existing test file changed (`src/http/spec.test.ts`,
  `src/http/business.test.ts`, `src/render-golden.test.ts`, `src/phase4-seeded.test.ts` included).
- `npm run build --silent && node trial/compare-generated.mjs` prints `cases identical` and exits 0 (the invalid
  fixtures' `- ` lines included).
- The new tests pass: `node --test dist/http/house-schema.test.js dist/http/validators.test.js dist/http/ui-options.test.js dist/http/layering.test.js` prints `# fail 0`.
- `src/http/spec.ts` imports nothing from `src/web/`: the grep below prints `spec-free-of-web`.
- `ajv` is a devDependency and nothing else in `package.json` changed (reviewer reads the diff).

```check
# The conductor runs this block before review.
$ npm run build --silent && node --test "dist/**/*.test.js"
prints # fail 0
$ npm run build --silent && node trial/compare-generated.mjs
exit 0
prints cases identical
$ npm run build --silent && node --test dist/http/house-schema.test.js dist/http/validators.test.js dist/http/ui-options.test.js dist/http/layering.test.js
prints # fail 0
$ sh -c 'grep -nE "from \"\.\./web/" src/http/spec.ts || echo spec-free-of-web'
prints spec-free-of-web
```

## Reference

- spec.md § Stories 6 and 7, § Decisions, § Interfaces
- docs/architecture-review.md § P1-4, P1-5 (read-only)
- trial/phase4/run-seeded.mjs `specSchema()` (read-only: the shape to match, minus `ui`)
- src/http/business.ts `BUSINESS_JSON_SCHEMA`; src/web/themes.ts `THEMES`
- ajv: https://ajv.js.org/options.html (`allowUnionTypes`), https://ajv.js.org/guide/schema-language.html (draft-07)

## Answer

Work started at `e6572a0180962a0b09eff8bcb1677780787dcddd`. Test-only commit: `5e16d98` (`npm run build` failed there:
`HOUSE_SPEC_JSON_SCHEMA`, `HOUSE_VALIDATORS`, `RESOURCE_VALIDATORS` and `./ui-options` did not exist).

**Built**

- `src/http/ui-options.ts` (new): `KitId`, `MotionLevel`, `UiOptions`, `KIT_IDS`, `MOTION_LEVELS`, `THEME_IDS` (the
  five ids, `THEMES`' order), `DEFAULT_UI`, `uiOptions`, `uiOptionErrors(raw)` (today's messages; the theme check is
  `THEME_IDS.includes` where it was `themeById`).
- `src/http/validate-fields.ts` (new): `isDateString`, `fieldOptionErrors(resource, spec)` (today's body).
- `src/http/validate-hooks.ts` (new): `ACTION_NAME` (`^[a-z][a-z0-9-]*$`, used in the message and the schema),
  `actionExportName`, and `hookAndActionValidator(hookNames)`, which returns the function named
  `hookAndActionErrors(resource, spec)` (today's loop body, unchanged but for the hook list coming in as an argument).
- `src/http/validate-checks.ts` (new): `CHECK_NAME`, `MAX_CHECK_STEPS`, `STEP_KEYS`, `checkErrors(spec)` (reads
  `spec.checks`; today's messages).
- `src/http/house-schema.ts` (new): `houseSpecJsonSchema(apiSchema, hookNames)`: a `structuredClone` of the v2 schema
  plus field `format`/`values`, resource `hooks`/`actions`, `BUSINESS_JSON_SCHEMA`'s four parts (cloned too), `checks`
  from `CHECK_NAME`/`MAX_CHECK_STEPS`/`STEP_KEYS`, and `ui` as `{ kit, theme, motion }` enums with
  `additionalProperties: false`.
- `src/http/spec.ts`: imports nothing from `src/web/`; `HOUSE_SPEC_JSON_SCHEMA = houseSpecJsonSchema(API_SPEC_JSON_SCHEMA,
  HOOK_NAMES)`; `RESOURCE_VALIDATORS = [fieldOptionErrors, hookAndActionValidator(HOOK_NAMES)]`; `resourceOptionErrors`;
  `HOUSE_VALIDATORS = [validateApiSpec, businessErrors, resourceOptionErrors, checkErrors, <uiOptionErrors of spec.ui>]`;
  `validateHouseSpec` is their `flatMap`; re-exports `actionExportName` and `isDateString`. The type section the trial
  prompt reads (`export type FieldType` up to `const fieldSchema`) is byte-identical, `HOOK_NAMES` included.
- `src/web/kits.ts`: imports the UI options from `../http/ui-options` and re-exports all nine names.
  `src/web/themes.ts`: `THEME_IDS` is re-exported from the spec side instead of derived from `THEMES`.
- `package.json` / `package-lock.json`: `ajv` `^8.20.0` in `devDependencies` only. `npm install` rewrote the one-line
  `scripts` object over ten lines; I restored the original line, so the `package.json` diff is the one
  `devDependencies` line.
- Tests (new): `src/http/validators.test.ts`, `house-schema.test.ts`, `ui-options.test.ts`, `layering.test.ts`.

**Proof**

- Test command `# fail 0`, no existing test file changed: the whole command is left to the conductor's gate. I ran the
  tests of every module I changed: `rm -rf dist && npm run build --silent && node --test "dist/http/**/*.test.js"
  "dist/web/**/*.test.js" "dist/backend/**/*.test.js" "dist/shared/**/*.test.js" "dist/model/**/*.test.js"
  dist/render-golden.test.js dist/phase4-seeded.test.js` -> `# tests 677`, `# pass 677`, `# fail 0`. `git status` shows
  no existing `*.test.ts` changed.
- `npm run build --silent && node trial/compare-generated.mjs` -> `compare: 103 of 103 cases identical (187 trees)`,
  exit 0.
- `node --test dist/http/house-schema.test.js dist/http/validators.test.js dist/http/ui-options.test.js
  dist/http/layering.test.js` -> `# tests 14`, `# pass 14`, `# fail 0`.
- `sh -c 'grep -nE "from \"\.\./web/" src/http/spec.ts || echo spec-free-of-web'` -> `spec-free-of-web`.
- `ajv` devDependency: `git diff package.json` is the one line
  `"devDependencies": { "@types/node": "^24.0.0", "ajv": "^8.20.0", "typescript": "^5.9.0" }`; `npm ls ajv` ->
  `ajv@8.20.0`.
- Acceptance (the ticket's line, stories 6 and 7): `# tests 8`, `# pass 8`, `# fail 0`. The two 05 rows of
  `edge_cases.test.mjs` (`--test-name-pattern="ui.theme|field-option"`): `# pass 2`, `# fail 0`.
- `HOUSE_SPEC_JSON_SCHEMA` without `ui` equals what `trial/phase4/run-seeded.mjs`'s `specSchema()` builds today: I
  evaluated that function's own source against this `dist/` in a scratch script: `isDeepStrictEqual` true and the
  same `JSON.stringify` text, key order included.

**Decisions**

- **No import cycles, so `HOOK_NAMES` and `API_SPEC_JSON_SCHEMA` are passed in.** My first version had
  `validate-hooks.ts` and `house-schema.ts` import them from `spec.ts`, which imports both files back.
  `src/backend/targets.test.ts` ("the CommonJS import graph ... has no cycle", ticket 03) failed on it, and spec.md's
  "Import cycles" decision rules cycles out. Both declarations have to stay in `spec.ts`: the ticket says so, and the
  trial prompt's type section (`specTypes()`) contains the `HOOK_NAMES` line and ends at `const fieldSchema`, which
  `API_SPEC_JSON_SCHEMA` uses. So `spec.ts` hands them in: `hookAndActionValidator(HOOK_NAMES)` returns
  `hookAndActionErrors`, and `houseSpecJsonSchema(API_SPEC_JSON_SCHEMA, HOOK_NAMES)` builds the schema. The cost is that
  `house-schema.ts` exports the builder and `spec.ts` holds the `HOUSE_SPEC_JSON_SCHEMA` constant. The ticket said the
  constant lives in house-schema.ts and spec.ts re-exports it; every caller and test reads it from `spec.js`, as
  spec.md § Interfaces names it.
- **`uiOptionErrors` has two forms.** `ui-options.ts`'s `uiOptionErrors(raw)` keeps today's signature: `themes.test.ts`
  (through `kits`) and the acceptance tests call it with the `ui` value. A `HOUSE_VALIDATORS` entry takes the spec, so
  that entry is a one-line adapter that reads `spec.ui`, with its `name` set to `"uiOptionErrors"`
  (`Object.defineProperty`). `checkErrors` was never exported, so it takes the spec directly.
- The action-name pattern is `ACTION_NAME` in `validate-hooks.ts`. Its `.source` is the literal the message printed
  before, so the message bytes are the same.
- `themes.ts` re-exports `THEME_IDS` rather than keeping a second, derived array under the same name.
  `ui-options.test.ts` checks that the two are the same value and equal to `THEMES`' ids.
- `layering.test.ts` goes past the ticket's import check. It also loads each spec-side module first in a fresh `node`,
  so a module read too early would show up, and it checks that no module `spec.ts` imports requires `./spec`.

**Shortcuts taken**

- The house schema's field `values` limits (1 to 50) and `format` enum are literals in `house-schema.ts`, as in
  `specSchema()`. `validate-fields.ts` has the same limits inline in its messages. The ticket did not list them among
  the shared declarations. If they ever change, export them from `validate-fields.ts` as I did for the checks.

**For later tickets**

- After the test-only commit I changed one of my own new test files, `layering.test.ts`: the expected exports for
  `validate-hooks.js` and `house-schema.js` (builder rather than constant), plus the no-require-back check.
- Ticket 06's module map should list `src/http/ui-options.ts`, `validate-fields.ts`, `validate-hooks.ts`,
  `validate-checks.ts` and `house-schema.ts`, and say that `src/web/kits.ts` and `themes.ts` re-export the UI options
  from the spec side.
- The open question about `trial/phase4/run-seeded.mjs` can now use `require(dist/http/spec.js).HOUSE_SPEC_JSON_SCHEMA`
  directly: it is that function's output plus `ui`.
