# Plan: seeded-codegen v3 on the house stack

Status: proposal, 2026-11-30. Planning only, nothing built yet.

## Objective

An agent gets a request to build something. Instead of writing the code itself, it writes a **spec**: the
parameters for the codegen system. The generator turns that spec into the app's code, both the **backend**
(Express, zod, drizzle, including the database schema and migrations) and the **UI** (React with
panel-frame-ui). The **stepper** then checks the generated app from the request: that the UI works and that
it is really connected to the backend. The codegen system itself has no UI; "web adapter" below means the
part of the generator that *writes* UI code.

## The idea in one paragraph

v2 showed that a model filling a small spec, plus a deterministic generator, meets simple CRUD requests
as reliably as a plain agent at a tenth of the model cost. v2 emits its own zero-dependency server,
though, so its output looks like nothing in your real projects. v3 keeps the same loop but generates
**into the stack sky-brain already uses**: Express, zod and drizzle on the backend, and React 19 with
`panel-frame-ui` on the web. Each library becomes an *adapter* the generator writes against. The model
still writes only the spec. The aim is code a reviewer would accept into sky-brain without restyling.

The spec and typed model are language-neutral. TypeScript comes first because sky-brain is TypeScript;
a Python backend (FastAPI, Pydantic, SQLAlchemy and Alembic) follows as a second set of adapters from the
same spec, and the same React frontend talks to either.

## What sky-brain uses today (read from the repo)

| Layer | Library | Convention the generator must follow |
| --- | --- | --- |
| Validation | zod | `validate(schema, body)` throws `HttpError(400, "invalid_request", message, { field })` (packages/kernel/src/http/validate.ts) |
| HTTP | Express | One router per area (`projects-router.ts`, `goals-router.ts`), write limiter on POST |
| DB | drizzle-orm on Postgres / pglite | `pgTable` with shared helpers `id()`, `createdAt()`, `createdBy()` from `packages/db/src/columns.ts`; FKs with `onDelete` |
| Web | React 19 + Vite | One component file per page, `api.ts` client |
| UI kit | panel-frame-ui 0.2.5 | `Button` (primary, secondary, quiet, danger), `Card`, `Badge` (tone), `Alert`, `TextField` and `SelectField` (label, hint, error), `EmptyState`, `Skeleton`, `PageHeader`, `Dialog`, `ConfirmDialog`, `DashboardShell` |
| Quality gate | tsc, vitest, eslint, `pnpm health` (jscpd duplicates, knip unused exports) | Generated code must pass all of them |

Two things panel-frame-ui doesn't have: a table and a checkbox. List pages therefore use `Card` rows,
the way sky-brain's own pages do, and booleans use a native checkbox styled like `Field`. Phase 0 checks
whether that's acceptable or whether those components belong in panel-frame-ui instead.

## Architecture

```mermaid
flowchart LR
  R[Plain-English request] --> M[Model fills Spec v3]
  M --> V{validateSpec}
  V -- errors --> M
  V -- ok --> IR[Typed model / IR]
  IR --> A1[zod adapter]
  IR --> A2[drizzle adapter]
  IR --> A3[Express adapter]
  IR --> A4[panel-frame-ui adapter]
  A1 & A2 & A3 & A4 --> OUT[Generated files + generated tests]
  OUT --> G[Gate: tsc, vitest, eslint, pnpm health]
  G --> ACC[Independent acceptance: HTTP tests + stepper workflows, from the request]
```

### Spec v3 = v2 plus three things

1. **`ui` per resource**: which fields show in the list, which field becomes a `Badge` and its tone map,
   form field order, and labels and hints. Everything has a default, so a spec without `ui` still works.
2. **`scope`**: `workspace` adds `workspaceId` with a cascade FK and filters every query by the actor's
   workspace, as sky-brain's tables do. **`audit: true`** adds `createdBy()`.
3. **`enum` fields**: a closed set of strings. Becomes `z.enum`, a text column with a check constraint,
   a `SelectField`, and a `Badge` in lists.

### What each adapter emits for one resource

