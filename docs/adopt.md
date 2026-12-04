# Adopt: a spec from an app that already exists

`adopt` reads what an existing app declares, a database or an OpenAPI document, and writes a house spec for it plus a
report of everything it could not carry over. From then on the app is case 1 of [existing-apps.md](existing-apps.md):
new resources and rules go through the generator, and the existing code stays where it is.

This is the first slice of Phase 3 (WP3.8a and WP3.8b). The code is in `src/adopt/`; the CLI that wraps it
(`codegen adopt`, WP3.1) is not built yet, so for now:

```bash
npm run build
node dist/adopt/cli.js --db postgres://user:pw@host/dbname --out adopted/spec.json
node dist/adopt/cli.js --db app.sqlite --out adopted/spec.json
node dist/adopt/cli.js --openapi openapi.yaml --out adopted/spec.json      # 3.0 or 3.1, JSON or YAML
```

| Flag | Meaning |
|---|---|
| `--db <url, file or folder>` | a `postgres://` URL, a SQLite file (opened read-only), or a PGlite data folder (what a generated app keeps in `PGLITE_DATA_DIR`). Only reads: catalogs and PRAGMAs, never the data. |
| `--schema <name>` | with `--db` Postgres: the schema to read (default `public`). |
| `--openapi <file>` | an OpenAPI 3.0 or 3.1 document. `$ref`s are resolved by `@apidevtools/swagger-parser`, which also validates it. |
| `--out <spec.json>` | where to write. Written next to it: `adopt-report.md`, and `spec.extended.json` when keys were held back. |
| `--strict` | a refused table or route is exit 2 (the report is still written, `spec.json` is not). |

Exit codes follow `build`: `0` written, `1` usage, `2` refused, with `- ` lines on stdout. A refusal is: the source
cannot be read or is not OpenAPI 3, nothing adoptable is left, the adopted spec fails the generator's own validators
(`validateHouseSpec`), or `--strict` with something refused.

## What you get

1. **`spec.json`**: valid for today's generator. Every spec the CLI writes passes `validateHouseSpec` and
   `HOUSE_SPEC_JSON_SCHEMA`, and renders (`renderBackend`).
2. **`adopt-report.md`**: every table, column, constraint and route, in six levels:
   - **Refused**: left out entirely (views, composite or missing primary keys, a name that clashes).
   - **Not adopted**: left out; the source keeps it (jsonb and array columns, other CHECKs, triggers, partial indexes,
     unique-together, pattern, `oneOf`, file uploads, `GET` routes that are not a resource, range filters, search).
   - **Guesses to confirm**: mapped from a name, a default or a type: a `POST /x/{id}/cancel` read as a transition,
     `numeric(10,2)` named `price` (money?), a nullable foreign key, `ON DELETE SET NULL` read as restrict, a `readOnly`
     property.
   - **Held back until the generator supports them**: mapped correctly, but the key is not in the house schema yet
     (see below).
   - **Notes**: nothing lost (indexes that stay in the database, tool tables such as `__drizzle_migrations`).
   - **Mapped**: the plain mapping, line by line.
3. **`spec.extended.json`** (only when something was held back): `spec.json` plus the held-back keys. It does not
   validate today. It is what `spec.json` becomes once the renderers read those keys.

## Mapping

### Database

