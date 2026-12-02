# Architecture review: SOLID and the next generator targets

Date: 2026-12-02. Reviewed at `main` 701cae0 (PR #13), with two open branches read for impact:
`feature/python-backend` (Phase 5, tickets 01 and 02 done) and PR #14 (business rules, `claude/project-thread-60shbv`).

This is an assessment and a proposal only. No code changes here. The refactor waits until the Python backend and
PR #14 have merged, because both rewrite the same files the proposal touches (`build.ts`, `http/generate.ts`,
`http/spec.ts`, `layout.ts`).

## Summary

The core idea is sound and should not change: **spec → validated model → pure renderers → gated files**, with
model-readable errors, a determinism check, a regen plan that refuses to lose hand edits, and a layout check. The
problems are in the seams around it, and they show up exactly where the plan is going next:

1. **The model has no home.** `ApiModel` and `buildApiModel` live in `src/http/generate.ts`, the file that also holds
   the v2 zero-dependency server renderer. Every renderer (TS backend, web, stepper site, Python) imports the model
   from a renderer, and `ModelResource`/`ModelField` are not exported, so each consumer re-derives them as
   `ApiModel["resources"][number]`.
2. **Backends are `if` branches, not targets.** `src/backend/build.ts` is a top-level script that parses args,
   validates, renders, vendors, validates checks, plans regen, writes and gates. The Python branch adds a second
   backend as `if (python)` in five places, and teaches `layout.ts` Python's ignore rules and custom-file suffix
   directly. A third backend, or Python + UI, means more branches in the same places.
3. **A backend can silently ignore part of the spec.** PR #14 moves state-machine, readOnly, owner and computed
   fields out of `allFields` into a new `serverFields`, and adds `sm`, `aggs`, `auth`, `jobs`, `webhooks` to the
   model. The Python renderers read only `allFields`, `children` and `counters`. After both merge, a spec with a
   state machine builds on `--backend python` without its state column, and with no error. This is the most
   important finding: it is a correctness bug waiting at the merge, not a style issue.
4. **The web layer depends on the TypeScript backend's internals.** `src/web/render.ts` imports `PACKAGE`,
   `TSCONFIG`, `renderApp` and `renderTests` from `src/backend/`, so "add a UI" means "re-render the Express app".
   Python ticket 04 (UI and stepper on Python) cannot work without breaking this coupling.
5. **The spec layer depends on the UI layer.** `src/http/spec.ts` imports `uiOptionErrors` from `src/web/kits.ts`,
   and the JSON Schema handed to the model has drifted from what `validateHouseSpec` accepts.

Everything else is lower priority and listed under P2.

## What is good and should be kept

- Renderers are pure functions of the model (`renderZod`, `renderDrizzle`, `renderRouter`, the Python
  `render-*` files), so golden tests and the determinism check in `build.ts` are cheap.
- Errors are written for the model to read and fix, one `- ` line each, with stable exit codes (1 usage,
  2 spec, 3 gate, 4 regen, 5 layout). Keep this contract through any refactor; `trial/*.mjs` and CI depend on it.
- `regen.ts` separates `planRegen` (decide, refuse) from `applyRegen` (write). That is the right shape and is the
  model for splitting `build.ts`.
- `names.ts` documents which name mappings are one-to-one and where clashes are checked.
- The UI kit contract (`web-ui/contract.ts` + one adapter per kit + `KITS` registry) is already open/closed: a new
  kit is an adapter and a registry entry. The backend should look like this.
- The trial tooling talks to the generator only through the CLI (`dist/backend/build.js`). That boundary is clean;
  it lets the internals move freely.

## Findings by principle

### Single responsibility

| Where | What it does today | Problem |
|---|---|---|
| `src/backend/build.ts` (228 lines, ~320 on the Python branch) | Arg parsing, shape checks, validation, model, rendering, tarball vendoring, stepper check validation, regen plan and apply, every gate step, both backends' gates | No function boundary: the module runs on import, so nothing in it can be unit-tested without spawning a process. Each new option adds branches across the whole file. |
| `src/http/generate.ts` | The shared model (`buildApiModel`) **and** the legacy v2 server renderer (`RUNTIME`, `renderResource`, `renderTests`, `renderApi`) | The model every target needs sits in a legacy renderer's file. PR #14 grows the model here (+69 lines). |
| `src/http/spec.ts` | Types, JSON Schema, v2 validation, house validation (field options, hooks, actions, checks), plus a call into UI validation | Four validators with different owners in one file. PR #14 adds a fifth (`business.ts`), correctly in its own file. |
| `src/backend/render-express.ts` `renderRouter` (~200 lines, one function) | Every route, hooks, transactions, counters, nested lists | Hard to review and to extend for PR #14's rules. Split by route kind when touched. |

### Open/closed

- Adding a backend means editing `build.ts` (`parseArgs`, `render`, stubs, gate), `layout.ts` (`IGNORED_DIRS`,
  `isCustom`) and soon `render.ts` in `web/`. A target registry, like `KITS`, would make it one new folder.
