# Phase 2 bigger trial (WP2.8): codegen vs plain agent

## Rerun after generator fixes (2026-12-05)

Codegen arm only, rerun on the generator fixes (51e5523, d2437cc, 806e73d) with the same driver, stepper, judge and per-cell caps. Plain results are the unchanged ones from the main trial (below), copied into `trial/results-phase2-rerun/` so the blind A/B design pairs could be re-judged. Raw results: `trial/results-phase2-rerun/` (run1-3, ledgers, `summary.json`, 44 curated screenshots). Tables regenerate with `node trial/phase4/aggregate-phase2.mjs trial/results-phase2-rerun`.

**What ran, stated plainly.** Haiku codegen has 3 runs x 12 apps = 36 builds. **Opus codegen has 1 run (12 builds), against 3 in the original trial**: one Opus run cost about $29, and a second would not fit the $70 cap with design judging. So Opus numbers below are one run per app and say less than the Haiku ones. Opus and the plain Opus arm are compared on run 1 only where noted.

**Spend: about $46 of the $70 cap.** Builds $33.45, design judge $6.60, plus $6 carried for cells I had to kill and re-run (their partial cost was not recorded, so the true total may be a little higher).

### Headline (rerun codegen rows, plain rows from the main trial; design is the rerun's blind pairing)

| Arm | Model | Cells | Acceptance, all tests | Acceptance, median app | UI workflow | Fits the stack | Design (0-100, n scored) | Cost p50 / p90 per app | Silent success | Statuses |
|---|---|---|---|---|---|---|---|---|---|---|
| Plain | Haiku | 36 | 72% | 92% | 8/36 | 14/36 | 45.9 (15) | $0.27 / $0.43 | 9 | ok 36 |
| Plain | Opus | 36 | 90% | 100% | 0/36 | 32/36 | 63.4 (15) | $2.55 / $3.10 | 2 | ok 36 |
| **Codegen (rerun)** | Haiku | 36 | 55% | 60% | 0/36 | 19/36 | 67.2 (21) | $0.11 / $0.17 | 5 | ok 19, custom_failed 8, gate_failed 7, spec_invalid 2 |
| **Codegen (rerun)** | Opus, 1 run | 12 | 70% | 74% | 0/12 | 5/12 | 78.3 (5) | $2.65 / $3.08 | 1 | ok 5, cost_capped 7 |

### Before and after for codegen

| | Haiku before | Haiku after | Opus before (run 1 / all 3) | Opus after (1 run) |
|---|---|---|---|---|
| Acceptance, all tests | 52% | 55% | 87 of 179 = 49% in run 1; 54% over 3 runs | 126 of 179 = 70% |
| Acceptance, median app | 49% | 60% | 35% (3 runs) | 74% |
| Fits the stack | 10/36 | 19/36 | 4/12 in run 1 | 5/12 |
| Design (mean, n scored) | 56.1 (26) | 67.2 (21) | 74.7 in run 1; 70.2 (25) | 78.3 (5) |
| Cost p50 / p90 | $0.11 / $0.26 | $0.11 / $0.17 | $2.01 / $3.09 | $2.65 / $3.08 |
| Died at the generator gate (gate_failed + custom_failed) | 27 of 36 | 15 of 36 | 16 gate_failed, 14 cost_capped of 36 | 0 gate_failed, 7 cost_capped of 12 |
| Silent success | 0 | 5 | 0 | 1 |

Per run (acceptance tests passed of 179): Haiku 94 / 103 / 98 (before 87 / 97 / 95); Opus run 1 126 (before 87). UI workflow is 0 everywhere in the rerun.

### Codegen vs plain, same model, same run

- Haiku: 36 pairs; acceptance 17.9 points below plain (codegen better in 7, worse in 25), against 22.2 below before. Design is 22.7 points above plain over 15 scored pairs.
- Opus: 12 pairs (run 1 only); acceptance 25.9 points below plain (codegen better in 0, worse in 11), against 38.5 below before. Design is 13.5 above plain over 5 scored pairs. Plain Opus is still the best arm on correctness (90%).

### Verdict

