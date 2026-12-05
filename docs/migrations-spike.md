# Spike: drizzle-kit, renames and custom migrations

Question (implementation-plan WP3.3, "Risks"): can a rename and a backfill be written as `drizzle-kit generate --custom`
migrations, so that the next `generate` sees no diff and never prompts? This page records what was run and what we chose.

## Setup

- Node 22.23.5, Linux. The app was built from `examples/http/todos.spec.json` with `node dist/backend/build.js`, then
  from a richer two-resource spec (unique column, min/max checks, a foreign key, a computed column) for the snapshot shape.
- Generated app pins: `drizzle-kit 0.31.11`, `drizzle-orm 0.45.4`, `@electric-sql/pglite 0.6.1` (read from the app's
  `package.json`; `drizzle-kit --version` prints `drizzle-kit: v0.31.11, drizzle-orm: v0.45.4`).
- Every drizzle-kit call ran with stdin closed (`</dev/null`, and `stdio: ["ignore", ...]` from Node), as the gate must.

## Findings

1. **A rename prompts, and the prompt fails with exit code 0.** Renaming `title` to `name` in the schema file and running
   `drizzle-kit generate` with stdin closed prints `Error: Interactive prompts require a TTY terminal (process.stdin.isTTY
   or process.stdout.isTTY is false)` from `promptColumnsConflicts` and **exits 0, writing nothing**. The same happens for a
   table rename (`promptNamedWithSchemasConflict`). So the exit code cannot be trusted: the marker text is the signal.
   Today's gate therefore does not stop at drizzle-kit for a rename; it fails later and cryptically, at the generated tests
   (`column "display_name" ... does not exist` from the router's insert).
2. **When does it prompt?** Only when a table or column is *both* dropped and added in one diff (the diff cannot tell a
   rename from a drop plus an add). A pure add (`ADD COLUMN "note" text NOT NULL;`) or a pure drop
   (`ALTER TABLE "todos" DROP COLUMN "title";`) generates silently, with no prompt. A drop plus an add of any kind (also a
   type-changing "rename") prompts.
3. **`generate --custom --name x` works, but not as the plan assumed.** It writes `drizzle/0001_x.sql` containing only the
   comment `-- Custom SQL migration file, put your code below! --`, appends the journal entry, and writes
   `meta/0001_snapshot.json`. That snapshot is a **copy of the previous one** (same columns, new `id`, `prevId` chained).
   It does not describe the schema we are moving to. With the schema file already renamed, the next plain `generate`
   still prompts about `title`/`name`. The plan's "drizzle-kit records the new snapshot, so the next generate sees no diff"
   is **false** for 0.31.11.
4. **Patching the copied snapshot fixes it.** Renaming the column key and its `name` inside
   `tables["public.todos"].columns` of `0001_snapshot.json`, and writing
   `ALTER TABLE "todos" RENAME COLUMN "title" TO "name";` into `0001_rename_title.sql`, makes the next `generate` answer
   `No schema changes, nothing to migrate`, with no prompt and exit 0.
5. **The migration runs on real data.** PGlite with migration 0000 applied and a row `('a', 'hello')`, then the patched
   `drizzle/` folder through `drizzle-orm/pglite/migrator`: the row reads back with `name = 'hello'`, and
   `drizzle.__drizzle_migrations` holds two rows (`hash` = sha256 of each `.sql` file, `created_at` = the journal's `when`).
   That table is what `migrate baseline` has to insert into to record a migration as applied without running it.
6. **Constraint names do not follow a rename.** Postgres keeps `authors_handle_unique` after the column becomes `nick`,
   while drizzle-kit's snapshot names it from the columns. Unpatched, the next `generate` would drop and re-add the unique
   constraint (`ADD CONSTRAINT ... UNIQUE`, which the SQL scan refuses). The same holds for foreign key names
   (`posts_author_id_authors_id_fk`), check names (`authors_age_min`) and the expressions inside checks and generated
   columns (`"authors"."age" >= 0`, `("score" * 2)`). So the patch also renames those, and the custom SQL carries the
   matching `ALTER TABLE ... RENAME CONSTRAINT`.

## Decision

**Custom migrations plus a patched snapshot** (the plan's fallback, in its cheapest form):

- `drizzle-kit generate --custom --name <op>` still allocates the file name, the journal entry and the snapshot chain, so
  drizzle-kit's own bookkeeping stays the source of truth for numbering and `when`.
- We then patch that one snapshot (`renameInSnapshot`, `src/migrate/drizzle.ts`) so it equals the schema after the
  rename, and write the SQL (renames first, constraint renames last).
- A plain `generate` after that writes only what is left: adds, drops, type changes. Its SQL is scanned.
- Backfills are a second custom migration after `generate`, since the new column must exist. Their snapshot copy needs no
  change.
- A prompt that still happens (a change the planner did not declare) is recognised by the marker text, not by the exit
  code, and mapped to "declare `renamedFrom`" (exit 7).

Not chosen: writing complete snapshots ourselves (the plan's other fallback). We copy drizzle-kit's latest snapshot and
change only names, which is a small and testable transformation, and drizzle-kit stays the one that knows the DDL.

## Reproduce

```sh
node dist/backend/build.js examples/http/todos.spec.json /tmp/todos
cd /tmp/todos
sed -i 's/title: text("title")/name: text("name")/' src/db/todo-schema.ts
npx drizzle-kit generate </dev/null; echo $?        # prompts: error text, exit 0, no file
npx drizzle-kit generate --custom --name rename_title </dev/null
# patch drizzle/meta/0001_snapshot.json and write the RENAME COLUMN sql, then:
npx drizzle-kit generate </dev/null                 # No schema changes
```

`trial/accept-migrate.mjs` runs all of this through the real code on every scenario.
