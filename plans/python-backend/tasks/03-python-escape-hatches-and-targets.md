# Add hooks, custom actions and safe regeneration to the Python app, and port the targets' custom rules

Type: task
Status: resolved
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

Work started at `962d96b30753014dafdda008258a11cfeb96fca0`. Test-only commit: `edbdefb`.

**Built**

- `python-runtime/optional/hooks.py` (new): `HookContext(db)`, `InputChange[I](op, input)`, `CounterChange(action, delta, op="counter")`,
  `type Change[I] = InputChange[I] | CounterChange`, and `action_route(db, what, load, model, handler)`. That one
  helper serves every action route: it decodes the id (`path_id`), loads the row in the transaction (404 first),
  calls the handler with the row model, the raw body (`{}` when none was sent) and the context, and answers the
  returned row.
- `src/backend/python/render.ts`: copies `optional/hooks.py` to `server/hooks.py` only when some resource declares
  hooks or actions.
- `src/backend/python/render-custom.ts` (new): `renderPythonCustomStubs`, `pythonCustomPath`, `customModule`,
  `actionFunctionName`, `HOOK_FUNCTIONS`. Each hook stub has the § Interfaces signature and a docstring that says
  when it runs. A stub hook does nothing (`before_create` returns its input). A stub action raises
  `HttpError(501, "<name> is not implemented: write it in server/<module>_custom.py")`. `before_update` takes
  `Change[Never]` when the resource has neither replace nor update. A model named like a runtime name (`Change`,
  `HookContext`, …) is imported through its module.
- `src/backend/python/render-fastapi.ts`: for a resource with hooks or actions, the router imports
  `server.<module>_custom` and calls each declared hook where render-express.ts calls it, all inside the request's
  one `db.transaction()`, with `ctx = HookContext(db=conn)`:
  - create: before_create, then refs, the insert, after_create.
  - PUT and PATCH: before_update with `InputChange`; after_update after the write, and not on an empty change, as
    in TS.
  - counters: `CounterChange(action, delta=int(delta))`.
  - DELETE: loads the row first only with before_delete; the hook runs after the restrict guards.
  - One `routes.add_api_route("/<path>/{id}/<action>", action_route(...), methods=["POST"])` per action.
  Without hooks or actions the output does not change: a hash test pins it.
- `src/backend/python/render-pytest.ts`: the hook-aware boolean sample (the default, on a resource with hooks or
  actions). `input_<module>` binds `n` only when a sample uses it (see Decisions).
- `src/backend/python/render-sqlalchemy.ts` (`checkPythonNames`): a resource whose module would end in `_custom`
  is refused (exit 2) (see Decisions).
- `src/backend/build.ts`: the hooks/actions refusal is gone. The Python stubs go through `planRegen`/`applyRegen`
  (`wrote stub:`, `note:`). The Python gate leaves noted orphan `server/*_custom.py` files out of ruff and mypy.
- `src/backend/regen.ts`: `isCustom` is `*.custom.ts` or `*_custom.py`, at any depth. The `note:` scan reads
  `src/server/*.custom.ts` and `server/*_custom.py`.
- `trial/accept-regen.mjs`: `--backend typescript|python`. Python runs the same scenario in
  `out/accept-regen-python/` with `--backend python`, no `--ui`, and the custom file `server/todo_custom.py`. The
  expected changes come from `renderPythonBackend`. New `migrations/versions/` files are allowed. `.venv`, the
  tool caches and `__pycache__` are not compared. Any other argument list exits 1 with the usage line.
- New: `targets/{booking,orders,projects,inventory}/custom-python/server/*_custom.py`, ports of each
  `custom/src/server/*.custom.ts` with the same statuses and messages.
- Tests: `render-custom.test.ts` (new); additions to `render-fastapi.test.ts`, `render.test.ts`,
  `render-pytest.test.ts`, `regen.test.ts` (existing tests unchanged, 6 added) and `build.test.ts`. In
  `build.test.ts`, the test "--backend python with hooks exits 1 … not supported yet" pinned the old behaviour. It
  was replaced in the test-only commit by "writes server/<module>_custom.py once, as a stub, before the gate".

**Proof** (all run fresh after the last code change)

- Unit tests: `npm run build --silent && node --test "dist/**/*.test.js"` printed `# tests 626`, `# pass 626`,
  `# fail 0`, `# skipped 0`, exit 0. Run alone, `dist/render-golden.test.js` gave 12/12 and
  `dist/backend/regen.test.js` 39/39. `git diff 962d96b -- src/render-golden.test.ts src/render-golden.test.json`
  is empty. The regen.test.ts diff adds 97 lines and removes none. At the test-only commit `edbdefb`, `tsc`
  failed with `Cannot find module './render-custom'`. The other new tests failed against the old code: 6 in
  render-fastapi, 2 in render, 1 in render-pytest, 4 in regen and 2 in build.
