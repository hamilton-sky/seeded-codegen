# Add the backend target registry, check capabilities before rendering, and split build.ts into a pipeline

Type: task
Status: open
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
