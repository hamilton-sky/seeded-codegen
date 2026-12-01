# Escape hatches (house stack, Phase 3) — Spec

## Problem

The house-stack generator (`node dist/backend/build.js <spec.json> <outDir> [--ui <name>]`, Phases 1 and 2)
turns an `ApiSpec` (`src/http/spec.ts`) into a whole app: Express + zod + drizzle backend, React UI, stepper
site. The spec is kept small on purpose (list, form, detail per resource). A request it cannot express, such as
"an archived item cannot be adjusted", has nowhere to go: the generated code has no place for hand-written
logic, and `src/backend/build.ts` overwrites every rendered file on each run, so any hand edit is lost the next
time the spec changes. A bespoke rule is therefore silently dropped, which is exactly what Phase 4 measures
("Out-of-coverage handling", `docs/PLAN-house-stack.md`).

## Goal and the bar

A spec can name **hooks** per resource (`beforeCreate`, `afterCreate`, `beforeUpdate`, `afterUpdate`,
`beforeDelete`) and **custom actions** (a named extra route `POST /<path>/:id/<name>`). For each resource
that declares any, the generated router calls `src/server/<kebab>.custom.ts`; the generator writes a typed stub
of that file the first time and never touches it afterwards. A stub hook is a no-op; a stub action answers
501, so a request the spec could not express fails visibly. Regeneration is safe: a manifest of what was
generated (with hashes) lets the next run keep custom files, files the person marked as theirs and every file
the manifest does not list, refuse to overwrite a generated file the person edited (unless `--force`, which
covers nothing else), and delete generated files the new spec no longer produces. A custom action shows as a button on the detail page and as an `<app>_action` stepper action.
The inventory target gains a requirement the plain spec cannot express (archiving), solved in a committed
custom file.

**The bar.**

- `npm run accept:ui` exits 0 and its last line is `accept:ui: 6 workflows passed, 0 failed, <S> screenshots`
  (five targets; inventory now has two workflows, the new one checks archiving in the UI and over HTTP).
- `npm run accept:backend` still prints `27 passed, 0 failed`.
- The commands.md Test command passes.
- `npm run accept:regen` exits 0 and its last line starts `accept:regen: ok` (generate, edit the custom file,
  add a field to the spec, regenerate: the edit is kept, the app builds and its tests pass, and the changed files
  are exactly the generated files the spec change explains).

## Stories

### Story 1: Declare hooks and actions in a spec

**As a** model or person writing a spec, **I want** to name hooks and custom actions per resource, **so that**
a rule the spec cannot express gets a place in the app instead of being dropped.

- [ ] A resource may have `hooks` (an array of hook names) and `actions` (an array of `{ name, label? }`);
      both are optional and a spec without them is valid exactly as before.
- [ ] `node dist/backend/build.js <spec> <out>` exits 2, prints one `- ` line per problem and writes nothing
      when: a hook name is not one of the five (the line names it and lists the five); a hook is listed twice;
      `beforeUpdate`/`afterUpdate` is declared on a resource with no `update`, no `replace` and no counter, or
      `beforeDelete` on one without `delete` (the line says the hook would never run); an action name is not
      `^[a-z][a-z0-9-]*$`; two actions share a name; an action name equals a counter's action or a
      `nestedList` child's path of that resource (the line names the route it clashes with); an action's export
      name (camel case of its name) equals a hook name; `hooks` or `actions` is not an array.
- [ ] Hooks and actions are checked only on the house-stack path: `validateHouseSpec(spec)` (§ Interfaces) runs
      `validateApiSpec` and adds the checks above, and only `node dist/backend/build.js` calls it.
      `validateApiSpec`, `API_SPEC_JSON_SCHEMA` (the structured-output schema `trial/run-seeded.mjs` sends to the
      model) and `node dist/http/build.js` (the v2 generator the seeded trial runs) are unchanged:
      `sha256(JSON.stringify(API_SPEC_JSON_SCHEMA))` is still
      `36a1ef3d4edfe8ddc99db23cd1a334249dbceb40efa55add529752d5aac2e1d6`, `validateApiSpec` returns the same
      messages as before for any spec (it ignores `hooks` and `actions`, as it ignores any key it does not know
      today), and the v2 CLI's output and exit code for a given spec are what they were.
