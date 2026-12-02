# Validate before spending, close the driver's loose ends, and give the report its run-2 shape

Type: task
Status: resolved
Blocked by: 02, 04
Test first: yes
Level: 3
Acceptance: npm run build --silent && node --test plans/trial-run-2/acceptance/story_5_the_driver_validates_before_it_spends.test.mjs
Touches: trial/phase4/driver.mjs, trial/phase4/report.mjs, src/phase4-driver.test.ts

This ticket builds spec.md § Story 5. Level 3: the driver decides what is spent. It comes after ticket 04,
which also changes `src/phase4-driver.test.ts` (its `fakePython()` answers `book`); keep that.

- **Pre-spend validation** in `trial/phase4/driver.mjs`:
  - `--validate`, alone. For each wired target in start order, spawn
    `node <PHASE4_STEPPER_MJS or trial/stepper.mjs> validate --spec <reference spec> --name <t> <its workflows>`,
    with the judge's child environment plus `STEPPER_DIR` and `STEPPER_PYTHON`. The reference spec is
    `targets/<t>/spec.json` when present, else `target.json`'s `spec`; read it with `readTarget()` from
    `judge.mjs`.
  - It prints and exits as spec.md § Interfaces says.
  - Every driver run that may start an arm (not `--status`, not `--rejudge`) does the same first, under
    the lock and before catch-up spends anything. It exits 2 on any invalid workflow or on a validator
    exit 2.
- **Run 1's minors** (`plans/trial-all-targets/followups.md` § 05):
  - Before each arm start, re-read `driver.lock`. If it is not this driver's pid, start no further arm
    runs, wait for running children, print `driver.lock now holds pid <p>; stopped starting cells` on
    stderr, and exit 1.
  - A marker with `pid: null`: the `arm_failed` reason says the runner may never have started and that
    deleting `<PHASE4_RESULTS>/runs/<cell>.json` lets the cell run again.
  - `startChild`'s `createWriteStream` gets an `error` listener. On an error it stops the child's group
    and finishes with `error: "could not write its log <logFile>: <message>"`, so the existing handling
    records the run's failure (spec.md § Story 5): an arm run without run.json gets `arm_failed` with
    that text in `reason`; a judge run gets `infra: true` with it in `crash`. The driver does not crash
    and goes on with the next cell.
