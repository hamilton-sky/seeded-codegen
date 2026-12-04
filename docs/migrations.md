# Safe migrations

How a spec change reaches a database that already holds rows. Status: the planner, the SQL scan, the migration writer and
the acceptance script are built (WP3.3, WP3.4 design and hints). The gate wiring and the Python side are follow-ups, listed
at the end. How we got to drizzle-kit's behaviour: [migrations-spike.md](migrations-spike.md).

## The flow

```mermaid
flowchart LR
  S[new spec] --> P{plan: previous applied spec vs new spec}
  A[.codegen/applied-spec.json] --> P
  P -- destructive or needs-default, no flag --> X[exit 7, nothing written]
  P -- ok --> W[write the app files]
  W --> R[renames: drizzle-kit generate --custom, patched snapshot]
  R --> G[drizzle-kit generate: adds, drops, changes]
  G --> C{SQL scan}
  C -- a statement the plan did not allow --> X
  C -- clean --> B[backfills: custom migration]
  B --> T[gate: tsc, generated tests]
  T --> N[record applied spec + history hashes]
```

The planner (`src/migrate/plan.ts`, pure and synchronous) compares the previous applied spec with the new one and returns a
`MigrationPlan` (`src/migrate/types.ts`): ops with a class, the refusals, the renames and backfills to write, and what the
SQL scan may let through. drizzle-kit stays the writer of the DDL; the plan decides what it may write.

## Classes

| Class | Examples |
|---|---|
| safe | add table; add an optional or defaulted column (also a computed one); widen `min` / `max` / `exclusiveMin` / `exclusiveMax` / `minLength` / `maxLength`; add a `values` entry; drop `unique`; drop a `compare` rule; required to optional; `deprecated: true`; change a default; change a ref's `onDelete` |
| needs-default | add a required column with no default (also a required ref or `owner`) |
| destructive | drop table or column; change a type; optional to required; add `unique`; narrow a bound, a length or `values`; add a `compare` rule; change a computed formula or a ref's target |
| rename | `renamedFrom` on a Field or Resource, or a path change on an unchanged resource name |

Phase 1's keys (`exclusiveMin`, `exclusiveMax`, `minLength`, `maxLength`, `compare`) are read straight from the spec JSON
(`src/migrate/view.ts`), so the planner understands them whether or not the spec types know them yet. A bound is compared
as `{ value, exclusive }`: `min: 0` to `exclusiveMin: 0` is narrower; `min` and `exclusiveMin` together count as the tighter.
A `compare` rule is the same rule when `left`, `op` and `right` match; only its `message` changing is not a change. Keys
that are not database state (`title`, `label`, `tones`, `hookSets`, `ui`) never produce an op.

## Spec keys

| Key | On | Meaning |
|---|---|---|
| `renamedFrom` | Field, Resource | the old name. The column (or table) is renamed, values kept. Used once; a note says when it is left in after it was applied, an error when it names nothing |
| `deprecated: true` | Field | the expand step: the column becomes nullable and stays; the field leaves the API and the UI (rendering is a follow-up) |
| `backfillFrom` | Field | an existing field of the previous version; the new column is filled once with `CAST(old AS type)` |

They are in the house schema (`src/migrate/schema.ts`, merged by `src/http/house-schema.ts`); `API_SPEC_JSON_SCHEMA` v2 is
untouched.

## Refusals and the exit code

`EXIT_MIGRATION_REFUSED = 7` (`src/migrate/types.ts`). Each refused op prints one `- ` line naming the change and the way
on, for example:

```
- Ticket.notes would be dropped. To keep the data, set "deprecated": true on the field now (the column stays, hidden from the API) and drop it in a later change with --allow-destructive.
```

A dropped and an added field of one type also suggest `renamedFrom`. `--allow-destructive` clears the refusals of
destructive and needs-default ops and widens what the SQL scan allows to exactly those ops. A required column with no
default applied that way still fails while the table holds rows; the migration is one transaction, so nothing is half
applied. Errors in the spec pair itself (a `renamedFrom` that matches nothing) refuse with 7 whatever the flag says.

## The SQL scan

`src/migrate/sql-scan.ts` reads what drizzle-kit wrote and refuses `DROP TABLE`, `DROP COLUMN`, `ALTER COLUMN ... TYPE`,
`ALTER COLUMN ... SET NOT NULL` and `ADD CONSTRAINT ... UNIQUE` unless the plan allowed that exact table or column. It
catches planner bugs and hand-edited migrations. Renames, `CREATE TABLE`, `ADD COLUMN` and the backfill `UPDATE` are never
findings.

## How renames reach the database

