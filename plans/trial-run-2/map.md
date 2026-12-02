# Map: trial-run-2

## Destination

Run 1's findings are fixed:

- the requests name every field, path segment and status a check uses, and a test holds them to it;
- the acceptance harness judges liveness on the API;
- `UI-CONTRACT.md` has a neutral counter example and covers in-page navigation and the dark colours;
- the seeded model sees `hooks.ts` and the schemas, and the stubs import `HttpError`;
- the run's open minors are closed.

The trial runs on playwright-stepper-framework main (491814f or later). The generated stepper site
declares typed params. Every workflow is checked by the stepper's own `validate --json` through
`trial/stepper.mjs validate` before the driver spends anything, and `run` refuses an invalid one. A
seeded spec may carry `checks`, which are validated the same way, written into the app's stepper site,
and never scored. Three complex targets are wired like the five: booking, orders and projects. The 32
cells have run within $50, and `trial/REPORT-phase4-run2.md` compares run 2 with run 1 and reports the
complex targets.

**The bar.** Ticket 09 runs all of these:

- `node trial/phase4/driver.mjs --validate` prints `validate: 9 workflows valid, 0 invalid`.
- `PHASE4_RUNS=/home/claude/trial-phase4-run2 PHASE4_RESULTS=trial/results-phase4-run2 node trial/phase4/driver.mjs --status`
  prints `phase4: 32 of 32 cells have a result`.
- `PHASE4_RESULTS=trial/results-phase4-run2 node trial/phase4/report.mjs --check --report trial/REPORT-phase4-run2.md --compare trial/results-phase4/all-runs.json`
  prints `report: 32 cells, every metric filled`.
- `npm run accept:ui` prints `accept:ui: 9 workflows passed, 0 failed`.
- `npm run accept:backend` prints `<P> passed, 0 failed`.
- The commands.md Test command prints `# fail 0`.
- Every run 1 finding under `## Fixes since run 1` is fixed or explained.

## How to work this

- See what is ready: `python3 scripts/flow-status.py trial-run-2`. Take the lowest numbered READY ticket.
- Claim: set `Status: claimed` in the ticket and save before starting.
- Resolve: write the result under `## Answer`, set `Status: resolved`, then add one line to
  Decisions so far below.
- See the graph: `python3 scripts/flow-status.py trial-run-2 --mermaid` (coloured by status, drawn on demand).
- Commands live in `commands.md` (frozen). Lessons live in `learnings.md` (append only).
- Status lives only in the ticket files. This map never repeats it.

## Decisions so far

Facts the plan relies on, read on 2026-12-01 from this repo (main db482ff) and from the stepper's
`origin/main`. No web research was needed: every outside fact below comes from the stepper repository,
fetched into the local checkout.

- The stepper checkout `/home/claude/playwright-stepper-framework` is on branch `main` at 0238d32.
  `git fetch` brought `origin/main` to 44b0d51 (above 491814f), and 0238d32 is its ancestor, so
  `git merge --ff-only origin/main` moves it.
  The new main adds the optional extra `mcp` (pyproject.toml), which nothing here needs. The venv at
  `/home/claude/.stepper-venv` is Python 3.13.
- New layout (stepper origin/main: `stepper/bootstrap/discovery.py`):
  - components live under `stepper/domains/` and `stepper/sites/`;
  - the http domain is `stepper/domains/http/register.py`;
  - a workflow outside every component belongs to `shared`, so its artifacts still go to
    `stepper/sites/shared/artifacts/`.
- `stepper/engine/flowcheck.py`, `check_flow()`:
  - a top-level `domain` key is a warning (`deprecated_domain_key`);
  - an action whose `params` is `None` is not checked at all, so an undeclared site silently passes;
  - a declared action reports `unknown_param` with `fix` and `see: block/<name>`.

  `stepper/engine/params.py` has `Param(name, type, required, default, doc, enum, aliases, one_of, ...)`,
  with types including `text`, `int`, `bool`, `object`, `json` and `context_key`.
- `stepper/cli.py`:
  - `validate --json <name or path>...` prints one report, or a map keyed by path when there are several,
    each `{ok, errors, warnings, domains}`. Exit 1 when any is not ok. An existing path is used as given.
  - `book [CHAPTER]` prints one chapter.
  - `run` still has `--heal`, `--ci` and `--ci-output`. The CI summary's `steps[]` hold `description`,
    `action`, `status` and `error`.
- The stepper book (`stepper/book/`):
  - chapters are `rules`, `site/<name>` (every block with its param table), `block/<name>`,
    `domain/<name>` and `types`;
  - the five agent functions are in `stepper/agent_api.py`;
  - `validate_flow` uses `full_registry()`, which registers every component under the copy, so an
    installed site's blocks are known.
