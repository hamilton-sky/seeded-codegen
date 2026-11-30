# Fix the findings of the feature review, round 2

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
> - tickets met: 01, 02, 06, 07, 08 | NOT MET: 09: "Every blocker and major finding below is fixed, or the Answer says why it stays." The round-1 blocker (a valid spec with a unique boolean fails the CLI's generated-tests gate) is only partly fixed.
>
> 1. blocker /home/claude/seeded-codegen/src/backend/render-tests.ts (tickets 06, 09): A parent resource's unique field can still run out of values inside a single test. Every `input<Child>()` call creates a new parent through `make<Parent>()`, and `next()` counts per resource, so a child test that calls input/make three times creates three parents. The "a duplicate <f> in PUT is 409" test does make, make, input, so a parent with a unique boolean gets n%2===0 for n=3, equal to n=1; post() gets 409 and the gate fails. `holdsTwo` only looks at the resource's own unique fields, never its ancestors'; a parent with a one-value unique integer (min == max) fails every child test that creates two parents (POST duplicate, restrict, cascade, nestedList). Repro spec that passes validation: Team{name, main: boolean unique; ops create,list,get,delete} and Member{email: string unique; ref Team teamId cascade nestedList; ops create,list,get,update,replace,delete}: `node dist/backend/build.js` prints `GATE FAILED (generated tests): not ok 22 - Member: a duplicate email in PUT is 409`, exit 3. Fix: have child tests reuse one parent (optional parent id argument to input<Child>()/make<Child>(), or create the parent once per test), or extend holdsTwo/twoRows to count parents a test creates against what each ancestor's unique fields can hold and skip tests that cannot fit. Add a render-tests.test.ts case and one CLI run for a parent with a unique boolean whose child declares update and replace with a unique field.
>
> 2. minor /home/claude/seeded-codegen/src/backend/render-tests.ts (ticket 09): the "a duplicate <f> in PUT is 409" test builds `b` from a third input<T>() call; with two or more small-range unique fields, b's other unique values can clash with row, so the 409 may come from a different field. Build b from other's values, or set only field f to row's value and keep every other unique field from other.
>
> REVIEW: FAIL

## Answer