| Database | Spec |
|---|---|
| table `order_lines` | resource `OrderLine`, path `order-lines` (the last word singular, Pascal case; `Resource.table` only when the generator would name the table differently) |
| a column that is not `snake_case(field)` (`postTitle`, `EMAIL_ADDR`) | `Field.column` (`Ref.column` on a foreign key) |
| text, varchar(n), char(n), citext | `string`; `maxLength: n` |
| int2, int4, int8, serial, INTEGER | `integer` |
| numeric, real, double, money | `number`; `numeric(p,0)` is `integer`; `numeric` named price/amount/cost/total/fee/balance/salary/revenue: a "money?" guess |
| boolean | `boolean` |
| date | `string`, `format: date` |
| timestamp, timestamptz, DATETIME | `string`, `format: date-time` held back (a guess is reported) |
| uuid | `string`, `format: uuid` held back |
| time, interval | `string` (a guess) |
| Postgres enum type | `string` with `values` |
| `CHECK (x IN ('a','b'))`, `x = ANY (ARRAY[...])`, `x = 'a' OR x = 'b'` | `values` |
| `CHECK (x >= n)`, `x <= n`, `BETWEEN` | `min`, `max` |
| `CHECK (x > n)` | integer: `min: n+1` (exact); number: `exclusiveMin` held back |
| `CHECK (length(x) <= n)`, `>= n` | `maxLength`, `minLength` |
| foreign key | `refs`: `field` is the column in camel case; `ON DELETE CASCADE` is `cascade`, everything else `restrict` (SET NULL, SET DEFAULT are a guess); a nullable key is still a required ref (a guess) |
| UNIQUE, unique index | `unique` on a single column; unique-together, partial and expression indexes are reported |
| NOT NULL without a default | required |
| NOT NULL with a literal default | `default` |
| nullable | `optional` |
| default `now()`, `gen_random_uuid()`, a sequence | `optional` (the database fills it), a guess |
| `created_at timestamptz NOT NULL DEFAULT now()` | the generator's own `createdAt`; a table without one gets a guess, because building adds the column |
| Postgres generated column over number columns | `computed` with a formula; any other generated column is not adopted |
| `id` primary key (text) | the generator's `id` |
| an integer, uuid or differently named primary key | `Resource.id: { type: "integer" \| "uuid" \| "text", column? }`; the API still calls it `id`, as a string (`"42"`) |

Refused: views, materialized and foreign tables, partitioned tables, tables with no primary key or a composite one.
Left out as tool-owned: `__drizzle_migrations`, `_prisma_migrations`, `alembic_version`, Knex, Django, Flyway
journals, PostGIS bookkeeping, and the generator's own `codegen_webhook_outbox`.

The introspection reads `pg_catalog` (`pg_class`, `pg_attribute`, `pg_constraint` with `pg_get_constraintdef`,
`pg_index`, `pg_enum`, `pg_trigger`), not `information_schema` and not `drizzle-kit pull`: the same facts without
TypeScript to parse back. SQLite uses `PRAGMA table_xinfo`, `foreign_key_list`, `index_list` and `index_info`, and reads
CHECK clauses from the `CREATE TABLE` text in `sqlite_master`.

### OpenAPI

| Document | Spec |
|---|---|
| `/x` with `GET`, `POST` | resource: `list`, `create`; the name is the component schema's (found by identity after `$ref` resolution), else the path singular |
| `/x/{id}` with `GET`, `PUT`, `PATCH`, `DELETE` | `get`, `replace`, `update`, `delete` (a resource with no `POST` gets `create` anyway, a guess: the spec requires it) |
| `/api/v1/x`, or a `servers` base path | the prefix is stripped |
| component schema properties | `fields`: `type`, `format` (`email`, `date`; `date-time` and `uuid` held back), `enum` (strings), `minimum`/`maximum`, `exclusiveMinimum`/`exclusiveMaximum` in both the 3.0 boolean and the 3.1 numeric form, `minLength`/`maxLength`, `default`, `readOnly`, `nullable` and `type: [t, "null"]` (optional), `required`, `allOf` flattened |
| `id`, `createdAt` | the generator's own; `updatedAt` is not adopted |
| property `fooId` naming another resource | `refs` (a guess, or confirmed by a nested route); `onDelete` is not in OpenAPI, so `restrict` is assumed and said |
| `GET /parents/{id}/children` | `nestedList: true` on the child's ref (a ref is added when the child has no such property) |
| `limit` and `offset` | `paginate` from the `limit` default and maximum |
| query parameters named like a field | `filters` |
| `sort` with a default | `sort` (a guess) |
| `POST /x/{id}/<verb>` | a **transition** when the resource has an enum `status` or `state` and the verb names one of its states (`cancel` to `cancelled`, `pay` to `paid`, `complete` to `done`); `from` is every other state; always a guess to confirm. Otherwise a custom **action**. |
| `http` bearer or basic, `apiKey` | `auth: { roles: [], custom: true }` (a guess: `identify()` is yours to write) |

Not adopted, and listed: `oneOf`/`anyOf`, nested objects, arrays, file uploads (`multipart`, `binary`), `pattern`,
`multipleOf`, numeric enums, `page`/cursor paging, `q`/`search`, range parameters (`ageMin`), routes that are not one
resource's collection, item, nested list or action, `webhooks`, OAuth2 and OpenID security.

