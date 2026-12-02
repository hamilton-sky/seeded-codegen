# Trial run 2: fix what run 1 found, move to the new stepper, add three complex targets, run 32 cells — Spec

## Problem

Run 1 of the Phase 4 trial (`trial/REPORT-phase4.md`, `trial/results-phase4/`, 2026-12-01) compared a
plain AI coding agent with the seeded generator on five targets, with Haiku 5.5 and Opus 5.5. Several of
its results trace to the harness rather than to the arms. The requests left names out that the checks rely
on: inventory's adjustment field `delta` and the 204 of a delete. The acceptance harness counted an app as
started only when `GET /` answered, so plain Haiku's contacts app, whose UI redirect loops, scored 0 of 5
API checks it never ran. `UI-CONTRACT.md` gave `adjust`/`amount` as its counter example, said nothing
against full page loads, and did not say that panel-frame-ui ships light colours only. The seeded model
wrote its custom files without seeing `hooks.ts` (`Change`, `HookContext`), and the stub told it to throw
`HttpError` without importing it. Minor findings from run 1's reviews are still open in
`plans/trial-all-targets/followups.md`.

Meanwhile the stepper the judge runs on moved. playwright-stepper-framework main (491814f, now 44b0d51)
puts domains under `stepper/domains/{web,db,http,mac,noop}`, warns about a top-level workflow `domain`
key, types every action's params, and ships a book: `stepper book`, `validate --json`, and
`stepper/agent_api.py` (`make_step`, `validate_flow`, `save_flow`). The local checkout is still at
0238d32. `trial/stepper.mjs`, `trial/accept-ui.mjs` and the tests' fake checkouts look for
`stepper/sites/http/`, which is gone. And the five targets are simple CRUD: none puts real rules in the
backend, which is where a generator might struggle most.

## Goal and the bar

Run 2 of the trial: 8 targets (todo, books, contacts, inventory, blog, and the new booking, orders and
projects), 2 arms (plain, seeded), 2 models (Haiku 5.5, Opus 5.5), one run per cell. That is 32 cells,
spending at most $50 in all. It runs after run 1's findings are fixed, on the new stepper main, and with
three targets whose rules live in the backend. It ends in `trial/REPORT-phase4-run2.md`, which compares
run 2 with run 1 on the five old targets and reports the complex ones.

**The bar** (ticket 09 proves it):

- Every run 1 finding in the report's `## Fixes since run 1` section is fixed or explained.
- `node trial/phase4/driver.mjs --validate` prints `validate: 9 workflows valid, 0 invalid` on the new
  stepper main. Every judge workflow validates.
- `PHASE4_RUNS=/home/claude/trial-phase4-run2 PHASE4_RESULTS=trial/results-phase4-run2 node trial/phase4/driver.mjs --status`
  prints `phase4: 32 of 32 cells have a result`. The driver either completed all 32 cells, or stopped at
  $50 and gave the rest `budget_stop` results.
- `PHASE4_RESULTS=trial/results-phase4-run2 node trial/phase4/report.mjs --check --report trial/REPORT-phase4-run2.md --compare trial/results-phase4/all-runs.json`
  prints `report: 32 cells, every metric filled`.
- On the new stepper main, all of these pass:
  - `npm run accept:ui` prints `accept:ui: 9 workflows passed, 0 failed, <S> screenshots`;
  - `npm run accept:backend` prints `<P> passed, 0 failed`;
  - `npm run build && node --test "dist/**/*.test.js"` prints `# fail 0`.

## Stories

### Story 1: Requests, harness and contract fixed after run 1

**As a** person reading the trial, **I want** every name and status a check relies on to be in the
request, the app's liveness to be judged on its API, and the UI contract to say what run 1 found missing,
**so that** a failure means the arm got something wrong, not the harness.

- [ ] Each wired target's `requests.md` names, in backticks, every JSON field that its acceptance file or
      workflows send or read (`delta` included). It also names every query parameter, every literal path
      segment (`/adjust`), and every HTTP status they assert (201, 200, 204, 400, 404, 409, as used). It
      says that a delete answers 204 with no body.
- [ ] `node --test dist/phase4-requests.test.js` fails if an acceptance file or workflow of any wired
      target uses a body field, query parameter, path segment or status that the target's `requests.md`
      does not name. The test names the target, the file and the missing name.
