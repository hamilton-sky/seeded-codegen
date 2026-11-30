# Fix the findings of the feature review, round 1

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
> - tickets met: 01, 02, 06, 07, 08
> 1. blocker /home/claude/seeded-codegen/src/backend/render-tests.ts (ticket 06): the generated tests share one database and never delete their rows. Each test calls `make<Name>()` again, and `sampleValue` takes unique values from a small, wrapping range: `n % 2 === 0` for a unique boolean, and `lo + ((start-lo+n) % (hi-lo+1))` for a unique integer with min/max. So any valid spec with a unique boolean, or a unique integer whose range is smaller than the number of rows the tests create, gets a 409 inside `post()`. The CLI then exits 3 with `GATE FAILED (generated tests)`. Reproduced with two specs that pass `validateApiSpec`: `Slot{label, rank: integer unique min 1 max 3}` fails at "a duplicate rank is 409" (v2 prints ok); `Flag{label, primary: boolean unique}` fails "the list contains the created row" and "a duplicate primary is 409" (v2 prints ok). This breaks Story 3. Fix: give each generated test a clean database (e.g. a beforeEach that deletes every table's rows, children first), or build unique sample values from what is already in the table. Add a render-tests.test.ts case plus one CLI or app run for a unique boolean and a unique integer with min 1, max 3.
> 2. minor /home/claude/seeded-codegen/src/backend/render-tests.ts (ticket 06): the duplicate-unique test only covers POST. Story 4 also promises 409 on PUT and PATCH, and that a row may keep its own value. Consider duplicate tests for update and replace, plus a test where a row keeps its own value.
>
> REVIEW: FAIL

## Answer

Start commit: 7bac55da3a700b002fd3181a7d4db3fe6924e07f.

**Built**

- `src/backend/render-tests.ts`: the generated `test/app.test.ts` now has a `beforeEach` that runs one `TRUNCATE "<t1>", "<t2>", ...` over every table (one statement, so ref order and restrict do not matter) and clears the sample counter. The counter is now per resource (`next("<Name>")` in `input<Name>()`, a `Map` instead of the shared `++seq`), so two rows of one resource made in one test get consecutive `n` even when parents or children are made in between. For each unique field that is not immutable it adds (minor finding 2): `a duplicate <f> in PATCH is 409; a row may keep its own <f>` (update), `a duplicate <f> in PUT is 409` and `PUT may keep the row's own <f>` (replace). The two-row tests are left out when a unique number field of the resource holds only one value (`holdsTwo`).
- `src/backend/render-tests.test.ts`: 3 new tests (TRUNCATE/per-resource counter; Slot rank 1..3 and Flag unique boolean get the POST/PATCH/PUT duplicate and keep-own tests; a one-value unique integer gets no two-row test).

**Proof**

- Finding 1 (blocker), CLI runs on the reviewer's two cases (with update and replace added, and Flag given a restrict child `Pin` with a nested list so a parent is made twice in one test): `node dist/backend/build.js <spec> <out>` printed `ok: 1 resources, strict tsc clean, generated tests passed` for Slot (`rank` integer unique min 1 max 3; 15 generated tests pass) and `ok: 2 resources, ...` for Flag+Pin (`primary` boolean unique; 26 pass), and `ok: 1 resources` for a unique integer min 1 max 1 (11 pass). Causality: deleting the TRUNCATE line from the generated Flag app's test gave `# pass 8`, `# fail 18`; restoring it gave `# pass 26`, `# fail 0`.
- Unit tests: `npm run build --silent && node --test dist/backend/render-tests.test.js dist/backend/render.test.js`: `# tests 23`, `# pass 23`, `# fail 0`.
- No regression: the five examples each printed `ok: ... generated tests passed`; the acceptance kitchen fixture printed `ok: 5 resources` and its `npm test` gave `# tests 60`, `# pass 60` (was 54); `npm run accept:backend` printed `27 passed, 0 failed`. `grep -n -E "eslint-disable|@ts-ignore|@ts-expect-error" src/backend/render-tests.ts` printed nothing (exit 1).
- commands.md's Test command: left to the conductor's gate.

**Decisions**

- TRUNCATE of all tables in one statement through `db.$client.exec` rather than per-table `db.delete` children first: it cannot trip `ON DELETE RESTRICT` and needs no ref ordering.
- Per-resource counters reset per test, so sample values no longer depend on how many rows earlier tests or other resources made.
- Minor finding 2 taken: duplicate on PATCH and PUT, and keep-own on PATCH and PUT. Immutable fields are deleted from the PUT body (sending them is 400) and immutable unique fields get no update/replace test.

**Shortcuts taken**

- A test that needs three rows of a resource with a unique boolean (e.g. a child with two refs to the same unique-boolean parent) still hits a 409 in `make<Name>()`; such a spec can only hold two rows anyway. Worth a spec-level check only if a real target needs it.
- The two-row tests are dropped when a unique number has a single value; the POST duplicate and PUT keep-own tests still run.

**For later tickets**

- Generated test counts grow by up to three per non-immutable unique field (kitchen 54 -> 60).
