# Add the backend target registry, check capabilities before rendering, and split build.ts into a pipeline

Type: task
Status: resolved
Blocked by: 01
Test first: yes
Level: 3
Builder: backend
Acceptance: npm run build --silent && node --test plans/solid-refactor/acceptance/story_2_each_backend_declares_what_it_renders_checked_before_rendering.test.mjs plans/solid-refactor/acceptance/story_3_a_new_backend_is_one_folder_plus_one_registry_line.test.mjs plans/solid-refactor/acceptance/story_4_the_build_is_a_pipeline_of_testable_steps_behind_a_thin_cli.test.mjs
Touches: src/model/features.ts, src/model/features.test.ts, src/backend/target.ts, src/backend/targets.ts, src/backend/targets.test.ts, src/backend/typescript-target.ts, src/backend/python/target.ts, src/backend/pipeline.ts, src/backend/pipeline.test.ts, src/backend/build.ts, src/backend/layout.ts, src/backend/regen.ts, src/backend/check-layout.ts, src/backend/python/render.ts

The review's P0-1, P1-1 and P1-2 together, as it suggests ("the target interface is what the split pipeline
calls"). Level 3: this rewrites the path that decides what is written over an existing app and what counts as the
person's code (`regen.ts`, `layout.ts`), and every exit code. spec.md § Stories 2, 3 and 4 say what a caller sees.

**Capabilities (P0-1).** `src/model/features.ts` (new): `SpecFeature`, `SPEC_FEATURES` and `specFeatures(model, { ui })`,
the one place the features a spec uses are derived (spec.md § Story 2). On every shipped spec it agrees with
`businessFeatures(spec)` for the business rules (a test checks this over `targets/*/spec.json`, `examples/**` and
`src/fixtures/*.spec.json`). `businessFeatures` stays as it is (tests call it). The check is `capabilityErrors(model,
target, { ui }, targets)` in `src/backend/target.ts` (new, below; spec.md § Story 2 has its signature). It runs in
`validate`, after `uiSpecErrors` and before rendering, which is where Python's refusal happens today (thrown from
`renderPythonBackend` inside the same `try`). The refusal is one `- ` line, generic over targets and byte-identical
for Python: `The <label> backend does not render <features> yet (it renders <its supported business rules>): build
this spec with --backend <the first registered target that renders them all>, or take that/those out of the spec.`
`renderPythonBackend` keeps throwing that same message for an unsupported model (its tests call it directly), through
the shared check rather than its own; `PYTHON_FEATURES` stays exported with today's five values.

**Targets (P1-1).** `src/backend/target.ts` (new): `BackendTarget`, `GateContext`, `Step`, `GateRunner` and `capabilityErrors`, with
the fields and signatures of spec.md § Interfaces and Stories 2 to 4 (the review's shape was the guide; tests use
those names). `src/backend/typescript-target.ts` (new) and `src/backend/python/target.ts`: one object each, wrapping what
`build.ts` does today per backend: `render` (TypeScript: `renderBackend` with `renderWeb` merged over it for `--ui`;
Python: `renderPythonBackend(model, { ui, checks, uiOptions })`), `stubs` (`renderCustomStubs` /
`renderPythonCustomStubs`), `isCustomFile` (`.custom.ts` / `_custom.py`), `customPattern` (`*.custom.ts` / `*_custom.py`), `sourceExtensions`
(`.ts` / `.py`, for the stray message), `customDirs` (`src/server` / `server`), `ignored` (TypeScript: `dirs`
`node_modules`, `dist`, `drizzle`, `.git`; `files` `package-lock.json`; `suffixes` `.tsbuildinfo`. Python: `dirs`
`.venv`, `.mypy_cache`, `.ruff_cache`, `.pytest_cache`; `paths` `migrations/versions`; `anyDepthDirs` `__pycache__`;
`suffixes` `.pyc`), `supports`, `gate`
(today's steps, names, commands, env and order: TypeScript's custom-exports check, npm install, drizzle-kit, tsc,
tsc (web), vite build, generated tests; Python's venv, pip, Alembic, ruff, mypy with the orphan excludes, the web
steps, pytest) and the `ok:` line. `src/backend/targets.ts` (new): `TARGETS = [TYPESCRIPT_TARGET, PYTHON_TARGET]`, `targetById`,
`DEFAULT_TARGET`: adding a backend is one line here. `webHost` is declared on the interface, optional; ticket 04
fills it.

