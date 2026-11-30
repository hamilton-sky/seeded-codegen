# Emit the zod schema module and the drizzle table for each resource

Type: task
Status: resolved
Blocked by: —
Test first: yes
Level: 3
Builder: backend
Touches: src/backend/names.ts, src/backend/render-zod.ts, src/backend/render-drizzle.ts, backend-runtime/columns.ts, src/backend/render-data.test.ts

The data layer of the new generator (spec.md § Design, § Decisions). Level 3: the zod schemas are the
validation every hostile request meets.

New files (all new):

- `src/backend/names.ts` (new): `kebab("BlogPost")` → `blog-post` (file names), `snake("authorId")` → `author_id`
  (column names), table const = `camel` of the resource path with dashes removed (`authors`, `posts`,
  `items`), table SQL name = the path with `-` → `_`.
- `src/backend/render-zod.ts` (new): `renderZod(r, model)` → the text of `src/shared/<kebab>.ts`, importing only
  `zod`. It exports `create<Name>Schema`, `replace<Name>Schema`, `update<Name>Schema` and the
  `z.infer` types `Create<Name>`, `Replace<Name>`, `Update<Name>`. Rules, field by field over
  `model.resources[i].allFields` (ref fields included, from `buildApiModel` in `src/http/generate.ts`):
  - `string` → `z.string()`; required (and ref fields) also reject a value that is blank after trimming,
    without changing the value; `format: "email"` uses v2's regex `^[^\s@]+@[^\s@]+\.[^\s@]+$`.
  - `number` → `z.number()` (finite), `integer` → `z.number().int()`, with `min`/`max` as inclusive bounds.
  - `boolean` → `z.boolean()`.
  - create: required fields required; `optional` and `default` fields may be left out (the database fills
    the default). replace: required and default fields required, optional fields may be left out; an
    `immutable` field may be left out and is refused if sent. update: every field optional; an
    `immutable` field is refused if sent.
  - Unknown keys are stripped (zod's default), as v2 ignores them.
  - Every message names the field, like v2's (`title is required`, `title must not be blank`,
    `price must be at least 0`, `quantity must be an integer`, `email must be an email`,
    `sku cannot be changed`).
- `src/backend/render-drizzle.ts` (new): `renderDrizzle(r, model)` → the text of `src/db/<kebab>-schema.ts`:
  `pgTable("<sql name>", { id: id(), createdAt: createdAt(), ...columns }, checks)` where `string` →
  `text`, `number` → `doublePrecision`, `integer` → `integer`, `boolean` → `boolean`; required and default
  fields `.notNull()`; `default` → `.default(v)`; `unique` → `.unique()`; a ref → `text(...).notNull()
  .references(() => <parent>.id, { onDelete: "restrict" | "cascade" })` importing the parent's table from
  its schema file with a `.ts` extension; `min`/`max` → `check("<table>_<column>_min", sql\`... >= n\`)`
  (and `_max`). Each file also exports the row type `<Name>` = `typeof <table>.$inferSelect`.
  `renderSchemaIndex(model)` → `src/db/schema.ts` re-exporting every table file in model order (a new file in the app).
- `backend-runtime/columns.ts` (new): `id()` = `text("id").primaryKey().$defaultFn(() => randomUUID())`,
  `createdAt()` = `timestamp("created_at", { withTimezone: true }).notNull().defaultNow()`. This file is
  copied as is into every app (ticket 04 does the copying).

