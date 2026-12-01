# Fix the findings of the feature review, round 1

Type: task
Status: resolved
Blocked by: —
Test first: no
Level: 2
Check: none the feature review that follows checks these fixes

The review of the whole feature (from commit b84f3c85386ad1cb82621d216475d834aa85b22d) failed. Fix each finding below that is a blocker or a major, in the files it names. A minor is optional. If a finding is wrong, say why in the Answer instead.

## Not in this ticket

- Anything the findings do not name.

## Done when

- Every blocker and major finding below is fixed, or the Answer says why it stays.
- commands.md's Test command passes.

## Findings

> FEATURE
> - tickets met: 02, 07 | NOT MET: 05: "A reader can map every bullet of each requests.md to a step". The inventory clause "An adjustment that isn't a whole number is bad input" has no step.
> 1. blocker targets/inventory/workflows/inventory_stock.json (ticket 05): No step checks that a non-whole stock adjustment is refused. The workflow tests up, down, the floor (409) and adjusting to exactly 0, then stops. The map.md note says this was left out because the request names no endpoint. The UI does have the counter, though. The real block is that `inventory_counter` in src/web/stepper-site/resource_actions.py (lines 522-526, ticket 04) fails the step itself for any amount that is not a whole number, so the workflow cannot reach the app either way. This is an open question for the plan owner. Options: (a) let `inventory_counter` pass a non-whole `amount` through when `expect_error` is set. Then add `inventory_counter` with amount 1.5 and `expect_error: true`, followed by `http_request` GET /items/{{bolt_id}} and `http_assert_json` that the quantity is unchanged. (b) Document the counter's HTTP route in spec.md § Interfaces so the workflow can POST a non-whole delta with `http_request` and check for 400. (c) The product owner accepts the gap and records it in decisions.md.
> 2. major trial/stepper.mjs and trial/accept-ui.mjs (whole feature; logged as a major finding in followups.md under 06 and not fixed): Running the acceptance suite, which runs the whole of `npm run accept:ui`, left 84 PNGs in the user's stepper checkout at /home/claude/playwright-stepper-framework/stepper/sites/shared/artifacts/screenshots/. Every file has today's run timestamps (02:42-02:45). The stepper's .gitignore covers that folder, so the `git status` acceptance check passes anyway. Spec Story 5 says accept:ui "removes everything it installed", and spec § Risks says it "removes exactly what it wrote". Fix in runWorkflows: when the run created stepper/sites/shared/artifacts, move it into out/ and remove it. If that folder already exists, refuse to start. Add a test that checks the folder is absent after a run.
> 3. minor src/web/render.ts (ticket 07): The nav now lists only resources that have a list page. That is what the acceptance test needs (`nav-secrets` count 0). The side effect is that a resource with `create` but no `list` loses its only link, and its /ui/<p>/new page can only be reached by typing the URL. Open question: should such a resource get a "New <x>" entry somewhere else (nav or home page), or is that accepted? If accepted, record it in decisions.md.
> 4. minor src/web/render.test.ts (ticket 02): The test "an immutable field on the edit page is shown as text" only matches regexes against source text (`readOnly={readOnly}` absent, `readOnlyText(` present). Renaming a prop would get past it. The behaviour is otherwise only covered by the `readOnlyText` unit test. Either render the edit form's control in the generated component test, or accept the gap.
>
> REVIEW: FAIL

## Answer

Work started at commit `338c893566c5cf91aa57afc61dde397ccf3a7acd`.

**Built**

