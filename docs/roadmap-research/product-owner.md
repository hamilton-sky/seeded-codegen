# Roadmap research: the product owner's view

Written 2026-12-04 for the roadmap in [BRIEF.md](BRIEF.md). It reads the spec language as it is today
(`src/http/spec.ts`, `src/model/`, [guide.md](../guide.md), [business-rules.md](../business-rules.md)), the 14
targets and their requests, the final trial ([REPORT-final.md](../../trial/REPORT-final.md)) and the
request-writing rules ([final-trial-requests.md](../../plans/final-trial-requests.md)). It proposes what to add to the
spec, in what order, and how to show that it worked.

All spec shapes below are proposals. They follow the house style: one plain-sentence validator message per problem,
written for the model to read and fix, and every new key added to `HOUSE_SPEC_JSON_SCHEMA`, `buildApiModel`, both
backend targets' `supports` lists (`src/model/features.ts`) and the book.

## 0. What the spec says today, and where the targets had to leave it

| Today | Keys |
|---|---|
| Field types | `string`, `number`, `integer`, `boolean` |
| String options | `format: "email" \| "date"`, `values` (1 to 50, a select), `unique`, `default`, `optional`, `immutable`, `readOnly` |
| Number options | `min`, `max` (inclusive), `default` |
| Lists | `filters` (exact match only), `sort` (one fixed field), `paginate` |
| Rules | state machines with guards on child counts, `whileParent`, `computed` formulas, `aggregates`, `owner`, `permissions`, `jobs`, `webhooks` |
| Storage | text, double precision, integer, boolean (Postgres via PGlite; SQLite on the Python backend) |

What the targets wrote by hand because the spec could not say it. This is the strongest evidence for what to add next:

| Target | Hand-written rule | Kind of rule the spec lacks |
|---|---|---|
| booking | `end` must be after `start` | cross-field rule |
| booking | no two active bookings of a room overlap | no-overlap (exclusion) constraint |
| hiring | one live application per candidate per role | conditional composite unique |
| hiring | hire only into a role that is open | a guard that reads the parent's state |
| courses | 400-level only for 3rd and 4th years | a rule that reads the parent's field |
| courses | at most 18 credits per student | a cap on a sum over siblings |
| freight | packages may not weigh more than the truck carries | a cap on a sum, against a parent field |
| freight | a 0 cm package was accepted | no `exclusiveMin` (trial finding) |
| inventory | archived items cannot change | archive / soft delete |
| orders | not enough stock | cross-resource effect (stays custom) |

Plus the reviewer findings that are product gaps, not CSS: no record title (UUID headings, the dropped Summary column),
machine copy (`incidentDate must not be blank`), long text breaking layouts, and unclear delete warnings.

---

## 1. Field types to add

### Decision: one `type` key, named the way a business owner thinks

Today the kind of a value is split over `type` and `format`. Low-code tools (Airtable, Retool, Notion) use one list
of field types, and agents write `"type": "text"` or `"type": "money"` unprompted. Proposal:

- `type` gains new values: `text`, `date`, `datetime`, `money`, `email`, `url`, `phone`, `tags`, `file`, `image`,
  `percent`, `time`, `duration`, `rating`, `color`.
- `format: "date"` and `format: "email"` stay accepted for old specs; `buildApiModel` turns them into `type: "date"` /
  `type: "email"`, and the spec checker warns "use type: date instead of format".
- `values` stays a key, not a type (a select is still a string with a fixed list).
- A target that does not render a type refuses the spec before writing, through `capabilityErrors`, as it does for
  business features today.

### All candidates, ranked

Value = how often it shows up in business-app requests and how much it hurts today. Effort = generator, both backends,
three UI kits, stepper POMs, generated tests.

| Rank | Type | Value | Effort | Why |
|---|---|---|---|---|
| 1 | `text` (long text, optional markdown) | High | Low | In half the requests (notes, cover note, summary); it is a reviewer complaint already; a textarea and clamping only |
| 2 | `datetime` | High | Medium | Appointments, shifts, SLAs, deadlines; `date` cannot express "10:30"; time zones are the effort |
| 3 | `money` | High | Medium | Prices in claims, orders, rental, inventory; today stored as `double precision`, so sums drift |
| 4 | `url` | Medium | Low | Links to tickets, docs, profiles; a check and a link |
| 5 | `phone` | Medium | Low | In hiring already as a plain string; a check and a `tel:` link |
| 6 | `tags` (multi-select) | High | Medium | Skills, labels, channels; today modelled as a child resource or a comma string |
| 7 | `file` / `image` | High | High | Receipts, damage photos, CVs, contracts; needs storage, upload and permissions |
| 8 | `percent` | Medium | Low | Discounts, tax, completion; removes the 0.15 versus 15 ambiguity |
| 9 | `time` (time of day) | Medium | Low | Opening hours, shift templates |
| 10 | `duration` | Medium | Medium | Estimates, time logged; display and input formats are the work |
| 11 | `rating` | Low | Low | An integer 1..N with stars; `integer` + `min`/`max` already covers the data |
| 12 | `color` | Low | Low | Labels, categories; rare in back-office apps |
| 13 | `geo` (point) | Low | High | A map component per kit, a map tile provider; rare in the target domain |

**Phase 2 picks (top 8):** `text`, `datetime`, `money`, `url`, `phone`, `tags`, `file`/`image`, `percent`. Many-to-many
(section 2) ships alongside them. `time`, `duration`, `rating`, `color` are cheap fillers for a later minor release;
`geo` waits for a request that needs it.

### The eight, in detail

#### 1. `text`: long text and markdown

```json
{ "name": "notes", "type": "text", "optional": true, "maxLength": 5000 }
{ "name": "description", "type": "text", "markdown": true }
```

