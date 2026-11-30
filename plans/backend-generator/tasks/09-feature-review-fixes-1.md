# Fix the findings of the feature review, round 1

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
> - tickets met: 01, 02, 06, 07, 08
> 1. blocker /home/claude/seeded-codegen/src/backend/render-tests.ts (ticket 06): the generated tests share one database and never delete their rows. Each test calls `make<Name>()` again, and `sampleValue` takes unique values from a small, wrapping range: `n % 2 === 0` for a unique boolean, and `lo + ((start-lo+n) % (hi-lo+1))` for a unique integer with min/max. So any valid spec with a unique boolean, or a unique integer whose range is smaller than the number of rows the tests create, gets a 409 inside `post()`. The CLI then exits 3 with `GATE FAILED (generated tests)`. Reproduced with two specs that pass `validateApiSpec`: `Slot{label, rank: integer unique min 1 max 3}` fails at "a duplicate rank is 409" (v2 prints ok); `Flag{label, primary: boolean unique}` fails "the list contains the created row" and "a duplicate primary is 409" (v2 prints ok). This breaks Story 3. Fix: give each generated test a clean database (e.g. a beforeEach that deletes every table's rows, children first), or build unique sample values from what is already in the table. Add a render-tests.test.ts case plus one CLI or app run for a unique boolean and a unique integer with min 1, max 3.
> 2. minor /home/claude/seeded-codegen/src/backend/render-tests.ts (ticket 06): the duplicate-unique test only covers POST. Story 4 also promises 409 on PUT and PATCH, and that a row may keep its own value. Consider duplicate tests for update and replace, plus a test where a row keeps its own value.
>
> REVIEW: FAIL

## Answer
