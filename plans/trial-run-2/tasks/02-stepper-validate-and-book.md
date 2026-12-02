# Validate and read the book through the stepper's own CLI, and refuse an invalid workflow in `run`

Type: task
Status: resolved
Blocked by: 01
Test first: yes
Level: 3
Acceptance: npm run build --silent && node --test plans/trial-run-2/acceptance/story_2_workflows_run_and_validate_on_the_new_stepper_main.test.mjs
Touches: src/web/stepper-tools.ts, src/web/stepper-tools.test.ts, trial/stepper.mjs, src/stepper-mjs.test.ts, src/fixtures/bad-param.workflow.json

This ticket builds the second half of spec.md § Story 2 and completes it: validate and book with the
stepper's own CLI, and `run` refusing a workflow that does not validate. It uses the layout and the
typed site params of ticket 01. Level 3: it copies another checkout, installs into it and removes it.

1. **`src/web/stepper-tools.ts`** (new): `validateWorkflows` and `readBook`, as spec.md § Interfaces
   describes.
   - Each works in a fresh `mkdtemp` copy of `STEPPER_DIR` (without `.git`, `__pycache__` and
     `stepper/reports`) with the site's `poms/` and `stepper/` copied in, and removes the copy in every
     case.
   - Each runs `STEPPER_PYTHON stepper/main.py validate --json <abs paths>` or `book <chapter>` there.
     `validate --json` prints a single report for one path and a map keyed by path for several; handle
     both.
   - A run that could not start, or output that is not JSON, throws `StepperUnavailable`, naming the
     command and its last output lines.
   - `src/web/stepper-tools.test.ts` (new), with a fake Python and a fake checkout: valid and invalid
     reports; one path and several; non-JSON output; the temp copy gone afterwards, after a failure too.
2. **`trial/stepper.mjs`:**
   - Add the subcommands `validate` and `book` (`--site <dir>` or `--spec <spec.json> --name <name>`).
     `--spec` renders the site with the compiled `buildApiModel`/`renderWeb`, as `renderReference()` in
     `trial/phase4/judge.mjs` does. Output and exit codes are in spec.md § Interfaces.
   - `run` validates every workflow in the target after `install()` and before the first `startApp()`,
     and refuses as § Interfaces says, removing what it installed.
   - `judge()`'s failure line names `step <i> of <n> "<description>"`, with `<n>` from the workflow file.
   - Update the header comment, and say there that `check` fails `test_layout_pinned.py` on the new main
     and is unused.
   - `src/stepper-mjs.test.ts` gets cases with a fake Python (no real stepper) for: `validate`'s output
     and exits (0, 1, and 2 on non-JSON output); `run` refusing an invalid workflow before any app starts,
     with nothing left installed; `book` output; the new failure line.
3. **`src/fixtures/bad-param.workflow.json`** (new): one `hooks_create` step against the site of
   `src/fixtures/hooks.spec.json`, with `store_ide_as` where `store_id_as` belongs. It proves the real
   validator's `unknown_param` end to end.

## Not in this ticket

- Moving the checkout, the CI pin, the typed params and the `HTTP_DOMAIN` path: ticket 01.
- Using `validateWorkflows` and `readBook` for spec `checks` and the seeded prompt: ticket 04.
- The driver's `--validate`: ticket 05.

## Done when

- The unit tests pass, the new stepper-tools and stepper.mjs cases included.
- `node trial/stepper.mjs validate --spec targets/inventory/spec.json --name inventory` with the two
  inventory workflows prints `2 valid, 0 invalid` on the new main.
- `node trial/stepper.mjs validate --spec src/fixtures/hooks.spec.json --name hooks src/fixtures/bad-param.workflow.json`
  prints `unknown_param` and exits 1 on the new main.
- `node trial/stepper.mjs book --spec targets/inventory/spec.json --name inventory site/inventory` prints
  the site's chapter, which names `inventory_create`.

