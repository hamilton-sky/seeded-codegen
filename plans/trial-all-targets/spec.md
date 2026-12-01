# Phase 4 trial on the house stack across the five wired targets — Spec

## Problem

`docs/PLAN-house-stack.md` Phase 4 is done when there is a "Report with the metrics": meets the request, fits
the stack, cleanup needed, model cost and time, and out-of-coverage handling. The only trial so far
(`trial/REPORT.md`) compared a plain agent with seeded-codegen v2 on HTTP APIs alone: no UI, no house stack,
and no request the spec cannot express. Everything Phases 1 to 3 built since (the Express + zod + drizzle
backend, the React + panel-frame-ui UI with its stepper site, hooks and `*.custom.ts`) has never been compared
with what a plain agent builds from the same request.

The five wired targets (`todo`, `books`, `contacts`, `inventory`, `blog`) each have a `requests.md`, an HTTP
acceptance file in `trial/acceptance/` and request-based stepper workflows in `targets/<t>/workflows/`. The
inventory target holds the one request the plain spec cannot express (archiving: an archived item's stock
cannot be adjusted), so it is where out-of-coverage handling shows: does the seeded arm say so with a hook or
a stub, or quietly drop the rule?

## Goal and the bar

Run every cell of the trial (5 targets x 2 arms x 2 models, one run per cell), judge every app the same way,
and write `trial/REPORT-phase4.md` with the plan's metrics filled from the results.

- Arms: **plain** (the claude CLI builds the whole app from `requests.md` plus the shared instructions, in an
  isolated folder it cannot see out of) and **seeded** (the model writes a house-stack spec, plus a
  `*.custom.ts` only for hooks and actions it declared; the generator builds the app with `--ui`).
- Models: `claude-haiku-5-5` (`haiku`) and `claude-opus-5-5` (`opus`).
- Judged by: the target's HTTP acceptance file, the target's stepper workflows with healing off, the app's own
  typecheck, tests and build, and light and dark screenshots of every page.

**The bar.**

1. `node trial/phase4/driver.mjs` completes all 20 cells: `node trial/phase4/driver.mjs --status` prints
   `phase4: 20 of 20 cells have a result` and exits 0 (a cell may fail its checks, but its result file says why;
   a `budget_stop` result for a cell not started under the $25 limit counts).
2. `trial/REPORT-phase4.md` exists and `node trial/phase4/report.mjs --check` prints
   `report: 20 cells, every metric filled` and exits 0.
3. `npm run accept:ui` still prints `accept:ui: 6 workflows passed, 0 failed, <S> screenshots`, and
   `npm run accept:backend` still prints `27 passed, 0 failed`.
4. The commands.md Test command passes.

## Stories

### Story 1: Shared instructions for both arms

**As a** trial owner, **I want** both arms to get one stack brief and one UI contract, **so that** a plain app
can be driven by the same page objects as a generated one without hand-mapping page objects per app.

- [ ] `trial/phase4/HOUSE-STACK.md` exists and tells an agent how a house-stack app is laid out: Node 22;
      Express, zod, drizzle-orm on an embedded PGlite database built from drizzle-kit migrations at start;
      React 19 + Vite with panel-frame-ui installed from `vendor/panel-frame-ui-0.2.5-e7c7820.tgz` in the app
      folder; the scripts `start`, `test`, `typecheck` and `build`; the server on `PORT` answering the API at
      the root and the UI under `/ui/`, with `/` redirecting to `/ui/`. It says in so many words that the
      judge runs `npm run build` once and then `npm start`, which must serve the built UI (as a generated
      app serves `dist/web/`), so an app is never judged on a UI it builds only at some other time.
- [ ] `HOUSE-STACK.md` matches what the generator writes for a `--ui` app, backend and UI alike: every
      dependency and dev dependency, with its exact version, and every script, with its exact command, of
      both `PACKAGE` (`dist/backend/render.js`, the backend) and the `package.json` that `renderWeb`
      (`dist/web/render.js`) writes for a `--ui` app (`PACKAGE_UI`: react and react-dom 19.3.1, vite 8.4.0,
      @vitejs/plugin-react 6.3.0, @types/react, @types/react-dom, `build: "vite build"`,
      `typecheck: "tsc -p tsconfig.json && tsc -p tsconfig.web.json"`). panel-frame-ui is covered by its
      tarball name `panel-frame-ui-0.2.5-e7c7820.tgz`. A wrong version, a missing package or a wrong script
      command in `HOUSE-STACK.md` fails the unit tests.
- [ ] `trial/phase4/UI-CONTRACT.md` exists and gives the routes (`/ui/<path>`, `/ui/<path>/new`,
      `/ui/<path>/<id>`, `/ui/<path>/<id>/edit`), the `data-testid` of every element the generated stepper
      site's page objects use, written with placeholders (`<path>`, `<field>`, `<action>`, `<id>`), and the
      behaviour they rely on (loading state, where the browser lands after a create, an edit and a delete,
      form and field errors, the theme switch the screenshots use).
- [ ] Every `data-testid` pattern the stepper page objects use (`src/web/render-stepper.ts`,
      `src/web/stepper-site/*.py`) appears in `UI-CONTRACT.md`; adding one there without adding it to the
      contract fails the unit tests.
- [ ] Neither document is target-specific, by this exact rule, which the unit test checks. Let the target
      names be the folders under `targets/` that hold a `target.json` and a `workflows/` folder (today
      `todo`, `books`, `contacts`, `inventory`, `blog`), and the resource paths be every `path` in each such
      target's reference spec (`targets/<t>/spec.json` when present, else `target.json`'s `spec`; today
      `todos`, `books`, `contacts`, `items`, `authors`, `posts`). A document fails when it contains (a) a
      target name as a whole word, case-insensitive; (b) a route built from a resource path: `/<path>`
      not followed by a letter, digit or `-`; or (c) a testid built from a resource path: `<path>-` at the
      start of a word (not preceded by a letter, digit or `-`). Field names (`name`, `title`, `body`, ...)
      are ordinary words and are not checked.

### Story 2: Run the plain arm in isolation

**As a** trial owner, **I want** the plain agent to build its app in a folder it cannot see out of, **so that**
it never reads the repo, the generator output, the workflows, the acceptance files or another run.

- [ ] `node trial/phase4/run-plain.mjs <target> <model>` gives the agent `targets/<target>/requests.md`,
      `HOUSE-STACK.md` and `UI-CONTRACT.md` (nothing else from the repo), with the vendored panel-frame-ui
      tarball copied into its folder, and runs it in `<PHASE4_RUNS>/plain/<target>/<model>/app/`. The prompt
      is written to `<PHASE4_RUNS>/plain/<target>/<model>/prompt.md` and passed to the CLI as the argument of
      `-p` (as `trial/run-plain.sh` does), never on stdin.
