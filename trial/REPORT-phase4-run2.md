# Phase 4 trial report, run 2: the house stack, a plain agent against the seeded generator

Run on 2026-12-02. 8 targets (todo, books, contacts, inventory, blog, and the new booking, orders and
projects), 2 arms (plain agent, seeded generator), 2 models (Haiku 5.5, Opus 5.5): 32 cells, all with a
counted result. The judge ran on playwright-stepper-framework main `44b0d51ef7767fe6a895d37802a374c22ef2058c`,
which was not pulled during the run. The spend ledger records $34.46 of the $50 limit, but $20.00 of that is
the cap counted for six runs killed by two container restarts. Real recorded spend is $14.46, and $14.28 of it
went into the 32 counted runs (run notes, under Results). No cell was stopped by the budget, and no judge
result is `infra`.

## Verdict

On the eight targets, three of them with real rules in the backend, the seeded generator again cost and
took far less than the plain agent: **a third of the cost and a seventh of the time with Opus, two fifths of
the cost and a quarter of the time with Haiku**. With Haiku it also delivered far more.

- **Haiku.** Seeded Haiku fully passed 7 of 8 cells for $0.16 in all (66 of 66 acceptance checks, 8 of 9
  workflows, every app fits the stack). Plain Haiku fully passed 2 of 8 for $0.38, with the same 66 of 66
  acceptance checks.
  - Six of plain Haiku's eight apps fail their own typecheck, tests or build.
  - Its books app has no UI at all.
  - None of its UIs builds pages from panel-frame-ui's components.
- **Opus.** Plain Opus is the most correct arm: 8 of 8 cells, 66 of 66 and 9 of 9, for $10.51 and an
  average of 354 s a cell. Seeded Opus fully passed 7 of 8 (64 of 66, 8 of 9) for $3.24 at 50 s a cell.

Run 1's fixes did what they were for. On the five old targets every arm now passes 27 of 27 acceptance
checks (run 1: 17, 26, 26 and 26). The inventory `delta`, the 204 of a delete, the liveness check and
the dark values no longer cost anyone a check.

The complex targets did not break the seeded arm. All six seeded cells on booking, orders and projects
declared the hooks and actions the rules need and wrote working custom files for them. Five of the six pass
every check. The one that does not, seeded Opus on booking, wrote a correct `cancel` handler but left
`cancel` out of the spec's actions, so the route never existed. Across all 16 seeded cells, the two
failures are both a spec and its custom file disagreeing with the request, not a rule the spec could not
express:
- seeded Opus booking, above;
- seeded Haiku inventory, which reads "archive an item that is no longer stocked" as "only at quantity 0"
  (a fair reading the judge workflow does not share; see Out-of-coverage handling).

## Fixes since run 1

Every finding of run 1 (`trial/REPORT-phase4.md`) and every follow-up the brief lists (spec.md § Scope),
fixed or explained:

- **What the numbers leave out 1, two answers the request does not give (`delta`, 204).** Fixed in
  `targets/*/requests.md`: inventory says "the amount under `delta`" and every target says "A delete that
  succeeds answers 204 with no body". `src/phase4-requests.test.ts` holds every wired target's request to
  naming every field, query parameter, `/segment` and status its checks use (ticket 03). Run 2: no cell
  lost a check to either; every plain and seeded app answers 204.
- **2, "Fits the stack" is narrower than its name.** Explained, not changed: it is still the dependencies
  plus the app's own typecheck, tests and build. It still does not see whether the pages use
  panel-frame-ui's components. This report reads that by hand (Cleanup needed), and plain Haiku's UIs still
  do not use them.
- **3, screenshots and dark values.** Fixed in `trial/phase4/UI-CONTRACT.md`: it now says panel-frame-ui
  ships light values only and that the app supplies `:root[data-theme="dark"]` (ticket 03). Run 2: every
  plain app with a UI supplies dark values. Checked by eye: plain Opus and plain Haiku todo `todos-list-dark.png` are
  dark.
- **4, the UI contract and the page objects.** Fixed in `UI-CONTRACT.md` (ticket 03):
  - moves are in-page ("Never a full page load such as `window.location.assign(...)`");
  - the counter example is the neutral `score` with `points`, not inventory's `adjust`/`amount`.
  Run 2: no plain app calls `location.assign` or sets `location.href`, and no workflow failed on a lost
  page.
- **5, the liveness check.** Fixed in `trial/acceptance/harness.mjs` (ticket 03): `startApp(dir, readyPath)`
  judges the app started on `GET <readyPath>` of the API, without following redirects. Run 2: plain Haiku
  contacts' UI root still misbehaves (its own test "redirects / to /ui/" fails), and it now scores 5 of 5
  API checks.
- **The `hooks.ts` prompt.** Fixed in `trial/phase4/run-seeded.mjs` `appContext()` (ticket 04). The
  custom-file and gate prompts show the app's `hooks.ts` (`Change`, `HookContext`), `HttpError`'s export
  line, every module a stub imports and every `src/db/<x>-schema.ts`. `src/backend/render-custom.ts` imports
  `HttpError` in every stub with a `before*` hook. Run 2: every seeded custom file uses `change.op`,
  `change.input` and `ctx.db` as typed, with no shape-guessing like run 1's `titleOfChange`. The two gate
  retries were drizzle's `returning()` row typed as possibly undefined, fixed by the model on the retry.
- **Follow-up: driver lock re-check.** Fixed in `trial/phase4/driver.mjs` (`lockMoved`, ticket 05): before
  each arm start the driver checks `driver.lock` still holds its pid.
- **Follow-up: the null-pid marker reason.** Fixed in `driver.mjs` (ticket 05): the reason says the runner
  may never have started and that deleting the result lets the cell run again.
- **Follow-up: the log stream error listener.** Fixed in `driver.mjs` `startChild` (ticket 05): a log that
  cannot be written stops the child and fails its run with "could not write its log".
- **Follow-up: the judge refusal's first line.** Explained: it was already fixed before this run
  (`trial/phase4/judge.mjs` `workflows()` takes `firstLine` of a refusal; map.md).