- `src/web/stepper-site/resource_actions.py` — `<app>_counter`: with `expect_error` set, `extra.amount` may be any finite number (a non-whole one is the input being checked); without it, a whole number is still required. `expect_error` is read before the amount check; docstring says so.
- `targets/inventory/workflows/inventory_stock.json` — three steps after the floor check: `inventory_counter` amount `1.5` with `expect_error: true`, then `http_request` GET `/items/{{bolt_id}}` and `http_assert_json` quantity `11` (unchanged).
- `trial/stepper.mjs` — `run` refuses (exit 2, before installing) when `stepper/sites/shared/artifacts` exists in the target; `keepArtifacts` also moves `stepper/sites/shared/artifacts` to `out/stepper-run/artifacts/shared/` and removes it, and removes `stepper/sites/shared/` when the run created it and it is empty. Header comment notes it.
- `trial/accept-ui.mjs` — `refuseIfOccupied` also refuses an existing `stepper/sites/shared/artifacts`, so a full run stops before generating anything rather than at the first target.
- `src/stepper-ext.test.ts` — two tests driving `trial/stepper.mjs run` with a scratch STEPPER_DIR, a fake app (`npm start` → node http server) and a fake STEPPER_PYTHON (node script that writes a PNG to `stepper/sites/shared/artifacts/screenshots/` and a one-step passed CI summary): after the run the folder is absent and the scratch stepper tree equals its before-state, and the PNG is under `out/stepper-run/artifacts/shared/`; an existing folder makes `run` exit 2 with nothing written.

**Proof**

- Finding 1 (blocker): `STEPPER_DIR=<git clone of the checkout> node trial/accept-ui.mjs inventory` → `inventory_stock: passed`, `accept:ui: 1 workflows passed, 0 failed, 12 screenshots`, exit 0. CI summary `out/accept-ui/inventory/stepper-run/01-inventory_stock.json`: 49 total, 49 passed, 0 failed; step 40 "UI: an adjustment that isn't a whole number is bad input" passed, step 41/42 (GET, quantity equals 11) passed. Direct check against the generated app: `POST /items/<id>/adjust {"delta":1.5}` → `{"error":"delta must be an integer"} 400`, so the UI's alert is the server's bad-input answer.
- Finding 2 (major): `node --test dist/stepper-ext.test.js` → 9 pass, 0 fail. With `git show HEAD:trial/stepper.mjs` swapped in, tests 8 and 9 fail (`not ok 8`, `not ok 9`), the rest pass; restored. The end-to-end inventory run above left `stepper/sites/` of the clone with no `shared/` and `git status --porcelain --ignored` showing only `!! stepper/reports/` (plus bytecode); screenshots landed in `out/stepper-run/artifacts/shared/screenshots/`.
- Touched tests: `node --test dist/stepper-ext.test.js dist/web/stepper-site.test.js` → 51 pass, 0 fail; `python3 -m py_compile src/web/stepper-site/resource_actions.py` ok.
- commands.md's Test command passes: left to the conductor's gate.

**Decisions**

- Finding 1: option (a). (b) needs a spec edit, (c) the product owner; (a) sits in the two files the finding names and drives the check through the UI, which is what the target's other counter steps do. Only a finite float is let through, and only with `expect_error`: without it the step still fails on a non-whole amount, because the expected new value is unknown.
- Finding 2: refusal is a UsageError (exit 2), as the existing install refusal is; it is checked after the sandbox copy so it applies to whichever target is used.

**Shortcuts taken**

- none

**Review fixes**

- 1 (blocker) and 2 (major) fixed as above.
- 3 (minor, nav for a create-only resource): not done. It needs a designer/po ruling and a `decisions.md` entry, neither of which a builder may write; optional per the ticket.
- 4 (minor, source-regex test of the read-only edit field): not done; optional, and rendering the edit form in the generated component test is a larger change than the finding's own scope.

**For later tickets**

- The same class as finding 2: a real stepper run also writes `stepper/reports/<timestamp>_<workflow>/`, `allure-results/` and `summary/` into the checkout (seen in the clone after the inventory run). The real checkout already had `stepper/reports/` before this feature, and it is git-ignored, so `run` cannot tell its own from others' by folder; a later ticket could move entries newer than the run's start, or pass the stepper a reports dir if it has one.
