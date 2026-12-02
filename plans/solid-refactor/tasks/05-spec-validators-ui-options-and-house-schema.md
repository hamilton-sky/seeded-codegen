# Make the house validators a list, move the UI options to the spec side, and add the house-stack JSON Schema

Type: task
Status: open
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