- **Follow-up: the run-seeded stdout cut note.** Fixed in `run-seeded.mjs` `generate()` (ticket 05): a
  generator stdout cut to its tail adds a note to the reason that stub paths may be missing. No run 2 cell
  hit it.
- **Follow-up: the out-of-coverage label.** Fixed in `driver.mjs` (ticket 05): `outOfCoverage` carries
  `ruleWorkflowPassed` and `stoppedAt`. A declared rule whose workflow failed is labelled `declared, failed
  at step <i> of <n>`, and the report's table shows the failing step. Run 1's seeded-opus-inventory (failed
  only on the field name) would no longer read "declared, not working".

## Results

<!-- phase4:tables:begin -->
Generated by `node trial/phase4/report.mjs --write` from `all-runs.json` (32 results); write the prose around this block, not in it. A cost marked est. includes a call that left no cost and is counted at its per-call cap.

### Per arm and model

| Arm | Model | Cells run | Workflows passed | Acceptance passed | Fits the stack | Total cost | Avg cost / cell | Avg time / cell | Avg output tokens | Retries |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Plain agent | Haiku 5.5 | 8 of 8 | 8 / 9 | 66 / 66 | 2 of 8 | $0.3825 | $0.0478 | 219 s | 57,513 | n/a |
| Seeded generator | Haiku 5.5 | 8 of 8 | 8 / 9 | 66 / 66 | 8 of 8 | $0.1552 | $0.0194 | 57 s | 4,744 | 6 |
| Plain agent | Opus 5.5 | 8 of 8 | 9 / 9 | 66 / 66 | 8 of 8 | $10.5075 | $1.3134 | 354 s | 26,663 | n/a |
| Seeded generator | Opus 5.5 | 8 of 8 | 8 / 9 | 64 / 66 | 8 of 8 | $3.2361 | $0.4045 | 50 s | 2,341 | 2 |

### Per cell

