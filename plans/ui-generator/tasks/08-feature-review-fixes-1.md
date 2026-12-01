# Fix the findings of the feature review, round 1

Type: task
Status: open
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
