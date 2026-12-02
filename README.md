# seeded-codegen (proof of concept)

**What we are building next:** [docs/WHAT-WE-ARE-BUILDING.md](docs/WHAT-WE-ARE-BUILDING.md).

The Shifting Front map-generation pattern applied to code: a spec (from a seed **or** from an AI model)
goes through phases into a typed model, then the generator renders the code **and its tests** from that
same model, and a gate accepts nothing that does not compile and pass.

```
src/rng.ts       named random streams (same idea as shiftingfront lib/seed/rng.ts)
src/spec.ts      ProjectSpec: the only thing an AI model fills in, its JSON Schema, and validateSpec()
src/generate.ts  specFromSeed() -> buildModel() -> render() code + app.test.ts, hand-written stamps
src/gate.ts      determinism + affordances per spec, one strict tsc over everything, then all generated tests
examples/        library.spec.json (valid, as a model would write it) and broken.spec.json (rejected)
```

## Run

```bash
npm i -D typescript@5 @types/node
npx tsc -p tsconfig.json
node dist/gate.js 1000     # 1,000 seed specs + every examples/*.spec.json
```

Result on the build machine: 1,000 seed specs + 1 model-filled spec, all deterministic, strict `tsc` clean,
1,001 generated test files passing, in about 18 seconds. `broken.spec.json` is rejected with:

```
- Invoice.id is generated; remove it from fields.
- Invoice refers to unknown entity "Customer". Known: Invoice, Payment, Refund.
- Reference cycle: Payment -> Refund -> Payment.
```

## Using it with a model

Pass `SPEC_JSON_SCHEMA` (src/spec.ts) as the structured-output or tool input schema, send the request,
run `validateSpec` on the reply, and send any messages back to the model until the list is empty.
Then `render(buildModel(spec))`.

Generated tests prove the code matches the spec. They cannot prove the spec matches the request,
so keep acceptance tests written from the request itself.

## v2: HTTP CRUD APIs (`src/http/`)

The model fills an `ApiSpec` (resources, typed fields with constraints, operations, filters, sort, paging,
refs with restrict/cascade, counters). `node dist/http/build.js <spec.json> <outDir>` validates it (errors
are written for the model to fix), renders a zero-dependency `server.ts` plus `app.test.ts` from the same model,
and gates it with strict `tsc` and the generated tests. `examples/http/` holds hand-written specs.

`trial/` compares this workflow with a plain AI coding agent on 5 tasks, judged by acceptance tests written
from the requests. See [trial/REPORT.md](trial/REPORT.md).
The Phase 4 trial, on the house stack across the five wired targets: [trial/REPORT-phase4.md](trial/REPORT-phase4.md).
Its run 2, after run 1's fixes, on eight targets with three complex ones: [trial/REPORT-phase4-run2.md](trial/REPORT-phase4-run2.md).

## v3 backend (`src/backend/`)

A second generator for the same `ApiSpec`, with the same HTTP behaviour as v2 (which stays as it is). It
writes a house-stack app: per resource a zod schema module (`src/shared/`), a drizzle table (`src/db/`) and
an Express router (`src/server/`), plus generated contract tests (`test/app.test.ts`). The app builds its
own embedded PGlite database from drizzle-kit migrations when it starts.

```bash
npm run build
node dist/backend/build.js <spec.json> <outDir>
```

Exit codes, as in v2: 0 when the app passes the gate (`ok: <N> resources, strict tsc clean, generated tests
passed -> <outDir>`); 1 for a usage error; 2 for a spec that is not JSON or not valid (each problem printed
as `- <message>`, nothing written); 3 when a gate step fails (`GATE FAILED (<step>):`). The gate runs
`npm install`, drizzle-kit, strict `tsc` and the generated tests, so it needs the network.

`npm run accept:backend` builds the repo, generates every wired target into `out/accept-backend/<target>/`
and runs that target's acceptance file against it. It prints one line per target and a total line, and
exits 1 on any failure. `node trial/accept-backend.mjs <target> ...` runs only the named targets.

- [docs/adapter-manifest.md](docs/adapter-manifest.md): what each spec concept becomes in zod, drizzle,
  Express and (later) panel-frame-ui.
- [targets/README.md](targets/README.md): the sample projects the generator is judged against.

## v3 UI (`--ui`)

```bash
node dist/backend/build.js <spec.json> <outDir> --ui <name>
```

