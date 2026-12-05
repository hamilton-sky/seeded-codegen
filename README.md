# seeded-codegen

A code generator that an AI agent drives with a **spec** instead of writing the code itself, plus a checker that
proves the generated app does what was asked.

```
request ──> agent writes spec.json ──> generator ──> backend, one of two:
                 ^            │                         TypeScript (Express + zod + drizzle) or
                 │            │                         Python (FastAPI + Pydantic + SQLAlchemy)
                 │            │                   └─> UI (--ui: React + one of three UI kits) + stepper site
                 └─ plain-word errors              app ──> playwright-stepper-framework workflows,
                                                           written from the request: browser + HTTP
```

The agent fills a small, typed spec: resources, fields and their rules, refs, operations, lists, business rules and
the UI's look. A validator answers every problem in one plain sentence until the spec is right. The generator then
writes the whole app the same way every time, with its own contract tests, and refuses it unless it compiles and
passes them. Finally [playwright-stepper-framework](https://github.com/hamilton-sky/playwright-stepper-framework)
workflows written **from the request, not the spec** drive the UI in a browser and call the API, so they check that
the app does what was asked and that the UI is really wired to the backend.

Anything the spec cannot say goes into hand-written `*.custom.ts` files that regeneration never touches.

## Quick start

```bash
npm ci && npm run build
node dist/backend/build.js targets/inventory/spec.json out/inventory --ui inventory
cd out/inventory && npm start            # http://localhost:3000/ui/
```

The build validates the spec, writes the app, runs `npm install`, the migrations, strict `tsc`, the generated tests
and `vite build`, and prints `ok: ...` (it needs the npm registry). The inventory target's spec uses the shadcn kit
with the ocean theme; its hand-written archive rule is in `targets/inventory/custom/`.

The same spec builds a Python app with `--backend python` (needs Python 3.13, set `CODEGEN_PYTHON` if it is not
`python3.13`, and PyPI):

```bash
node dist/backend/build.js targets/inventory/spec.json out/inventory-py --ui inventory --backend python
```

```
node dist/backend/build.js <spec.json> <outDir> [--ui <name>] [--backend typescript|python] [--force]
```

`--backend` defaults to `typescript`. `--ui <name>` adds the React UI and the stepper site, on either backend, with the
same HTTP API and the same workflows. `--force` overwrites hand-edited generated files; without it, a hand edit stops
the build (exit 4). Exit codes: `0` ok, `1` usage, `2` invalid spec, `3` gate failed, `4` a hand edit would be lost.

## Backends

| | TypeScript (`--backend typescript`) | Python (`--backend python`) |
| --- | --- | --- |
| Stack | Express 5, zod 4, drizzle on embedded PGlite, drizzle-kit migrations | FastAPI, Pydantic v2, SQLAlchemy 2, Alembic on SQLite |
| Spec features | all of them | hooks, actions, `stateMachine`, `readOnly`, `computed`, `aggregates`, `whileParent`, `ui` |
| Refused with exit 2 | nothing | `auth`, `owner`, `permissions`, `jobs`, `webhooks` |
| Custom code | `src/server/<resource>.custom.ts` | `server/<module>_custom.py` |
| Gate | `npm install`, drizzle-kit, strict `tsc`, generated tests | venv, pip, Alembic, ruff, strict mypy, pytest |

Real sign-in (`auth.providers`: email and password, "Continue with Google"; Better Auth, a sign-in page in every UI kit) is on both backends (Better Auth on TypeScript; Argon2id and Authlib on Python, with the same routes, cookies and tests) ([docs/business-rules.md](docs/business-rules.md#real-sign-in)). Workspaces (`auth.workspaces`: many teams, a role per workspace, every query scoped) and an append-only audit log (`audit`) are on both backends, with the same routes and generated test titles ([docs/business-rules.md](docs/business-rules.md#workspaces)).

A spec that uses a feature the chosen backend does not render is refused before anything is written, with one line
naming the features and a backend that has them. Each backend declares what it renders in its target
(`supports`), so the check is the same for every backend.

**Adding a backend.** A backend is a `BackendTarget` ([`src/backend/target.ts`](src/backend/target.ts)): a folder
`src/backend/<lang>/` with its renderers and a `target.ts`, and one line in the registry
([`src/backend/targets.ts`](src/backend/targets.ts)). The `--backend` choices, the usage line, the layout check and
regeneration all read the registry. [docs/architecture.md](docs/architecture.md#backend-targets) has the details.

## Docs

| Read | For |
| --- | --- |
| [docs/guide.md](docs/guide.md) | **How to use it**: writing a spec, generating, UI looks, business rules, state, custom code, testing with the stepper |
| [docs/architecture.md](docs/architecture.md) | **How it's built**: the pipeline, module map, generated vs hand-written code, where to change what |
| [docs/architecture-review.md](docs/architecture-review.md) | The SOLID review that the refactor in `plans/solid-refactor/` answered |
| [docs/ui-kits.md](docs/ui-kits.md) | UI kits (panel-frame-ui, shadcn, MUI), the five themes and motion levels |
| [docs/business-rules.md](docs/business-rules.md) | State machines, computed and aggregate fields, permissions, jobs and webhooks |
| [docs/adapter-manifest.md](docs/adapter-manifest.md) | What each spec concept becomes in zod, drizzle, Express and the UI, and in Pydantic, SQLAlchemy and FastAPI |
| [docs/guide.md §9](docs/guide.md#9-python-backend-fastapi) | The Python backend: gate, `CODEGEN_PYTHON`, refusals, testing |
| [docs/existing-apps.md](docs/existing-apps.md) | How an agent changes an existing app: through the spec, or by hand if the generator did not build it |
| [targets/README.md](targets/README.md) | The sample projects the generator is judged against |
| [docs/WHAT-WE-ARE-BUILDING.md](docs/WHAT-WE-ARE-BUILDING.md), [docs/PLAN-house-stack.md](docs/PLAN-house-stack.md) | The goal and the original plan |

## Stack

| Part | Today |
| --- | --- |
| Backend | TypeScript or Python, see [Backends](#backends) |
| UI | React 19 + Vite; kits `panel-frame-ui` ([our fork](https://github.com/hamilton-sky/hamilton-sky-panel-frame-ui)), `shadcn` (Tailwind), `mui`; TanStack Query + Zustand; [Lucide](https://lucide.dev) icons in every kit (ISC, see [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)). The same UI runs on either backend |
| Checks | Generated contract tests; HTTP acceptance tests and stepper workflows from each target's request |

## Does it work?

Each trial runs the same requests through a plain AI coding agent and through an agent that only writes the spec,
with a cheap and a strong model, judged by tests written from the request:

- [trial/REPORT.md](trial/REPORT.md): v2, five CRUD APIs. The spec route met the requests as reliably at about a tenth
  of the model cost.
- [trial/REPORT-phase4.md](trial/REPORT-phase4.md): the house stack (backend + UI) on five targets.
- [trial/REPORT-phase4-run2.md](trial/REPORT-phase4-run2.md): eight targets, three of them complex.
- [trial/REPORT-final.md](trial/REPORT-final.md): the final trial, four held-out complex apps (two TypeScript, two
  Python), run twice, with a designer's and a product owner's review. Codegen with Opus matched the plain Opus agent
  on correctness at about half the cost and a quarter of the time. Screens side by side: [docs/final-trial.md](docs/final-trial.md).

## Repository layout

```
src/model/       the typed model (buildApiModel) and the features a spec uses
src/shared/      names, constants, notices and asset paths every layer shares
src/http/        the spec (types, JSON Schema, validators), business rules, UI options
src/backend/     the build CLI and pipeline, the target registry, the TypeScript renderers;
                 python/ has the Python target and renderers; safe regeneration and the layout check
src/web/         UI and stepper-site renderers (renderUi), kits, themes, the web host contract
backend-runtime/ python-runtime/ web-runtime/ web-ui/    hand-written code copied into every generated app
targets/         sample projects: requests, specs, custom code, stepper workflows
trial/           acceptance runners and the plain-agent trials
examples/        example specs
src/gate.ts, src/generate.ts, src/spec.ts    v1, the seed-driven proof of concept (see below)
```

## History

- **v1** (`src/spec.ts`, `src/generate.ts`, `src/gate.ts`): the idea, borrowed from seeded map generation. Specs from a
  random seed or a model go through a typed model to code and its tests; `node dist/gate.js 1000` checks 1,000 seed
  specs for determinism, strict `tsc` and passing tests.
- **v2** (`src/http/`): HTTP CRUD APIs as a zero-dependency server, `node dist/http/build.js <spec> <outDir>`. Kept as
  it was; the house stack shares its spec and model.
- **v3** (`src/backend/`, `src/web/`): the house stack described above.

## CI

`.github/workflows/ci.yml` runs on every pull request, on pushes to `main` and on demand (`workflow_dispatch`).
A newer push to the same branch cancels the run in flight. Node comes from `.nvmrc`; every action is pinned
to a commit SHA. No job uses a secret, and the paid model runs (`trial/phase4/`) are not part of CI.

| Job | Runs | Locally |
|---|---|---|
| Build and unit tests (the fast, required one) | `npm ci`, `npm run build` (strict `tsc`), the unit tests, the 1,000-seed gate | `npm ci && npm run build && sudo node --test "dist/**/*.test.js" && node dist/gate.js 1000` (the Phase 4 isolation tests need root and Linux; CI runs the tests with `sudo`) |
| `accept:backend (typescript)` | generates every target and runs its acceptance file (needs the npm registry), then builds the helpdesk example | `npm run accept:backend` |
| `accept:backend (python)` | the same on the Python backend (Python 3.13, needs PyPI too), then python-runtime's own tests (`python-runtime/tests`) with the todo app's venv, as a step of its own | `npm run accept:backend:python`, then the pytest command in [docs/guide.md §9](docs/guide.md#9-python-backend-fastapi) |
| `accept:ui (typescript)` | generates every target with its UI, runs its stepper workflows in Chromium, takes the screenshots | `npm run accept:ui`, with the variables in [docs/guide.md](docs/guide.md#running-workflows) |
| `accept:ui (python)` | the same on the Python backend: the same UI and the same workflows | `npm run accept:ui:python`, with the same variables |
| `accept:regen (typescript)` | regenerates an app after a spec change and checks the hand-written code is kept | `npm run accept:regen` |
| `accept:regen (python)` | the same with `server/todo_custom.py` on the Python backend | `npm run accept:regen:python` |

Each accept job is a matrix over `backend: [typescript, python]`; the two legs run side by side and one failing
does not cancel the other. The Python legs set up Python 3.13 with the same pinned `actions/setup-python` (the
`accept:ui` leg keeps 3.11 for the stepper's venv), pass it to the gate as `CODEGEN_PYTHON`, and cache pip keyed on
`src/backend/python/render.ts`, where the pins live. The helpdesk example uses auth, jobs and webhooks; both legs build it.

`accept:ui` checks out `hamilton-sky/playwright-stepper-framework` pinned to commit `44b0d51` (its main, after the
491814f layout move to `stepper/domains/`), the commit the local stepper checkout is on, so CI runs the workflows
on the same stepper; move the pin in `ci.yml` together with the local checkout. It installs
the stepper's pinned Python requirements without the model and AI-provider packages (healing is off and no AI
key is used), and Playwright's Chromium. To run it by hand, make a venv from those requirements, run
`python -m playwright install --with-deps chromium`, and set `STEPPER_DIR`, `STEPPER_PYTHON` and
`BROWSER_EXECUTABLE_PATH`. On failure the jobs upload their logs as artifacts; `accept:ui` also uploads
the screenshots on success. Artifact names end in the backend (`accept-ui-out-python`), and the Python legs upload
from `out/accept-*-python/` and `out/screenshots-python/`.
