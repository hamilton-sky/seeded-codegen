# Fix the findings of the feature review, round 3

Type: task
Status: open
Blocked by: —
Test first: no
Level: 2
Check: none the feature review that follows checks these fixes

The review of the whole feature (from commit e5b1fe58edc532f76b60adde7fc7fa50d05f5cf0) failed. Fix each finding below that is a blocker or a major, in the files it names. A minor is optional. If a finding is wrong, say why in the Answer instead.

## Not in this ticket

- Anything the findings do not name.

## Done when

- Every blocker and major finding below is fixed, or the Answer says why it stays.
- commands.md's Test command passes.

## Findings

> FEATURE
> - tickets met: 01, 02, 06, 07, 08, 09 | NOT MET: 10: "Every blocker and major finding below is fixed, or the Answer says why it stays." The round-2 blocker is fixed, but the fix introduced a new way for a valid spec to fail the CLI's generated-tests gate (finding 1).
>
> 1. blocker /home/claude/seeded-codegen/src/backend/render-tests.ts (tickets 06, 10): `helpers()` now fills every ref field with `shared<Parent>()`, one row per parent resource per test. When a child has two refs to the same parent, one cascade and one restrict (e.g. Transfer{fromId -> Account cascade, toId -> Account restrict}), both refs point at the same Account. The restrict test deletes that Account; Postgres cascades through fromId and removes the Transfer, so DELETE returns 204 where the test expects 409. Repro spec that passes validation: Account{name; create,list,get,delete} and Transfer{note; refs fromId cascade, toId restrict; create,list,get,delete} (scratchpad specs/mixed.json). v2's CLI prints `ok: 2 resources`; the new CLI prints `GATE FAILED (generated tests)` with `not ok 24 - Transfer: deleting an Account that still has a Transfer (restrict) is 409`, exit 3. Before ticket 10 this case passed. Fix: key the shared parent per ref field, not per parent resource (e.g. shared<Parent>(field) keyed "Transfer.toId"), or give the ref under test its own parent in refTests. Add a render-tests.test.ts case and one CLI run for this spec. Open question for the fix ticket: the generated app differs from v2 here. v2 runs restrict checks before cascades and answers 409; the app answers 204 and deletes the child. Story 4 says deleting a parent that still has restrict children is 409. Options: (a) keep Postgres's behaviour and note the difference in spec.md Decisions and docs/adapter-manifest.md; (b) have the router check for restrict children before it deletes (render-express.ts) to match v2 and Story 4; then the generated test should keep one shared parent for this case so it proves the 409.
>
> REVIEW: FAIL

## Answer
