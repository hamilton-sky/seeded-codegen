# Write the adapter manifest: spec concept to zod, drizzle, Express and panel-frame-ui pieces

Type: task
Status: open
Blocked by: —
Test first: no
Level: 1
Builder: docs
Acceptance: npm run build --silent && node --test plans/backend-generator/acceptance/story_1_read_the_adapter_manifest.test.mjs
Touches: docs/adapter-manifest.md, docs/WHAT-WE-ARE-BUILDING.md

Phase 0 of `docs/PLAN-house-stack.md`. Write the new file `docs/adapter-manifest.md`: the agreed map the
backend adapters (tickets that render zod, drizzle and Express code) and the later web adapter are written
against.

One table, one row per spec concept from `src/http/spec.ts` (resource, path, each field type, `optional`,
`default`, `unique`, `min`/`max`, `format: "email"`, `immutable`, ref `field`, `onDelete: restrict`,
`onDelete: cascade`, `nestedList`, each of the six operations, `filters`, `sort` + `caseInsensitive`,
`paginate`, counters + `floor`/`ceiling`), with the columns `zod`, `drizzle`, `Express` and
`panel-frame-ui (Phase 2)`. Take the pieces from spec.md § Design and § Decisions (for example `unique` →
drizzle `.unique()` + 23505 → 409; `integer` → `z.number().int()` + `integer()`; `number` →
`doublePrecision()`; `restrict` → `.references(..., { onDelete: "restrict" })` + 23001 → 409; ids → `text`
primary key with `randomUUID()`), and the panel-frame-ui column from the component table in
`docs/PLAN-house-stack.md` ("Spec concept | Component"); write "—" where a concept has no piece in a layer.

Below the table: the pinned versions (spec.md § Interfaces), the Postgres error code → HTTP status mapping
(23505 → 409, 23001 → 409, 23503 → 400, 23514 → 400) with one line on why 23503 is 400, the generated app's
file layout (spec.md § Design), and a short "Not yet" list (spec v3 `ui`, `scope`, `enum`, `audit`). Add one
link to it from `docs/WHAT-WE-ARE-BUILDING.md` (under "Build order", next to the Phase 0 row).

## Not in this ticket

- Links from `README.md` — ticket 07 adds them with the new CLI's docs.
- Any code — the generator tickets implement what the manifest says.

## Done when

- `docs/adapter-manifest.md` (new) has a table whose header names zod, drizzle, Express and panel-frame-ui.
- Every concept listed above has a row; `nestedList`, `caseInsensitive`, `paginate`, `immutable` and `ceiling` all appear.
- The 23001 and 23503 mapping and the pinned drizzle-orm version are stated.
- `docs/WHAT-WE-ARE-BUILDING.md` links to `adapter-manifest.md`.

```check
# The conductor runs this block before review.
$ node -e 'const t=require("fs").readFileSync("docs/adapter-manifest.md","utf8");const miss=["nestedList","caseInsensitive","paginate","immutable","ceiling","floor","cascade","restrict","unique","email","23001","23503","23505","0.45.4","panel-frame-ui"].filter(w=>!t.includes(w));if(miss.length){console.log("missing: "+miss.join(", "));process.exit(1)}console.log("manifest ok")'
prints manifest ok
$ grep -E "^\|.*zod.*drizzle.*Express.*panel-frame-ui" docs/adapter-manifest.md
exit 0
$ grep -n "adapter-manifest.md" docs/WHAT-WE-ARE-BUILDING.md
exit 0
```

## Reference

- spec.md § Story 1, § Design, § Decisions, § Interfaces
- `docs/PLAN-house-stack.md` (read-only): the library table and the "Spec concept | Component" table
- `src/http/spec.ts` (read-only): every concept and its comment
## Answer

