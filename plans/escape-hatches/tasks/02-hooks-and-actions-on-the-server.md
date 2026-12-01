# Add hooks and custom actions to the spec, the router, the runtime and the stubs

Type: task
Status: resolved
Blocked by: —
Test first: yes
Level: 3
Builder: backend
Acceptance: npm run build --silent && node --test plans/escape-hatches/acceptance/story_1_declare_hooks_and_actions_in_a_spec.test.mjs plans/escape-hatches/acceptance/story_2_bespoke_rules_run_in_the_generated_server.test.mjs
Touches: src/http/spec.ts, src/http/spec.test.ts, src/backend/render.ts, src/backend/render.test.ts, src/backend/render-express.ts, src/backend/render-express.test.ts, src/backend/render-custom.ts, src/backend/render-custom.test.ts, src/backend/build.ts, src/backend/build.test.ts, src/render-golden.test.ts, src/render-golden.test.json, src/fixtures/, backend-runtime/optional/

First, before any other change, add `src/render-golden.test.ts` (new) and
`src/render-golden.test.json` (new; the golden data, named to match the conductor's test pattern `*.test.*` so the commit holding it is a
test-only commit — not under `src/fixtures/`, which is not a test path): for each `examples/http/*.spec.json`, the sha256 of every file `renderBackend(model)` returns and of
every file `renderWeb(model, <name>)` returns, captured from the code as it is now; the test recomputes them and
fails naming any file whose hash moved. The same test also pins `sha256(JSON.stringify(API_SPEC_JSON_SCHEMA))` at
`36a1ef3d4edfe8ddc99db23cd1a334249dbceb40efa55add529752d5aac2e1d6` (the value from the code as it is now).
This locks spec.md § Story 1's last bullet; only the action-button work may later change web
hashes, and only for the files the settle ticket's Answer names.

Round 1 put the golden data at `src/fixtures/render-golden.json`, so its test commit (`f794c56`) was not
test-only. Move it to `src/render-golden.test.json` (new; same content, `git mv`), point `src/render-golden.test.ts`
at the new path, and recover the commit order as the round 1 review finding says (a commit changing only test
files, then the code; no history rewrite). `src/fixtures/hooks.spec.json` is input for the generator check, not
a test file, and stays where it is with the code.

Then build spec.md § Story 1 and § Story 2 (signatures in § Interfaces):

- `src/http/spec.ts`: `HookName`, `HOOK_NAMES`, `CustomAction`, and optional `hooks` and `actions` on the
  `Resource` **type** only. Do not touch `API_SPEC_JSON_SCHEMA` (`trial/run-seeded.mjs` sends it to the model
  as its structured-output schema) or `validateApiSpec`: the seeded trial arm and the v2 CLI
  (`src/http/build.ts`, not in Touches) must behave byte-for-byte as before. Add
  `validateHouseSpec(spec)`: `validateApiSpec(spec)` plus every case in § Story 1's second bullet, with a
  model-readable message. Tests in new `src/http/spec.test.ts`, including that `validateApiSpec` still returns
  `[]` for a spec carrying hooks and actions (it ignores them, as today).
- `src/backend/build.ts`: call `validateHouseSpec` instead of `validateApiSpec`; `shapeErrors` checks
  `hooks`/`actions` are arrays when present; the write loop also
  writes each stub from `renderCustomStubs` only when the file does not exist yet, and prints
  `wrote stub: <path>`. (The manifest and refusals are ticket 03.)
- `backend-runtime/optional/hooks.ts` (new): `HookContext`, `Change<Input>`, and whatever small helper the
  routers share (for example the action route: load, call, `res.json`), so nothing is duplicated per resource.
  `renderBackend` copies it to the app's `src/server/hooks.ts` (new, in the app) only when some resource declares hooks or actions.
- `src/backend/render-express.ts` `renderRouter`: for a resource with hooks or actions, import
  `./<kebab>.custom.ts` and call the hooks where § Story 2 says (counters call `beforeUpdate`/`afterUpdate`
  with `{ op: "counter", action, delta }`; `delete` loads the row first only when `beforeDelete` is declared),
  and add one `POST /:id/<name>` route per action. A resource without them renders exactly as today.
