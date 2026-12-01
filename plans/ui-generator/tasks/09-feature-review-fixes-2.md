# Fix the findings of the feature review, round 2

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
> - tickets met: 02, 05, 07 (plus 08's round-1 fixes: blocker 1 and major 2 are both fixed)
> 1. major trial/stepper.mjs runWorkflows (whole feature; same class as round-1 major 2): every `npm run accept:ui` run leaves one new folder per workflow in the user's checkout at <STEPPER_DIR>/stepper/reports/<date>_<workflow>_001/ (logs, screenshots, results.json, videos/), plus one new file per workflow in stepper/reports/allure-results/. .gitignore covers stepper/reports/, so the git status acceptance check passes anyway. This breaks spec.md § Risks ("removes exactly what it wrote"). Fix: in runWorkflows, list the entries of <target>/stepper/reports/ and stepper/reports/allure-results/ before the run; in keepArtifacts (finally and the SIGINT cleanup) move every new entry to out/stepper-run/reports/; if reports/ or allure-results/ did not exist before, remove them too. Add a test to src/stepper-ext.test.ts like the shared-artifacts one: fakePython also writes stepper/reports/<x>/ and stepper/reports/allure-results/<y>.json, and the test asserts tree(target) is unchanged afterwards.
> 2. minor src/web/render.ts (ticket 07): the nav leaves out a resource that has create but no list, and decisions.md does not record whether that is accepted. Options: (a) accept and add a line to decisions.md; (b) give such resources a "New <x>" link in the nav or home page.
> 3. minor src/web/render.test.ts (ticket 02): the immutable-on-edit test only runs regexes on source text; the rendered edit form is never checked. Accept the gap or render the edit control in the generated component test.
> 4. minor targets/contacts/workflows/contacts_address_book.json (ticket 05): the workflow checks offset=1.5, limit=-1 and limit=101 but not limit=1.5 or offset=-1. Add both, each followed by http_assert_status 400.
> 5. minor trial/stepper.mjs (ticket 08): existsSync for the shared/artifacts refusal misses a dangling symlink; --sandbox refuses on a stray shared/artifacts copied in and leaves out/stepper-sandbox behind; keepArtifacts is not wrapped in try/finally around removeInstalled.
>
> REVIEW: FAIL

## Answer
