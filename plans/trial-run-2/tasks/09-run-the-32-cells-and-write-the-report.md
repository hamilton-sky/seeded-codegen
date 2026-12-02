# Run the 32 cells within $50 and write REPORT-phase4-run2.md

Type: task
Status: resolved
Blocked by: 01, 02, 03, 04, 05, 06, 07, 08
Test first: no
Level: 3
Acceptance: npm run build --silent && node --test plans/trial-run-2/acceptance/story_9_run_2_and_its_report.test.mjs
Floor: allow config, empty-catch, suppress, skip (only `trial/results-phase4-run2/artifacts/`: the agents' apps kept verbatim as evidence; the user's answer, 2026-12-01 18:17 UTC, same as run 1)
Touches: trial/results-phase4-run2/, trial/REPORT-phase4-run2.md, README.md, trial/phase4/run-seeded.mjs, trial/phase4/report.mjs, src/phase4-seeded.test.ts, src/phase4-driver.test.ts, src/web/stepper-tools.ts, src/web/stepper-tools.test.ts, trial/stepper.mjs, src/stepper-mjs.test.ts, src/web/samples.ts, src/web/pages.test.ts, src/render-golden.test.json, targets/orders/spec.json, src/web/render-stepper.ts, src/web/stepper-site.test.ts

This ticket builds spec.md § Story 9 and proves the bar (map.md). It spends the run's model budget:
about $15 to $30 is expected, and the driver starts no new cell past $50 recorded (the user's decision,
2026-12-01). It takes a few hours, so run it in the background and resume rather than restart. It changes
no code: anything that would need a change to the harness stops the ticket (step 3), as in run 1.

0. **Two follow-ups first (plan repair, before any money is spent).** These are the only code changes this
   ticket makes. Commit them as their own commit, with their tests, before step 1.
   - `trial/phase4/run-seeded.mjs`: in the custom-file loop, a regeneration that exits 3 with output starting
     `GATE FAILED (stepper validate)` (the stepper became unavailable or timed out after passing once) must end the
     arm as `gate_failed` with no retry, instead of going back to the model as a gate failure it cannot fix. A
     unit test in `src/phase4-seeded.test.ts` shows that case makes no further model call.
   - `trial/phase4/report.mjs`: `--compare` without `--report` is refused (exit 2, the usage line), so run 1's
     report can never be overwritten by run-2 tables. A unit test in `src/phase4-driver.test.ts` shows it.
   - The phase4 unit tests (`node --test dist/phase4-*.test.js` after `npm run build`) pass.
0b. **A harness race the first cells found (plan repair, 2026-12-02 01:40 UTC).** The first run of step 3 had
   `seeded-opus-todo` end `gate_failed` on `GATE FAILED (stepper validate): the site's poms/todo/__init__.py is
   already in /home/claude/playwright-stepper-framework`. The judge of `seeded-haiku-todo` was running
   `trial/stepper.mjs run`, which installs the site into the real stepper checkout, while the opus arm's generator
   ran `validate`, whose `makeCopy` (src/web/stepper-tools.ts) copies that live checkout. The model never saw a
   chance; this is a harness failure.
   - Fix: one cross-process lock per stepper checkout, shared by both. `trial/stepper.mjs` holds it from install to
     remove (run and install); `src/web/stepper-tools.ts` takes it only around its copy of the checkout (async wait
     in `inCopy`, before `makeCopy`). The lock path is derived from the resolved stepper folder outside it (for
     example under `os.tmpdir()`, named from a hash of the path), is created atomically (mkdir or `wx`), records the
     holder's pid, and is taken over when that pid is gone. A waiter gives up after a bounded time with a clear
     error (StepperUnavailable on the stepper-tools side). No behaviour changes when nothing else holds it.
   - Tests: in `src/web/stepper-tools.test.ts`, a held lock makes validate wait, and it proceeds once released; a
     lock whose pid is dead is taken over. In `src/stepper-mjs.test.ts`, run/install take and release the lock
     (including on failure). The phase4 and stepper unit tests pass.
   - Then the run resumes: the driver died in a container restart at about 01:34 UTC (interrupted cells have no
     result and are redone). `seeded-opus-todo`'s `gate_failed` result is a harness failure: move its result folder
     and run folder aside (never delete), named `.harness-race-<date>`, so the driver runs that cell again, and say
     so in the Answer and the report's run notes with its recorded spend. Before restarting, check no driver is
     running and the stepper checkout's `git status --porcelain` is empty.