drizzle-kit cannot be asked a question without a terminal, and (spike) a prompt exits 0 and writes nothing, so a rename is
never left to it. `src/migrate/drizzle.ts` runs `generate --custom --name rename`, writes the `ALTER TABLE ... RENAME`
statements into the empty file, and patches the snapshot drizzle-kit copied, including unique, foreign key and check
names and the expressions inside checks and generated columns (with matching `RENAME CONSTRAINT` statements). The next
`generate` then sees no diff. If drizzle-kit still prompts, that is mapped to "declare `renamedFrom`" (exit 7).

## History is append-only

`.codegen/migration-history.json` records `path -> sha256` of every `drizzle/*.sql` and `drizzle/meta/*.json`
(`historyHashes`, `historyProblems`). An edited or missing recorded file is a problem; a new file is not.

## Commands (temporary entry `node dist/migrate/cli.js`)

| Command | |
|---|---|
| `plan <appDir> --spec <new.json> [--json] [--allow-destructive]` | the plan against `.codegen/applied-spec.json`; exit 7 when it would be refused |
| `baseline <appDir> [--spec <spec.json>] [--data-dir <dir>]` | generate `0000` when `drizzle/` has none; record every migration as applied in `drizzle.__drizzle_migrations` (hash and time) without running it; with `--spec`, record the applied spec |
| `history <appDir>` | exit 5 when a recorded migration was edited or deleted |
| `build <spec.json> <appDir> [build options] [--allow-destructive]` | `build` with the migration step (`src/migrate/build.ts`): plan, write files, write migrations, gate, record |

`npm run accept:migrate` runs `trial/accept-migrate.mjs`: seven scenarios against a real app with a data folder
(v1 seeded; v2 add and rename; v3 drop refused with exit 7; `deprecated`; `--allow-destructive`; a deleted migration; renames
across a unique, checks, a foreign key and a generated column). Scenario 6 reports `PENDING` until the layout wiring below
exists; `--strict` makes that a failure.

## Python (WP3.4): design

The planner is shared: a Python build reads `.codegen/applied-spec.json`, gets the same plan, the same refusals and the
same exit 7. What differs is how the SQL is written. `python-runtime/server/schema.py` rebuilds a SQLite table whenever its
stored `CREATE TABLE` differs from the metadata's DDL, copying the columns both versions hold. Without a hint a renamed
column is in neither set and is dropped. So:

1. `renderHints(plan)` (`src/migrate/hints.ts`, built and tested here) produces `migrations/hints.py` with
   `RENAMES = {table: {new_col: old_col}}`, `TABLE_RENAMES = {new: old}` and
   `BACKFILLS = {table: {new_col: 'CAST("old" AS TYPE)'}}`. Same plan, same bytes.
2. `RebuildTable` gets the hints: the aside copy selects `old_col AS new_col` for a hinted column, and a `BACKFILLS`
   expression is evaluated in the copy. A column in neither version's shared set and without a hint is dropped only when the
   planner allowed it.
3. A rebuild that adds a NOT NULL column with no default is refused by the planner (needs-default), never by a failing
   `INSERT ... SELECT`.
4. `migrations/versions/` is history, with the same hashes; `baseline` runs `alembic stamp head`.

## Follow-ups (the integration after Phase 1 merges)

The planner and writer are not yet called by `build` itself. The exact list is in the build report; in short:

1. `src/backend/typescript-target.ts` gate: plan before render/apply, `writeMigrations` after apply, before `npm run db:generate`;
   write `.codegen/applied-spec.json` and the history after a green gate (what `src/migrate/build.ts` does now). Then delete
   `build.ts` and move the CLI to `codegen migrate ...` (WP3.1).
2. `src/backend/regen.ts`, `layout.ts`: `.codegen/` as tool state (or in the manifest) and `drizzle/` history hashes in the layout check (exit 5).
3. `deprecated` rendering: `src/model/api-model.ts` and the renderers leave the field out of the API, the UI and the tests and
   make the column nullable; the zod and the router tests then no longer require it.
4. `src/http/spec.ts` types for `renamedFrom`, `deprecated`, `backfillFrom`; a lint rule for a `renamedFrom` or `backfillFrom`
   left in after it was applied (the planner already returns it as a note).
5. `src/backend/edit.ts` `--dry-run` prints the plan lines.
6. Python: `render.ts` writes `migrations/hints.py` from `renderHints`, `schema.py` reads it, the gate calls the planner,
   `baseline` runs `alembic stamp head`, and `python-runtime/tests/test_schema.py` gains the rename, backfill and refused NOT NULL cases.
7. `--db` (data-aware plan: count the affected rows) and the Postgres/real-database baseline.
8. A CI workflow `.github/workflows/accept-migrate.yml` (typescript, then the python leg).
