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
- `src/backend/render-data.test.ts` (new): 8 tests.

**Proof**

- `npm run build --silent && node --test dist/backend/render-data.test.js` → `# tests 8`, `# pass 8`, `# fail 0`. The tests render all five `examples/http/*.spec.json` (each passes `validateApiSpec` with no errors) and assert: books `isbn: text("isbn").notNull().unique()` and ``check("books_price_min", sql`${t.price} >= 0`)``; inventory `quantity: integer("quantity").notNull().default(0)` and `sku: z.never({ error: "sku cannot be changed" }).optional()` in `updateItemSchema` (and `replaceItemSchema`); blog `authorId: text("author_id").notNull().references(() => authors.id, { onDelete: "restrict" })` and `import { authors } from "./author-schema.ts";` in the post file; contacts `phone: fields.phone.optional()` in all three schemas, `phone: text("phone")` without `.notNull()`, and `.regex(/^[^\s@]+@[^\s@]+\.[^\s@]+$/, { error: "email must be an email" })`; rendering twice gives equal maps for all five specs. Also: zod files import only `zod`, every local import ends in `.ts`, schema index for blog is author then post.
- All existing tests: left to the conductor's gate (I ran the check block once: `npm run build --silent && node --test "dist/**/*.test.js"` → `# tests 8`, `# fail 0`, exit 0; this ticket's test file is the only `*.test.js` under `dist/`).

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
