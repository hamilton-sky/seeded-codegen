# Run all twenty cells resumably and generate the report's tables

Type: task
Status: open
Blocked by: 02, 03, 04
Test first: yes
Level: 3
Builder: backend
Acceptance: npm run build --silent && node --test plans/trial-all-targets/acceptance/story_5_run_all_twenty_cells_resumably.test.mjs
Touches: trial/phase4/driver.mjs, trial/phase4/report.mjs, src/phase4-driver.test.ts, trial/phase4/judge.mjs, trial/phase4/run-seeded.mjs, src/phase4-judge.test.ts, src/phase4-seeded.test.ts

Build spec.md § Story 5 and the generator half of § Story 6. Level 3: the driver decides how much runs at
once, in which order, and which cells spend model money (`--jobs`, skipping finished cells, the ledger);
a mistake here repeats spend or loses a paid result. The driver runs, as child processes, the new
`trial/phase4/run-plain.mjs` (ticket 02), the new `trial/phase4/run-seeded.mjs` (ticket 03)
and the new `trial/phase4/judge.mjs` (ticket 04).

- `trial/phase4/driver.mjs` (new): cells `<arm>-<model>-<target>` for arms plain and seeded, models haiku and
  opus, and the wired targets (folders under `targets/` with `target.json` and `workflows/`).
  - Per cell: a valid `<PHASE4_RESULTS>/runs/<cell>.json` → skip (`<cell>: skipped (result exists)`); else a
    `run.json` in `PHASE4_RUNS` → judge only; else run the arm, then judge. Cells are started in spec.md § Story 5's order (target by target: `todo`,
  `books`, `contacts`, `inventory`, `blog`; within a target plain-haiku, seeded-haiku, plain-opus,
  seeded-opus). At most `--jobs N` (default 3)
    arm runs at once; one judge at a time. A `budget_stop` result is not a finished cell (see below).
  - Spend ledger, exactly as spec.md § Interfaces: append-only `<PHASE4_RUNS>/spend.jsonl`, one line
    `{cell, startedAt, costUsd, costEstimated, time}` per finished arm run (an arm run with no `run.json` at
    its cell cap, estimated); before any decision, append a line for every `run.json` whose `(cell,
    startedAt)` has none; never remove or rewrite a line; an invalid line makes the driver exit 2.
  - Spend limit: the driver's spend rule in spec.md § Interfaces, exactly. Recorded spend is the ledger's
    sum (estimated costs, earlier sessions and replaced runs included). Before starting a cell's arm run: reserved = the cell caps (from the new `trial/phase4/claude.mjs`) of
    the arm runs still going; start it only if recorded + reserved + its own cell cap <=
    `PHASE4_MAX_TOTAL_USD` (default 25). A cell that does not fit waits while others run; once nothing is
    running and it still does not fit, it gets a result with status `budget_stop`, `costUsd` 0,
    `costEstimated` false, `calls` 0, `null` judged fields and a `reason` like
    `budget stop: $21.40 recorded + $0.00 reserved + $4.00 cap > $25 limit`. `--status` counts it as a
    result. On a later run under which it fits, a `budget_stop` cell is run like a cell with no result.
    Judge-only cells need no reserve.
  - Merge `run.json` and `judge.json` into the result (spec.md § Interfaces). `reason` is always set: the
    arm's reason when it did not finish `ok`, else the first failed check, else `all checks passed`. An arm
    or judge that crashed or wrote nothing still gives a result whose `reason` says so.
  - Inventory cells: `outOfCoverage` by the ordered rule in spec.md § Interfaces (fields `declared`,
    `archivedField`, `customWritten`, `archiveWorkflowPassed`; `handling` the first of `not run`, `plain`,
    `implemented`, `no app`, `declared, not working`, `stub only`, `approximated`, `dropped` that holds);
    `null` for other targets. Put the rule in one exported function so the tests drive it directly.
  - Copy screenshots to `<PHASE4_RESULTS>/screenshots/<cell>/`, creating that folder only when there is at
    least one PNG to copy, and record `screenshots.files` relative to `PHASE4_RESULTS`; copy artifacts to
    `<PHASE4_RESULTS>/artifacts/<cell>/` (seeded: the spec and the custom files; plain: the app without
    `node_modules/`, `dist/`, `vendor/` and database files), and rewrite `all-runs.json` after each cell.
  - `--only <cell>...`; `--rejudge <cell>...` (deletes only that cell's result and judge output, keeps
    `run.json`, so the cell is judged again with no model call; exit 2 for a cell with no `run.json`);
    no flag reruns an arm and the driver never deletes a `run.json` (the brief: no `--force`); `--status`
    (read-only;
    counts valid result files). Print `<cell>: <reason>` per cell and `phase4: <N> of 20 cells have a result`
    last; exit 0 only at 20. SIGINT/SIGTERM forwarded to the children and awaited.