Generated text uses `.ts` import extensions (the app runs under Node's type stripping, nodenext) and is
deterministic. The repo has no zod or drizzle installed, so the unit tests assert on the rendered text;
ticket 04 type-checks it for real.

## Not in this ticket

- Writing files, `npm install`, drizzle-kit and `tsc` — ticket 04.
- The Express routers that call these schemas, and the runtime `validate()` — ticket 05.

## Done when

- `src/backend/render-data.test.ts` (new) renders the five `examples/http/*.spec.json` through `validateApiSpec`, `buildApiModel`, `renderZod`, `renderDrizzle` and `renderSchemaIndex`, and asserts at least: books `isbn` is `.unique()` and `price` has a `>= 0` check; inventory `quantity` is `integer`, `.notNull().default(0)`, and `sku` is refused in the update schema; blog `posts.author_id` references `authors.id` with `onDelete: "restrict"` and `posts` imports `./author-schema.ts`; contacts `phone` is optional and `email` uses the v2 regex; rendering twice gives the same text.
- All existing tests still pass: `npm run build && node --test "dist/**/*.test.js"` exits 0.

```check
# The conductor runs this block before review.
$ npm run build --silent && node --test dist/backend/render-data.test.js
prints # fail 0
$ npm run build --silent && node --test "dist/**/*.test.js"
exit 0
```

## Reference

- spec.md § Design, § Decisions (ids, numbers, email rule, optional fields), § Interfaces
- `src/http/generate.ts` (read-only): `buildApiModel`, `ApiModel`, v2's `checkExpr` and messages
- `src/http/spec.ts` (read-only): field and ref types
- map.md § Decisions so far: the spike's drizzle-kit output
## Answer

Start commit: 8a1dfb2551b43013b1a43fd950ec5c8918cac70d. Test-first commit: `test(backend-generator): 03 failing test` (build failed: `Cannot find module './names'`, `'./render-zod'`, `'./render-drizzle'`; Test command exit 2).

**Built**

- `src/backend/names.ts` (new): `kebab`, `snake`, `tableConst`, `tableSqlName`.
- `src/backend/render-zod.ts` (new): `renderZod(r, model)`.
- `src/backend/render-drizzle.ts` (new): `renderDrizzle(r, model)`, `renderSchemaIndex(model)`.
- `backend-runtime/columns.ts` (new): `id()`, `createdAt()`.
- `src/backend/render-data.test.ts` (new): 11 tests (8 first round, 3 for the review findings).

**Proof**

- `npm run build --silent && node --test dist/backend/render-data.test.js` → `# tests 8`, `# pass 8`, `# fail 0`. The tests render all five `examples/http/*.spec.json` (each passes `validateApiSpec` with no errors) and assert: books `isbn: text("isbn").notNull().unique()` and ``check("books_price_min", sql`${t.price} >= 0`)``; inventory `quantity: integer("quantity").notNull().default(0)` and `sku: z.never({ error: "sku cannot be changed" }).optional()` in `updateItemSchema` (and `replaceItemSchema`); blog `authorId: text("author_id").notNull().references(() => authors.id, { onDelete: "restrict" })` and `import { authors } from "./author-schema.ts";` in the post file; contacts `phone: fields.phone.optional()` in all three schemas, `phone: text("phone")` without `.notNull()`, and `.regex(/^[^\s@]+@[^\s@]+\.[^\s@]+$/, { error: "email must be an email" })`; rendering twice gives equal maps for all five specs. Also: zod files import only `zod`, every local import ends in `.ts`, schema index for blog is author then post.
- All existing tests: left to the conductor's gate (I ran the check block once: `npm run build --silent && node --test "dist/**/*.test.js"` → `# tests 8`, `# fail 0`, exit 0; this ticket's test file is the only `*.test.js` under `dist/`).

