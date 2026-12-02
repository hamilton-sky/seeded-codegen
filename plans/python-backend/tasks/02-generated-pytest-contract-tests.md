# Generate the full pytest contract tests for every resource, ref and counter

Type: task
Status: resolved
Blocked by: 01
Test first: yes
Level: 3
Builder: backend
Acceptance: npm run build --silent && node --test plans/python-backend/acceptance/story_3_the_generated_python_app_passes_its_own_gate.test.mjs
Touches: src/backend/python/render-pytest.ts, src/backend/python/render-pytest.test.ts, src/backend/python/render-fastapi.ts, src/backend/python/render-pydantic.ts, src/backend/python/render-sqlalchemy.ts, python-runtime/

Builds spec.md § Story 3's second and third bullets. Port the per-resource, per-ref and per-counter tests of
`src/backend/render-tests.ts` (`helpers`, `resourceTests`, `refTests`, `counterTests`, and the sampling rules:
`sampleValue`, `sampleRange`, `holdsTwo`, dates in declaration order) to `render-pytest.ts`, so
the app's `tests/test_app.py` (new in 01) checks per resource what the TypeScript app's `test/app.test.ts` checks, against the in-process app of ticket 01's
fixtures. Each pytest test's docstring is the TypeScript test's title, word for word.

Ticket 01 rendered the routers; when a ported test fails, the fix goes in the Python emitter or the runtime that
is wrong (`render-fastapi.ts`, `render-pydantic.ts`, `render-sqlalchemy.ts`, `python-runtime/`), never in the
test, and the fix is named in the Answer.

