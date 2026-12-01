# Add the stepper http domain and the script that installs it into a stepper checkout

Type: task
Status: resolved
Blocked by: —
Test first: yes
Level: 3
Builder: backend
Acceptance: npm run build --silent && node --test plans/ui-generator/acceptance/story_3_check_the_api_from_a_stepper_workflow.test.mjs
Touches: stepper-ext/, trial/stepper.mjs, src/stepper-ext.test.ts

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

Work started at `f7426fbb4e9b986814cd82b4d3c05b6e031459a0`; this round started at `d638198`. Commits this round: `034df81` takes the production files out, `150c10c` is the failing test (`test(ui-generator): 03 failing test`), and the next commit restores the production files byte for byte from `d638198`.

Extra file: src/stepper-ext.test.ts - Test first needs a test the Test command (`node --test "dist/**/*.test.js"`) runs, and dist/ is compiled only from src/; no path in `Touches:` can hold one.

**Built**

- `stepper-ext/stepper/sites/http/`: `__init__.py`, `pages/__init__.py` (empty), `config.py`
  (`load_settings()` via `load_config_data`; `STEPPER_HTTP_BASE_URL`, `STEPPER_HTTP_TIMEOUT` as positive
  seconds, default 10, a bad value is a `ValueError` naming the variable), `session.py` (`HttpSession`,
  `HttpClient` holding base URL, timeout and `last` response, `HttpResponse`, `base_url_problem`,
  `http_preflight`), `register.py` (`HTTP_DOMAIN` + `register_domain`), `pages/http_page.py` (`HttpPage`,
  `site = domain = "http"`; `http_request`, `http_assert_status`, `http_assert_json`, `http_store` on
  `ActionStrategy`). Standard library only (`urllib.request`, `json`, `http.client`, `socket`).
- `stepper-ext/stepper/tests/unit/test_http_domain.py`: 86 tests, a `ThreadingHTTPServer` on
  `127.0.0.1:0`; every action's pass and fail paths, 404 and 400 answers, an unreachable port, a missing base
  URL, paths without `/`, with whitespace, unknown methods, non-JSON bodies (sent and received), unresolved
  `{{name}}` in path and json, `store_as` / `http_store` then a later `{{name}}`, strict JSON equality
  (`true` is not `1`), preflight, settings, no playwright import, and one workflow through `stepper/main.py run`.
- `stepper-ext/workflows/http_todo_smoke.json`: 13 steps — create, 201, store id, get, 200, id/title/
  completed, delete, 204, get, 404, `error` exists.
- `trial/stepper.mjs`: `install`, `remove`, `check`, `run [--sandbox]` as in spec.md § Interfaces.
- `src/stepper-ext.test.ts` (round 2, the extra file): 7 node tests that need no Python, network or stepper
  checkout: the domain's files, actions, `HTTP_DOMAIN`, settings variables and interpolation reuse read off the
  source; standard-library-only imports; the sample workflow's shape (POST/GET/DELETE, stored id reused, last
  status 404, no selectors); `install` into a scratch `STEPPER_DIR` copying 7 files and recording exactly the
  created paths, a second install refusing, `remove` restoring the folder; install refusing on an existing
  file with nothing written; `remove` keeping a file it did not create inside a folder it created; usage
  errors exiting 2.

**Proof**

Round 3 (after the plan repair `6ee753e` added `src/stepper-ext.test.ts` to `Touches:`; no code changed, all re-run fresh at `6ee753e`):

- `node trial/stepper.mjs check stepper-ext`: `before: 2174 passed, 3 failed`, `after: 2262 passed, 3 failed`,
  `stepper/tests/unit/test_http_domain.py: 86 passed`, `stepper check: ok`, exit 0.
- `npm run build --silent && node dist/backend/build.js examples/http/todos.spec.json out/check-ui-03/todo &&
  node trial/stepper.mjs run --sandbox out/check-ui-03/todo stepper-ext/workflows/http_todo_smoke.json`:
  `ok: 1 resources, strict tsc clean, generated tests passed`, `http_todo_smoke: passed`, `1 passed, 0 failed`, exit 0.
- `test -z "$(git -C /home/claude/playwright-stepper-framework status --porcelain)" && echo stepper clean`:
  `stepper clean`.
