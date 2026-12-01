# Run all twenty cells resumably and generate the report's tables

Type: task
Status: resolved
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

Start commit: `b3d96a9ed8f6ae042cf3c8267e1380c26ec1a9ba`. Test-only commit: `d9b2d93` (`test(trial-all-targets): 05 failing test`). Results at that commit, in a scratch worktree:
- `node --test dist/phase4-driver.test.js` failed 17 of 17, because there was no `driver.mjs`.
- `node --test dist/phase4-judge.test.js dist/phase4-seeded.test.js` failed 3 of 35: the judge's secrets case, the multi-line refusal, and the generator's environment.

Round 1 fixes start at `4dde3a0`. Their test-only commit is `6f2226d` (`test(trial-all-targets): 05 failing test`). Seven new cases ran at that commit against the old driver:
- Six failed for the reasons the findings give. The first SIGKILL case shows the blocker: the restart exited 1 instead of refusing, and started a second runner on the cell.
- One passed: drivers started together on a dead driver's lock. The race in finding 3 did not show up in that run, so the case guards the property that counts (one start, one payment) rather than reproducing the race.

**Built**

- `trial/phase4/driver.mjs` (new): works as the ticket lists.
  - It exports `wiredTargets()`, `startOrder()` and `outOfCoverage({target, arm, status, run, spec, workflows})`. The eight-value rule is in that one function.
  - Defaults: `PHASE4_RUNS` is `/home/claude/trial-phase4`, `PHASE4_RESULTS` is `trial/results-phase4/`, `--jobs` is 3 and `PHASE4_MAX_TOTAL_USD` is 25.
  - Cell caps come from `CELL_CAP` in `claude.mjs`.
  - It writes:
    - children's logs to `<PHASE4_RUNS>/logs/<cell>.arm.log` and `<cell>.judge.log`;
    - judge output to `<PHASE4_RUNS>/<arm>/<target>/<model>/judge/`, beside that cell's `run.json`;
    - results atomically, by temp file then rename, and `all-runs.json` sorted by cell, rewritten after each cell.
  - The ledger:
    - it is read and checked first;
    - next, every `run.json` under `PHASE4_RUNS` is read, as `<arm>/<target>/<model>/run.json`, including cells the driver does not run;
    - a catch-up line is appended for each one before any decision;
    - a ledger whose last line has no newline gets one before the next line.
  - Running-arm markers (round 1):
    - Before an arm run starts, the driver writes `<PHASE4_RUNS>/running/<cell>.json`. It holds `cell`, `startedAt`, the runner's `pid` (its process group) and `pids`: the live processes of the runner's tree, each with its `/proc` start time. `pids` is refreshed every second.
    - The marker is removed only once the run is in the ledger, and its result is written or its judge queued.
    - On startup, a marker any of whose processes still runs makes the driver exit 2, naming the cell and pids. Zombies do not count.
    - A marker whose processes are all gone is handled by whether the cell has a `run.json`:
      - With a `run.json`, the catch-up counts it.
      - With none, the run is counted at the cell cap (estimated) and the cell gets `arm_failed`.
  - The `budget_stop` tail:
    - The first cell that still does not fit once nothing is running gets `budget stop: $X recorded + $0.00 reserved + $C cap > $L limit`.
    - Every later cell that needs an arm gets that line plus `an earlier cell in the start order, <cell>, did not fit`.
    - Judge-only cells are still judged.
- `trial/phase4/report.mjs` (new): `--write` / `--check` [`--report <file>`].
  - `METRICS` is the metrics table, written as data. Each row holds a path, the arms it applies to, and when `null` is allowed (never / on `budget_stop` / always). Retries are `null` always on plain and only on `budget_stop` for seeded. `outOfCoverage.handling` applies to inventory only.
  - The table builder and `--check` both use `METRICS`.
  - There are three tables: per arm and model, per cell, and `### Inventory cells: out-of-coverage handling`. The per-cell table has a reason column and the screenshot link or `no screenshots`.
  - A missing report file is created with the six headings and empty prose.
  - `--check` names each problem the ticket lists, and prints `report: 20 cells, every metric filled` when there are none.