Hook-aware sampling (render-tests.ts's rule for resources with hooks or actions) comes with the hooks in ticket 03.

## Not in this ticket

- Tests for hooks and actions, and the `--ui` root tests (`GET /` redirects to `/ui/`) — tickets 03 and 04 add
  them with the code they test.
- Any change to `src/backend/render-tests.ts` or the TypeScript output.

## Done when

- The unit tests pass, including a parity test in `render-pytest.test.ts`: for the five `examples/http/*.spec.json`
  and the kitchen fixture, the set of docstrings `renderPythonBackend` puts in the new app file `tests/test_app.py` equals the set of
  titles `renderTests` puts in the TypeScript app's `test/app.test.ts` (rendered new for each app).
- The kitchen fixture and the blog example generate and pass the gate with the full tests.

```check
# The conductor runs this block before review.
$ npm run build --silent && node --test "dist/**/*.test.js"
prints # fail 0
$ rm -rf out/check-py-02 && npm run build --silent && node dist/backend/build.js src/fixtures/python-kitchen.spec.json out/check-py-02 --backend python
prints ok:
needs the network (pip install) and python3.13
$ rm -rf out/check-py-02-blog && npm run build --silent && node dist/backend/build.js examples/http/blog.spec.json out/check-py-02-blog --backend python
prints ok:
needs the network (pip install) and python3.13
```

## Reference

- spec.md § Story 3
- `src/backend/render-tests.ts` (read-only: the tests to port)
- ticket 01's Answer: the fixtures in the app's `tests/test_app.py` (new in 01) and how the runtime was laid out

## Answer

Work started at `1606077b635022cbfd18ceec9bd6c5519d8199b2`. Test-only commit: `3153537`.

**Built**

- `src/backend/python/render-pytest.ts`: the ports of render-tests.ts's `helpers`, `resourceTests`, `refTests` and
  `counterTests`, and of its sampling rules (`counterBounds`, `fieldRange`, `stepRange`, `sampleRange`, `holdsTwo`,
  `dateFields`, `sampleValue`, `article`, `outside`). `tests/test_app.py` now has `Row`, `Reply`, `seq`/`parents`
  (cleared by the `empty_tables` fixture), `next_call`, `call`, `post`, and per resource `input_<module>`,
  `make_<module>` and, for a parent, `shared_<module>`.
- `src/backend/python/render-pytest.test.ts`: the parity test for the kitchen fixture and the five
  `examples/http/*.spec.json`, plus one test of the sample value expressions. The old test that pinned the docstrings
  to the 4 file-level titles was replaced, because it pinned the old behaviour.
- No emitter or runtime fix was needed. Every ported test passed the first time it ran against the Python app.

**Proof** (run fresh after the last code change)

- Unit tests: `npm run build --silent && node --test "dist/**/*.test.js"` printed `# tests 589`, `# pass 589`,
  `# fail 0`. The parity test is green for all 6 specs: the docstrings of `tests/test_app.py` equal the titles of
  `test/app.test.ts` as a multiset (sorted arrays compared), and every `def test_` has a docstring and its own name.
  At the test-only commit `3153537`, 7 of the 9 tests in `render-pytest.test.js` failed with
  `the docstrings are the TypeScript titles, as a multiset` (and the sample-values test failed).
- Kitchen: `node dist/backend/build.js src/fixtures/python-kitchen.spec.json out/check-py-02 --backend python`
  printed `ok: 4 resources, Python backend, ruff and strict mypy clean, generated tests passed`. Its
  `tests/test_app.py` has 64 `def test_`, and pytest printed `64 passed`.
- Blog: `... examples/http/blog.spec.json out/check-py-02-blog --backend python` printed `ok: 2 resources, ...`, and
  pytest printed `23 passed`.
- Extra, not in Done when: books, contacts, inventory and todos each printed `ok:` through the gate. A scratch edge
  spec also printed `ok:` with `62 passed`, and its 62 docstrings equal its 62 TypeScript titles. That spec has a
  unique boolean, a unique integer in -5..5, unique numbers bounded on both sides and on the max side only, a unique
  enum, two date fields, a unique integer in 7..7 (one row only, so no PATCH or PUT duplicate tests), a cascade ref
  and a restrict ref to the same parent, `maxLimit` 1, and a counter with no bounds.
- Mutation check: in a copy of the kitchen app, widening the counter's `between(0, 50)` to `between(0, 500)` made
  `test_player_score_above_the_ceiling_50_is_409_and_leaves_goals_unchanged` fail (`1 failed, 63 passed`).
- Acceptance, as a progress check (not changed): story_3 printed `# tests 7`, `# pass 7`, `# fail 0`.

**Decisions**

- **The sampling rules are copied, not imported.** render-tests.ts does not export them, and this ticket may not
  change it. The copies give the same values: Python's `/` and `%` give JavaScript's results for these
  non-negative operands. Number literals go through `pyNum`, which is JavaScript's `String(n)`.
- **Bodies are dicts keyed by the JSON field names** (`b["teamId"]`), not Python attribute names. Keywords such as
  `from` and `import` therefore need no renaming.
- **Direct database reads** (restrict, cascade, counter unchanged) run inside `with db.transaction() as conn:` and
  never call the client there, because the process-wide lock is not re-entrant. They read only the columns they
  need (`sa.select(t.c["id"])...scalars().all()`), which keeps mypy strict free of `Any` attribute access on rows.
- **The boolean sample is always `True`** (the unique one is `n % 2 == 0`). The hook-aware rule (sample at the
  default) comes with ticket 03, as the ticket says.
- `datetime` is imported only when some resource has a date field. Otherwise ruff reports the unused import.

**Shortcuts taken**

- The sampling functions are duplicated from render-tests.ts. A change to the TypeScript rules has to be made in
  both places. The parity test catches a title drift, but not a drift in sample values. If the rules change again,
  it would be worth exporting them from a shared module (outside this ticket: render-tests.ts may not change).

**For later tickets**

- 03: add the hook-aware boolean sample in `sampleValue` (`declaresCustom(r) && typeof f.default === "boolean"`).
  Add the hook and action tests with the new `pyTest`-based helpers. The parity test's `PARITY` list covers only
  specs without hooks.
- 04: the `--ui` root tests go next to `fileTests` (`GET /` redirects to `/ui/`, and an unknown path is 404).