### Our own `x-` hints

`renderOpenApi(model)` (`src/adopt/render-openapi.ts`) writes an OpenAPI 3.1 document for a generated app, from the
same model the renderers read. It is useful on its own, and it is the round-trip fixture. Where OpenAPI has no word for
a spec key it writes an `x-` key, which adopt reads back exactly, so the document round-trips without guessing:
`x-unique`, `x-immutable`, `x-computed` (formula), `x-ref` (parent resource), `x-on-delete`, `x-transition`
(`field`, `from`, `to`), `x-counter`, `x-label`, `x-default-sort`. A document from anywhere else has none of them, and
adopt guesses and says so.

## The round trip, and what does not come back

`src/adopt/roundtrip.test.ts` adopts our own apps. For each of the eight `targets/*`:

- the **database** the generator makes (the real `drizzle-kit generate` output, checked in under
  `src/adopt/fixtures/drizzle/`, with the hash of the spec it came from) is run in PGlite and, translated, in SQLite;
- the adopted spec equals the original on everything a database can carry, and the generator's own drizzle schema
  rendered from the adopted spec has the same table and column lines as the original's (the proxy for "zero
  migration"; the real check is `migrate baseline`, WP3.3);

and for every shipped house spec (targets, `examples/http`, `examples/business`, `src/fixtures`) the document from
`renderOpenApi` adopts back to the same operations, filters, paging, counters, actions, transitions, fields, refs and
computed fields.

What does not come back, by design (the test names the same lists, `LOSSY_DB` and `LOSSY_OPENAPI`):

| From | Lost | Why |
|---|---|---|
| a database | `format` (email, date), `values`, `immutable`, `readOnly` | the generated schema has plain columns; the app enforces them |
| a database | operations, filters, sort, paginate, counters, `nestedList`, `whileParent` | routes and rules, not tables (adopt writes all five operations and no filters) |
| a database | hooks, actions, stateMachine, aggregates, permissions, `owner`, auth, jobs, webhooks, checks, ui | handlers and rules; an `owner` column comes back as a plain field |
| SQLite | computed fields | SQLite does not keep the generated expression |
| OpenAPI | guards, effects, `editable`, `whileParent`, hooks, aggregates, permissions, `owner`, auth roles, jobs, webhooks, checks, ui | business rules; the document only names the routes |

Logic in handlers never comes across. Adoption covers the data model and the routes; the existing handler files are
kept (`.codegen-keep`, see below).

## How to use the result

1. Run `adopt`; read `adopt-report.md` top to bottom. Fix the guesses in `spec.json` by hand.
2. Build from `spec.json` (`node dist/backend/build.js spec.json app`). The tables and columns keep the database's names,
   so the app can run on the existing database: `migrate baseline <app> --data-dir <the database folder>` records the
   baseline migration as applied (it is not run), then start the app on that database. Add new resources and rules by
   [edit mode](existing-apps.md), and keep the existing handler files out of the generator's way.
3. Only the `date-time` and `uuid` formats are held back (`spec.extended.json` keeps them).

## Table, column and key names (`Resource.table`, `Field.column`, `Ref.column`, `Resource.id`)

An adopted app keeps its tables and columns: these four spec keys name what the database already has, so the generated
app reads and writes the original tables. The API and the code keep the spec's names (`postTitle`, `id`); only the SQL
uses the others.

| Key | Meaning |
|---|---|
| `Resource.table` | the table's name when it is not the path with `_` for `-` (`Orders`, `tbl_customers`) |
| `Field.column`, `Ref.column` | the column's name when it is not the field's name in snake case (`ttl`, `EMAIL_ADDR`) |
| `Resource.id` | `{ type: "text" \| "uuid" \| "integer", column? }`: how the key is stored and what the column is called |

- A name is letters, digits and `_`, starting with a letter or `_`, at most 63 (written between double quotes in every
  SQL the generator emits). Adopt leaves out a table or column whose name is not (and says so); the validator
  (`src/http/validate-storage.ts`) refuses the same names, two resources in one table (without case), a table the
  generated app uses itself (`codegen_*`, `auth_*`) and two columns of one name.