```mermaid
flowchart TB
  S[Resource in the IR] --> Z["shared/&lt;name&gt;.ts<br/>zod create, replace, update schemas<br/>+ z.infer types"]
  S --> D["db/&lt;name&gt;-schema.ts + migration<br/>pgTable with id(), createdAt(),<br/>unique index, FK onDelete, checks"]
  S --> X["server/&lt;name&gt;-router.ts<br/>Express router: validate(), drizzle queries,<br/>23505 to 409, 23503 to 409"]
  S --> W1["web/&lt;Name&gt;List.tsx<br/>PageHeader, Card rows, Badge,<br/>EmptyState, Skeleton, Alert"]
  S --> W2["web/&lt;Name&gt;Form.tsx<br/>TextField, SelectField, Button,<br/>field errors from zod"]
  S --> W3["web/api-&lt;name&gt;.ts<br/>typed client from the zod types"]
  S --> T["tests: vitest for schemas,<br/>API tests on pglite,<br/>stepper page objects + actions"]
```

Key choices:

- **zod is the single source of field rules.** The server validates with it, the form shows its field
  errors in `TextField error`, and the API client reuses its types. This replaces v2's hand-written checks.
- **The generated code owns the database.** It emits the drizzle tables, generates the migrations
  (`drizzle-kit generate`) and applies them at startup, so a fresh database is created from the spec with
  no hand-written SQL.
- **The database enforces what it can.** Unique and FK-restrict come from Postgres constraints, and the
  router maps error codes 23505 and 23503 to 409. That makes the rule hold even under concurrent writes,
  which v2's in-memory checks could not.
- **No duplicated code per resource.** `pnpm health` fails on jscpd duplicates, so shared logic (list
  paging, error mapping, the form shell) lives in one small hand-written runtime, and each resource emits
  only what differs.
- **Escape hatches.** A spec can name hooks (`beforeCreate`, `afterUpdate`, a custom action). The generator
  imports `<name>.custom.ts` if it exists and never overwrites it. Requests the spec can't express go
  there, so the result is visible instead of silently missing.
- **Adapters are versioned.** Each adapter pins its library version (`panel-frame-ui@0.2.5`) and has a test
  that renders every component it uses. A library upgrade that changes props fails that test, not the user.

### Frontend and backend checks with the stepper framework

