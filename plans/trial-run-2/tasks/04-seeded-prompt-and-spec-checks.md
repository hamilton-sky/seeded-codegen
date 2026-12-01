# Show the seeded model its types, import HttpError in stubs, and add spec checks

Type: task
Status: resolved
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

Work started at 837c2a7d89667720cdb2f354e07a893a969b087b. Test-only commit: fdccb20 (`test(trial-run-2): 04 failing test`,
the six test files only).

**Built**

- `src/backend/render-custom.ts`: `renderStub()` imports `HttpError` when the stub has an action or any `before*` hook;
  an `after*`-only stub leaves it out. `render-custom.test.ts`: "no HttpError import" now covers only after*-only
  stubs, plus the positive case for each before* hook (alone and mixed).
- `src/http/spec.ts`: `Check`, `CheckStep` and `ApiSpec.checks?`, placed just before `export type ApiSpec` (between
  `export type FieldType` and `const fieldSchema`, so `specTypes()` shows them). `validateHouseSpec` adds
  `checkErrors()`: an array; each check an object; `name` matching `^[a-z][a-z0-9_]{0,40}$` (message exactly
  `checks[<i>]: name must match ^[a-z][a-z0-9_]{0,40}$`) and unique; `description` a non-empty string; 1 to 50 steps;
  each step an object with string `action` and `description`, an object `extra` when present, and no other key. Any
  shape is a message, never a crash. `API_SPEC_JSON_SCHEMA` is untouched.
- `src/web/render-stepper.ts` / `src/web/render.ts`: `renderStepperSite(model, name, checks = [])` and
  `renderWeb(model, name, checks = [])`; each check is written to `stepper-site/stepper/sites/<ui>/workflows/<ui>_check_<name>.json`
  as `{ name: "<ui> — check: <name>", description, steps }` (2-space JSON, one newline). `ApiModel` unchanged.
- `src/backend/build.ts`: `render()` passes `spec.checks`. After the tarball check and before `planRegen`: checks with no
  `--ui` exit 2 (`- checks: ... build with --ui <name>, or leave checks out.`); with `--ui`, the rendered `stepper-site/`
  is written to a `mkdtemp` folder (removed in `finally`) and `validateWorkflows` checks every check's workflow in one
  call. Each problem prints `- checks[<i>] "<name>": <path> <code>: <message>[; fix: <fix>][; see book <see>]` and the
  build exits 2 with nothing written; any error from the validator exits 3 with `GATE FAILED (stepper validate): <reason>`.
  The write-and-gate tail moved, unchanged but indented, into `writeAndGate()`, which runs after the (async) validation.