- `trial/phase4/report.mjs` (new): `--write` replaces only the block between `<!-- phase4:tables:begin -->`
  and `<!-- phase4:tables:end -->` under `## Results` in the new `trial/REPORT-phase4.md` (or `--report
  <file>`; a missing file is created with the six headings of spec.md § Story 6 and empty prose) with
  tables from `<PHASE4_RESULTS>/all-runs.json`: per arm and model (workflows passed of total, acceptance
  passed of total, fits the stack n of 5, total and average cost, average time, average output tokens,
  retries), per cell, and inventory out-of-coverage. The per-cell screenshots column follows spec.md §
  Story 6: `[<taken> of <expected>](<rel>/screenshots/<cell>/)` with `<rel>` the POSIX path from the report
  file's folder to `PHASE4_RESULTS` when `taken` > 0, else the text `no screenshots` with no link. `--check` exits
  1 naming each problem: the block differs from what `--write` would write, fewer than 20 results, a
  metric missing or `null` where not allowed (`<cell>: <field> missing`), checked against the metrics
  table in spec.md § Interfaces, written in `report.mjs` once as data (field path, arms, when `null` is
  allowed) and used both by `--check` and to build the tables, a result with `infra: true`, a link in the block whose target (resolved against the
  report file's folder) is missing or, for a screenshot link, holds no `.png`, a `screenshots.files` entry
  missing under `PHASE4_RESULTS`, a missing heading, empty
  prose under `## Verdict`, `## Out-of-coverage handling (inventory)`, `## Cleanup needed` or `## What the
  numbers leave out`, or no `estimated by reading` under `## Cleanup needed`; else prints
  `report: 20 cells, every metric filled`.
- `src/phase4-driver.test.ts` (new), with a fake CLI through `PHASE4_CLAUDE`, a fake `PHASE4_STEPPER_MJS`
  (it never runs the real `trial/stepper.mjs`), and temporary `PHASE4_RUNS`, `PHASE4_RESULTS` and
  `--report`, so it writes nothing under the repo (spec.md § Interfaces, "Tests share no repo path"): all 20 cells get a result with a non-empty `reason` and `all-runs.json` holds 20 sorted
  entries; a second run skips all 20 with no model call; a cell with `run.json` but no result is judged
  with no model call; `--rejudge` re-judges with no model call and leaves the ledger as it was, and refuses
  a cell with no `run.json`; `--only`; `--force` is rejected as an unknown flag (exit 2); a `run.json`
  written outside the driver gets a ledger line before the next decision and counts toward the limit;
  start order: with `--jobs 1` the fake CLI logs cells in exactly the order of spec.md § Story 5, and with
  a fixed fake cost and a limit that binds partway, the `budget_stop` cells are exactly a tail of that
  order, with no later cell started after the first that did not fit; an invalid
  ledger line makes the driver exit 2; `--status` writes nothing; an invalid result file counts as
  missing; spend, with a fake CLI that reports a chosen `total_cost_usd` and `--jobs 1`: each cell starts
  only while ledger sum + its cap <= `PHASE4_MAX_TOTAL_USD`, and the `budget_stop` results give the
  recorded spend, reserve and limit in `reason`; a fake that
  prints no JSON makes its cell count at its cap (`costEstimated` true) toward the total; with
  `--jobs 3` the driver never has running cells whose caps plus recorded spend pass the limit (the fake
  logs start and end times); `--status` still prints `phase4: 20 of 20 cells have a result`; a rerun with
  a higher limit runs the `budget_stop` cells; the out-of-coverage rule gives each of its eight values
  from fixture runs and judge results, and `null` for other targets; the report marks an estimated cost
  `(est.)`; with fixture results in one temp folder and `--report` in another, a cell with screenshots gets
  a working relative link and `budget_stop`, no-`package.json` and zero-screenshot cells get
  `no screenshots`, `--check` passes for all of them, and deleting a linked PNG makes it fail; `report.mjs --write` then `--check` passes on
  fixture results, and fails after a number, a link or a prose section is broken.
  Metrics, from one complete set of 20 fixture results that passes `--check`: for every row of the
  metrics table in spec.md § Interfaces and both arms it applies to, deleting the field, and separately
  setting it to `null`, in one non-`budget_stop` result makes `--check` fail naming `<cell>: <field>
  missing`; the allowed `null`s pass: `retries` `null` on a plain result (and the same field `null` on a
  seeded result fails), `tokens.cacheRead` and `tokens.cacheCreation` `null` on either arm, and a
  `budget_stop` result whose every field but `cell`, `arm`, `model`, `target` and `status` is `null`
  (an inventory one included), while that result with `status` `null` fails;
  `outOfCoverage.handling` `null` on a non-`budget_stop` inventory result fails; `subtype`, `isError`, `startedAt` and
  `custom` removed still pass (not metrics).

- No host secret reaches model-written code (spec.md § Interfaces, "Child environment"; § Risks). The
  driver starts the arms and the judge, which then start code a model wrote: the plain app (its npm scripts,
  `npm start`, the acceptance run that starts it again) and the seeded generator, whose gate imports the
  model's `*.custom.ts`. Today `trial/phase4/judge.mjs` hands each child `{...process.env}` and
  `trial/phase4/run-seeded.mjs` hands the generator `process.env`, and this host sets `GH_TOKEN`,
  `AWS_SECRET_ACCESS_KEY` and other tokens. Fix both at the source, before the first real cell runs:
  - `trial/phase4/judge.mjs`: `start()` builds every child's environment from the allowlist in spec.md §
    Interfaces ("Child environment"), written once as data, plus the variables that call adds (`PORT` for
    `npm start`, `APP_DIR` for the acceptance run, `BROWSER_EXECUTABLE_PATH` and `PYTHONDONTWRITEBYTECODE`
    for the screenshots); no call site passes `process.env` or a spread of it any more. `NODE_TEST_CONTEXT`
    stays out.
  - `trial/phase4/run-seeded.mjs`: the generator (`PHASE4_BUILD`, gate included) gets the same allowlist;
    the claude CLI calls keep the environment they have today (they sign in through it).
  - `trial/stepper.mjs` and `trial/acceptance/harness.mjs` are not changed: they copy their own
    environment, which is now the allowlisted one.
- Two judge fixes left by ticket 04's review (followups.md, 04 items 1 and 2):
  - `workflows()` in `trial/phase4/judge.mjs`: when `PHASE4_STEPPER_MJS` refuses (exit 2), the reason
    takes the first line of its refusal message (for the multi-line `refusing to install: <n> path(s)
    already exist in <root>:` refusal, that line, not the last path listed under it).
  - `descendants()` in `trial/phase4/judge.mjs`: a pid whose `/proc/<pid>/stat` read fails with any error
    (`ENOENT`, `ESRCH`, `EACCES` under `hidepid`, or another) is skipped, never thrown out of the timeout
    callback that calls it.
- Tests for these, in the existing files and with the existing fakes (they write only under their own
  temporary folders):
  - `src/phase4-judge.test.ts`: the judge started with `GH_TOKEN=x` and `AWS_SECRET_ACCESS_KEY=y` in its
    environment, on a fake app whose `start` (and `build`, `test` and `typecheck`) scripts record the
    names in their environment into a file in the app folder, a fake `PHASE4_STEPPER_MJS` that records its
    environment's names beside its argv, and a fake `STEPPER_PYTHON` (the screenshots run) that does the
    same: no child sees `GH_TOKEN` or `AWS_SECRET_ACCESS_KEY`; every child sees `PATH`; the app started
    for screenshots sees `PORT`, and the app the acceptance run starts sees `PORT` and `APP_DIR`. A fake `PHASE4_STEPPER_MJS` that exits 2 with a three-line refusal gives
    `workflows.reason` holding its first line and not its last.
  - `src/phase4-seeded.test.ts`: with `GH_TOKEN=x` and `AWS_SECRET_ACCESS_KEY=y` in the runner's
    environment, the fake generator (`PHASE4_BUILD`) records the names it sees: neither secret is there,
    `PATH` is; the fake CLI (`PHASE4_CLAUDE`) still sees both, since its environment is unchanged.

## Not in this ticket

- Running the real trial and writing the report's prose: ticket 06.
- Retrying a rate-limited cell automatically: not done (spec.md § Decisions).

## Done when

- `npm run build --silent && node --test dist/phase4-driver.test.js` prints `# fail 0`.
- `npm run build --silent && node --test dist/phase4-judge.test.js dist/phase4-seeded.test.js` prints
  `# fail 0`, with the new cases above: a fake app script and a fake generator started with `GH_TOKEN=x` and
  `AWS_SECRET_ACCESS_KEY=y` in the parent's environment do not see either, while `PATH` and the judge's own
  variables (`PORT`, `APP_DIR`) arrive; the fake CLI still sees its environment; a multi-line refusal gives
  its first line as the reason.
- `descendants()` in `trial/phase4/judge.mjs` skips a pid whose `/proc/<pid>/stat` read fails with any
  error instead of throwing (read in review: the per-pid `catch` has no `throw`).
- Before the real run, `node trial/phase4/driver.mjs --status` prints `phase4: 0 of 20 cells have a result`
  and exits 1.

```check
# The conductor runs this block before review.
$ npm run build --silent && node --test dist/phase4-driver.test.js
prints # fail 0
$ npm run build --silent && node --test dist/phase4-judge.test.js dist/phase4-seeded.test.js
prints # fail 0
$ node trial/phase4/driver.mjs --status
exit 1
prints phase4: 0 of 20 cells have a result
```

## Reference

- spec.md § Story 5, § Story 6, § Decisions (parallelism, what is committed, report tables), § Interfaces,
  § Edge cases
- `trial/results/all-runs.json` and `trial/REPORT.md` (the first trial's shape and tone, read-only)
- spec.md § Interfaces ("Child environment") and § Risks; followups.md, `04-judge-any-app-folder` items 1 to 3

## Answer
