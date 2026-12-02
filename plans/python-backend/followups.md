# Follow-ups: python-backend

What the run left for later: minor findings of passing reviews, the findings a level 2 ticket passed with after 2 review rounds, and Done when checks this host could not pass. Each is a candidate for a cleanup ticket.

## 01-python-backend-core (left for later)

- 1. minor python-runtime/tests/test_runtime.py: the only regression tests for the round-1 fixes, and nothing runs them (not node --test, not the app gate, not CI). Fix: ticket 05 adds a step that runs `python -m pytest python-runtime/tests` with a 3.13 venv. (single review)
- 2. minor python-runtime/server/http.py `_route_path`: every segment is percent-decoded before routing, so `GET /%70layers` answers 200 with the players list where Express answers 404. Not a hole (Starlette decoded it the same way before). Fix: route on the raw segment text and only decode the id, if exact parity matters. (single review)

## 02-generated-pytest-contract-tests (left for later)

- 1. minor src/http/spec.ts: at build time nothing checks the schema's name patterns or the paginate types; validateHouseSpec accepted a resource named `X"""\nimport os`, a field named `a"]; import os #`, and `maxLimit: "2\nimport os"`, so unescaped `r.name` (docstrings, def names via moduleName) and `maxLimit` reach the generated Python (and TypeScript). Pre-existing; the spec author runs their own hook code by design. Change: enforce the JSON-schema name/path/counter patterns and paginate integer type in validateHouseSpec, in a later ticket. (single review)
- 2. minor src/backend/python/render-pytest.ts: the sampling rules are copies of render-tests.ts; the parity test checks titles, not values, so the two can drift. Change: later, export the rules from one shared module, or add a value-parity test. (single review)

## 04-ui-and-stepper-on-python (left for later)

- 1. minor `python-runtime/optional/web.py`: `pick()` calls `built_files()` on every request, so every `/ui` request, including each client route and each 404, walks the whole `dist/web` tree. Any caller can make it repeat that work. Fix: build the file map once (for example, lazily on first use inside `router()`), or keep the per-request walk and note why. (single review)
- 2. minor `src/backend/python/render.ts`: the `pyproject.toml` for `--ui` apps comes from `PYPROJECT.replace(...)`, which silently does nothing if that line of `PYPROJECT` ever changes. `render.test.ts` would catch it, but it would be sturdier to build the `extend-exclude` list from data, or to throw when the replace finds nothing. (single review)
- 3. minor `python-runtime/optional/web.py`: `/ui/assets` (a directory, no extension) gets `index.html`, while Express's `static` first redirects it to `/ui/assets/`. The difference is harmless, but the docstring claims the same behaviour as `web.ts`. Mention the difference or leave it. (single review)

## 05-ci-docs-and-the-bar (left for later)

- 1. minor .github/workflows/ci.yml: the check names are now `accept:<x> (typescript|python)`; if a branch-protection rule required the old names it can never be satisfied. mergeable_state is clean, so nothing seems blocked now. (single review)
- 2. minor .github/workflows/ci.yml (accept-backend, python leg): the runtime-tests step depends on the todo target's venv at out/accept-backend-python/todo/app/.venv; a comment naming that dependency or a path check would make such a failure say what went wrong. (single review)