| Aspect | Behaviour |
|---|---|
| Validation | String; `maxLength` defaults to 10 000 (plain `string` defaults to 200, see section 3); line breaks kept; NUL refused as today |
| DB column | `text` (Postgres), `TEXT` (SQLite) |
| API | A JSON string; markdown is stored as written, never as HTML |
| List | Not a column by default. If the resource has no other columns, one line, clamped with an ellipsis, full text on hover |
| Filter | Not filterable by exact match; included in search (section 2) by default |
| Form | Auto-growing textarea, 4 rows minimum, a counter when within 10% of `maxLength` |
| Detail | Full width row, `white-space: pre-wrap`, `overflow-wrap: anywhere`; markdown rendered through a sanitiser (no raw HTML, links `rel="noopener"`) |
| Spec checker | Warns when a `string` field is named `notes`, `description`, `body`, `comment`, `details`: "use type text" |

#### 2. `datetime`

```json
{ "name": "startsAt", "type": "datetime" },
{ "name": "endsAt",   "type": "datetime", "min": "now" }
```

| Aspect | Behaviour |
|---|---|
| Validation | ISO 8601 with a zone: `2031-04-10T09:30:00Z` or `+02:00`. A time with no zone is refused: "Starts at needs a time zone, e.g. 2031-04-10T09:30:00Z". Seconds optional, fractions cut to milliseconds |
| DB column | `timestamptz` (Postgres); ISO text in UTC (SQLite), so text order is time order |
| API | Always answered in UTC with `Z` |
| Where/guards/jobs | `"now"` as a value, as `"today"` is for dates; `{ "lt": "now" }` |
| App zone | New top-level `"locale": { "timezone": "Europe/London" }`; when absent, the viewer's browser zone. The zone is shown next to the input ("Times in London time") |
| List | `10 Apr 2031, 09:30` in the app zone; sortable; range filter (section 2) |
| Form | `datetime-local` input in the app zone, converted on submit |
| Detail | Full date and time plus a relative hint ("in 3 days") |

#### 3. `money`

```json
{ "name": "unitPrice", "type": "money", "currency": "EUR", "min": 0 }
```