0c. **A judge defect the complex targets found (plan repair, 2026-12-02 02:20 UTC).** The judge takes its screenshot
   sample rows from the *reference* app's `ui-pages.json` (judge.mjs: screenshots over `<out>/reference`). For a
   plain string field with a default, `sampleValue` (src/web/samples.ts) gives `<Label> <n>`, so the booking sample
   posts `status: "Status 1"`. An agent app that is stricter than the reference (status limited to active and
   cancelled, which requests.md describes) answers 400, and the judge records `screenshots 0/N` although acceptance,
   workflows and fits all passed (seeded-haiku-booking, seeded-haiku-orders, seeded-opus-orders,
   seeded-haiku-projects). The model is not at fault.
   - Fix: `sampleValue` gives a string field's `default` when it has one and is not unique or a date or email
     (a default is a value the spec itself accepts). A unit test shows it. Golden hashes may move only for a
     `ui-pages.json` whose spec has such a default; say which in the Answer.
   - Do it only once no driver is running (dist/ is rebuilt). Then `--rejudge` every cell whose screenshots
     failed on `could not create the sample rows` (no model call), and say which in the Answer and the report's
     run notes. A cell whose rows fail for another reason keeps its result.
   - A second judge artefact of the same kind: the orders reference gives `OrderLine` a `list` operation that
     requests.md never asks for, so the judge expects an `order-lines` list page (2 of 30 screenshots) that both
     plain orders apps and both seeded orders specs rightly leave out (plain-haiku-orders and plain-opus-orders
     scored 28/30 on exactly that page). Drop `"list"` from `OrderLine` in `targets/orders/spec.json`; then
     `node trial/accept-backend.mjs orders` and `node trial/accept-ui.mjs orders` still pass, the phase4 and
     requests unit tests pass, and every orders cell is rejudged with the rest.
1. **Before spending.**
   - `node trial/phase4/run-plain.mjs --probe` prints `isolation: ok`, and
     `node trial/phase4/run-plain.mjs --smoke` prints `smoke: ok`.
   - `node trial/phase4/driver.mjs --validate` prints `validate: 9 workflows valid, 0 invalid`.
   - The stepper checkout holds no install (no out/stepper-installed.json), its
     `git status --porcelain` is empty, and its `git rev-parse HEAD` is written in the Answer. Do not pull
     during the run.
2. **A fresh runs folder.** `/home/claude/trial-phase4-run2` must hold no `plain/` or `seeded/`, and
   `trial/results-phase4-run2/` must not exist. If either holds anything, move the runs folder aside to
   `/home/claude/trial-phase4-run2.old-<date>` (never delete it) and say so with its `spend.jsonl` sum.
   Run 1's `/home/claude/trial-phase4` and `trial/results-phase4/` are never touched. Then
   `PHASE4_RUNS=/home/claude/trial-phase4-run2 PHASE4_RESULTS=trial/results-phase4-run2 node trial/phase4/driver.mjs --status`
   prints `phase4: 0 of 32 cells have a result`.
3. **The run.**
   `PHASE4_RUNS=/home/claude/trial-phase4-run2 PHASE4_RESULTS=trial/results-phase4-run2 PHASE4_MAX_TOTAL_USD=50 node trial/phase4/driver.mjs`
   with `setsid nohup`, until `--status` prints `phase4: 32 of 32 cells have a result`. One run per cell;
   there is no rerun of an arm.
   - A result with `infra: true` is judged again with `--rejudge <cell>` (no model call), after clearing
     a cause that needs no code change.
   - Stop, set the ticket blocked, and ask in these cases:
     - an arm failed for a harness reason (`isolation_unavailable`, a rate limit, an outage, the CLI not
       starting);
     - a judge cause needs a code change;
     - the stepper refuses a judge workflow.
   - `budget_stop` results stay: going past $50 needs the user's say.
   - After the last cell, run the host sign-in check `claude -p "Reply with OK." --model claude-haiku-5-5 --output-format json`
     once.