- The http blocks' params on the new main (`stepper/domains/http/actions.py`) match what
  `targets/*/workflows/` use: `http_request` (`method`, `path`, `json`, `headers`, `store_as`),
  `http_assert_status` (`expected`), `http_assert_json` (`path` plus one of `equals`, `contains`,
  `length`, `exists`), `http_store` (`path`, `store_as`).
- `stepper/tests/unit/test_layout_pinned.py` pins the components and the workflow count, so any
  installed site fails it. That is why `trial/stepper.mjs check` is left unused (spec § Scope).
  `test_action_params_declared.py` requires every action to declare `params`.
- The old import paths `stepper.engine.pages.*` are deprecated aliases of `stepper.engine.glue.*`. A
  PageModule's `site` is a deprecated alias of `action_prefix`, kept for one release.
- In this repo, `trial/stepper.mjs`, `trial/accept-ui.mjs`, `src/stepper-mjs.test.ts`,
  `src/phase4-judge.test.ts` and `src/phase4-driver.test.ts` hard-code `stepper/sites/http`. The workflows
  in `targets/*/workflows/` and `src/fixtures/hooks-action.workflow.json` carry `"domain": "web"`.
- `src/phase4-driver.test.ts` runs the real `trial/phase4/run-seeded.mjs` (`RUNNER.seeded` in the driver)
  with an empty fake `STEPPER_DIR` and `fakePython()`, a screenshot fake that crashes on any other
  command, so a seeded runner that reads the book first needs that fake to answer `book` (ticket 04).
- `src/phase4-driver.test.ts` hard-codes the five targets and 20 cells (`TARGETS`, "of 20"). The driver,
  report, judge and seeded runner read the wired targets from `targets/` (folders with `target.json` and
  `workflows/`). The driver's start order already puts unlisted targets after the five, by name.
- Run 1's seeded-opus-inventory (`trial/results-phase4/runs/seeded-opus-inventory.json`) failed
  `inventory_archive` at its adjust step (`answered 400, expected 409; body '{"error":"amount must be an
  integer"}'`) and is labelled `declared, not working`; `outOfCoverage()` reads only whether the workflow
  passed. That is the follow-up the brief's label fix closes (spec.md § Decisions, the out-of-coverage
  label).
- `src/http/generate.ts` `ApiModel` is `{ resources }` only, and `renderWeb(model, name)` in
  `src/web/render.ts` is what both `src/backend/build.ts` and the judge's and driver's reference
  rendering call, so spec `checks` reach the site through a new optional argument (ticket 04).
- `trial/phase4/judge.mjs` `workflows()` already takes the first line of a refusal (exit 2), so run 1's
  follow-up "judge refusal reason first line" is already fixed in code. Ticket 09 lists it as explained.
- `src/backend/render-custom.ts` imports `HttpError` only when the resource has actions, and
  `src/backend/render-custom.test.ts` pins that ("no action, no HttpError import").
  `backend-runtime/optional/hooks.ts` is the `hooks.ts` copied into a generated app.
- `trial/acceptance/harness.mjs` `startApp(dir)` waits for `fetch(base + '/')`, which follows redirects.
  `trial/stepper.mjs` and `judge.mjs` have their own `startApp` with `redirect: "manual"`, which are fine
  and unchanged.
- The spec language has no date, enum or array field type (`src/http/spec.ts`). Hooks get
  `HookContext = { db }` and no transaction. (Plan repair 4: ticket 06's part 3 changes this. Hooks and their
  write share one transaction, and `ctx.db` is that transaction.)
- Run 1 per-cell spend (`trial/results-phase4/all-runs.json`): plain Opus $0.88 to $1.25, plain Haiku
  $0.03 to $0.05, seeded Opus $0.09 to $0.41, seeded Haiku up to $0.01. Caps (`trial/phase4/claude.mjs`):
  plain $1/$4 a call, seeded $0.25/$1 a call × 5.
- `.github/workflows/ci.yml` (#10, on this branch at 7ede44d) runs these jobs on every PR: unit (run as
  root, no stepper, no Python), accept:backend, accept:ui and accept:regen. Its accept:ui job checks out
  hamilton-sky/playwright-stepper-framework at the pinned `ref` 0238d32 (with a comment to move the pin
  once the harness is migrated). It installs `.stepper/requirements.txt` minus the AI packages into
  Python 3.11. `requirements.txt` is unchanged between 0238d32 and 44b0d51, and the new main's
  `pyproject.toml` needs Python 3.10 or later, so moving the pin is the only CI change (ticket 01).
  Editing ci.yml is a floor `config` change, allowed for ticket 01 by the brief's "Also decided" line.