`layout.ts` (`listAppFiles`, `checkLayout`, `describe`) and `regen.ts` (`planRegen`, `applyRegen`) take the
targets as a trailing optional parameter defaulting to `TARGETS` (spec.md § Story 3 has the signatures) and use the
union of their rules instead of the hard-coded `IGNORED_DIRS`, `IGNORED_PATHS`, `IGNORED_FILES`, the `__pycache__` /
`.pyc` / `.tsbuildinfo` checks, both `isCustom`s and `customFilesOnDisk`'s two folders. `describe`'s stray message
keeps today's exact text. Keep the CommonJS import graph acyclic: `layout.ts` is loaded by `check-layout.ts` alone
(load each new module by itself in its test).

**Pipeline (P1-2).** `src/backend/pipeline.ts` (new) exports the steps of spec.md § Story 4; `build.ts` becomes a thin CLI
that runs them in order, prints each result's lines to the stream it names, and exits with its code; it keeps
running on import (it is `dist/backend/build.js`, the entry point `trial/` and CI call). The steps keep today's order
exactly, since it decides which error a spec gets first:

1. `parseArgs(argv, targets = TARGETS)`: `<spec> <out>`, then `--ui <name>`, `--backend <a registered id>`, `--force`
   at most once each; anything else is exit 1 with the usage line, its `--backend` choices joined from the registry
   (`typescript|python` today), on stderr.
2. `checkUiName` (`uiNameErrors`), exit 2; then `loadSpec` (not JSON: exit 2).
3. `validate`: `specShapeErrors`, else `validateHouseSpec` (exit 2); `buildApiModel`; `uiSpecErrors` when `--ui`;
   `capabilityErrors`; a thrown error anywhere here or in render/stubs is one `- <message>` line, exit 2.
4. `render` (target render and stubs), then the determinism check (render again; differing output still throws
   `rendering is not deterministic`, as today).
5. `vendorTarball`: the kit tarball when `--ui` and the kit ships one (exit 2); then `validateChecks`: `checks`
   without `--ui` (exit 2), then the stepper (problems exit 2; the stepper failing exit 3 `GATE FAILED (stepper validate)`),
   with the stepper's `validateWorkflows` injectable for tests.
6. `plan` (refused: exit 4), `apply` (stopped halfway: exit 4), then the `wrote stub:` and `note:` lines.
7. `gate(model, notes, args, run)` through `args.target.gate`, with the `GateRunner` it is given (the CLI passes one that spawns; a test passes a recorder):
   a failing step is exit 3 with today's `GATE FAILED (<step>):` text on stderr; success prints the target's `ok:`
   line. The Python gate's scratch Alembic folder is removed in a `finally`, not on process exit.