- `rm -rf out/check-py-03 && … build.js src/fixtures/hooks.spec.json out/check-py-03 --backend python` printed
  `wrote stub: server/item_custom.py`, then `ok: 1 resources, Python backend, ruff and strict mypy clean, generated
  tests passed`, exit 0.
- `node trial/accept-backend.mjs --backend python` printed blog 5/0, booking 11/0, books 6/0, contacts 5/0,
  inventory 5/0, orders 14/0, projects 14/0, todo 6/0 and `66 passed, 0 failed`, exit 0.
- `node trial/accept-regen.mjs --backend python` printed `accept:regen: ok — custom edit kept, 4 generated files
  changed, app built and tested`, exit 0. The app has two Alembic revisions, the second adding the column.
  `--backend ruby`, `--backend`, `--backend python extra` and `--backend python --backend python` each exited 1
  with the usage line.
- Not in Done when:
  - The acceptance files (unchanged) all passed: story_1 16/16, story_4 15/15 (re-run in full after the last
    code change), story_5 3/3. The edge_cases rows marked 03 passed 6/6: `pass_`, overlapping bookings, orders
    placed at once, a non-HttpError raise, regenerating without the hooks, and switching the stack and back.
  - `node trial/accept-regen.mjs` (TypeScript, default) still printed `accept:regen: ok — custom edit kept, 8
    generated files changed`.
  - `targets/inventory/spec.json` with `custom-python/` copied in passed the gate. By curl, a client
    `archived: true` was stored as false, adjust worked, archive set it, adjust then answered 409 `the item is
    archived; its stock cannot be adjusted`, and archive of an unknown id answered 404 `Item not found`.

**Decisions**

- **A noted orphan custom file is left out of ruff and mypy.** The story_4 test "regeneration prints note: …"
  first failed with `GATE FAILED (mypy): server/note_custom.py: Cannot find … module named "server.hooks"`.
  `server/hooks.py` goes away with the last hook, and the orphan still imports it. The note already says nothing
  imports the file, so the gate now passes each `server/*_custom.py` in `plan.notes` as
  `ruff --extend-exclude <path>` and `mypy --exclude ^<path>$`. With no orphans the commands are as before
  (`build.test.ts` checks both cases with a recording stand-in `.venv/bin/python`). The TypeScript app would fail
  `tsc` the same way (its tsconfig includes `src`). I left that unchanged: TypeScript is out of scope.
- **`HookContext` and the changes are frozen dataclasses with PEP 695 generics.** Probed with mypy 2.4.1 strict:
  `change.op == "counter"` narrows the union, an `InputChange[UpdateX]` is accepted where
  `Change[ReplaceX | UpdateX]` is expected, and `Change[X]` subscripts at run time. `model_copy(update=…)` adds
  the keys to `model_fields_set`, so a value a before_create hook sets is written by
  `model_dump(exclude_unset=True)`.
- **`CounterChange.delta` is an `int`.** The router passes `int(delta)` (the body reader gives a float only beyond
  2^53, which the 32-bit bounds refuse anyway), so a hook sees an `int` and the SQL still uses the value read.
- **Action handlers get the raw body** (`request_json`: any JSON value, `{}` when there was none), as TS passes
  `req.body`. Handlers are not refused a non-object body. The answer is serialised inside the transaction, so a row
  that cannot be serialised is a 500 that also undoes the write.
- **`input_<module>` binds `n` only when used.** This fixes a ticket-02 emitter bug found by the first orders run.
  `OrderLine`'s samples are all constants, so ruff failed on `F841 n is assigned but never used`. The call to
  `next_call` stays, so the counts match TS.
- **A resource whose module ends in `_custom` is refused** (exit 2, naming it). Regeneration and the layout check
  treat any `*_custom.py` as the person's own. Without the refusal, `server/models/price_custom.py` would never be
  written.
- **Stub docstrings are wrapped at 116 columns.** A label goes in as a JSON string. JSON's escapes are Python
  escapes, so `"""` in a label cannot close the docstring.

**Shortcuts taken**

- An orphan custom file that another of the person's modules still imports is still followed by mypy (`--exclude`
  only affects discovery). It would fail the gate. Worth fixing only if someone keeps custom modules that import
  each other.
- `python-runtime/optional/hooks.py` has no test of its own in `python-runtime/tests/`. It is covered through
  generated apps (story_4, the targets, edge cases).

**For later tickets**

- 04: `renderPythonBackend` still takes no options. With `--ui`, also copy `optional/web.py`. The copy loop skips
  `optional/` and copies `hooks.py` separately, after the loop.
- 05: `accept-regen.mjs --backend python` exists. CI's matrix can call it. The npm script `accept:regen:python`
  is still to add.
