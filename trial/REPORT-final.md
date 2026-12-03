# The final trial: four held-out apps, plain agent against codegen

Four business apps the generator was never tuned on, each built twice per run: once by a plain AI coding agent
writing the whole app by hand, and once by codegen, where the agent writes only the spec (plus small hook files for
rules the spec cannot say) and the generator writes the backend, the UI and the tests. Each arm ran with Haiku 5.5
and Opus 5.5, so a run is 16 builds. Run 1 found problems in the trial itself; they were fixed
([PR #25](https://github.com/hamilton-sky/seeded-codegen/pull/25)) and the whole trial ran again. Both runs were on
3 December 2026.

| App | Backend | What makes it hard |
|---|---|---|
| claims | TypeScript, MUI requested | claim lifecycle with 8 moves, items frozen after submit, approval needs an assessment, roles (adjuster, finance, manager), an owner, jobs and webhooks |
| hiring | TypeScript, terminal theme requested | roles and applications with two state machines, interview write-ups owned by their writer, offers need two passes, hiring fills a role at its headcount, webhooks |
| freight | Python, Tailwind requested | trucks and shipments with linked states (a truck goes on the road when its shipment departs), packages summed into weight and volume, no loading an empty shipment |
| courses | Python, ocean theme requested | waiting lists, seats handed to whoever waited longest, an 18-credit cap that counts waiting places, capacity changes that refill seats |

Every app is judged the same way: the acceptance tests written from its request (`trial/acceptance/09-12`), one
stepper workflow that drives the UI and the HTTP API (`targets/<app>/workflows/`), "fits the stack" (it
type-checks, its own tests pass, it builds, and it uses the libraries the request asked for), and screenshots of every
page in light and dark.

## Verdict

**The concept is proven for the part it set out to prove, and the trial also shows where it stops.** A cheap agent
that only writes a spec gets a complete, typed, tested, two-theme app with real business rules out of the generator
in about two minutes, and a strong agent doing the same gets the same correctness as a strong agent hand-writing the
app, at about half the cost and a quarter of the time. What codegen does not do is make a weak model as good as a
strong one, or make the generated UI as good as a strong model's hand-made one.

- **Correctness is a tie at the top.** In run 2, codegen with Opus passed 58 of 61 acceptance tests and all 4 UI
  workflows; the plain agent with Opus passed 59 and 4. Neither arm wrote a rule the other could not.
- **Cost and time favour codegen.** Opus: $5.97 against $10.54 for the four apps, 2.3 against 9.9 minutes per app.
  Haiku: $0.14 against $0.87.
- **Reliability favours codegen.** Its apps fit the stack 7 of 8 times in run 2 against 3 of 8, and its results
  moved least between runs (codegen Opus changed by at most 2 tests on any app; plain Opus hiring went from 1 to 15).
  A plain Haiku agent wrote nothing at all for hiring in run 2 and still reported success.
- **Haiku is not ready on either arm**, but codegen raises its floor: 51 of 61 against 44, and a UI that looks the
  same as the Opus one.
- **Design favours the strong plain agent.** Both reviewers below would rather ship plain Opus's screens for claims
  and freight. The generator's UI is consistent and correct in both themes, but it loses record identity (UUID
  headings, a dropped title column) and ignores density.
- **Most failures on both sides were the request, not the builder.** Run 1 found four ambiguous lines that every
  agent read the other way; run 2 found two more, and one acceptance test that asks for a right the request never
  grants.

How to continue: keep codegen as the default with a strong model for the spec, and spend the next round on what the
reviewers found (below), not on more targets. The generator's weak spots are now known and narrow.

## Results

Generated from `results-final-run1/runs/*.json` and `results-final-run2/runs/*.json`. Costs are the model calls
only; judging used no model.

### Per arm and model

| Arm | Model | Acceptance run 1 | Acceptance run 2 | UI workflows run 1 | UI workflows run 2 | Fits the stack run 1 | Fits the stack run 2 | Cost run 1 | Cost run 2 | Avg build time run 2 |
|---|---|---|---|---|---|---|---|---|---|---|
| Plain | Haiku 5.5 | 36 / 61 | 44 / 61 | 1 / 4 | 2 / 4 | 0 / 4 | 0 / 4 | $1.01 | $0.87 | 5.9 min |
| Plain | Opus 5.5 | 45 / 61 | 59 / 61 | 2 / 4 | 4 / 4 | 4 / 4 | 3 / 4 | $9.45 | $10.54 | 9.9 min |
| Codegen | Haiku 5.5 | 43 / 61 | 51 / 61 | 3 / 4 | 2 / 4 | 1 / 4 | 4 / 4 | $0.35 | $0.14 | 1.9 min |
| Codegen | Opus 5.5 | 54 / 61 | 58 / 61 | 3 / 4 | 4 / 4 | 2 / 4 | 3 / 4 | $4.67 | $5.97 | 2.3 min |
| **Plain** | **both** | **81 / 122** | **103 / 122** | **3 / 8** | **6 / 8** | **4 / 8** | **3 / 8** | **$10.46** | **$11.41** | **7.9 min** |
| **Codegen** | **both** | **97 / 122** | **109 / 122** | **6 / 8** | **6 / 8** | **3 / 8** | **7 / 8** | **$5.02** | **$6.10** | **2.1 min** |

### Per app, run 2 (run 1 in brackets)

| App | Arm | Model | Status | Acceptance | UI workflow | Fits the stack | Cost | Build time | Screenshots | First failure |
|---|---|---|---|---|---|---|---|---|---|---|
| claims | Plain | Haiku | ok | 20 / 20 (0 / 20) | passes (fails) | no: typecheck: exit 2 (no) | $0.35 | 9.1 min | [46](results-final-run2/screenshots/plain-haiku-claims/) | all checks passed |
| claims | Plain | Opus | ok | 20 / 20 (20 / 20) | passes (fails) | no: typecheck: exit 2 (yes) | $3.47 | 13.6 min | [46](results-final-run2/screenshots/plain-opus-claims/) | all checks passed |
| claims | Codegen | Haiku | ok | 20 / 20 (20 / 20) | passes (passes) | yes (no) | $0.05 | 2.1 min | [46](results-final-run2/screenshots/seeded-haiku-claims/) | all checks passed |
| claims | Codegen | Opus | ok | 19 / 20 (19 / 20) | passes (passes) | yes (no) | $0.83 | 1.3 min | [46](results-final-run2/screenshots/seeded-opus-claims/) | 1 of 20 failed; first: assessments stop once the claim is decided (Expected values to be strictly equal:) |
| hiring | Plain | Haiku | ok | 0 / 0 (16 / 16) | fails (fails) | no: no package.json (no) | $0.00 | 0.2 min | none | no package.json |
| hiring | Plain | Opus | ok | 15 / 16 (1 / 16) | passes (fails) | yes (yes) | $2.60 | 9.7 min | [48](results-final-run2/screenshots/plain-opus-hiring/) | 1 of 16 failed; first: who moves a role: recruiters hold and resume, managers close and reopen ({"error":"Only manager users may change roles"}) |
| hiring | Codegen | Haiku | ok | 14 / 16 (2 / 16) | fails (fails) | yes (yes) | $0.03 | 2.2 min | [48](results-final-run2/screenshots/seeded-haiku-hiring/) | 2 of 16 failed; first: who moves a role: recruiters hold and resume, managers close and reopen ({"error":"you are not allowed to do this"}) |
| hiring | Codegen | Opus | ok | 15 / 16 (13 / 16) | passes (fails) | yes (yes) | $0.74 | 1.6 min | [48](results-final-run2/screenshots/seeded-opus-hiring/) | 1 of 16 failed; first: who moves a role: recruiters hold and resume, managers close and reopen ({"error":"you are not allowed to do this"}) |
| freight | Plain | Haiku | ok | 12 / 13 (12 / 13) | passes (passes) | no: typecheck: exit 1 (no) | $0.46 | 10.3 min | [36](results-final-run2/screenshots/plain-haiku-freight/) | 1 of 13 failed; first: a shipment is cancelled before it leaves, not after ({"error":"Only a planned or loading shipment can be changed"}) |
| freight | Plain | Opus | ok | 13 / 13 (13 / 13) | passes (passes) | yes (yes) | $2.29 | 8.8 min | [36](results-final-run2/screenshots/plain-opus-freight/) | all checks passed |
| freight | Codegen | Haiku | ok | 12 / 13 (10 / 13) | passes (passes) | yes (no) | $0.04 | 2.1 min | [36](results-final-run2/screenshots/seeded-haiku-freight/) | 1 of 13 failed; first: packages: volume in cubic metres, and the shipment adds up count, fragile count, weight and volume ({"shipmentId":"0d02fd47-08f1-479b-941 |
| freight | Codegen | Opus | ok | 12 / 13 (11 / 13) | passes (passes) | yes (no) | $0.71 | 1.6 min | [36](results-final-run2/screenshots/seeded-opus-freight/) | 1 of 13 failed; first: packages: volume in cubic metres, and the shipment adds up count, fragile count, weight and volume ({"shipmentId":"f2b75590-948c-4251-8eb |
| courses | Plain | Haiku | ok | 12 / 12 (8 / 12) | fails (fails) | no: build: exit 1 (no) | $0.05 | 3.9 min | none | courses_waitlist: 1 failed of 43 steps; first: step 1 of 43 "UI: add a two-seat seminar" courses_create failed (courses_create: open_new() did not show the new  |
| courses | Plain | Opus | ok | 11 / 12 (11 / 12) | passes (passes) | yes (yes) | $2.19 | 7.4 min | [34](results-final-run2/screenshots/plain-opus-courses/) | 1 of 12 failed; first: a course with sign-ups stays; removing a student removes their sign-ups (Expected values to be strictly equal:) |
| courses | Codegen | Haiku | gate_failed | 5 / 12 (11 / 12) | fails (passes) | yes (no) | $0.01 | 1.1 min | [34](results-final-run2/screenshots/seeded-haiku-courses/) | 7 of 12 failed; first: a full course puts newcomers on its waiting list (Expected values to be strictly deep-equal:) |
| courses | Codegen | Opus | custom_failed | 12 / 12 (11 / 12) | passes (passes) | no: test: exit 1 (yes) | $3.69 | 4.6 min | [34](results-final-run2/screenshots/seeded-opus-courses/) | all checks passed |

Screenshots of every page, light and dark, are under `results-final-run2/screenshots/<cell>/` (and
`results-final-run1/` for run 1). Each app's source (plain) or spec and custom files (codegen) is under
`results-final-run<n>/artifacts/<cell>/`. The run-1 page:
[Final trial, run 1](https://claude.ai/artifact/PumYXwrqV894VM3FYNLJnu); run 2 with the verdict:
[Final trial: the verdict](https://claude.ai/artifact/3HCoMzHNK9jA8aFjAu5hLd).

## What run 1 surfaced, fixed before run 2

1. **The codegen arm could not choose a UI kit.** `run-seeded.mjs` gave the model a hand-built copy of the spec
   schema with no `ui`, so the claims (MUI) and freight (Tailwind) apps of both models failed the stack check. It now
   passes the generator's own `HOUSE_SPEC_JSON_SCHEMA`. In run 2, all four fit.
2. **The plain arm had no sign-in rule.** `UI-CONTRACT.md` never said how the page knows who is signed in, so plain
   apps invented a default user and "nobody signed in is refused" went through. The contract now names the two
   localStorage keys and says the UI starts signed out. Plain Haiku claims went from 0/20 to 20/20.
3. **Three request lines read two ways.** Every agent allowed a course with 0 seats and a truck that carries 0 kg,
   and most required sign-in to withdraw an application. The requests now say "at least one", "more than nothing"
   and "anyone may withdraw". The tests did not change.
4. **The judge read an error too early.** After clicking an action that should be refused, it read the Alert once,
   before the page drew it. Both plain freight apps failed on it; both pass on a re-judge with the fix.

## What run 2 surfaced

- **A generator bug, fixed in this PR.** A Python stub with only `before_*` hooks imported `HttpError` without
  using it, so the generator's own ruff gate failed before the model wrote a line. Codegen Haiku courses stopped
  there (5/12). The import now carries `# noqa: F401`; a test pins it, and the failing spec's stubs pass ruff.
- **Generated tests that ignore hooks.** The generated test `test_enrolment_status_is_set_by_the_server...` expects
  the spec's default status while the hook seats the student. It cost codegen Opus courses three gate retries
  ($3.69, its one expensive app) and is the next generator fix.
- **No strict lower bound.** The spec has `min` but no "greater than"; Opus wrote `min: 0` for package lengths and
  both codegen freight apps accepted a 0 cm package. Plain Opus applied common sense there.
- **One acceptance test asks for too much.** "who moves a role" (`10-hiring.test.mjs:125`) expects a recruiter to
  edit a role, but the request gives recruiters edit rights only on candidates and applications. All three hiring
  apps that ran in run 2 fail it, correctly.
- **Two more unclear request lines.** Courses says both "ever signed up" and "has sign-ups" for when a course can be
  removed; hiring lists interview "notes" without saying they are optional (codegen Haiku made them required).
- **The plain arm can report success with nothing built.** Plain Haiku hiring stopped after 3 turns and 12 seconds
  with an empty app; plain Haiku courses built an API with no UI. Both still say `ok`.

## A designer's view

*Reviewed from the run-2 screenshots (all four Opus pairs on list, detail, failed form and delete, light and dark,
and samples of the Haiku apps).*

Between the Opus builds, the designer would rather ship the plain apps: better in claims and freight, level in hiring
and courses. Codegen is the better floor: its Haiku apps look almost exactly like its Opus apps, while plain Haiku
has delete dialogs in the top-left corner with no backdrop and two apps that never built.

- **Claims.** Plain Opus is more finished: status as a pill, moves in their own panel, a solid red delete. Codegen
  gets the paper-like MUI look right but drops the Summary column, so rows link on "accident", and shows messages
  like "incidentDate must not be blank".
- **Freight.** Plain Opus matches "dark, compact": one-line cells, uppercase headers, a confirm that names the
  record. Codegen wraps "Reference / 1", puts the filters on two rows and cuts off the last column
  (`seeded-opus-freight/shipments-list-dark.png`).
- **Hiring.** Close, both on the terminal theme. Plain has more character but uses a UUID as link and heading; codegen
  wraps the UUID heading over four lines.
- **Courses.** A near tie, codegen slightly ahead: moves greyed out when not allowed, enrolments linked by student
  name where plain shows UUIDs.

As a design system, codegen always gets both themes right, shows which moves are allowed and puts every error inline,
and its floor does not depend on the model. It has no sense of record identity, ignores density, gives destructive
actions no weight and writes machine copy. Sameness suits back-office apps; it hurts where the request asked for a
character. First three changes: always show a human label column and use it as the heading; write messages from
field labels and put parent references first; let density and kit tokens carry the request (compact mode, a red
confirm that names the record, moves apart from Edit and Delete).

## A product owner's view

*Reviewed from the requests, the acceptance tests, both runs' results and the apps' source.*

The PO would trust codegen with Opus to deliver these apps: 58 of 61 and 4 of 4 UI workflows at about $1.49 and two
minutes per app, and the smallest swing between runs. Plain with Opus got the same rules right (59/61) for nearly
twice the money and four times the time. Neither arm is ready with Haiku.

- **Per app:** claims' one codegen miss (an assessment can still be removed after the decision) comes from a request
  that only says when one is written. In freight, plain did better: it refused a 0 cm package the request never ruled
  out. In courses, codegen Opus was perfect and plain Opus followed the request's prose over its API section.
- **Predictability:** codegen Opus moved by at most 2 tests per app between runs; plain Opus hiring went 1 to 15 and
  plain Haiku hiring 16 to 0. A team can plan around the first, not the second.
- **Cost:** codegen Opus is $0.71 to $0.83 per app, except courses at $3.69 from gate retries; budget for that
  tail on apps with heavy custom rules. Haiku's savings are not real while every Haiku result needs rework.
- **Before real use:** generated tests must respect hooks, and the spec needs a strict bound; the plain arm needs a
  completion gate and every failing test recorded, not just the first; and every acceptance test should be checked
  against its request, which should say who may edit each resource, bound every number and mark optional fields.

## How to continue

1. Fix the generator gaps this trial found, in this order: generated tests that respect hooks, a strict lower bound
   (`exclusiveMin`), a human label column and heading in every list and detail page, messages written from field
   labels, and a compact density.
2. Write requests to a checklist (who may do what on each resource, a bound for every number, optional fields
   marked) and review each acceptance test against its request before a trial.
3. Run each cell three times before trusting one result, and give the plain arm a completion gate.
4. Keep Opus (or a model of its class) for the spec; use Haiku only where its output is checked.

## Reproduce

```bash
npm run build
cells=""; for a in plain seeded; do for t in claims hiring freight courses; do for m in haiku opus; do cells="$cells $a-$m-$t"; done; done; done
PHASE4_RUNS=/home/claude/trial-final-run2 PHASE4_RESULTS=$PWD/trial/results-final-run2 PHASE4_MAX_TOTAL_USD=45 \
  node trial/phase4/driver.mjs --only $cells
```

Run 1 used `trial-final-run1` and `results-final-run1`, and its cells were judged again with
`--rejudge` after the judge fixes in PRs #24 and #25. Run 1 cost $15.48 and run 2 $17.51, against a $45 cap
per run.
