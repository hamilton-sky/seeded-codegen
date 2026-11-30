# Fix the findings of the feature review, round 2

Type: task
Status: resolved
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

Start commit: 1649b2b7d917523161de79a8e85739be6936a1fd.

**Built**

- `src/backend/render-tests.ts`: every resource that some other resource refers to gets a `shared<Name>()` helper in the generated `test/app.test.ts`: it makes the parent once per test and keeps it in a `parents` map that `beforeEach` clears next to `seq`. `input<Child>()` now fills each ref with `(await shared<Parent>()).id` instead of `make<Parent>()`, and the restrict, cascade and nested-list tests take `const parent = await shared<Parent>()`, so a test makes at most one row of each ancestor however often it calls `input`/`make` of a child. Minor finding 2: the "a duplicate <f> in PUT is 409" body sets every other unique field to `other`'s value before `b.<f> = row.<f>`, so the 409 can only come from `<f>`.
- `src/backend/render-tests.test.ts`: the two blog assertions that pinned `makeAuthor()` in the ref and restrict test now pin `sharedAuthor()`; one new test (Team with a unique boolean, Member with two unique strings, cascade + nestedList, update and replace) checks the shared helper, that input<Member> makes no Team, the cascade/nested-list tests use `sharedTeam()`, and the PUT duplicate body sets `b.code = other.code`.

**Proof**

- Finding 1 (blocker): the reviewer's repro spec (Team{name, main boolean unique; create,list,get,delete}, Member{email unique; ref Team teamId cascade nestedList; create,list,get,update,replace,delete}): `node dist/backend/build.js team.spec.json team-app` printed `ok: 2 resources, strict tsc clean, generated tests passed`, exit 0 (was `GATE FAILED ... not ok 22 - Member: a duplicate email in PUT is 409`, exit 3); `npm test` in the app: `# tests 27`, `# pass 27`. Causality: putting `teamId: (await makeTeam()).id` back in the app's test gave `not ok 22 - Member: a duplicate email in PUT is 409`, `# fail 1`; restoring it gave `# pass 27`, `# fail 0`.
- One-value parent: Club{rank integer unique min 1 max 1} with a restrict+nestedList child Seat{code unique, tier integer unique 1..2; update, replace} and a cascade child Pin: CLI printed `ok: 3 resources, strict tsc clean, generated tests passed`, exit 0; `npm test` 40/40.
- Finding 2 (minor): Seat's generated `a duplicate code in PUT is 409` reads `b.tier = other.tier; b.code = row.code;` before the PUT, and passes.
- Unit tests: `npm run build --silent && node --test dist/backend/render-tests.test.js dist/backend/render.test.js`: `# tests 24`, `# pass 24`, `# fail 0`.
- No regression: todos, books, contacts, inventory, blog each printed `ok: ... generated tests passed`; `npm run accept:backend` printed `27 passed, 0 failed`; commands.md's Acceptance command: `# tests 74`, `# pass 74`, `# fail 0`. `grep -n -E "eslint-disable|@ts-ignore|@ts-expect-error" src/backend/render-tests.ts` printed nothing (exit 1).
- commands.md's Test command: left to the conductor's gate.

**Decisions**

- Took the reviewer's first option (one parent per test) over counting parents against ancestors' unique ranges: it removes the problem rather than skipping tests, and needs no range arithmetic over the ref graph. The parent's own tests still call `make<Parent>()` directly, so `holdsTwo` keeps governing them.
- `shared<Name>()` is emitted only for resources that are referenced, so leaf resources get no unused helper.

**Shortcuts taken**

- A test that deletes the shared parent and then makes another child in the same test would get a stale parent; no generated test does that today (cascade and restrict end after the delete). If one is added, clear `parents` for that resource after the delete.

**For later tickets**

- Children in one generated test now share a single parent row per parent resource; a test that needs two distinct parents must call `make<Parent>()` itself.