- **Out-of-coverage across rule targets:**
  - Export `RULE_WORKFLOWS` (spec.md § Interfaces) and generalise `outOfCoverage()` to those targets.
    `archiveWorkflowPassed` is renamed `ruleWorkflowPassed`. "approximated" stays inventory only.
  - Add `stoppedAt` `{ step, of, description }`, parsed from the rule workflow's verdict
    (`first: step <i> of <n> "<description>"`, ticket 02), and `null` otherwise.
  - The label takes the failing step into account (followups § 06 item 2; spec.md § Decisions, "The
    out-of-coverage label"): where the label was `declared, not working` and `stoppedAt` is known, it is
    `declared, failed at step <i> of <n>`. `declared, not working` stays only for a rule workflow that
    gave no step (it did not run, or its verdict has no `first:`).
  - In `trial/phase4/report.mjs`, the `outOfCoverage.handling` metric covers every `RULE_WORKFLOWS`
    target, and the out-of-coverage table gets a `Failing step` column with `stoppedAt.description`
    (`—` when null).
- **The run-2 report** in `report.mjs`:
  - `--compare <file>` reads run 1's `all-runs.json` and switches to the run-2 title and headings
    (spec.md § Interfaces). `## Cleanup needed` stays, with run 1's rule that its prose says
    `estimated by reading`.
  - The generated block adds `### Compared with run 1`: per old-target cell and per arm-and-model total
    over the five old targets, run 1 against run 2 for acceptance, workflows, cost and time.
  - A cell missing from the run-1 file shows `—`.
  - Without `--compare`, the output is as before.
- **Tests** (`src/phase4-driver.test.ts`):
  - `TARGETS`, `ORDER`, the "of 20" lines and the report fixture come from the wired targets (import
    `startOrder`/`wiredTargets` from the driver), so the file holds with 5 or 8 targets.
  - The fake stepper answers `validate`. No test needs the real stepper, because CI's unit job has
    none.
  - New cases cover: an invalid workflow stopping the driver before any arm, with no ledger line;
    `--validate` output and exits; the lock moving; a null-pid marker; a log stream error (the cell's log
    path made a folder, so the write fails even as root); `stoppedAt` and the `declared, failed at step`
    label; `--compare` write and check with a run-1 fixture, `## Cleanup needed` included.

## Not in this ticket

- The judge: unchanged. `trial/stepper.mjs run` refusing an invalid workflow (ticket 02) already reaches
  it as `infra` through its exit-2 handling, which already takes the first line (run 1's follow-up 04
  item 1 is already fixed in code).
- The new targets and their rule workflows: tickets 06 to 08. The names in `RULE_WORKFLOWS` are fixed by
  the spec.
- Writing the run-2 prose: ticket 09.

## Done when

- The unit tests pass, the new driver and report cases included.
- `node trial/phase4/driver.mjs --validate` on the new main prints `validate: 6 workflows valid, 0 invalid`
  (before tickets 06 to 08) or `9 workflows valid` (after), and exits 0.
- `node trial/phase4/report.mjs --check` without `--compare` behaves exactly as before on a 20-cell
  fixture (a test), and `--compare` requires the run-2 headings (a test).

```check
# The conductor runs this block before review.
$ npm run build --silent && node --test "dist/**/*.test.js"
prints # fail 0
$ npm run build --silent && node --test dist/phase4-driver.test.js
prints # fail 0
$ npm run build --silent && node trial/phase4/driver.mjs --validate
prints workflows valid, 0 invalid
needs the stepper checkout on main 491814f or later and /home/claude/.stepper-venv
```

## Reference

- spec.md § Story 5, § Interfaces (`trial/phase4/driver.mjs`, `trial/phase4/report.mjs`), § Decisions
  (out-of-coverage across targets; the run-2 report)
- `plans/trial-all-targets/followups.md` § 05 items 1 to 3, § 06 item 2 (read-only)
- `trial/phase4/judge.mjs` `readTarget()` (read-only)

## Answer

Work started at 38e16848294b966c6e17c0a4566083138cb2ab33. Test-only commit: 1330afb (`test(trial-run-2): 05 failing test`,
`src/phase4-driver.test.ts` only).

**Built**

- `trial/phase4/driver.mjs`:
  - `--validate` (alone; no lock, no settings, no spend). `validateAll()` goes over the wired targets in start order.
    For each it runs `node <PHASE4_STEPPER_MJS or trial/stepper.mjs> validate --spec <readTarget(t).spec> --name <t>
    <its workflows>`. The child's environment is judge.mjs's `CHILD_ENV` allowlist (copied as `VALIDATE_ENV`) plus
    `STEPPER_DIR` and `STEPPER_PYTHON`.
    - `parseValidate()` reads stdout. It wants one `<stem>: valid|invalid` per workflow, in order, with the indented
      lines under it, then totals that match.
    - It prints `<t>: <V> valid, <I> invalid`, then each invalid workflow (2 spaces) with its lines (4 spaces), and
      last `validate: <N> workflows valid, <I> invalid`. Exit 0 or 1.
    - A target that cannot be read, a validate exit other than 0/1, output it cannot parse, or an exit code that
      does not match the reports throws `Usage` (exit 2). The message names the command and gives the last 10 output
      lines, and no totals line is printed.
  - `main()`: every run that is neither `--status` nor `--rejudge` calls `validateAll()` right after `lock(s)` and
    before `drive()`, so it runs before the ledger catch-up and the marker handling. If anything is invalid, the driver
    stops with `Usage` (exit 2), starts no cell and writes no ledger line. The lock is released in the `finally`.
  - Lock re-check: each turn of the arm loop calls `lockMoved(s)`, which re-reads `driver.lock`. If the lock no
    longer holds this pid, the loop breaks, waits for the running arm runs and the judge queue, and does not rewrite
    all-runs.json. It prints `driver.lock now holds pid <p>; stopped starting cells` on stderr (or `is gone`,
    `holds no pid`, `cannot be read`) and returns 1.
  - A marker with `pid: null` gets the reason `the <arm> runner may never have started: the driver that was starting
    it at <t> is gone, recorded no pid for it, and no run.json was written; counted at its cell cap $X; if it never
    ran, delete <PHASE4_RESULTS>/runs/<cell>.json to let the cell run again`.
  - `startChild`: the log stream has an `error` listener. On the first error it records `could not write its log
    <logFile>: <message>`, logs it on stderr, stops the child with `stopChild(c, "SIGTERM")` (the arm's tree, or the
    judge with its usual grace) and stops writing the log. When the child closes, `finish` resolves with that text as
    `error`. The existing handling then records it:
    - an arm run with no run.json gets `arm_failed` (`infra: true`, cell cap, the text in `reason`);
    - a judge run gets `crash`.
  - `merge()` now copies `judged.crash` into the result as `crash` when there is one, so a judge result carries it
    (spec.md Story 5).
  - `RULE_WORKFLOWS` is exported, frozen, with the four targets from spec.md § Interfaces.
  - `outOfCoverage()`:
    - It returns a value for every `RULE_WORKFLOWS` target and null for any other.
    - `archiveWorkflowPassed` is renamed `ruleWorkflowPassed`.
    - `archivedField` (and so `approximated`) is inventory-only.
    - The new `stoppedAt` is `{ step, of, description }`, parsed by `FIRST_STEP` from a failed rule workflow's
      verdict, else null.
    - `declared && customWritten` gives `declared, failed at step <i> of <n>` when `stoppedAt` is known, else
      `declared, not working`.
  - The header comment covers `--validate`, the lock re-check, log errors, null-pid markers and the
    `4 x wired targets` count.
- `trial/phase4/report.mjs`:
  - It imports `RULE_WORKFLOWS` from driver.mjs. The `outOfCoverage.handling` metric's targets are its keys.
  - `get()` also accepts `outOfCoverage.stoppedAt`, in `SHOWN_ONLY`: shown in the table, never required by
    `--check`.
  - `--compare <file>` reads run 1's list (`readList`; unreadable gives exit 2) and switches to shape `RUN2`:
    - the run-2 title and the nine headings;
    - prose required under all of them but Results and Reproduce;
    - `## Cleanup needed` must say `estimated by reading`, as before.
  - The block gains `### Compared with run 1: per cell`: every old-target cell in start order, with acceptance,
    workflows, cost and time for run 1 and run 2. A cell missing from the run-1 file shows `—`, and a budget_stop
    cell shows `not run`.
  - It also gains `### Compared with run 1: per arm and model, the five old targets`: cells run, acceptance,
    workflows, total cost and total time, for run 1 and run 2.
  - With `--compare`, the out-of-coverage table becomes `### Rule targets: out-of-coverage handling`, covering every
    rule-target cell, with a `Failing step` column (`stoppedAt.description`, or `—`).
  - Without `--compare`, the block, title, headings and checks are as before.
  - Header comment updated.
- `src/phase4-driver.test.ts`:
  - `ORDER`/`TARGETS`/`CELLS` come from the driver's `startOrder(wiredTargets())`. Every "of 20" uses
    `CELLS.length`.
  - `RULE_WORKFLOWS` is written out on its own. `makeResult` gives the new `outOfCoverage` shape for rule targets.
    The metrics test checks `outOfCoverage.handling` on every wired rule target.
  - `fakeStepper()` answers `validate`: all valid, the stems listed as invalid, or exit 2. It records argv and
    `STEPPER_DIR`/`STEPPER_PYTHON`/`P4_TEST_SECRET`. `run` can refuse; the old inline refuse fake is now
    `fakeStepper({ runRefuses })`, because a fake that refuses everything would now refuse the validation too.
  - The empty `stepper/domains/http/register.py` and `fakePython()`'s `book` answer are kept.
  - 10 new cases, plus 2 rewritten outOfCoverage cases. Details under Proof.

**Proof** (after the last code edit)

- Unit tests: `npm run build --silent && node --test dist/phase4-driver.test.js` gives `# tests 36, # pass 36,
  # fail 0`. The new cases:
  - `--validate` exit 0: exactly the per-target lines and the totals; argv `validate --spec <reference spec> --name
    <t> <workflows>` per target, in start order; `STEPPER_DIR`/`STEPPER_PYTHON` passed and a non-allowlisted
    variable not passed; a live driver's lock left as it was; no ledger, no result. `--validate` together with any
    other flag exits 2.
  - `--validate` exit 1: the problems sit under `todo:` and the other targets are still validated. Exit 2: the
    stepper's message is passed on, with no `validate:` line.
  - A driver run with an invalid workflow, or with a stepper that cannot validate, exits 2. No arm runs, the ledger
    stays empty (even with a run.json the catch-up would count), no result is written and the lock is released.
    `--status` and `--rejudge` do not validate.
  - Lock taken over mid-run: exit 1 and the message on stderr only; one call; todo's run.json was waited for; books
    never started; the other pid's lock is untouched.
  - Null-pid marker: `arm_failed`, `may never have started`, `delete <resultPath>`, one ledger line at $1.25. After
    deleting the result, the cell runs.
  - Arm log is a folder: `arm_failed`, `infra: true`, `could not write its log <log>: EISDIR`, $1.25 estimated, no
    run.json, and the next cell is ok.
  - Judge log is a folder: `infra: true` and `crash` containing the text; the next cell is judged and carries no
    `crash`.
  - outOfCoverage: every value, plus `stoppedAt` and the `declared, failed at step 11 of 15` label for each rule
    target. The test description holds a quote and a parenthesis. It also checks no step, not run, a plain cell, a
    stub, and `approximated` (inventory only).
  - `RULE_WORKFLOWS` export.
  - `--compare`: the run-2 table, the out-of-coverage table, and the unchanged non-compare table.
  - At 1330afb the 12 new or changed cases failed on missing behaviour: unknown `--validate`/`--compare`, no lock
    check, the old null-pid reason, the driver crashing on EISDIR, `stoppedAt` undefined, no `RULE_WORKFLOWS`, no
    `Failing step`. The 24 existing cases passed.
- `npm run build --silent && node trial/phase4/driver.mjs --validate` on stepper 44b0d51 prints `todo: 1 valid,
  0 invalid` … `blog: 1 valid, 0 invalid` and `validate: 6 workflows valid, 0 invalid`, exit 0 (about 2.4 s).
- `report.mjs --check` without `--compare` behaves as before:
  - the existing report tests pass unchanged (20 cells with 5 wired targets, `report: 20 cells, every metric
    filled`);
  - a new assertion checks run 1's title and the 4-column inventory table with no `Failing step`;
  - run 1's real report still passes: `node trial/phase4/report.mjs --check` prints `report: 20 cells, every metric
    filled`, exit 0.
- `--compare` requires the run-2 headings: the `--compare` test drops the prose under each of the 7 headings that
  need it. Each drop fails, naming the heading. So does dropping `estimated by reading`, and the run-2 report fails
  without `--compare` (run 1's headings).
- The whole Test command: left to the conductor's gate.
- Extra: `node --test plans/trial-run-2/acceptance/story_5_the_driver_validates_before_it_spends.test.mjs` (real
  stepper, real seeded runner, fake claude) gives `# tests 17, # pass 17, # fail 0`. The ticket-05 edge cases in
  `edge_cases.test.mjs` give `# pass 5, # fail 0`. After the stdout-only parse change the five validate cases were
  re-run: 5/5. The stepper checkout is still 44b0d51, with only its old `?? stepper/sites/db/`.

**Decisions**

- The `Failing step` column and the all-rule-targets out-of-coverage table appear only with `--compare`. The ticket
  says both "the table gets a Failing step column" and "without `--compare`, the output is as before". A column in
  run 1's mode would change run 1's block, so `report.mjs --check` on `trial/REPORT-phase4.md` would fail now, with 5
  targets (it did in a first version). The metric itself covers every rule target in both modes. This differs from
  the failing-test commit, whose report case expected the column without `--compare`. That case was rewritten to
  `--compare`, and a non-compare assertion was added (the old 4-column table).
- `stoppedAt` is shown but not required (`SHOWN_ONLY`). Requiring it would fail `--check` on any result written
  before it existed, and the ticket only widens `handling`.
- A plain cell also gets `stoppedAt` when its rule workflow failed. It is read from the run, and the report's
  `Failing step` column shows it. The label for plain stays `plain`.
- `FIRST_STEP` takes the shortest description followed by two tokens (action, status) and then ` (`, `;` or the end.
  A description holding a quote passes. One holding `" <word> <word> (` mid-text would be cut there.
- On a lost lock, judges of arm runs that finished are still run (they cost nothing), and all-runs.json is not
  rewritten at the end. Published results still update it, as every publish does.
- A log-stream error waits for the stopped child to close before the run counts as finished. The marker stays
  accurate, and a run.json written before the stop is counted normally.
- `--validate` resolves no settings (`PHASE4_RUNS` is not needed).

**Shortcuts taken**

- `VALIDATE_ENV` copies judge.mjs's `CHILD_ENV` list instead of importing it: the judge is out of this ticket, and
  `CHILD_ENV` is not exported. If the judge's allowlist changes, change both, or export it from judge.mjs.
- Validation spawns one `trial/stepper.mjs validate` per target, and each one copies the stepper checkout: about
  2.4 s for 5 targets. A single call with all targets would need `stepper.mjs` to take several sites.

**For later tickets**

- 06 to 08: wiring a target needs nothing in driver or report. `--validate` and the pre-run check pick up its
  workflows. `RULE_WORKFLOWS` already names `booking_overlaps`, `orders_stock` and `projects_workflow`, and
  `src/phase4-driver.test.ts` derives its targets and checks `outOfCoverage.handling` on every wired rule target.
  Once a target is wired, run 1's `report.mjs --check` reports the new cells missing, as spec.md § Decisions says.
- 09:
  - Always pass `--report trial/REPORT-phase4-run2.md` with `--compare`. The default report is still
    `trial/REPORT-phase4.md`, and `--write --compare` without `--report` would replace run 1's block with the run-2
    tables.
  - Every driver run now validates first, so the stepper (`STEPPER_DIR`/`STEPPER_PYTHON`) must work before cell 1.
  - A crashed judge's result carries `crash`.
  - Write the prose under `## Out-of-coverage handling` from the `Failing step` column.