- [ ] `trial/acceptance/harness.mjs` `startApp(dir, readyPath)` counts the app as started once
      `GET <readyPath>` (the target's first resource list, e.g. `/todos`) answers 2xx. Redirects are not
      followed. When the app does not start within 60 s, the error says which path was asked and what came
      back last: the status and `Location` of a redirect, with `redirect loop` when it points back at a
      path already seen; a status; or the connection error.
- [ ] `trial/phase4/UI-CONTRACT.md`:
      - gives a counter example that is no target's action or input;
      - says that moving between pages stays in the page (no full page load such as
        `window.location.assign` or `location.href = ...`);
      - says that panel-frame-ui ships light colours only, so the app supplies its dark values under
        `[data-theme="dark"]`, and how.

      `node --test dist/phase4-docs.test.js` fails when the contract names a reference spec's counter
      action, counter input or custom action as code.

### Story 2: Workflows run and validate on the new stepper main

**As** the judge, **I want** the trial's stepper tooling on the new stepper main, with every workflow
checked by the stepper's own validator, **so that** a workflow that cannot run is refused before it costs
anything.

- [ ] The checkout at `STEPPER_DIR` (default `/home/claude/playwright-stepper-framework`) is on
      playwright-stepper-framework main, 491814f or later.
- [ ] `trial/stepper.mjs run` and `trial/accept-ui.mjs` refuse (exit 2, nothing installed) a checkout
      without `stepper/domains/http/register.py`. The message says to update the checkout to main 491814f
      or later.
- [ ] Every action of the generated stepper site (`src/web/stepper-site/resource_actions.py`) declares
      `params` (the stepper's `stepper.engine.params.Param`) for exactly the `extra` keys it reads, and its
      PageModule sets `action_prefix`. A step with a misspelled param fails validation with the stepper's
      `unknown_param`.
- [ ] No workflow in `targets/*/workflows/` or `src/fixtures/` has a top-level `domain` key.
- [ ] `.github/workflows/ci.yml`'s accept:ui job checks out the stepper at the same commit as the local
      checkout (491814f or later), no longer 0238d32, and passes there.
- [ ] `node trial/stepper.mjs validate (--site <dir> | --spec <spec.json> --name <name>) <workflow.json>...`
      validates each workflow with the stepper's `validate --json`, with that site installed in a
      throw-away copy of the checkout. It prints a verdict per workflow and a totals line, and exits 0
      when all are valid (Interfaces).
- [ ] `node trial/stepper.mjs book (--site <dir> | --spec <spec.json> --name <name>) <chapter>...` prints
      those chapters of the stepper book, with that site installed in a throw-away copy.
- [ ] `trial/stepper.mjs run` validates every workflow it was given after installing the site, before
      starting any app. If any workflow is invalid, it refuses (exit 2): the first line names the workflow
      and its first error. Nothing is started, and what it installed is removed.
- [ ] A failed workflow's verdict names the first failing step:
      `first: step <i> of <n> "<description>" <action> <status> (<error>)`. Here `<n>` is the workflow
      file's step count.

### Story 3: The seeded model sees the types its custom files use

**As** the seeded arm, **I want** the custom-file prompt to show the generated types the stub uses, and
the stub to import what it tells me to throw, **so that** the model never has to guess a shape.

- [ ] The custom-file prompt (`trial/phase4/run-seeded.mjs`) shows, after the stubs:
      - the generated `src/server/hooks.ts` (`HookContext`, `Change`, `actionRoute`);
      - the `HttpError` export line of `src/server/http.ts`;
      - every module the stubs import (`../db/<x>-schema.ts`, `../shared/<x>.ts`);
      - every resource's `src/db/<x>-schema.ts`.

      Each is read from the generated app at run time.
- [ ] A stub that says `throw new HttpError` imports it: every stub with `beforeCreate`, `beforeUpdate`,
      `beforeDelete` or an action has `import { HttpError } from "./http.ts";`. Only a stub whose hooks
      are all `after*` hooks leaves the import out.
- [ ] `httpErrorHint` is gone from `run-seeded.mjs`, and so is the extra prompt line it added.
- [ ] When the generator's stdout was cut (`stdoutCut`), the run's `reason` gets a note saying that stub
      paths may be missing.

### Story 4: Self-checks in the spec

**As** the seeded model, **I want** to add test steps to the spec, built from the stepper book's blocks,
**so that** the app ships self-tests the stepper has validated. They are never used to score the trial.

- [ ] A house spec may have `checks: [{ name, description, steps: [{ action, description, extra? }] }]`
      (Interfaces). `validateHouseSpec` checks their shape.
- [ ] `node dist/backend/build.js <spec> <out> --ui <name>` writes each check as
      `stepper-site/stepper/sites/<name>/workflows/<name>_check_<check name>.json`. Before anything is
      written, it validates every check with the stepper (`trial/stepper.mjs`'s validate, the app's own
      site installed). A bad block or param exits 2 with one `- checks[<i>] "<name>": ...` line per
      problem, carrying the book's message, `fix` and `see`.
- [ ] A spec with `checks` and no `--ui` exits 2 (the checks live in the stepper site). A stepper that
      cannot be run exits 3 with `GATE FAILED (stepper validate)`.
- [ ] A spec without `checks` renders byte for byte as before (`src/render-golden.test.ts`).
- [ ] The seeded spec prompt shows the `Check` types (through `specTypes()`) and these book chapters,
      read at run time with the target's name: `rules`, `site/<target>`, `block/http_request`,
      `block/http_assert_status`, `block/http_assert_json`, `block/http_store`. It says the checks are the
      app's own and are not used to judge it. The structured-output schema allows `checks`. If the book
      cannot be read, the seeded runner refuses (exit 2) before any model call.
- [ ] The judge never reads an app's `stepper-site/` (unchanged), so checks never score.

### Story 5: The driver validates before it spends

**As** the person paying for the run, **I want** every judge workflow validated before any cell starts,
and the loose ends run 1's reviews left closed, **so that** money is never spent on a workflow that cannot
run.

- [ ] `node trial/phase4/driver.mjs --validate` renders each wired target's reference site, validates
      that target's workflows through `trial/stepper.mjs validate`, and prints per target
      `<t>: <V> valid, <I> invalid`. Under it go the problems, and last
      `validate: <N> workflows valid, <I> invalid`. Exit 0 when all are valid, 1 when any is invalid, 2
      when the stepper cannot be run. It spends nothing and takes no lock.
- [ ] A driver run without `--status` or `--rejudge` does the same before its first arm run. If any
      workflow is invalid, or the stepper cannot be run, it exits 2 and starts no cell.
- [ ] Before each arm run, the driver checks that `driver.lock` still holds its own pid. If it does not,
      it starts no further arm runs, waits for its running children, prints
      `driver.lock now holds pid <p>; stopped starting cells` on stderr, and exits 1.
- [ ] A marker with `pid: null` gives an `arm_failed` reason. The reason says the runner may never have
      started and that deleting the cell's result file lets it run again.
- [ ] An `error` on a child's log stream (for example `<PHASE4_RUNS>/logs/<cell>.arm.log` is a folder) does
      not crash the driver. The child is stopped and the run counts as failed with the reason
      `could not write its log <file>: <message>`:
      - an arm run that left no run.json gives the cell an `arm_failed` result (`infra: true`, counted at
        its cell cap) whose `reason` contains that text;
      - a judge run gives the cell a result with `infra: true` whose `crash` contains it.

      The driver goes on with the next cell.
- [ ] `outOfCoverage()` covers each rule target in `RULE_WORKFLOWS` (Interfaces), not just inventory.
      When the rule workflow failed, its result carries `stoppedAt: { step, of, description }`, parsed
      from the verdict.
- [ ] The handling label takes the failing step into account. A seeded cell that declared hooks or
      actions and wrote custom files, and whose rule workflow failed at a known step, is labelled
      `declared, failed at step <i> of <n>`, not `declared, not working`. (In run 1, seeded-opus-inventory
      failed only on the field name, at the adjust step, and was labelled `declared, not working`.)
      `declared, not working` is left for a rule workflow that gave no failing step. The report's
      out-of-coverage table shows the label, and the failing step's description in a `Failing step`
      column.
- [ ] `report.mjs --compare <run-1 all-runs.json>`:
      - writes the run-2 report shape (Interfaces);
      - adds a generated comparison table for the five old targets;
      - with `--check`, requires prose under the run-2 headings.

      Without `--compare`, `report.mjs` behaves as before.
- [ ] The driver counts 4 cells per wired target (a folder of `targets/` with `target.json` and
      `workflows/`), not a fixed list of five: with `<W>` targets wired,
      `PHASE4_RESULTS=<an empty folder> node trial/phase4/driver.mjs --status` prints
      `phase4: 0 of <4 × W> cells have a result` (20 with the five old targets, 32 once all eight are
      wired).

### Story 6: Room booking target

**As** the trial, **I want** a room booking target whose overlap rule lives in the backend, **so that**
the arms are measured on a rule across rows.

- [ ] `targets/booking/` holds:
      - `requests.md` (the rules in Interfaces, every name in backticks);
      - `target.json` (`spec` is `targets/booking/spec.json`; `acceptance` is
        `trial/acceptance/06-booking.test.mjs`);
      - `spec.json`, the reference spec with hooks and the `cancel` action;
      - `custom/src/server/*.custom.ts`;
      - `workflows/booking_overlaps.json`, built from the book's blocks.
- [ ] `node trial/accept-backend.mjs booking` prints `booking: <N> passed, 0 failed`. The acceptance file
      was written from `requests.md` alone. `accept-backend.mjs` copies `targets/<t>/custom/` into the app
      before generating whenever the spec it builds declares hooks or actions.
- [ ] `node trial/accept-ui.mjs booking` passes `booking_overlaps`, and `trial/stepper.mjs validate`
      reports it valid.
- [ ] A rule a hook checks holds under concurrent requests: in a generated app, the hooks and the write they
      guard run in one transaction (§ Decisions, "Hooks and their write in one transaction"). Two overlapping
      bookings sent at once give one 201 and one 409, and one booking is stored.

### Story 7: Orders target

**As** the trial, **I want** an orders target where placing reserves stock and computes a total,
**so that** the arms are measured on a rule that writes across resources.

- [ ] `targets/orders/` is wired like booking (Interfaces): `trial/acceptance/07-orders.test.mjs` and
      `workflows/orders_stock.json`.
- [ ] `node trial/accept-backend.mjs orders` prints `orders: <N> passed, 0 failed`, and
      `node trial/accept-ui.mjs orders` passes `orders_stock`.

### Story 8: Project tasks target

**As** the trial, **I want** a project tasks target with a status workflow and a rule across rows,
**so that** the arms are measured on allowed moves and on a close that depends on other rows.

- [ ] `targets/projects/` is wired like booking (Interfaces): `trial/acceptance/08-projects.test.mjs`
      and `workflows/projects_workflow.json`.
- [ ] `node trial/accept-backend.mjs projects` prints `projects: <N> passed, 0 failed`, and
      `node trial/accept-ui.mjs projects` passes `projects_workflow`.

### Story 9: Run 2 and its report

**As** the user, **I want** the 32 cells run once within $50 and reported against run 1, **so that** I
can see what the fixes, the new stepper and the complex targets changed.

- [ ] The driver ran into a fresh `PHASE4_RUNS` (`/home/claude/trial-phase4-run2`) with
      `PHASE4_MAX_TOTAL_USD=50` and `PHASE4_RESULTS=trial/results-phase4-run2`. Cells start in the order
      todo, books, contacts, inventory, blog, booking, orders, projects. Within a target the order is
      plain-haiku, seeded-haiku, plain-opus, seeded-opus.
- [ ] `trial/results-phase4-run2/` was committed after a secret scan.
- [ ] `trial/REPORT-phase4-run2.md`:
      - has every metric filled;
      - lists each run 1 finding under `## Fixes since run 1` as fixed (where) or explained (why);
      - compares the five old targets with run 1;
      - reports the complex targets, including which seeded cells needed custom files and whether those
        worked.
- [ ] `README.md` links the new report beside run 1's.
- [ ] Run 2's PR merges only once CI (`.github/workflows/ci.yml`) is green on it.

## Scope

In:

- Run 1 fixes 1 to 5 of the brief:
  - requests naming, and the test that holds them to it;
  - harness liveness;
  - the UI contract;
  - the seeded prompt and stub;
  - the run's open minors in `plans/trial-all-targets/followups.md`: the driver lock re-check, the
    null-pid marker reason, the log stream error listener, the judge refusal's first line, and the
    run-seeded stdout cut note. The out-of-coverage label also takes the failing step into account.
- The new stepper main:
  - the checkout, and the stepper pin of CI's accept:ui job;
  - `trial/stepper.mjs`, `trial/accept-ui.mjs`, the generated stepper site and the workflows;
  - validate and book through the stepper's own CLI;
  - the driver validating every judge workflow before spending.
- Spec `checks`, validated by the stepper and never used to score.
- Three complex targets, wired like the five.
- Two field options in the house spec, so the new targets' date and status rules can pass the generator's
  own gate: `format: "date"` and `values` (§ Decisions, "New targets and the generator"; plan repair after
  ticket 06).
- Hooks, custom actions and the write they guard in one transaction, so a rule across rows holds under
  concurrent requests (§ Decisions, "Hooks and their write in one transaction"; plan repair 4, after ticket 06's
  review).
- Run 2 (32 cells, $50), its results and `trial/REPORT-phase4-run2.md`.

Not in scope:

- The plain agent's isolation: it stays as run 1 (`trial/phase4/run-plain.mjs`).
- Scoring with the spec checks: the judge keeps the request-based workflows and acceptance files.
- More than one run per cell.
- The Python backend: Phase 5.
- The final trial with four new apps: a later phase.
- Editing run 1's results or report: `trial/results-phase4/` and `trial/REPORT-phase4.md` stay as they
  are.
- Growing the generator to fit the new targets beyond those two field options and the hook transaction: a rule the spec cannot say
  (across fields, rows or resources) goes in a custom file, and the report says so.
- The open minors in `followups.md` that are not on the brief's list. Each stays in that file:
  - run-seeded's `stubPathProblem` doc comment sitting above the wrong function;
  - run-plain's `smoke` printing without `printable()`;
  - the judge's `descendants()` crashing on EACCES under `hidepid`;
  - the CLI dumpable-window note.
- The `trial/stepper.mjs check` subcommand. Nothing uses it any more. On the new main every install fails
  the stepper's own `test_layout_pinned.py`, which pins the set of components, so `check` would report
  failures. It is left as it is, and its header says so.

## Happy path

1. Ticket 01 moves the checkout to origin/main and CI's pin with it. `npm run accept:ui` passes its 6
   workflows there.
2. Ticket 02: `node trial/stepper.mjs validate --spec targets/inventory/spec.json --name inventory targets/inventory/workflows/*.json`
   prints `2 valid, 0 invalid`.
3. Ticket 03 rewrites the five requests so they name everything, and the requests test passes.
   `accept:backend` still passes with `startApp(dir, '/todos')`.
4. Ticket 04: a seeded model's spec with a `checks` entry that misspells `store_id_as` gets back
   `- checks[0] "smoke": steps[0].extra.store_ide_as: unknown_param: ...`. It then fixes the spelling, and
   the app is written with `stepper-site/stepper/sites/todo/workflows/todo_check_smoke.json`.
5. Ticket 05: `node trial/phase4/driver.mjs --validate` prints `validate: 6 workflows valid, 0 invalid`.
6. Tickets 06 to 08 wire booking, orders and projects. `accept:backend` and `accept:ui` pass all eight
   targets, and `--validate` prints `validate: 9 workflows valid, 0 invalid`.
7. Ticket 09: the probe and smoke pass. The driver validates, runs the 32 cells within $50, and judges each
   cell. The report is written from the results, checked, scanned and committed.

## Edge cases

| Trigger | Expected behaviour | Handled in ticket |
|---|---|---|
| An acceptance file posts `{ "delta": 3 }` and `requests.md` never says `` `delta` `` | `phase4-requests.test.js` fails naming the target, the file and `delta` | 03 |
| A test asserts `204` and the request never says 204 | the requests test fails naming the status | 03 |
| The app's `/` redirects to itself, but `/contacts` answers 200 | the harness counts the app as started; the API tests run | 03 |
| `GET /todos` keeps answering 302 to `/todos` | after 60 s: `app did not start in 60s: GET /todos: redirect loop (302 to /todos)` and the app's log | 03 |
| Nothing listens on the port | after 60 s: `... GET /todos: <connection error>` and the log | 03 |
| `UI-CONTRACT.md` uses `adjust`/`amount` (inventory's counter) as an example | `phase4-docs.test.js` fails naming it | 03 |
| `STEPPER_DIR` is the old 0238d32 layout (`stepper/sites/http/`) | `stepper.mjs run` and `accept-ui.mjs` exit 2: update to main 491814f or later (ticket 01); `validate` and `book` refuse the same way (ticket 02) | 01, 02 |
| A workflow passes `store_ide_as` to `todo_create` | `stepper.mjs validate`: `<wf>: invalid` / `steps[4].extra.store_ide_as unknown_param: ...`; exit 1 | 02 |
| `stepper.mjs run` is given an invalid workflow | exit 2 before any app starts, first line naming the workflow and its first error; the install is removed; the judge records `infra` with that line | 02 |
| `stepper.mjs validate` cannot run Python, or the output is not JSON | exit 2 naming the command and its last output lines; the temp copy is removed | 02 |
| Two seeded builds validate checks at the same time, and the judge is running a workflow | each validates in its own `mkdtemp` copy; `out/stepper-sandbox/` and the install manifest are not touched | 02, 04 |
| A `checks[i].name` is `../x` or `A B` | `validateHouseSpec`: `checks[0]: name must match ^[a-z][a-z0-9_]{0,40}$`; exit 2; nothing written | 04 |
| A check step uses a block the app does not have, or a site block with `css` | exit 2, one `- checks[...]` line carrying the book's message | 04 |
| A spec with `checks` and no `--ui` | exit 2: checks are written into the stepper site, which needs `--ui` | 04 |
| `checks` given but `STEPPER_DIR` is missing | exit 3 `GATE FAILED (stepper validate): ...`; nothing written | 04 |
| The seeded runner cannot read the book (no stepper) | exit 2 before any model call; the driver stops as for any refusal | 04 |
| A hooks-only stub with only `afterCreate` | no `HttpError` import (it says nothing about throwing it) | 04 |
| A target workflow is invalid when the driver starts | exit 2 before any arm, listing the problems; no ledger line | 05 |
| Another driver took the lock over between two cells | the first driver starts no further arm runs, finishes what runs, prints `driver.lock now holds pid <p>; stopped starting cells` on stderr, and exits 1 | 05 |
| A marker has `pid: null` | `arm_failed`; the reason says the runner may never have started and that deleting `<PHASE4_RESULTS>/runs/<cell>.json` lets it run again | 05 |
| A child's log file cannot be written (a folder in its place, EACCES, disk full) | the child is stopped; that run fails with `could not write its log <file>: <message>` (`arm_failed` `reason`, or the judge result's `crash`); the driver goes on | 05 |
| A seeded cell with hooks and custom files fails its rule workflow at step 11 of 15 | its result gets `stoppedAt` `{step: 11, of: 15, description}` and the label `declared, failed at step 11 of 15`; the report's row shows both | 05 |
| An overlapping booking whose room is free only because the earlier booking was cancelled | 201: a cancelled booking's dates are free | 06 |
| A booking that ends on the day another starts | not an overlap: 201 | 06 |
| Two overlapping bookings for one room sent at the same moment | one 201 and one 409; one booking stored | 06 |
| Placing an order with one line whose product lacks stock | 409; no product's stock changed; the order stays `draft` | 07 |
| A task moved from `todo` straight to `done` | 409; the task unchanged | 08 |
| The $50 limit binds before cell 32 | the rest get `budget_stop`; `--status` still prints 32 of 32 | 09 |

## Design

```
 targets/<t>/workflows/*.json ──┐
 targets/<t>/spec.json ─────────┤
                                ▼
 driver.mjs --validate / start  [ trial/stepper.mjs validate ]
   │ (render reference site)        │ mkdtemp copy of STEPPER_DIR
   │                                │ + site, python main.py
   │                                │ validate --json
   │◄── "<t>: V valid, I invalid" ──┘
   │ any invalid ──► exit 2, no cell, no spend
   ▼
 cells (32, $50)
   ├─ run-plain.mjs  (unchanged isolation; fixed requests + contract)
   └─ run-seeded.mjs ── spec (+checks, book chapters) ──►
         [ build.js ] ── checks ──► stepper-tools validate ──┐
            │ bad block/param: exit 2 "- checks[i]..." ◄─────┘
            │ (back to the model, shared retry budget)
            ▼ stubs ──► prompt with hooks.ts + schemas ──► custom files
   ▼
 judge.mjs ── stepper.mjs run --site <reference> ──► validate first
   │            invalid: exit 2 ──► judge infra (no score)
   │            failed step: "first: step i of n ..."
   ▼
 all-runs.json ──► report.mjs --compare run-1 ──► REPORT-phase4-run2.md
```

`src/web/stepper-tools.ts` (new) is the one place that talks to the stepper's CLI outside a run. It
copies `STEPPER_DIR` without `.git`, `__pycache__` and `stepper/reports` into a fresh `mkdtemp` folder.
Then it copies a site's `poms/` and `stepper/` into the copy and runs `python stepper/main.py validate
--json <paths>` or `book <chapter>` there. It parses the answer and removes the folder. `trial/stepper.mjs`
(after `npm run build`) and `src/backend/build.ts` both use it. `run` keeps its own install in the target,
and validates there with the same parser.

### Decisions

- **Where validate and book run.** Option A: a compiled module that drives the stepper's documented CLI
  (`validate --json`, `book`) in a throw-away copy. Option B: `python -c` calls into
  `stepper.agent_api`. Option C: the existing `out/stepper-sandbox/` and its manifest. Chosen: A. The
  CLI is the interface the book documents. A copy per call never collides with a parallel seeded build
  or the judge's install, and C allows one sandbox per repo. B ties the repo to the stepper's Python
  internals.
- **When checks are validated.** Option A: before anything is written, as spec problems (exit 2).
  Option B: as a gate step after writing (exit 3). Chosen: A. `run-seeded.mjs` already sends exit-2
  lines back to the model under the shared retry budget, so "a bad block or param fails the build with
  the book's error" needs no new loop. Exit 3 is kept for a stepper that cannot be run.
- **Checks without `--ui`.** Option A: refuse. Option B: write them somewhere else. Chosen: A. The
  workflows need the app's site blocks, which only `--ui` writes.
- **What the custom-file prompt shows.** Option A: `hooks.ts` only, as the brief words it. Option B: also
  the `HttpError` export, the modules the stub imports, and every resource's `src/db/<x>-schema.ts`.
  Chosen: B. The new targets' rules query other tables (bookings of a room, products of an order's
  lines). A model guessing a module path or a table's export name is the failure run 1 found. The report's
  fairness note records it.
- **Order lines.** Option A: lines as their own resource (`/order-lines`, `orderId`, `productId`,
  `quantity`). Option B: a `lines` array in the order's body. Chosen: A. The spec language has no array
  fields, so B would leave the seeded arm unable to express the request at all. That would measure an
  impossible case, not where custom files are needed.
- **Cancelling a booking.** Option A: a `cancel` action that keeps the row with `status: "cancelled"`.
  Option B: `DELETE`. Chosen: A. The request says cancel, and keeping the row shows that the dates are
  free while the booking stays readable.
- **Harness readiness path.** Option A: each acceptance file passes its first resource list path to
  `startApp(dir, readyPath)`. Option B: the judge sets an environment variable. Chosen: A.
  `accept-backend.mjs`, the plans' tests and a person at a shell run the files directly too.
- **The requests test.** A new `src/phase4-requests.test.ts`, rather than more cases in
  `phase4-docs.test.ts`, so a failure names the requests rule by its file. Names must appear in
  backticks, so that a field is named on purpose and not matched by an accident of prose.
- **Out-of-coverage across targets.** Option A: generalise `outOfCoverage()` to a table of rule
  workflows (inventory, booking, orders, projects). Option B: keep it inventory only. Chosen: A. The
  brief asks how codegen handles rules in the backend, and these are exactly those rules. "approximated"
  stays inventory only (it reads an `archived` field).
- **The out-of-coverage label.** Option A: the label names the step the rule workflow stopped at
  (`declared, failed at step <i> of <n>`), and the table shows that step's description. Option B: mark
  in each rule workflow which steps test the rule, and label a failure before them "implemented, failed
  outside the rule". Chosen: A. It reads only what the run observed, needs no marking in four judge
  workflows, and does not claim the rule works: run 1's seeded-opus-inventory failed at the rule's own
  step (adjust on an archived item answered 400 because of the field name), so B would still have called
  it not working. The prose under `## Out-of-coverage handling` reads the step.
- **How checks reach the site.** Option A: an optional third argument, `renderWeb(model, name, checks)`,
  passed on to `renderStepperSite`. Option B: `buildApiModel` copies `checks` into `ApiModel`. Chosen: A.
  `ApiModel` stays the backend's model, and the judge and the driver, which call `renderWeb(model, name)`
  for the reference site, can never write a check, so checks stay out of scoring by construction.
- **The run-2 report.** Option A: `report.mjs --compare <run-1 all-runs.json>` switches to the run-2
  headings and adds the comparison table. Option B: a second report script. Chosen: A, one generator.
  Without `--compare`, nothing changes. Run 1's own `--check` now counts 32 expected cells and reports
  the 12 new ones missing. Run 1's report is not edited (out of scope), and run 2's Reproduce section
  says so. `## Cleanup needed` stays, as in run 1 (estimated by reading, for all 32 cells), so the
  comparison with run 1 keeps every section.
- **Per-cell caps (brief, Unsure).** Kept as run 1: plain $1/$4, seeded 5 × $0.25/$1. Plain Opus spent
  at most $1.25 a cell in run 1, against a $4 cap. 32 cells at their caps come to $90, so the $50 total is
  what binds, and the driver's reservation rule already stops there.
- **The book for the plain agent (brief, Unsure).** Not given. Both arms get the same documents as run 1
  plus the fixed contract. Only the seeded spec prompt gets the book chapters, for `checks`. The report
  says so.
- **New targets and the generator (brief, Unsure; revised by a plan repair).** The plan first chose no new
  spec feature: the custom files would carry date checks and enums too. Ticket 06 found that this cannot
  pass: `build.js`'s gate runs the generated tests, which sample every string as `<field>-<n>`, so a hook
  refusing a non-date `start` or a status outside the list fails the reference app's own build (exit 3),
  and a seeded cell's the same way.
  - Option A: a hand-owned generated test in the reference (`.codegen-keep`). This fixes the reference only,
    and leaves every seeded cell measuring a generator limit.
  - Option B: two field options, `format: "date"` and `values`, enforced by the generated zod schema and
    obeyed by the generated samples.
  - Option C: drop the date rule. This breaks § Interfaces.

  Chosen: B, the conductor's recommendation after ticket 06 stopped, put to the user on a decision card.
  It is the one generator growth in run 2 (ticket 06).
  - The three targets otherwise use fields, refs, nested lists, hooks and actions.
  - Their custom files carry what crosses fields, rows or resources: end after start, overlap, allowed
    moves, stock reservation, totals and closing rules.
  - The generated samples put a row's dates in order and keep rows' dates apart, so those hooks accept
    them.

  The report says which seeded cells declared hooks, actions or the new options, and whether they worked.
- **Hooks and their write in one transaction (plan repair 4, after ticket 06's review).** Ticket 06's review found
  that two concurrent `POST /bookings` can both pass the overlap check: the generated router runs `beforeCreate` and
  the insert as separate statements, with no transaction (the escape-hatches feature chose that, because drizzle's
  transaction handle is a different type from `Db`). Ticket 07's `place` meets the same limit.
  - Option A: every generated handler that calls a hook or a custom action runs the hook(s) and the write in one
    `db.transaction`, and the hooks get the transaction as `ctx.db` (`HookContext = { db: Tx }`).
  - Option B: keep the generator, and record the race as a known limit of the reference and of every seeded cell.

  Chosen: A, the architect's call (made by the conductor). A generator whose hooks cannot hold an invariant is a
  flaw in the generator, not in the target. On PGlite a transaction holds the database's only connection until it
  ends, so concurrent hook paths run one at a time (ticket 06 names the installed source). A throw anywhere inside,
  an after-hook included, undoes the write. Handlers that call no hook stay as they are, so no golden hash moves.
- **`accept-backend.mjs` and `custom/`.** Option A: copy `custom/` whenever the spec it builds declares
  hooks or actions. Option B: always copy it. Chosen: A. Inventory's `target.json` spec declares none,
  and its `item.custom.ts` imports `./hooks.ts`, which is then not generated.

## Interfaces

### `trial/stepper.mjs` (after `npm run build`)

```
node trial/stepper.mjs validate (--site <dir> | --spec <spec.json> --name <name>) <workflow.json>...
node trial/stepper.mjs book     (--site <dir> | --spec <spec.json> --name <name>) <chapter>...
node trial/stepper.mjs run [--sandbox] [--site <dir>] <appDir> <workflow.json>...    (as before)
```

- `--spec/--name` renders the stepper site from that spec with the compiled `buildApiModel` and
  `renderWeb`, as the judge renders its reference.
- `validate` prints, per workflow in the order given:
  - `<stem>: valid`, followed by each warning as `  warning <path> <code>: <message>`; or
  - `<stem>: invalid`, followed by each error as `  <path> <code>: <message>[; fix: <fix>][; see <see>]`.

  The last line is `<V> valid, <I> invalid`. Exit 0 when I is 0, and 1 otherwise. Exit 2 on a usage
  error, a `STEPPER_DIR` without `stepper/domains/http/register.py`, or a validator that could not run or
  gave no JSON. The message names the command and its last output lines.
- `book` prints each chapter in turn, separated by a blank line. Exit 2 for an unknown chapter (the
  stepper's suggestion is passed on) or a stepper that cannot run.
- `run` installs the site as before, then validates every workflow in the target before starting any app.
  If any is invalid, it exits 2. Its first line is
  `refusing to run: <stem> does not validate on <STEPPER_DIR>: <path> <code>: <message>`. Nothing is
  started, and the install is removed. A failed workflow's verdict reads
  `<stem>: failed (<k> failed of <n> steps; first: step <i> of <n> "<description>" <action> <status> (<error>); log <file>)`,
  where `<n>` is the workflow file's step count.
- Environment: `STEPPER_DIR`, `STEPPER_PYTHON`, `BROWSER_EXECUTABLE_PATH`, as before.

### `src/web/stepper-tools.ts` (new, compiled to `dist/web/stepper-tools.js`)

- `validateWorkflows({ siteDir?, workflows, stepperDir?, python? })` resolves to
  `{ reports: { path, ok, errors: Issue[], warnings: Issue[] }[] }`, where `Issue` is the stepper's
  `{ path, code, message, severity, fix?, see?, did_you_mean? }`. It throws `StepperUnavailable` (with
  the reason) when the stepper cannot be run.
- `readBook({ siteDir?, chapters, stepperDir?, python? })` resolves to `{ chapter, text }[]`.
- Both work in their own `mkdtemp` copy and remove it in every case.

### The spec's `checks` (house stack only; `src/http/spec.ts`)

```ts
/** House stack only: a self-test the app's stepper site carries, as a stepper workflow. Never scored. */
export type Check = { name: string; description: string; steps: CheckStep[] };
/** One workflow step from the stepper book: a block, what it does, and its params. */
export type CheckStep = { action: string; description: string; extra?: Record<string, unknown> };
export type ApiSpec = { resources: Resource[]; checks?: Check[] };
```

- `validateHouseSpec` rules:
  - `name` matches `^[a-z][a-z0-9_]{0,40}$` and is unique;
  - `description` is a non-empty string;
  - `steps` holds 1 to 50 items;
  - each step has string `action` and `description`, an object `extra` when present, and no other key.
- `API_SPEC_JSON_SCHEMA` is unchanged (`src/render-golden.test.ts`). `run-seeded.mjs`'s schema copy adds
  `checks`.
- Output file: `stepper-site/stepper/sites/<ui>/workflows/<ui>_check_<name>.json` =
  `{ "name": "<ui> — check: <name>", "description": <description>, "steps": <steps> }`.
- Problem lines (exit 2): `- checks[<i>] "<name>": <path> <code>: <message>[; fix: <fix>][; see book <see>]`.

### `trial/phase4/driver.mjs`

- `--validate` (alone; no lock, no spend): prints per target `<t>: <V> valid, <I> invalid`, with the
  problem lines indented under it, then `validate: <N> workflows valid, <I> invalid`. Exit 0, 1 or 2
  as in Story 5.
- The same check runs first in every run that may start an arm. If any workflow is invalid, or the
  stepper cannot be run, the driver exits 2.
- `RULE_WORKFLOWS` (exported):

  | target | rule workflow |
  |---|---|
  | `inventory` | `inventory_archive` |
  | `booking` | `booking_overlaps` |
  | `orders` | `orders_stock` |
  | `projects` | `projects_workflow` |
- `outOfCoverage()` returns a value for those targets: `{ handling, declared, archivedField,
  customWritten, ruleWorkflowPassed, stoppedAt }`. `stoppedAt` is `{ step, of, description }` or
  `null`. `archiveWorkflowPassed` is renamed `ruleWorkflowPassed`.
- Handling labels, the first that holds: `not run`, `plain`, `implemented`, `no app`,
  `declared, failed at step <i> of <n>` (declared and custom files written, and `stoppedAt` known),
  `declared, not working` (the same with no `stoppedAt`), `stub only`, `approximated` (inventory only),
  `dropped`.
- A failure to write a child's log: the run's reason is `could not write its log <file>: <message>`
  (Story 5).
- The lock moving: `driver.lock now holds pid <p>; stopped starting cells` on stderr, exit 1.

### `trial/phase4/report.mjs`

```
node trial/phase4/report.mjs --write|--check [--report <file>] [--compare <run-1 all-runs.json>]
```

With `--compare`:

- The title is `# Phase 4 trial report, run 2: the house stack, a plain agent against the seeded
  generator`.
- The headings, in order, are:
  1. `## Verdict`
  2. `## Fixes since run 1`
  3. `## Results`
  4. `## Compared with run 1`
  5. `## Complex targets`
  6. `## Out-of-coverage handling`
  7. `## Cleanup needed`
  8. `## What the numbers leave out`
  9. `## Reproduce`

  Prose is required under all but `## Results` and `## Reproduce`. As in run 1, the prose under
  `## Cleanup needed` must say `estimated by reading`.
- The generated block gains a `### Compared with run 1` table: per old-target cell, run 1 and run 2
  acceptance, workflows, cost and time. It also gains per arm-and-model totals over the five old targets.
  The out-of-coverage table covers every `RULE_WORKFLOWS` target, with a `Failing step` column.
- `--check` prints `report: <N> cells, every metric filled`, where N is the number of wired cells (32).

### The three targets' requests (the rules each `requests.md` must state, every name in backticks)

Common to all three:

- Requests and answers are JSON. An error answers `{"error": <message>}`.
- The server picks every `id`.
- Creating answers 201 with the row. Reading or changing answers 200. A delete answers 204 with no body.
- Something that does not exist answers 404. Bad input answers 400. A conflict answers 409.

**booking** (`/rooms`, `/bookings`):

- A room has a `name` (required).
- I can add, list (`GET /rooms`), look up and delete a room. A room that has any booking cannot be
  deleted (409).
- A booking has a `roomId` (an existing room, else 400), a `start` and an `end` (required dates
  `YYYY-MM-DD`; anything else is 400; `end` must be after `start`, else 400), and a `status` (`active` or
  `cancelled`). The server sets the status to `active` when the booking is made, and ignores a `status`
  in the create body.
- A booking that overlaps an `active` booking of the same room is refused (409), and nothing is stored.
  Two bookings overlap when one starts before the other ends: a booking ending on the day another starts
  does not overlap it.
- `GET /bookings`, `GET /bookings/<id>`, and `GET /rooms/<id>/bookings` (404 for an unknown room).
- `POST /bookings/<id>/cancel` answers the booking with `status` `cancelled`. Cancelling a cancelled
  booking is 409. A cancelled booking's dates are free again.
- Bookings cannot be changed or deleted.
- Rule workflow: `booking_overlaps`.

**orders** (`/products`, `/orders`, `/order-lines`):

- A product has a `name` (required), a `price` (a whole number of cents, 0 or more, required) and a
  `stock` (a whole number, 0 or more, 0 when not given).
- Products have add, list, look up, `PATCH` (any of `name`, `price`, `stock`) and delete. A product on
  any order line cannot be deleted (409).
- An order has a `customer` (required), a `status` (`draft`, `placed`, `cancelled`) and a `total` (cents).
  The server sets both: an order starts `draft` with `total` 0, and the server ignores them in the create
  body.
- Orders have add, list and look up.
- An order line has an `orderId` and a `productId` (existing, else 400) and a `quantity` (a whole number,
  1 or more, else 400).
- Lines are added with `POST /order-lines`, and only while the order is `draft` (else 409). They are listed
  with `GET /orders/<id>/order-lines` (404 for an unknown order) and looked up with
  `GET /order-lines/<id>`. A line is deleted with `DELETE /order-lines/<id>`, only while its order is
  `draft` (else 409).
- `POST /orders/<id>/place` works only on a `draft` order with at least one line (else 409).
  - If any product's `stock` is below the order's total quantity of it, the place is 409 and nothing
    changes.
  - Otherwise each product's `stock` goes down by its quantity, `total` becomes the sum of `quantity` ×
    `price` at that moment, and the status becomes `placed`.
- `POST /orders/<id>/cancel`:
  - a `placed` order gives its stock back and becomes `cancelled`;
  - a `draft` order becomes `cancelled`;
  - a `cancelled` order is 409.
- Rule workflow: `orders_stock`.

**projects** (`/projects`, `/tasks`):

- A project has a `name` (required) and a `status` (`open` or `closed`). The server sets the status:
  a project starts `open`.
- Projects have add, list, look up and delete. A project that has tasks cannot be deleted (409).
- A task has a `projectId` (an existing project, else 400), a `title` (required) and a `status` (`todo`,
  `doing`, `done`). A task starts `todo`, and the server ignores a status in the create body.
- Adding a task to a `closed` project is 409.
- Tasks have `GET /tasks`, `GET /tasks/<id>`, `GET /projects/<id>/tasks` (404 for an unknown project),
  `PATCH /tasks/<id>` (`title` and/or `status`) and `DELETE /tasks/<id>`.
- A `status` that is not one of the three is 400. The allowed moves are `todo`→`doing`,
  `doing`→`done` and `doing`→`todo`. Any other change is 409, and the task stays as it was. Sending the
  status it already has is accepted.
- `POST /projects/<id>/close` is 409 while any of its tasks is not `done`, and 409 when the project is
  already `closed`. Otherwise the project becomes `closed`.
- `POST /projects/<id>/reopen` makes a `closed` project `open`. Reopening an `open` project is 409.
- Rule workflow: `projects_workflow`.

### The spec's field options (house stack only; `src/http/spec.ts`)

```ts
/** Strings only. date: a calendar date written YYYY-MM-DD. */
format?: "email" | "date";
/** Strings only: the field takes only one of these. */
values?: string[];
```

- `validateHouseSpec` rules:
  - `format` is `email` or `date`;
  - `values` only on a string field, not with `format`, with 1 to 50 distinct non-blank strings, none with
    leading, trailing or repeated whitespace;
  - a `default` is one of the `values`, or is a date for `format: "date"`;
  - a unique `values` field has at least two.
- The generated zod schema answers 400 with `<field> must be a date written YYYY-MM-DD` (pattern and calendar)
  or `<field> must be one of <a>, <b>, ...`.
- The generated tests and `ui-pages.json` sample date field `i` of row `n` as 2030-01-01 plus `n × K + i`
  days (`K` date fields on the resource), and a `values` field as its default or first value.
- The UI renders a date input and a native select of the values. The generated stepper site chooses a
  `values` field's option, as it does for a ref.
- `API_SPEC_JSON_SCHEMA` is unchanged. `run-seeded.mjs`'s schema copy adds both options, and `specTypes()`
  shows them.

### Acceptance harness

`startApp(dir, readyPath)` (`trial/acceptance/harness.mjs`):

- `readyPath` is required and must start with `/`.
- It resolves `{ call, stop }` as before.
- On a timeout it throws: `app did not start in 60s: GET <readyPath>: <what came back last>` followed by
  the app's log.

## Migration and compatibility

- The stepper checkout moves forward. Nothing in this repo supports 0238d32 afterwards: every entry
  point refuses it with a message saying to update. CI's accept:ui job moves its pin in the same ticket
  (01), so CI never runs the new harness against the old stepper.
- The plans' old acceptance suites (`plans/ui-generator/`, `plans/trial-all-targets/`) build fake
  checkouts with `stepper/sites/http/` and will fail against the new `trial/stepper.mjs`. They are not
  part of the Test command, and they are history; they are left as they are.
- The five old targets' requests change, so run 2's plain and seeded arms read more explicit requests
  than run 1's did. That is the fix, and the comparison section says so.
- Run 1's `report.mjs --check` now expects 32 cells (Decisions).
- The generated `resource_actions.py` changes for every app (params, `action_prefix`, imports from
  `stepper.engine.glue`). `src/render-golden.test.json` gets the five new hashes, and nothing else in it
  moves.
- The field options (ticket 06) change three files that are copied as they are into every app:
  `web-runtime/web/config.ts`, `web-runtime/web/form-page.tsx` and `src/web/stepper-site/base_page.py`.
  Their hashes move in all five specs. No per-resource file moves, and the `schema` hash stays.
- The hook transaction (ticket 06) changes the generated router of a resource with hooks or actions and the
  `hooks.ts` copied beside it. `HookContext.db` becomes the transaction. A custom file that only queries through
  `ctx.db` compiles as before. None of the five example specs declares hooks or actions, so no golden hash moves.

## Risks

- **A stepper main that moves again during the run.** Ticket 01 fixes the commit, both locally and in
  CI's pin, and ticket 09 records
  `git -C $STEPPER_DIR rev-parse HEAD` in the report and does not pull during the run.
- **Complex targets cost more than estimated.**
  - Run 1 spent $6.90 on 20 cells. The new targets are about twice the size.
  - Mitigation: the driver's $50 rule (recorded + reserved + cap) and the start order. If the limit
    binds, it drops whole late targets across every arm-and-model row, and the report names them.
- **Reference custom files that the acceptance files only pass by accident.** Each acceptance file is
  written from `requests.md` alone, then validated against the reference app. The reviewer checks that
  each rule in Interfaces has a test.
- **The seeded prompt grows (book chapters, schemas).** Larger input costs more cache. The report gives
  the seeded input-token change against run 1, per target.
- **Model code at judge and gate time.** This is unchanged from run 1 (§ Risks there): an allowlisted
  environment, process groups and timeouts. Validating checks runs no step: `validate --json` only reads
  the JSON.
- **The plain app artifacts hold anything the agent wrote.** Ticket 09's secret scan comes before the
  commit, as in run 1.