- `src/backend/render-custom.ts` (new): `renderCustomStubs(model): Map<path, text>` — one stub per resource with
  hooks or actions, typed per § Interfaces, each hook a no-op with a comment saying when it runs and what it is
  for (and that an after-hook's error does not undo the write), each action
  `throw new HttpError(501, "<name> is not implemented: write it in src/server/<kebab>.custom.ts")`.

## Not in this ticket

- The manifest, `.codegen-keep`, refusing edited files, deleting stale files and `--force` — ticket 03.
- The detail-page button and `<app>_action` — ticket 04.
- The inventory spec and custom file — ticket 05.

## Done when

- The unit tests pass, including the golden test unchanged since its first commit, spec validation for every
  row of § Edge cases marked 02, and router text tests for each hook point and an action route.
- `API_SPEC_JSON_SCHEMA` is unchanged: its sha256 still prints
  `36a1ef3d4edfe8ddc99db23cd1a334249dbceb40efa55add529752d5aac2e1d6`, and `src/http/build.ts` and
  `trial/run-seeded.mjs` are not in the diff (outside Touches).
- A spec with all five hooks and one action on one resource (a fixture under `src/fixtures/`) generates with
  stubs and passes the gate: after `rm -rf out/check-eh-02`, `node dist/backend/build.js src/fixtures/hooks.spec.json out/check-eh-02 --ui hooks`
  prints `wrote stub:` and a line starting `ok:`.

```check
# The conductor runs this block before review.
$ npm run build --silent && node --test "dist/**/*.test.js"
prints # fail 0
$ npm run build --silent && node -e "console.log(require('crypto').createHash('sha256').update(JSON.stringify(require('./dist/http/spec.js').API_SPEC_JSON_SCHEMA)).digest('hex'))"
prints 36a1ef3d4edfe8ddc99db23cd1a334249dbceb40efa55add529752d5aac2e1d6
$ rm -rf out/check-eh-02 && npm run build --silent && node dist/backend/build.js src/fixtures/hooks.spec.json out/check-eh-02 --ui hooks
prints ok:
needs network
```

## Reference

- spec.md § Story 1, § Story 2, § Interfaces, § Decisions, § Edge cases
- `src/backend/render-express.ts` (`renderRouter`, `handler`), `backend-runtime/http.ts` (read-only:
  `HttpError`, `found`, `errorHandler`), `src/backend/render.ts` (`RUNTIME_DIR`, `renderBackend`)
- Existing byte-identical precedent: `src/backend/render-express.test.ts` ("renderApp without ui is
  byte-identical to before the ui option")

## Answer

Work started at `23f1cce34685364514ad61b7324c7c33e9cbdf50` (round 2 at `52a45cf9ef503adeb8e34314bb0306de471f1de9`).
Commit order after the round 2 recovery: `76825de` backs out round 1 (every file outside the plan folder back to
`23f1cce`); `fb5e2a4` (`test(escape-hatches): 02 failing test`) adds only test files (the `*.test.ts` files and
`src/render-golden.test.json`; `git diff --name-only 23f1cce fb5e2a4` lists nothing else outside `plans/`); at it
`npm run build` exits 2 on the missing `validateHouseSpec`, `HOOK_NAMES`, `actionExportName` and the
`hooks`/`actions` fields; the next commit restores the production files from `2c81b28`. The round 1 commits
`f794c56` and `2c81b28` stay in history.

**Built**:
- `src/render-golden.test.ts` + `src/render-golden.test.json` (new, first): sha256 of every file `renderBackend`
  and `renderWeb(model, <stem>)` return for the five example specs, plus the schema hash, captured from the code
  at `23f1cce` before any other change. Fails naming each path whose hash moved, that is new, or that is gone.
- `src/http/spec.ts`: `HookName`, `CustomAction`, `HOOK_NAMES`, optional `hooks`/`actions` on the `Resource` type,
  `actionExportName(name)` (camel case, used by validation, the router and the stub), and `validateHouseSpec`.
  `API_SPEC_JSON_SCHEMA` and `validateApiSpec` untouched.
- `backend-runtime/optional/hooks.ts` (new): `HookContext`, `Change<Input>`, and `actionRoute(load, handler, ctx)`
  (load -> handler(row, req.body, ctx) -> `res.json`), shared by every router so nothing is duplicated.
- `src/backend/render.ts`: copies it to `src/server/hooks.ts` only when some resource declares a non-empty
  `hooks` or `actions`.
- `src/backend/render-express.ts` `renderRouter`: for a resource with hooks or actions, `import * as custom from
  "./<kebab>.custom.ts"`, `import { actionRoute?, type HookContext } from "./hooks.ts"`, one `const ctx: HookContext
  = { db }`, the hook calls of § Story 2 (only the declared ones), and `router.post("/:id/<name>",
  actionRoute(load<T>, custom.<camel>, ctx))` per action. A resource without them takes the old code path unchanged.
- `src/backend/render-custom.ts` (new): `renderCustomStubs(model)`, plus `declaresCustom` and `customPath`.
- `src/backend/build.ts`: `validateHouseSpec`; `shapeErrors` checks `hooks`/`actions` are arrays when present;
  after the generated files, writes each stub only when the file does not exist (`flag: "wx"`) and prints
  `wrote stub: <path>`.
- `src/fixtures/hooks.spec.json` (new): Item with all five hooks, a counter and the `archive` action.
- Tests: `src/http/spec.test.ts` (new), `src/backend/render-custom.test.ts` (new), and added cases in
  `render-express.test.ts`, `render.test.ts`, `build.test.ts`.

**Proof**:
- Unit tests: `npm run build --silent && node --test "dist/**/*.test.js"` -> `# tests 243`, `# pass 243`,
  `# fail 0` (run once because it is this ticket's check block; the conductor's gate is still the one that counts).
  The golden test is unchanged since its first commit `fb5e2a4`: `git diff --quiet fb5e2a4 -- src/render-golden.test.ts
  src/render-golden.test.json` exits 0 (round 2 run: 243 pass, 0 fail; schema hash and generator check re-run, same output). Every § Edge cases row marked 02 that is about validation has a case
  in `spec.test.ts` (unknown/duplicate/never-run hook; action clashing with a counter, a nestedList path, another
  action, a hook export; not arrays) and the CLI side in `build.test.ts` (exit 2, one `- ` line per problem, no
  folder). Router text tests cover each hook point (create, PATCH, PUT, counter, delete with and without
  `beforeDelete`) and the action route. The runtime rows (HttpError 409, other error 500, 404 on unknown id for
  an action and for `beforeDelete`) were run end to end by the ticket's Acceptance command: `node --test
  .../story_1_*.test.mjs .../story_2_*.test.mjs` -> `# pass 31`, `# fail 0`.
- Schema unchanged: the check's `node -e ... API_SPEC_JSON_SCHEMA` printed
  `36a1ef3d4edfe8ddc99db23cd1a334249dbceb40efa55add529752d5aac2e1d6`; `git diff --name-only 23f1cce` lists
  neither `src/http/build.ts` nor `trial/run-seeded.mjs`.
- Fixture generates: `rm -rf out/check-eh-02 && npm run build --silent && node dist/backend/build.js
  src/fixtures/hooks.spec.json out/check-eh-02 --ui hooks` printed `wrote stub: src/server/item.custom.ts` and
  `ok: 1 resources, UI "hooks" built, strict tsc clean (server and web), generated tests passed -> ...`, exit 0.
  A second run into the same folder after appending a line to the custom file printed no `wrote stub:`, `ok:`,
  and the appended line was still there.

**Decisions**:
- Order inside DELETE with `beforeDelete`: load (404), then the restrict guards (409), then `beforeDelete`, then the
  delete; a delete the database would refuse anyway never reaches the hook.
- `beforeUpdate` runs on an empty PATCH/PUT body too (the body validated); `afterUpdate` only after a write, so an
  empty-body PATCH that writes nothing does not call it. A counter that hits its bound (409) calls `beforeUpdate`
  but not `afterUpdate`.
- `afterCreate` gets `found(row, "<Name>")` so the stub can type it as the row, not `row | undefined`.
- Two checks beyond § Story 1's list, because without them the spec would pass validation and fail the gate with
  a tsc syntax error: an action whose export name is a reserved word (`delete`, `new`, ...) or has no valid name
  (`a--b`, `archive-`), and two actions with one export name (`a1` and `a-1`). A non-object action, a non-string
  name or label, and a non-string hook are messages, never crashes.
- Hooks are emitted in `HOOK_NAMES` order in the stub whatever the spec's order, so the stub is stable.
- The hook import is `import { type HookContext }` (inline `type`) rather than `import type`, so one line covers the
  action case too; under the app's `verbatimModuleSyntax` it leaves an empty side-effect import of a types-only
  file, which is harmless.

**Shortcuts taken**: none.

**For later tickets**:
- 03: stubs are written by the loop in `build.ts` right after the generated files, guarded by `existsSync` and
  `flag: "wx"`; `planRegen`/`applyRegen` should take over that loop. `renderCustomStubs`, `declaresCustom` and
  `customPath` live in `src/backend/render-custom.ts`. `renderBackend` never returns a `*.custom.ts` path.
- 04: `actionExportName` (spec.ts) is the camel-case rule; the action route is `POST /<path>/:id/<name>` with any
  body, through `actionRoute` in the copied `src/server/hooks.ts`. `CustomAction.label` is validated only as a
  string when present.
- Any change to backend output for the example specs, or to `renderWeb` output other than the four files ticket 01
  names, now fails `src/render-golden.test.ts`. Ticket 04 must update `src/render-golden.test.json` (new; moved from `src/fixtures/render-golden.json` in the repair) for exactly
  those four web paths (per spec) and nothing else.

**Review fixes**:
- Round 1, test first: the golden data moved from `src/fixtures/render-golden.json` to `src/render-golden.test.json`
  (byte-identical content; the test's path and header comment point at it), and the commit order was recovered
  without rewriting history: back-out commit, then the test-only commit `fb5e2a4`, then the code restored with
  `git checkout 2c81b28 -- <paths>`. The test and production file contents are otherwise identical to round 1.
  Not a literal `git mv`: the file was removed in the back-out and re-added at the new path in `fb5e2a4`, because a
  rename inside the test commit would also list the old non-test path and disqualify it.

## Review findings (round 1, test first)

no commit between base and HEAD changes only test files. Commit the failing test alone first, then the code. A test commit does not count when earlier commits already changed production files. If the test and the code are in one commit (or the test commit sits on top of code that is already there), recover: revert that commit, commit the test files alone, then restore the production files in a later commit (git checkout <the old commit> -- <paths>). Do not rewrite history.