- Adding a spec feature means editing `validateHouseSpec`, `buildApiModel` and every renderer, with nothing that
  tells a renderer the feature exists. See the Liskov finding below.
- The gate steps are hard-coded command lists inside `writeAndGate`. They belong to the target.

### Liskov substitution

The two backends are meant to be substitutes for one another behind `--backend`, but they are not interchangeable
over the same spec:

- On the Python branch, `build.ts` refuses hooks and actions on Python by hand (`custom.length` check). That is the
  right behaviour, but it is one ad-hoc check, and PR #14 adds state machines, readOnly, computed and aggregate
  fields, ownership and permissions, jobs and webhooks, none of which the Python renderers know about.
- Because PR #14 removes server-set fields from `allFields`, a Python app built from such a spec drops those
  columns rather than failing. The UI and stepper site would then ask for fields the API does not have.

The fix is a declared capability list per target, checked before rendering (P0-1).

### Interface segregation

- Every renderer receives the whole `ApiModel` and the full `ModelResource`, including `store` (a v2-only name for
  an in-memory Map) and, after PR #14, `sm`, `aggs`, `serverFields`. That is acceptable for a model this size; the
  real issue is that the types are not exported, so consumers cannot name the parts they use. Export
  `ModelResource`, `ModelField`, `ModelTransition` from the model module and drop `store` from the shared model
  (it belongs to the v2 renderer).
- `renderApp(model, { ui })` serves two callers with a flag. When the web layer stops importing it (P1-3) the flag
  can go.

### Dependency inversion

- `spec.ts → web/kits.ts`: the spec layer depends on a UI implementation module. UI option types and their
  validation should live with the spec (or be registered into it), and `kits.ts` should depend on them.
- `web/render.ts → backend/render.ts, backend/render-express.ts, backend/render-tests.ts`: the UI depends on the
  concrete TS backend. It should depend on a small host contract the backend target provides (P1-3).
- `web/render-pages.ts`, `web/render-stepper.ts`, `backend/python/names.ts → backend/names.ts`: naming helpers are
  shared by every target but live in the TS backend folder. Move them to a shared `naming` module.
- Renderers read hand-written runtime files from disk (`RUNTIME_DIR` in `backend/render.ts` and `web/render.ts`,
  `WEB_UI_DIR` in `kits.ts`, `TEMPLATES` in `render-stepper.ts`, the Python runtime on its branch). They are pure in
  practice, but the path math (`__dirname/../..`) is repeated in each. One asset loader would remove the repetition.
- `stepper-tools.ts` defaults to `/home/claude/...` paths. `STEPPER_DIR` and `STEPPER_PYTHON` already override
  them, so this is only a default to document, not a defect.

### Duplication (not SOLID, but it will bite on the merge)

- `INT_MIN`/`INT_MAX` are defined in `render-zod.ts`, `render-express.ts` and again in `python/render-pydantic.ts`.
- The `HEADER` "Generated by seeded-codegen" line is defined in eight files (backend, web and v2 renderers), plus the Python one.
- `q`/`json` string helpers are redefined per file.
- PR #14's `business.ts` defines `exportName` and its own `RESERVED` set, which duplicate `actionExportName` and
  `RESERVED` in `spec.ts` (with hook names added). Two reserved-word lists will drift.
- `API_SPEC_JSON_SCHEMA` (what the model is given) omits `format: "date"`, `values`, `hooks`, `actions`, `checks`
  and `ui`, which `validateHouseSpec` accepts and the targets use. A model following the schema cannot write the
  specs we ship. PR #14 adds more spec surface, so the gap grows unless the schema is tested against the targets.

## Prioritized proposal

Order matters more than the exact shape. Each item is a separate small PR, and each keeps the CLI contract
(arguments, exit codes, `- ` lines) and the golden tests unchanged.

### P0: right after the Python backend and PR #14 merge

**P0-1. Target capabilities, checked before rendering.** Give each backend a list of the spec features it renders
(`hooks`, `actions`, `stateMachine`, `readOnly`, `computed`, `aggregates`, `owner`, `permissions`, `jobs`,
`webhooks`, `ui`). Derive the features a spec uses from the model, and refuse with one model-readable line per
unsupported feature and exit 2, naming the backend that does support it. This replaces the hand-written hooks and
actions check on the Python branch, and closes the silent-drop bug in finding 3. Add a test that builds the
business-rules fixture with `--backend python` and expects the refusal.

**P0-2. Give the model its own module.** Move `buildApiModel` and the model types to `src/model/` (for example
`src/model/api-model.ts`), export `ModelResource`, `ModelField`, `ModelTransition`, `ModelStateMachine`, and leave
the v2 renderer in `src/http/generate.ts` importing from it. Mechanical: one import path change in every renderer,
no output change, golden tests prove it.