- `trial/phase4/run-seeded.mjs`: `customPrompt()`/`gatePrompt()` show `appContext(app, stubs)`, read from the app each
  time: `src/server/hooks.ts`, `src/server/http.ts`'s `export class HttpError` line, every other app module a stub imports
  (resolved from the stub's folder, inside app/), then every `src/db/*-schema.ts` not shown yet, each under `### <path>`.
  `httpErrorHint` and its line are gone. A generation whose stdout was cut adds a `reason` note naming its
  `build.<n>.log` ("stub paths printed before the cut may be missing"). `specSchema()` adds `checks`; `GENERATOR_ENV` adds
  `STEPPER_DIR` and `STEPPER_PYTHON`. Before the cell folder is touched and before any call, `readBookChapters()` renders
  `src/fixtures/hooks.spec.json` under the target's name, `readBook()`s `rules`, `site/<target>`, `block/http_request`,
  `block/http_assert_status`, `block/http_assert_json`, `block/http_store`, and refuses (exit 2) on any failure.
  `specPrompt()` adds "Self-checks (optional)" (the checks are the app's own and never used to judge or score it) and
  the chapters, each under `### book <chapter>`.
- `src/fixtures/checks.spec.json` (todos + check `smoke`: `todo_create` with `store_id_as`, `http_request`,
  `http_assert_status`) and `src/fixtures/checks-bad.spec.json` (the same with `store_ide_as`), both new.
- Tests: `src/http/spec.test.ts` (8 new), `src/web/stepper-site.test.ts` (3 new), `src/backend/build.test.ts` (6 new,
  fake checkout and a fake Python answering `validate --json`), `src/phase4-seeded.test.ts` (every run now gets a fake
  checkout and a Python answering `book`; the old HttpError-hint test replaced; 5 new cases plus schema and env asserts),
  `src/phase4-driver.test.ts` (`fakePython()` answers `stepper/main.py book <chapter>`; see Decisions for one more line).

**Proof** (all run after the last code edit)

- Unit tests: `npm run build --silent && node --test dist/backend/render-custom.test.js dist/http/spec.test.js
  dist/backend/build.test.js dist/web/stepper-site.test.js dist/phase4-seeded.test.js dist/phase4-driver.test.js
  dist/render-golden.test.js` -> `# tests 176, # pass 176, # fail 0` (render-golden unchanged, driver 25/25 with the seeded
  runner reading the book). At fdccb20 the build failed on the missing `Check` export and the third `renderWeb`
  argument, and the emitted tests failed only the new cases: render-custom/spec/stepper-site 9 of 92, build 5 of 23,
  seeded 6 of 24 (the check-line retry case passed already: it holds an existing mechanism). The whole Test command:
  left to the conductor's gate.
- `node dist/backend/build.js src/fixtures/checks-bad.spec.json out/check-03-bad --ui todo` on stepper 44b0d51 ->
  `- checks[0] "smoke": steps[0].extra.store_ide_as unknown_param: todo_create has no param 'store_ide_as' — did you mean
  'store_id_as'?; fix: use 'store_id_as'; see book block/todo_create`, exit 2, `out/check-03-bad` absent.
- `node dist/backend/build.js src/fixtures/checks.spec.json out/check-03 --ui todo --force` -> `ok: 1 resources, UI "todo"
  built, strict tsc clean (server and web), generated tests passed`, exit 0; `ls .../workflows` -> `todo_check_smoke.json`,
  `todo_smoke.json`.
- Extra: the ticket's Acceptance (stories 3 and 4, real stepper, real generation) -> `# tests 23, # pass 23, # fail 0`.
  Afterwards the stepper checkout is still 44b0d51 with only its old `?? stepper/sites/db/`, and no `build-checks-*`,
  `run-seeded-book-*` or `stepper-tools-*` folder is left in the tmpdir.

**Decisions**

- One line per problem: the stepper reports a misspelled required param twice (`unknown_param` for `expectd` and
  `missing_param` for `expected`). `build.ts` drops a `missing_param` whose path is the `did_you_mean` of an
  `unknown_param` in the same step, so the model gets one line per mistake (story 4's acceptance counts them). Warnings are
  not printed and do not refuse.
- Every error from `validateWorkflows` (not only `StepperUnavailable`) is exit 3 `GATE FAILED (stepper validate)`: the
  others (a site file colliding with the checkout) also mean the check could not be validated, not that it is wrong.
- `checks: []` counts as no checks: no `--ui` needed, no stepper call.
- The book is read before the cell folder is (re)created, so a refusal leaves PHASE4_RUNS as it was. It is read with
  the compiled modules in `dist/`, like `specSchema()`.
- The custom-file context excludes `src/db/schema.ts` (the index, not a resource's schema) and modules no stub imports;
  `http.ts` shows only its `export class HttpError` line, as the spec says.
- `src/phase4-driver.test.ts`: besides `fakePython()`, its fake checkout now also gets an empty
  `stepper/domains/http/register.py`. The ticket assumed an empty fake `STEPPER_DIR` would do, but `readBook()` refuses
  a checkout without that file before Python runs (`checkCheckout`, ticket 02), so every seeded cell there would have
  refused (shown: `STEPPER_DIR=<dir with only stepper/domains/http/> node trial/phase4/run-seeded.mjs todo haiku` -> exit 2).
  One line, in a file this ticket touches; nothing else in that file changed.
- The ticket was claimed after the test edits had begun (the Status line was set before any production code).

**Shortcuts taken**

- `appContext` finds a stub's imports with a regex over `import ... from "./x"` lines. It misses dynamic `import()` and
  `require`, which the generated stubs never use; worth a parser only if stubs start doing that.
- Each seeded run copies the stepper checkout once to read six chapters (a few seconds); worth caching only if the
  runner is ever run many times a minute.

**For later tickets**

- 05: `src/phase4-driver.test.ts`'s fake checkout and `fakePython()` must keep answering `stepper/main.py book <chapter>`
  (and keep `stepper/domains/http/register.py`) for every seeded cell, or the seeded runner exits 2 before any call.
- 09: a seeded cell now needs a working stepper (`STEPPER_DIR`/`STEPPER_PYTHON`) even before its first call; the
  seeded prompt is about 36 kB for blog with the book chapters (the report's input-token risk in spec.md § Risks).
- Any caller of `renderWeb(model, name)` without a third argument (judge, driver, `trial/stepper.mjs`) never writes a
  check, by construction.