The fixes helped, but not enough to change the conclusion: **codegen still does not beat the plain agent on behaviour, and it misses the acceptance, fit and UI bars.** What improved is real: generator-gate deaths fell from 27 to 15 of 36 Haiku builds, the median Haiku app went from 49% to 60%, fitting the stack from 10 to 19 of 36, and the one Opus run got from 49% to 70% with no gate_failed cell. Design is still where codegen wins (+23 Haiku, +14 Opus on scored pairs), and it is faster and cheaper on Haiku. The repeat-failure stop works: run 3 conference stopped on "the same gate failure came back" instead of burning retries.

Do not over-read the design means: 21 of 36 Haiku and 5 of 12 Opus cells were scored, a different subset from before (the more cells reach a running app, the more are scored), and silent success rose from 0 to 5 because more builds now reach `ok` while passing under half the tests (e.g. feedback 33%, grants 33%).

### Remaining failure causes

| Cause | Cells | Owner |
|---|---|---|
| Generated `test/audit.test.ts`: `NOT_READERS` implicitly `any[]` (tsc TS7034/TS7005) | 5 (run 1 assets and expenses, run 2 assets and clinic, run 3 grants) | generator. **Found in this rerun, fixed afterwards in b5132ec (typed `string[]`); not part of this rerun's generator, so these 5 would likely now pass the gate.** |
| Generated tests still failing on the generated app: `WorkOrder: cancel leaves an entr...` (run 3 workorders), `Reviewer: the app starts with its hooks...` (run 2 grants), conference generated-tests failures (runs 1 and 2) | 4 | generator |
| mypy errors in the model's custom code | 3 (lab run 1, fleet run 2, menu run 3) | custom |
| tsc error in custom code (workorders run 1); ruff FURB in custom code (feedback run 2) | 2 | custom |
| Spec still invalid after retries (contracts runs 1 and 3) | 2 | spec |
| Opus hits the per-run cost cap while still revising (spec and hook retries, 2 to 3 per cell) | 7 of 12 | spec guidance and cost cap; apps exist and are scored, but are not at the gate-passing end state |
| Generated app passes the gate but fails acceptance (feedback 33%, grants 33%, rota 50-67%, workorders 29-47%, assets 29-43%, conference 60-67%) | many | spec (and custom hooks the reference specs lack) |

### Caveats for the rerun

- The design judge hit its usage limit during scoring; 31 cells came back with no rubric and were re-judged afterwards (automated scores kept). Design means use the final scores.
- Plain design scores differ slightly from the main trial because plain apps were re-judged in new pairs (Haiku 43.6 to 45.9, Opus 61.1 to 63.4). Plain build results are unchanged.
- Cells killed twice by my disk guard (4 in run 1, 3 in run 3) were re-run; their partial spend was not recorded.
- Unvalidated UI workflows and the filter-contract mismatch from the main trial still make the UI-workflow column unreliable.
- Human-designer calibration of the rubric was skipped, as in the main trial.
- The 12 targets stay `target.pending.json` in the committed tree; they were wired locally for this run only.

---


12 held-out apps x 2 arms (plain agent, codegen) x 2 models (Haiku 5.5, Opus 5.5) x 3 runs = 144 builds. All 144 cells produced a result.

## Headline numbers

**Total spend $223.92 of the $250 cap** (144 builds $167.25, reference specs / re-runs / infra redo $44.10, design judge $12.58).

| Arm | Model | Acceptance, all tests | Acceptance, median app | UI workflow passes | Fits the stack | Design (0-100, n scored) | Cost p50 / p90 per app | Silent success |
|---|---|---|---|---|---|---|---|---|
| Plain | Haiku | 72% | 92% | 8/36 | 14/36 | 43.6 (15) | $0.27 / $0.43 | 9 |
| Plain | Opus | 90% | 100% | 0/36 | 32/36 | 61.1 (15) | $2.55 / $3.10 | 2 |
| Codegen | Haiku | 52% | 49% | 1/36 | 10/36 | 56.1 (26) | $0.11 / $0.26 | 0 |
| Codegen | Opus | 54% | 35% | 0/36 | 12/36 | 70.2 (25) | $2.01 / $3.09 | 0 |

**The codegen arm did not beat the plain agent on behaviour in this trial.** Same model, same run, codegen was 22 points worse than plain for Haiku and 38 points worse for Opus on acceptance. It won on design score (+27 Haiku, +15 Opus on the pairs that were scored on both sides), on build time (2.5-3.6 min vs 7.6-10.3), and on silent success (0 vs 11).

