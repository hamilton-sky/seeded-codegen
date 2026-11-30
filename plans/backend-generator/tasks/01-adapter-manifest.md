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
