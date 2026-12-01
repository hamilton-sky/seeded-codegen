# Validate before spending, close the driver's loose ends, and give the report its run-2 shape

Type: task
Status: open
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