- [ ] For each of the five `examples/http/*.spec.json` (`blog`, `books`, `contacts`, `inventory`, `todos`; none
      declares hooks or actions), every file `renderBackend(buildApiModel(spec))` returns is byte-identical to
      what it returned before this feature, with the same set of paths. Every file
      `renderWeb(buildApiModel(spec), <stem>)` returns (`<stem>` is the spec file's name before `.spec.json`) is
      byte-identical too, with the same set of paths, with one exception that depends on ticket 01's Answer:
      - **Option A** (recommended): these four, which are copied unchanged into every `--ui` app, are the only
        ones allowed to differ: `src/web/runtime/config.ts` (from `web-runtime/web/config.ts`),
        `src/web/runtime/detail-page.tsx` (from `web-runtime/web/detail-page.tsx`),
        `stepper-site/poms/<stem>/pages/base_page.py` (from `src/web/stepper-site/base_page.py`) and
        `stepper-site/stepper/sites/<stem>/pages/resource_actions.py` (from `src/web/stepper-site/resource_actions.py`).
      - **Option B**: no file differs; every file of all five specs is byte-identical with the same set of paths.

      (The `.codegen-manifest.json` that `build.js` adds is not returned by either function.)

      For the tester: ticket 01's Answer is the line under `## Answer` in
      `plans/escape-hatches/tasks/01-settle-runtime-bytes.md`. Write the tests to read it: `B` selects the
      option-B criteria (here and in Story 4), anything else, including an empty Answer, the option-A ones.

### Story 2: Bespoke rules run in the generated server

**As a** person extending a generated app, **I want** the router to call my hooks and action handlers with
typed arguments, **so that** I can add a rule in one hand-written file.

- [ ] A resource with hooks or actions gets `src/server/<kebab>.custom.ts` imported by its router; the app's
      strict `tsc` checks the custom file against the signatures in § Interfaces.
- [ ] `beforeCreate` runs before the insert with the parsed zod input; the row inserted is the input it
      returns. `afterCreate` runs after the insert with the stored row; the response is the stored row.
- [ ] `beforeUpdate` runs on every PUT, PATCH and counter request whose body validated, before any write, with
      the current row and the change. `afterUpdate` runs after a write with the stored row and the row before.
- [ ] `beforeDelete` runs with the current row before the delete; an unknown id is still 404.
- [ ] A hook or handler that throws `HttpError(status, message)` makes the request answer that status with
      `{"error": "<message>"}` and, for a before-hook, nothing is written. Any other thrown error answers
      500 `{"error": "internal error"}`.
- [ ] `POST /<path>/:id/<action>` loads the row (404 `{"error": "<Name> not found"}` when it does not exist),
      calls the action's handler with the row, the request body and the context, and answers 200 with the row
      it returns.

### Story 3: Regenerate without losing hand-written code

**As a** person who edited a generated app, **I want** to regenerate after a spec change without losing my
work, **so that** the spec and my code can both evolve.

Terms: a **generated path** is a path `renderBackend`/`renderWeb` return for the new spec, plus
`vendor/<panel-frame-ui tarball>` with `--ui`. A **custom file** is any `*.custom.ts`. A **kept path** is one
listed in `<outDir>/.codegen-keep`. The **manifest** is `<outDir>/.codegen-manifest.json` from the last run.
"Refuse" always means: exit 4, write and delete nothing, print a `- ` line saying why, one line per path
concerned, and what the person can do.

- [ ] The first generation writes a typed stub `src/server/<kebab>.custom.ts` for each resource with hooks or
      actions that has no such file yet and prints `wrote stub: <path>`. A stub hook does nothing and says in a
      comment when it runs and what it is for; a stub action throws `HttpError(501, ...)` naming the action and
      the file, so a request to it answers 501. Stubs compile under the app's strict `tsc` and the generated
      tests pass. An existing custom file is never written, whatever its content.
- [ ] Every successful generation writes the manifest listing each generated file it wrote with its sha256.
      It never lists a custom file, a kept path, `.codegen-keep` or itself.
- [ ] No generation, with or without `--force`, ever writes, overwrites or deletes a custom file, a kept path,
      or any existing file the manifest does not list. A generated path that is not on disk is created.
- [ ] **No manifest** (first run): if no file exists at any generated path (an empty folder, or one holding only
      custom files, `.codegen-keep` or unrelated files), the run writes. Otherwise it refuses, listing every
      such path, with or without `--force` (the message says to remove or rename them, or generate into a new
      folder).
- [ ] **A manifest that cannot be used** (unreadable, not valid JSON, or not the § Interfaces shape): the run
      refuses with a line naming the manifest and why, with or without `--force`. It is never treated as absent.
- [ ] **With a manifest**, per generated path that exists on disk: listed with the same sha256 as on disk
      (unedited) → overwritten; listed but edited since the last run (on-disk sha256 differs from the manifest and
      from the new output) → refused, listing it and naming `--force` and `.codegen-keep` as the ways on;
      not listed → refused, listing it, **even with `--force`** (the message says to remove or rename it, or list
      it in `.codegen-keep`). A listed file whose on-disk bytes differ from the manifest but already equal the new
      output is not refused: it is left as it is and listed in the new manifest. An unlisted file is refused even
      when its bytes equal the new output.
- [ ] `--force` changes exactly one thing: a manifest-listed generated file edited since the last run is
      overwritten (and a manifest-listed file the new spec no longer produces is deleted even when edited).
      It never touches a custom file, a kept path or an unlisted file, and never accepts a broken manifest.
- [ ] A file the manifest lists that the new spec no longer produces is deleted when unedited; an edited one is
      refused unless `--force`. A listed file already gone from disk is simply dropped from the manifest.
- [ ] A custom file whose resource no longer declares hooks or actions is left as it is and the CLI prints a
      `note:` line naming it.
- [ ] Migrations behave as today: `drizzle-kit generate` adds a migration for a changed schema; `drizzle/` is
      never in the manifest.

### Story 4: Use a custom action from the UI and the stepper

**As a** person using a generated app, **I want** a button for each custom action on a row's page, **so that**
a bespoke operation is usable and testable like the generated ones.

- [ ] A resource with `get` and actions shows one `Button` per action in the detail page's header, named by
      the action's `label` (default: its name split and capitalised, `mark-done` → `Mark done`), with
      `data-testid="<p>-action-<name>"`.
- [ ] Clicking it sends `POST /<path>/<id>/<name>` with body `{}`; while it is pending the button is
      disabled; on success the page shows the returned row; on failure the page shows the server's message in
      `<p>-alert`, as other errors are shown.
- [ ] The generated stepper site has an `<app>_action` glue action (extra: `resource`, `id`, `action`, and
      exactly one of `values` or `expect_error`). It opens the row's page (`DetailPage.open_row(row_id)`), clicks
      the button with a new POM method `click_action(action) -> bool` (one `_interact(locator, "click")` on the
      action's `Locator`, returning whether it acted), and passes only when the page then shows `values`
      (`DetailPage.wait_for_values`) or, with `expect_error`, an error containing it (`DetailPage.alert_text`).
      It fails naming the action and the POM method (for example
      `<app>_action: DetailPage.click_action() did not act`) when the button is missing, the click did not land,
      or the outcome is not shown. Where the code lives depends on ticket 01's Answer (read as in Story 1):
      - **Option A** (recommended): `click_action` is a method of `DetailPage` in the app's
        `stepper-site/poms/<app>/pages/base_page.py` (copied from `src/web/stepper-site/base_page.py`), and
        `<app>_action` is a class in `stepper-site/stepper/sites/<app>/pages/resource_actions.py`.
      - **Option B**: `base_page.py` and `resource_actions.py` are unchanged. Only when the spec declares at
        least one action, the app also gets `stepper-site/poms/<app>/pages/action_page.py` (copied from
        `src/web/stepper-site/action_page.py`; `ActionDetailPage(DetailPage)` with `click_action`),
        `stepper-site/stepper/sites/<app>/pages/custom_actions.py` (copied from
        `src/web/stepper-site/custom_actions.py`; `<app>_action`, registered by one extra line in
        `register.py`) and `src/web/runtime/action-detail-page.tsx` (copied from
        `web-runtime/optional/action-detail-page.tsx`; the detail page with the buttons, used only by resources
        with actions). The failure then names `ActionDetailPage.click_action()`. An app whose spec declares no
        action has none of these three files.

### Story 5: Inventory items can be archived

**As a** warehouse user (targets/inventory), **I want** to archive an item so its stock can no longer be
adjusted, **so that** retired stock stays as it was.

- [ ] `targets/inventory/requests.md` states the requirement; the inventory target is generated from
      `targets/inventory/spec.json` (the old spec plus an `archived` field, the `archive` action and a
      `beforeUpdate` hook) and its committed `targets/inventory/custom/src/server/item.custom.ts`.
      `targets/inventory/target.json` is unchanged: its keys are still exactly `spec` and `acceptance`, and
      `spec` still names `examples/http/inventory.spec.json`, which `npm run accept:backend` keeps using.
- [ ] Over HTTP: `POST /items/<id>/archive` answers 200 with `"archived": true`; afterwards
      `POST /items/<id>/adjust` answers 409 with an error message and the quantity is unchanged; adjusting an
      item that is not archived still works as before.
- [ ] In the UI: the item's page has an `Archive` button; after it, the page shows Archived `Yes`, and the
      adjust counter shows the 409's message and leaves the quantity unchanged.
- [ ] `targets/inventory/workflows/inventory_archive.json`, written from `requests.md` only, checks both and
      passes under `npm run accept:ui`; `inventory_stock.json` still passes.

## Scope

In: the `hooks` and `actions` spec fields and their validation; the router calls and the small runtime
(`hooks.ts`); stubs; the manifest, `.codegen-keep`, refusal, deletion and `--force` in `build.ts`; the action
button and `<app>_action`; the inventory custom requirement; `accept:ui` copying `targets/<t>/custom/`;
`npm run accept:regen`.

Not in scope: any change to `API_SPEC_JSON_SCHEMA`, `validateApiSpec`, the v2 CLI (`src/http/build.ts`) or
`trial/run-seeded.mjs` (the seeded trial arm behaves exactly as before); the Python backend (Phase 5); custom pages or components beyond the action button; changing what
existing specs generate (apart from what ticket 01 settles); the plain-agent trial and `trial/spec-doc.ts`
(Phase 4); spec v3 additions (`ui`, `scope`, `enum`); hooks around list or get; transactions around hooks
(see Decisions); custom files on the web side; adding actions to the generated smoke workflow (a stub action
answers 501, so the smoke cannot know what success looks like); copying `custom/` in `accept:backend`.

## Happy path

1. A spec declares `"hooks": ["beforeUpdate"], "actions": [{ "name": "archive" }]` on `Item` → `build.js`
   generates the app, writes the stub `src/server/item.custom.ts`, prints `wrote stub: src/server/item.custom.ts`,
   writes `.codegen-manifest.json`, gates and prints `ok: ...`.
2. `POST /items/<id>/archive` → 501 `{"error": "archive is not implemented: write it in src/server/item.custom.ts"}`.
3. The person writes the handler and the hook in the custom file → `archive` answers 200; an adjust of an
   archived item answers the hook's 409.
4. The spec gains a field → `build.js` again → the custom file is byte-identical, the generated files that the
   field explains (zod, drizzle, page config, POM, tests) change, a new migration appears, `ok: ...`.
5. The person edits `src/server/item-router.ts` by hand and regenerates → exit 4 naming that file; they list it
   in `.codegen-keep` (or pass `--force`) and regenerate → exit 0.

## Edge cases

| Trigger | Expected behaviour | Handled in ticket |
|---|---|---|
| Unknown hook name, duplicate hook, hook that can never run | exit 2, a `- ` line naming resource and hook | 02 |
| Action name clashes with a counter, a nestedList path, another action or a hook export | exit 2, a `- ` line naming the clash | 02 |
| `hooks`/`actions` not an array | exit 2 from the shape check, no crash | 02 |
| A spec with hooks given to the v2 generator | exactly as today: `validateApiSpec` ignores the keys, the v2 output is unchanged; only `dist/backend/build.js` reads them | 02 |
| A hook throws `HttpError(409, m)` | 409 `{"error": m}`, nothing written | 02 |
| A hook throws something else | 500 `{"error": "internal error"}`, logged | 02 |
| Action on an unknown id | 404 `{"error": "<Name> not found"}`, handler not called | 02 |
| `beforeDelete` on an unknown id | 404, hook not called | 02 |
| Spec adds a hook while the custom file exists without it | file untouched; the gate's `tsc` fails naming the missing export (exit 3) | 03 |
| Custom file of a resource that no longer declares hooks or actions | left as it is, `note:` line | 03 |
| Generated file edited since the last run | exit 4 listing it, nothing written; `--force` overwrites it | 03 |
| No manifest, and a file exists at a generated path (first run into a used folder, or an app from before this feature) | exit 4 listing every such path, nothing written, even with `--force` | 03 |
| No manifest, folder empty or holding only custom files / `.codegen-keep` / unrelated files | writes, then writes the manifest | 03 |
| Manifest exists, a file at a generated path is not listed in it | exit 4 listing it, nothing written, even with `--force` | 03 |
| Spec drops a resource | its unedited generated files are deleted; edited ones refused unless `--force` | 03 |
| Path listed in `.codegen-keep` | never written or deleted, even with `--force` | 03 |
| Manifest unreadable, not valid JSON or not the expected shape | exit 4 with a `- ` line naming it and why; nothing written, even with `--force` | 03 |
| `--force` with a custom file that differs from its stub | custom file untouched | 03 |
| Action refused by the server | detail page shows `<p>-alert` with the message, row unchanged | 04 |
| `<app>_action` on a resource without that action | step fails listing the known actions | 04 |

## Design

```
 spec.json ──► validateHouseSpec ► buildApiModel
                                      │ model
            ┌─────────────────────────┼───────────────────────┐
            ▼                         ▼                       ▼
     renderBackend              renderCustomStubs         renderWeb
  (router calls custom.*,       (stub text per resource   (action buttons,
   hooks.ts runtime only         with hooks/actions)       <app>_action)
   when declared)                     │                       │
            │ files                   │ stubs                 │ files
            └──────────────┬──────────┘───────────────────────┘
                           ▼
              planRegen(outDir, files, stubs, keep, manifest, force)
                │ ok: write/delete lists      │ refused: paths
                ▼                              ▼
     write files, stubs if absent,       exit 4, list them,
     delete stale, write manifest        nothing written
                │
                ▼
          gate (npm install, drizzle-kit, tsc, vite, tests) ──► ok:
```

Request path for a declared hook: `router → validate(zod) → custom.beforeX(...) → drizzle write →
custom.afterX(...) → res.json(row)`; a thrown `HttpError` leaves through the existing `errorHandler`.

### Decisions

- **Hook names and signatures** — options: (A) the five named hooks with typed positional arguments
  (§ Interfaces); (B) one `on(event, payload)` dispatcher. Chosen: A. Why: `tsc` checks each hook against
  its resource's types, and a missing export is a compile error naming it; B loses the types.
- **What a before-hook may do** — options: (A) `beforeCreate` may return a changed input, `beforeUpdate` may
  only refuse; (B) both may rewrite their input. Chosen: A. Why: `beforeUpdate` sees three shapes (PATCH, PUT,
  counter); letting it return one would make the router re-check which it got. A rule that derives values on
  update can write through `ctx.db` in `afterUpdate`.
- **Counters call `beforeUpdate`/`afterUpdate`** — options: (A) yes, with `{ op: "counter", action, delta }`;
  (B) a sixth hook. Chosen: A. Why: a counter is an update of the row; keeps the hook list to five, and the
  inventory requirement ("an archived item cannot be adjusted") needs it.
- **One custom file per resource, `src/server/<kebab>.custom.ts`** — options: per resource, or one per app.
  Chosen: per resource. Why: the brief names `<resource>.custom.ts`; the router imports only its own file.
- **Manifest in the app root, `.codegen-manifest.json`** — options: the app root, or a folder such as
  `.codegen/`. Chosen: the root. Why: one file, next to `package.json`, visible in a diff.
- **Earlier file-set checks and the manifest** — `plans/backend-generator/acceptance/story_3_generate_a_house_stack_backend_with_one_command.test.mjs`
  (`written` deep-equals renderBackend's keys) and `plans/ui-generator/acceptance/helpers.mjs` `assertPhase1Files`
  (story_1, story_6, edge_cases) pin the exact files the CLI writes, so a root manifest fails them. Options:
  (A) edit those two spots narrowly, so the file set they compare excludes only `.codegen-manifest.json` and
  every other file still matches exactly; (B) keep the manifest outside the app folder. Chosen: A (plan owner).
  Why: the manifest must travel with the app folder, or a regeneration of a copied or moved app has no record of
  what it generated. Done in ticket 03, under `Floor: allow ticket-edit` (the floor guard counts any edit under
  `plans/` outside the ticket's own plan as a ticket edit); no other test is weakened.
- **How a person marks a file as theirs: `.codegen-keep`** (one app-relative path per line, `#` comments,
  exact paths) — options: (A) a keep file; (B) a marker comment in the file. Chosen: A. Why: works for any
  file type (JSON has no comments) and survives regeneration because the generator never writes it.
- **Refusal exit code 4** — 1 is usage, 2 an invalid spec, 3 a failed gate; 4 is new and means nothing was written.
- **`--force` is narrow** — options: (A) `--force` overrides only an edit to a manifest-listed generated file;
  (B) `--force` also adopts unlisted files and treats a broken manifest as absent. Chosen: A. Why: the brief's
  rule (a) says the generator never touches files not in the manifest; B would let one flag erase a hand-made
  file the generator never wrote.
- **No transaction around hooks** — options: (A) the write and its hooks in one `db.transaction`; (B) no
  transaction. Chosen: B. Why: drizzle's transaction handle is a different type from `Db`, so `ctx.db` would
  change type; an after-hook error answers its error but the write stands, and the stub comment says so.
- **The hooks runtime is copied only when a spec declares hooks or actions** (`backend-runtime/optional/hooks.ts`
  → `src/server/hooks.ts`) — so backend output of specs without them stays byte-identical.
- **The inventory target gets the requirement, from its own spec file** — options: inventory archive, or
  blog slug. Chosen: inventory archive. Why: it needs both a hook and an action, so the UI button and
  `<app>_action` are exercised too; blog slug needs only a hook. Its spec is a new `targets/inventory/spec.json`,
  not an edit of `examples/http/inventory.spec.json`, which the unit tests and the Phase 4 trial read.
- **accept:ui finds that spec by file name, not by a target.json key** — options: (A) a new optional key in
  `target.json` (for example `"uiSpec"`); (B) accept:ui uses `targets/<t>/spec.json` when the file exists,
  else target.json's `spec`. Chosen: B. Why: `plans/backend-generator/acceptance/story_2_browse_the_sample_targets.test.mjs`
  asserts each wired target.json has exactly the keys `spec` and `acceptance` with `spec` in `examples/http/`,
  so any new key, like repointing `spec`, fails that earlier feature's acceptance test; A is rejected.
- **`archived` is an immutable boolean field with default false** — set by the `archive` handler through
  `ctx.db`; the generated update routes cannot change it.
- **Regeneration proof as `npm run accept:regen`** — options: (A) an npm script like `accept:backend`; (B) a
  `node --test` file under `src/`. Chosen: A. Why: it needs the network (`npm install`), and the Test command
  must not.

## Interfaces

Generator functions the tests call (unchanged signatures; tests import the compiled `dist/...js`):

```ts
// src/http/generate.ts   -> dist/http/generate.js
export function buildApiModel(spec: ApiSpec): ApiModel;
// src/backend/render.ts  -> dist/backend/render.js   (paths relative to the app; no drizzle/, no node_modules/)
export function renderBackend(model: ApiModel): Map<string, string>;
// src/web/render.ts      -> dist/web/render.js       (files a --ui <name> app adds to or replaces in renderBackend's)
export function renderWeb(model: ApiModel, name: string): Map<string, string>;
// src/backend/render-custom.ts -> dist/backend/render-custom.js (new): stub text per resource with hooks or actions
export function renderCustomStubs(model: ApiModel): Map<string, string>;
```

Spec (`src/http/spec.ts`), both optional on the `Resource` type only. `API_SPEC_JSON_SCHEMA` and
`validateApiSpec` do not change (see Story 1); the house-stack generator validates with `validateHouseSpec`:

```ts
export type HookName = "beforeCreate" | "afterCreate" | "beforeUpdate" | "afterUpdate" | "beforeDelete";
export type CustomAction = { name: string; label?: string };   // name: ^[a-z][a-z0-9-]*$
// Resource gains: hooks?: HookName[]; actions?: CustomAction[];
export const HOOK_NAMES: readonly HookName[];
// validateApiSpec(spec) plus every hook/action check of Story 1; called only by src/backend/build.ts
export function validateHouseSpec(spec: ApiSpec): string[];
```

Runtime `src/server/hooks.ts` (copied from `backend-runtime/optional/hooks.ts` only when needed):

```ts
export type HookContext = { db: Db };
export type Change<Input> =
  | { op: "update" | "replace"; input: Input }
  | { op: "counter"; action: string; delta: number };
```

Custom file `src/server/<kebab>.custom.ts` for resource `T` (row type `T` from `../db/<kebab>-schema.ts`,
inputs from `../shared/<kebab>.ts`), one export per declared hook or action:

```ts
export async function beforeCreate(input: CreateT, ctx: HookContext): Promise<CreateT>;
export async function afterCreate(row: T, ctx: HookContext): Promise<void>;
export async function beforeUpdate(row: T, change: Change<UpdateT | ReplaceT>, ctx: HookContext): Promise<void>;
export async function afterUpdate(row: T, before: T, ctx: HookContext): Promise<void>;
export async function beforeDelete(row: T, ctx: HookContext): Promise<void>;
export async function <camelActionName>(row: T, body: unknown, ctx: HookContext): Promise<T>;
```

(`Change<...>` names only the input types of the operations the resource has.) Errors: `throw new
HttpError(status, message)` from `./http.ts` (status 400 to 599).

Routes: `POST /<path>/:id/<action>` per declared action.

CLI: `node dist/backend/build.js <spec.json> <outDir> [--ui <name>] [--force]` — exit 0 `ok: ...`; 1 usage;
2 invalid spec; 3 gate failed; 4 refused (an edited or unlisted file at a generated path, an edited stale file,
or a manifest that cannot be used; nothing written). Prints `wrote stub: <path>`,
`note: <path> ...`.

Files in the app: `.codegen-manifest.json` = `{"generator": "seeded-codegen", "files": {"<path>": "<sha256 hex>"}}`
(keys sorted, two-space JSON, trailing newline); `.codegen-keep` (written only by the person).

Module `src/backend/regen.ts` (compiled `dist/backend/regen.js`): `planRegen(...)` returns
`{ write: string[]; delete: string[]; refused: string[]; kept: string[] }` and `applyRegen(...)` writes, deletes
and writes the manifest. The builder names the parameters; tests import them from `dist/backend/regen.js`.

UI: `data-testid="<p>-action-<name>"` on each action button; errors in `<p>-alert`.

Stepper: `<app>_action` with `extra.resource`, `extra.id`, `extra.action`, and one of `extra.values` /
`extra.expect_error`. Under ticket 01's option A (recommended) it lives in the app's
`stepper-site/stepper/sites/<app>/pages/resource_actions.py` and calls `DetailPage.click_action(action) -> bool`
in `stepper-site/poms/<app>/pages/base_page.py`. Under option B it lives in
`stepper-site/stepper/sites/<app>/pages/custom_actions.py` and calls `ActionDetailPage.click_action(action) -> bool`
in `stepper-site/poms/<app>/pages/action_page.py` (`ActionDetailPage` subclasses `DetailPage`); both files, and
`src/web/runtime/action-detail-page.tsx`, exist only in apps whose spec declares an action (Story 4).

Scripts: `npm run accept:regen` (`npm run build && node trial/accept-regen.mjs`), last line
`accept:regen: ok — ...` or `accept:regen: FAILED — <why>` with exit 1.
`trial/accept-ui.mjs` generates a target from `targets/<t>/spec.json` when that file exists (else from
target.json's `spec`, as today) and copies `targets/<t>/custom/` (when present) into `out/accept-ui/<t>/app/`
before generating. `trial/accept-backend.mjs` is unchanged and still reads target.json's `spec`.

## Migration and compatibility

Specs without `hooks`/`actions` generate the same per-resource files and backend as before. Every app gains
`.codegen-manifest.json`. An app generated before this feature has no manifest, so regenerating into it is
refused (exit 4, every clashing path listed, `--force` does not help): the person generates into a new folder
and copies their own files across, or removes the listed files. That is the price of never touching a file the
generator cannot prove it wrote. Whether the copied web runtime and
stepper templates may change once for every `--ui` app is ticket 01.

## Risks

- The v2 generator ignores `hooks` and `actions` (as it ignores any unknown key today), so a spec carrying them
  generates there without its escape hatches. Accepted: the brief keeps the v2 path and the schema the seeded
  trial sends byte-for-byte unchanged, and only the house-stack generator reads them.

- A custom hook that refuses the generated tests' sample requests fails the gate — the inventory hook refuses
  only counters on archived items, which the generated tests never create.
- The refusal check is the only thing between a regeneration and a lost hand edit — level 3 review, and unit
  tests in a temp folder for every row of the edge-case table.
- Stubs for several resources share lines; the repo's duplicate check covers only shared/db/router files, so
  stubs are outside it.
