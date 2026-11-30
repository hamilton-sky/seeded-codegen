# Emit the zod schema module and the drizzle table for each resource

Type: task
Status: open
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