4. **The report.**
   `PHASE4_RESULTS=trial/results-phase4-run2 node trial/phase4/report.mjs --write --report trial/REPORT-phase4-run2.md --compare trial/results-phase4/all-runs.json`.
   Then write the prose under the run-2 headings (spec.md § Interfaces), in the manner of
   `trial/REPORT-phase4.md`:
   - **Verdict.**
   - **Fixes since run 1.** One line per run 1 finding, each fixed (where) or explained (why):
     - What the numbers leave out 1 to 5 (`delta`/204, fits the stack, screenshots and dark values, the
       contract, liveness);
     - the hooks.ts prompt;
     - the followups the brief lists, including the judge refusal's first line, which was already fixed
       before this run (map.md).
   - **Compared with run 1.** Read from the generated table. Say what changed in the inputs: the requests
     name everything, the contract is fixed, the seeded prompt shows types and the book, the house spec
     gained `format: "date"` and `values` (ticket 06), and the stepper moved.
   - **Complex targets.** Per arm and model: what passed, and which seeded cells declared hooks or
     actions, wrote custom files, and passed the rule workflow. Quote `artifacts/`. Say how many seeded
     cells added `checks`, and that they were never scored.
   - **Out-of-coverage handling**, across the four rule targets, using each label's failing step.
   - **Cleanup needed**, as run 1 did it: per cell, the lines a reviewer holding the app to the request
     and to `HOUSE-STACK.md` would change, add or delete, each **estimated by reading** the app or custom
     file and said to be so. Read `artifacts/` for all 32 cells; a `budget_stop` cell or one with no app
     gets `—` and why.
   - **What the numbers leave out.** The same limits as run 1 (isolation, judge-time code, sample size),
     plus:
     - the seeded prompt's book chapters and schemas, which plain does not get;
     - the input-token change against run 1;
     - that run 1's `report.mjs --check` now expects 32 cells.
   - **Reproduce.**
5. **README.** Beside the `trial/REPORT-phase4.md` link, add one line linking
   the new `trial/REPORT-phase4-run2.md`.
6. **Secret scan,** just before the commit, over `trial/results-phase4-run2/`, the report and `README.md`,
   as run 1 did:
   - no files named `.oauth_token`, `.credentials.json`, `.session_ingress_token`, `*.pem`, `.env*` or
     `.npmrc`;
   - no `sk-ant-`, `gh[pousr]_`, `AKIA` or private-key header;
   - no symlinks.

   Never read the sign-in token file to compare bytes.

Run 2's PR merges only once GitHub Actions CI (`.github/workflows/ci.yml`: unit, accept:backend,
accept:ui on the pinned stepper commit, accept:regen) is green on it (the brief, "Also decided"). The
conductor reads the checks from the PR; this ticket's own checks are the local equivalents below.


0d. **A dead smoke check step 0c made (plan repair, 2026-12-02 06:45 UTC, from the review of 09).** `editValue`
   (src/web/render-stepper.ts) calls `sampleValue(text, 2, r)`, which since 0c gives a non-unique text field's
   `default`. For a resource whose first editable text field has a string default, the smoke workflow then edits the
   field to the value the row already has, and the `assert_detail` after it cannot fail.
   - Fix: `editValue` returns a value that differs from the row's current value. A unit test in
     `src/web/stepper-site.test.ts` shows the smoke edit of such a field changes it (and fails on the 0c code).
   - No rejudge: no shipped target has such a field on a resource with `update`.

## Not in this ticket

- Changing the generator, the targets, the acceptance files or the workflows because an arm failed: out
  of scope; the report says what failed and why.
- A second run of any cell: out of scope (one run per cell).
- Editing `trial/REPORT-phase4.md` or `trial/results-phase4/`: out of scope.

## Done when