**Tests first** (they fail before the code): `src/backend/pipeline.test.ts` (new) imports `pipeline.ts` and never
`child_process`: each step's success and each failure's exit code and lines (usage, `--ui` name, not JSON, shape,
house, capability with the exact Python line for `examples/business/helpdesk.spec.json`, checks without `--ui`,
stepper problems and stepper failure through a stand-in `validateWorkflows`, regen refused, a recorded TypeScript and
Python gate in today's step order). `src/backend/targets.test.ts` (new): the registry ids, `DEFAULT_TARGET`, and a stand-in
third target in a test registry that `parseArgs` accepts and lists in the usage line, whose custom files
`checkLayout` treats as custom and regen never overwrites (a note when no longer asked for), and whose tool-output
folder `listAppFiles` skips. `src/model/features.test.ts` (new): `specFeatures` over the shipped specs.

## Not in this ticket

- The `WebHost` and `renderUi`: ticket 04 (here the TypeScript target still merges `renderWeb` for `--ui`, and Python
  still renders its UI inside `renderPythonBackend`).
- Validators as a list and the house JSON Schema: the spec-side ticket (validators and schema), which runs beside
  this one.
- `edit.ts` reusing the pipeline's `validate` (it has no backend to check capabilities against): not in this
  feature.

## Done when

- The commands.md Test command prints `# fail 0` with no existing test file changed (`build.test.ts`, which spawns
  the CLI, `layout.test.ts` and `regen.test.ts` included).
- `npm run build --silent && node trial/compare-generated.mjs` prints `cases identical` and exits 0.
- The new tests pass and spawn nothing: `node --test dist/backend/pipeline.test.js dist/backend/targets.test.js dist/model/features.test.js` prints `# fail 0`, and `src/backend/pipeline.test.ts` does not import `child_process`.
- The registry drives the CLI: `node -e` printing `TARGETS`' ids prints `typescript,python`, and `build.ts` and
  `pipeline.ts` name no backend (reviewer reads them: no `python` or `typescript` branch, no backend renderer import).
- Regeneration still keeps hand-written code on both backends: `npm run accept:regen` and
  `npm run accept:regen:python` print `accept:regen: ok`.

```check
# The conductor runs this block before review.
$ npm run build --silent && node --test "dist/**/*.test.js"
prints # fail 0
$ npm run build --silent && node trial/compare-generated.mjs
exit 0
prints cases identical
$ npm run build --silent && node --test dist/backend/pipeline.test.js dist/backend/targets.test.js dist/model/features.test.js
prints # fail 0
$ sh -c 'grep -q "child_process" src/backend/pipeline.test.ts && echo spawns || echo spawns-nothing'
prints spawns-nothing
$ node -e "console.log(require('./dist/backend/targets.js').TARGETS.map((t) => t.id).join(','))"
prints typescript,python
$ npm run accept:regen --silent
prints accept:regen: ok
needs the network (npm install)
$ npm run accept:regen:python --silent
prints accept:regen: ok
needs the network (pip install, npm install) and python3.13
```

## Reference

- spec.md § Stories 2, 3, 4, § Edge cases, § Decisions, § Interfaces
- docs/architecture-review.md § P0-1, P1-1, P1-2 (read-only)
- src/backend/build.ts (today's order and every message), src/backend/build.test.ts, src/backend/layout.test.ts,
  src/backend/regen.test.ts, src/backend/python/render.test.ts (read-only: they must pass unchanged)
- src/web/stepper-tools.ts `validateWorkflows` (what `validateChecks` calls)

## Answer

Work started at `37dea7810232e8d63e566a93aaf00518d6573065`. Test-only commit: `f0c4834` (`npm run build` failed there
with `Cannot find module './targets'`, `'./pipeline'`, `'./target'`, `'../model/features'` and the extra `targets`
arguments to `listAppFiles`/`checkLayout`/`describe`/`planRegen`/`applyRegen`).

**Built**

- `src/model/features.ts` (new): `SpecFeature`, `SPEC_FEATURES` (13), `BUSINESS_FEATURES` (the 10 names
  `businessFeatures` can give), `specFeatures(model, { ui })` (sorted; a business key counts when present, empty
  `jobs`/`webhooks` do not, `hooks`/`actions` when their list is non-empty, `ui` when asked).
- `src/backend/target.ts` (new): `Step`, `Failure`, `GateRunner`, `GateContext`, `RenderOptions`, `IgnoredOutput`,
  `BackendTarget` (`webHost?: unknown`, for ticket 04), `capabilityErrors`, and the gate helpers `gateFailure` and
  `gateStep` (today's `GATE FAILED (<step>):\n<why><stdout><stderr>` text) both targets use.
- `src/backend/typescript-target.ts` (new): `TYPESCRIPT_TARGET` (renderBackend + renderWeb for `--ui`, custom-exports
  check then today's six gate steps).
- `src/backend/python/target.ts` (new): `PYTHON_TARGET` (renderPythonBackend, today's Python gate; the version probe
  and `alembic check` go through the runner as step `python venv` / `alembic`; the scratch Alembic folder is removed
  in a `finally`).
- `src/backend/targets.ts` (new): `TARGETS`, `TYPESCRIPT_TARGET`, `PYTHON_TARGET`, `DEFAULT_TARGET`, `targetById`.
- `src/backend/pipeline.ts` (new): `parseArgs`, `usageLine`, `checkUiName`, `loadSpec`, `validate`, `render`,
  `vendorTarball`, `validateChecks`, `plan`, `apply`, `gate`; types `BuildArgs`, `ValidateWorkflows`, `Planned`;
  re-exports `Step`, `GateRunner`.
- `src/backend/build.ts`: now the thin CLI (runs the steps in order, prints each failure's stdout then stderr lines,
  exits with its code; passes a `spawnSync` runner to `gate`; a throw such as `rendering is not deterministic` is
  printed with its stack and exits 1, as an uncaught throw did).
- `src/backend/layout.ts`, `src/backend/regen.ts`: trailing `targets = TARGETS` on `listAppFiles`, `checkLayout`,
  `describe`, `planRegen`, `applyRegen`; the hard-coded ignore sets, `isCustom`s and `customFilesOnDisk`'s two
  folders replaced by the union of the targets' rules (notes: each target's `customDirs` x its own `isCustomFile`).
- `src/backend/check-layout.ts`: `problems.map((p) => describe(p))` (passing `describe` straight to `map` would now
  hand it the index as `targets`).
- `src/backend/python/render.ts`: `PYTHON_CAPABILITIES` (`id`, `label`, `supports`) declared here, spread into
  `PYTHON_TARGET`; `renderPythonBackend` throws `capabilityErrors(...)`'s message; `unsupportedFeatures` kept
  (exported) on `specFeatures`; `PYTHON_FEATURES` unchanged.
- Tests (new): `src/backend/pipeline.test.ts` (25 tests), `src/backend/targets.test.ts` (8, including an acyclic
  `require` graph walk from `build.js`, `check-layout.js` and the new modules), `src/model/features.test.ts` (5).

**Proof**

- Test command `# fail 0`, no existing test changed: left to the conductor's gate. The tests of every module changed
  ran here after the last edit: `node --test "dist/backend/**/*.test.js" "dist/model/**/*.test.js"
  dist/accept-backend.test.js dist/render-golden.test.js` -> `# tests 402`, `# pass 402`, `# fail 0` (build.test,
  layout.test, regen.test, python/render.test included). `git diff --stat 37dea78 -- '*.test.ts'` lists only the three
  new test files.
- `npm run build --silent && node trial/compare-generated.mjs` -> exit 0, `compare: 103 of 103 cases identical
  (187 trees)`.
- `node --test dist/backend/pipeline.test.js dist/backend/targets.test.js dist/model/features.test.js` -> `# tests 37`,
  `# pass 37`, `# fail 0`; the grep check prints `spawns-nothing`.
- `node -e "...TARGETS.map((t) => t.id).join(',')"` -> `typescript,python`. `grep -n -i "python\|typescript"
  src/backend/build.ts src/backend/pipeline.ts` -> nothing; neither imports a renderer (only `./pipeline`, resp.
  `./regen`, `./target`, `./targets` and the http/model/web modules).
- `npm run accept:regen --silent` -> `accept:regen: ok — custom edit kept, 8 generated files changed, ...`;
  `npm run accept:regen:python --silent` -> `accept:regen: ok — custom edit kept, 10 generated files changed, ...`.
- Acceptance (the ticket's line, stories 2, 3 and 4): `# tests 23`, `# pass 23`, `# fail 0`.

**Decisions**

- Python's capability declaration (`PYTHON_CAPABILITIES`) lives in `python/render.ts`, and `renderPythonBackend` checks
  against `[TYPESCRIPT_TARGET, PYTHON_CAPABILITIES]`: `render.ts` cannot import `python/target.ts` or `targets.ts`
  (both import it), so this keeps the CommonJS graph acyclic. `capabilityErrors` takes `Pick<BackendTarget, "label" |
  "supports">` and `Pick<BackendTarget, "id" | "supports">[]`, which every `BackendTarget` satisfies.
- The refusal's "it renders" list is the target's supported business rules (`BUSINESS_FEATURES`), so Python's line
  is byte-identical. The way out is the first target in `targets` supporting every feature the spec uses; with none,
  the line ends `take those out of the spec.`; a target with no business rules says `(it renders no business rules)`.
- A Step's GATE FAILED text is one stderr entry with embedded newlines (what today's one `console.error` printed);
  refusal and validation lines are one entry each. Printed, both give today's bytes.
- `render` renders twice with the same model (today it rebuilt the model for each render); the comparison found no
  difference.
- A stray's pattern: the first target whose `sourceExtensions` the path ends with, else the first target;
  `describe` with an empty registry throws rather than print `undefined`.
- The test files got two fixes after the test-only commit (an `args.slice` offset in the Alembic test, `existsSync`
  for `targets/README.md`) and one shared scratch folder (11 exit listeners tripped a MaxListeners warning).

**Shortcuts taken**

- `renderPythonBackend`'s own refusal names its way out from `[TYPESCRIPT_TARGET, PYTHON]`, not the registry: it only
  matters to a caller that skips `validate`, and stays right while TypeScript renders every feature. A registry with a
  target ahead of TypeScript that renders less would make it name another backend than `validate` does; passing the
  registry into `renderPythonBackend` would fix it.
- `BackendTarget.webHost` is typed `unknown` until ticket 04 adds `WebHost`.

**For later tickets**

- 04: `supports` includes `ui` on both targets now, without a `webHost`; when 04 adds the hosts, keep `ui` in both and
  narrow `webHost?: unknown` in `src/backend/target.ts` to `WebHost`. The TypeScript target's `render` merges
  `renderWeb` and Python's UI comes from `renderPythonBackend`; that is the code 04 replaces.
- 06 / docs: `layout.ts` and `regen.ts` now load the registry (and with it every renderer) at import; `check-layout`
  still loads only through `layout.ts`.
