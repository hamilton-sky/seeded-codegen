# Show the seeded model its types, import HttpError in stubs, and add spec checks

Type: task
Status: open
Blocked by: 02
Test first: yes
Level: 3
Acceptance: npm run build --silent && node --test plans/trial-run-2/acceptance/story_3_the_seeded_model_sees_the_types_its_custom_files_use.test.mjs plans/trial-run-2/acceptance/story_4_self_checks_in_the_spec.test.mjs
Touches: src/backend/render-custom.ts, src/backend/render-custom.test.ts, trial/phase4/run-seeded.mjs, src/phase4-seeded.test.ts, src/phase4-driver.test.ts, src/http/spec.ts, src/http/spec.test.ts, src/backend/build.ts, src/backend/build.test.ts, src/web/render.ts, src/web/render-stepper.ts, src/web/stepper-site.test.ts, src/fixtures/checks.spec.json, src/fixtures/checks-bad.spec.json

This ticket builds spec.md § Story 3 (run 1's fix 4, and run-seeded's open minors) and § Story 4 (spec
`checks`). Level 3: a spec is model output, and a check's `name` becomes a file path in the app.

**Fix 4.**

- `src/backend/render-custom.ts` `renderStub()`: emit `import { HttpError } from "./http.ts";` whenever the stub has
  `beforeCreate`, `beforeUpdate`, `beforeDelete` or an action (each says to throw it). Update
  `render-custom.test.ts`'s "no action, no HttpError import" to cover only all-`after*` stubs, and add the
  positive case.