**P0-3. One home for shared constants and names.** `src/shared/` (or `src/model/`) for `INT_MIN`/`INT_MAX`, the
generated-file header text per language, `kebab`/`snake`/`tableConst`/`tableSqlName`, `exportName` and one
`RESERVED` list. Fold `business.ts`'s copies into it.

### P1: before Python ticket 04 (UI and stepper on Python)

**P1-1. A `BackendTarget` interface and registry.** Roughly:

```ts
interface BackendTarget {
  id: "typescript" | "python";
  supports: ReadonlySet<SpecFeature>;          // P0-1
  render(model: ApiModel): Map<string, Content>;
  stubs(model: ApiModel): Map<string, string>;  // *.custom.ts or *_custom.py
  isCustomFile(path: string): boolean;          // for layout.ts
  ignored: { dirs: string[]; paths: string[]; files: string[] }; // tool output, for layout.ts
  gate(ctx: GateContext): void;                 // npm/drizzle/tsc/tests, or venv/alembic/ruff/mypy/pytest
  webHost?: WebHost;                            // P1-3; absent means no --ui on this backend
}
```

`build.ts` looks the target up by `--backend`, and `layout.ts` takes the union of the targets' ignore rules and
custom-file patterns. A third backend is then one folder plus one registry line, like `KITS` today.

**P1-2. Split `build.ts` into a pipeline with a thin CLI.** Pure steps that return results instead of calling
`process.exit`: `parseArgs` → `loadSpec` → `validate` (shape, house, business, UI, capabilities) → `render` →
`validateChecks` → `planRegen`/`applyRegen` → `target.gate`. The CLI maps each step's failure to today's exit code
and lines. The steps become unit-testable without spawning node, and `trial/` keeps calling the CLI.

**P1-3. Decouple the web layer from the TS backend.** Today `renderWeb` re-renders `package.json`, `tsconfig`,
`app.ts` and the app test from the TS backend. Replace that with a `WebHost` the backend target provides: how to
serve the built UI under `/ui/`, what to add to the manifest (npm packages or the Python static mount), and the
UI's own package and build files. The web output (pages, runtime, kit, stepper site) then depends only on the
model. This is the prerequisite for Python ticket 04; doing ticket 04 without it means a second copy of the
composition logic inside `web/render.ts`.

**P1-4. Validators as a list.** `validateHouseSpec` becomes a list of `(spec) => string[]` validators, one per file:
fields, hooks and actions, checks, business rules, UI options. `spec.ts` keeps the types and the v2 validator;
`kits.ts` imports UI types from the spec side rather than the other way round.

**P1-5. JSON Schema matches what the validator accepts.** Either build `API_SPEC_JSON_SCHEMA` for the house stack
from the same declarations the validators use, or at minimum add a test that every `targets/*/spec.json` validates
against the schema with a standard JSON Schema validator. Without this, the model is shown a spec language smaller
than the one we generate from.

### P2: when the files are next touched

- Split `renderRouter` by route kind (create, list, get, replace/update, delete, nested, counter, action,
  transition) once PR #14's routes land in it.
- Drop `store` from the shared model; it is v2-only.
- One asset loader for runtime and template folders instead of `__dirname` path math in each renderer.
- Mark the v1 (`src/spec.ts`, `src/generate.ts`, `src/gate.ts`) and v2 (`src/http/build.ts`, the v2 renderer in
  `src/http/generate.ts`) generators as legacy, or move them under `src/legacy/`, so new readers start at the house
  stack. They are still exercised by the gate and the phase 4 tests, so they stay.
- Document `STEPPER_DIR`/`STEPPER_PYTHON` next to the `/home/claude` defaults in `stepper-tools.ts`.

## Notes for the Python backend thread

- `buildApiModel` is the shared input. On merge with PR #14, the Python renderers must either render
  `serverFields`, `sm`, `aggs`, `auth`, `jobs` and `webhooks`, or refuse specs that use them (P0-1). Reading only
  `allFields` after PR #14 drops columns silently.
- `python/render-pydantic.ts` exports `INT_MIN`, `INT_MAX` and `HEADER` for the other Python renderers. Fine for
  now; P0-3 moves the range constants to one shared place for both languages.
- `python/names.ts` imports from `../names` (the TS backend folder). P0-3 moves that file; the import path changes,
  nothing else.
- `layout.ts` on the branch hard-codes Python's ignored folders and `*_custom.py`. P1-1 moves both into the target.
- Ticket 04 (UI on Python) should wait for P1-3, or it will copy the web composition logic.

## Suggested order of work

1. Merge `feature/python-backend` and PR #14 (in either order; resolve the `buildApiModel` and `build.ts` conflicts).
2. P0-1, P0-2, P0-3 (one PR each, or one combined PR: all are mechanical except P0-1).
3. P1-1 and P1-2 together (the target interface is what the split pipeline calls).
4. P1-3, then Python ticket 04.
5. P1-4 and P1-5 in parallel with 3 and 4: they touch only the spec side.
6. P2 items opportunistically.