- Round 2 (review fixes), re-run fresh: `npm run build --silent && node --test dist/backend/render-data.test.js` → `# tests 11`, `# pass 11`, `# fail 0`. The three new tests failed before the fix (`Missing expected exception.`, `Missing expected exception: a--b`, and the missing `.max(2147483647, ...)`), then passed. `npm run build --silent && node --test "dist/**/*.test.js"` → exit 0 (the whole Test command is still the conductor's gate).

**Decisions**

- zod field schemas are built once in a `const fields = { <name>: ... }` object and composed by each mode (`fields.x`, `fields.x.optional()`), so field names never become identifiers (a field called `z`, `delete` or `new` still compiles) and the three schemas stay short.
- Messages follow v2: a missing key gives `<f> is required`, a wrong type `<f> must be a string` / `must be a number` / `must be true or false`, via zod 4's `{ error: (iss) => iss.input === undefined ? ... : ... }`. Checks use zod 4's `{ error: "..." }` params. Blank check (`.refine((v) => v.trim() !== "", ...)`) comes before the email regex, as v2 checks blank first; it only applies to required fields (and refs), so a `default` string may be blank, as in v2.
- An immutable field in replace/update is `z.never({ error: "<f> cannot be changed" }).optional()`: may be left out, refused if sent.
- `kebab`/`snake` put a separator before every capital (`HTTPLog` → `h-t-t-p-log`), which is ugly for acronyms but one-to-one, so two resources never write the same file. `tableConst` is camel case of the path (`blog-posts` → `blogPosts`); it is not one-to-one (`a-1` / `a1`), so `renderDrizzle`/`renderSchemaIndex` throw a message naming the resource when two tables get the same const, when the const is a JS reserved word or a name the schema file imports (`text`, `sql`, `check`, ...), or when a field is named `createdAt` (it would clash with the generated column; `validateApiSpec` only refuses `id`).
- drizzle imports only the column builders a file uses (sorted), `check`/`sql` only when there is a min/max; the third `pgTable` argument is `(t) => [check(...)]` and is left out when there are no checks.
- Ref columns: `text(...).notNull().references(() => <parent>.id, { onDelete })` with no `.unique()`/default; required and default fields `.notNull()`.

**Shortcuts taken**

- The rendered text is not type-checked here (no zod/drizzle in the repo); zod 4's `{ error }` params, `.int()` on `z.number()` and `z.never().optional()` are written from zod 4's documented API. Ticket 04's strict `tsc` is the first real check; fix there if it complains.
- The reserved-word list is the ECMAScript one plus strict-mode words, written out by hand; enough for path names matching `^[a-z][a-z0-9-]*$`.

**For later tickets**

- 04: the per-resource files are `src/shared/<kebab>.ts` and `src/db/<kebab>-schema.ts` from `kebab(r.name)`; schema files import `./columns.ts`, so `backend-runtime/columns.ts` must land at `src/db/columns.ts`. Each schema file exports the table const `tableConst(r.path)` and the row type `<Name>`; each zod file exports `create|replace|update<Name>Schema` and `Create|Replace|Update<Name>`. `renderDrizzle`/`renderSchemaIndex` can throw (naming clashes): the CLI should report that like a spec error.
- 05: an unset optional field is absent from the parsed body; for `PUT` the router must set it to `null` itself (the replace schema lets it be left out). The default field of create is left out of the parsed object, so the insert lets the database fill it. The first zod issue's message is the v2 message.

## Review findings (round 1, single review)

SPEC
- `src/backend/render-data.test.ts` renders the five examples through validateApiSpec, buildApiModel, renderZod, renderDrizzle and renderSchemaIndex, and asserts the listed facts: MET (conductor). The conductor ran `node --test dist/backend/render-data.test.js` and it passed. I also read the test myself. It asserts every listed point: books `isbn` `.unique()` and `books_price_min` `>= 0`; inventory `integer("quantity").notNull().default(0)` and `sku` as `z.never(...)` in update; blog `.references(() => authors.id, { onDelete: "restrict" })` and the `./author-schema.ts` import; contacts `phone` optional and v2's email regex; two renders give the same text. Rendering inventory from the existing dist gives the expected text.
- All existing tests pass (`npm run build && node --test "dist/**/*.test.js"` exits 0): MET (conductor).
- Acceptance tests: 66 of 74 fail. They call `dist/backend/build.js` (tickets 04 and later). None of them tests the ticket 03 renderers directly, so this does not count against the ticket.
- scope: OK. The changes are names.ts, render-zod.ts, render-drizzle.ts, backend-runtime/columns.ts, render-data.test.ts and the flow's own map.md and learnings.md lines. `$END` is 195ab05, which is HEAD, so there are no later commits left out.
- test first: OK. Commit 56ab169 adds only `src/backend/render-data.test.ts`. It imports modules that did not exist yet, so the build fails without the production change, and the conductor saw it fail.

QUALITY
Level 3 probe. Inputs I tried:
- Spec inputs: resource name, path, field name, ref field, min/max and default values.
- Request body (create, replace and update) sent through the generated zod schemas: unknown keys, `id`/`createdAt` in the body, null, missing keys, immutable keys, blank strings, non-integers, values outside the bounds.

The body side holds. Unknown keys, including `id` and `createdAt`, are stripped. Immutable fields are `z.never().optional()` on replace and update. Blank required strings fail the refine check. Defaults and numbers are put into the generated text with JSON.stringify or as JSON numbers, so they cannot break out of the generated code. The field-name pattern `^[a-z][A-Za-z0-9]*$` rules out `__proto__`. The two findings below come from spec inputs.

1. major /home/claude/seeded-codegen/src/backend/render-drizzle.ts: a ref whose `field` is `"id"` passes `validateApiSpec`. spec.ts refuses `id` only in `fields`, not in `refs[].field`. `checkNames` refuses only `createdAt`. I rendered a spec with this ref and got a table object with the key `id` twice: `id: id(),` and then `id: text("id").notNull().references(...)`. Under Node type stripping the second key wins: the table loses its primary key and its UUID default; the zod create schema requires `id` from the request body, so the caller picks the row's id. tsc would catch the duplicate key (TS1117), but only if ticket 04's type-check gates generation. Fix: in `checkNames`, refuse any field in `allFields` named `id` (or any other generated column name), as it already does for `createdAt`, and add a test like the existing createdAt one.
2. minor /home/claude/seeded-codegen/src/backend/render-drizzle.ts and /home/claude/seeded-codegen/src/backend/names.ts: `tableConst` turns spec-valid paths into invalid identifiers. The path pattern `^[a-z][a-z0-9-]*$` allows `a--b` and `posts-`. I rendered `a--b` and got `export const a-B = pgTable(...)`, plus `import { a-B } ...` in the child file. Fix: in `checkNames`, require `/^[A-Za-z_$][\w$]*$/` for the table const and throw with the resource's name if it fails.
3. minor /home/claude/seeded-codegen/src/backend/render-zod.ts: `integer` fields have no 32-bit bound, so a value like 3000000000 passes zod and then hits Postgres `integer` as error 22003. That error is not mapped, so the caller gets a 500. Fix: either add an int32 bound in zod or map 22003 to 400 in ticket 05; put it in followups.

Notes: I did not see the ticket's `## Answer`. I ran a read-only `node -e` against the existing dist, and it left no files behind.

LEVEL: 3

REVIEW: FAIL

**Review fixes** (round 1)

1. major, ref named `id`: `checkNames` in `src/backend/render-drizzle.ts` now refuses any field in `allFields` (ref fields included) named `id` or `createdAt`, with `<Name>.<field> is generated; rename the field or ref that uses it.` New test: a `Post` ref with `field: "id"` passes `validateApiSpec` but `renderDrizzle` and `renderSchemaIndex` throw `Post.id is generated`.
2. minor, invalid table const: `checkNames` now requires the table const to match `/^[A-Za-z_$][\w$]*$/` and throws `<Name>: path "<path>" gives "<const>", which is not a valid table name; ...`. New test covers `a--b` and `posts-` (both pass `validateApiSpec`).
3. minor, int32 range: fixed here rather than deferred. `src/backend/render-zod.ts` clamps every `integer` field to Postgres `integer`'s range: the zod schema gets `.min(max(spec min, -2147483648))` and `.max(min(spec max, 2147483647))`, with v2-style messages (`quantity must be at most 2147483647`). A tighter spec bound is kept as is; `number` fields (doublePrecision) get no bound. The drizzle CHECKs still use only the spec's own min/max. New test asserts inventory `quantity` gets `.min(0, ...)` and `.max(2147483647, ...)`, and a field with only `max: 10` gets `.min(-2147483648, ...).max(10, ...)`. Ticket 05's counter (`delta` added to an integer column) can still overflow in the database; that is 05's to handle (map 22003 or bound the result).
