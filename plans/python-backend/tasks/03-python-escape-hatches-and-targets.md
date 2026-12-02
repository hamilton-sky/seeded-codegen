# Add hooks, custom actions and safe regeneration to the Python app, and port the targets' custom rules

Type: task
Status: open
Blocked by: 02
Test first: yes
Level: 3
Builder: backend
Acceptance: npm run build --silent && node --test plans/python-backend/acceptance/story_1_generate_a_python_backend_with_one_flag.test.mjs plans/python-backend/acceptance/story_4_hooks_custom_actions_and_safe_regeneration_in_python.test.mjs plans/python-backend/acceptance/story_5_every_target_s_http_acceptance_passes_on_python.test.mjs
Touches: src/backend/python/, python-runtime/, src/backend/build.ts, src/backend/build.test.ts, src/backend/regen.ts, src/backend/regen.test.ts, trial/accept-regen.mjs, targets/booking/custom-python/, targets/orders/custom-python/, targets/projects/custom-python/, targets/inventory/custom-python/

Builds spec.md § Story 4 and § Story 5, with the custom file API of spec.md § Interfaces. Blocked by 02 because
the hook-aware sampling goes into `render-pytest.ts`, which 02 rewrites.

- `python-runtime/optional/hooks.py` (new): `HookContext`, `InputChange`, `CounterChange`, `Change`, and the one
  helper the action routes share (load the row in the transaction, call the handler, answer the row it returns),
  so nothing is repeated per resource. `renderPythonBackend` copies it to the app's new `server/hooks.py` only when some
  resource declares hooks or actions, as `src/backend/render.ts` does for `hooks.ts`.
- `src/backend/python/render-fastapi.ts` (new in 01): for a resource with hooks or actions, import
  `server.<module>_custom` and call each declared hook where `src/backend/render-express.ts` calls it (create,
  replace, update, counters with `CounterChange`, delete loading the row first only with `before_delete`), all in
  the request's one transaction with `ctx.db` its connection; one `POST /<path>/:id/<action>` per action. A
  resource without them renders exactly as after ticket 02.
- `src/backend/python/render-custom.ts` (new): `renderPythonCustomStubs(model)`: typed stubs that pass ruff and
  mypy strict, each hook a no-op with a comment saying when it runs, each action raising
  `HttpError(501, "<name> is not implemented: write it in server/<module>_custom.py")`. Action function names per
  spec.md § Interfaces (snake case, `_` after a keyword).
- `src/backend/python/render-pytest.ts` (new in 01): the hook-aware sampling of `render-tests.ts` (booleans with a default
  sampled at the default, dates in declaration order).
- `src/backend/build.ts`: with `--backend python`, the stubs go through `planRegen`/`applyRegen` as the
  TypeScript stubs do (`wrote stub:`, `note:` lines).
- `src/backend/regen.ts`: a custom file is `*.custom.ts` or `*_custom.py` (never written over, stub only when
  absent), and the `note:` scan also reads `server/*_custom.py`. Tests in `regen.test.ts` for each new rule, and
  the existing tests unchanged. (The layout check learned the Python files in 01.)
- `trial/accept-regen.mjs`: `--backend typescript|python`; with `python`, the same scenario in
  `out/accept-regen-python/` with `--backend python` (no `--ui` yet), editing the new stub `server/todo_custom.py`, computing
  the expected changes with `renderPythonBackend`, and allowing new files under `migrations/versions/` as it
  allows new `drizzle/` files. Anything else after `--backend` exits 1.
- New: `targets/booking/custom-python/server/booking_custom.py`, `targets/orders/custom-python/server/order_custom.py`
  and `order_line_custom.py` (new), `targets/projects/custom-python/server/project_custom.py` and `task_custom.py` (new),
  `targets/inventory/custom-python/server/item_custom.py` (new): the same rules as each target's
  `custom/src/server/*.custom.ts`, with the same statuses and messages, written against the API of spec.md
  § Interfaces.

## Not in this ticket

- The UI on the Python backend, `trial/accept-ui.mjs --backend python`, and `--ui todo` in
  `accept-regen --backend python` — ticket 04.
- npm scripts, CI and docs — ticket 05.
- Any change to `targets/<t>/custom/` or to the TypeScript router.

## Done when

- The unit tests pass, `src/render-golden.test.ts` and `regen.test.ts` among them.
- `src/fixtures/hooks.spec.json` (all five hooks and an action) generates with `--backend python`, prints
  `wrote stub:` and passes the gate.
- All 8 targets pass their acceptance files on Python: `66 passed, 0 failed`.
- `node trial/accept-regen.mjs --backend python` prints `accept:regen: ok`.

```check
# The conductor runs this block before review.
$ npm run build --silent && node --test "dist/**/*.test.js"
prints # fail 0
$ rm -rf out/check-py-03 && npm run build --silent && node dist/backend/build.js src/fixtures/hooks.spec.json out/check-py-03 --backend python
prints wrote stub:
needs the network (pip install) and python3.13
$ npm run build --silent && node trial/accept-backend.mjs --backend python
prints 66 passed, 0 failed
needs the network (pip install) and python3.13
$ npm run build --silent && node trial/accept-regen.mjs --backend python
prints accept:regen: ok
needs the network (pip install, npm install) and python3.13
```

## Reference

- spec.md § Story 4, § Story 5, § Interfaces (custom file API), § Edge cases (rows marked 03)
- `src/backend/render-express.ts`, `src/backend/render-custom.ts`, `backend-runtime/optional/hooks.ts`
  (read-only: where each hook is called and what the stub says)
- `targets/*/custom/src/server/*.custom.ts` (read-only: the rules to port) and `targets/*/requests.md`
- `trial/acceptance/06-booking.test.mjs`, `07-orders.test.mjs`, `08-projects.test.mjs` (read-only)

## Answer