- `node trial/phase4/driver.mjs --validate` prints `validate: 9 workflows valid, 0 invalid`.
- `--status` with the run-2 folders prints `phase4: 32 of 32 cells have a result`.
- `report.mjs --check` with `--compare` prints `report: 32 cells, every metric filled`.
- `npm run accept:ui` prints `accept:ui: 9 workflows passed, 0 failed`; `npm run accept:backend` prints
  `passed, 0 failed`; and the unit tests pass.
- The secret scan finds nothing, and every run 1 finding is under `## Fixes since run 1` (the reviewer
  checks it against `trial/REPORT-phase4.md` and the brief's fix list).

```check
# The conductor runs this block before review.
$ node trial/phase4/driver.mjs --validate
prints validate: 9 workflows valid, 0 invalid
needs the stepper checkout on main 491814f or later and /home/claude/.stepper-venv
$ PHASE4_RUNS=/home/claude/trial-phase4-run2 PHASE4_RESULTS=trial/results-phase4-run2 node trial/phase4/driver.mjs --status
prints phase4: 32 of 32 cells have a result
$ PHASE4_RESULTS=trial/results-phase4-run2 node trial/phase4/report.mjs --check --report trial/REPORT-phase4-run2.md --compare trial/results-phase4/all-runs.json
prints report: 32 cells, every metric filled
$ npm run accept:ui --silent
prints accept:ui: 9 workflows passed, 0 failed
needs the network, the stepper checkout, /home/claude/.stepper-venv and the browser at /opt/pw-browsers/chromium
$ npm run accept:backend --silent
prints passed, 0 failed
needs the network
$ npm run build --silent && node --test "dist/**/*.test.js"
prints # fail 0
$ grep -rlE "sk-ant-|gh[pousr]_[A-Za-z0-9]{20,}|AKIA[0-9A-Z]{16}|-----BEGIN [A-Z ]*PRIVATE KEY" trial/results-phase4-run2 trial/REPORT-phase4-run2.md README.md
exit 1
$ test -z "$(find trial/results-phase4-run2 \( -name .oauth_token -o -name .credentials.json -o -name .session_ingress_token -o -name '*.pem' -o -name '.env*' -o -name .npmrc -o -type l \) -print)" && echo scan-clean
prints scan-clean
```

## Reference

- spec.md § Goal and the bar, § Story 9, § Risks; map.md § Destination (the bar)
- `trial/REPORT-phase4.md` and `plans/trial-all-targets/tasks/06-run-the-trial-and-write-the-report.md`
  (read-only: run 1's report and how it was run)
- The brief's fix list (spec.md § Scope)

## Answer

Work started at 45fb838 (HEAD was 45ff3aa, the first plan repair). The ticket was reopened and claimed again
after each of three plan repairs (0b, 0c). Commits: cf50495 (step 0), 1dd50aa (0b), 0826a9e (0c), and this
one (results, report, README).

**Built**

- Step 0 (cf50495):
  - `trial/phase4/run-seeded.mjs`: a regeneration in the custom-file loop that exits 3 with output starting
    `GATE FAILED (stepper validate)` ends the arm `gate_failed`, with no retry.
  - `trial/phase4/report.mjs`: `--compare` without `--report` exits 2 with the usage line.
  - Tests in `src/phase4-seeded.test.ts` and `src/phase4-driver.test.ts`; both fail on the old code.
- Step 0b (1dd50aa): one cross-process lock per stepper checkout.
  - `src/web/stepper-tools.ts` adds `acquireStepperLock` and `stepperLockPath`. The lock file sits beside the
    checkout, `.<name>.stepper-lock`, named from its real path. It is published whole with `link()`, holds the
    holder's pid, is taken over when that pid is gone, and is released on exit. A waiter gives up after
    `STEPPER_LOCK_WAIT_MS` (default 20 min) with `StepperUnavailable`. `inCopy` holds it only around the copy.
  - `trial/stepper.mjs`: `run` holds it from before install (or the sandbox copy) to remove; `install` and
    `remove` hold it for their own work, `check` while it copies the sandbox. Giving up is exit 2.
  - Tests: 3 in `src/web/stepper-tools.test.ts`, 2 in `src/stepper-mjs.test.ts`.
- Step 0c (0826a9e):
  - `src/web/samples.ts` `sampleValue`: a text field's `default` when it has one and is not unique (date and
    email keep their own samples). Test in `src/web/pages.test.ts`.
  - `targets/orders/spec.json`: `OrderLine` without `"list"`.
  - No golden hash moved: none of the five golden specs has such a default.
- This commit:
  - `trial/results-phase4-run2/` (32 results, `all-runs.json`, artifacts, screenshots, and the two
    moved-aside folders `.harness-race-2026-12-02/` and `.restart-killed-2026-12-02/`);
  - `trial/REPORT-phase4-run2.md`;
  - one line in `README.md`.

**Proof** (all run fresh after the last code edit, stepper checkout at
`44b0d51ef7767fe6a895d37802a374c22ef2058c`, `git status --porcelain` empty, no install record)

- `node trial/phase4/driver.mjs --validate` prints `validate: 9 workflows valid, 0 invalid`.
- `PHASE4_RUNS=/home/claude/trial-phase4-run2 PHASE4_RESULTS=trial/results-phase4-run2 node trial/phase4/driver.mjs --status`
  prints `phase4: 32 of 32 cells have a result`.
  - No result is `infra` and none is `budget_stop`, so step 3's `--rejudge` of infra results had nothing to
    do.
  - The 0c rejudge covered 8 cells: the 6 seeded booking/orders/projects cells, whose judge logs all say
    `could not create the sample rows: POST ... answered 400`, plus both plain orders cells. The before and
    after table is in the report's run notes.
- `PHASE4_RESULTS=trial/results-phase4-run2 node trial/phase4/report.mjs --check --report trial/REPORT-phase4-run2.md --compare trial/results-phase4/all-runs.json`
  prints `report: 32 cells, every metric filled`.
- `npm run accept:ui --silent`: `accept:ui: 9 workflows passed, 0 failed, 136 screenshots`.
  `npm run accept:backend --silent`: `66 passed, 0 failed`.
  Unit tests: the whole `npm run build && node --test "dist/**/*.test.js"` gives `# tests 516`, `# pass 516`,
  `# fail 0`. The suites touched:
  - phase4 134/134;
  - stepper-tools and stepper-mjs 36/36;
  - pages, golden and requests 55/55;
  - phase4 plus web 256/256;
  - build 23/23.
- The secret scan finds nothing:
  - the `grep -rlE "sk-ant-|gh[pousr]_...|AKIA...|-----BEGIN ... PRIVATE KEY"` over `trial/results-phase4-run2`,
    the report and `README.md` exits 1;
  - the `find` for token, credential, `.pem`, `.env*` and `.npmrc` files and symlinks prints `scan-clean`;
  - a looser `grep -rlE "sk-ant|oauth|ingress_token|credentials\.json"` over the results finds nothing.

  Every run 1 finding is under `## Fixes since run 1`: What the numbers leave out 1 to 5, the hooks.ts
  prompt, and the six follow-ups of spec.md § Scope, the judge refusal's first line marked explained.
- Step 1 before spending: `isolation: ok`; `smoke: ok cost=0.00087956`. The stepper checkout's one untracked
  leftover, `stepper/sites/db/`, was moved by the conductor to `/home/claude/stepper-sites-db.old-2026-12-02`,
  leaving its porcelain empty.
- Step 2: neither run-2 folder existed, so nothing was moved aside; `--status` printed
  `phase4: 0 of 32 cells have a result`.
- Step 3's host sign-in check after the last cell: `claude -p "Reply with OK." --model claude-haiku-5-5
  --output-format json` gave `subtype success`, `is_error false`, `result OK`.
- The ticket's Acceptance command (`story_9_run_2_and_its_report.test.mjs`), before this commit: 5 of 7
  pass. "is committed" fails only because the results were not yet committed.
  - "the 32 cells ran in the start order" fails, and will keep failing. It sorts the counted results by
    `startedAt`, and the six cells rerun at 02:32 after the container restarts start last.
  - A second, smaller cause: a seeded runner sets its `startedAt` after reading the book, so
    seeded-haiku-contacts (01:53:13) sorts after plain-opus-contacts (01:53:09). Yet
    `/home/claude/trial-phase4-run2/driver.out` shows the driver started it first.
  - Every driver launch started its cells in the start order (its `start <cell>` lines). The acceptance file
    may not be changed, and a rerun to fix the order is out of scope. A human has to judge this one.

**Run notes** (the report says the same, plainly)

- A harness race made seeded-opus-todo's first run `gate_failed` ($0.18 recorded). It is kept in
  `trial/results-phase4-run2/.harness-race-2026-12-02/` and `/home/claude/trial-phase4-run2/.harness-race-2026-12-02/`.
- Two container restarts killed six arm runs, each counted at its cap: $20.00 estimated, as `arm_failed`.
  - The six were plain-haiku-todo, plain-opus-todo, plain-haiku-books, seeded-opus-todo, plain-opus-books
    and seeded-opus-books.
  - Their results are in `trial/results-phase4-run2/.restart-killed-2026-12-02/runs/`. Their run folders
    and arm logs are in `/home/claude/trial-phase4-run2/.restart-killed-2026-12-02/`.
  - The six were rerun once from 02:32 UTC with no driver running, on the conductor's instruction.
- Ledger: $34.46, of which $20.00 is estimated and $14.46 recorded (the 32 counted runs $14.28, plus the
  race run). The last six started at $32.08 recorded; the cap never refused a cell.

**Decisions**

- The checkout lock sits beside the checkout, not under `os.tmpdir()`. The tests change TMPDIR, and
  the processes that must meet on the lock (generator, judge, driver) do not all pass TMPDIR the same way. A
  fixed path derived from the real path cannot miss.
- `sampleValue` applies the default for every row, not only row 1, so a second sample row stays acceptable
  to a strict app too. Side effect: `render-stepper.ts` `editValue` uses `sampleValue(f, 2)` for an edit
  that should differ. For booking, whose only editable plain string is `status`, the reference site's own
  smoke workflow now "edits" status to the same `active`. That workflow is never run or scored here, and
  `render-stepper.ts` is outside Touches.
- The moved-aside results stay under `trial/results-phase4-run2/` as evidence the report cites. They sit in
  dot folders that neither the driver nor the report reads. The moved-aside run folders sit outside
  `<PHASE4_RUNS>/plain|seeded/`, so `allRunFiles` never mistakes them for cells.
- seeded-haiku-inventory's archive failure is reported as a request ambiguity as well as a model choice.
  `requests.md` says "archive an item that is no longer stocked", and the judge workflow archives an item
  holding 15. Nothing was changed: changing a target because an arm failed is out of scope.

**Shortcuts taken**

- The plain apps' cleanup estimates come from their imports, page files, stylesheets and the judge's
  failure output, not from reading every line of every page. That is said in the report. Worth a line-by-line
  read only if those numbers are ever used for more than order of magnitude.

**For later tickets**

- The acceptance check on start order (above) cannot pass for this run as made. Either the human accepts
  it with the driver log as evidence, or the test reads the driver's start lines instead of `startedAt`.
- Run 1's `report.mjs --check` (no `--compare`) now reports 20 of 32 cells, because the wired targets grew.
  That is said in the report's What the numbers leave out. It is not a regression.
- `requests.md` for inventory: "no longer stocked" should say whether the item may hold stock when archived.
- Not ticketed: the seeded loop does not notice a custom file exporting an action handler the spec never
  declares (seeded-opus-booking). A gate warning for unused exports in `*.custom.ts` would have caught it.

**After the fourth plan repair** (27f02be, the user's choice on the decision card): story 9's start-order check
leaves out the six documented reruns and allows 30 s of runner timestamp skew. `node --test --test-name-pattern="start order" plans/trial-run-2/acceptance/story_9_run_2_and_its_report.test.mjs`
gives `# pass 1`, `# fail 0`. No code changed.


**Review fixes** (round 1; step 0d is the plan repair for finding 1)

1. major, the dead smoke edit: `editValue` (src/web/render-stepper.ts) appends ` 2` when the second sample is
   the value the row already has (a non-unique text field's default). New test in `src/web/stepper-site.test.ts`
   (a Note whose title defaults to "Untitled", with update): it failed on the 0c code (`expected: 'Untitled'`,
   `actual: 'Untitled'`) and passes now; the edit gives "Untitled 2" and the `assert_detail` after it checks that.
   No golden hash moved.
2. minor, the three-taker lock race: a stale lock is now taken over only under a second lock,
   `<lock>.takeover`, published with `link()` like the lock. Under it the taker reads the holder again and removes
   the lock only if that holder is still dead, so a live holder's lock is never moved. A live guard is waited for
   like a live lock; a guard left by a dead pid is cleared. Two new tests in `src/web/stepper-tools.test.ts`.
3. minor, explicit `install`: the `trial/stepper.mjs` header now says an explicit install does not hold the lock
   until the matching remove, and to use `run` (as the judge does) when another process may copy the checkout.
4. minor, `--compare` onto run 1's report: `report.mjs` also refuses `--report` naming
   `trial/REPORT-phase4.md` (by any spelling, resolved) together with `--compare`, exit 2 with the usage line.
   The existing refusal test in `src/phase4-driver.test.ts` now covers three spellings.
5. minor, a first-generation stepper-validate failure stays `gate_failed`, not infra. Kept deliberately: on the
   first generation the checks being validated are the model's own spec `checks`, so a refusal there is usually
   the model's to own. The harness race that made it the harness's fault once is fixed by the lock (0b), and the
   report's run notes keep that race result aside and say so.

Proof: `npm run build --silent && node --test "dist/**/*.test.js"` gives `# tests 519`, `# pass 519`,
`# fail 0`.
## Review findings (round 1, single review)

SPEC
- `driver.mjs --validate` prints `validate: 9 workflows valid, 0 invalid`: MET (conductor)
- `--status` with the run-2 folders prints `phase4: 32 of 32 cells have a result`: MET (conductor)
- `report.mjs --check --compare` prints `report: 32 cells, every metric filled`: MET (conductor)
- `accept:ui` 9 passed, 0 failed; `accept:backend` passed, 0 failed; unit tests `# fail 0`: MET (conductor)
- Secret scan finds nothing: MET (conductor)
- Every run 1 finding is under `## Fixes since run 1`: MET
- scope: OK
- test first: n/a (`Test first: no`)

QUALITY
1. major src/web/samples.ts (affects src/web/render-stepper.ts `editValue`): the new rule, "a non-unique text field with a default samples as its default", also feeds `editValue`, which promises a value that differs from `current` and calls `sampleValue(text, 2, r)`. For a resource whose first editable text field has a string default, rows 1 and 2 get the same value, so the generated smoke workflow edits the field to the value it already has and the following `assert_detail` cannot fail (reproduced: `title: string, default "Untitled"` with update gives `demo_edit {"title":"Untitled"}` then `demo_assert_detail {"title":"Untitled"}`; before, "Title 2"). Fix: have `editValue` pick a value that really differs, or keep the default only for ui-pages / sample rows; add a test showing the smoke edit changes the value.
2. minor src/web/stepper-tools.ts `tryLock`: the stale-lock takeover can lose a live lock when three processes race (B renames A's fresh lock aside, C links into the gap, B's re-link fails EEXIST and is ignored). Fix: re-check the file after taking the lock, or take over through one compare-and-rename on the dead holder's exact content.
3. minor trial/stepper.mjs: explicit `install` holds the lock only while it installs, not from install to remove. Fix: say so in the header, or refuse validate copies while out/stepper-installed.json exists.
4. minor trial/phase4/report.mjs: `--compare ... --report trial/REPORT-phase4.md` would still overwrite run 1's report. Fix: also refuse when the resolved `--report` equals `DEFAULT_REPORT` together with `--compare`.
5. minor trial/phase4/run-seeded.mjs: a stepper-validate failure on the first generation is still recorded as `gate_failed` with `infra: false`. Fix: mark a `GATE FAILED (stepper validate)` outcome as infra, or note it in followups.

REVIEW: FAIL