`--ui <name>` adds a React 19 + Vite UI on panel-frame-ui to the v3 backend, and a stepper site for the
app (`stepper-site/poms/<name>/`, `stepper-site/stepper/sites/<name>/`). `npm start` serves everything on
one port (`PORT`): the API routes as before, the built UI under `/ui/`, and `/` redirects to `/ui/`. The
gate also runs the web `tsc` and `vite build`.

State in a generated UI comes in two kinds, and the generator handles both, so a spec never mentions either:

- **Server state** goes through one TanStack Query cache (`src/web/runtime/cache.ts`, hooks in
  `queries.tsx`). Pages share it, so a parent's rows for ref selects are fetched once. Edits and deletes
  update every cached copy at once and roll back if the server refuses. After any change, every list,
  row and nested list holding that resource refetches (if shown) or is dropped (if not). A refused request
  is not retried. The HTTP calls are the same as before, so either backend serves the UI as it is.
- **UI state** lives in a small Zustand store per resource, made in its page file (`src/web/<n>.tsx`,
  `runtime/store.ts`). It holds the applied filters and the FilterBar's draft, the rows ticked on the list
  (with **Delete selected** when the spec allows delete), and a new-row form left half done. It lasts
  while the tab is open: it survives moving between pages and is gone after a reload.

`npm run accept:ui` builds the repo, generates every wired target with `--ui <t>` into
`out/accept-ui/<t>/`, runs `targets/<t>/workflows/*.json` in the stepper checkout with healing off
(installing the generated site and removing it again; the `http` domain ships with the stepper, in
`stepper/domains/http/` since its main 491814f), and
takes a full-page screenshot of every page in `ui-pages.json` in light and dark. It prints
`<t>: <W> workflows passed, <F> failed, <S> screenshots` per target and an `accept:ui: ...` total line, and
exits 1 on any failed workflow or missing screenshot. `node trial/accept-ui.mjs <target> ...` runs only the
named targets. It needs the network and reads:

- `STEPPER_DIR`: the stepper checkout (default `/home/claude/playwright-stepper-framework`), on its main
  491814f or later; it refuses to start when a path it would install is already there, and when the checkout
  has no `stepper/domains/http/register.py` (an older layout).
- `STEPPER_PYTHON`: the stepper's Python, with playwright (default `/home/claude/.stepper-venv/bin/python`).
- `BROWSER_EXECUTABLE_PATH`: the browser (default `/opt/pw-browsers/chromium`).

The screenshots land in `out/screenshots/<t>/<resource-path>-<page>-<theme>.png`, for a person to sign off
the look.

## CI

`.github/workflows/ci.yml` runs on every pull request, on pushes to `main` and on demand (`workflow_dispatch`).
A newer push to the same branch cancels the run in flight. Node comes from `.nvmrc`; every action is pinned
to a commit SHA. No job uses a secret, and the paid model runs (`trial/phase4/`) are not part of CI.

| Job | Runs | Locally |
|---|---|---|
| Build and unit tests (the fast, required one) | `npm ci`, `npm run build` (strict `tsc`), the unit tests, the 1,000-seed gate | `npm ci && npm run build && sudo node --test "dist/**/*.test.js" && node dist/gate.js 1000` (the Phase 4 isolation tests need root and Linux; CI runs the tests with `sudo`) |
| `accept:backend` | generates every target and runs its acceptance file (needs the npm registry) | `npm run accept:backend` |
| `accept:ui` | generates every target with its UI, runs its stepper workflows in Chromium, takes the screenshots | `npm run accept:ui`, with the three variables under v3 UI |
| `accept:regen` | regenerates an app after a spec change and checks the hand-written code is kept | `npm run accept:regen` |

`accept:ui` checks out `hamilton-sky/playwright-stepper-framework` pinned to commit `44b0d51` (its main, after the
491814f layout move to `stepper/domains/`), the commit the local stepper checkout is on, so CI runs the workflows
on the same stepper; move the pin in `ci.yml` together with the local checkout. It installs
the stepper's pinned Python requirements without the model and AI-provider packages (healing is off and no AI
key is used), and Playwright's Chromium. To run it by hand, make a venv from those requirements, run
`python -m playwright install --with-deps chromium`, and set `STEPPER_DIR`, `STEPPER_PYTHON` and
`BROWSER_EXECUTABLE_PATH`. On failure the jobs upload their logs as artifacts; `accept:ui` also uploads
the screenshots on success.