The main reason is the generator and its gate, not the models: 33 of 72 codegen builds died at the generator gate (`gate_failed`; a further 10 Haiku cells were `custom_failed` at the same gate; see below) and 14 Opus builds hit the per-run cost cap while retrying the gate. A cell that never produced an app scores 0% acceptance, so the codegen averages are dominated by those.

## Setup

- Seeded arm: `SEEDED_PROMPT=book`, `FINISH_GATE=1`; the model writes the spec plus custom hooks, the generator builds the app. Per-run cap `RUN_CAP_USD` = 3x the call cap.
- Plain arm: agent writes the whole app in the existing isolation (unshare, uid 65534), scoped `--allowedTools`.
- Stepper at /tmp/stepper-trial (ab0470fe), Python backend for Python targets. Targets wired via `git mv target.pending.json target.json`; each has a reference `spec.json`.
- Driver: `trial/phase4/driver.mjs --runs 3` (one driver process per run, shared total cap, prior runs' spend subtracted).
- Raw results: `trial/results-phase2/run{1,2,3}/{runs,design,artifacts,all-runs.json}`, `summary.json`, ledgers, `screenshots-curated/` (40 PNGs). Regenerate tables with `node trial/phase4/aggregate-phase2.mjs`.

## Design score

`trial/phase4/design-score.mjs`: 40% automated (overflow, axe serious/critical, title column, row-density fit, phone nav; long and normal data profiles x desktop and phone), 60% rubric (Opus judge with screenshots, blind to arm, randomised A/B order, two calls averaged, 7 criteria: record identity, hierarchy, density fit, copy, destructive weight, responsiveness, theme fidelity).

- **Human-designer calibration was skipped.** The rubric scores are an LLM's opinion, not validated against a person. Treat absolute values with caution; relative comparisons within one judge are more trustworthy.
- Only cells whose app starts and accepts the sample rows are scored. 15 of 36 plain cells per model and 25-26 of 36 codegen cells were scored, so the arms are compared over different subsets (the +27/+15 deltas use only pairs scored on both sides). Codegen being scored at all means its app came up.
- Per-app design means are in the per-app table below.

## Per run

| Run | Arm | Model | Acceptance | UI workflow | Fits | Design | Cost |
|---|---|---|---|---|---|---|---|
| 1 | Plain | haiku | 143/179 | 2/12 | 4/12 | 51.8 | $2.89 |
| 1 | Plain | opus | 169/179 | 0/12 | 10/12 | 64.4 | $31.87 |
| 1 | Codegen | haiku | 87/179 | 0/12 | 4/12 | 56.2 | $1.28 |
| 1 | Codegen | opus | 87/179 | 0/12 | 4/12 | 74.7 | $16.73 |
| 2 | Plain | haiku | 127/179 | 3/12 | 4/12 | 39.0 | $3.24 |
| 2 | Plain | opus | 158/179 | 0/12 | 12/12 | 56.2 | $29.68 |
| 2 | Codegen | haiku | 97/179 | 1/12 | 5/12 | 48.9 | $1.32 |
| 2 | Codegen | opus | 102/179 | 0/12 | 4/12 | 61.6 | $21.19 |
| 3 | Plain | haiku | 114/179 | 3/12 | 6/12 | 40.2 | $3.18 |
| 3 | Plain | opus | 156/179 | 0/12 | 10/12 | 62.6 | $30.36 |
| 3 | Codegen | haiku | 95/179 | 0/12 | 1/12 | 64.1 | $1.86 |
| 3 | Codegen | opus | 101/179 | 0/12 | 4/12 | 73.7 | $21.43 |

## Variance across the 3 runs

Mean spread (max minus min of an app's acceptance %, over apps): plain Haiku 34.2 points, plain Opus 14.2, codegen Haiku 11.6, codegen Opus 8.7. Codegen is more repeatable, but largely because it fails the same way every time (contracts 20/20/20, conference 33/33/33, workorders 35/35/35). Plain Haiku has apps that go 93 -> 0 -> 0 (contracts) or 100 -> 73 -> 0 (grants): runs where the app did not start at all. Plain Opus workorders went 100 / 0 / 0.

## Per app: acceptance % in runs 1 / 2 / 3 (design mean where scored)

| App (tests) | Plain Haiku | Plain Opus | Codegen Haiku | Codegen Opus |
|---|---|---|---|---|
| assets (14) | 29/29/29 | 100/100/100 | 57/64/71 | 29/64/64, d 80.3 |
| clinic (20) | 90/90/90, d 37.9 | 95/90/100, d 47.7 | 95/95/95, d 49.5 | 95/95/95, d 59.8 |
| conference (15) | 93/0/100 | 100/100/93 | 33/33/27, d 53.8 | 33/33/33, d 53.1 |
| contracts (15) | 93/0/0, d 8.0 | 87/93/93, d 58.3 | 20/20/20, d 62.2 | 20/20/20, d 81.8 |
| expenses (16) | 94/100/94 | 100/100/100 | 81/81/69 | 75/88/88 |
| feedback (12) | 92/92/100 | 100/100/100 | 0/0/42, d 0.0 | 33/33/33 |
| fleet (13) | 100/100/85 | 92/100/92 | 0/31/0, d 25.5 | 31/31/31, d 68.9 |
| grants (15) | 100/73/0 | 67/100/93 | 33/33/33, d 54.8 | 13/33/33, d 51.7 |
| lab (14) | 93/93/93 | 93/93/93 | 71/71/71 | 50/71/71, d 71.1 |
| menu (16) | 94/100/94, d 76.6 | 100/100/94, d 78.6 | 75/94/94, d 76.1 | 88/94/88, d 76.8 |
| rota (12) | 92/92/92, d 39.0 | 100/100/100, d 54.9 | 58/67/58, d 84.5 | 58/67/67, d 82.7 |
| workorders (17) | 0/82/0, d 56.7 | 100/0/0, d 65.9 | 29/35/35, d 80.1 | 35/35/35, d 77.0 |

(Blank design = unscored, not zero. The per-app design column is the mean over the cells that were scored.)

## Codegen vs plain, same model

- Haiku: 36 pairs; acceptance -22.2 points (codegen better in 12, worse in 23); design +26.8 over 15 scored pairs.
- Opus: 36 pairs; acceptance -38.5 points (codegen better in 3, worse in 32); design +14.5 over 15 scored pairs.
- Codegen statuses: Haiku ok 9, custom_failed 10, gate_failed 17; Opus ok 6, gate_failed 16, cost_capped 14. "ok" means the generator finished; its app can still fail acceptance (lab, menu, assets, clinic did).

## Failures and owners

| Failure | Count (of 144) | Owner |
|---|---|---|
| Generator's own gate fails on the generated code (see bugs) | about 25 codegen cells | generator |
| Opus retries the gate until the per-run cap, no app | 14 | generator (the gate loop is not convergent for the model) plus spec guidance |
| `custom_failed`: model's custom hook does not pass the gate after 3 retries | 10 Haiku | custom |
| Spec describes the wrong behaviour so the app is generated faithfully but fails acceptance (e.g. clinic 95% flat, lab, menu) | rest of codegen "ok" | spec |
| Plain app does not start / wrong contract in one run (contracts, grants, workorders, conference) | about 12 plain Haiku, 3 plain Opus | plain-agent |
| Plain app fails the filter / header contract the UI workflows rely on | most plain cells | plain-agent (but see UI metric note) |
| Rate limit / otel+fastapi 500s / disk full | re-run (infra) | none, not counted |

## Generator bugs, with the failing cases

Not fixed in this branch, per instructions. All seen in `build.N.log` under `/home/claude/trial-p2/runs/run*/seeded/<app>/<model>/`.

1. **Generated reading router fails ruff (unused variable).** `server/routers/reading.py:91` (fleet, haiku run 1 and 2, opus run 1): `row = conn.execute(sa.insert(reading_table.readings).values(values).returning(...)).one()` assigns `row` and never uses it, so the generator's own lint gate (`F841`) fails with exit 3. Fleet codegen scores 0 / 31 / 0 because of it. Deterministic for a spec with a `reading` kind; the generator should not emit the binding.
2. **Generator test suite fails on its own generated apps, one failing test out of ~190 to ~206.** For conference, workorders, clinic, contracts (haiku, runs 1-3; 205/206, 188/189, 192/193, 177/180 pass). The failing names seen in build logs: `Signup: a second row with the same shiftId and volunteerId is 409` (rota, 6 occurrences), `Appointment: a moved booked appointment keeps endsAt in step and still cannot overlap` and `Appointment: endsAt cuts a fraction to milliseconds` (clinic), `CostCentre: a code not like CC-104 is refused with 400 and nothing is written`, and the `Expense: GET /expenses.csv ... / the CSV takes the list's filters / receipt keeps the id of its upload` group (expenses; one error is `Cannot read properties of undefined (reading 'base64')`). These are generated per-kind tests asserting behaviour the generated server does not implement (unique composite keys, derived `endsAt`, pattern refusal, CSV export, upload round-trip). The aggregate output keeps only the tail of the gate log, so the exact failing assertion for conference is not preserved.
3. **mypy failures on generated code.** feedback (haiku run 1): `error: Module "server" has no attribute "rules" [attr-defined]`; lab (haiku run 3): `Returning Any from function declared to return "str" [no-any-return]` in `tests/test_sample_cu...`. The generator emits code its own type gate rejects.
4. **Generator crash on a spec field: `Error: 'field'`** (feedback, haiku run 3): a KeyError in the generator rather than a spec diagnostic.
5. **Gate retries are not convergent for Opus.** 14 Opus cells ran into `RUN_CAP_USD` ($3 x call cap) retrying a gate that failed for one of the generator bugs above, which the model cannot fix because the failure is not in its spec or hook. The retry loop should stop when the same failure repeats.

Bugs 1-4 mean the 43-cell gate_failed + custom_failed total is not all model error.

## Bars from the plan

| Bar | Result | Verdict |
|---|---|---|
| Acceptance >= 95% (median app) | codegen 49% / 35%; plain 92% / 100% | codegen fails; plain Opus meets it |
| UI workflow 11 of 12 | best 3 of 12 in a run | fails, but the metric is suspect (below) |
| Fits the stack 12 of 12 | codegen 1-5 of 12 per run; plain Opus 10-12 | codegen fails |
| Design >= 3.0 of 5 (read as >= 60 of 100) | codegen 56 Haiku / 70 Opus; plain 44 / 61 | met by codegen Opus and, narrowly, plain Opus; unscored cells excluded |
| Cost p50 <= $1.50, p90 <= $3 per app | codegen Haiku $0.11/$0.26 passes; Opus $2.01/$3.09 fails both; plain Opus $2.55/$3.10 fails | Haiku only |
| Silent success 0 | codegen 0; plain 11 | codegen meets it |

## Caveats

- **The UI-workflow metric is not reliable.** The workflows were reference flows whose UI steps depend on filter and header contracts that several apps (plain especially) implement differently, and some workflows were not validated until partway through (three fixed: clinic notes newline, feedback topic case, lab refused moves). Nearly every plain Opus cell reports 0 UI passes against 100% HTTP acceptance, which points at the contract, not the apps. Do not read 0/36 as a measurement of UI quality.
- **Infra incidents** were re-run and their spend counted: 118 + 5 cells hit rate limits (removed and re-run), fastapi 0.165 with opentelemetry-api 1.46 produced 500s (16 cells re-judged, 6 seeded builds re-run), disk full (added prune/guard), prune deleting `dist` (run3 design redone). Cells killed mid-run had their estimated spend lines removed.
- Design coverage differs by arm (see above). The design score for plain apps is only for those that served the sample rows.
- 3 runs per cell is small; the haiku plain 0-score runs are single events.

## Honest assessment

On this held-out set the codegen path is not ready. Where it produced a working app it was faster, cheaper for Haiku, never silently wrong, and better looking, which is real. But its apps passed about half the acceptance tests against 90%+ for plain Opus, and more than half of its builds were stopped by the generator's own gate on code it generated. Fixing generator bugs 1-4 would likely move several apps (fleet, feedback, rota, expenses) a long way, but how far is not measured here, and the spec-owned failures (clinic, menu, lab, contracts at a constant 20%) would remain. The plain Opus arm is the strongest on correctness at similar cost, with the fit-the-stack and design gaps to codegen. I would not claim a codegen win from this data.