- `node --test dist/stepper-ext.test.js`: 7 pass, 0 fail. Story 3 acceptance: 11 pass, 0 fail.

Round 2 (fresh, after restoring the production files):

- `node trial/stepper.mjs check stepper-ext`: `before: 2174 passed, 3 failed`, `after: 2262 passed, 3 failed`,
  `stepper/tests/unit/test_http_domain.py: 86 passed`, `stepper check: ok`, exit 0.
- `npm run build --silent && node dist/backend/build.js examples/http/todos.spec.json out/check-ui-03/todo &&
  node trial/stepper.mjs run --sandbox out/check-ui-03/todo stepper-ext/workflows/http_todo_smoke.json`:
  `http_todo_smoke: passed`, `1 passed, 0 failed`, exit 0.
- `test -z "$(git -C /home/claude/playwright-stepper-framework status --porcelain)" && echo stepper clean`:
  `stepper clean`.
- `node --test dist/stepper-ext.test.js`: 7 pass, 0 fail (and no `out/stepper-installed.json` left); at
  `150c10c` the same file failed 7 of 7 (`stepper-ext/stepper/sites/http/__init__.py is missing`, `Cannot find
  module .../trial/stepper.mjs`). Story 3 acceptance: 11 pass, 0 fail.

Round 1:

- `node trial/stepper.mjs check stepper-ext` (run last after the final edit): `before: 2174 passed, 3 failed`,
  `after: 2262 passed, 3 failed`, `stepper/tests/unit/test_http_domain.py: 86 passed`, `stepper check: ok`,
  exit 0. The 3 are the known ones (`test_ai_providers.py` x2, `test_packaging.py`), failing before and after.
- `npm run build --silent && node dist/backend/build.js examples/http/todos.spec.json out/check-ui-03/todo &&
  node trial/stepper.mjs run --sandbox out/check-ui-03/todo stepper-ext/workflows/http_todo_smoke.json`:
  `ok: 1 resources, ...`, `http_todo_smoke: passed`, `1 passed, 0 failed`, exit 0; its CI summary
  `total_steps 13, passed 13, failed 0, healed 0, skipped 0`.
- `test -z "$(git -C /home/claude/playwright-stepper-framework status --porcelain)" && echo stepper clean`:
  `stepper clean`.
- Also run: Story 3 acceptance (`node --test plans/ui-generator/acceptance/story_3_...test.mjs`) 11/11 pass.
  By hand against a git-initialised scratch copy as `STEPPER_DIR`: install then `git status` shows only the 2
  new paths, a second install refuses (manifest present, exit 2), an existing target file refuses with nothing
  written, a symlinked target folder refuses, remove leaves `git status` empty, SIGINT and SIGTERM mid-run
  exit 130/143 with the manifest gone and the tree clean; failing, `when`-skipped and relative-path workflows
  print `<name>: failed (...)` and `1 passed, 3 failed`, exit 1.

**Decisions**

- **A missing base URL is not a preflight reason.** The ticket says `http_preflight` reports "a missing or
  non-http(s) base URL"; spec.md Story 3 (and its acceptance test 9) says `http_request` with no base URL
  configured *fails the step* naming the action. The stepper's `run` refuses at plan time on any preflight
  reason (`prepare_run` → `DomainNotReadyError`), so no step would run and no CI summary would be written.
  I followed the spec: preflight reports a set-but-not-http(s) base URL (or one with a query/fragment) and a
  bad timeout; an unset one is left to `http_request`, whose error names `http_request` and
  `STEPPER_HTTP_BASE_URL`. A reviewer who reads the ticket literally will see this deviation; it is deliberate.
- `run` passes `--ci` as well as `--ci-output`: `stepper/main.py` writes the summary only when `cfg.ci` is set.
- Redirects are not followed (a 3xx is an answer with its `Location`), so a workflow can check `GET /` → 302.
- Any status is an answer; `HTTPError` is read as a response. `last` is cleared at the start of every
  `http_request`, so a check after a failed request never reads the previous answer.