- The user's decision (decision card, 2026-12-01 18:17 UTC, "Yes, same as run 1"): ticket 09 gets
  `Floor: allow config, empty-catch, suppress, skip`, limited to `trial/results-phase4-run2/artifacts/`.
  Run 2's PR merges only once CI is green.
- Spend for run 2 is the user's decision: $50 in all (brief, 2026-12-01 17:24 and 17:29 UTC).
- 01 — stepper checkout fast-forwarded to main 44b0d51 and CI's accept:ui pinned to it; generated site declares typed params (`amount` is `number`, `present` bool) with `action_prefix` and `stepper.engine.glue` imports; http domain at `stepper/domains/http/`; workflows carry no top-level `domain`.
- 02 — `src/web/stepper-tools.ts` validates (`validate --json`) and reads the book in a throw-away mkdtemp copy of the checkout; `trial/stepper.mjs validate|book` (`--site` or `--spec/--name`) use it, and `run` validates in its own install before any app (exit 2, install removed); a failed verdict names `step <i> of <n> "<description>"`.
- 03 — requests name every field, query parameter, `/segment` and status (`src/phase4-requests.test.ts` holds every wired target); `startApp(dir, readyPath)` judges liveness on `GET <readyPath>` without following redirects (`TRIAL_HARNESS_START_MS` shortens it in tests); UI-CONTRACT counter example is `score`/`points`, with in-page moves and dark `--pf-*` values.
- 04 — stubs with a before* hook import HttpError; the custom-file prompts show hooks.ts, HttpError's export line, the stubs' imports and every schema; spec `checks` are validated by the stepper in build.ts before anything is written (exit 2 per problem, 3 if it cannot run) and land as `<ui>_check_<name>.json` via `renderWeb(model, name, checks)`; run-seeded reads six book chapters first (exit 2 when it cannot).

## Open questions

- None. The floor allowance for ticket 09 and the CI pin are settled (Decisions so far).
- 05 — driver `--validate` (and the same before any run that may start an arm, exit 2 on invalid/unrunnable) runs `trial/stepper.mjs validate --spec <ref> --name <t>` per target; lock re-checked before each arm start; null-pid marker reason; log-stream errors fail the run (`crash` now on judge results); `RULE_WORKFLOWS` exported, `outOfCoverage` → `ruleWorkflowPassed` + `stoppedAt` + `declared, failed at step i of n`; `report.mjs --compare` = run-2 shape + comparison tables, and the rule-target table with `Failing step` only there (non-compare output unchanged).
- 06 — house spec field options `format: "date"` and `values` (validateHouseSpec, zod refine with `<f> must be a date written YYYY-MM-DD` / `must be one of ...`, generated samples 2030-01-01 + n×K+i days and default-or-first value, a 400 test per rule, date input and native select, `_choose` in set_value, seeded schema copy; golden: only the three copied files); booking wired: spec dates `format: "date"`, custom file keeps end-after-start/status/overlap/cancel, `accept-backend.mjs` copies `custom/` when the spec declares hooks or actions.
- 06 (parts 3 and 4) — every generated hook route (POST / with create hooks, PATCH/PUT/counter with update hooks, DELETE with beforeDelete) runs its hooks and write in one `db.transaction` with `ctx.db = tx` (`HookContext = { db: Tx }` in hooks.ts), the custom loader takes `q: Db | Tx = db`, `actionRoute(load, handler, db)` opens its own; hook-free routes and the golden hashes unchanged; `values` entries with stray whitespace are refused.
- 07 — orders wired: spec `Product`/`Order`/`OrderLine` (`/order-lines`, two restrict refs, `orderId` nestedList), `Order.status` a plain string forced `draft` by `beforeCreate` (so a sent status is ignored, not 400); `place`/`cancel` in `order.custom.ts` check every product before any write, through `ctx.db`; lines draft-only via `order-line.custom.ts` hooks; 14 acceptance tests incl. concurrent places; `orders_stock` passes in accept-ui.
- 08 — projects wired: spec `Project` (status plain string, `beforeCreate` forces `open`; `close`/`reopen` actions reading tasks through `ctx.db`) and `Task` (`status` `values` todo/doing/done default todo, so an unknown status is 400 on create and PATCH; `beforeCreate` forces todo and refuses a closed/unknown project, `beforeUpdate` holds the moves, 409 before any write); 14 acceptance tests; `projects_workflow` (UI Close refused then accepted) passes in accept-ui.
- 09 — run 2: 32 cells within $50 ($14.46 recorded, $20 cap estimates for 6 restart-killed runs, rerun), stepper lock (0b) and judge sample defaults + orders reference (0c), REPORT-phase4-run2.md with run notes and rejudge table; acceptance's start-order check fails on the reruns.