- `trial/phase4/judge.mjs`:
  - `CHILD_ENV` (the spec's allowlist, as data) and `childEnv(add)`. `start()` builds every child's environment from them.
  - The calls add these variables:
    - `PORT` to `npm start`;
    - `APP_DIR` to the acceptance run;
    - `STEPPER_DIR`, `STEPPER_PYTHON` and `BROWSER_EXECUTABLE_PATH`, when set, to `trial/stepper.mjs`;
    - `BROWSER_EXECUTABLE_PATH` and `PYTHONDONTWRITEBYTECODE` to the screenshots.
  - No call site passes `process.env` or a spread of it, and `NODE_TEST_CONTEXT` is not on the list.
  - On an exit 2, `workflows()` takes the first non-empty output line as the reason.
  - In `descendants()`, the per-pid `/proc/<pid>/stat` read is `catch { continue; }`.
  - Round 1:
    - It exports `DEPS`, `readTarget()` and `notJudged()`, and the driver uses them for a cell with no app.
    - Its signal handlers and main run only when it is the entry point. The check compares real paths.
    - The main is a promise chain, not a top-level await, since `require()` of the driver would otherwise fail.
- `trial/phase4/run-seeded.mjs`: `GENERATOR_ENV` (the same allowlist) and `generatorEnv()` for the generator, gate included. The claude CLI calls keep `process.env`.
- Tests:
  - `src/phase4-driver.test.ts` (new): 25 cases.
    - The fakes are one fake CLI for both arms (with a `breakLedger` mode since round 1), a fake build, a fake `PHASE4_STEPPER_MJS` and a fake python.
    - Everything is written under temp folders.
    - The start-order case runs the real plain isolation.
  - `src/phase4-judge.test.ts`: two cases added, the secrets/env names and the three-line refusal.
  - `src/phase4-seeded.test.ts`: one case added, the generator's environment against the CLI's.

**Proof** (all run fresh after the last edit)

- `npm run build --silent && node --test dist/phase4-driver.test.js` → `# tests 25`, `# pass 25`, `# fail 0`. Earlier in the round:
  - the two SIGKILL cases passed 3 of 3 runs in a row;
  - the seven round-1 cases passed together.
- `npm run build --silent && node --test dist/phase4-judge.test.js dist/phase4-seeded.test.js` → `# tests 35`, `# pass 35`, `# fail 0`.
- `descendants()` was proven by reading `trial/phase4/judge.mjs`. The per-pid read is `try { stat = readFileSync(`/proc/${n}/stat`, "utf8"); } catch { continue; }` and contains no throw.
- `node trial/phase4/driver.mjs --status`, with `PHASE4_RUNS` and `PHASE4_RESULTS` unset:
  - It printed `phase4: 0 of 20 cells have a result` last and exited 1.
  - It created neither `/home/claude/trial-phase4` nor `trial/results-phase4/`.
- Also run, not required by Done when:
  - Acceptance: `story_5_run_all_twenty_cells_resumably`, `happy_path` and `goal_and_the_bar` gave 27 of 29.
    - The 2 failures are the bar tests. They need the real trial's 20 results and `trial/REPORT-phase4.md`, which are ticket 06's.
    - The driver edge cases of `edge_cases.test.mjs` (`--test-name-pattern` over the eight driver rows) gave 8 of 8.
  - `python3 scripts/floor-guard.py trial-all-targets 05 b3d96a9…` → `floor guard: clean`. Also clean from `4dde3a0`.
- Afterwards:
  - The stepper checkout is at `0238d32` and its `git status --porcelain` is empty.
  - No `p4-`, runner, driver, judge or `srv.cjs` process is left running. This was checked after each SIGKILL run.
  - No `/tmp/p4-*` folder is left.

**Decisions**

- A runner's exit 2 is a refusal, not a run.
  - The runners exit 2 only for usage or a refused `PHASE4_RUNS`, before any model call. So the driver writes no ledger line and no result.
  - It stops starting cells, waits for the running ones, prints the refusal with its log path, and exits 2.
  - Counting a refusal at the cap would charge $4–5 per cell for calls that were never made, and every later cell would be refused the same way.
- Any other runner exit without a `run.json` (a crash or a kill) is handled this way:
  - It gets a ledger line at the cell cap, `costEstimated` true, as the spec says.
  - Its result has status `arm_failed` and `infra: true`, and the reason says the runner ended without writing run.json.
  - That result is not re-run automatically: `--status` counts it, and `report.mjs --check` fails it as infra. Ticket 06 deletes the result to retry.
  - The same holds for a dead driver's marked run whose processes are all gone and which left no `run.json`.
- A live marked run blocks every driver start on that runs folder, not only its own cell. Until it ends, its spend is unknown, so the recorded total that every decision uses would be too low.
- Liveness comes from `/proc`:
  - the runner's process group;
  - a recorded pid whose start time still matches, so a reused pid does not count;
  - for a marker written in the instant before the runner's pid was known, a process whose command line is that cell's runner.
  - Zombies (`Z`, `X`) count as dead. A SIGKILLed tree's processes stay visible to `kill(pid, 0)` until they are reaped.
    - The first run of the second SIGKILL case refused with the runner and CLI pids just after they were SIGKILLed and their output had stopped. That is most likely the zombie window.
    - Reading the state from `/proc` made the case pass 3 of 3. The lock's `alive()` uses the same rule.
- The reason order is the spec's:
  1. the arm's reason when it did not end `ok`; a judge that crashed or could not run is then appended after `; `, so the reason still says so;
  2. else the judge crash or the infra check's own reason;
  3. else the judge's reason;
  4. else `all checks passed`.
- After a failure (a ledger line or a result that cannot be written), no further arm run starts and no queued judge runs. The running ones are awaited, then the driver exits 1 with the error. The cell's marker stays, so the next driver accounts for that run.
- A budget_stop result does not count as finished. A run under which the cell fits runs it like a cell with no result, and `--status` still counts it as a result.
- `--rejudge` limits the run to its own cells and cannot be combined with `--only`. A cell with no `run.json` exits 2 before anything is deleted. It deletes only `runs/<cell>.json` and that cell's `judge/` folder. The cell's screenshots and artifacts are written again when its result is published.
- The driver lock, `<PHASE4_RUNS>/driver.lock`:
  - It is created whole with `link()` from a file that already holds the pid, so no driver ever reads an empty lock.
  - A stale lock (dead pid) is moved aside under this driver's own name, then checked: if what was moved is a live driver's fresh lock, it is linked back and this driver refuses.
  - Release removes the lock only while it holds this driver's pid.
- Signals:
  - SIGINT, SIGTERM and SIGHUP stop the run, with exit codes 130, 143 and 129.
  - The judge gets SIGINT, or SIGTERM for SIGTERM and SIGHUP, which it handles. It has 3 minutes to stop `trial/stepper.mjs`, then SIGKILL.
  - An arm runner's whole process tree gets the signal, then SIGKILL after 2 s.
  - The driver waits for both. An interrupted cell gets no result, and its marker is removed once its cap line is in the ledger.
- Plain artifacts leave out `node_modules/`, `dist/` and `vendor/` at any depth. They also leave out PGlite data folders (those holding `PG_VERSION`), `.db`/`.sqlite`/`-wal`/`-shm`/`-journal` files, and symlinks.
- In the report, a table cell escapes only `\`, `|`, `[`, `]` and `<` (as `&lt;`). `>` is left as it is, so `budget stop: ... > $25 limit` reads plainly.

**Shortcuts taken**

- The `--jobs 3` case at the test commit asserted the fake CLI's log order of all four cells. `seeded-haiku-todo` and `seeded-haiku-books` start together (2 × $1.25 fits under $3), so which one logs first is a race: it failed 2 of 3 runs.
  - The case now asserts that those two come first as a set, then `seeded-haiku-contacts` and `seeded-haiku-inventory` in order, since each of them waits for an arm run to end.
  - Strict start order is still asserted by the `--jobs 1` case.
  - The cap invariant, two running at once, and the `budget_stop` reason are unchanged.
- No real judge run through the driver. The driver's tests use the real `judge.mjs` with a fake stepper and a fake python, and ticket 04 already ran the real judge end to end.
- The lock's stale takeover still has a window with three drivers.
  - Suppose A holds a fresh lock, B moves it aside, and C links its own lock before B puts A's back. Then A and C both run.
  - The running-arm markers are the second guard there: a cell one of them started blocks the other at its next start, though not if both started together.
  - If concurrent starts become a real pattern, a kernel lock (`flock` held for the driver's life) would replace the takeover.
- Marker liveness reads `/proc`, so it is Linux only, as the plain arm already is.
  - Under `hidepid` a process whose stat cannot be read counts as gone. The process-group scan would then miss it too.
  - That host would need the driver run as the runners' user.
- A dead driver's judge (no spend) is not marked. A restart while an orphaned judge still runs can meet the stepper checkout's install and record an `infra` result, which `--rejudge` fixes.

**Review fixes**

1. blocker (SIGHUP/SIGKILL leaves detached runners; a restart pays twice and loses spend):
   - SIGHUP is now handled like SIGTERM and exits 129.
   - Each arm run has a marker (see Built), written before the spawn and kept until the run is in the ledger.
   - A restart refuses (exit 2) while any marked process runs.
   - Once they are gone, the restart counts the run:
     - from its `run.json` (the orphan's real cost), and judges it;
     - with none, at the cell cap, estimated, with an `arm_failed` result.
   - New cases: `a driver killed by SIGKILL mid-run: the next driver refuses while its runner lives, then judges its run.json; one call, its spend recorded once`, and `a driver killed by SIGKILL whose runner died too: the restart counts the cell at its cap, estimated, gives it arm_failed and calls no model`. SIGHUP has its own case.
2. major (arms keep starting after a ledger write fails): the start loop and the judge queue stop once `failure` is set. Case: `a ledger append that fails stops the driver from starting any further arm run; the cell's marker is kept` (the fake CLI turns `spend.jsonl` into a folder). At the test commit, the driver went on to start more cells after the failed write.
3. minor (lock check-then-remove): the lock is created with `link()` and taken over by rename-aside-then-verify (see Decisions). Case: `drivers started together on a dead driver's lock: the cell is started once and paid for once`. The three-driver window is under Shortcuts taken.
4. minor (append joins a line with no final newline): the ledger notes a missing final newline when it loads and writes one before the next line. This is covered by the `every run.json under PHASE4_RUNS …` case, which failed at the test commit with a joined line.
5. minor (reason order): it now follows the ticket and spec, with the arm's reason first, and a judge crash or infra problem is appended after it. Case: `an arm that did not end ok gives its own reason first, even when the judge could not run (infra)`.
6. minor:
   - `noAppChecks` now builds on `judge.mjs`'s exported `notJudged()` and `readTarget()`, and the driver's copy of `DEPS` is gone.
   - The catch-up reads every `<arm>/<target>/<model>/run.json` under `PHASE4_RUNS`. Case: `every run.json under PHASE4_RUNS gets a ledger line, a cell the driver does not run included; …`.

**For later tickets**

- Ticket 06:
  - Logs are in `<PHASE4_RUNS>/logs/<cell>.{arm,judge}.log`.
  - A leftover `<PHASE4_RUNS>/driver.lock` with a live pid blocks the run; one with a dead pid is taken over.
  - A driver that exits 2 naming `… is still running (process group N …)` was started after an earlier driver died with an arm run going.
    - Wait for that run to end, then start the driver again: it counts the run's spend and judges it.
    - Or stop it with `kill -TERM -N`. That run is then counted at its cap and gets `arm_failed`.
    - Do not delete `running/<cell>.json` by hand while that run is alive.
  - An `arm_failed` result needs a decision by hand: delete `runs/<cell>.json` to run the arm again. Its ledger line at the cap stays, by design.
  - An exit 2 from a runner stops the whole driver with its first output line.
  - Run the real driver detached from the terminal (`setsid nohup … > <log> 2>&1`, or tmux). SIGHUP is handled, but a closed terminal can also fail the driver's own writes to it.
  - The per-cell table carries the reason column; the prose sections stay empty for 06 to write.

## Review findings (round 1, single review)

SPEC
- `npm run build --silent && node --test dist/phase4-driver.test.js` prints `# fail 0`: MET (conductor)
- `npm run build --silent && node --test dist/phase4-judge.test.js dist/phase4-seeded.test.js` prints `# fail 0`: MET (conductor)
- descendants() skips a pid whose /proc stat read fails with any error: MET
- `node trial/phase4/driver.mjs --status` prints `phase4: 0 of 20 cells have a result` and exits 1: MET (conductor)
- scope: OK
- test first: OK

QUALITY
1. blocker trial/phase4/driver.mjs: a driver death other than SIGINT/SIGTERM (SIGHUP, SIGKILL, OOM) leaves detached arm runners running; on restart the stale lock is taken over, the cell has no run.json, a second runner starts and rmSyncs the same cell while the orphan writes into it. Reproduced with a fake CLI: two calls on one cell, one ledger line, the orphan's spend lost. Fix: handle SIGHUP like SIGTERM; before spawning an arm write a per-cell marker (runner pgid, startedAt); at startup refuse while a marker's pgid is alive; a marker with no run.json and no ledger line gets a ledger line at the cell cap, estimated. Add a test that SIGKILLs the driver during an arm run.
2. major trial/phase4/driver.mjs arm loop (~688): when runArm throws (ledger.append ENOSPC/EACCES, publish throws) the loop keeps starting paid cells with a recorded spend that is too low and the reserve freed. Fix: stop starting arms once failure is set; add a test with an unwritable spend.jsonl.
3. minor trial/phase4/driver.mjs lock(): stale-lock takeover is check-then-remove; two drivers after a crash can both run. Take the lock with rename of a temp file, or re-check the pid after a wx write.
4. minor trial/phase4/driver.mjs Ledger.append: if spend.jsonl does not end in a newline the next append joins the line. Write a newline first when needed.
5. minor trial/phase4/driver.mjs reasonOf: a judge crash/infra reason is put ahead of the arm's own reason when the arm did not end ok; the ticket's order is the arm's reason first. Follow it or say why in a comment.
6. minor trial/phase4/driver.mjs: noAppChecks and DEPS copy the judge's no-app result and dependency list (export them from judge.mjs); the ledger catch-up only looks at the 20 wired cells while the spec says every run.json under PHASE4_RUNS.

LEVEL: 3

REVIEW: FAIL