- `trial/phase4/run-seeded.mjs`:
  - `customPrompt()` and `gatePrompt()` show the app's generated `hooks.ts`, the `HttpError` export line
    of its `http.ts` (both under the app's src/server/), every app module the stubs import, and every `src/db/*-schema.ts`. Each
    is read from the app folder at run time, under a heading with its path.
  - Delete `httpErrorHint` and its prompt line.
  - Add a note to `reason` when a generation's stdout was cut (`stdoutCut` from `spawnGroup`): stub paths
    may be missing.

**Checks.**

- `src/http/spec.ts`:
  - Add `Check`, `CheckStep` and `ApiSpec.checks?`, as spec.md § Interfaces shows, placed after
    `export type FieldType` and before `const fieldSchema`, so `specTypes()` shows them to the model.
  - `validateHouseSpec` checks them by the rules there.
  - `API_SPEC_JSON_SCHEMA` does not change (`src/render-golden.test.ts`).
- How the checks reach the stepper site (spec.md § Decisions, "How checks reach the site"):
  `renderWeb(model, name, checks = [])` in `src/web/render.ts` passes a new optional third argument on to
  `renderStepperSite(model, name, checks = [])` in `src/web/render-stepper.ts`, which writes each check to
  `stepper-site/stepper/sites/<ui>/workflows/<ui>_check_<name>.json`. `buildApiModel` and `ApiModel`
  (`src/http/generate.ts`) do not change, so the judge's and the driver's `renderWeb(model, name)` calls
  never write a check. A spec without checks renders exactly as before.
  - `src/backend/build.ts` `render()` passes `spec.checks` to `renderWeb`.
  - `src/web/stepper-site.test.ts` covers the written file and its absence without checks.
- `src/backend/build.ts`, after `uiSpecErrors` and before `planRegen`:
  - With `checks` and no `--ui`, exit 2.
  - With `--ui`, render the site and the check workflows into a `mkdtemp` folder and call
    `validateWorkflows` (the new `src/web/stepper-tools.ts`, ticket 02) with that site. Each problem is one
    `- checks[<i>] "<name>": ...` line, and the build exits 2 with nothing written. `StepperUnavailable`
    exits 3, `GATE FAILED (stepper validate): <reason>`.
  - Tests in `build.test.ts` use a fake `STEPPER_DIR` and `STEPPER_PYTHON`.
- `trial/phase4/run-seeded.mjs`:
  - `specSchema()` adds `checks` to its copy.
  - `GENERATOR_ENV` adds `STEPPER_DIR` and `STEPPER_PYTHON`.
  - Before the first call, it reads the book chapters of spec.md § Story 4 with `readBook()`, for a site
    rendered from `src/fixtures/hooks.spec.json` under the target's name. Only the generic blocks' docs
    are shown, never a reference spec. A failure is a usage refusal (exit 2) before any call.
  - `specPrompt()` adds a short "Self-checks (optional)" section and the chapters, and says the checks
    are the app's own and never judge it.
- Fixtures (new): `src/fixtures/checks.spec.json`, the todos example spec plus one valid check (create a
  todo in the UI with `todo_create` and `store_id_as`, then `http_request` and `http_assert_status` it);
  and the new `src/fixtures/checks-bad.spec.json`, the same with `store_ide_as`.
- Every new unit test uses a fake checkout and a fake Python. CI's unit job has no stepper.
- Tests in `src/phase4-seeded.test.ts` (fake CLI and fake generator, as now):
  - the custom prompt holds `hooks.ts` and the schemas;
  - the spec prompt holds the book chapters and `Check`;
  - a validator line about a check goes back to the model under the shared retry budget;
  - an unreadable book exits 2 with no call made.
- `src/phase4-driver.test.ts` runs the real `run-seeded.mjs` (`RUNNER.seeded` in the driver) with an empty
  fake `STEPPER_DIR` and the screenshot fake `fakePython()`, which crashes on `stepper/main.py book
  <chapter>`. Once the runner reads the book first, every seeded cell there would refuse. Make
  `fakePython()` answer `book <chapter>` with a line of text (and keep its screenshot behaviour), so the
  driver tests pass as before. Change nothing else in that file: ticket 05 rewrites it after this one.

## Not in this ticket

- Using checks to judge or score: out of scope (the judge never reads an app's `stepper-site/`).
- The driver validating the judge workflows, and the rest of `src/phase4-driver.test.ts`: ticket 05.
- New spec features for the new targets: out of scope (spec.md § Decisions).

## Done when

- The unit tests pass. This includes `render-golden.test.js` unchanged, the new render-custom, spec,
  build, stepper-site and seeded cases, and the driver tests with the seeded runner reading the book.
- `node dist/backend/build.js src/fixtures/checks-bad.spec.json out/check-03-bad --ui todo`, on the new
  stepper main, prints a `- checks[0]` line with `unknown_param`, exits 2, and writes nothing.
- `node dist/backend/build.js src/fixtures/checks.spec.json out/check-03 --ui todo` builds. The app
  holds `stepper-site/stepper/sites/todo/workflows/todo_check_<name>.json`.

```check
# The conductor runs this block before review.
$ npm run build --silent && node --test "dist/**/*.test.js"
prints # fail 0
$ npm run build --silent && node --test dist/backend/render-custom.test.js dist/http/spec.test.js dist/backend/build.test.js dist/web/stepper-site.test.js dist/phase4-seeded.test.js dist/phase4-driver.test.js dist/render-golden.test.js
prints # fail 0
$ npm run build --silent && node dist/backend/build.js src/fixtures/checks-bad.spec.json out/check-03-bad --ui todo
exit 2
prints unknown_param
needs the stepper checkout on main 491814f or later and /home/claude/.stepper-venv
$ npm run build --silent && node dist/backend/build.js src/fixtures/checks.spec.json out/check-03 --ui todo --force && ls out/check-03/stepper-site/stepper/sites/todo/workflows
prints todo_check_
needs the network, the stepper checkout on main 491814f or later and /home/claude/.stepper-venv
```

## Reference

- spec.md § Story 3, § Story 4, § Interfaces (the spec's `checks`, the new `src/web/stepper-tools.ts`), §
  Decisions (when checks are validated; what the custom-file prompt shows)
- `trial/REPORT-phase4.md` (read-only) § Out-of-coverage handling, last paragraph
- `plans/trial-all-targets/followups.md` § 03 items 2 and 3
- `backend-runtime/optional/hooks.ts` (read-only)

## Answer