- `http_assert_json` needs exactly one of `equals`/`contains`/`length`/`exists`; `equals` is JSON equality at
  every depth (`true` != `1`, `1` == `1.0`); a missing path fails every check except `exists: false`.
  Integers stored by `store_as`/`http_store` go to `context.set_count` as `db_query` does.
- `check` runs pytest with `-rA -p no:cacheprovider` (to read per-test outcomes and leave no cache), compares
  FAILED/ERROR node ids before and after, and also fails if an installed `test_*.py` had no passing test.
  It validates the sources before the 25 s "before" suite.
- Install refuses on any existing target *file* (and a non-directory where a folder must be, and any target
  that resolves outside `STEPPER_DIR` through a symlink); existing folders such as `stepper/sites/` are used,
  not recorded. The manifest is saved after every created path, so an interrupted install is removable.
  `remove` deletes only manifest entries still of the recorded type, folders only when empty; anything it
  cannot remove stays in the manifest and the command fails naming it.

**Shortcuts taken**

- One manifest (`out/stepper-installed.json`) and one sandbox (`out/stepper-sandbox/`) per repo: two
  `trial/stepper.mjs` processes at once would collide (the second refuses on the manifest). The acceptance
  helpers already serialise with a lock; a per-run manifest would be the upgrade if parallel runs are needed.
- `run` kills the app with SIGKILL on its process group, as `trial/acceptance/harness.mjs` does; no graceful
  shutdown, which is fine for an in-memory app.

**Review fixes**

- Round 1, test first (`863372f` passes the Test command): agreed — its test was Python, which the Test command
  never runs. Recovered as the finding says, without rewriting history: `034df81` removes the production files,
  `150c10c` adds `src/stepper-ext.test.ts` alone (the tree then differs from `f7426fb` only in test files and the
  plan folder) and fails 7 of 7 tests for the missing domain and script, and the next commit restores the
  production files unchanged from `d638198`. The new tests need no Python, so the Test command keeps its
  commands.md promise (no network, no Python, no browser). They write `out/stepper-installed.json` while they
  run and remove it; they fail, naming it, if a real install is still recorded there.

- Round 2, footprint (`src/stepper-ext.test.ts` outside `Touches:`): resolved by the plan repair `6ee753e`,
  which adds it to `Touches:`. The `Extra file:` line above is now redundant but left as the record. Nothing
  else outside `Touches:` changed.

**For later tickets**

- **Test-first cannot be seen by the conductor here.** commands.md's Test command is
  `node --test "dist/**/*.test.js"`; the failing test this ticket asks for is Python under `stepper-ext/`,
  outside `dist/` and outside `Touches`' reach of `src/`. The test-only commit `863372f` fails its own
  command (`ModuleNotFoundError: No module named 'stepper.sites.http'` under pytest in a sandbox) but the Test
  command passes at it. If the conductor's test-first check sends this back, the plan (Test first, or the
  Test command) has to change; the code cannot fix it within `Touches`.
- Ticket 04/06: `run` installs `<appDir>/stepper-site` when present and sets `<NAME>_BASE_URL` from the single
  folder under `stepper-site/poms/` (it refuses two). Logs and CI summaries are under `out/stepper-run/`
  (`NN-<workflow>.json`, `.log`, `.app.log`). Workflow names printed are the file's basename without `.json`.
- `stepper.mjs` exits 2 on usage/input errors, 1 on a failed check/run or an internal error.

## Review findings (round 1, test first)

the test-only commit(s) 863372fd3a: the Test command passes without the production change (or timed out after 30 minutes), so it does not show a failing test before the code. Write a test that fails without the production change. If the test and the code are in one commit (or the test commit sits on top of code that is already there), recover: revert that commit, commit the test files alone, then restore the production files in a later commit (git checkout <the old commit> -- <paths>). Do not rewrite history.

## Review findings (round 2, footprint check)

the build changed paths outside the ticket's `Touches:` line (stepper-ext/ trial/stepper.mjs): src/stepper-ext.test.ts. tickets run side by side because their Touches do not overlap, so change only what Touches names. if the ticket cannot be done inside it, say so in the Answer and stop: the plan has to change, not the footprint. one file the ticket truly needs (a test that pins the old behaviour, a generator) may be named in the Answer as `Extra file: <path> - <why>`, when it is the only one
