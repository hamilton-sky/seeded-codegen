# Run the twenty cells and write REPORT-phase4.md

Type: task
Status: resolved
Blocked by: 01, 02, 03, 04, 05
Test first: no
Level: 3
Acceptance: npm run build --silent && node --test plans/trial-all-targets/acceptance/story_6_read_the_phase_4_report.test.mjs
Touches: trial/results-phase4/, trial/REPORT-phase4.md, README.md
Floor: allow config, empty-catch, suppress (only trial/results-phase4/artifacts/, the agents' apps kept verbatim as evidence; user's answer 2026-12-01 16:56 UTC)

Build spec.md § Story 6 and prove the bar (map.md). This ticket spends the trial's model budget (about $15 to
$25, and the driver starts no new cell past $25 recorded; spec.md § Decisions, Limits) and takes a few hours; run it in the background and resume rather than
restart. Level 3 because it spends the model budget. It changes no code: anything that would need a change
to the harness stops the ticket (step 3).

1. Before spending: `node trial/phase4/run-plain.mjs --probe` prints `isolation: ok`;
   `node trial/phase4/run-plain.mjs --smoke` prints `smoke: ok` (both use their own temp folder);
   `STEPPER_DIR` holds no install (no leftover `out/stepper-installed.json`; each judge makes a new one
   and removes it).
