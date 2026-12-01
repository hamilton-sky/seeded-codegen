# Judge any app folder the same way, with the reference stepper site for both arms

Type: task
Status: open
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
