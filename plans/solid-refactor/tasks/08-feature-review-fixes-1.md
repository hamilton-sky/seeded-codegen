# Fix the findings of the feature review, round 1

Type: task
Status: open
Blocked by: —
Test first: no
Level: 2
Check: none the feature review that follows checks these fixes

The review of the whole feature (from commit b7dc906364b6b10b2dfbb0fd2feb9def29dece0a) failed. Fix each finding below that is a blocker or a major, in the files it names. A minor is optional. If a finding is wrong, say why in the Answer instead.

## Not in this ticket

- Anything the findings do not name.

## Done when

- Every blocker and major finding below is fixed, or the Answer says why it stays.
- commands.md's Test command passes.

## Findings

> FEATURE
> - tickets met: 01, 05, 07, 04 | NOT MET: 06: "CI is green on the pull request, both backends' legs included"
>
> 1. blocker .github/workflows/ci.yml (ticket 06): No pull request exists for `feature/solid-refactor`, and CI has never run on it. `ci.yml` only runs on `pull_request`, on a push to `main`, or by hand (`workflow_dispatch`). The bar includes "CI is green on the PR". To fix: open the PR (or start `ci.yml` by hand on this branch), wait until every job is green, including both backends' accept legs, and record the run URL.
> 2. minor src/web/render-ui.test.ts (ticket 04): the spec-count threshold went from `>= 15` to `>= 10` in the implementation commit, and a filter skips `targets/*` folders without `spec.json`. Justified (six folders have no spec.json; 10 is exact), but still a lowered bound. To fix: compare against the exact list or count of shipped spec paths.
> 3. minor src/backend/typescript-target.ts, src/web/render.ts, src/backend/python/render.ts (ticket 04): nothing in the pipeline reads `BackendTarget.webHost`; each target's render imports its own host and repeats the composition; "supports ui exactly when there is a webHost" is only checked by a test. To fix: compose once through `target.webHost`, or derive `ui` from `webHost`.
> 4. minor src/backend/target.ts, src/backend/python/render.ts (tickets 04/05): both still import `type UiOptions` from `../web/kits`; ticket 05 moved it to `src/http/ui-options.ts`. To fix: import it from `http/ui-options`.
> 5. minor src/backend/python/web-host.ts (ticket 04): `pick()` uses `o[n]!`; a package missing from the TypeScript PACKAGE is quietly left out. To fix: throw when a picked package is missing.
> 6. minor src/http/house-schema.ts, src/http/layering.test.ts (ticket 05): the code exports builders `houseSpecJsonSchema` and `hookAndActionValidator` instead of the ticket's names (to avoid an import cycle); the spec's requirement is met. To fix: record the deviation in ticket 05 or the spec's Interfaces.
> 7. minor trial/compare-generated.mjs (ticket 01): `renderV2` returns null when `validateApiSpec` throws, so a spec that makes both sides throw is skipped silently. To fix: report a throw as a difference, or count it as a case.
> 8. minor src/model/api-model.ts (ticket 01): imports `parseFormula` from `../http/business` at run time, against the spec's dependency direction. To fix: move the formula parser to src/model/ or src/shared/, or note the exception.
>
> Ran at HEAD 385b95a: Test command `# fail 0` (828 tests); compare 103 of 103 identical; all greps and the targets check print as expected; all six accept scripts exit 0; no existing test file changed since b7dc906; validator messages identical to base.
>
> REVIEW: FAIL

## Answer
