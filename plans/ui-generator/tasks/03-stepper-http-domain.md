# Add the stepper http domain and the script that installs it into a stepper checkout

Type: task
Status: open
Blocked by: —
Test first: yes
Level: 3
Builder: backend
Acceptance: npm run build --silent && node --test plans/ui-generator/acceptance/story_3_check_the_api_from_a_stepper_workflow.test.mjs
Touches: stepper-ext/, trial/stepper.mjs

Two new parts, both outside the generator (spec.md § Story 3, § Interfaces). Level 3: `trial/stepper.mjs`
writes into and deletes from another repository's working tree (Sensitive), and the domain sends requests
built from workflow input.

- **The http domain** (`stepper-ext/stepper/sites/http/`, new), modelled on the stepper's
  `stepper/sites/db/` and laid out so a later PR to the stepper is a straight copy: `__init__.py`,
  `pages/__init__.py` (all new), `config.py` (`load_settings()` via `poms.shared.config.load_config_data`, env
  `STEPPER_HTTP_BASE_URL`, `STEPPER_HTTP_TIMEOUT`), `session.py` (`HttpSession` whose `open()` returns a small
  client holding the base URL and the last response; `http_preflight` reports a missing or non-http(s) base
  URL), `register.py` (module-level `HTTP_DOMAIN = Domain(...)` + `register_domain`, as db does), and
  new `pages/http_page.py` (`HttpPage(PageModule)`, `site = domain = "http"`, actions subclassing
  `ActionStrategy`: `http_request`, `http_assert_status`, `http_assert_json`, `http_store`). Standard library
  only (`urllib.request`, `json`). Unresolved `{{name}}` in `path` or `json` fails the step, reusing
  `stepper.engine.runner.interpolation` as the stepper's db params module does. Every docstring a whole sentence (the
  stepper tests it). `json` bodies are sent as JSON, never pasted into the URL.
- **Unit tests** (`stepper-ext/stepper/tests/unit/test_http_domain.py`, new), in the style of the stepper's
  `test_db_domain.py`: a `http.server` on `127.0.0.1:0` in a thread; every action's pass and fail paths,
  a 404 answer (request passes, status assertion fails), an unreachable port, a missing base URL, a path
  without a leading `/`, a non-JSON response body, `store_as` then a later `{{name}}`.
- **A new sample workflow** (`stepper-ext/workflows/http_todo_smoke.json`, not installed): against a Phase 1
  todo app, create a todo, store its id, get it, check status and fields, delete it, check 404.
- **`trial/stepper.mjs`** (new; commands and env in spec.md § Interfaces): `install`, `remove`, `check`,
  `run [--sandbox]`. Rules: install refuses before copying anything when any target path exists; it records
  every file and folder it creates in a manifest and `remove` deletes exactly those (never a path it did not
  create, never outside `STEPPER_DIR`); `run` and `check` remove what they installed in a `finally` and on
  SIGINT/SIGTERM; Python runs with `PYTHONDONTWRITEBYTECODE=1`; `--sandbox` copies `STEPPER_DIR` without
  `.git` to `out/stepper-sandbox/` and works there. `check` runs `python -m pytest stepper/tests/unit -q`
  before and after installing and fails only on tests that fail after but not before. `run` starts the app
  with `npm start` on a free port (as `trial/acceptance/harness.mjs` does), waits for it, sets
  `<NAME>_BASE_URL=http://127.0.0.1:<port>/ui` (NAME from the installed `poms/<name>/`, when there is one)
  and `STEPPER_HTTP_BASE_URL`, runs `python stepper/main.py run <abs workflow> --heal 0 --ci-output
  <out/...json>` from `STEPPER_DIR`, kills the app, and judges the CI summary (spec.md § Decisions,
  "every step reports it acted").

## Not in this ticket

- The generated `<app>` site and its smoke workflow — ticket 04.
- `npm run accept:ui`, the target workflows and screenshots — tickets 05 and 06.
- Any change in the stepper repository itself — never; a PR there comes after this feature.

## Done when

- `node trial/stepper.mjs check stepper-ext` prints `stepper check: ok` (the http unit tests ran in the
  sandbox and no stepper test fails that did not fail before).
- Against a Phase 1 todo app, `node trial/stepper.mjs run --sandbox out/check-ui-03/todo
  stepper-ext/workflows/http_todo_smoke.json` prints `1 passed, 0 failed`.
- The real stepper checkout is untouched: `git -C /home/claude/playwright-stepper-framework status
  --porcelain` prints nothing.

```check
# The conductor runs this block before review.
$ node trial/stepper.mjs check stepper-ext
prints stepper check: ok
needs the stepper checkout and /home/claude/.stepper-venv
$ npm run build --silent && node dist/backend/build.js examples/http/todos.spec.json out/check-ui-03/todo && node trial/stepper.mjs run --sandbox out/check-ui-03/todo stepper-ext/workflows/http_todo_smoke.json
prints 1 passed, 0 failed
needs network, the stepper checkout and /home/claude/.stepper-venv
$ test -z "$(git -C /home/claude/playwright-stepper-framework status --porcelain)" && echo stepper clean
prints stepper clean
needs the stepper checkout
```

## Reference

- spec.md § Story 3, § Interfaces (http actions, the new `trial/stepper.mjs`), § Risks
- In the stepper checkout (read-only): `/home/claude/playwright-stepper-framework/stepper/sites/db/` (all files),
  `/home/claude/playwright-stepper-framework/stepper/bootstrap/session.py` (`Domain`, `register_domain`),
  `/home/claude/playwright-stepper-framework/stepper/engine/runner/interpolation.py`,
  `/home/claude/playwright-stepper-framework/stepper/tests/unit/test_db_domain.py`,
  `/home/claude/playwright-stepper-framework/docs/statuses-and-exit-codes.md`,
  `/home/claude/playwright-stepper-framework/.claude/rules/glue-layer.md`
- `trial/acceptance/harness.mjs` (free port, start and stop an app), `trial/accept-backend.mjs` (style)

## Answer