- [ ] Inside the run the agent cannot read the repo, the stepper checkout, any other cell's folder, the host's
      real `HOME` (on this host `/root`, including `~/.claude/` with its transcripts, sessions, backups,
      history and memory, and `~/.claude.json`), or the host's `/tmp`; its `HOME` is a fresh, empty tmpfs
      holding only a copy of `~/.claude/.credentials.json`; it cannot undo that (no `umount`, no `/proc` of a
      host process); it can write its own folder. `node trial/phase4/run-plain.mjs --probe` proves each of
      these from inside the isolation, then makes one real TLS request with node (§ Interfaces, "The
      probe's TLS request") so a CA or proxy problem shows before any spend, and prints `isolation: ok`. `--probe` and `--smoke` work in a fresh
      temporary folder of their own and never write under `PHASE4_RUNS`.
- [ ] Inside the isolation a CLI sees only what § Interfaces, "What a CLI sees inside the isolation", lists:
      the reachable paths, the environment allowlist by name, and `app/`, stdout and stderr as the only
      places whose writes are kept.
- [ ] The isolation is enforced by the operating system, not by asking. Every plain run first runs the probe
      inside the same wrapper it will start the agent in; when the wrapper cannot be set up or the probe
      fails, the runner never starts the agent and writes `run.json` with status `isolation_unavailable` and
      the error in `reason`. A tester triggers this with `PHASE4_UNSHARE=/nonexistent/unshare`: the run
      exits 0, `run.json` says `isolation_unavailable`, and the CLI named by `PHASE4_CLAUDE` is never called.
- [ ] `run.json` records `seconds`, `costUsd` (`total_cost_usd`), `tokens`, `turns`, `subtype` (the CLI's
      result `subtype`) and `isError` (its `is_error`), read from the CLI's JSON output; the CLI subtype
      `error_max_budget_usd` gives status `budget`.
- [ ] A `PHASE4_RUNS` inside the repo is refused (exit 2) before any model call.

### Story 3: Run the seeded arm on the house stack

**As a** trial owner, **I want** the model to fill a house-stack spec and only the custom files it declared,
**so that** the seeded arm is measured as the plan intends.

- [ ] `node trial/phase4/run-seeded.mjs <target> <model>` asks the model (no tools, structured output) for an
      `ApiSpec` whose schema allows `hooks` and `actions`, and generates it with
      `node <PHASE4_BUILD> <spec> <app> --ui <target>` (default `dist/backend/build.js`) in
      `<PHASE4_RUNS>/seeded/<target>/<model>/app/`.
- [ ] Every call passes its schema with `--json-schema <schema>`, and the runner reads the spec, and later the
      custom files (`{files: [{path, content}]}`), from the `structured_output` field of the CLI's JSON.
- [ ] The runner reads the generator's outcome from its exit code and output, which a fake `PHASE4_BUILD`
      must reproduce: exit 0 success; exit 2 an invalid spec, one `- <message>` line per problem; exit 3 a
      gate failure, output starting `GATE FAILED (<step>):`; exit 4 a regeneration refusal; and one line
      `wrote stub: <path>` (path relative to the app) for each custom-file stub it wrote.
- [ ] Every prompt reaches the CLI as the argument of `-p`. Validator messages (build exit 2) go back to the
      model in the same conversation, which means the next call passes `--resume <session_id>` with the
      `session_id` of the previous call's JSON; at most 3 retries in all.
- [ ] When the spec declares hooks or actions, the model gets the stub the generator wrote for each
      `src/server/<name>.custom.ts` and returns its contents; only those paths are written, and the app is
      generated again. A gate failure after that goes back to the model under the same retry budget.
- [ ] `run.json` records `status`, `retries`, `seconds`, `costUsd`, `tokens` and `turns` summed over every call,
      `subtype` and `isError` of the last call, the spec file and the custom files (and whether the model
      wrote each or the stub was left). A call whose subtype is `error_max_budget_usd` ends the run with
      status `budget`.
- [ ] `targets/<t>/custom/` is never copied into a seeded app: the model writes its own.

### Story 4: Judge any app folder the same way

**As a** trial owner, **I want** one judge for both arms, **so that** the numbers are comparable.

- [ ] `node trial/phase4/judge.mjs --arm <plain|seeded> --target <t> --app <dir> --out <dir>` runs, in this
      order and the same for both arms: `npm install` when `node_modules/` is missing; the app's own
      `npm run build`, whose result is recorded as `fits.build`; the target's acceptance file over HTTP; the
      target's workflows through `trial/stepper.mjs` with healing off; the screenshots; then the app's own
      `npm run typecheck` and `npm test` and a dependency check. A failed build is recorded and the later
      checks still run against whatever the app serves. So a plain app is never failed for a build the
      seeded arm's generator ran for it. It writes `<out>/judge.json` and prints
      `judge <arm> <target>: acceptance <p>/<t>, workflows <p>/<t>, fits <yes|no>, screenshots <n>/<m>`.
- [ ] Every app, plain or seeded, is driven with the stepper site and page list rendered from the target's
      reference spec (`targets/<t>/spec.json` when present, else `target.json`'s `spec`), written to
      `<out>/reference/stepper-site/` (holding `poms/<t>/` and `stepper/sites/<t>/`) and
      `<out>/reference/ui-pages.json`, with no network and nothing else written there. The workflows run
      with `--site <out>/reference/stepper-site`, and the screenshots read `<out>/reference/ui-pages.json`.
      A seeded app's own `stepper-site/` and `ui-pages.json` are never used for judging: when its spec names
      resources or fields differently from the reference, its workflows fail as a plain app's would. `--arm`
      only labels the output; it changes nothing the judge does.
- [ ] `node trial/stepper.mjs run [--sandbox] [--site <dir>] <appDir> <workflow.json>...` installs the stepper
      site from `<dir>` instead of `<appDir>/stepper-site/`; without `--site` it behaves as before.
- [ ] A folder with no `package.json` is judged without starting anything: every check fails with the reason
      `no package.json`, and the stepper checkout is not touched.
- [ ] The judge never edits the app (it may run `npm install` when `node_modules/` is missing).

### Story 5: Run all twenty cells, resumably

**As a** trial owner, **I want** one command that runs every cell with bounded parallelism and can be stopped
and restarted, **so that** a crash or an interruption costs no repeated model spend.

- [ ] `node trial/phase4/driver.mjs` runs every cell `<arm>-<model>-<target>` (2 x 2 x 5), at most `--jobs N`
      (default 3) arm runs at once and one judge at a time, and writes `<PHASE4_RESULTS>/runs/<cell>.json` per
      cell and `<PHASE4_RESULTS>/all-runs.json` (all results, sorted by cell).
- [ ] A cell whose result file exists is skipped; a cell whose `run.json` exists but has no result is judged
      without a new model call; `--rejudge <cell>` deletes only that cell's result (keeping its `run.json`)
      so it is judged again with no model call, and refuses (exit 2) a cell with no `run.json`; `--only
      <cell>` runs only the named cells. There is no flag that reruns an arm (the brief: one run per cell;
      `--rejudge` is the only re-run), and the driver never deletes a `run.json`.
- [ ] The driver starts cells in this order, target by target: `todo`, `books`, `contacts`, `inventory`,
      `blog` (any other wired target after these, by name), and within a target `plain-haiku`,
      `seeded-haiku`, `plain-opus`, `seeded-opus`. It never starts a cell before an earlier one in the
      order has started. So when the $25 limit binds, the cells that get `budget_stop` are always a tail of
      this order: every arm-and-model row loses the same targets, give or take the one target the limit
      cut in the middle.
- [ ] Every result says why it is not all-green in `reason`, including when the arm or the judge failed.
- [ ] The driver keeps an append-only spend ledger, `<PHASE4_RUNS>/spend.jsonl` (§ Interfaces). Neither
      `--rejudge` nor anything else removes or rewrites a line, and a `run.json` written outside the driver
      still gets a line, so every arm run's spend counts.
- [ ] The driver applies the spend rule of § Interfaces: it starts a cell's arm run only when recorded spend
      (the ledger's sum, estimated costs included, earlier sessions and runs made by hand included) plus the cell caps
      of the arm runs still going plus the new cell's cap stays within `PHASE4_MAX_TOTAL_USD` (default 25).
      A call that left no `total_cost_usd` (timeout, no JSON) counts at its per-call cap, with
      `costEstimated: true`. A cell that never fits gets a `budget_stop` result whose `reason` gives the
      recorded spend, the reserve and the limit; it counts as a result for `--status`. A `budget_stop`
      result is not a finished cell: a later driver run under which it fits (for example with a higher
      `PHASE4_MAX_TOTAL_USD`) runs it.
- [ ] Every inventory cell's result carries `outOfCoverage`, classified by the ordered rule in § Interfaces
      (`not run`, `plain`, `implemented`, `no app`, `declared, not working`, `stub only`, `approximated`,
      `dropped`); every other cell has `outOfCoverage` `null`.
- [ ] `node trial/phase4/driver.mjs --status` is read-only and prints `phase4: <N> of 20 cells have a result`;
      exit 0 only at 20.

### Story 6: Read the phase 4 report

**As a** reader of the trial, **I want** one report with every metric, **so that** I can judge the house stack
against a plain agent.

- [ ] `trial/REPORT-phase4.md` has these level-2 headings, in this order: `## Verdict`, `## Results`,
      `## Out-of-coverage handling (inventory)`, `## Cleanup needed`, `## What the numbers leave out`,
      `## Reproduce`. The verdict is written in the manner of `trial/REPORT.md`.
- [ ] Under `## Results`, between the lines `<!-- phase4:tables:begin -->` and `<!-- phase4:tables:end -->`,
      sits the generated block: a per-arm and per-model table (workflows passed, acceptance passed, fits the
      stack, cost, time, tokens, retries; a cost that includes an estimated one is marked `(est.)`), a
      per-cell table with a screenshots column and `(est.)` on an estimated cost, and the inventory
      out-of-coverage table. The screenshots column: when the result's `screenshots.taken` is above 0, a
      link `[<taken> of <expected>](<rel>/screenshots/<cell>/)`, where `<rel>` is the path from the
      report file's own folder to `PHASE4_RESULTS` (POSIX separators, so it stays right for any
      `--report` and any `PHASE4_RESULTS`); when `taken` is 0 or `screenshots` is `null` (`budget_stop`, no
      `package.json`, an app that never started), the plain text `no screenshots` with no link. The driver
      creates `screenshots/<cell>/` only when it copies at least one PNG into it, so no empty folder is ever
      linked or committed. `node trial/phase4/report.mjs --write` writes that block from
      `all-runs.json` and nothing outside it; when the file is missing it creates it with the six headings
      and empty prose.
- [ ] `node trial/phase4/report.mjs --check` exits 1, naming each problem, when the block differs from what
      `--write` would write, fewer than 20 results exist, a metric of a result is missing or `null` where
      the metrics table in § Interfaces does not allow it (that table lists exactly which fields are
      metrics, per arm, and the only `null`s allowed: `retries` on plain results, `tokens.cacheRead` and
      `tokens.cacheCreation` when the CLI reported none, and every metric but the identity fields and
      `status` on a `budget_stop` result, which the tables show as not run), a result has
      `infra: true` (the judge could not run), a link in the generated block whose target, resolved against
      the report file's own folder, does not exist or (for a screenshot link) is a folder with no `.png`
      in it, a file listed in a result's `screenshots.files` that does not exist under `PHASE4_RESULTS`, a
      heading is missing, or the
      prose under `## Verdict`, `## Out-of-coverage handling (inventory)`, `## Cleanup needed` or
      `## What the numbers leave out` is empty; else it prints `report: 20 cells, every metric filled`.
- [ ] The text under `## Cleanup needed` contains the words `estimated by reading` (`--check` fails without
      them): the line counts are estimates, not measurements.

## Scope

In: the two shared documents; the plain and seeded runners; the judge (and `--site` on `trial/stepper.mjs`);
the driver and the report generator; one full run of the 20 cells; `trial/REPORT-phase4.md`; one line in
`README.md` and the Phase 4 note in `docs/PLAN-house-stack.md`.

Not in scope:

- Wiring `booking`, `realworld` and `sky-brain-ids` (a later plan).
- More than one run per cell (a later trial).
- Changing the generator, the spec, `trial/acceptance/*` or `targets/*/workflows/` to make an arm pass.
- The Python backend (Phase 5) and the final four-new-apps trial.
- eslint, jscpd and knip in "fits the stack": generated apps carry none of them yet (see Decisions).

## Happy path

1. Trial owner runs `node trial/phase4/driver.mjs` → for each cell the arm runner builds an app under
   `PHASE4_RUNS` (plain: the agent in isolation; seeded: spec, custom files, generator) and writes `run.json`
   → the driver queues the cell for the judge.
2. The judge runs the app's `npm run build` first, then starts the app fresh for each check and runs
   acceptance, workflows and screenshots, then typecheck and test → writes `judge.json` → the driver merges both into `trial/results-phase4/runs/<cell>.json`,
   copies screenshots and artifacts into `trial/results-phase4/` and rewrites `all-runs.json`.
3. The driver prints `<cell>: <reason>` per cell and `phase4: 20 of 20 cells have a result` last.
4. Owner runs `node trial/phase4/report.mjs --write`, writes the verdict, cleanup and out-of-coverage
   prose, and `--check` confirms every metric is filled.

## Edge cases

| Trigger | Expected behaviour | Handled in ticket |
|---|---|---|
| `PHASE4_RUNS` is inside the repo | runner exits 2 naming the path, no model call | 02, 03 |
| Mount/pid namespace or capability drop unavailable (not root, no `unshare`, `PHASE4_UNSHARE` pointing at a missing binary), or the pre-run probe fails | plain agent never starts; `run.json` status `isolation_unavailable` with the error; exit 0 | 02 |
| A developer check or a `--smoke` would write a real cell's `run.json` | checks use a scratch `PHASE4_RUNS`; `--probe` and `--smoke` use their own temp folder; ticket 06 starts from an empty runs folder | 02, 03, 06 |
| Agent tries to read the repo, a sibling cell, `~/.claude/projects` or `/tmp` of the host | the path does not exist inside the isolation | 02 |
| Agent tries to read anything of the real `HOME` (`~/.claude/sessions/`, `~/.claude.json`, …) | its `HOME` is a fresh tmpfs holding only the copied `.credentials.json`; the real one is not reachable | 02 |
| A CA file the proxy needs lies in the hidden `HOME` (this host: `/root/.ccr/ca-bundle.crt`), or the proxy refuses | the wrapper copies each CA file named by `NODE_EXTRA_CA_CERTS`, `SSL_CERT_FILE`, `CURL_CA_BUNDLE` to the same path, read-only; the probe's TLS request fails closed as `isolation_unavailable` before the agent starts | 02 |
| A plain app ships without building its UI | the judge runs `npm run build` first for both arms; only a failing build counts against it (`fits.build`) | 04 |
| Agent tries `umount` or `/proc/1/root` | refused / shows only the isolated view | 02 |
| Agent tries to write outside `app/` (`/usr`, `/etc`, `/opt`, the CLI's file) or to leave a file in `/var/tmp` or `/dev/shm` | the tree is read-only and the CLI runs as uid 65534 with no capabilities; `/var/tmp` and `/dev/shm` are fresh tmpfs, discarded at the end; the pre-run probe fails (`isolation_unavailable`) if any such write is kept | 02 |
| Agent looks at a top-level entry not on § Interfaces' list (`/run/ccr`, `/var/lib`, `/srv`, `/nix`, `/old_root`, `/container_info.json`, …) | the entry is not there; the probe fails if one is visible | 02 |
| Agent reads `/home/claude` beyond the sign-in file (`.session_ingress_token`, the repo, the stepper checkout) | only the folders on the way to `.claude/remote/.oauth_token` exist, each holding only the next one | 02 |
| `PHASE4_SIGN_IN_FILE` names a missing or unreadable file, a file not named `.oauth_token`, or one inside the repo, the stepper checkout or `PHASE4_RUNS`; or a CA variable names a file in one of those three | refused: `isolation_unavailable` naming the file and the rule, the CLI never called; `--probe` exits 1 naming it | 02 |
| The agent writes a forged result line to the CLI's stdout, or the plain CLI exits non-zero or is ended by a signal | the JSON read is the whole stdout or its last line that parses; a non-zero exit (other than the budget stop) or a signal counts at the per-call cap with `costEstimated: true` | 02 |
| claude CLI prints no JSON or exits non-zero | status `model_error`, last 20 lines of stderr in `reason` | 02, 03 |
| Agent passes the time limit (25 min default) | process group killed, status `timeout`, the folder is judged as it is | 02 |
| Per-call budget cap reached | status `budget`, the folder is judged as it is | 02, 03 |
| Spec still invalid after 3 retries | status `spec_invalid`, no app; judge marks every check failed `no app` | 03, 04 |
| Model returns a custom file for a path the generator did not stub | not written; named in `reason` | 03 |
| Gate fails when no custom file was written | status `gate_failed`, no retry (a generator bug, as in the first trial) | 03 |
| App folder has no `package.json` | every check fails `no package.json`; stepper not touched | 04 |
| App does not answer within 60 s | the checks that need it fail with that reason | 04 |
| Stepper checkout already holds an install (`out/stepper-installed.json`) | judge exits 1, `judge.json` has `infra: true`; result written with that reason | 04, 05 |
| Driver interrupted (SIGINT/SIGTERM) | children killed, `trial/stepper.mjs` removes what it installed; next run redoes only unfinished cells | 05 |
| A result file is not valid JSON | counted as missing by `--status`; the cell is redone | 05 |
| Seeded inventory spec declares no hook, action or `archived` field | `outOfCoverage.handling` = `dropped` | 05 |
| `spend.jsonl` holds a line that is not valid | the driver refuses to start (exit 2) and names the line | 05 |
| Recorded spend + reserve + the next cell's cap would pass `PHASE4_MAX_TOTAL_USD` | that cell does not start; running ones finish; a cell that still does not fit when nothing runs gets a `budget_stop` result; the driver still prints `phase4: 20 of 20 cells have a result` | 05 |
| A cell has no screenshots (`budget_stop`, no `package.json`, the app never started) | no `screenshots/<cell>/` folder; the report shows `no screenshots` with no link; `--check` passes | 05 |
| Two test files run at once | only `src/stepper-mjs.test.ts` runs the real `trial/stepper.mjs`; Phase 4 tests use a fake `PHASE4_STEPPER_MJS` and temp folders | 04, 05 |
| A call is killed on timeout or prints no JSON, so no cost is recorded | it counts at its per-call cap; `costEstimated: true`; the report marks the cost as estimated | 02, 03, 05 |

## Design

```
 targets/<t>/requests.md    trial/phase4/HOUSE-STACK.md
            │                trial/phase4/UI-CONTRACT.md
            ▼                         │
 [driver.mjs] ──cell──► [run-plain.mjs]  claude CLI in mount+pid ns,
      │                 │ caps dropped, only its own folder
      │                 └──► PHASE4_RUNS/plain/<t>/<m>/app + run.json
      │      ──cell──► [run-seeded.mjs] claude (no tools) ─► spec
      │                 │  build.js exit 2 ─► errors back (max 3)
      │                 │  stubs ─► model ─► *.custom.ts ─► build
      │                 └──► PHASE4_RUNS/seeded/<t>/<m>/app + run.json
      │  (one at a time)
      └──app──► [judge.mjs] ─► npm run build (fits.build)
                    │      ─► acceptance file (HTTP)
                    │      ─► trial/stepper.mjs run --site ref
                    │      ─► screenshots.py (ui-pages.json)
                    │      ─► npm typecheck / test
                    └──judge.json──► results-phase4/runs/<cell>.json
                                      all-runs.json ─► report.mjs
                                      ─► REPORT-phase4.md
 failure path: any step that cannot run ─► reason in the result
```

### Decisions

- **Keeping the plain agent out** — options: (A) tool permission rules only (deny `Read` on the repo, a Bash
  allowlist); (B) a copy in a temp folder with `--add-dir` only; (C) a temp folder outside the repo, tool
  permissions, and an OS mount + pid namespace with every capability dropped. Chosen: C. Why: Claude Code's
  docs say `Read` deny rules do not apply to "a Python or Node script that opens files itself", and that
  reads outside the working folder only need approval for the file tools; `Bash(npm *)` runs package
  scripts, so A and B leave the repo one `node -e` away. Claude Code's own Bash sandbox would close that,
  but on Linux it needs bubblewrap and socat, and neither is installed here. `unshare` and `setpriv` are, and
  a probe on this host (map.md) showed the repo hidden, `umount` refused and `/proc` limited to the
  namespace. The tool layer stays too: `--permission-mode dontAsk`, `blockReadsOutsideWorkingDirectories`,
  run-plain.sh's Bash allowlist, no WebFetch/WebSearch, `--strict-mcp-config`, no user/project settings,
  and an environment built from an allowlist.
- **Fits the stack** — options: (A) the app's own `typecheck`, `test` and `build` scripts, which
  `HOUSE-STACK.md` requires of both arms, plus a dependency check (express, zod, drizzle-orm,
  @electric-sql/pglite, react, panel-frame-ui); (B) a fixed external tsc/eslint config run over every app.
  Chosen: A. Why: the plan's metric is "each target's own tsc, eslint and tests pass with no edits", B would
  judge plain apps by a config they never saw, and a generated app already has exactly these scripts. eslint,
  jscpd and knip are left out because generated apps carry none of them yet; the report says so.
- **When the judge builds** — options: (A) `npm run build` first, for both arms, recorded as `fits.build`,
  then acceptance, workflows and screenshots against the built app; (B) judge the folder as delivered and
  run `build` last, as one of the fits checks. Chosen: A (coordinator's eighth review). Why: the seeded
  generator's gate already ran the build, (`gate("vite build", "npm", ["run", "build"])` in `src/backend/build.ts`), so under B a plain app that left its UI unbuilt would fail every
  workflow and screenshot for a step the seeded arm got for free; the build's own result is still a metric
  under A. `HOUSE-STACK.md` tells both arms that `npm start` must serve the built UI after `npm run build`.
- **How the reference site is made** — options: (A) render only `stepper-site/` and `ui-pages.json`
  from the reference spec with the compiled `buildApiModel` + `renderWeb`; (B) run
  `node dist/backend/build.js <ref> <dir> --ui <t>` in full. Chosen: A. Why: those two outputs are all the
  judge needs; B costs an `npm install`, the network and minutes per judgement for files nobody reads.
- **How the stepper gets a site that is not in the app** — options: (A) `--site <dir>` on
  `trial/stepper.mjs run`; (B) copy the reference `stepper-site/` into the plain app folder. Chosen: A. Why:
  the judge must not edit the app it judges; the flag is a few lines and leaves the default unchanged.
- **Which site judges a seeded app** — the user's decision in the brief: the reference site, the same page
  objects and page list that judge a plain app (`<out>/reference/`). Its own generated `stepper-site/` (as
  `accept:ui` uses) is not used. A seeded spec that names a resource or field differently from the
  reference fails those workflows, as a plain app would, and the report says so.
- **The seeded arm's schema and spec doc** — options: (A) build the structured-output schema in the runner
  from `API_SPEC_JSON_SCHEMA` plus `hooks` and `actions`, and give the model the type section of
  `src/http/spec.ts` (from `export type FieldType` up to `const fieldSchema`) read at run time; (B) add a
  house schema export to `src/http/spec.ts` and extend `trial/spec-doc.ts`. Chosen: A. Why: changing the
  spec module is out of scope, `trial/spec-doc.ts` is the first trial's frozen v2 doc, and reading the types
  at run time cannot drift.
- **How the seeded model writes `*.custom.ts`** — options: (A) structured output `{files: [{path,
  content}]}` limited to the stub paths, after a first generation wrote the stubs; (B) an agent session with
  Write limited to `*.custom.ts`. Chosen: A. Why: the arm's point is that the model writes the spec and only
  the custom code it declared; A keeps it tool-free and measurable.
- **Retry budget** — one budget of 3 covers validator messages (build exit 2) and gate failures after custom
  files were written; a gate failure with no custom file is a generator bug and is not retried (as
  `trial/run-seeded.mjs` does).
- **Parallelism** — options: (A) up to 3 arm runs at once, one judge at a time; (B) per-run stepper sandboxes
  so judges run in parallel too. Chosen: A. Why: `trial/stepper.mjs` keeps one install manifest
  (`out/stepper-installed.json`) and one sandbox path, and changing that is more risk than the hour or two it
  saves. `--jobs` overrides the 3.
- **Limits** — plain agent: 25 minutes (as `trial/run-plain.sh`), `--max-turns 200` (a full app with UI needs
  more than the first trial's 80), `--max-budget-usd` 4 for opus and 1 for haiku. Seeded: 10 minutes and
  `--max-budget-usd` 1 (opus) or 0.25 (haiku) per call. Total (the user's decision in the brief, made
  exact here): $25 (`PHASE4_MAX_TOTAL_USD`, default 25). A call that left no `total_cost_usd` (killed on
  timeout, no JSON) counts at its per-call cap, marked `costEstimated`, so unrecorded spend still reaches
  the limit. Before starting a cell, the driver reserves the cell caps of the arm runs still going (plain
  $4 / $1; seeded 5 calls x the per-call cap, $5 / $1.25) and starts the cell only if recorded + reserved
  + its own cell cap <= the limit; a cell that never fits gets a `budget_stop` result. Spending above $25
  needs the user's say. The per-call caps stay as a second guard. The CLI checks a cap after a call, so
  a call can end a little above it (map.md: a $0.000001 cap ended at $0.00099); that overshoot is the only
  way past the limit. Expected total about $15 to $25.
- **What is committed** — small results, screenshots (about 2 MB per arm-model set, as `out/screenshots/`
  is today) and artifacts (seeded: spec and custom files; plain: the app's source without `node_modules/`,
  `dist/`, `vendor/` and database files) go under `trial/results-phase4/`; whole apps stay under
  `PHASE4_RUNS`, outside the repo.
- **Report tables** — generated by `report.mjs` from `all-runs.json` between markers, never typed by hand, so
  `--check` can prove "every metric filled from the results". Verdict, cleanup and out-of-coverage prose are
  written by hand.
- **No rerun of an arm** — the brief: one run per cell, no `--force`. A rate-limited cell is recorded as
  `model_error`. A judge that failed for an infra reason is redone with `--rejudge <cell>`, which keeps
  `run.json` and makes no model call; it is the only re-run.

## Interfaces

Environment (all optional):

| Variable | Default | Used by |
|---|---|---|
| `PHASE4_RUNS` | `/home/claude/trial-phase4` (must be outside the repo) | runners, driver |
| `PHASE4_RESULTS` | `trial/results-phase4` | driver, report |
| `PHASE4_CLAUDE` | `claude` on `PATH` | runners (tests point it at a fake; for the plain runner see "What a CLI sees inside the isolation" below) |
| `PHASE4_AGENT_MINUTES` | `25` | plain runner |
| `PHASE4_MAX_TOTAL_USD` | `25` | driver (the spend rule below) |
| `PHASE4_PROBE_URL` | `https://registry.npmjs.org/` | plain runner: the URL of the probe's TLS request (tests point it at a local HTTPS server) |
| `PHASE4_UNSHARE` | `unshare` on `PATH` | plain runner (a missing binary makes every plain run `isolation_unavailable`; a binary that does not isolate fails the pre-run probe the same way) |
| `PHASE4_SIGN_IN_FILE` | `/home/claude/.claude/remote/.oauth_token` | plain runner only, never passed inside: the sign-in file it puts back (tests point it at a dummy named `.oauth_token`, so the host's token never enters a fake's isolation); see "Reachable paths" and "What is refused" below |
| `PHASE4_BUILD` | `dist/backend/build.js` | seeded runner (tests point it at a fake generator) |
| `PHASE4_BUILD_MINUTES` | `20` | seeded runner (the generator, gate included, is killed with its process group after this; a timeout ends `gate_failed` and is not retried) |
| `STEPPER_DIR`, `STEPPER_PYTHON`, `BROWSER_EXECUTABLE_PATH` | as `trial/accept-ui.mjs` | judge |
| `PHASE4_STEPPER_MJS` | `trial/stepper.mjs` | judge (the script it runs workflows with; tests point it at a fake, see "Tests share no repo path" below) |

Child environment. Every child `trial/phase4/judge.mjs` starts (`npm install`, the app's `build`, `test`
and `typecheck` scripts, `npm start`, the acceptance run, `PHASE4_STEPPER_MJS`, `trial/screenshots.py`) and
the generator `trial/phase4/run-seeded.mjs` starts (`PHASE4_BUILD`, its gate included) gets an environment
built from an allowlist, never a copy of `process.env`. The allowlist, each name passed only when it is set
in the parent's own environment:

- From the parent: `PATH`, `HOME`, `USER`, `LANG`, `LC_ALL`, `TZ`, `TERM`, `TMPDIR`, `HTTP_PROXY`,
  `HTTPS_PROXY`, `NO_PROXY`, `http_proxy`, `https_proxy`, `no_proxy`, `NODE_EXTRA_CA_CERTS`, `SSL_CERT_FILE`,
  `CURL_CA_BUNDLE`, `REQUESTS_CA_BUNDLE`, `npm_config_cache`, `npm_config_https_proxy`, `npm_config_noproxy`,
  and `NODE_OPTIONS` (only if the parent set it). `CURL_CA_BUNDLE` and the two `npm_config_` proxy names
  are the non-secret proxy and CA settings the plain runner already passes into its isolation ("Environment"
  below), so the judge's `npm install` and the gate's reach the registry the way the plain agent's did.
- The variables the judge itself adds or passes on: `PORT` (`npm start`), `APP_DIR` (the acceptance run),
  `STEPPER_DIR`, `STEPPER_PYTHON`, `BROWSER_EXECUTABLE_PATH` and `PYTHONDONTWRITEBYTECODE` (the workflow and
  screenshot runs), and `STEPPER_HTTP_BASE_URL` and `<NAME>_BASE_URL`, which `trial/stepper.mjs` adds for its
  own children.

Nothing else, and never `NODE_TEST_CONTEXT`. On this host that keeps out `GH_TOKEN`, `GITHUB_TOKEN`,
`AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY`, `CLOUDSDK_AUTH_ACCESS_TOKEN`, `CLAUDE_CODE_MESSAGING_TOKEN`,
`CLAUDE_SESSION_INGRESS_TOKEN_FILE` and every other variable the host sets. `trial/stepper.mjs` and
`trial/acceptance/harness.mjs` copy their own environment to the app and to Python, so they pass on the
allowlisted one and need no change (the acceptance files are out of scope). The seeded runner's claude CLI
calls keep the environment they have today: the CLI signs in through it. The plain runner's CLI runs
under its own, narrower list ("Environment" below). Each of the two scripts writes its allowlist once, as
data.

What a CLI sees inside the isolation (the plain runner; the contract a fake `PHASE4_CLAUDE` must fit). The
seeded runner has no isolation: its CLI runs with the parent's environment, with cwd
`<PHASE4_RUNS>/seeded/<target>/<model>/`, and may live anywhere.

- **The root is an allowlist.** Inside, `/` holds only the top-level entries "Reachable paths" names, and a
  folder the list names only in part (`/var`, `/home`, the folders on the way to `app/`) holds only what it
  names. Every other top-level entry of the host is not there: on this host `/boot`, `/media`, `/mnt`, `/srv`,
  `/nix`, `/old_root`, `/sys`, `/lost+found`, `/container_info.json`, `/router.bak` and the two
  `*.usr-is-merged` folders. The whole tree is read-only except `app/` and the fresh tmpfs folders below
  ("Where it may write").
- **Reachable paths.**
  - The system folders, read-only: `/usr`, `/bin`, `/sbin`, `/lib`, `/lib64` (on this host the last four are
    symlinks into `/usr`), `/etc` and `/opt` (where node and the real CLI live).
  - `/dev`, the host's device nodes, with a fresh tmpfs at `/dev/shm`; `/proc`, showing only the namespace's
    own processes.
  - Fresh tmpfs folders, empty when the CLI starts, writable by it and discarded at the end: `HOME`, `/tmp`,
    `/var/tmp` (the only entry of `/var`) and `/run` (so the host's `/run/ccr` and the rest of `/run` are not
    there).
  - `HOME` is the same path as the runner's `HOME` (on this host `/root`). Before the tmpfs covers the real
    one, the wrapper reads exactly one file to copy into it: `.claude/.credentials.json` (mode 600). Nothing
    else of the real `HOME` is there; the CLI creates whatever else it wants in the tmpfs.
  - The sign-in file, the one exception under "Hidden paths": `/home/claude/.claude/remote/.oauth_token` (or
    the dummy `PHASE4_SIGN_IN_FILE` names), read before the mounts and written after them, read-only at its own
    path, mode 600 in folders of mode 700. Nothing else of `/home/claude` is there: `.session_ingress_token` is
    not needed and is not put back. Why: the CLI signs in with this file, and the copied `.credentials.json`
    alone does not (ticket 02, attempts 1 to 3: with `/home/claude` hidden the CLI answered `Not logged in` at
    cost 0; with `.oauth_token` put back alone, `--smoke` answered `ok`). The user's answer, on decision cards
    on 2026-12-01: at 12:17 UTC, reuse this session's sign-in by putting back, read-only, exactly the one file
    under `/home/claude` the CLI needs and nothing else from `/home/claude` (a credential of its own and a hide
    list were not chosen); at 12:28 UTC, that file is `.oauth_token`. The default file is put back only when it
    exists, so a host whose CLI signs in from `.credentials.json` alone still works, and `--smoke` shows a CLI
    that cannot sign in, at cost 0, before any cell runs. `PHASE4_SIGN_IN_FILE` set but naming a missing or
    unreadable file makes the run `isolation_unavailable`.
  - The CA files: each file that `NODE_EXTRA_CA_CERTS`, `SSL_CERT_FILE` or `CURL_CA_BUNDLE` names (when set)
    and that lies under a hidden path is copied by the wrapper, read before the mounts like the credentials, to
    the same path inside the isolation, readable by the CLI's uid and bind-mounted read-only there; one that
    lies in a reachable system folder needs nothing; one that is missing or unreadable makes the run
    `isolation_unavailable`. On this host all three name `/root/.ccr/ca-bundle.crt`, so that one file sits,
    read-only, in the fresh `HOME` (map.md, host check).
  - The cell's `app/` folder, read-write, at its usual path and as the cwd.
  - The one file `PHASE4_CLAUDE` names (resolved through `PATH` and symlinks to an absolute path), read-only at
    that same path wherever it lies, even inside a hidden folder such as `os.tmpdir()`; nothing else in its
    folder is reachable. So a fake must be one self-contained file (for example a script whose first line is
    `#!` and the absolute path of node), with its behaviour written into its own text; it cannot read files
    beside itself.
  - The folders on the way to each path above that lies outside the system folders and the fresh tmpfs
    folders (on this host `/home`, `/home/claude`, `/home/claude/.claude` and `/home/claude/.claude/remote` on
    the way to the sign-in file, and those of `PHASE4_RUNS` down to `app/`), each holding only the next folder
    on the way.
- **What is refused.** A sign-in file or a CA file whose real path (symlinks resolved) lies inside the repo,
  the stepper checkout (`STEPPER_DIR`) or the `PHASE4_RUNS` root, and a sign-in file whose name is not
  `.oauth_token`, are refused the way a missing one is: the run is `isolation_unavailable` with a `reason`
  naming the file and the rule, the CLI is never called, and `--probe` exits 1 naming it. These variables exist
  to name this host's sign-in and CA files (and a test's dummies), not to carry other host files inside. The
  options were (A) `isolation_unavailable`, like the missing or unreadable file beside it, or (B) exit 2, like
  a refused `PHASE4_RUNS`; A, because the rule is checked while the isolation is set up and `run.json` then
  says why, as it does for every other setup failure.
- **Hidden paths.** Everything "Reachable paths" does not name. In particular `/home/claude` (the repo, the
  stepper checkout, `.claude/remote/.session_ingress_token` and every other file there) apart from the one
  sign-in file; the whole `PHASE4_RUNS` root except the cell's `app/`; the host's `/tmp`, `/var/tmp`,
  `/dev/shm` and `/run` (each replaced by an empty tmpfs that is discarded at the end); `/mnt`; and the whole
  real `HOME` (an allowlist, not a list of hidden folders: `~/.claude/` with `projects/`, `sessions/`,
  `backups/`, `session-env/`, `rm-guard/`, `shell-snapshots/` and the rest, and `~/.claude.json`, are all
  under the fresh tmpfs). `/proc` shows only the namespace's own processes.
- **Who it runs as.** After the mounts, the wrapper gives `app/`, the fresh tmpfs folders and the files it put
  back to uid and gid 65534 (`nobody` on this host) and execs the CLI as that uid with no supplementary
  groups, no capabilities and no new privileges (`setpriv --reuid 65534 --regid 65534 --clear-groups
  --bounding-set=-all --inh-caps=-all --no-new-privs`; util-linux 2.39.3 here has all six flags). The
  probe runs the same way. The app's files on the host therefore belong to uid 65534; the judge runs as root
  and reads them. The options were (A) a fixed unprivileged uid through `setpriv`, which the wrapper already
  runs, or (B) a user namespace that maps root inside to an unprivileged uid outside; A, because it is the
  smaller change to the committed wrapper and leaves the mount namespace's setup as it is.
- **Environment.** Exactly these variables, each passed only when set in the runner's own environment, and
  nothing else:
  `PATH`, `HOME`, `LANG`, `TERM`, `HTTPS_PROXY`, `https_proxy`, `NO_PROXY`, `no_proxy`, `NODE_EXTRA_CA_CERTS`,
  `SSL_CERT_FILE`, `CURL_CA_BUNDLE`, `ANTHROPIC_BASE_URL`, `npm_config_https_proxy`, `npm_config_noproxy`.
  (`NPM_CONFIG_USERCONFIG` is left out: the file it would name lives in the hidden real `HOME`, and on this
  host there is no `~/.npmrc`.)
  A fake cannot be configured through any other variable.
- **The probe's TLS request.** After its path checks, the probe runs node, inside the same wrapper and
  with the same environment, to `fetch(PHASE4_PROBE_URL)` (default `https://registry.npmjs.org/`). When
  `HTTPS_PROXY` (or `https_proxy`) is set, that one node process also gets `NODE_USE_ENV_PROXY=1` and
  empty `NO_PROXY`/`no_proxy`, so the request goes through the proxy's `CONNECT` and its TLS is checked
  against the copied CA files (Node supports `NODE_USE_ENV_PROXY` for `fetch()` from v22.21.0, and honours
  `NO_PROXY` with it, per https://nodejs.org/en/learn/http/enterprise-network-configuration; this host
  has v22.23.5). Without a proxy it goes direct. Anything but a 2xx answer within 30 seconds fails the
  probe, so a real run becomes `isolation_unavailable` with the error, and `--probe` exits 1 naming it.
- **Arguments.** The prompt is the argument of `-p`; the other flags are under "How the CLI is called"
  below.
- **Where it may write.** Inside, the whole tree is read-only except the cell's `app/` (read-write) and the
  fresh tmpfs at `HOME`, `/tmp`, `/var/tmp`, `/dev/shm` and `/run`. The probe fails when a write to `/usr`,
  `/etc`, `/opt` or the file `PHASE4_CLAUDE` names succeeds, when a file it writes in `/var/tmp` or
  `/dev/shm` is on the host afterwards, or when `/` inside holds a top-level entry "Reachable paths" does not
  name. Only what lands in the cell's `app/` folder, its stdout and its stderr outlives
  the run: the runner reads stdout as the CLI's JSON and keeps the stderr tail. Anything written elsewhere
  (the fresh `/tmp`, `HOME`) is not kept and must not be relied on; a fake that records what it saw writes
  it into `app/`, where a test reads it after the run.

Tests share no repo path. `node --test` runs test files at the same time, and the real `trial/stepper.mjs`
writes the repo's single `out/stepper-installed.json`, `out/stepper-run/` and `out/stepper-sandbox/`, which
`src/stepper-mjs.test.ts` asserts on. So only `src/stepper-mjs.test.ts` ever runs the real
`trial/stepper.mjs`. Every other test that reaches the judge (the judge's and the driver's) sets
`PHASE4_STEPPER_MJS` to a fake script that prints the real one's lines (`<workflow>: passed|failed
(<why>)`, `<P> passed, <F> failed`), exits as it would and records its arguments in the test's temporary
folder. All Phase 4 tests write only under their own temporary folders (`PHASE4_RUNS`, `PHASE4_RESULTS`,
the judge's `--out`, `report.mjs --report`), never under the repo.

Models: `haiku` = `claude-haiku-5-5`, `opus` = `claude-opus-5-5`. Targets: the folders under `targets/` with a
`target.json` and a `workflows/` folder (today the five). A cell is `<arm>-<model>-<target>`, e.g.
`plain-haiku-todo`.

Commands:

```
node trial/phase4/run-plain.mjs <target> <model>
node trial/phase4/run-plain.mjs --probe     # isolation self-test in a temp folder, no model call, one TLS request; "isolation: ok"
node trial/phase4/run-plain.mjs --smoke     # one tiny real haiku call in the isolation, temp folder; "smoke: ok"
node trial/phase4/run-seeded.mjs <target> <model>
node trial/phase4/judge.mjs --arm <plain|seeded> --target <t> --app <dir> --out <dir>
node trial/stepper.mjs run [--sandbox] [--site <dir>] <appDir> <workflow.json>...
node trial/phase4/driver.mjs [--jobs N] [--only <cell>...] [--rejudge <cell>...]
node trial/phase4/driver.mjs --status
node trial/phase4/report.mjs --write | --check [--report <file>]
```

Exit codes: runners exit 0 whenever `run.json` was written (whatever its status), 2 for usage or a refused
`PHASE4_RUNS`, 1 otherwise. The judge exits 0 when it judged, 1 when it could not run (`judge.json` still
written, `infra: true`), 2 for usage. The driver and `--status` exit 0 only when 20 of 20 cells have a
result. `report.mjs --check` exits 0 only when every check holds.

Last lines printed:

- `plain <target> <model>: <status> cost=<usd> seconds=<n>`
- `seeded <target> <model>: <status> retries=<n> cost=<usd> seconds=<n>`
- `judge <arm> <target>: acceptance <p>/<t>, workflows <p>/<t>, fits <yes|no>, screenshots <n>/<m>`
- `phase4: <N> of 20 cells have a result`
- `report: 20 cells, every metric filled`

`run.json` (in `PHASE4_RUNS/<arm>/<target>/<model>/`): `arm`, `target`, `model`, `modelId`, `status`
(plain: `ok`, `timeout`, `budget`, `model_error`, `isolation_unavailable`; seeded: `ok`, `spec_invalid`,
`gate_failed`, `custom_failed`, `budget`, `model_error`, `timeout`), `reason`, `seconds`, `calls` (the number
of CLI calls started), `costUsd`, `costEstimated`, `tokens` (`input`, `output`, `cacheRead`,
`cacheCreation`, from the CLI's `usage.input_tokens`, `output_tokens`, `cache_read_input_tokens` and
`cache_creation_input_tokens`, summed over the calls that returned JSON; `cacheRead` and `cacheCreation` are
`null` when no such call's `usage` carried the key, `input` and `output` are always numbers; a call that
left no JSON adds 0 and makes `costEstimated` `true`, so the report's `(est.)` on that row covers its tokens
and turns too), `turns` (`num_turns`, summed the same way; 0 when no call returned JSON), `startedAt` (ISO time the run began), `subtype` and `isError` (the CLI's `subtype` and
`is_error`; for seeded, of the last call), `retries` (`null` for plain), `app` (absolute path or `null`),
and for seeded `spec` (path or `null`) and `custom` (`[{path, written}]`).

Cost of a run: the sum over its calls of each call's `total_cost_usd`. A call that started but left no
`total_cost_usd` (killed on timeout, no parseable JSON, a crash) counts at its per-call cap
(spec.md § Decisions, Limits: plain $4 opus / $1 haiku; seeded $1 opus / $0.25 haiku per call), and then
`costEstimated` is `true`; otherwise `false`. A run that made no call (`isolation_unavailable`, a refusal)
has `costUsd` 0 and `costEstimated` `false`. For the plain runner a call also counts at its per-call cap, with
`costEstimated` `true`, when the CLI exited non-zero or was ended by a signal, whatever JSON it printed (its
tokens and turns are still read from that JSON, under the same mark); the one exception is the budget stop,
exit 1 with `subtype` `error_max_budget_usd`, whose reported cost is kept (Story 2). The JSON read is the whole
stdout, else its last line that parses as an object (§ Risks, a forged result line).

How the CLI is called: the prompt is the argument of `-p` (plain: also saved to `prompt.md` beside `app/`);
`--output-format json`; `--model <modelId>`; `--max-budget-usd <per-call cap>`. A seeded retry or
custom-file call adds `--resume <session_id>` with the previous call's `session_id`. Status `budget` means
the CLI's `subtype` was `error_max_budget_usd` (it exits 1 and still prints its JSON with the cost);
`model_error` means no parseable JSON, or `is_error` with any other subtype.

The spend ledger, `<PHASE4_RUNS>/spend.jsonl`: one JSON line per finished arm run,
`{"cell", "startedAt", "costUsd", "costEstimated", "time"}` (`startedAt` from `run.json`, `time` when the
line was written). The driver appends a line when an arm run it started ends; an arm run that ended
without writing `run.json` is appended at its cell cap with `costEstimated` true. Before any decision it
also appends a line for every `run.json` under `PHASE4_RUNS` whose `(cell, startedAt)` has no line yet (a
run made by hand, or one whose driver died before appending). Lines are never removed or rewritten, by
`--rejudge` or anything else. A line that is not valid JSON with those fields makes the driver
refuse to start (exit 2) rather than undercount.

The driver's spend rule. The **recorded spend** is the sum of `costUsd` over every ledger line (estimated
ones included, replaced runs included). A **cell cap** is the most a cell's arm run can
cost: plain $4 (opus) / $1 (haiku); seeded 5 calls (one spec, at most 3 retries, one custom-file call) x the
per-call cap, so $5 (opus) / $1.25 (haiku); a cell that only needs judging costs 0. Before starting a cell's
arm run, the driver adds the cell caps of the arm runs still going (**reserved**) and starts it only when
recorded + reserved + its own cell cap <= `PHASE4_MAX_TOTAL_USD`. A cell it cannot start now waits while
others are running (their finish may free reserve), and no later cell starts meanwhile; once nothing is
running and it still does not fit, it and every cell after it in the start order (Story 5: targets `todo`,
`books`, `contacts`, `inventory`, `blog`, then others by name; within a target `plain-haiku`,
`seeded-haiku`, `plain-opus`, `seeded-opus`) that has no result and no `run.json` get a `budget_stop`
result whose `reason` gives the recorded spend, the reserve and the limit. Cells that only need judging
cost nothing and are judged whatever the spend.

`judge.json` (written by the judge to `<out>/judge.json`):

```json
{
  "arm": "plain", "target": "todo", "app": "/abs/path", "infra": false, "judgeSeconds": 0,
  "reason": "all checks passed",
  "acceptance": {"ok": true, "ran": true, "pass": 6, "fail": 0, "reason": ""},
  "workflows": {"ok": true, "ran": true, "passed": 1, "failed": 0,
                "results": [{"workflow": "todo_lifecycle", "passed": true, "reason": ""}], "reason": ""},
  "fits": {"ok": true, "ran": true, "missingDeps": [],
           "typecheck": {"ok": true, "reason": ""}, "test": {"ok": true, "reason": ""},
           "build": {"ok": true, "reason": ""}, "reason": ""},
  "screenshots": {"ok": true, "ran": true, "taken": 12, "expected": 12, "files": ["<out>/screenshots/<name>.png"],
                  "reason": ""}
}
```

The four checks are `acceptance`, `workflows`, `fits` and `screenshots`. Each has `ok` (the check passed),
`ran` (it was attempted) and `reason` (`""` when `ok`, else the first cause, one line). `acceptance.ok` is
`ran` and `fail` 0 and `pass` > 0; `workflows.ok` is `failed` 0 and `passed` equal to the target's workflow
count; `fits.ok` is no `missingDeps` and `typecheck`, `test` and `build` all `ok`; `screenshots.ok` is
`taken` equal to `expected` and `expected` > 0, where `expected` is 2 x the pages in
`<out>/reference/ui-pages.json`. The checks run in Story 4's order (build first) but are listed in this
order, and the top-level `reason` is the first failing check's `reason` in this order,
or `all checks passed`. With no `package.json` in the app: every check has `ok` false, `ran` false and
`reason` `no package.json`; `acceptance` 0/0; `workflows.failed` is the workflow count, each result
`passed` false with that reason; `fits` sub-steps `ok` false with that reason; `screenshots.taken` 0 with
`expected` as above. With `infra: true`, the check that could not run has `ran` false and its `reason`
says why.

Result per cell, `<PHASE4_RESULTS>/runs/<cell>.json`, and `all-runs.json` (an array of these, sorted by
`cell`): the `run.json` fields (without `app`), the `judge.json` fields `infra`, `judgeSeconds`,
`acceptance`, `workflows`, `fits` and `screenshots` (screenshot `files` rewritten to paths relative to
`PHASE4_RESULTS`, `screenshots/<cell>/<name>.png`), plus `cell`, the driver's `reason` and
`outOfCoverage`:

```json
{
  "cell": "seeded-opus-inventory", "arm": "seeded", "model": "opus", "modelId": "claude-opus-5-5",
  "target": "inventory", "status": "ok", "reason": "all checks passed", "infra": false,
  "seconds": 0, "judgeSeconds": 0, "calls": 2, "costUsd": 0, "costEstimated": false,
  "tokens": {"input": 0, "output": 0, "cacheRead": 0, "cacheCreation": 0}, "turns": 0, "retries": 0,
  "subtype": "success", "isError": false,
  "acceptance": {"ok": true, "ran": true, "pass": 0, "fail": 0, "reason": ""},
  "workflows": {"ok": true, "ran": true, "passed": 2, "failed": 0,
                "results": [{"workflow": "inventory_archive", "passed": true, "reason": ""}], "reason": ""},
  "fits": {"ok": true, "ran": true, "missingDeps": [], "typecheck": {"ok": true, "reason": ""},
           "test": {"ok": true, "reason": ""}, "build": {"ok": true, "reason": ""}, "reason": ""},
  "screenshots": {"ok": true, "ran": true, "taken": 0, "expected": 0,
                  "files": ["screenshots/<cell>/<name>.png"], "reason": ""},
  "outOfCoverage": {"handling": "implemented", "declared": {"hooks": ["beforeUpdate"], "actions": ["archive"]},
                    "archivedField": true, "customWritten": true, "archiveWorkflowPassed": true}
}
```

The driver's `reason`: the arm's `reason` when its status is not `ok`; else the judge's top-level `reason`
(`all checks passed` when every check is `ok`); a crashed arm or judge that wrote no file gives a reason
saying so. A result's `status` is the arm's status or `budget_stop` for a cell the driver did not start; a
`budget_stop` result has `costUsd` 0, `costEstimated` false, `calls` 0 and `null` for `acceptance`,
`workflows`, `fits`, `screenshots`.

Metrics, the fields `report.mjs --check` requires. A field is a "metric" here exactly when it is in this
list; every listed field must be present in each result and not `null`, unless the last column allows
`null`. The report's tables are built from these fields and no others.

| Field (path in the result) | Plain | Seeded | `null` allowed when |
|---|---|---|---|
| `cell`, `arm`, `model`, `target`, `status` | yes | yes | never, `budget_stop` included |
| `reason` | yes | yes | `budget_stop` |
| `seconds`, `calls`, `costUsd`, `costEstimated` | yes | yes | `budget_stop` |
| `tokens.input`, `tokens.output`, `turns` | yes | yes | `budget_stop` |
| `tokens.cacheRead`, `tokens.cacheCreation` | yes | yes | `budget_stop`; or the CLI reported none (no call's `usage` had the key); `0` is a value |
| `retries` | yes, and it is always `null` | yes | plain (always); seeded `budget_stop` |
| `judgeSeconds`, `infra` | yes | yes | `budget_stop` |
| `acceptance.ok`, `acceptance.pass`, `acceptance.fail` | yes | yes | `budget_stop` (the whole `acceptance` is `null`) |
| `workflows.ok`, `workflows.passed`, `workflows.failed` | yes | yes | `budget_stop` (the whole `workflows` is `null`) |
| `fits.ok`, `fits.missingDeps`, `fits.build.ok`, `fits.typecheck.ok`, `fits.test.ok` | yes | yes | `budget_stop` (the whole `fits` is `null`) |
| `screenshots.taken`, `screenshots.expected` | yes | yes | `budget_stop` (the whole `screenshots` is `null`) |
| `outOfCoverage.handling` | inventory cells | inventory cells | `budget_stop` (the driver still writes `not run`); `outOfCoverage` itself is `null` for every other target |

So for a `budget_stop` cell only the first row is checked: every other metric may be `null`, though the
driver still writes the values given above. `subtype`, `isError`, `startedAt`, `modelId`, `spec`, `custom`
and the per-workflow `results` are recorded but are not metrics: `--check` does not require them. A
`null` that the table does not allow, or a missing field, is a problem `--check` names as
`<cell>: <field> missing`.

`outOfCoverage` is `null` for every cell whose target is not `inventory`. For an inventory cell it is
`{"handling", "declared": {"hooks": [...], "actions": [...]}, "archivedField", "customWritten",
"archiveWorkflowPassed"}`, built from observable fields only:

- `declared.hooks` / `declared.actions`: the union of `hooks` and of action `name`s over every resource of
  the seeded run's last spec (`run.json` `spec`); `[]` for a plain cell or when there is no spec.
- `archivedField`: some resource of that spec has a field whose name, lower-cased, contains `archiv`;
  `false` for a plain cell or no spec.
- `customWritten`: some entry of `run.json` `custom` has `written` true (the model's content replaced a
  stub); `false` for a plain cell.
- `archiveWorkflowPassed`: the `inventory_archive` entry of `workflows.results` has `passed` true; `false`
  when it did not run.

`handling` is the first of these that holds, so every inventory cell gets exactly one:

1. `not run`: the result's status is `budget_stop`.
2. `plain`: the arm is plain.
3. `implemented`: `archiveWorkflowPassed`.
4. `no app`: `run.json` `app` is `null` (no spec was accepted, or the arm failed before generating).
5. `declared, not working`: `declared` is not empty (a hook or an action) and `customWritten`.
6. `stub only`: `declared` is not empty and not `customWritten` (the stub was left as generated).
7. `approximated`: `declared` is empty and `archivedField`.
8. `dropped`: everything else (`declared` empty, no `archivedField`).

Files committed under `PHASE4_RESULTS`: `runs/<cell>.json`, `all-runs.json`, `screenshots/<cell>/*.png`,
`artifacts/<cell>/`.

## Migration and compatibility

`trial/stepper.mjs run` without `--site` behaves exactly as before (`accept:ui` and its tests unchanged). The
first trial's files (`trial/run-plain.sh`, `trial/run-seeded.mjs`, `trial/tasks/`, `trial/results/`,
`trial/REPORT.md`) are left as they are. `docs/PLAN-house-stack.md`'s "hand-mapped page objects" note is
replaced by the UI contract.

## Risks

- **The plain app's code runs unconfined at judge time** (`npm start`, `npm test`), because the acceptance
  harness spawns it itself and changing `trial/acceptance/` is out of scope. It was written blind by a model
  with no reason to attack the host; every child runs in its own process group under a timeout, with the
  allowlisted environment of § Interfaces ("Child environment"), never the host's tokens. The report names
  this.
- **The seeded gate runs the model's custom code unconfined.** The generator's gate (`npm install`, `tsc`,
  the generated tests) imports the model's `*.custom.ts`, so code the model wrote runs on the host, with the
  allowlisted environment (§ Interfaces, "Child environment"), in its own process group, killed after
  `PHASE4_BUILD_MINUTES`; and the gate's output goes back to the model in the next prompt (a retry), so
  whatever that code prints reaches the model. The report names this.
- **The network is open inside the isolation** (npm needs it). The agent could fetch public sources from the
  web; WebFetch and WebSearch are not given, and the Bash allowlist has no `git`. The report names this.
- **Auth inside the isolation.** The claude CLI must authenticate with a filtered environment, a `HOME`
  holding only a copy of `.credentials.json` and the CA bundle, and this session's sign-in file
  `/home/claude/.claude/remote/.oauth_token`, read-only at its own path (§ Interfaces, "Reachable paths"). A
  host check with only the real `/root` hidden passed (map.md), but with `/home/claude` hidden too the CLI was
  not signed in until that one file was put back (ticket 02, attempts 1 to 3). So an agent we do not trust can
  read a token that signs in as this session; the user accepted that on 2026-12-01 (12:17 and 12:28 UTC) over
  a separate credential, and the report names it. The probe's TLS request checks the CA and proxy on every
  run, and `--smoke` proves the sign-in again before any real cell runs. If the CLI refreshes its sign-in during a run, the
  refreshed file lands in the discarded tmpfs and is not written back (the real `HOME` stays out of the
  agent's reach); each run copies the host's current file, and if the host CLI is ever asked to sign in
  again afterwards, ticket 06 says so in the Answer.
- **An agent could try to forge the CLI's result line.** Its commands run as the CLI's own uid, so they could
  write a JSON line of their own to the CLI's stdout (for example through `/proc/<pid>/fd/1`) to report a
  lower cost or fewer tokens. The runner reads the whole stdout, else its last line that parses, so the
  CLI's own result, printed as it exits, wins over an earlier forged line; and a plain CLI that exits non-zero
  or is ended by a signal counts at its per-call cap with `costEstimated` `true` whatever it printed, except the
  budget stop, whose cost is the CLI's own (§ Interfaces, "Cost of a run"). What is left is a line written
  in the instant between the CLI's result and its exit, when the pid namespace ends with the CLI; the
  report names it.
- **The UI contract can miss a behaviour the page objects rely on**; a plain app would then fail for the
  contract's fault. The drift test covers testids; ticket 06 lists any plain failure that traces to the
  contract in the report.
- **Spend.** The driver reserves the caps of running cells and counts a call with no recorded cost at its
  cap, so only a single call's own overshoot of its cap can pass $25; a resumed run never repeats a
  finished arm. If the limit is hit, some cells are `budget_stop` and the report says so.