```check
# The conductor runs this block before review.
$ npm run build --silent && node --test "dist/**/*.test.js"
prints # fail 0
$ npm run build --silent && node trial/stepper.mjs validate --spec targets/inventory/spec.json --name inventory targets/inventory/workflows/inventory_archive.json targets/inventory/workflows/inventory_stock.json
prints 2 valid, 0 invalid
needs the stepper checkout on main 491814f or later and /home/claude/.stepper-venv
$ npm run build --silent && node trial/stepper.mjs validate --spec src/fixtures/hooks.spec.json --name hooks src/fixtures/bad-param.workflow.json
exit 1
prints unknown_param
needs the stepper checkout on main 491814f or later and /home/claude/.stepper-venv
$ npm run build --silent && node trial/stepper.mjs book --spec targets/inventory/spec.json --name inventory site/inventory
prints inventory_create
needs the stepper checkout on main 491814f or later and /home/claude/.stepper-venv
```

## Reference

- spec.md § Story 2, § Interfaces (`trial/stepper.mjs`, the new `src/web/stepper-tools.ts`), § Decisions
  (where validate and book run)
- map.md § Decisions so far (`validate --json`, `book`, the book's chapters)
- Stepper origin/main, read-only, in the stepper checkout: stepper/cli.py (`_validate_json`,
  `cmd_book`), stepper/book/__init__.py
- `trial/phase4/judge.mjs` `renderReference()` (read-only here)

## Answer

Work started at 6226143e93707a459823cec8544d6668fa55a904. Test-only commit: cac9590 (round 1 recovery; 7a390d8 did not count, see Review fixes).

**Built**

- `src/web/stepper-tools.ts` (new): `validateWorkflows({ siteDir?, workflows, stepperDir?, python? })` ->
  `{ reports: { path, ok, errors, warnings }[] }`, `readBook({ siteDir?, chapters, stepperDir?, python? })` ->
  `{ chapter, text }[]`, and the classes `StepperUnavailable` and `UnknownChapter`. Also exported for `run` and for
  ticket 04: `validateIn(dir, workflows, python)` (the same call and parser, in a folder as it is, no copy),
  `parseValidateJson(stdout, paths)`, `checkCheckout(dir)`, `HTTP_DOMAIN`, `DEFAULT_STEPPER_DIR`, `DEFAULT_PYTHON`.
  Each public call makes a `mkdtemp` copy of `STEPPER_DIR` under `os.tmpdir()` without `.git`, `__pycache__` and
  `stepper/reports`, copies the site's `poms/` and `stepper/` files in (refusing symlinks and any file the checkout
  already has), runs `python stepper/main.py validate --json <abs paths>` or `book <chapter>` (one call per chapter,
  same copy) and removes the copy in a `finally`. A process `exit` hook also kills a live child and removes a live copy,
  so a signal handler that calls `process.exit` (as `trial/stepper.mjs`'s do) leaves nothing behind.
- `trial/stepper.mjs`: new subcommands `validate` and `book` (`--site <dir>` or `--spec <f> --name <n>`, in any
  order; `--spec` checks the name with `uiNameErrors` and the spec with `validateApiSpec`, then renders `stepper-site/`
  with the compiled `buildApiModel`/`renderWeb` into its own temp folder, removed afterwards). `run` calls
  `refuseInvalid()` right after `install()` and before the first `startApp()`: any invalid workflow (or a validator
  that cannot run) is a UsageError, exit 2, with `tidy()` removing the install. `judge()` takes the file's step count
  and names `step <i> of <n> "<description>"`; "`<k> failed of <n> steps`" uses the file's count too. The compiled
  modules are loaded lazily (`compiled()`), so `install`/`remove`/`check` still need no build. Header comment updated,
  including that `check` fails `test_layout_pinned.py` on the new main and is unused.
- `src/fixtures/bad-param.workflow.json` (new): one `hooks_create` step with `store_ide_as`.
- `src/web/stepper-tools.test.ts` (new, 11 cases) and `src/stepper-mjs.test.ts` (7 new cases; the two existing
  fake Pythons now answer `validate --json` with "all valid" through a shared `VALIDATE_ALL_OK` snippet, since `run`
  now calls the validator first).

**Proof** (all run after the last edit)

- Unit tests: `npm run build --silent && node --test dist/web/stepper-tools.test.js dist/stepper-mjs.test.js` ->
  `# tests 31, # pass 31, # fail 0` (11 stepper-tools cases, 20 stepper.mjs cases of which 7 new). At the test-only
  commit 7a390d8 the build failed on the missing `./stepper-tools` module, and the emitted `dist/stepper-mjs.test.js`
  failed exactly the 7 new cases (unknown subcommand `validate`/`book` exit 2; run not refusing; the old verdict
  `1 failed of 2 steps; first: http_assert_status failed ...`), the 13 existing ones passing. The whole Test command:
  left to the conductor's gate. Re-run in round 1: the same 31/31/0 after the restore commit, and the red at cac9590
  below.
- `node trial/stepper.mjs validate --spec targets/inventory/spec.json --name inventory .../inventory_archive.json
  .../inventory_stock.json` on 44b0d51 -> `inventory_archive: valid`, `inventory_stock: valid`, `2 valid, 0 invalid`,
  exit 0.
- `node trial/stepper.mjs validate --spec src/fixtures/hooks.spec.json --name hooks src/fixtures/bad-param.workflow.json`
  -> `bad-param.workflow: invalid` / `  steps[0].extra.store_ide_as unknown_param: hooks_create has no param
  'store_ide_as' — did you mean 'store_id_as'?; fix: use 'store_id_as'; see block/hooks_create` / `0 valid, 1 invalid`,
  exit 1.
- `node trial/stepper.mjs book --spec targets/inventory/spec.json --name inventory site/inventory` -> `# Site: inventory`
  and the block tables; `grep -c inventory_create` -> 1, exit 0.
- Extra: `node --test plans/trial-run-2/acceptance/story_2_...test.mjs` (TMPDIR in the scratchpad) -> `# tests 18,
  # pass 18, # fail 0`, including validate/book refusing an old layout, run refusing an invalid workflow before any app
  with the install removed, and the `step 2 of 4` verdict against the real stepper. Afterwards: the stepper checkout
  still 44b0d51 with only its pre-existing `?? stepper/sites/db/`, no `out/stepper-installed.json`, the TMPDIR empty.
- Extra, `run` now validating first: `npm run accept:ui --silent` -> `accept:ui: 6 workflows passed, 0 failed,
  68 screenshots`, exit 0; the stepper checkout's status unchanged afterwards.

**Decisions**

- Exit codes in `trial/stepper.mjs validate`/`book`: every error from stepper-tools (StepperUnavailable,
  UnknownChapter, a site file colliding with the checkout, a missing workflow) becomes exit 2, because validate's 1
  means "some workflow is invalid".
- `run` refuses with exit 2 also when the validator itself cannot run (`refusing to run: could not validate the
  workflows on <STEPPER_DIR>: ...`): a run that cannot be checked first is not started. The first line is as the spec
  says; the lines after it list every invalid workflow with all its errors.
- `run` validates with `validateIn()` in its own install (the real checkout, or the sandbox with `--sandbox`), as the
  spec's Design says; the refusal line names `STEPPER_DIR` in both cases, as § Interfaces writes it.
- `validateIn` cross-checks the exit code against the reports (exit 1 exactly when some report is not ok) and accepts
  only 0 and 1; anything else, including a shape that is not `{ok, errors, warnings}`, is StepperUnavailable naming
  the command, the folder and the last 10 output lines. A path given twice is sent once (the stepper keys its map by
  path, and one unique path makes it print a single report) and its report is returned twice.
- `readBook` refuses a chapter that is empty or starts with `-` (argparse would read it as an option, `--help` exits
  0), and recognises an unknown chapter by the stepper's `error: no chapter ...` line on stderr with exit 1; the text is
  stdout with its trailing newlines cut, so `book` prints the chapters joined by one blank line.
- Validate prints an invalid workflow's warnings after its errors (as `  warning ...`), in addition to what § Interfaces
  lists; a valid workflow prints only warnings.
- An issue with an empty `path` (the stepper's `not_json`) prints as `  not_json: ...` rather than with a stray space.

**Shortcuts taken**

- Unknown-chapter detection matches the stepper's message text (`error: no chapter '...'`). If the stepper rewords it,
  an unknown chapter becomes StepperUnavailable (still exit 2, still naming the output), not UnknownChapter. Worth a
  structured signal only if the stepper grows a `book --json`.
- Each call copies the whole checkout (about 9.5 MB without `.git`). Fine for a handful of calls per build; worth a
  shared read-only copy only if ticket 04/05 start validating many times per second.

**Review fixes**

- Round 1, test first ("no commit between base and HEAD changes only test files"): agreed, and reproduced from the
  flow's own rule. `_candidates()` in `.feature-flow/feature_flow/verify/proof.py` counts a commit only when every path
  outside the plan folder matches `floorguard.DELETED_TEST`
  (`(^|/)(test_[^/]*\.py|[^/]*_test\.[a-z]+|[^/]*\.(test|spec)\.[a-z]+|tests?/|__tests__/)`). Applied to 7a390d8's
  paths: `src/stepper-mjs.test.ts` True, `src/web/stepper-tools.test.ts` True, `src/fixtures/bad-param.workflow.json`
  False, so 7a390d8 was not a test-only commit and no other commit was either. Recovered without rewriting history:
  - ff151d9 reverts 7a390d8 and f01ba08 outside the plan folder (the two test files, the fixture, `stepper-tools.ts`,
    `trial/stepper.mjs` back to base); `git diff --name-only 6226143 ff151d9` then lists only `plans/trial-run-2/`.
  - cac9590 `test(trial-run-2): 02 failing test` adds only `src/stepper-mjs.test.ts` and `src/web/stepper-tools.test.ts`
    (their f01ba08 versions); its diff from base is those two files plus the plan folder. The Test command there
    (`rm -rf dist` first) exits 2 at the build: `error TS2307: Cannot find module './stepper-tools'`, the module under
    test; the other TS errors in that file follow from the missing import. The emitted `dist/stepper-mjs.test.js`:
    `# tests 20, # pass 13, # fail 7`, the 7 new cases, each on missing behaviour (`validate`/`book` print usage and
    exit 2; `run` does not refuse; the old verdict line). The fixture case fails at its exit-code assert (2 !== 1)
    before it reads the absent fixture.
  - The next commit restores `src/web/stepper-tools.ts`, `trial/stepper.mjs` and `src/fixtures/bad-param.workflow.json`
    from f01ba08 (`git diff f01ba08 -- . ':!plans'` empty). After it: unit tests 31/31/0; validate inventory
    `2 valid, 0 invalid` exit 0; validate bad-param `unknown_param` exit 1; book `inventory_create` present, exit 0,
    on the stepper checkout at 44b0d51 (its status unchanged).

**For later tickets**

- 04: import `validateWorkflows`/`readBook`/`StepperUnavailable`/`UnknownChapter` from `src/web/stepper-tools.ts`
  (same folder as `render.ts`). Both are async. A site to validate checks against must be a folder with `poms/` and/or
  `stepper/` (the `stepper-site/` folder of `renderWeb`'s output written somewhere). `checkCheckout()` throws
  StepperUnavailable for a missing or pre-491814f `STEPPER_DIR`. `src/phase4-driver.test.ts`'s and
  `src/phase4-judge.test.ts`'s fake checkouts have no `stepper/main.py`; a seeded runner reading the book through these
  functions needs a fake Python that answers `stepper/main.py book <chapter>` (see the fakes in
  `src/web/stepper-tools.test.ts`).
- 05: `node trial/stepper.mjs validate --spec <spec> --name <t> <wf>...` gives the per-target line to count; exit 1
  means some invalid, 2 means it could not run.
- Any test that drives the real `trial/stepper.mjs run` with a fake STEPPER_PYTHON must now answer
  `stepper/main.py validate --json <paths>` first (one report for one path, a map by path for several).

## Review findings (round 1, test first)

no commit between base and HEAD changes only test files. Commit the failing test alone first, then the code. A test commit does not count when earlier commits already changed production files. If the test and the code are in one commit (or the test commit sits on top of code that is already there), recover: revert that commit, commit the test files alone, then restore the production files in a later commit (git checkout <the old commit> -- <paths>). Do not rewrite history.