| Cell | Status | Acceptance | Workflows | Fits the stack | Cost | Time | Output tokens | Turns | Retries | Screenshots | Reason |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| plain-haiku-todo | ok | 6 / 6 | 1 / 1 | no: typecheck, test | $0.0380 | 177 s | 46,627 | 32 | n/a | [12 of 12](results-phase4-run2/screenshots/plain-haiku-todo/) | typecheck: exit 2 |
| seeded-haiku-todo | ok | 6 / 6 | 1 / 1 | yes | $0.0145 | 49 s | 2,394 | 4 | 0 | [12 of 12](results-phase4-run2/screenshots/seeded-haiku-todo/) | all checks passed |
| plain-opus-todo | ok | 6 / 6 | 1 / 1 | yes | $0.9860 | 203 s | 22,250 | 50 | n/a | [12 of 12](results-phase4-run2/screenshots/plain-opus-todo/) | all checks passed |
| seeded-opus-todo | ok | 6 / 6 | 1 / 1 | yes | $0.2593 | 49 s | 2,112 | 5 | 0 | [12 of 12](results-phase4-run2/screenshots/seeded-opus-todo/) | all checks passed |
| plain-haiku-books | ok | 6 / 6 | 0 / 1 | no: build, typecheck | $0.0185 | 85 s | 21,567 | 20 | n/a | no screenshots | books_catalog: 1 failed of 46 steps; first: step 1 of 46 "UI: every field is required — a blank title is refused" books_create failed (books_create: open_new()… |
| seeded-haiku-books | ok | 6 / 6 | 1 / 1 | yes | $0.0033 | 59 s | 581 | 2 | 0 | [12 of 12](results-phase4-run2/screenshots/seeded-haiku-books/) | all checks passed |
| plain-opus-books | ok | 6 / 6 | 1 / 1 | yes | $1.0532 | 231 s | 25,360 | 56 | n/a | [12 of 12](results-phase4-run2/screenshots/plain-opus-books/) | all checks passed |
| seeded-opus-books | ok | 6 / 6 | 1 / 1 | yes | $0.0237 | 22 s | 624 | 2 | 0 | [12 of 12](results-phase4-run2/screenshots/seeded-opus-books/) | all checks passed |
| plain-haiku-contacts | ok | 5 / 5 | 1 / 1 | no: test | $0.0371 | 184 s | 48,615 | 24 | n/a | [10 of 10](results-phase4-run2/screenshots/plain-haiku-contacts/) | test: exit 1 |
| seeded-haiku-contacts | ok | 5 / 5 | 1 / 1 | yes | $0.0112 | 48 s | 1,942 | 4 | 0 | [10 of 10](results-phase4-run2/screenshots/seeded-haiku-contacts/) | all checks passed |
| plain-opus-contacts | ok | 5 / 5 | 1 / 1 | yes | $1.3805 | 818 s | 75 | 1 | n/a | [10 of 10](results-phase4-run2/screenshots/plain-opus-contacts/) | all checks passed |
| seeded-opus-contacts | ok | 5 / 5 | 1 / 1 | yes | $0.4441 | 52 s | 1,746 | 4 | 0 | [10 of 10](results-phase4-run2/screenshots/seeded-opus-contacts/) | all checks passed |
| plain-haiku-inventory | ok | 5 / 5 | 2 / 2 | no: typecheck | $0.0451 | 218 s | 57,178 | 27 | n/a | [12 of 12](results-phase4-run2/screenshots/plain-haiku-inventory/) | typecheck: exit 2 |
| seeded-haiku-inventory | ok | 5 / 5 | 1 / 2 | yes | $0.0126 | 45 s | 3,718 | 4 | 0 | [12 of 12](results-phase4-run2/screenshots/seeded-haiku-inventory/) | inventory_archive: 1 failed of 15 steps; first: step 5 of 15 "UI: archive the item" inventory_action failed (inventory_action: archive was refused: item is sti… |
| plain-opus-inventory | ok | 5 / 5 | 2 / 2 | yes | $1.1468 | 286 s | 26,619 | 55 | n/a | [12 of 12](results-phase4-run2/screenshots/plain-opus-inventory/) | all checks passed |
| seeded-opus-inventory | ok | 5 / 5 | 2 / 2 | yes | $0.4619 | 51 s | 2,110 | 4 | 0 | [12 of 12](results-phase4-run2/screenshots/seeded-opus-inventory/) | all checks passed |
| plain-haiku-blog | ok | 5 / 5 | 1 / 1 | yes | $0.0537 | 258 s | 69,084 | 34 | n/a | [22 of 22](results-phase4-run2/screenshots/plain-haiku-blog/) | all checks passed |
| seeded-haiku-blog | ok | 5 / 5 | 1 / 1 | yes | $0.0187 | 46 s | 4,102 | 6 | 1 | [22 of 22](results-phase4-run2/screenshots/seeded-haiku-blog/) | all checks passed |
| plain-opus-blog | ok | 5 / 5 | 1 / 1 | yes | $1.3474 | 272 s | 30,939 | 61 | n/a | [22 of 22](results-phase4-run2/screenshots/plain-opus-blog/) | all checks passed |
| seeded-opus-blog | ok | 5 / 5 | 1 / 1 | yes | $0.1412 | 25 s | 999 | 2 | 0 | [22 of 22](results-phase4-run2/screenshots/seeded-opus-blog/) | all checks passed |
| plain-haiku-booking | ok | 11 / 11 | 1 / 1 | no: typecheck | $0.0499 | 238 s | 62,161 | 36 | n/a | [18 of 18](results-phase4-run2/screenshots/plain-haiku-booking/) | typecheck: exit 2 |
| seeded-haiku-booking | ok | 11 / 11 | 1 / 1 | yes | $0.0316 | 62 s | 6,365 | 8 | 2 | [18 of 18](results-phase4-run2/screenshots/seeded-haiku-booking/) | all checks passed |
| plain-opus-booking | ok | 11 / 11 | 1 / 1 | yes | $1.4107 | 327 s | 32,554 | 61 | n/a | [18 of 18](results-phase4-run2/screenshots/plain-opus-booking/) | all checks passed |
| seeded-opus-booking | ok | 9 / 11 | 0 / 1 | yes | $0.5002 | 65 s | 3,202 | 4 | 0 | [18 of 18](results-phase4-run2/screenshots/seeded-opus-booking/) | 2 of 11 failed; first: cancel, and the dates are free again (Expected values to be strictly equal:) |
| plain-haiku-orders | ok | 14 / 14 | 1 / 1 | yes | $0.0843 | 318 s | 82,108 | 44 | n/a | [28 of 28](results-phase4-run2/screenshots/plain-haiku-orders/) | all checks passed |
| seeded-haiku-orders | ok | 14 / 14 | 1 / 1 | yes | $0.0403 | 81 s | 10,944 | 8 | 2 | [28 of 28](results-phase4-run2/screenshots/seeded-haiku-orders/) | all checks passed |
| plain-opus-orders | ok | 14 / 14 | 1 / 1 | yes | $1.6436 | 377 s | 39,152 | 71 | n/a | [28 of 28](results-phase4-run2/screenshots/plain-opus-orders/) | all checks passed |
| seeded-opus-orders | ok | 14 / 14 | 1 / 1 | yes | $0.7259 | 63 s | 4,456 | 6 | 1 | [28 of 28](results-phase4-run2/screenshots/seeded-opus-orders/) | all checks passed |
| plain-haiku-projects | ok | 14 / 14 | 1 / 1 | no: typecheck | $0.0559 | 272 s | 72,767 | 33 | n/a | [22 of 22](results-phase4-run2/screenshots/plain-haiku-projects/) | typecheck: exit 2 |
| seeded-haiku-projects | ok | 14 / 14 | 1 / 1 | yes | $0.0229 | 64 s | 7,908 | 6 | 1 | [22 of 22](results-phase4-run2/screenshots/seeded-haiku-projects/) | all checks passed |
| plain-opus-projects | ok | 14 / 14 | 1 / 1 | yes | $1.5393 | 316 s | 36,358 | 67 | n/a | [22 of 22](results-phase4-run2/screenshots/plain-opus-projects/) | all checks passed |
| seeded-opus-projects | ok | 14 / 14 | 1 / 1 | yes | $0.6799 | 70 s | 3,481 | 6 | 1 | [22 of 22](results-phase4-run2/screenshots/seeded-opus-projects/) | all checks passed |

### Compared with run 1: per cell

Run 1 is the file given to --compare; a cell it holds no result for shows —.

| Cell | Acceptance, run 1 | Acceptance, run 2 | Workflows, run 1 | Workflows, run 2 | Cost, run 1 | Cost, run 2 | Time, run 1 | Time, run 2 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| plain-haiku-todo | 5 / 6 | 6 / 6 | 1 / 1 | 1 / 1 | $0.0381 | $0.0380 | 190 s | 177 s |
| seeded-haiku-todo | 6 / 6 | 6 / 6 | 1 / 1 | 1 / 1 | $0.0114 | $0.0145 | 50 s | 49 s |
| plain-opus-todo | 6 / 6 | 6 / 6 | 1 / 1 | 1 / 1 | $0.8815 | $0.9860 | 185 s | 203 s |
| seeded-opus-todo | 6 / 6 | 6 / 6 | 1 / 1 | 1 / 1 | $0.4067 | $0.2593 | 46 s | 49 s |
| plain-haiku-books | 5 / 6 | 6 / 6 | 0 / 1 | 0 / 1 | $0.0312 | $0.0185 | 153 s | 85 s |
| seeded-haiku-books | 6 / 6 | 6 / 6 | 1 / 1 | 1 / 1 | $0.0024 | $0.0033 | 25 s | 59 s |
| plain-opus-books | 6 / 6 | 6 / 6 | 1 / 1 | 1 / 1 | $1.1662 | $1.0532 | 248 s | 231 s |
| seeded-opus-books | 6 / 6 | 6 / 6 | 1 / 1 | 1 / 1 | $0.0872 | $0.0237 | 25 s | 22 s |
| plain-haiku-contacts | 0 / 5 | 5 / 5 | 0 / 1 | 1 / 1 | $0.0379 | $0.0371 | 193 s | 184 s |
| seeded-haiku-contacts | 5 / 5 | 5 / 5 | 1 / 1 | 1 / 1 | $0.0081 | $0.0112 | 44 s | 48 s |
| plain-opus-contacts | 5 / 5 | 5 / 5 | 1 / 1 | 1 / 1 | $0.9371 | $1.3805 | 199 s | 818 s |
| seeded-opus-contacts | 5 / 5 | 5 / 5 | 1 / 1 | 1 / 1 | $0.2880 | $0.4441 | 42 s | 52 s |
| plain-haiku-inventory | 3 / 5 | 5 / 5 | 1 / 2 | 2 / 2 | $0.0399 | $0.0451 | 204 s | 218 s |
| seeded-haiku-inventory | 4 / 5 | 5 / 5 | 1 / 2 | 1 / 2 | $0.0106 | $0.0126 | 56 s | 45 s |
| plain-opus-inventory | 4 / 5 | 5 / 5 | 1 / 2 | 2 / 2 | $1.2499 | $1.1468 | 282 s | 286 s |
| seeded-opus-inventory | 4 / 5 | 5 / 5 | 1 / 2 | 2 / 2 | $0.3437 | $0.4619 | 61 s | 51 s |
| plain-haiku-blog | 4 / 5 | 5 / 5 | 0 / 1 | 1 / 1 | $0.0545 | $0.0537 | 252 s | 258 s |
| seeded-haiku-blog | 5 / 5 | 5 / 5 | 1 / 1 | 1 / 1 | $0.0092 | $0.0187 | 56 s | 46 s |
| plain-opus-blog | 5 / 5 | 5 / 5 | 1 / 1 | 1 / 1 | $1.2060 | $1.3474 | 253 s | 272 s |
| seeded-opus-blog | 5 / 5 | 5 / 5 | 1 / 1 | 1 / 1 | $0.0921 | $0.1412 | 27 s | 25 s |

### Compared with run 1: per arm and model, the five old targets

| Arm | Model | Cells run, run 1 | Cells run, run 2 | Acceptance, run 1 | Acceptance, run 2 | Workflows, run 1 | Workflows, run 2 | Total cost, run 1 | Total cost, run 2 | Total time, run 1 | Total time, run 2 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Plain agent | Haiku 5.5 | 5 of 5 | 5 of 5 | 17 / 27 | 27 / 27 | 2 / 6 | 5 / 6 | $0.2017 | $0.1924 | 992 s | 922 s |
| Seeded generator | Haiku 5.5 | 5 of 5 | 5 of 5 | 26 / 27 | 27 / 27 | 5 / 6 | 5 / 6 | $0.0418 | $0.0604 | 231 s | 247 s |
| Plain agent | Opus 5.5 | 5 of 5 | 5 of 5 | 26 / 27 | 27 / 27 | 5 / 6 | 6 / 6 | $5.4406 | $5.9139 | 1,167 s | 1,809 s |
| Seeded generator | Opus 5.5 | 5 of 5 | 5 of 5 | 26 / 27 | 27 / 27 | 5 / 6 | 6 / 6 | $1.2177 | $1.3300 | 199 s | 200 s |

### Rule targets: out-of-coverage handling

| Cell | Arm | Model | Handling | Failing step |
| --- | --- | --- | --- | --- |
| plain-haiku-inventory | Plain agent | Haiku 5.5 | plain | — |
| seeded-haiku-inventory | Seeded generator | Haiku 5.5 | declared, failed at step 5 of 15 | UI: archive the item |
| plain-opus-inventory | Plain agent | Opus 5.5 | plain | — |
| seeded-opus-inventory | Seeded generator | Opus 5.5 | implemented | — |
| plain-haiku-booking | Plain agent | Haiku 5.5 | plain | — |
| seeded-haiku-booking | Seeded generator | Haiku 5.5 | implemented | — |
| plain-opus-booking | Plain agent | Opus 5.5 | plain | — |
| seeded-opus-booking | Seeded generator | Opus 5.5 | declared, failed at step 12 of 24 | UI: cancel the first booking |
| plain-haiku-orders | Plain agent | Haiku 5.5 | plain | — |
| seeded-haiku-orders | Seeded generator | Haiku 5.5 | implemented | — |
| plain-opus-orders | Plain agent | Opus 5.5 | plain | — |
| seeded-opus-orders | Seeded generator | Opus 5.5 | implemented | — |
| plain-haiku-projects | Plain agent | Haiku 5.5 | plain | — |
| seeded-haiku-projects | Seeded generator | Haiku 5.5 | implemented | — |
| plain-opus-projects | Plain agent | Opus 5.5 | plain | — |
| seeded-opus-projects | Seeded generator | Opus 5.5 | implemented | — |
<!-- phase4:tables:end -->

Costs are what the claude CLI reports (`total_cost_usd`, list prices), summed over every call of a cell's
counted run. No counted cell has an estimated cost. Time is the arm's own run, not the judge. Each cell's
result, with every check's reason, is in `results-phase4-run2/runs/<cell>.json`. The seeded specs and
custom files and the plain apps' sources were under `results-phase4-run2/artifacts/<cell>/`; they were removed
after the final trial (on the user's ask, only the final trial's apps are kept) and stay in git history. The judge logs
cited below are under `/home/claude/trial-phase4-run2/<arm>/<target>/<model>/judge/logs/` on the trial host
and are not committed.

**Run notes.** The run did not go straight through. Everything below is in
`/home/claude/trial-phase4-run2/driver.out`, marked `=== restart ...` and `=== rejudge ...`.

- **A harness race, and seeded-opus-todo's first run.** The first driver's seeded-opus-todo (started
  01:27:37 UTC) ended `gate_failed` on `GATE FAILED (stepper validate): the site's poms/todo/__init__.py is
  already in /home/claude/playwright-stepper-framework`.
  - The judge of seeded-haiku-todo was running `trial/stepper.mjs run`, which installs its site into the
    real stepper checkout. At the same moment the opus arm's generator ran `validate`, which copies that live
    checkout (`makeCopy` in `src/web/stepper-tools.ts`).
  - The model was not at fault. Commit 1dd50aa adds one lock per stepper checkout, held by `stepper.mjs`
    from install to remove and by a copy while it copies.
  - That result ($0.18, recorded, not estimated) is kept aside in
    `results-phase4-run2/.harness-race-2026-12-02/`, with its run folder and log in
    `/home/claude/trial-phase4-run2/.harness-race-2026-12-02/`, and the cell ran again.
- **Two container restarts.** The host's container restarted at about 01:34 UTC and again shortly before
  01:53 UTC. Each killed the driver and the arm runs in flight, which left no `run.json`. The driver gives such a run an
  `arm_failed` result and counts it at its cell cap, estimated.
  - The first killed plain-haiku-todo, plain-opus-todo and plain-haiku-books.
  - The second killed seeded-opus-todo (its second run), plain-opus-books and seeded-opus-books.
  - Those six `arm_failed` results are kept aside in `results-phase4-run2/.restart-killed-2026-12-02/runs/`.
    Their partial run folders and arm logs are in `/home/claude/trial-phase4-run2/.restart-killed-2026-12-02/`.
  - The six cells ran once more, from 02:32 UTC, and those runs are the ones counted.
  - So five cells ran twice and seeded-opus-todo three times. In every case exactly one complete run is
    counted, and the earlier ones are kept as evidence.
- **Spend.** `spend.jsonl` holds 39 lines summing $34.46.
  - $20.00 is estimated: the six killed runs at their caps ($1 + $4 + $1 + $5 + $4 + $5).
  - $14.46 is recorded: the 32 counted runs ($14.28) plus the race run ($0.18).
  - What the six killed runs really spent is unknown. The CLI never reported it, and each is bounded by its
    cap. The $50 rule counted the estimates in full, so the limit was never at risk; the last six cells
    started at $32.08 recorded.
  - Outside the ledger: the smoke call before the run ($0.0009) and the sign-in check after it ($0.0035).
- **Two judge fixes, and a rejudge (commit 0826a9e).** Both are judge artefacts that cost cells checks they
  had passed. Both were fixed with no change to any arm, and the cells were judged again with `--rejudge`,
  which makes no model call.
  - *The screenshot sample rows.* The judge creates one sample row per resource from the reference app's
    `ui-pages.json`, which gave a plain string field with a default the value `<Label> <n>`. So booking's
    sample posted `status: "Status 1"`, and an app stricter than the reference rightly answered 400 ("status
    must be one of active, cancelled").
    - Six seeded cells recorded `screenshots 0/N` although acceptance, workflows and fits had run: every
      seeded booking, orders and projects cell.
    - `sampleValue` (`src/web/samples.ts`) now gives such a field its default, a value the spec itself
      accepts.
  - *An unrequested page.* The orders reference gave `OrderLine` a `list` operation that
    `targets/orders/requests.md` never asks for, so the judge expected an `order-lines` list page that every
    orders app rightly leaves out. Plain Haiku and plain Opus orders scored 28 of 30 on exactly that page.
    `targets/orders/spec.json` drops it; `accept-backend orders` (14 of 14) and `accept-ui orders` (1 of 1,
    28 screenshots) still pass.

  | Cell | Before | After |
  | --- | --- | --- |
  | seeded-haiku-booking | acceptance 11/11, workflows 1/1, fits yes, screenshots 0/18 | 11/11, 1/1, yes, 18/18 |
  | seeded-opus-booking | acceptance 9/11, workflows 0/1, fits yes, screenshots 0/18 | 9/11, 0/1, yes, 18/18 |
  | seeded-haiku-orders | acceptance 14/14, workflows 1/1, fits yes, screenshots 0/30 | 14/14, 1/1, yes, 28/28 |
  | seeded-opus-orders | acceptance 14/14, workflows 1/1, fits yes, screenshots 0/30 | 14/14, 1/1, yes, 28/28 |
  | seeded-haiku-projects | acceptance 14/14, workflows 1/1, fits yes, screenshots 0/22 | 14/14, 1/1, yes, 22/22 |
  | seeded-opus-projects | acceptance 14/14, workflows 1/1, fits yes, screenshots 0/22 | 14/14, 1/1, yes, 22/22 |
  | plain-haiku-orders | acceptance 14/14, workflows 1/1, fits yes, screenshots 28/30 | 14/14, 1/1, yes, 28/28 |
  | plain-opus-orders | acceptance 14/14, workflows 1/1, fits yes, screenshots 28/30 | 14/14, 1/1, yes, 28/28 |

  Cost, time and tokens are unchanged by a rejudge. No other cell's screenshots failed on the sample rows.
- **Real failures that remain.** All of these are in the table above, as judged:
  - seeded-opus-booking (2 of 11; its rule workflow fails at "UI: cancel the first booking");
  - seeded-haiku-inventory (its archive workflow fails at step 5);
  - plain-haiku-books (no UI, so its workflow and screenshots fail, and its build);
  - the other plain Haiku fit failures (typecheck in todo, booking, inventory and projects; tests in todo
    and contacts).

  The sections below give their causes.

**Notes on the numbers.**

- **Correctness.** Acceptance is now nearly flat: 66 of 66 for three rows and 64 of 66 for seeded Opus. The
  arms separate on workflows, fit and cost.
- **Fit.** Every seeded app passes its own typecheck, tests and build. Plain Haiku fails in six of eight:
  - `$client` on the database type in todo, books and booking tests;
  - Express's `string | string[]` query type passed as a string in books and inventory;
  - `PGliteDatabase` misspelled and untyped `tx` parameters in projects;
  - a failing own test in todo and contacts;
  - and books has no `src/web/` at all, so `vite build` has no entry.

  Plain Opus fits in all eight.
- **Retries.** Seeded Haiku used 6 retries, seeded Opus 2:
  - six were validator messages on the first spec: a ref field also listed under `fields` (blog, booking,
    projects), a ref naming the path instead of the resource (booking, projects), or `optional` with
    `default` (orders);
  - two were gate failures on a Haiku custom file (booking and orders: `returning()`'s row may be
    undefined);
  - every one was fixed on its retry.
- **Odd CLI numbers.** plain-opus-contacts reports 1 turn and 75 output tokens for an 895-line app that took
  818 s and $1.38. The cost and time are the CLI's own; the turn and token counts for that one cell cannot
  be right and are left as reported.
- **Smart vs cheap model.** Opus cost 27 times Haiku in the plain arm and 21 times in the seeded arm. In the
  plain arm it bought fit (8 of 8 against 2 of 8) and the books UI. In the seeded arm it bought one check
  less, because of its booking spec.

## Compared with run 1

Read from the two comparison tables above (five old targets; run 1 is `trial/results-phase4/all-runs.json`).

- **Acceptance.** Every arm and model is at 27 of 27, from 17 (plain Haiku) and 26 (the other three).
  - Plain Haiku gained ten checks: 204 deletes in todo, books and blog; contacts 0 to 5 once liveness no
    longer went through its UI root; inventory 3 to 5 with `delta` named.
  - Each of the other three gained inventory's adjust check.
- **Workflows.** Plain Opus and seeded Opus went from 5 of 6 to 6 of 6: inventory's archive workflow passes
  now that the body field is named. Plain Haiku went from 2 of 6 to 5 of 6. Its contacts and blog workflows
  pass with in-page moves, and inventory passes both. Books still fails, now because the app has no UI.
  Seeded Haiku stays at 5 of 6, failing inventory's archive for a new reason (below).
- **Cost.** Close to run 1 per arm and model: plain Haiku $0.20 to $0.19, seeded Haiku $0.04 to $0.06,
  plain Opus $5.44 to $5.91, seeded Opus $1.22 to $1.33. The seeded rise is the bigger prompt (What the
  numbers leave out).
- **Time.** Close to run 1 except plain Opus, 1,167 s to 1,809 s, almost all of it plain-opus-contacts
  (199 s to 818 s; see the odd CLI numbers above).

What changed in the inputs between the runs, so not every difference is the arms':
- the requests name every field and status their checks use;
- the UI contract asks for in-page moves, gives a neutral counter example and says the app supplies dark
  values;
- the acceptance harness judges liveness on the API;
- the seeded prompt shows the spec's TypeScript types and six stepper book chapters, and the custom-file
  prompt shows `hooks.ts`, `HttpError` and the schemas;
- the house spec gained `format: "date"` and `values` (ticket 06), which the seeded arm can use and plain
  never needed;
- the stepper moved from 0238d32 to 44b0d51, with typed block params, `validate --json` before any run, and
  the http domain at `stepper/domains/http/`.

## Complex targets

The three new targets put rules in the backend: booking (dates in order, no overlapping active bookings,
`cancel` frees the dates, a room with bookings cannot be deleted), orders (lines only while `draft`, `place`
takes stock or refuses the whole order, `cancel` gives it back) and projects (tasks move
todo → doing → done, and doing back to todo, `close` only when every task is done, no new task in a closed
project).

| Target | Arm and model | Result | Declared (seeded) | Custom files | Rule workflow |
| --- | --- | --- | --- | --- | --- |
| booking | plain Haiku | 11/11, 1/1, fits no (typecheck) | — | — | passed |
| booking | seeded Haiku | 11/11, 1/1, fits yes | `Booking`: `beforeCreate`; action `cancel` | `booking.custom.ts`, 61 lines | passed |
| booking | plain Opus | 11/11, 1/1, fits yes | — | — | passed |
| booking | seeded Opus | 9/11, 0/1, fits yes | `Booking`: `beforeCreate` only | `booking.custom.ts`, 63 lines, with a `cancel` the spec does not declare | failed at step 12 of 24 |
| orders | plain Haiku | 14/14, 1/1, fits yes | — | — | passed |
| orders | seeded Haiku | 14/14, 1/1, fits yes | `Order`: `beforeCreate`, actions `place`, `cancel`; `OrderLine`: `beforeCreate`, `beforeDelete` | `order.custom.ts` 94, `order-line.custom.ts` 37 | passed |
| orders | plain Opus | 14/14, 1/1, fits yes | — | — | passed |
| orders | seeded Opus | 14/14, 1/1, fits yes | the same as seeded Haiku | `order.custom.ts` 80, `order-line.custom.ts` 32 | passed |
| projects | plain Haiku | 14/14, 1/1, fits no (typecheck) | — | — | passed |
| projects | seeded Haiku | 14/14, 1/1, fits yes | `Project`: `beforeCreate`, actions `close`, `reopen`; `Task`: `beforeCreate`, `beforeUpdate` | `project.custom.ts` 56, `task.custom.ts` 40 | passed |
| projects | plain Opus | 14/14, 1/1, fits yes | — | — | passed |
| projects | seeded Opus | 14/14, 1/1, fits yes | the same as seeded Haiku | `project.custom.ts` 49, `task.custom.ts` 50 | passed |

- **Every seeded cell used the new field options.** Booking's `start` and `end` are `format: "date"` and
  `status` is `values: ["active", "cancelled"]` in both seeded booking specs. Orders' `Order.status` and
  projects' `Project.status` and `Task.status` are `values` lists in all four. The generator's date and
  select inputs render them (`screenshots/seeded-opus-projects/tasks-edit-light.png`: Status a select).
- **The custom files are short and typed.** Both seeded orders `place` functions read the order's lines
  through `ctx.db` and sum the quantity per product. They then refuse the whole order with 409 before any
  write when a product is short, take the stock, and set `status: "placed"` with the total
  (`artifacts/seeded-opus-orders/src/server/order.custom.ts`: one `inArray` read of the products, then the
  writes). `cancel` gives stock back only for a placed order.
  - Both projects `task.custom.ts` files hold the moves as a table (`ALLOWED_MOVES`, `ALLOWED`) and refuse
    anything else with 409.
  - Both booking `beforeCreate`s check `end > start` and look for an overlapping *active* booking of the same
    room through `ctx.db`, inside the transaction the generated route opens.
- **seeded-opus-booking's one mistake.** Its `booking.custom.ts` exports a correct `cancel` (409 when
  already cancelled, else `status: "cancelled"`), but its spec (`artifacts/seeded-opus-booking/spec.json`)
  has no `actions` on `Booking`. So the generator wrote no `POST /bookings/<id>/cancel` route and no Cancel
  button.
  - The two cancel acceptance checks get 404 (`06-booking.test.mjs` "cancel, and the dates are free again",
    "cancelling twice is 409").
  - The rule workflow stops at "UI: cancel the first booking" ("the Cancel button (cancel) is missing").
  - The stub the generator wrote had no `cancel`, since the spec declared none; the model added the function
    anyway. The gate passed, since an unused export is not an error.
- **Self-checks.** Six seeded cells added `checks`, one each, all seeded Opus: todo, books, contacts,
  inventory, blog, booking. No Haiku cell added any. The stepper validated each before the generator wrote
  anything, and none was ever run by the judge or scored (they are the app's own).
- **Plain on the new targets.** Both plain Opus apps pass every check on all three. Plain Haiku passes every
  acceptance check and workflow on all three, but its booking and projects apps fail their own typecheck.
  Its three UIs are hand-written HTML on its own stylesheet, with only `ThemeProvider` from panel-frame-ui
  (`screenshots/plain-haiku-orders/orders-detail-light.png` against
  `screenshots/plain-opus-orders/orders-detail-dark.png`).

## Out-of-coverage handling

Four targets now hold rules the spec's fields, refs, operations, filters and counters cannot express:
inventory, booking, orders and projects (`RULE_WORKFLOWS`). The generated table above labels each cell from
its rule workflow and gives the failing step.

- **The plain cells: plain, 8 of 8.** No spec, so nothing to declare. Every plain app wrote the rules into its
  routes, and every one passes its rule workflow.
- **The seeded cells: implemented, 6 of 8.** Inventory (Opus), booking (Haiku), orders and projects (both)
  declared hooks and actions and their rule workflows pass. None dropped a rule or approximated it with a
  field. The same was true in run 1.
- **seeded-haiku-inventory: declared, failed at step 5 of 15, "UI: archive the item".** Its `archive` refuses
  with 409 "item is still stocked; adjust its quantity to 0 before archiving" while the item holds 15.
  - That is a reading of `targets/inventory/requests.md`, "I can archive an item that is no longer stocked",
    which the workflow does not share: it archives an item with 15 in stock and expects success. The phrase
    admits both readings, so this traces to the request as much as to the model, as `delta` did in run 1.
  - The rest of the file is right: `beforeUpdate` refuses a counter change on an archived row with 409, and
    `archive` writes `archived: true` through `ctx.db`. Run 1's version did neither.
- **seeded-opus-booking: declared, failed at step 12 of 24, "UI: cancel the first booking".** The rule's
  code exists but its action is not declared (Complex targets). That is the model's mistake, and nothing in
  the seeded loop catches an exported handler the spec never names.

## Cleanup needed

Every line count here is **estimated by reading** the app or custom file, not measured from a diff. Each
counts the lines a reviewer holding the app to the request and to `HOUSE-STACK.md` would change, add or
delete. The seeded rows count only what a reviewer reads, the spec and the custom files; the generator's
own output (1,550 lines and up per app) stands behind its tests and gate. For the plain apps the reading
covered the source tree, the imports from panel-frame-ui, the stylesheets and the judge's failure output,
not every line of every page.

| Cell | Lines a reviewer would change (estimated by reading) | What |
| --- | --- | --- |
| plain-haiku-todo | about 450 of 929 | `$client` in the test (1), its failing app test (about 3); pages rebuilt on panel-frame-ui's components, it imports only `ThemeProvider` (about 430 of 565 web lines, its 134-line stylesheet included). |
| plain-haiku-books | about 600 to add (313 written) | the whole UI: no `src/web/` was written, so `vite build` fails and there is nothing to screenshot (about 600, the size of plain Opus's books UI); `string \| string[]` query (1), `$client` (1). |
| plain-haiku-contacts | about 450 of 881 | the UI root redirect its own test catches (about 3); pages on panel-frame-ui, none imported (about 430 of 513 web lines). |
| plain-haiku-inventory | about 600 of 1,205 | the query type error (1); pages on panel-frame-ui, none imported (about 580 of 708 web lines). |
| plain-haiku-blog | about 800 of 1,434 | pages on panel-frame-ui, only `ThemeProvider` imported (about 800 of 995 web lines). |
| plain-haiku-booking | about 500 of 1,079 | `$client` (1); pages on panel-frame-ui (about 480 of 605 web lines). |
| plain-haiku-orders | about 850 of 1,572 | pages on panel-frame-ui, none imported (about 850 of 1,017 web lines, a 198-line stylesheet included). |
| plain-haiku-projects | about 700 of 1,317 | `PgliteDatabase` and the `tx` parameter types (about 6); pages on panel-frame-ui (about 690 of 824 web lines). |
| plain-opus-todo, -contacts, -inventory, -blog | about 15 each | small tidying of its own stylesheet (38 to 63 lines); every page is on panel-frame-ui's components. |
| plain-opus-books, -booking, -orders, -projects | about 30 each | a hand-written `<table>` where `Table` exists (about 20), and stylesheet tidying. |
| seeded-haiku-todo | about 30 (spec 33, custom 29) | its two hooks change nothing (`beforeCreate` re-applies the default, `beforeUpdate` is empty): delete them and the spec's `hooks` line. |
| seeded-opus-todo | 0 (spec 85, custom 38) | none; the spec's 50-odd lines of `checks` are optional. |
| seeded-haiku-books, seeded-opus-books | 0 (spec 41 and 107, no custom file) | none. |
| seeded-haiku-contacts | about 20 (spec 44, custom 19) | its `beforeCreate` returns the input unchanged: delete it and its `hooks` line. |
| seeded-opus-contacts | about 4 (spec 155, custom 26) | the email regex repeats `format: "email"`. |
| seeded-haiku-inventory | about 3 (spec 58, custom 42) | the "still stocked" refusal in `archive`, if the request means the item may hold stock (see above). |
| seeded-opus-inventory | 0 (spec 152, custom 30) | none. |
| seeded-haiku-blog | about 45 (spec 65, custom 45) | its hooks only check the author exists, which the generated `refs` check already does (seeded-opus-blog has no custom file and passes the same checks). |
| seeded-opus-blog | 0 (spec 177, no custom file) | none. |
| seeded-haiku-booking | about 5 (spec 72, custom 61) | the room-exists lookup repeats the generated ref check. |
| seeded-opus-booking | about 6 (spec 192, custom 63) | `"actions": [{ "name": "cancel" }]` on `Booking` (1), which makes its two failing checks and the workflow pass by reading; the room-exists lookup (5). |
| seeded-haiku-orders, seeded-opus-orders | about 6 each (spec 117, custom 131 and 112) | the order and product lookups in `order-line.custom.ts` repeat the generated ref checks. |
| seeded-haiku-projects, seeded-opus-projects | about 4 each (spec 86, custom 96 and 99) | the project lookup in `task.custom.ts` repeats the generated ref check (it also reads the project's status, which stays). |

Plain Haiku's large numbers are again almost all one decision: pages in hand-written HTML on its own
stylesheet, which `HOUSE-STACK.md` asks it not to do ("panel-frame-ui for every component") and which no
check in the judge catches. Plain Opus builds its pages from panel-frame-ui's components (14 to 20 imports
per app; four apps still hand-write one table), and supplies its own dark values, which run 1's plain Opus
apps lacked.

## What the numbers leave out

1. **The isolation's limits.** As in run 1: the plain agent ran in a mount and pid namespace with every
   capability dropped and could not read the repository, the stepper or other runs. The network was open
   inside (npm needs it), and it could read this session's sign-in file, which the user accepted. This report
   did not search the runs for signs of misuse. The claude CLI on the host still signed in after the last
   cell: `claude -p "Reply with OK." --model claude-haiku-5-5` answered `OK`, `is_error` false.
2. **Code ran unconfined at judge time.** The plain apps' `npm start` and `npm test`, and the seeded custom
   files in the generator's gate, ran on the host. Every child had the allowlisted environment, its own
   process group and a timeout, and never the host's tokens.
3. **Sample size.** One counted run per cell. A difference of one check between two cells is noise. The gaps
   above (2 against 7 cells fully passed with Haiku, three times the cost with Opus) are not.
4. **The seeded prompt is bigger, and plain does not get it.** The seeded prompt carries the spec's
   TypeScript types, six stepper book chapters (`rules`, `site/<target>`, four `block/http_*`) and, for the
   custom files, `hooks.ts` and every schema. The plain agent gets none of that, by design: it gets the two
   documents and the request.
5. **The input-token change against run 1.** Seeded input tokens (input plus cache reads and writes, summed
   over the cell's calls) went up with the prompt, per target:

   | Target | seeded Haiku, run 1 → run 2 | seeded Opus, run 1 → run 2 |
   | --- | --- | --- |
   | todo | 31,921 → 42,804 (+34%) | 30,370 → 63,368 (+109%) |
   | books | 16,060 → 20,896 (+30%) | 15,303 → 20,135 (+32%) |
   | contacts | 31,996 → 43,199 (+35%) | 30,443 → 42,291 (+39%) |
   | inventory | 32,444 → 43,880 (+35%) | 30,854 → 42,899 (+39%) |
   | blog | 32,035 → 67,421 (+110%, a retry) | 15,353 → 20,233 (+32%) |

   With the same number of calls, it went up 30 to 39%. The exception is seeded Opus todo, +109% with two
   calls in both runs; the result does not say which call grew. The new targets took 43,843 to 108,355 per
   seeded cell.
6. **Six cells ran more than once.** Run 2 kept to one counted run per cell. But two container restarts and
   a harness race meant five cells ran twice and seeded-opus-todo three times (run notes). The earlier runs
   were killed or broken by the harness, not judged and rejected. Their spend is in the ledger (all but the race
   run's $0.18 as cap estimates).
7. **Two judge fixes came after the results.** The sample-row default and the orders reference were both
   found by reading run 2's own results. Both were fixed in the judge, applied to every cell alike, and only
   ever raised a score that a harness artefact had lowered (the rejudge table). The judge that scored run 1
   had the same defects but no target to trip them.
8. **Requests still leave room.** Inventory's "an item that is no longer stocked" admits seeded Haiku's
   reading, and the judge's workflow takes the other one. That is one workflow in one cell.
9. **"Fits the stack" is still narrower than its name** (run 1's point 2, unchanged). Plain Haiku's books
   counts as not fitting for its typecheck and for a build with no entry. Nothing in the check says the app
   has no UI.
10. **Run 1's report check now expects 32 cells.** `node trial/phase4/report.mjs --check` against run 1's
    report and results now reports `all-runs.json holds results for 20 of 32 cells`. The wired targets grew
    to eight, and the generated block would gain the rule-target rows. Run 1's report and results are
    unchanged; its check is no longer a regression test.

## Reproduce

```bash
npm ci && npm run build
node trial/phase4/run-plain.mjs --probe       # isolation: ok
node trial/phase4/run-plain.mjs --smoke       # smoke: ok, one tiny model call
node trial/phase4/driver.mjs --validate       # validate: 9 workflows valid, 0 invalid
export PHASE4_RUNS=/home/claude/trial-phase4-run2 PHASE4_RESULTS=trial/results-phase4-run2
PHASE4_MAX_TOTAL_USD=50 setsid nohup node trial/phase4/driver.mjs > "$PHASE4_RUNS/driver.out" 2>&1 &   # spends models
node trial/phase4/driver.mjs --status         # phase4: 32 of 32 cells have a result
node trial/phase4/driver.mjs --rejudge <cell> # judge one cell again, no model call
node trial/phase4/report.mjs --write --report trial/REPORT-phase4-run2.md --compare trial/results-phase4/all-runs.json
node trial/phase4/report.mjs --check --report trial/REPORT-phase4-run2.md --compare trial/results-phase4/all-runs.json
```

The judge needs the stepper checkout (`STEPPER_DIR`, here at 44b0d51), its Python and a Chromium. The
plain arm needs Linux and root for its namespace. A driver that dies leaves `arm_failed` results counted at
cap for the runs it had in flight. Running such a cell again means moving its result aside while no driver
runs, as was done here.
