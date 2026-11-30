# What we are building

A code generator that an AI agent drives with a **spec** instead of writing code itself, plus a checker
that proves the generated app does what was asked.

## The loop

```mermaid
flowchart LR
  R[Request: build me X] --> A[Agent writes a spec]
  A --> V{Spec valid?}
  V -- no, plain-word errors --> A
  V -- yes --> G[Generator]
  G --> B[Backend code<br/>Express + zod + drizzle<br/>schema + migrations]
  G --> U[UI code<br/>React + panel-frame-ui]
  G --> P[Stepper page objects]
  B & U --> APP[Running app]
  R --> W[Stepper workflows<br/>written from the request]
  W & P --> S[Stepper engine]
  S -- browser --> APP
  S -- HTTP --> APP
  S --> OK[Pass / fail report]
```

1. **Request.** Someone asks an agent to build a feature, for example "an inventory page where I can add
   items and adjust stock".
2. **Spec.** The agent does not write code. It fills in a small, typed spec: resources, fields and their
   rules, operations, lists and forms. A validator checks it and sends plain-word errors back until it is right.
3. **Generate.** The generator turns the spec into the app's code, the same output every time:
   - **Backend**: Express routes, zod validation, drizzle tables, and the migrations that create the database.
   - **UI**: React pages built with panel-frame-ui (list, form, detail, delete confirm), wired to the backend.
   - **Checker glue**: page objects and actions for the stepper, so it can find every page and field.
4. **Check.** The [stepper framework](https://github.com/hamilton-sky/playwright-stepper-framework) runs
   workflows written **from the request, not the spec**. It drives the UI in a browser and calls the backend
   over HTTP, so it proves both that the UI works and that it is really connected to the backend.

The codegen system itself has no UI. "UI adapter" means the part of the generator that writes UI code.

## Why

The first trial ([trial/REPORT.md](../trial/REPORT.md)) showed that a model filling a spec meets simple CRUD
requests as reliably as a plain coding agent, at about a tenth of the model cost and with identical output
every time. The next step is to generate full apps (backend and UI) from many different requests, and prove the
output is correct across all of them. The first library set is Express, zod, drizzle, React and
panel-frame-ui (our own copy, `hamilton-sky/hamilton-sky-panel-frame-ui`, with Table, Checkbox, TextArea,
Pagination, DescriptionList, Form and FilterBar added); the spec itself is library- and language-neutral.

## How we test it: many targets, not one

The generator is a general tool, so it is tested against a **folder of different sample projects**, each
with its own requests and its own stepper workflows written from those requests:

```
targets/
  todo/          small list + form, booleans
  inventory/     unique SKU, stock that can't go below zero
  blog/          authors and posts, nested lists, restricted delete
  booking/       dates, overlapping-booking conflicts
  realworld/     the public RealWorld (Conduit) spec, checked by its official API test suite
  sky-brain-ids/ sky-brain's Identities feature, compared with the hand-written version
```

Each target is a small project the generator writes into, builds and runs. A bad generation only breaks
that target. Comparisons come from outside our own code where possible: **RealWorld** has a public spec,
hundreds of hand-written implementations and an official API test suite; **TodoMVC** is a common small UI
reference; sky-brain's Identities is one comparison from our own code.

## What it is not

- Not a general app builder. The spec covers CRUD-shaped features: resources, lists, forms, relations.
  Anything bespoke goes into hand-written `*.custom.ts` files the generator never overwrites.
- Not checked by its own tests alone. Generated tests prove the code matches the spec; only the stepper
  workflows written from the request prove it matches what was asked.

## Build order

| Phase | Builds | Done when |
| --- | --- | --- |
| 0 | Adapter manifest: spec concept to library piece ([adapter-manifest.md](adapter-manifest.md)) | Reviewed |
| 1 | Backend generator (Express, zod, drizzle, migrations) + the `targets/` folder | The 5 trial tasks pass their 27 HTTP acceptance tests |
| 2 | UI generator (using our panel-frame-ui copy) + stepper page objects + stepper `http` domain | Stepper workflows pass in the browser and over HTTP |
| 3 | Escape hatches (`*.custom.ts`, safe regeneration) | Regenerating keeps custom edits |
| 4 | Run every target in `targets/` (incl. RealWorld and sky-brain Identities) vs a plain agent | Report across all targets |
| 5 | Python backend (FastAPI, Pydantic, SQLAlchemy + Alembic) from the same spec | The same stepper workflows pass unchanged |

Full design and risks: [PLAN-house-stack.md](PLAN-house-stack.md).
