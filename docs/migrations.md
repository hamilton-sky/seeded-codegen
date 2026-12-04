# Safe migrations

How a spec change reaches a database that already holds rows. Status: built and wired into `build` on both backends (the planner, the SQL
scan, the migration writer, the Python hints, `deprecated` rendering). How we got to drizzle-kit's behaviour: [migrations-spike.md](migrations-spike.md).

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

## Commands (`seeded-codegen migrate ...`; `node dist/migrate/cli.js` for `history` and `baseline`)

| Command | |
|---|---|
| `plan <appDir> --spec <new.json> [--json] [--allow-destructive]` | the plan against `.codegen/applied-spec.json`; exit 7 when it would be refused |
| `baseline <appDir> [--spec <spec.json>] [--data-dir <dir>]` | generate `0000` when `drizzle/` has none; record every migration as applied in `drizzle.__drizzle_migrations` (hash and time) without running it; with `--spec`, record the applied spec |
| `history <appDir>` | exit 5 when a recorded migration was edited or deleted |
| `build <spec.json> <appDir> [build options] [--allow-destructive]` | the build itself (`dist/backend/build.js`): plan, write files, write migrations, gate, record |

`npm run accept:migrate` runs `trial/accept-migrate.mjs`: seven scenarios against a real app with a data folder
(v1 seeded; v2 add and rename; v3 drop refused with exit 7; `deprecated`; `--allow-destructive`; a deleted migration; renames
across a unique, checks, a foreign key and a generated column). Scenario 6 reports `PENDING` until the layout wiring below
exists; `--strict` makes that a failure.

## Wired into the build (Phase 3 integration)

`build` (`node dist/backend/build.js`, `seeded-codegen build`, `build_app`, `migrate_apply`) runs the planner itself, in
`src/backend/pipeline.ts` (`planChange`, `writeChange`, `recordChange`):

1. before anything is rendered or written, an app that was built before is planned against `.codegen/applied-spec.json`:
   a destructive change or a new required column with no default is exit 7 (one `- ` line each, nothing written) unless
   `--allow-destructive`; an app that has migrations but no applied spec is exit 7 with the way on (`migrate baseline`);
   a recorded migration that was edited or deleted is exit 5;
2. the target writes what the plan allows between `apply` and the gate: TypeScript through `writeMigrations`
   (`src/migrate/drizzle.ts`: renames, drizzle-kit generate, the SQL scan, backfills); Python through Alembic's
   autogenerate with `migrations/hints.py` (below);
3. a green gate records the spec (`.codegen/applied-spec.json`) and, for TypeScript, the history hashes
   (`.codegen/migration-history.json`).

`.codegen/` is tool state: both targets list it among the ignored folders of the layout check, and the check itself reads
the recorded history, so an edited or deleted `drizzle/` file is exit 5 naming it (`check-layout`, and `build`).
`src/migrate/build.ts` (the temporary driver) is gone; `migrate apply` is the same build.

A field marked `deprecated: true` is a column and nothing else: `buildApiModel` takes it out of `allFields`, so the zod
schemas, the routes, the CSV, the UI and the generated tests never see it, and the router hides it from every answer
(`hideFields`, TypeScript; the Pydantic model on Python). `ModelResource.deprecatedFields` carries it to the table
renderers, which write a nullable column without a default, check or index. `validate-deprecated.ts` refuses a spec that
still uses a deprecated field somewhere else.

## Python

The planner is shared: a Python build reads `.codegen/applied-spec.json`, gets the same plan, the same refusals and the
same exit 7. `renderHints(plan)` (`src/migrate/hints.ts`) writes `migrations/hints.py` (`RENAMES`, `TABLE_RENAMES`,
`BACKFILLS`; empty when the build changes nothing), `migrations/env.py` passes it to `server/schema.py`, and a table
Alembic would drop and add is rebuilt instead: a renamed column is copied under its new name, a backfilled one filled from
its expression, a renamed table copied from the old one. The downgrade is the same rebuild the other way. A rebuild that
adds a NOT NULL column with no default never happens: the planner refuses it first.

## Acceptance

`npm run accept:migrate` runs `trial/accept-migrate.mjs`: seven scenarios against a real app with a data folder (v1
seeded; v2 add and rename; v3 drop refused with exit 7; `deprecated`, including that the API stops showing the field;
`--allow-destructive`; a deleted migration is exit 5 from the layout check and from `build`; renames across a unique,
checks, a foreign key and a generated column). `node trial/accept-migrate.mjs --backend python` runs the Python leg
(`trial/accept-migrate-python.mjs`: rename and add, the refusal, `deprecated`, the allowed drop, on a SQLite file). CI:
`.github/workflows/accept-migrate.yml`.

## Still to do

- `--db` (data-aware plan: count the affected rows) and a Postgres or real-database baseline.
- `src/backend/edit.ts --dry-run` printing the plan lines.
- A lint rule for a `renamedFrom` or `backfillFrom` left in after it was applied (the planner returns it as a note).
- `alembic stamp head` in the Python `baseline`.
