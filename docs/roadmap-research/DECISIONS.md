# Decisions for the build (integrator, 2026-12-04)

Where the research files disagree, this file wins. Follow implementation-plan.md for package
scope; take details from ux-designer.md, product-owner.md and book-design.md.

Spec keys (house schema only; API_SPEC_JSON_SCHEMA v2 stays frozen):
- Resource `title?: string | string[]` (field names, max 3, joined with " · "). Default inference
  per implementation-plan WP1.3; never show a full UUID (fallback "<Resource> 3F2A1C").
- Field `label?: string`; field `tones?: Record<value, "success"|"neutral"|"warning"|"danger"|"info">`
  on fields with `values`; state machines may also carry `tones` (same shape).
- Limits: `exclusiveMin`, `exclusiveMax`, `minLength`, `maxLength`, and Resource
  `compare?: { left, op: "lt"|"lte"|"gt"|"gte"|"ne", right, message? }[]` (plan's shape, not the
  PO's `rules`/`where`). Errors become `{ error, field? }` (additive).
- Hooks: Resource `hookSets?: string[]` + custom test stub `*.custom.test.ts` / `test_*_custom.py`.
- Layout: `ui.layout?: "auto" | "sidebar"` in Phase 1 ("topbar", "dashboard"... in Phase 2).
  Nav is data (`ShellProps.nav.items`), real `<nav aria-label="Main">`, collapsible rail that keeps
  accessible names, phone drawer below 768px in every kit (one breakpoint).
- Lint codes are snake_case (book-design.md), results `{code, severity, path, message, fix, chapter}`.
  Book lives in `book/chapters/*.md` (+ generated) with `src/book/*.ts`; CLI name `codegen`.
- Login (Phase 3, user's choice): `auth: { roles, providers: ["password","google"] }`; Better Auth (TS),
  Authlib (Python); session feeds identify(); env-gated test "sign in as" provider; fake OIDC server
  in tests; the user creates Google client id/secret per app.

Golden hashes: run `npm run golden:update` and review `git diff src/render-golden.test.json`.
Never weaken or skip a test to get green. Both backends keep parity, or the backend that lacks a
feature refuses it via src/model/features.ts.

## Phase 2: search, range filters, sorting and many-to-many (p2/filters)

- **Many-to-many is `links`, not the PO's `refs many:true`.** `Resource.links?: { resource, field, label? }[]`, declared
  on one side only. A ref carries a foreign key, delete rules, children, aggregates and guards; a link carries none of
  that, and sharing the key would have made every ref consumer check for it. A join table `<a path>_<b path>` (columns
  `<snake name>_id`, composite primary key, `ON DELETE CASCADE` on both, an index on the other column) is emitted in the
  owner's schema (Drizzle / SQLAlchemy + Alembic).
- **The API shape**: an ids array (`tagIds`) in every answer, sorted by id; accepted on create, PUT and PATCH and kept out
  of the zod and pydantic schemas (read with `linkIds` / `link_ids`). One transaction replaces the whole set: PUT without
  the field empties it, PATCH without it leaves it, a repeated id counts once. An unknown id, or a value that is not an
  array of strings, is `400 { error, field: "tagIds" }` and nothing is stored. `GET /<path>/:id/<other path>` lists the
  linked rows; `?tagIds=<id>` filters by an EXISTS over the join table, a repeated parameter means any of them.
- **No single-link routes.** `PUT/DELETE /<path>/:id/<other>/:otherId` were optional "if adopted": not adopted. PATCH with
  the whole set is the one way to change links, so a client has one rule instead of two, and the UI is a multi-select.
- **Refused**: a link to itself, two links to the same resource, a link to a resource with `permissions.read`, more than 5
  links on a resource, more than 200 ids in a request. (The read-rule refusal is because a nested list could leak rows.)
- **Filters**: `filters` entries are `string | { field, match }`, `match` in `exact` (default), `any`, `range`, `contains`.
  Query parameters: `?f=v`, `?f=a&f=b`, `?fMin=` / `?fMax=` (inclusive, empty means no bound, a bad value is `400` with
  `field` = the parameter), `?fContains=`. A link field may be listed (exact or any only). The names `q`, `sort`,
  `limit`, `offset` and `<f>Min|Max|Contains` may not collide with a field.
- **Range is kind-driven**: `FieldKind.range?: "number" | "integer" | "date" | "datetime"`. number, integer and date
  declare it; a kind from p2/kinds (money, datetime) declares its own and needs no edit in the list code. Datetimes compare
  as ISO text.
- **Search**: `?q=` splits into at most 8 words; each word must be found (case-insensitive substring) in at least one
  search field. `ILIKE` on Postgres, `LIKE ... ESCAPE '\'` on SQLite; `%`, `_` and `\` are escaped, so they are text.
  `Resource.search?: { fields }`; when omitted the text title fields are searched, so **every list with a text title gets
  `?q=` by default**. That changed every golden and the pinned hashes in render-fastapi.test.ts and render-tests.test.ts,
  once, on purpose (both comment the reason).
- **Sort**: `Resource.sortable?: string[]`, `?sort=f` or `?sort=-f`; a field not listed is `400 { field: "sort" }`. Nulls
  last either way, text through `lower()`, and the list's default order breaks ties.
- **UI**: one FilterBar (`role="search"` when it holds a search box) with the search box (`<p>-search`), a From/To pair per
  range (`<p>-filter-<f>-min` / `-max`), a native `<select multiple>` for `any` filters (new contract component
  `MultiSelect`, in all three kits), a **Sort by** select, **Apply** and **Clear**. Store filter keys are the query
  parameters, so the list call sends them unchanged. A filtered-empty list says "No <plural> match these filters" and offers
  Clear. A link is a multi-select in the form and chips (badges in label order, separated by spaces) in tables and on the
  detail page.
- **Stepper site**: `<name>_search`, `<name>_filter_range`, `<name>_open_list` takes a list for an `any` filter,
  `{min, max}` for a range and `sort`; forms take a list for a link. Every action checks the rows that came back.
- **A target whose folder cannot be a UI name**: `target.json` may say `"ui": "libtags"` (UI names have no dash).
- **Left for later**: searchable (type-ahead) parent comboboxes for a ref with many parents; sorting by a column header
  click; saved filters; a link's own columns (a join row with attributes is a resource with two refs).
