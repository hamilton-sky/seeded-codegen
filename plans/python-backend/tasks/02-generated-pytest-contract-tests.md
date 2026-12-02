# Generate the full pytest contract tests for every resource, ref and counter

Type: task
Status: open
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
