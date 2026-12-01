# Add hooks and custom actions to the spec, the router, the runtime and the stubs

Type: task
Status: open
Blocked by: —
Test first: yes
Level: 3
Builder: backend
Acceptance: npm run build --silent && node --test plans/escape-hatches/acceptance/story_1_declare_hooks_and_actions_in_a_spec.test.mjs plans/escape-hatches/acceptance/story_2_bespoke_rules_run_in_the_generated_server.test.mjs
Touches: src/http/spec.ts, src/http/spec.test.ts, src/backend/render.ts, src/backend/render.test.ts, src/backend/render-express.ts, src/backend/render-express.test.ts, src/backend/render-custom.ts, src/backend/render-custom.test.ts, src/backend/build.ts, src/backend/build.test.ts, src/render-golden.test.ts, src/fixtures/, backend-runtime/optional/

First, before any other change, add `src/render-golden.test.ts` (new) and `src/fixtures/render-golden.json`
(new): for each `examples/http/*.spec.json`, the sha256 of every file `renderBackend(model)` returns and of
every file `renderWeb(model, <name>)` returns, captured from the code as it is now; the test recomputes them and
fails naming any file whose hash moved. The same test also pins `sha256(JSON.stringify(API_SPEC_JSON_SCHEMA))` at
`36a1ef3d4edfe8ddc99db23cd1a334249dbceb40efa55add529752d5aac2e1d6` (the value from the code as it is now).
This locks spec.md § Story 1's last bullet; only the action-button work may later change web
hashes, and only for the files the settle ticket's Answer names.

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
