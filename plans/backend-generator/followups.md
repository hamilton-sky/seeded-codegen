# Follow-ups: backend-generator

What the run left for later: minor findings of passing reviews, the findings a level 2 ticket passed with after 2 review rounds, and Done when checks this host could not pass. Each is a candidate for a cleanup ticket.

## 03-zod-and-drizzle-emitters (left for later)

- 1. minor /home/claude/seeded-codegen/src/backend/render-zod.ts: the int32 clamp can produce a range nothing can satisfy. For an integer field with spec `min: 3000000000`, `max` is clamped to 2147483647, so the schema refuses every value with no error at generation time. Fix: in checkNames (or validation), refuse an integer field whose min/max lies outside int32. (single review)
- 2. minor /home/claude/seeded-codegen/src/backend/render-drizzle.ts: check constraint names (`<table>_<column>_min`/`_max`) have no length limit. Postgres cuts identifiers to 63 bytes, so two long names could cut to the same name and the migration would fail. Fix: refuse names over 63 bytes in checkNames, or shorten them. (single review)
- 3. minor /home/claude/seeded-codegen/src/backend/render-zod.ts: string fields have no length bound. Ticket 05's body-size limit is the only cap. Note it for followups and ticket 05. (single review)

## 04-cli-and-app-scaffold (left for later)

- 1. minor src/backend/render.ts: the app's test script is `node --test "test/**/*.test.ts"`, and the build gate uses the same glob. The ticket and spec.md § Interfaces both say `node --test test/`. I confirmed on Node v22.23.5 that `node --test test/` fails with "Cannot find module .../test", so the deviation is justified. But spec.md § Interfaces still states the old command. Update spec.md, or record the change as a decision, so ticket 06/07 do not reintroduce `test/`. (single review)
- 2. minor src/backend/build.ts: rendered files are written over whatever is in outDir without any check. Pointing it at an existing project silently replaces that project's package.json and tsconfig.json. Stale generated files from an earlier spec stay in src/ and are still type-checked. This matches src/http/build.ts and the ticket. Better: refuse an outDir whose package.json name is not `generated-backend`, and remove stale generated files. (single review)

## 05-express-routers (left for later)

- 1. minor /home/claude/seeded-codegen/backend-runtime/http.ts (dbStatus): every Postgres class 22 code now becomes a 400 that is never logged. Problem: if the generator itself emits a bad cast or an overflow (22P02 or 22003, for example in the counter's `::integer`), the caller gets a 400 and the operator sees nothing. Fix: keep the class-wide 400 but log the code (without params) at debug level, or list only the codes a caller can actually cause. (single review)
- 2. minor /home/claude/seeded-codegen/src/backend/render-zod.ts: the new 800-character cap on unique strings is a contract change that v2 does not have, though the database could not store a longer value anyway. Because `.max` runs before the blank check, a unique required field of 900 spaces gets "must be at most 800 characters", not v2's "must not be blank". Fix: move `.max` after the blank refine, and record the cap in spec.md § Decisions. (single review)
- 3. minor /home/claude/seeded-codegen/backend-runtime/list.ts (carried from round 3): a number filter written `-0` or `1e3` never matches. This is deliberate; confirm it matches v2. (single review)

## feature review (left for later)

- 1. minor /home/claude/seeded-codegen/src/backend/render-tests.ts (ticket 11): refTests' cascade test makes one new parent for every other restrict ref to the same parent (`restrictToSame.map(... make${P}() ...)`). `twoParents` only proves the parent can hold two rows, but with two or more such refs the test makes three or more parents. Repro: an Account with a unique boolean, and a Transfer with fromId cascade, toId restrict and viaId restrict (scratchpad specs/three.json): CLI prints `GATE FAILED (generated tests)` on `not ok 26 - Transfer: deleting an Account deletes its transfers (cascade)` and exits 3. v2 also fails this spec, so not a regression. Fix: make one second parent and point every other restrict ref at it. (feature review)
- 2. minor /home/claude/seeded-codegen/docs/adapter-manifest.md and plans/backend-generator/spec.md (ticket 11): both still say a restrict delete is 409 only through Postgres 23001. The router now checks restrict children itself before it deletes, and 23001 is the fallback. Add that line to the manifest's `onDelete: restrict` row and to spec.md's Decisions. (feature review)
