---
id: adopt
order: 170
title: Adopt an existing app
read_when: the app already exists (a database, an OpenAPI document) and the request is to add to it, or to put it under the generator
keys: [adopt, spec.extended.json, adopt-report.md]
triggers: [existing app, existing database, already have, legacy, import, adopt, openapi, swagger, schema, brownfield, add to our app]
related: [patches, relations, fields, mistakes]
tokens: 1100
---
# Adopt an existing app

## What it is

`adopt` reads an app that was not generated, either its **database** (Postgres or a SQLite file) or its **OpenAPI 3
document**, and writes a spec for it plus a report. From then on you change the app by editing the spec, as for any
generated app. It writes only the data model and the routes; logic that lives in handlers does not come across and
stays hand-written.

## When to use

| The request says | Do |
|---|---|
| "we already have a Postgres database, add an approvals feature" | `adopt --db <url>`, then add the feature as new resources |
| "here is our OpenAPI file" | `adopt --openapi <file>` |
| "start from our SQLite file" | `adopt --db app.sqlite` |
| nothing exists yet | do not adopt: write the spec |

## Example

```bash
node dist/adopt/cli.js --db postgres://user@host/shop --out adopted/spec.json
node dist/adopt/cli.js --openapi petstore.yaml --out adopted/spec.json
```

Written next to `--out`: `adopt-report.md` always, `spec.extended.json` when the source has things the spec cannot
say yet (an integer primary key, `varchar(n)`, a `price > 0` check, timestamps). Exit 2 with `- ` lines when nothing can
be adopted or the result does not validate; `--strict` makes a refused table an exit 2 too.

## What it reads

| Source | Becomes |
|---|---|
| table, `order_lines` | resource `OrderLine` at `/order-lines` |
| `NOT NULL` without a default | a required field; a default becomes `default`; a nullable column is `optional` |
| `CHECK (x >= 0)`, `IN (...)`, a Postgres enum | `min`, `values` |
| foreign key | a ref: `ON DELETE CASCADE` is `cascade`, anything else `restrict` |
| `UNIQUE` | `unique` |
| `POST /orders/{id}/cancel` and an enum `status` that has `cancelled` | a transition (a guess: confirm it); otherwise a custom action |
| `GET /parents/{id}/children` | `nestedList` on the child's ref |
| `limit` and `offset` | `paginate` |

## What to do with the report

Read it top to bottom; every column, constraint and route is in it.

1. **Refused**: views, tables without a primary key or with a composite one. They are not resources.
2. **Not adopted**: jsonb and array columns, other CHECKs, triggers, `oneOf`, uploads. They stay as they are; the
   generator does not know about them.
3. **Guesses to confirm**: transitions read from a verb, money-like numbers, nullable foreign keys, optional fields that
   the database fills. Fix `spec.json` by hand.
4. **Held back**: keys the spec language does not have yet. Build from `spec.json` for new features only until they do.

## Pitfalls

- An integer or uuid primary key is adopted as a resource, but the generated id is text until `Resource.id` exists:
  adopt for new features only and keep the existing handler files out of the generator's way (`mistakes`).
- A transition is guessed from the verb's name and starts from every other state. Say which states it starts from.
- Adoption never changes the database or an existing file. Building from the adopted spec adds a `created_at` column to
  a table that has none; the report says so for each table.
- The spec has no optional ref, no unique-together and no search: each is reported, none is dropped silently.

## Related

`patches` (changing the adopted spec), `relations` (refs and `onDelete`), `fields` (types and limits). Full reference:
`docs/adopt.md`.