Acceptance for both the UI and the API runs on [playwright-stepper-framework](https://github.com/hamilton-sky/playwright-stepper-framework),
not hand-written Playwright. Its split between *what* (JSON workflows) and *how* (page objects and glue actions)
matches the split this trial needs: acceptance must come from the request, never from the spec.

```mermaid
flowchart LR
  R[Request] --> WF["Stepper JSON workflows<br/>(the what: written from the request,<br/>or drafted with run --task)"]
  S[Spec v3] --> GEN[Generator]
  GEN --> APP[Generated app]
  GEN --> POM["poms/&lt;app&gt;/ page objects<br/>stepper/sites/&lt;app&gt;/ glue actions<br/>(the how: selectors only)"]
  WF --> RUN[Stepper engine, healing off]
  POM --> RUN
  RUN -- web domain: browser --> APP
  RUN -- http domain: API calls --> APP
  RUN --> REP[Report: every step proved it happened]
```

- **The generator also emits the "how".** It knows every page, field and button, so it writes the page objects
  and glue actions per resource (`items_open_list`, `items_create`, `items_delete`) following
  `docs/adding-your-app.md`. Page objects only find elements; every assertion lives in the request-based workflow,
  so the check stays independent of the spec.
- **Stable selectors.** Every generated control gets a label (panel-frame-ui `TextField` and `SelectField` take
  `label`) and a `data-testid`, so page objects look up by label first.
- **Self-healing off in the gate.** On generated code a broken selector is a generator bug, and healing would
  hide it. Healing stays available for hand-written apps.
- **Backend checks go through HTTP, not the database.** Add an `http` domain to the stepper following
  `stepper/sites/db/` (session, preflight, actions and config in one folder): send a request, assert the status
  and JSON body. One workflow can mix both, for example create an item in the UI, then `GET /items/:id` and
  check the API returns it. If the API answers correctly, the database did its job; the stepper never reads
  tables directly.
- **Two languages.** The stepper is Python and the generator TypeScript; CI installs both, and the gate calls
  `python stepper/main.py run <workflow> --ci`.
- **Both arms use the same flows.** In Phase 4 the plain agent's app gets hand-mapped page objects so the same
  request-based workflows judge both.

### Where the output goes

```mermaid
flowchart LR
  subgraph standalone[Phase 1-3: standalone template repo]
    T1[packages/shared] --- T2[packages/db] --- T3[apps/server] --- T4[apps/web]
  end
  subgraph sky[Phase 4: inside sky-brain]
    S1["packages/&lt;feature&gt;"] --- S2[apps/web/src/&lt;feature&gt;]
  end
  standalone -- same adapters --> sky
```

Generate into a small template that mirrors sky-brain's layout first, so trial runs can't break the real
app. Once the output passes sky-brain's own gate there, point the same adapters at the sky-brain repo.

## Phases

| Phase | What | Done when |
| --- | --- | --- |
| 0. Inventory | Read panel-frame-ui's types and sky-brain's helpers (columns.ts, validate.ts, HttpError, a router, a page). Write the adapter manifest: spec concept to library piece. Decide table and checkbox. | Manifest reviewed by you |
| 1. Backend adapters | zod, drizzle, Express emitters and the shared runtime. Gate: tsc, vitest, API tests on pglite, eslint, jscpd and knip. | The 5 trial tasks pass their 27 HTTP acceptance tests on the new backend |
| 2. Web adapters + stepper gate | List, form, detail and delete-confirm pages with panel-frame-ui; typed client. The generator also emits stepper page objects and glue actions; add an `http` domain to the stepper. Gate runs request-based stepper workflows with healing off, plus a screenshot per page. | Every page renders in light and dark, forms show zod errors, the stepper flows pass, and a person signs off on the look |
| 3. Escape hatches | Hooks, `*.custom.ts`, safe regeneration (custom files untouched; a spec change shows as a clean diff). | A spec change after a custom edit regenerates without losing the edit |
| 4. Trial on a sky-brain-style feature | Three requests: re-generate an existing sky-brain feature (Identities: `Hats.tsx` plus its API) to compare with the hand-written one, and two new small features. Both workflows, cheap and smart model. | Report with the metrics below |
| 5. Python backend | Second backend from the same spec: FastAPI routes, Pydantic models (in place of zod), SQLAlchemy tables and Alembic migrations (in place of drizzle). Same React frontend. | The **same** stepper workflows pass against the Python backend with no change |

## How we'll measure it (Phase 4)

| Metric | How |
| --- | --- |
| Meets the request | HTTP acceptance tests plus stepper JSON workflows written from the request only |
| Fits the house stack | Passes sky-brain's own `tsc`, eslint, `pnpm health` and vitest with no edits |
| Cleanup needed | Lines a reviewer changes before merging; compared with the hand-written Identities feature |
| Model cost and time | As in the first trial |
| Out-of-coverage handling | For a request the spec can't express: did the seeded arm say so (a hook stub, an error), or quietly drop the rule? |

The plain-agent arm gets the same sky-brain-shaped template and the same instructions, so it is judged on
house style too.

## Risks

- **panel-frame-ui is at 0.2.5.** Its props may change; the adapter test catches that, but each change
  costs generator work.
- **UI is where requests vary most.** Keep the spec to list, form and detail per resource. Anything
  bespoke goes through hooks or hand-written pages, or the spec will grow into a second programming language.
- **Generated code vs. the health gate.** jscpd and knip are strict. If the generator can't keep per-resource
  output free of duplicates, Phase 1 isn't done.
- **Two backends double the adapter upkeep.** That is why Python waits until the TypeScript output is proven.
- **sky-brain conventions beyond code.** Decision numbers, comment style and docs. The generator emits
  code comments in house style; docs stay human-written.

## Open decisions for you

1. Table and checkbox: use Card rows and a native checkbox, or add both to panel-frame-ui first?
2. Standalone template first (recommended), or generate straight into sky-brain?
3. Which existing sky-brain feature to re-generate for the comparison? Identities (`Hats.tsx`) is the
   proposal because it is a small, self-contained CRUD page.