- An integer or uuid key is a **string in the API**: customer 7 is `"7"`, as in every response, filter and ref. A ref has
  its parent's key type and its own column name; a link table's columns follow the two keys. A value that cannot be a key
  (`"nope"` for an integer or a uuid) is a 404 before any query, and `400` as a ref's value.
- TypeScript: `id: intId("customer_id")`, `uuidId("order_uuid")` or `id("sku")` in the table (`backend-runtime/columns.ts`);
  an integer key is an identity column the database numbers, read and written through a column type that turns it into a
  string (`intRef` for a column that holds one). Python: `Column("cust_id", ..., key="customer_id")` keeps the field's name
  as the column's key, so every handler is unchanged and only the DDL and the SQL text use the database's name; an
  integer key has the `IntId` type of `server/tables/__init__.py`.
- The migration planner reads the keys: changing `table`, `column` or `id.column` on a built app is a rename (rows kept,
  one rename migration), changing `id.type` is refused as a type change.
- To run the generated app on the existing database, build from `spec.json`, then `migrate baseline <app> --data-dir
  <the PGlite folder>`: the baseline migration is recorded as applied and not run. `trial/accept-adopt.mjs` does this on a
  database that holds rows: they are in the API, the app's writes are in the original tables, and adopting the folder
  again, or a fresh app's tables, gives the same names.

## Still held back

`Field.format: "date-time"` and `"uuid"` (a timestamp or uuid column is read as a string; `spec.extended.json` keeps the
format). Wishes that adopt would use to report fewer guesses: an optional ref (`Ref.optional`, for a nullable foreign
key), `onDelete: "set null"`, a unique-together key, `Resource.createdAt: false` (a table with no `created_at`; today
building adds the column, which a baseline will not find), `Resource.search` (for `q`), and range filters. The Python
backend has no `migrate baseline` yet: its apps are SQLite, and an existing SQLite file is adopted for the spec and its
names, not run in place.

## Not done in this pass

- The `codegen adopt` command and `adoptDb(url)` / `adoptOpenApi(path)` in the WP3.0 façade (`src/agent-api.ts`):
  they only need to call `adoptDb` and `adoptOpenApi` from `src/adopt/`.
- `.codegen-keep` for every existing file (the importer sees a database or a document, not the app's files), and
  the drift check ("the spec must match the database exactly"), which needs `migrate baseline` from WP3.3.
- Prisma and drizzle-schema sources (a Prisma schema file would map the same way a database does, through the normalized
  schema in `src/adopt/types.ts`; a `drizzle-orm` schema is TypeScript and is covered through the database it makes).
- The `pg` path is exercised by the CLI test only for an unreachable server; it was run by hand against a real
  PostgreSQL 16 and gave a report identical to PGlite's (same `PgQuery` interface).

## Files

| File | Role |
|---|---|
| `src/adopt/types.ts` | `AdoptResult`, the report levels, `Draft` (the spec with the held-back keys), `NormSchema` (what the databases are read into) |
| `src/adopt/emit.ts` | `NormSchema` to `Draft` (`emitFromNorm`), `Draft` to `AdoptResult` (`finish`: validate, split strict and extended, report) |
| `src/adopt/report.ts` | `adopt-report.md` |
| `src/adopt/check-parse.ts` | CHECK expressions to bounds, value lists and lengths (Postgres and SQLite spellings) |
| `src/adopt/db/postgres.ts`, `db/sqlite.ts`, `db/common.ts`, `db/index.ts` | introspection, defaults, `adoptDb` |
| `src/adopt/openapi.ts` | `adoptOpenApi` |
| `src/adopt/render-openapi.ts` | `renderOpenApi(model)` |
| `src/adopt/cli.ts` | the temporary entry |
| `src/adopt/fixtures/` | the shop Postgres DDL, a 3.0 YAML and a 3.1 JSON document, the drizzle-kit output of every target |

To regenerate a drizzle fixture after a target's spec changes (the round-trip test says which): render the backend with
`renderBackend(buildApiModel(spec))` into a folder, `npm i`, `npx drizzle-kit generate`, and put the `.sql` file in
`src/adopt/fixtures/drizzle/<target>.sql` under the two comment lines (`src/adopt/fixtures/drizzle/README.md`).
