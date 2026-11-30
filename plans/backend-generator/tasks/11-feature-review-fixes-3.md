# Fix the findings of the feature review, round 3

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
> - tickets met: 01, 02, 06, 07, 08, 09 | NOT MET: 10: "Every blocker and major finding below is fixed, or the Answer says why it stays." The round-2 blocker is fixed, but the fix introduced a new way for a valid spec to fail the CLI's generated-tests gate (finding 1).
>
> 1. blocker /home/claude/seeded-codegen/src/backend/render-tests.ts (tickets 06, 10): `helpers()` now fills every ref field with `shared<Parent>()`, one row per parent resource per test. When a child has two refs to the same parent, one cascade and one restrict (e.g. Transfer{fromId -> Account cascade, toId -> Account restrict}), both refs point at the same Account. The restrict test deletes that Account; Postgres cascades through fromId and removes the Transfer, so DELETE returns 204 where the test expects 409. Repro spec that passes validation: Account{name; create,list,get,delete} and Transfer{note; refs fromId cascade, toId restrict; create,list,get,delete} (scratchpad specs/mixed.json). v2's CLI prints `ok: 2 resources`; the new CLI prints `GATE FAILED (generated tests)` with `not ok 24 - Transfer: deleting an Account that still has a Transfer (restrict) is 409`, exit 3. Before ticket 10 this case passed. Fix: key the shared parent per ref field, not per parent resource (e.g. shared<Parent>(field) keyed "Transfer.toId"), or give the ref under test its own parent in refTests. Add a render-tests.test.ts case and one CLI run for this spec. Open question for the fix ticket: the generated app differs from v2 here. v2 runs restrict checks before cascades and answers 409; the app answers 204 and deletes the child. Story 4 says deleting a parent that still has restrict children is 409. Options: (a) keep Postgres's behaviour and note the difference in spec.md Decisions and docs/adapter-manifest.md; (b) have the router check for restrict children before it deletes (render-express.ts) to match v2 and Story 4; then the generated test should keep one shared parent for this case so it proves the 409.
>
> REVIEW: FAIL

## Answer

Start commit: a63c70b76e3996b05c9d2b92afcb8bc32db08a93.

**Built**

- `src/backend/render-express.ts`: a resource's DELETE handler now checks each restrict child first (one `select ... where <child>.<ref> = :id limit 1` per restrict ref) and throws `HttpError(409, "the row still has <child path>; delete them first")` (the same message the 23001 mapping gives) before it deletes. This is option (b) of the finding, and it is what v2 does ("Restrict checks run before any cascade deletes", `src/http/generate.ts`).
- `src/backend/render-tests.ts`: the restrict test keeps the one shared parent, so for Transfer{fromId cascade, toId restrict} it proves the router's 409. The cascade test gives every other restrict ref to the same parent resource a second parent (`b.toId = (await makeAccount()).id;`), because a child whose restrict ref names the deleted parent must now get 409, not 204. When the parent cannot hold two rows (a unique field with one value), no such child can ever be cascaded, so that cascade test is left out.
- `src/backend/render-express.test.ts`: one test (Account/Transfer): the guard on `toId` is in the DELETE handler before `db.delete(`, `fromId` is not checked, HttpError is imported, blog's Author checks Post, Transfer (no restrict children) gets no check.
- `src/backend/render-tests.test.ts`: two tests: Account/Transfer (both refs use `sharedAccount()`, the restrict test deletes the shared parent and expects 409, the cascade test sets `b.toId = (await makeAccount()).id;` and expects 204); Vault{rank 1..1}/Move (no cascade test, restrict test still there).

**Proof**

- Finding 1 (blocker): the reviewer's own spec, `node dist/backend/build.js <scratchpad>/specs/mixed.json rev-app`: `ok: 2 resources, strict tsc clean, generated tests passed`, exit 0 (was `GATE FAILED (generated tests)`, exit 3). `npm test` in the app: `# tests 24`, `# pass 24`, `# fail 0`, including `ok 24 - Transfer: deleting an Account that still has a Transfer (restrict) is 409` and `ok 22 - Transfer: deleting an Account deletes its transfers (cascade)`. Causality: deleting the guard line from the app's `src/server/account-router.ts` gave `not ok 24 - Transfer: deleting an Account that still has a Transfer (restrict) is 409`, `# fail 1`; restoring it gave `# pass 24`, `# fail 0`.
- One-value parent: Vault{rank integer unique 1..1}/Move{fromId cascade nestedList, toId restrict}: CLI printed `ok: 2 resources, strict tsc clean, generated tests passed`.
- Unit tests: `npm run build --silent && node --test dist/backend/render-express.test.js dist/backend/render-tests.test.js dist/backend/render.test.js`: `# tests 54`, `# pass 54`, `# fail 0`.
- No regression: `npm run accept:backend` printed `27 passed, 0 failed`, exit 0; commands.md's Acceptance command: `# tests 74`, `# pass 74`, `# fail 0`. `grep -n -E "eslint-disable|@ts-ignore|@ts-expect-error|\.only\(" src/backend/render-express.ts src/backend/render-tests.ts` printed nothing (exit 1).
- commands.md's Test command: left to the conductor's gate.

**Decisions**

- Chose (b) over (a): the destination is "the same HTTP behaviour as v2", Story 4 and spec.md's error table say deleting a parent with restrict children is 409, and v2 answers 409 here. (a) would have meant changing spec.md Decisions, which a builder may not edit, to record a behaviour the spec rules out. With (b), docs/adapter-manifest.md's "23001 → 409 on deleting the parent" row still holds (the FK stays as the backstop), so it needs no change.
- The guard checks every restrict child, as v2 does, not only those that also have a cascade path. That way the 409 never depends on the order Postgres fires its triggers in, and the rule is simpler to read, at the cost of one unindexed `limit 1` select per restrict ref per DELETE.

**Shortcuts taken**

- The check and the delete are two statements, not one transaction. A restrict child inserted between them is still refused by the `ON DELETE RESTRICT` FK (23001 → 409). Only a child inserted in that gap that also cascades from the same parent would slip through as 204. Wrapping the handler in `db.transaction` closes that gap if it ever matters.
- The ref columns have no index, so each guard scans the child table. That is fine for the in-memory sample apps. An index per ref column (in render-drizzle) is the fix once tables grow.

**For later tickets**

- A generated DELETE now answers 409 whenever any direct restrict child names the row, even if the same child would also be removed by a cascade. A generated test that wants a cascade to succeed must point the child's other restrict refs at a different parent row.