**Built**
- `docs/adapter-manifest.md` (new, unchanged in this round): the map table (`Spec concept | zod | drizzle | Express | panel-frame-ui (Phase 2)`), one row per concept, plus rows for the generated `id` and `createdAt`; then pinned versions, the Postgres code → HTTP status table with the line on why 23503 is 400, the generated app's file layout (copied from spec.md § Design), and a "Not yet" list (`ui`, `scope`, `enum`, `audit`).
- `docs/WHAT-WE-ARE-BUILDING.md` (unchanged in this round): one link `[adapter-manifest.md](adapter-manifest.md)` in the Phase 0 row of "Build order".
- This round changed only this ticket's Status line and Answer (see Review fixes).

**Proof** (all re-run in this round)
- Table header names zod, drizzle, Express, panel-frame-ui: `grep -E "^\|.*zod.*drizzle.*Express.*panel-frame-ui" docs/adapter-manifest.md` printed `| Spec concept | zod | drizzle | Express | panel-frame-ui (Phase 2) |`, exit 0.
- Every concept has a row; nestedList, caseInsensitive, paginate, immutable, ceiling appear: the check block's `node -e` printed `manifest ok`, exit 0. Acceptance story 1 test 1 ("one table row per spec concept") passed.
- 23001 / 23503 mapping and drizzle-orm 0.45.4 stated: same `manifest ok`; acceptance tests 3 (pinned versions) and 4 (error mapping) passed.
- WHAT-WE-ARE-BUILDING links it: `grep -n "adapter-manifest.md" docs/WHAT-WE-ARE-BUILDING.md` → line 79, exit 0.
- Acceptance story 1 (`npm run build --silent && node --test plans/backend-generator/acceptance/story_1_read_the_adapter_manifest.test.mjs`): pass 4, fail 1. Test 5 fails only on `README.md should link to docs/adapter-manifest.md`; README links are ticket 07's (this ticket's Not in this ticket).
- Floor guard against the plan as written (`python3 scripts/floor-guard.py backend-generator 01 e5b1fe5 5fe1f93`): no finding for this ticket; the one finding left is `02-targets-folder.md`, which comes from ticket 02's own commits already in history, not from this ticket. With plan = e5b1fe5 (the ticket as the earlier attempt left it, blank line included) the guard flags this ticket, because removing that blank line is itself a change against that copy; the plan commit is the reference, so this is the intended state.

**Decisions**
- panel-frame-ui column uses only components named in `docs/PLAN-house-stack.md` (component table, the library table's `TextField`, and "forms show zod errors" for min/max/email); everything else is "—" rather than an invented UI choice.
- `immutable` is described by behaviour (in the create schema only; sent to PUT/PATCH is 400) without fixing the zod mechanism; ticket 03 picks it.
- Default list order written as `createdAt`, then `id` (spec edge case: tie broken by `id`).
- min/max get a drizzle `check()` as a backstop, which is what makes 23514 → 400 reachable (spec § Edge cases).

**Shortcuts taken**: none.

**Review fixes**
- Floor guard "ticket-edit: text outside the Status line and the Answer was changed": the earlier Answer was appended with a blank line before `## Answer`. The guard keeps every line up to `## Answer`, so that new blank line counted as an edit above the Answer (checked by comparing the guard's `frozen()` text at 5fe1f93 and f6c8e5a: the only difference was one trailing empty line). Fixed by starting `## Answer` directly after the last Reference line, with no added blank line. No other text above the Answer differs from the plan.

**For later tickets**
- 03/05: the manifest is the agreed map; if an emitter has to differ (e.g. the exact zod for immutable or the blank-string rule), update the manifest row in the same ticket only if its Touches allows, otherwise say so in the Answer.
- 07: acceptance story 1 test 5 waits for the README link to `docs/adapter-manifest.md`.

## Review findings (round 1, floor guard)

floor guard: the diff weakens the bar instead of meeting it
ticket-edit: plans/backend-generator/tasks/01-adapter-manifest.md: text outside the Status line and the Answer was changed
if a finding is intended, the ticket needs a line like: Floor: allow <category>

## Review findings (round 1, floor guard)

floor guard: the diff weakens the bar instead of meeting it
ticket-edit: plans/backend-generator/tasks/01-adapter-manifest.md: text outside the Status line and the Answer was changed
if a finding is intended, the ticket needs a line like: Floor: allow <category>