| Aspect | Behaviour |
|---|---|
| Validation | A JSON number with no more decimals than the currency has (ISO 4217: EUR 2, JPY 0, BHD 3). `12.345` for EUR is refused, not rounded: "Unit price can have at most 2 decimals". Bounds as for numbers |
| DB column | `bigint` in minor units (Postgres), `INTEGER` (SQLite). The API keeps decimal numbers; the conversion is in the generated schema, so judges and agents keep writing `12.5` |
| Computed | `quantity * unitPrice` is money, rounded half-to-even to the minor unit, once, in the database expression. `money * money` and `money / money` are refused by the validator |
| Aggregates | `sum`, `min`, `max`, `avg` of money are exact (integer sums); `avg` rounds half-to-even |
| Currency | Phase 2: one fixed `currency` per field (or the app's `locale.currency` when left out). A per-row currency (`"currency": { "field": "currency" }`) is Phase 3; aggregates over it would need grouping |
| List | Right-aligned, tabular figures, `Intl.NumberFormat` (`€1,234.50`) |
| Form | A number input with the currency symbol as a prefix, `inputmode="decimal"` |
| Filter | Range |

#### 4. `url` and 5. `phone`

```json
{ "name": "website", "type": "url", "optional": true },
{ "name": "phone",   "type": "phone", "optional": true }
```

| Aspect | `url` | `phone` |
|---|---|---|
| Validation | `http` or `https` only, at most 2048 characters: "Website must be a web address starting with http:// or https://" | 7 to 20 characters of digits, spaces, `+ - ( ) .`, at least 7 digits: "Phone must be a phone number, e.g. +44 20 7946 0000". No country rules in Phase 2 |
| Stored | `text`, as written (trimmed) | `text`, as written; a digits-only copy for search |
| List | The host name as a link (`acme.com`), `target="_blank" rel="noopener"` | As written, a `tel:` link |
| Form | `type="url"` | `type="tel"`, `inputmode="tel"` |

#### 6. `tags`: several values in one field

```json
{ "name": "skills", "type": "tags", "values": ["go", "sql", "react"], "maxItems": 10 }
{ "name": "labels", "type": "tags" }
```

| Aspect | Behaviour |
|---|---|
| Meaning | With `values`, a multi-select from the list; without, free tags (lowercased, trimmed, 1 to 40 characters each) |
| Validation | A JSON array of strings, no duplicates (collapsed silently), `minItems`/`maxItems` (default max 20). "Skills: "rust" is not one of go, sql, react" |
| DB column | `text[]` with a GIN index (Postgres); JSON text (SQLite) |
| Filter | `?skills=go&skills=sql`: has all of them. The FilterBar is a multi-select |
| List | Chips, at most 3 then "+2" |
| Form | A combobox with chips; free tags offer the tags already used on this resource |
| Note | Use `tags` when the values are words. When each value is a record with its own fields, use a many-to-many ref (section 2) |

#### 7. `file` and `image`

```json
{ "name": "receipt", "type": "file", "accept": ["application/pdf", "image/*"], "maxSizeMb": 10, "optional": true },
{ "name": "photos",  "type": "image", "multiple": true, "maxItems": 6 }
```

| Aspect | Behaviour |
|---|---|
| API | Upload first: `POST /files` (multipart) answers `{ "id", "name", "size", "contentType" }`. The row's field holds the id (or an array of ids with `multiple`). `GET /files/:id` downloads with `Content-Disposition`; an image also has `/files/:id/thumb` |
| Permissions | A file is readable by whoever may read a row that holds it; an upload not attached within 24 h is deleted by a generated job |
| Validation | Type checked from the bytes, not the name; size limit; images up to 40 megapixels. "Receipt must be a PDF or an image" / "Receipt is 14 MB; the limit is 10 MB" |
| Storage | `FILES_DIR` (local disk, the default and what the trial uses) or `FILES_S3_BUCKET` env; a generated `files` table (id, name, size, type, sha256, storage key, uploadedBy, at) and a `text` column (or join table for `multiple`) |
| List | An icon and the file name; images as a 32 px thumbnail |
| Form | Drop zone plus button, progress, remove |
| Detail | Download link; images as a gallery |
| Effort | The highest of the eight: storage adapter, multipart on both backends, three kits, POM upload action |

#### 8. `percent`

```json
{ "name": "discount", "type": "percent", "max": 50 }
```

The value is the percentage as written: `15` means 15%. Default bounds 0 to 100 (`max` may raise it, e.g. 200 for
growth). Up to 2 decimals. Stored as `numeric(7,2)`. Shown as `15 %`, input with a `%` suffix. In formulas it stays
the number 15, so the agent writes `price * (1 - discount / 100)`; the book says so in one line.

### Cheap types for later (spec shapes only)

| Type | Shape | Stored | Shown |
|---|---|---|---|
| `time` | `{ "type": "time" }`, `HH:MM` | `time` / text | `09:30` |
| `duration` | `{ "type": "duration", "unit": "minutes" }`, an integer in `unit` | integer | `1 h 30 min`; input in hours and minutes |
| `rating` | `{ "type": "rating", "max": 5 }` | integer 1..max | stars, keyboard operable |
| `color` | `{ "type": "color" }`, `#rrggbb` | text | swatch + hex |
| `geo` | `{ "type": "geo" }`, `{ "lat", "lng" }` | two `double precision` | coordinates, map later |

---

## 2. Filters, search and many-to-many

### Filter shapes

`filters` keeps taking plain names (exact match, as today). An entry may also be an object:

```json
"filters": [
  "status",
  { "field": "incidentDate", "match": "range" },
  { "field": "claimedTotal", "match": "range" },
  { "field": "cause", "match": "any" }
]
```

| `match` | Field types | Query | Meaning | FilterBar |
|---|---|---|---|---|
| `exact` (default) | all scalar | `?status=draft` | equal | input or select |
| `any` | `values`, refs, `tags` | `?cause=theft&cause=weather` | one of | multi-select |
| `range` | number, integer, money, percent, date, datetime | `?incidentDate.gte=2031-01-01&incidentDate.lt=2031-02-01` | `gte`, `gt`, `lte`, `lt` (the `where` vocabulary) | "From" and "To" inputs |
| `contains` | string, text, email, url | `?holder.contains=smi` | case-insensitive substring | text input |

- A bad value is a 400 that names the parameter: "incidentDate.gte must be a date written YYYY-MM-DD".
- A parameter not declared is ignored, as today (a typo should not break a link someone bookmarked); the spec checker
  does the strict part.
- Filters, search, sort and page live in the URL, so a filtered list can be shared.
- `aggregates` and `computed` fields become filterable with `range` (a stored computed column is cheap; an aggregate
  filter is a subquery and is marked "slow on big tables" in the book).

### User-chosen sort

```json
"sort": { "field": "code", "caseInsensitive": true },
"sortable": ["code", "level", "credits", "createdAt"]
```

`?sort=-credits` (minus for descending), refused with 400 for a field not in `sortable`. Column headers become sort
buttons with `aria-sort`. `sort` stays the default order.

### Search

```json
"search": { "fields": ["summary", "notes", "holder"] }
```

| Aspect | Proposal |
|---|---|
| API | `GET /claims?q=hail roof`. Words are ANDed; each word matches a case-insensitive substring of any search field (or of the parent's title, for a ref field listed). Combines with filters and pagination |
| Why substring, not full-text | Users search for codes, plates and parts of names (`MATH-2`, `AB12`); stemming and stop words get these wrong. Full-text ranking matters past ~100 000 rows, beyond these apps |
| Postgres | `ILIKE` per word in Phase 2; a `pg_trgm` GIN index when the extension is available (check PGlite), else a sequential scan |
| SQLite | `LIKE` (case-insensitive for ASCII); FTS5 later |
| Default | When `search` is left out, the title field (section 4) is searched, so every list gets a search box |
| UI | A search box above the FilterBar, debounced 300 ms, with a clear button and "3 results for 'hail'" |
| Ref selects | The parent select becomes a combobox that searches the parent's title through `?q=`, 20 at a time. Today it loads every parent, which fails past a few hundred |
| Later | One search across every resource (a command palette), results grouped by resource |

### Many-to-many

A link that carries no data of its own: a candidate's skills, a session's speakers, a product's categories. A link with
data (a speaker's role in a session, a line's quantity) is a child resource with two refs, which the spec already
says, and the book must say so.

```json
{
  "name": "Session", "path": "sessions",
  "fields": [{ "name": "title", "type": "string" }],
  "refs": [
    { "resource": "Room", "field": "roomId", "onDelete": "restrict" },
    { "resource": "Speaker", "field": "speakerIds", "many": true, "onDelete": "unlink", "minItems": 1, "maxItems": 4, "nestedList": true }
  ]
}
```

| Aspect | Proposal |
|---|---|
| Storage | Join table `session_speakers (session_id, speaker_id)`, primary key on both, foreign keys both ways; deleting a session always deletes its links |
| `onDelete` (the other side) | `unlink` (default): deleting a speaker drops their links. `restrict`: 409 "Ada Lovelace still speaks at 2 sessions" |
| API, row | `speakerIds` is an array of ids in create, replace, update and every answer. PATCH with `speakerIds` replaces the whole set |
| API, one link | `PUT /sessions/:id/speakers/:speakerId` and `DELETE` the same, both idempotent, for "add me" buttons and big sets |
| API, other side | `nestedList: true` adds `GET /speakers/:id/sessions` |
| Validation | Unknown id: 400 "speakerIds[2] is not a speaker"; duplicates collapsed; `minItems`/`maxItems` with messages as in section 3 |
| Filter | `?speakerIds=<id>` (has this speaker); `match: "any"` works |
| Rules | `whileParent`, `permissions.update` apply to link changes; aggregates gain `count` over many-to-many links |
| UI form | Multi-select combobox of the other side's titles, searchable through `?q=` |
| UI list | Chips with titles, at most 3 then "+n" |
| UI detail | Chips linking to each speaker; the speaker's page lists their sessions |
| Stepper | `<name>_create` takes an array of titles for a many field |

---

## 3. Stricter limits

### Shapes

| Key | Applies to | Meaning | Validator refuses |
|---|---|---|---|
| `min`, `max` | number, integer, money, percent, duration | inclusive, as today | `min > max` |
| `exclusiveMin`, `exclusiveMax` | same | strict: `"exclusiveMin": 0` means "more than 0" | both `min` and `exclusiveMin`; `exclusiveMin >= max` |
| `multipleOf` | number, money, percent | e.g. `0.5` for half hours | `<= 0` |
| `min`, `max` | date, datetime | a date, a datetime, `"today"` or `"now"` | a value of the wrong kind |
| `minLength`, `maxLength` | string, text, email, url, phone | characters (code points), counted after trimming | `minLength > maxLength`, `maxLength > 10000` for string |
| `pattern` + `patternHint` | string | a regular expression the whole value must match, and the example shown in the message | a pattern without `patternHint`, a pattern that does not compile in both JS and Python `re`, lookbehind, backreferences, more than 200 characters |
| `minItems`, `maxItems` | tags, many refs, multiple files | count of items | `minItems > maxItems` |
| `rules` | resource | cross-field rules, below | see below |

Defaults that change behaviour: a `string` with no `maxLength` gets 200 (long values break lists, and 200 covers names,
titles and codes), `text` gets 10 000. The spec checker warns on every `number` or `integer` with no bounds at all,
the trial's request checklist item turned into a check: "Package.lengthCm has no bounds; can it be 0 or negative?".

```json
{ "name": "lengthCm", "type": "number", "exclusiveMin": 0, "max": 2000 },
{ "name": "code", "type": "string", "unique": true, "pattern": "^[A-Z]{2,5}-[0-9]{3}$", "patternHint": "MATH-201" },
{ "name": "summary", "type": "string", "minLength": 5, "maxLength": 120 }
```

The checks are written into zod and Pydantic and also as database `CHECK` constraints, named
`<table>_<field>_<rule>`, so a hook or job cannot write a value the API would refuse.

### Cross-field rules

The shape reuses `where` and adds a field reference as a value: `{ "field": "start" }`. `when` makes a rule
conditional, which also covers "required when".

```json
"rules": [
  { "require": { "end": { "gt": { "field": "start" } } },
    "message": "End must be after the start", "field": "end" },
  { "when": { "recommendation": "partial" }, "require": { "amount": { "not": null } },
    "message": "Give an amount for a partial payment", "field": "amount" },
  { "require": { "discount": { "lte": { "field": "maxDiscount" } } },
    "message": "Discount can be at most the product's maximum discount", "field": "discount" }
]
```

- Checked on create and on every write against the row as it will be stored: a PATCH that sends only `end` is
  compared with the stored `start`.
- A rule that names an empty optional field is skipped, as a SQL `CHECK` is (write `{"not": null}` to require it).
- Comparisons only between fields of the same kind (date with date, money with money); the validator refuses
  others: "Booking rule 1 compares end (date) with capacity (integer)".
- Written as a `CHECK` constraint as well when every field is on the row.
- Phase 2 stops at the row's own fields. Rules over the parent or siblings (credits cap, truck weight) are section 5's
  item 5.

### Error messages

Every message starts with the field's label (the same label the form shows), says what is allowed and, where it helps,
what was sent. The JSON answer keeps `error` (the first message, as today, so judges and POMs do not change) and adds
`fields`, so the form can put each message next to its control:

```json
{ "error": "Length must be more than 0", "fields": { "lengthCm": "Length must be more than 0" } }
```

| Check | Message today | Proposed message |
|---|---|---|
| required | `incidentDate must not be blank` | `Incident date can't be empty` |
| `min` | `quantity must be at least 1` | `Quantity must be at least 1` |
| `exclusiveMin` | none | `Length must be more than 0` |
| `max` / `exclusiveMax` | `level must be at most 499` | `Level must be at most 499` / `Discount must be less than 100` |
| `multipleOf` | none | `Hours must be in steps of 0.5` |
| `minLength` | none | `Summary must be at least 5 characters` |
| `maxLength` | none | `Summary can be at most 120 characters (this one has 134)` |
| `pattern` | none | `Code must look like MATH-201` |
| date `min` | none | `Start can't be before today` |
| `values` | `cause must be one of accident, theft, weather, other` | `Cause must be one of: accident, theft, weather, other` |
| `unique` | (409) | `Another policy already has the number P-1001` |
| ref | (400) | `There is no policy with that id` |
| rule | none | the rule's `message`, required by the validator |
| `minItems` | none | `Pick at least 1 speaker` |

The messages are generated from labels (section 4 of the UI work), so the same list serves both backends and every
kit. Field labels can be overridden per field (`"label": "Cover limit"`), which this proposal also adds; the
default stays the split, capitalised name.

---

## 4. The record title

### Spec key

```json
{ "name": "Claim", "path": "claims", "title": "summary", ... }
{ "name": "Student", "path": "students", "title": ["fullName"], "subtitle": "email", ... }
{ "name": "Shipment", "path": "shipments", "title": ["reference", "destination"], ... }
```

- `title`: a field name, or a list of 1 to 3 field names joined by " · " (empty parts skipped). The fields must be
  string-like (`string`, `email`, `phone`, a `values` field, a `date`) or a ref (which uses the parent's title).
  `text`, `file`, `tags` and `money` are refused: "Claim.title: notes is long text; pick a short field such as
  summary".
- `subtitle` (optional): one field shown under the title in lists, selects and the detail header.
- The validator warns, does not refuse, when a title field is optional: an empty title falls back as below.

### Default when absent

`displayField` (`src/web/render-pages.ts`) today takes the first required string field that is not a ref. That is a
fair guess (it is `summary` for claims), but nothing makes the list show it: in run 2 the claims list dropped the
Summary column and rows linked on "accident", and resources with no such field fall back to the UUID. The fix is both a
better guess and a rule that the title is always shown (table below). Proposed order, stopping at the first that
exists:

1. A required field whose name is one of `title`, `name`, `fullName`, `summary`, `subject`, `headline`, `label`,
   `code`, `number`, `reference`, `sku`, `plate`, `email`.
2. The first required `unique` string field.
3. The first required `string` field that is not a ref, has no `values`, is not a date and is not `text`.
4. A generated name: `Shipment 3F2A1C` (resource label and the first 6 characters of the id, upper case). Never a full
   UUID.

The spec checker warns when the default fell to 3 or 4: "Shipment has no title; set title to the field people call
a shipment by".

### Where the title shows

| Place | Today | With a title |
|---|---|---|
| List | The heuristic column, sometimes dropped | Always the first column, the row's link, never wraps (ellipsis at 40 characters, full on hover) |
| Detail page | UUID in the `<h1>`, wrapping over four lines | Title as the `<h1>`, subtitle and status badge beside it, id in a small "ID" row with a copy button |
| Browser tab | App name | `MATH-201 · Courses · <App>` |
| Breadcrumbs | none | `Policies › P-1001 › Claims › Hail damage to roof` |
| Ref columns and fields | Parent title (heuristic) or id | Parent title, linked |
| Ref selects | All parents by heuristic | Searchable combobox of titles, subtitle as the second line |
| Delete dialog | Generic | `Delete claim "Hail damage to roof"? Its 3 items and 1 assessment are deleted with it. This can't be undone.` (counts from `cascade` children) |
| Success messages | Generic | `Claim "Hail damage to roof" submitted` |
| Errors about a row | Generic | `Ada Lovelace still speaks at 2 sessions` |
| Audit log, search results, webhooks | none | The title at the time of the event, stored with it |

---

## 5. What business apps need that the spec cannot say

Already in the spec, so not on this list: single-field `unique`, static `default`, `computed`, `aggregates`, state
machines with guards, roles and owner, jobs, webhooks.

### Top 10

| # | Feature | Evidence | Proposed spec shape | Value | Effort |
|---|---|---|---|---|---|
| 1 | **Composite, conditional unique and no-overlap** | booking overlap, hiring "once per role": both in hooks | `"uniqueTogether": [{ "fields": ["candidateId", "openingId"], "where": { "stage": { "not": { "in": ["rejected", "withdrawn"] } } }, "message": "This candidate already has a live application for this role" }]`; `"noOverlap": { "from": "start", "to": "end", "per": ["roomId"], "where": { "status": "active" }, "message": "The room is already booked for some of these dates" }` | Very high: the most common rule written by hand | Medium: partial unique indexes; overlap as an exclusion constraint where available, else a locked check in the transaction |
| 2 | **Parent-aware limits** | freight weight cap, courses 18 credits and 400-level rule, hiring "only into an open role" | Guards on child writes: `"limits": [{ "sum": "weightKg", "per": "shipmentId", "max": { "parent": "truck.capacityKg" } }]` and `"rules"` with `{ "parent": "student.year" }` references; guards reading the parent's state | High: the rest of what hooks do in the targets | High: joins in rule checks, both backends, race safety |
| 3 | **Human record numbers** | Every request names "our reference", "policy number" and leaves it to the user to type | `"sequence": { "field": "number", "prefix": "CLM-", "pad": 5, "yearly": true }` gives `CLM-2027-00042`, server-set, unique | High: record identity, invoices, phone calls | Low: a counter table per sequence, in the write's transaction |
| 4 | **Archive** (soft delete) | inventory's hand-written archive; courses' archived state | `"archive": true`: `archivedAt`, `POST /:id/archive` and `/restore`, lists hide archived unless `?archived=include`, archived rows refuse writes (409), new children cannot point at an archived parent, delete stays for `permissions.delete` | High: people are afraid of delete | Low |
| 5 | **Assignee and "mine"** | claims adjuster, helpdesk agent, work orders; today only the creator (`owner`) | `{ "name": "assigneeId", "type": "user", "optional": true, "role": ["agent"] }`; filter value `me` (`?assigneeId=me`); a rule token `"assignee"` in permissions; a "My claims" list in the nav | High | Medium: needs a users list (Phase 3 login gives it; until then the ids seen in headers) |
| 6 | **CSV export and import** | hiring "lives in spreadsheets", freight "a whiteboard"; every move off spreadsheets starts with import | `"csv": { "export": true, "import": true }`; `GET /claims.csv` with the list's filters; `POST /claims/import` with `?dryRun=true` answering per-row errors; import is all or nothing; refs matched by parent title | High: adoption blocker | Medium |
| 7 | **Audit log and record history** | claims and hiring are regulated in real life; no target can answer "who approved this" | Phase 3 contents below; Phase 2 can ship a per-record "History" list from the webhook outbox, which already records every event | High for trust | Medium (outbox is there) |
| 8 | **Attachments** | claims photos, hiring CVs | The `file`/`image` type (section 1), plus `"attachments": true` on a resource for an open list of files per row | High | High |
| 9 | **Comments and activity** | helpdesk, claims, hiring write-ups are half comments | `"comments": true`: a `comments` child (author, at, text as markdown, edit own for 15 min), shown as a thread under the detail page, interleaved with transitions from history | Medium | Low once 7 exists |
| 10 | **Notifications to people** | "tell our payments system" is a webhook; "tell the adjuster a claim was assigned" cannot be said | `"notify": [{ "on": "Claim.submit", "to": ["role:adjuster"], "subject": "Claim {number} was sent in" }]`, recipients `owner`, `assignee`, `role:<name>`; email through `SMTP_URL`, sent from the outbox; in-app bell later | Medium | Medium |

### Also considered, below the line

| Feature | Why lower now |
|---|---|
| Dynamic defaults (`"default": "today"`, `"now"`, `"me"`) | Cheap and useful; do it with `datetime` as a small item, not a roadmap line |
| Separation of duty (`"notOwner"` in a rule: the person who submitted can't approve) | Cheap; add with item 5's rule tokens |
| n-of-m approvals | Guards on child counts already express "two passes"; a dedicated shape adds little |
| Dashboards, saved views | Covered by Phase 2 layouts (dashboard home); saved views need users |
| Bulk edit and bulk transitions | Useful at scale; the list already has "Delete selected" to extend |
| Recurring records | Rare in the targets; a custom job covers it |
| Localisation of the UI | Needed for non-English customers; messages generated from labels make it possible later |
| Data retention and erasure | Needed for personal data in Europe; ties to audit log design |
| Per-row currency | After `money` proves itself |

---

## 6. Phase 3 product scope

### 6.1 Real login

**Recommendation: server-side sessions with a cookie, not JWT, for the app's own UI.** The UI is served by the same
app, so a cookie needs no token handling in the browser; a session row can be revoked at once (sign out everywhere,
disable a user), which a JWT cannot without a deny list. Bearer tokens are only for machine clients, as personal API
tokens.

```json
"auth": {
  "roles": ["adjuster", "finance", "manager"],
  "login": { "methods": ["password", "oidc"], "signup": "invite", "adminRole": "manager" }
}
```

| Part | Proposal |
|---|---|
| Methods, in build order | 1. `password` (argon2id, 12+ characters, checked against a short common-password list). 2. `oidc` (one generic provider from `OIDC_ISSUER`, `OIDC_CLIENT_ID`, `OIDC_CLIENT_SECRET`; covers Google, Microsoft Entra, Okta). 3. `magic-link` (one-time, 15 minutes, needs `SMTP_URL`) |
| Signup | `invite` (default: an admin invites by email and role), `open`, or `domain:acme.com` (OIDC users from that domain join with no role) |
| Sessions | `sessions` table (id hash, user, created, last seen, expires, user agent); cookie `HttpOnly; Secure; SameSite=Lax`; 12 h idle, 30 day absolute; rotated on sign-in |
| CSRF | SameSite plus an `Origin` check on every non-GET |
| API tokens | `POST /me/tokens` gives a token shown once, stored hashed, with an expiry and the user's role |
| Users | Generated `users` table and admin pages: invite, change role, disable, reset password |
| Proxy mode | `"login": "proxy"` keeps today's `x-user-id` / `x-user-role` headers, for apps behind an identity proxy |
| Abuse | 5 failed sign-ins per account per 15 min, then a delay; every sign-in and failure goes to the audit log |

MVP acceptance criteria:

- [ ] A spec with `login.methods: ["password"]` builds on both backends and passes the gate; the generated tests cover
      sign-in, sign-out, a wrong password (401, same message for unknown user), a disabled user and an expired session.
- [ ] No route but `/auth/*` and the UI's sign-in page answers without a session; existing permission tests pass
      unchanged with the session in place of the headers.
- [ ] The cookie has `HttpOnly`, `Secure` (outside localhost), `SameSite=Lax`; a cross-origin POST is refused (403).
- [ ] Disabling a user ends their sessions within one request.
- [ ] Passwords are argon2id; no password or token is ever written to logs, webhooks or the audit log.
- [ ] OIDC sign-in works against a local mock issuer in CI (code flow with PKCE, `state` and `nonce` checked).
- [ ] The stepper has a `<name>_sign_in` action; every trial workflow that needs a user uses it.

### 6.2 Workspaces (multi-tenancy)

**Recommendation: one database, a `workspaceId` on every row, scoped by the generated code, with Postgres row-level
security as a second lock.** Schema per tenant multiplies migrations; database per tenant is for regulated customers
and can come later. Business apps are small per workspace, so one schema scales far enough.

```json
"tenancy": { "mode": "workspace", "shared": ["Currency"] }
```

| Part | Proposal |
|---|---|
| Data | Every resource but those in `shared` gets `workspaceId` (server-set from the session's current workspace, never from the body). Every query, unique index, sequence and aggregate includes it |
| Members | `memberships (userId, workspaceId, role)`: roles are per workspace. A user may belong to several and switches in the UI |
| Refs | A ref to a row of another workspace is "unknown" (400), never a leak |
| Not found | A row of another workspace is 404, exactly as a missing one |
| Admin | Create workspace, invite members, change roles, leave; deleting a workspace is an archive with a 30-day grace, then a job erases it |
| Defense | Postgres RLS policies on `current_setting('app.workspace_id')`, set per transaction; SQLite relies on the generated scoping and the tests |

MVP acceptance criteria:

- [ ] For every resource, generated tests prove: a member of workspace A gets 404 for B's id on get, update, delete,
      transitions and nested lists; A's lists, searches, CSV exports and aggregates never include B's rows.
- [ ] A `unique` field is unique per workspace (two workspaces may both have policy P-1001).
- [ ] Sequences count per workspace.
- [ ] A user with role `manager` in A and `adjuster` in B gets each role's rights only in that workspace.
- [ ] With RLS on, a deliberately unscoped query in a test hook still returns no foreign rows.
- [ ] Webhooks and audit entries carry `workspaceId`.

### 6.3 Audit log

| Column | Contents |
|---|---|
| `id`, `at` | uuid, `timestamptz` |
| `actor` | user id, role and workspace at the time; `system` for jobs; `import` for CSV imports |
| `via` | `ui`, `api`, `job:<name>`, `import`, `webhook-retry` |
| `requestId` | the request's id, also in the response header, so a support ticket can quote it |
| `resource`, `rowId`, `rowTitle` | what was touched, and its title at the time |
| `action` | `create`, `update`, `delete`, `archive`, `restore`, a transition or action name, a counter, `link`/`unlink`, `sign-in`, `sign-in-failed`, `permission-denied` |
| `changes` | `{ "field": [before, after] }` for the fields that changed; fields marked `"sensitive": true` recorded as `"changed"` with no values; files as names |
| `ip`, `userAgent` | for sign-ins only |

Rules: written in the same transaction as the change (a write that is undone leaves no entry); append-only (no route
to change it, a database trigger refuses `UPDATE`/`DELETE`); readable at `GET /audit?resource=&rowId=&actor=&from=&to=`
by the `adminRole`, and as a "History" tab on each detail page for whoever may read the row; kept for `AUDIT_DAYS`
(default 400, a year plus a quarter).

MVP acceptance criteria:

- [ ] Every generated write route, transition, counter, action and job produces exactly one entry, proven by generated
      tests; a refused write (400, 409) produces none; a refused permission (403) produces a `permission-denied` entry.
- [ ] A hook's or effect's extra writes are recorded under the same `requestId`.
- [ ] `UPDATE audit_log` fails at the database.
- [ ] The detail page shows history in words: "Ann (adjuster) moved the claim from submitted to in review, 2 hours ago".

### 6.4 Safe migrations for apps in use

Edit mode already patches the spec and regenerates. For an app with real data, the generator must also know what a
change does to existing rows. Every spec change is classified, and the classification decides what happens.

| Class | Examples | What the generator does |
|---|---|---|
| Safe | new optional field, new field with a default, new resource, new filter, new transition, wider bounds, new `values` entry | Migrate, no question |
| Needs data | make a field required, add `unique`, narrow `values`, tighter bounds, new rule, new ref that is required | **Preflight** against the live database: count rows that would break. None: migrate. Some: refuse with the count and five examples, and ask for a backfill |
| Rename | field, resource, `values` entry | Read from the patch: a JSON Patch `move` is a rename (`ALTER ... RENAME`), never drop and add; a `values` rename rewrites the rows |
| Destructive | drop a field or resource, change a type, remove a `values` entry in use | Refused unless the patch carries `"allowDataLoss": "<reason>"`; a backup (`pg_dump` / SQLite file copy) is taken first and its path printed |

Expand and contract for a required field with no default, so the old version keeps working during a deploy:

1. Expand: add the column nullable, backfill (`"backfill": { "value": "normal" }` or `{ "from": "otherField" }`), deploy
   code that writes it.
2. Contract: once every row has a value, set `NOT NULL`. The generator emits both migrations and the second one checks
   before it applies.

MVP acceptance criteria:

- [ ] A fixture database per target with 1 000 seeded rows; every row of the class table has a test that applies the
      change and checks the outcome (migrated, refused with counts, renamed with data kept, refused as destructive).
- [ ] A rename keeps every value and every ref; old and new name never exist together.
- [ ] A refused migration changes nothing (one transaction, or nothing run).
- [ ] The plan is printed before applying, one line per change with its class: `rename Policy.holder -> holderName (keeps 1 000 values)`.
- [ ] Both backends: drizzle-kit and Alembic produce the same plan from the same spec diff.

### 6.5 Adopting existing apps

Follows [existing-apps.md](../existing-apps.md): drizzle and OpenAPI first, since our own output is both, then Postgres
introspection for anything else on Postgres.

| Source | Maps to the spec | Reported as not adopted |
|---|---|---|
| Columns | `text`/`varchar(n)` to `string` with `maxLength`, `numeric(p,2)` to `money` (asks for the currency), `timestamptz` to `datetime`, `date`, `boolean`, `integer`, `jsonb` to not adopted | jsonb, arrays other than text, custom types |
| Constraints | foreign keys to refs (`ON DELETE CASCADE` to `cascade`, others to `restrict`); unique to `unique` or `uniqueTogether`; simple `CHECK (x > 0)` to bounds; Postgres enums and `CHECK (x IN (...))` to `values` | other `CHECK`s, triggers, views |
| OpenAPI | `components.schemas` to fields with formats; CRUD paths to `operations`; query parameters to filters; `POST /x/{id}/<verb>` to custom actions, flagged | non-CRUD endpoints (kept, listed) |
| Naming | snake_case tables to PascalCase resources, columns to camelCase with a column map, so existing names stay in the database | |

The importer writes the spec, an **adoption report** (each table and column: mapped, mapped with a guess, or not
adopted, with the reason) and `.codegen-keep` for every existing file. The first build after adopting emits no
migration: the spec must match the database exactly, checked by a drift check.

MVP acceptance criteria:

- [ ] Round trip: importing the drizzle schema of every generated target gives a spec that builds to the same
      database schema (zero migration), for all targets.
- [ ] Three outside schemas (one Prisma example, one hand-written Express + Postgres app, one OpenAPI-only service)
      import to a valid spec; the report lists every unmapped column; nothing is silently dropped.
- [ ] Adopting changes no existing table and no existing file; the drift check fails if anyone edits the database by
      hand afterwards.
- [ ] Adding a resource to an adopted app through edit mode works end to end on one of the outside apps.

---

## 7. The bigger trial

### Apps

Fifteen, very unlike the current targets (no orders, inventory, rentals, courses, hiring, claims or freight), chosen
so that together they need every Phase 2 type and most of the top-10 features. Twelve are the trial; three are
reserves in case a request fails its review. Each is written to the rule in
[final-trial-requests.md](../../plans/final-trial-requests.md): the contract as a short list, the logic in the owner's words.

| # | App | One-line request (owner's voice) | Stresses |
|---|---|---|---|
| 1 | Clinic appointments | "Patients book 15 to 60 minute slots with a practitioner; nobody is double-booked, and reception sees today's list in our local time." | datetime, time zone, no-overlap, phone |
| 2 | Expense reports | "Staff file expenses with a receipt photo; a manager who isn't the claimant approves; finance exports the approved ones each month." | money, image, separation of duty, CSV export |
| 3 | Vendor contracts | "Keep every supplier contract with its value, PDF and end date, and warn the owner 60 days before it renews." | money, file, date range filter, notifications |
| 4 | Facilities work orders | "Anyone reports a broken thing with a photo; we assign it to a technician, who must close urgent ones within 4 hours." | assignee, image, datetime SLA, comments, search |
| 5 | Conference planner | "Sessions have one or more speakers and a room and time slot; a room never hosts two sessions at once." | many-to-many, datetime, no-overlap, long text |
| 6 | Restaurant menu costing | "Each dish is made of ingredients in quantities; show its cost and margin, and warn when the margin drops under 65%." | money, percent, computed, child with two refs |
| 7 | Volunteer rota | "Volunteers sign up for shifts, each shift has a cap, and nobody works two shifts that overlap." | datetime, capacity cap, no-overlap per person, phone |
| 8 | Lab sample tracking | "Every sample gets a number like S-2027-00042; we record who handled it and when, and storage temperature must stay below 8 degrees." | sequence, exclusiveMax, audit history, archive |
| 9 | Grant review panel | "Applicants submit a proposal; three reviewers score it 1 to 10, nobody reviews their own organisation, and the panel sees the average." | long text/markdown, rating, rules, aggregates |
| 10 | Fleet mileage log | "Drivers log fuel and odometer readings; a reading can't be lower than the last one for that van; import last year's spreadsheet." | exclusiveMin, cross-row rule, CSV import, range filters |
| 11 | IT assets and licences | "Every laptop has a serial number and a person it's assigned to; a licence has a seat count we can't exceed." | unique, assignee, parent-aware cap, url, warranty date |
| 12 | Customer feedback inbox | "Feedback comes in with a 0 to 10 score and free text; we tag it, search it, and see the average score by tag." | tags, search, text, rating, aggregates |
| 13 (reserve) | Property lettings | "Each flat has leases that can't overlap, a monthly rent and a deposit; tenants report repairs." | money, date ranges, no-overlap, archive |
| 14 (reserve) | Content calendar | "Posts have a channel or several, a publish time, markdown copy and a link; an editor approves before it goes out." | tags, datetime, markdown, url, state machine |
| 15 (reserve) | Donation CRM | "Donors give one-off or monthly; each gift gets a receipt number, and we export a year's gifts per donor." | money, sequence, CSV export, aggregates |

Design: 12 apps x 2 arms (plain, codegen) x 2 models x 3 runs = 144 builds. At run 2's cost (about $1.10 per build
on average) that is about $160; set the cap at $250. Each request is reviewed against its acceptance tests before the
run (who may edit each resource, a bound on every number, optional fields marked), and the request checklist is
committed with the trial.

### Metrics

| Metric | How | Why |
|---|---|---|
| Acceptance pass rate | Tests written from the request, per app; median and min of 3 runs | Correctness, the primary axis |
| UI workflow pass | One stepper workflow per app, healing off | The app works through its screens |
| Fits the stack | Type-check, own tests, build, requested kit/theme | It is the app that was asked for |
| Design-of-logic rubric | Facts about behaviour per app (`*.rubric.json`), both arms | The agent designed the rules, not just transcribed them |
| Design score | Below | The reviewers' axis |
| Cost and time | Model spend, wall time, per app; p50 and p90 | The tail (courses' $3.69) matters for budgets |
| Retries | Validator rounds, gate rounds, finish-gate rounds | Where the agent struggles |
| Custom code | Lines in custom files per app | Lower means the spec said more; tracks Phase 2's value directly |
| Spread | Max minus min of the 3 runs, per metric | Predictability, which the PO cares about more than the mean |
| Silent success | Cells reporting ok with acceptance below 50% or nothing built | Must be 0 for the codegen arm |
| New-feature use | Which Phase 2 types and keys each spec used, and whether used correctly | Shows whether the book teaches them |

### The design score and its place in the verdict

- **Rubric:** 8 criteria, each 0 to 4: record identity (titles, no UUIDs), hierarchy and density, copy (human
  messages, labels), destructive actions (weight, names the record, says what else is deleted), long text and
  overflow, phone layout (menu, no horizontal scroll), accessibility (nav landmark, labels, contrast, focus; axe
  violations counted), and fit to the requested kit, theme and character.
- **Scoring:** on a fixed screenshot set per app (list, detail, form with errors, delete dialog, phone list; light and
  dark). Two independent model reviewers with the rubric, blind to the arm, plus a person scoring a random 20%;
  disagreements over 1 point on a criterion go to the person.
- **Hard checks, not scored:** horizontal overflow at 375 px, axe serious or critical violations, text cut without an
  ellipsis. Any of these fails the cell's design outright, as the Phase 2 finish gate should already have caught it.
- **Place in the verdict:** a separate axis, reported beside correctness, never averaged into it, so a pretty app with
  a broken rule cannot pass and a correct app cannot hide ugly screens. The verdict reads in this order:
  1. correctness (acceptance and workflows) must meet the bar;
  2. then design must meet its own bar;
  3. then cost, time and spread decide between arms that pass both.

Bars for calling Phase 2 done, with codegen and the strong model:

| Bar | Target |
|---|---|
| Acceptance, median over apps | >= 95%, no app under 85% in any run |
| UI workflows | >= 11 of 12 in at least 2 of 3 runs |
| Fits the stack | 12 of 12 in every run |
| Design score, median | >= 3.0 of 4, no criterion under 2 on any app, and at least level with the plain strong arm on half the apps |
| Cost | median <= $1.50 per app, p90 <= $3 |
| Silent success | 0 |