2. Start from a clean runs folder, so no developer run from tickets 02 to 05 is taken for a trial cell:
   the default `PHASE4_RUNS` (`/home/claude/trial-phase4`) must hold no `plain/` or `seeded/` folder and
   `trial/results-phase4/` must not exist. If either holds anything, move the runs folder aside to
   `/home/claude/trial-phase4.old-<date>` (outside the repo; never delete it) and say so in the Answer,
   with the sum of its `spend.jsonl` if it has one (that spend is not the trial's); do not touch anything
   else. The trial's ledger starts empty. Then `node trial/phase4/driver.mjs --status` prints
   `phase4: 0 of 20 cells have a result`.
3. `node trial/phase4/driver.mjs` until `phase4: 20 of 20 cells have a result`. There is no `--force`
   (the brief: one run per cell); no command reruns an arm, and `--rejudge` below reruns only the judge. A cell that failed for a model
   reason stays as it is (one run per cell). `budget_stop` results stay as they are: going past the $25
   total needs the user's say, so the report names those cells as not run.
   - A result with `infra: true` means the arm finished and only the judge failed. Clear a cause that needs
     no code change (a leftover install: `node trial/stepper.mjs remove`; a stepper checkout another run
     was using), then `node trial/phase4/driver.mjs --rejudge <cell>`, which keeps `run.json` and judges
     again with no model call.
   - If the arm run itself failed for a harness reason (`isolation_unavailable`, or a `model_error` whose
     reason is a rate limit, an outage or the CLI failing to start, rather than the model's answer), or a
     judge cause needs a code change (`trial/phase4/*.mjs`, `trial/stepper.mjs`, `trial/screenshots.py`),
     stop: set the ticket blocked, write the cell, the reason and the suspected cause in the Answer, and
     ask. This ticket's Touches do not include the harness, and it never reruns an arm.
   - After the last cell, run `claude -p "Reply with OK." --model claude-haiku-5-5 --output-format json` once
     on the host (outside the isolation). If it no longer signs in (a refresh inside a cell's discarded
     `HOME` can do that, spec.md § Risks), say so in the Answer; signing in again is the user's to do.
4. `node trial/phase4/report.mjs --write`, then write the prose in the new `trial/REPORT-phase4.md` in the manner of
   `trial/REPORT.md`: Verdict; What the numbers leave out (including the isolation limits and the
   judge-time risk from spec.md § Risks, and that eslint/jscpd/knip are not in "fits the stack");
   Out-of-coverage (inventory, per seeded cell: implemented, declared but not working, stub only,
   approximated or dropped, quoting the spec and custom file from `artifacts/`); Cleanup needed, with lines
   a reviewer would change **estimated by reading** each app and said to be estimates; any plain failure
   that traces to `UI-CONTRACT.md` rather than to the agent, and any seeded workflow failure that traces
   to the spec naming a resource or field differently from the reference spec; Reproduce. Use exactly the headings of
   spec.md § Story 6, and put the words `estimated by reading` under `## Cleanup needed`.
5. `README.md`: one line beside the `trial/REPORT.md` mention linking the new `trial/REPORT-phase4.md`.

## Not in this ticket

- Changing the generator, the spec, `trial/acceptance/*` or `targets/*/workflows/` because an arm failed:
  out of scope; the report says what failed and why.
- A second run of any cell for a better number: out of scope (one run per cell).

## Done when

- `node trial/phase4/driver.mjs --status` prints `phase4: 20 of 20 cells have a result`.
- `node trial/phase4/report.mjs --check` prints `report: 20 cells, every metric filled`.
- `npm run accept:ui` still prints `accept:ui: 6 workflows passed, 0 failed` and `npm run accept:backend`
  still prints `27 passed, 0 failed`.
- The unit tests pass.
- The verdict follows from the tables, and the cleanup section says its line counts are estimated by reading.

```check
# The conductor runs this block before review.
$ node trial/phase4/driver.mjs --status
prints phase4: 20 of 20 cells have a result
$ node trial/phase4/report.mjs --check
prints report: 20 cells, every metric filled
$ npm run accept:ui --silent
prints accept:ui: 6 workflows passed, 0 failed
needs the network, the stepper checkout, /home/claude/.stepper-venv and the browser at /opt/pw-browsers/chromium
$ npm run accept:backend --silent
prints 27 passed, 0 failed
needs the network
$ npm run build --silent && node --test "dist/**/*.test.js"
prints # fail 0
```

## Reference

- spec.md § Goal and the bar, § Story 6, § Risks
- map.md § Destination (the bar)
- `trial/REPORT.md` (tone and sections), `docs/PLAN-house-stack.md` § How we'll measure it (Phase 4)

## Answer

Start commit: `f41c911d806cc9fda46acf73c64420e11349b4d8`.

Steps 1 to 3 (the probe, the clean start and the driver run) were done by the conductor before this build session. This session did not run the driver or any arm and made no model call. The conductor's facts, as given:

- Step 1:
  - `node trial/phase4/run-plain.mjs --probe` printed `isolation: ok`.
  - `--smoke` printed `smoke: ok cost=0.000898`.
  - The stepper checkout (`/home/claude/playwright-stepper-framework`, `0238d32`) held no install.
- Step 2: `/home/claude/trial-phase4` and `trial/results-phase4/` did not exist. Nothing was moved aside, and the ledger started empty.
- Step 3:
  - One driver run, started 2026-12-01 at about 16:10 UTC. Its log is `/home/claude/trial-phase4-logs/driver-run1.log`.
  - All 20 cells were run, with $6.90 recorded in all.
  - No `infra` result and no `budget_stop`, so no `--rejudge` was needed.
  - After the last cell, the host sign-in check `claude -p "Reply with OK." --model claude-haiku-5-5` answered OK.

**Built**

- `trial/results-phase4/` (new, from the driver run): `all-runs.json`, `runs/<cell>.json` × 20, `screenshots/<cell>/` (272 PNGs) and `artifacts/<cell>/`. The artifacts hold the seeded specs and custom files, and the plain apps' sources without `node_modules`, `dist` or `vendor`. 11 MB in all.
- `trial/REPORT-phase4.md` (new):
  - The tables come from `node trial/phase4/report.mjs --write`.
  - The prose is mine, under the six headings of spec.md § Story 6 (`Verdict`, `Results`, `Out-of-coverage handling (inventory)`, `Cleanup needed`, `What the numbers leave out`, `Reproduce`), plus a run line under the title and notes after the generated block.
- `README.md`: one line after the `trial/REPORT.md` mention that links `trial/REPORT-phase4.md`.

**Proof** (all run fresh in this session after the last edit)

- `node trial/phase4/driver.mjs --status` printed `phase4: 20 of 20 cells have a result` last, exit 0.
- `node trial/phase4/report.mjs --check` printed `report: 20 cells, every metric filled`, exit 0.
- `npm run accept:ui --silent` printed `accept:ui: 6 workflows passed, 0 failed, 68 screenshots`, exit 0 (3 min 59 s).
- `npm run accept:backend --silent` printed `27 passed, 0 failed`, exit 0.
- `npm run build --silent && node --test "dist/**/*.test.js"` printed `# tests 402`, `# pass 402`, `# fail 0`, exit 0. I ran it because the conductor asked for the unit tests among the Done-when checks.
- The verdict follows from the tables:
  - Seeded Haiku: 26/27 acceptance and 5/6 workflows for $0.0418. Plain Haiku: 17/27 and 2/6 for $0.2017.
  - Opus ties on the counts (26/27, 5/6), at $1.2177 seeded against $5.4406 plain.
  - Average time per cell is 46 s against 198 s (Haiku) and 40 s against 233 s (Opus).
  - `## Cleanup needed` contains `estimated by reading`, and `--check` passes with it.
- Ticket's Acceptance: `npm run build && node --test .../story_6_read_the_phase_4_report.test.mjs .../goal_and_the_bar.test.mjs` gave `# tests 19`, `# pass 19`, `# fail 0`.
- Afterwards:
  - The stepper checkout is still at `0238d32` and its `git status --porcelain` is empty.
  - There is no `out/stepper-installed.json`.
  - No app, judge, stepper or browser process is left running.
- Secret scan of `trial/results-phase4/`, `trial/REPORT-phase4.md` and `README.md`, just before the commit:
  - 0 files named `.oauth_token`, `.credentials.json`, `.session_ingress_token`, `*.pem`, `.env*` or `.npmrc`.
  - 0 files matching `sk-ant-`, `gh[pousr]_…`, `AKIA…` or a private-key header.
  - No symlinks and no empty folders.
  - A byte-exact scan for the sign-in token was not run, because the token file is not to be read.

**Decisions**

- Findings in the report. Each is cited to its log or file, and none led to a change of the harness, the tests or the targets.
  1. inventory "adjust stock" fails in all four cells with `400 !== 200` at `04-inventory.test.mjs:28`.
     - The test, and the archive workflow's HTTP step, send `delta`, which `targets/inventory/spec.json` also uses. `requests.md` never names the field.
     - All four cells chose `amount`. So does `UI-CONTRACT.md`'s counter example ("`adjust` with the input `amount` gives `Adjust amount`"), which both arms read. I report it as a possible nudge, not a proven cause.
     - The archive workflow fails on the same field in three of the four cells. Each passes steps 1 to 10 and gets a 400 instead of a 409 at step 11.
     - seeded-haiku fails earlier, at step 8 (`'archived' is False`): its `archive` never saves the row.
  2. plain-haiku-contacts gets 0/5 because its `/` → `/ui/` and non-strict `app.get("/ui")` → `/ui/` form a redirect loop. That is the app's bug. The harness's liveness `fetch` of `/` is what turned it into 0/5.
  3. Also found and reported:
     - plain-haiku `DELETE` answers 200, not 204, in 4 targets. The Phase 4 `requests.md` files never say 204; the first trial's `trial/tasks/*.md` all did.
     - plain-haiku books, contacts and blog workflows fail on `Execution context was destroyed`. Those apps navigate with `window.location.assign`, and the contract does not require in-page navigation. Traced to `UI-CONTRACT.md` as much as to the agent.
     - plain-opus "dark" screenshots render light. panel-frame-ui ships only light tokens, and the generator adds its own `runtime/theme.css`. The contract does not tell the agent this. Traced to the contract.
     - Plain Haiku builds no page from panel-frame-ui's components, but "fits the stack" passes books and contacts anyway.
     - The seeded custom-file prompt does not show `hooks.ts`. Both models therefore guessed the `Change` shape, and Haiku guessed wrong in todo and inventory.
- The out-of-coverage table labels both seeded cells "declared, not working" (the driver's rule). The prose separates them, quoting the specs and custom files from `artifacts/`:
  - Opus implemented the rule and fails only on the field name.
  - Haiku's `archive` does not persist and its hook could never fire.
- The cleanup line counts come from reading the server routers, the custom files, the web line counts and three or four screenshots per arm, not from diffing. Plain apps are counted against `HOUSE-STACK.md` (pages on panel-frame-ui). Seeded apps count only the spec and the custom file a reviewer reads.

**Shortcuts taken**

- I did not read every plain app line by line. The cleanup estimates for plain Opus ("about 30 each") rest on its server routers, the screenshots and grep counts. A real review would likely find more.
- The stepper's detailed per-step logs (`out/stepper-run/`) are overwritten by each judge run, so only the last cell per target is still there. Workflow failures are cited from each cell's `judge/logs/stepper.log` summary and `runs/<cell>.json`.

**For later tickets** (the fix round after this run; not done here, by the ticket's Not in this ticket)

- `targets/inventory/requests.md` (or the test and workflow) should name the adjustment field, and every `requests.md` should name `DELETE`'s 204, or the tests should accept what the request allows.
- `trial/acceptance/harness.mjs`'s start check should not depend on `/` answering without a loop. For example, accept any HTTP answer, or do not follow redirects.
- `UI-CONTRACT.md` should:
  - say navigation after a create, edit or delete is in-page, with no full reload, or the page objects should survive a reload;
  - say that panel-frame-ui ships no dark token values;
  - not use `amount` as its counter example.
- `trial/phase4/run-seeded.mjs` should show the model `hooks.ts` (`Change`, `HookContext`) with the stub.
- "Fits the stack" could check that pages import panel-frame-ui's components.

**Review fixes** (round 2, start commit `61a34a4`, the plan repair)

- Floor guard, round 1: the findings (config, empty-catch, suppress) are all inside `trial/results-phase4/artifacts/`, the agents' apps kept verbatim as evidence. I did not change them. The user allowed exactly those categories there on 2026-12-01 at 16:56 UTC, and the plan repair (`61a34a4`) added the ticket's `Floor: allow config, empty-catch, suppress` line. Nothing in `artifacts/` or anywhere else was edited this round; only this Status line and this note changed.
- Proof, run fresh this round:
  - `python3 scripts/floor-guard.py trial-all-targets 06 f41c911d806cc9fda46acf73c64420e11349b4d8 61a34a4` printed `floor guard: clean`, exit 0.
  - `node trial/phase4/driver.mjs --status` printed `phase4: 20 of 20 cells have a result`, exit 0.
  - `node trial/phase4/report.mjs --check` printed `report: 20 cells, every metric filled`, exit 0.
  - `npm run accept:ui --silent` printed `accept:ui: 6 workflows passed, 0 failed, 68 screenshots`, exit 0.
  - `npm run accept:backend --silent` printed `27 passed, 0 failed`, exit 0.
  - `npm run build --silent && node --test "dist/**/*.test.js"` printed `# tests 402`, `# pass 402`, `# fail 0`, exit 0.
- No driver run, no arm and no model call this round. The stepper checkout is still at `0238d32` with a clean `git status`, and there is no `out/stepper-installed.json`.

## Review findings (round 1, floor guard)

floor guard: the diff weakens the bar instead of meeting it
suppress: trial/results-phase4/artifacts/plain-haiku-blog/src/web/api.ts: // eslint-disable-next-line react-hooks/exhaustive-deps
empty-catch: trial/results-phase4/artifacts/plain-haiku-books/src/web/index.html: } catch (e) {}
empty-catch: trial/results-phase4/artifacts/plain-haiku-contacts/src/web/index.html: } catch (e) {}
empty-catch: trial/results-phase4/artifacts/plain-haiku-inventory/src/web/index.html: } catch (e) {}
config: trial/results-phase4/artifacts/plain-haiku-blog/tsconfig.json
config: trial/results-phase4/artifacts/plain-haiku-blog/tsconfig.web.json
config: trial/results-phase4/artifacts/plain-haiku-books/tsconfig.json
config: trial/results-phase4/artifacts/plain-haiku-books/tsconfig.web.json
config: trial/results-phase4/artifacts/plain-haiku-contacts/tsconfig.json
config: trial/results-phase4/artifacts/plain-haiku-contacts/tsconfig.web.json
config: trial/results-phase4/artifacts/plain-haiku-inventory/tsconfig.json
config: trial/results-phase4/artifacts/plain-haiku-inventory/tsconfig.web.json
config: trial/results-phase4/artifacts/plain-haiku-todo/tsconfig.json
config: trial/results-phase4/artifacts/plain-haiku-todo/tsconfig.web.json
config: trial/results-phase4/artifacts/plain-opus-blog/tsconfig.json
config: trial/results-phase4/artifacts/plain-opus-blog/tsconfig.web.json
config: trial/results-phase4/artifacts/plain-opus-books/tsconfig.json
config: trial/results-phase4/artifacts/plain-opus-books/tsconfig.web.json
config: trial/results-phase4/artifacts/plain-opus-contacts/tsconfig.json
config: trial/results-phase4/artifacts/plain-opus-contacts/tsconfig.web.json
config: trial/results-phase4/artifacts/plain-opus-inventory/tsconfig.json
config: trial/results-phase4/artifacts/plain-opus-inventory/tsconfig.web.json
config: trial/results-phase4/artifacts/plain-opus-todo/tsconfig.json
config: trial/results-phase4/artifacts/plain-opus-todo/tsconfig.web.json
config: config: trial/results-phase4/artifacts/plain-haiku-blog/package.json
config: config: trial/results-phase4/artifacts/plain-haiku-books/package.json
config: config: trial/results-phase4/artifacts/plain-haiku-contacts/package.json
config: config: trial/results-phase4/artifacts/plain-haiku-inventory/package.json
config: config: trial/results-phase4/artifacts/plain-haiku-todo/package.json
config: config: trial/results-phase4/artifacts/plain-opus-blog/package.json
config: config: trial/results-phase4/artifacts/plain-opus-books/package.json
config: config: trial/results-phase4/artifacts/plain-opus-contacts/package.json
config: config: trial/results-phase4/artifacts/plain-opus-inventory/package.json
config: config: trial/results-phase4/artifacts/plain-opus-todo/package.json
if a finding is intended, the ticket needs a line like: Floor: allow <category>
