# Judge any app folder the same way, with the reference stepper site for both arms

Type: task
Status: resolved
Blocked by: —
Test first: yes
Level: 3
Builder: backend
Acceptance: npm run build --silent && node --test plans/trial-all-targets/acceptance/story_4_judge_any_app_folder_the_same_way.test.mjs
Touches: trial/phase4/judge.mjs, trial/stepper.mjs, src/phase4-judge.test.ts, src/stepper-mjs.test.ts

Build spec.md § Story 4. The judge takes any app folder, so it needs nothing from the runners.

- `trial/stepper.mjs`: `run [--sandbox] [--site <dir>] <appDir> <workflow.json>...`. With `--site`, the
  stepper site installed and the `<NAME>_BASE_URL` name come from `<dir>` (holding `poms/<name>/` and
  `stepper/sites/<name>/`) instead of `<appDir>/stepper-site/`; a `<dir>` that is not a folder is a usage
  error (exit 2). Without it nothing changes. Update the header comment and the usage line (keep the word
  `usage`).
- `trial/phase4/judge.mjs` (new): `--arm <plain|seeded> --target <t> --app <dir> --out <dir>`.
  - Read the target as `readTarget()` in `trial/accept-ui.mjs` does: acceptance file from `target.json`,
    workflows from `targets/<t>/workflows/*.json`, reference spec `targets/<t>/spec.json` when present,
    else `target.json`'s `spec`.
  - No `package.json` in `--app`: every check fails with `no package.json`, nothing is started, the stepper
    checkout is not touched. `node_modules/` missing: `npm install --no-audit --no-fund` first.
  - Both arms (the brief's decision): render the reference site with the compiled `buildApiModel`
    (`dist/http/generate.js`) and `renderWeb(model, <t>)` (`dist/web/render.js`), writing only
    `<out>/reference/stepper-site/` (its `poms/<t>/` and `stepper/sites/<t>/`) and
    `<out>/reference/ui-pages.json`. A seeded app's own `stepper-site/` and `ui-pages.json` are never used.
    `--arm` only labels the output.
  - The checks run in this order, the same for both arms (spec.md § Story 4, § Decisions "When the judge
    builds"): `npm install` if needed; build; acceptance; workflows; screenshots; typecheck and test with
    the dependency check. A failed build is recorded in `fits.build` and does not stop the later checks.
  - Build: `npm run build` (10 minutes), recorded as `fits.build` `{ok, reason}` (last lines of output on
    failure; a missing script is `no build script`), before anything starts the app.
  - Acceptance: `APP_DIR=<app> node --test --test-reporter=tap <acceptance file>` (5 minutes), pass and fail
    from the TAP summary.
  - Workflows: `node <PHASE4_STEPPER_MJS> run --site <out>/reference/stepper-site <app> <workflows>`
    (`PHASE4_STEPPER_MJS` defaults to `trial/stepper.mjs`; 60
    minutes), per-workflow verdicts from its `<workflow>: passed|failed (<why>)` lines. When it refuses
    (exit 2: something is already installed, `stepper/sites/shared/artifacts/` exists, or `STEPPER_DIR` has
    no http domain, i.e. no register file under `stepper/sites/http/`, which trial/stepper.mjs requires
    since main 228263d and which is never new here), or ends without its `<P> passed, <F> failed` line, `judge.json` gets
    `infra: true` and the judge exits 1.
  - Fits the stack, last: the dependencies named in spec.md § Decisions present in `package.json`, then `npm
    run typecheck`, `npm test` (10 minutes each); each `{ok, reason}` with the last lines of output on
    failure; a missing script is `no <name> script`. `fits.ok` also needs the build recorded first.
  - Screenshots: `npm start` on a free port, `trial/screenshots.py <out>/reference <base> <out>/screenshots`,
    counted against the pages `<out>/reference/ui-pages.json` lists, in light and dark.
  - Write `<out>/judge.json` (every field of `judge.json` in spec.md § Interfaces, including each check's `ok`, `ran` and `reason`, with `judgeSeconds`,
    `infra` and `reason`) and print
    `judge <arm> <target>: acceptance <p>/<t>, workflows <p>/<t>, fits <yes|no>, screenshots <n>/<m>`.
  - Every child in its own process group under its timeout, killed on SIGINT/SIGTERM; `trial/stepper.mjs`
    gets the signal forwarded so it removes what it installed (as `trial/accept-ui.mjs` does).
  - The judge never edits the app's source.
- `src/stepper-mjs.test.ts` (the tests that pin `trial/stepper.mjs`): `run --site` installs from that folder
  (with the `fakeStepper()`, fake Python and fake app helpers already there; `fakeStepper()` holds the
  http domain's register file, which the new `--site` path must not disturb) and removes it after; a missing `--site` folder exits 2; the existing
  usage, refusal and http-domain tests still pass with the new usage line.
- `src/phase4-judge.test.ts` (new) never runs the real `trial/stepper.mjs` and writes nothing under the
  repo (spec.md § Interfaces, "Tests share no repo path"): it sets `PHASE4_STEPPER_MJS` to a fake script
  that prints the real one's lines and records its arguments in the test's temp folder, and uses a temp
  `--out`. Cases: the order: a fake app whose `build`, `start`, `typecheck` and `test` scripts each append
  their name to a log in the test's temp folder, with the fake `PHASE4_STEPPER_MJS` appending `workflows`,
  gives a log that begins with `build`, ahead of every `start` and of `workflows`, for `--arm plain` and
  `--arm seeded` alike; a fake app whose `build` fails still
  gets acceptance, workflows and screenshots run, with `fits.build.ok` false; no `package.json` gives every check failed with that reason and leaves a
  fake `STEPPER_DIR` untouched; both arms render `<out>/reference/stepper-site/poms/<t>/` and
  `ui-pages.json` without the network (inventory from `targets/inventory/spec.json`); a seeded app that
  holds its own, different `stepper-site/` is still run with `--site <out>/reference/stepper-site` (the
  fake records the arguments); a fake that exits 2 with a refusal gives `infra: true` and exit 1; fits the stack on a
  fake app whose scripts pass, fail or are missing, and with a missing dependency; usage errors exit 2.

## Not in this ticket

- Merging `run.json` and `judge.json` into a result, copying screenshots into `trial/results-phase4/`, the
  out-of-coverage classification: ticket 05.
- Confining the app's code while it runs (spec.md § Risks).

## Done when

- `npm run build --silent && node --test dist/phase4-judge.test.js dist/stepper-mjs.test.js` prints `# fail 0`.
- A generated todo app judged as a plain app (the reference site path) passes every workflow and fits the
  stack: the command in the check block prints `workflows 1/1, fits yes`.

```check
# The conductor runs this block before review.
$ npm run build --silent && node --test dist/phase4-judge.test.js dist/stepper-mjs.test.js
prints # fail 0
$ npm run accept:ui --silent -- todo && node trial/phase4/judge.mjs --arm plain --target todo --app out/accept-ui/todo/app --out out/phase4-judge-check
prints workflows 1/1, fits yes
needs the network, the stepper checkout, /home/claude/.stepper-venv and the browser at /opt/pw-browsers/chromium
```

## Reference

- spec.md § Story 4, § Decisions (fits the stack, reference site, `--site`, which site judges a seeded app,
  parallelism), § Interfaces, § Edge cases
- `trial/accept-ui.mjs` (`readTarget`, `startApp`, `expectedShots`, signal handling), `trial/stepper.mjs`
  (`runWorkflows`, `siteName`), `trial/screenshots.py`, `trial/acceptance/harness.mjs` (read-only)

## Answer

Start commit: `9be5cbeb7aeb3f50bdce373e2bbdbaa86274e282`. Test-only commit: `856c2fd` (`test(trial-all-targets): 04 failing test`); at it, `node --test dist/phase4-judge.test.js dist/stepper-mjs.test.js` failed 17 (every judge case, since there was no `judge.mjs`, and the three `--site` cases).

**Built**

- `trial/stepper.mjs`: `run [--sandbox] [--site <dir>] <appDir> <workflow.json>...`. The flags come before `<appDir>`, in either order, each at most once. With `--site`, the site installed and `<NAME>_BASE_URL` come from `<dir>` instead of `<appDir>/stepper-site/`. A `<dir>` that is not a folder exits 2 (`--site <dir> is not a folder`) before anything is installed, and `--site` with no value prints the usage line. Without `--site` nothing changes. The header comment, the `run` usage line and the main usage line all name `--site`.
- `trial/phase4/judge.mjs` (new): `--arm <plain|seeded> --target <t> --app <dir> --out <dir>`. It works as the ticket lists. Logs go to `<out>/logs/`. On each run it first removes `<out>/reference`, `<out>/screenshots`, `<out>/logs` and `<out>/judge.json`. `judge.json` is written to a temp file and then renamed into place.
- `src/phase4-judge.test.ts` (new): 14 cases.
  - the order, for `--arm plain` and `--arm seeded`
  - a failed build still runs every later check
  - no `package.json` (fake `STEPPER_DIR` left untouched, nothing run, the folder not written)
  - the inventory reference for both arms, compared byte for byte with `renderWeb`
  - a seeded app with its own `stepper-site/` and `ui-pages.json` still run with `--site <out>/reference/stepper-site`; screenshots.py gets `<out>/reference`
  - a refusal (exit 2) and a missing totals line each give `infra: true` and exit 1
  - a failing workflow is a judgement
  - fits: a failing script, a missing script and missing deps
  - `npm install` runs when `node_modules/` is missing
  - the app is never edited
  - usage errors
- `src/stepper-mjs.test.ts`: 3 cases added.
  - `run --site` installs from that folder: the sites listed under `stepper/sites/` and `poms/` and the `*_BASE_URL` variables are recorded by a fake Python. The app's own `stepper-site/` is not installed, http's `register.py` is untouched, and the tree is as before afterwards. Without `--site`, the app's own site is installed as before.
  - `--site` with a missing folder, a file, or no value exits 2 and runs nothing.
  - The usage line names `--site`.

**Proof**

- `npm run build --silent && node --test dist/phase4-judge.test.js dist/stepper-mjs.test.js` → `# tests 25`, `# pass 25`, `# fail 0` (run fresh after the last edit).
- `npm run accept:ui --silent -- todo && node trial/phase4/judge.mjs --arm plain --target todo --app out/accept-ui/todo/app --out out/phase4-judge-check` → exit 0.
  - accept:ui printed `accept:ui: 1 workflows passed, 0 failed, 12 screenshots`.
  - The judge printed `judge plain todo: acceptance 6/6, workflows 1/1, fits yes, screenshots 12/12` (run fresh after the last edit, about 90 s in all).
  - `judge.json` had `infra` false, `reason` `all checks passed` and `missingDeps` `[]`.
  - Afterwards there was no `out/stepper-installed.json`, `git status` in the stepper checkout was clean, and no app process was left running.
  - `out/phase4-judge-check` was deleted afterwards.
- Also run, not required by Done when:
  - `node --test plans/trial-all-targets/acceptance/story_4_judge_any_app_folder_the_same_way.test.mjs` → 9/9 pass, including its real `trial/stepper.mjs run --site` case.
  - The judge-only cases of `edge_cases.test.mjs` (`--test-name-pattern` "edge: the judge|only a failing build|no package|does not answer|already holds an install: the judge") → 5/5 pass.
  - `python3 scripts/floor-guard.py trial-all-targets 04 9be5cbe…` → `floor guard: clean`.

**Decisions**

- No `package.json` (or one that is not a JSON object): every check has `ran` false and that reason. `fits.missingDeps` lists all six dependencies, which is literally true and never `null`. The reference is still rendered, so `screenshots.expected` is right.
- `infra` cases:
  - When `trial/stepper.mjs` exits 2, ends without its totals line, or times out, `workflows` gets `ran: false` with the reason (its last output line), and every workflow result carries that reason. The other checks still run, so `judge.json` is complete. The judge then exits 1.
  - A reference that cannot be rendered (for example, `dist/` not built) is also `infra: true`, exit 1, with every check marked not run.
- The top-level `reason` follows spec.md strictly: it is the first failing check's reason in the order acceptance, workflows, fits, screenshots. When acceptance also fails, `infra` hides behind acceptance's reason; ticket 05 reads `infra` from its own field.
- Acceptance:
  - A test with `cancelled` status counts as failed.
  - The reason is `<f> of <t> failed; first: <name> (<first line of its error>)`.
  - When there is no TAP summary (the file was killed on its 5-minute timeout), pass and fail are counted from the top-level `ok`/`not ok` lines it printed, and the reason starts `no TAP summary (timed out after 5 minutes)`.
  - This matters for an app that never answers. The harness throws `app did not start in 60s` but leaks its detached app, so the test file never exits.
- `killTree`: on a timeout or at exit, the judge kills each child's process group and every descendant's group, found by walking `/proc` ppids. Without it, the app the acceptance harness started detached survived the killed test run (checked: a leaked `srv.cjs` before the change, none after).
- `trial/stepper.mjs` runs in its own process group like every other child. On a signal or timeout it gets SIGINT and the judge waits for it to clean up. Its group is SIGKILLed after it exits, or after a 2-minute grace period.
- fits:
  - The dependency check looks at `dependencies` ∪ `devDependencies`.
  - `fits.reason` is one line, the first of: `build: …`, `missing dependencies: …`, `typecheck: …`, `test: …`.
  - A sub-step's reason is `exit N` (or `timed out after 10 minutes`) followed by the last 15 output lines.
- Usage (exit 2):
  - unknown or repeated flags
  - an `--arm` other than plain or seeded
  - a target not wired under `targets/`, or a `target.json` without a valid `acceptance`/`spec`
  - an `--app` that is not a folder
  - an `--out` inside the app (the judge never writes the app) or one that holds the app (it would delete `reference/`/`screenshots/`/`logs/` under it)
- Timeouts not given by the ticket: `npm install` 15 minutes; screenshots 15 minutes (as `accept-ui.mjs`).

**Shortcuts taken**

- `killTree` reads `/proc`, so on a host without `/proc` it only kills the child's own group, and the harness's detached app can then outlive a timed-out acceptance run. This is fine on this Linux host. It would only need upgrading to run the judge on macOS.
- The plain app's code still runs unconfined at judge time (spec.md § Risks), as the ticket says.

**For later tickets**

- 05: `judge.mjs` exits 1 with `infra: true` and still writes `judge.json`. On SIGINT/SIGTERM it writes no `judge.json` (an interrupted judgement is not a result) and exits 130/143 after `trial/stepper.mjs` has cleaned up.
- 05: `judge.json` `screenshots.files` are absolute paths under `<out>/screenshots/`. The logs (`build.log`, `acceptance.log`, `stepper.log`, `screenshots.log`, `screenshots.app.log`, `typecheck.log`, `test.log`, `install.log`) are under `<out>/logs/`. `trial/stepper.mjs`'s own per-workflow logs still land in the repo's `out/stepper-run/`, as for accept:ui.
- 05: a judge for an app that never answers takes about 7 minutes: the acceptance file runs into its 5-minute timeout, then 60 s for the screenshots' start.
