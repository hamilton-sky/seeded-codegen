# Run the Python modes in CI, document the Python backend, and prove the bar

Type: task
Status: resolved
Blocked by: 04
Test first: no
Level: 3
Floor: allow config
Touches: .github/workflows/ci.yml, package.json, README.md, targets/README.md, docs/adapter-manifest.md, docs/PLAN-house-stack.md

The acceptance ticket. It adds what makes the Python backend usable and checked from now on, then runs map.md's
bar end to end. `Floor: allow config` because the brief asks for both: npm scripts in `package.json` and the
Python legs in `.github/workflows/ci.yml` (the floor guard counts both as config); nothing here skips, deletes or
weakens a check.

- `package.json` scripts: `accept:backend:python`, `accept:ui:python` and `accept:regen:python` (none exists yet;
  add each that is still absent), each `npm run build && node trial/accept-<x>.mjs --backend python`, beside the
  existing ones (unchanged).
- `.github/workflows/ci.yml`: `accept-backend`, `accept-ui` and `accept-regen` become matrix jobs over
  `backend: [typescript, python]`; the Python legs set up Python 3.13 with the action already pinned there
  (`actions/setup-python`, same SHA; `accept-ui` keeps 3.11 for the stepper's venv and adds 3.13 for the app),
  set `CODEGEN_PYTHON`, cache pip, run the `:python` script, and upload `out/accept-*-python/` logs and
  `out/screenshots-python/` as the TypeScript legs upload theirs (artifact names carry the backend so the legs do
  not collide). The Python leg of `accept-backend` also runs python-runtime's own tests after the accept run,
  `cd python-runtime && ../out/accept-backend-python/todo/app/.venv/bin/python -m pytest -p no:cacheprovider -q tests`
  (the venv the run made holds the pins; followups.md 01-1, learnings.md 01), as a step of its own so a failure
  names it. The `unit` job does not change. Comments stay in the file's style: say why.
- `README.md`: a "v3 Python backend (`--backend python`)" section (what it writes, the gate and its steps,
  `CODEGEN_PYTHON`, `SQLITE_PATH`, `npm start`, the custom file API in one paragraph, the business rules it renders
  and the ones it refuses with exit 2 (`PYTHON_FEATURES`), and that `--ui` takes the spec's kit, theme and motion as
  on TypeScript), and the CI table's new legs and the python-runtime test step.
- `targets/README.md`: the optional `backend` key (replacing "exactly these two keys"), `custom-python/` (beside
  each `custom/`, for booking, orders and inventory), and the `--backend python` runs.
- `docs/adapter-manifest.md`: the Python column of the map (Pydantic, SQLAlchemy, Alembic, FastAPI), the Python
  pins, the SQLite error code to status table, the Python app's file layout, and why a Python `--ui` app carries
  `src/shared/` and `src/db/*-schema.ts`.
- `docs/PLAN-house-stack.md`: Phase 5's row says it is built, pointing at the README section.

Then run every bar command below and fix nothing in code: a failure here means an earlier ticket is not done, and
goes back to it.

## Not in this ticket

- Any code change: emitters, runtime and runners are tickets 01 to 04.
- The final held-out trial on the Python backend: a later feature.

## Done when

- The commands.md Test command prints `# fail 0`.
- The three Python modes pass through their npm scripts: `66 passed, 0 failed`, `accept:ui: 9 workflows passed,
  0 failed`, `accept:regen: ok`.
- The three TypeScript suites still pass: `66 passed, 0 failed`, `accept:ui: 9 workflows passed, 0 failed`,
  `accept:regen: ok`.
- `ci.yml` runs each `:python` script and sets up Python 3.13.
- `ci.yml` runs python-runtime's own pytest (`python-runtime/tests`) in the Python leg of `accept-backend`, and it
  passes here with a generated app's venv.
- CI is green on the pull request, Python legs included (checked by the reviewer on the PR's checks page).

```check
# The conductor runs this block before review.
$ npm run build --silent && node --test "dist/**/*.test.js"
prints # fail 0
$ sh -c 'for s in accept:backend:python accept:ui:python accept:regen:python; do grep -q "npm run $s" .github/workflows/ci.yml || exit 1; done; grep -q "3.13" .github/workflows/ci.yml && echo ci-runs-python'
prints ci-runs-python
$ sh -c 'grep -q "python-runtime" .github/workflows/ci.yml && grep -q "pytest" .github/workflows/ci.yml && echo ci-runs-runtime-tests'
prints ci-runs-runtime-tests
$ npm run accept:backend:python --silent
prints 66 passed, 0 failed
needs the network (pip install) and python3.13
$ sh -c 'cd python-runtime && ../out/accept-backend-python/todo/app/.venv/bin/python -m pytest -p no:cacheprovider -q tests && echo runtime-tests-pass'
prints runtime-tests-pass
needs python3.13 and the venv the accept:backend:python run above made
$ npm run accept:ui:python --silent
prints accept:ui: 9 workflows passed, 0 failed
needs the network, python3.13, the stepper checkout, /home/claude/.stepper-venv and the browser at /opt/pw-browsers/chromium
$ npm run accept:regen:python --silent
prints accept:regen: ok
needs the network (pip install, npm install) and python3.13
$ npm run accept:backend --silent
prints 66 passed, 0 failed
needs the network (npm install)
$ npm run accept:ui --silent
prints accept:ui: 9 workflows passed, 0 failed
needs the network, the stepper checkout, /home/claude/.stepper-venv and the browser at /opt/pw-browsers/chromium
$ npm run accept:regen --silent
prints accept:regen: ok
needs the network (npm install)
```

## Reference

- map.md § Destination (the bar)
- `.github/workflows/ci.yml` (its pins and comments), `README.md` § CI
- tickets 01 to 04's Answers; spec.md § Decisions ("Business rules on Python"), map.md § Decisions (the repair lines)
- followups.md (01-1: nothing ran python-runtime/tests)

## Answer

Work started at `3fd2fcbda60fa32d0f6954f6eef665b1f60b031f`.

**Built**

- `package.json`: the scripts `accept:backend:python`, `accept:ui:python` and `accept:regen:python`, each
  `npm run build && node trial/accept-<x>.mjs --backend python`. The existing scripts are unchanged.
- `.github/workflows/ci.yml`: `accept-backend`, `accept-ui` and `accept-regen` are matrix jobs over
  `backend: [typescript, python]`, with `fail-fast: false`, and named `accept:<x> (<backend>)`.
  - Each run step is a pair of steps guarded by `if: matrix.backend == ...`: `npm run accept:<x>` or
    `npm run accept:<x>:python`. The Python one sets `CODEGEN_PYTHON` from the 3.13 setup step's `python-path`.
  - The Python legs set up 3.13 with the action already pinned (`actions/setup-python@6d4fd22…`, v7.1.0), with
    `cache: pip` keyed on `src/backend/python/render.ts`, where `PINS` live. The repo has no requirements file for
    setup-python to find.
  - `accept-ui` sets up 3.13 first and keeps the 3.11 step after it, so `python` on PATH is still 3.11 for the
    stepper's venv.
  - The Python leg of `accept-backend` has its own step, "Python runtime tests (python-runtime/tests)", which runs
    `../out/accept-backend-python/todo/app/.venv/bin/python -m pytest -p no:cacheprovider -q tests` in
    `python-runtime`.
  - The helpdesk build stays in the TypeScript leg only. It uses auth, jobs and webhooks, which Python refuses with
    exit 2.
  - Artifact names end in `-${{ matrix.backend }}`. Paths use `${{ matrix.suffix }}` (`""` / `"-python"`), so the
    TypeScript legs upload exactly what they did before and the Python legs upload `out/accept-*-python/` and
    `out/screenshots-python/`. The `unit` job is untouched.
- `README.md`: a new section, "v3 Python backend (`--backend python`)", between "v3 UI" and "CI". It covers what
  the build writes, the gate and its steps, the `ok:` lines, `CODEGEN_PYTHON`, `npm start`, `PORT` and
  `SQLITE_PATH`, the custom file API in one paragraph, the business rules rendered and refused (`PYTHON_FEATURES`,
  exit 2), `--ui` taking the spec's kit, theme and motion, the npm scripts and output folders, and how to run
  python-runtime's tests. The CI table has a row per leg, with the runtime-test step in `accept:backend (python)`,
  plus a paragraph on the matrix and a sentence on artifact names.
- `targets/README.md`: the optional `backend` key, which replaces "exactly these two keys"; `custom-python/` beside
  each `custom/` (booking, orders, inventory); and an "On the Python backend" subsection for the `--backend python`
  runs.
- `docs/adapter-manifest.md`: one new section, "Python backend (`--backend python`)", before "Not yet". It holds the
  map's Python column (Pydantic, SQLAlchemy with Alembic migrating it, FastAPI) plus a paragraph on Alembic, the
  Python pins, the SQLite error code to HTTP status table, the Python file layout, and why a `--ui` app carries
  `src/shared/` and `src/db/*-schema.ts`.
- `docs/PLAN-house-stack.md`: Phase 5's row now says it is built and links to the README section.

**Proof** (all run fresh in this session, after the package.json change; the doc and ci.yml edits change no code
these commands run)

- Unit tests: `npm run build --silent && node --test "dist/**/*.test.js"` printed `# tests 735`, `# pass 735`,
  `# fail 0`, exit 0.
- `npm run accept:backend:python --silent` printed blog 5/0, booking 11/0, books 6/0, contacts 5/0, inventory 5/0,
  orders 14/0, projects 14/0, todo 6/0 and `66 passed, 0 failed`, exit 0 (about 3 minutes).
- `sh -c 'cd python-runtime && ../out/accept-backend-python/todo/app/.venv/bin/python -m pytest -p no:cacheprovider -q tests && echo runtime-tests-pass'`
  printed `40 passed in 0.86s` and `runtime-tests-pass`, exit 0. It used the venv the run above made.
- `npm run accept:regen:python --silent` printed `accept:regen: ok — custom edit kept, 10 generated files changed,
  app built and tested; computed fields regenerated 3 times, the database's row kept and its schema a fresh
  build's`, exit 0.
- `npm run accept:ui:python --silent`:
  - The first run printed `accept:ui: 8 workflows passed, 1 failed`: `orders: GATE FAILED (npm install)`. The cause
    was outside this repo. Babel published 7.29.17 at 17:15:17 UTC, during the run, and for some minutes
    `@babel/traverse@7.29.17` required `@babel/code-frame@^7.29.17` (then `@babel/helper-string-parser@^7.29.17`),
    which the registry did not have yet. `npm install` in that app gave `ETARGET No matching version found for
    @babel/code-frame@^7.29.17`, and `npm view @babel/code-frame@7.29.17` gave E404. The TypeScript `accept:ui`,
    run right after, failed on orders the same way: only the mui kit's dependency tree reaches that babel package.
  - Once `npm install --dry-run` resolved in that app (17:28), I ran the script again in full. It printed blog 1/0
    (22 screenshots), booking 1/0 (18), books 1/0 (12), contacts 1/0 (10), inventory 2/0 (12), orders 1/0 (28),
    projects 1/0 (22), todo 1/0 (12) and `accept:ui: 9 workflows passed, 0 failed, 136 screenshots`, exit 0.
  - No code changed between the two runs.
- `npm run accept:backend --silent` printed the same eight lines and `66 passed, 0 failed`, exit 0.
- `npm run accept:ui --silent` (the run after the registry caught up) printed the same per-target lines and
  `accept:ui: 9 workflows passed, 0 failed, 136 screenshots`, exit 0.
- `npm run accept:regen --silent` printed `accept:regen: ok — custom edit kept, 8 generated files changed, app built
  and tested; computed fields regenerated 3 times`, exit 0.
- ci.yml runs each `:python` script and sets up 3.13: the check printed `ci-runs-python`, exit 0.
- ci.yml runs python-runtime's pytest: the check printed `ci-runs-runtime-tests`, exit 0. It passes here with a
  generated app's venv (40 passed, above).
- I also ran `actionlint` (actionlint-py, in a scratch venv, then deleted) on ci.yml: no findings, exit 0.
- CI green on the pull request: left to the reviewer, on the PR's checks page. I was told not to push, so no CI run
  exists for this commit yet.

**Decisions**

- **Run steps are guarded per backend, not built from the matrix.** `npm run accept:<x>${{ matrix.… }}` would be
  one line, but the check block (and the acceptance test `goal_and_the_bar`) look for the literal
  `npm run accept:<x>:python`. Two guarded steps also read plainly. The matrix only carries `suffix`, for the
  upload paths.
- **`fail-fast: false`.** A failing Python leg must not cancel the TypeScript leg, and the other way round. They
  test different code.
- **pip's cache is keyed on `src/backend/python/render.ts`.** No `requirements.txt` exists in the repo (each app
  gets its own from `PINS`), and setup-python's pip cache needs a dependency path. That file holds the pins, so a
  pin change gives a new key.
- **The runtime tests use the todo app's venv**, as map.md decides. todo is the last target built, so its venv is
  the newest. Every target's venv holds the same pins.
- **The docs are self-contained sections**, as the coordinator asked, so they can move into main's rewritten
  `docs/guide.md` § 9 stub when main is merged. The README's Python section and the adapter manifest's Python
  section are each one block. Only the CI table rows and the targets/README key list are edits in place.

**Shortcuts taken**

- The Python legs install 3.13 separately in each job, with no shared venv across jobs. Each target makes its own
  venv anyway, and pip's cache makes that about 5 s, so a shared one would save little.

**For later tickets**

- After main is merged: move the README's "v3 Python backend" section into `docs/guide.md` § 9 (the stub), and the
  CI rows into main's README CI table. The coordinator said it will reconcile this.
- `npm install` on a fresh app can fail for a few minutes while an upstream package (here Babel 7.29.17) is
  half-published. CI will see this as `GATE FAILED (npm install)` with `ETARGET` in the npm log. Re-run rather than
  debug.

**Review fixes** (round 1; work for this round started at `5de3d0e0dfd9368905c0ea9d2ea02295791c3759`)

- **NOT MET, CI green on the pull request.** This is met by CI on draft PR #19
  (https://github.com/hamilton-sky/seeded-codegen/pull/19). Its head is `integ/python-backend`: this branch with
  main merged in, and the Python README section moved into `docs/guide.md` § 9 because main's README rewrite
  conflicted. The operator merges this commit into that branch and pushes it, and the push starts CI. The reviewer
  reads the result on PR #19's checks page. I do not claim it is green: no run of this commit exists that I could
  see from here.
- **Minor 1, check names changed** (`accept:<x>` became `accept:<x> (typescript)` and `accept:<x> (python)`). No
  code change. The new names come from the matrix, which the ticket asks for. If a branch-protection rule requires
  the old names, someone with admin rights on the repository has to update it to the new names once PR #19 shows
  them. I cannot see or change branch protection from here.
- **Minor 2, `cache: pip` set twice in `accept-ui`'s Python leg.** Changed in `.github/workflows/ci.yml`. The 3.11
  step now sets `cache: ${{ matrix.backend == 'typescript' && 'pip' || '' }}`, with a comment saying why. So the
  Python leg caches `~/.cache/pip` once, in the 3.13 step keyed on `src/backend/python/render.ts`, and the
  TypeScript leg caches it exactly as before. I kept the cache on the 3.13 step, not the 3.11 one, so the README's
  CI paragraph stays true as written ("the Python legs ... cache pip keyed on `src/backend/python/render.ts`"),
  and README.md, which conflicts with main, does not change. setup-python caches only when its `cache` input is
  non-empty. I took that from its source, not from a run: no CI run exists yet. PR #19 will show it.
- Proof this round, run fresh after the edit:
  - `npm run build --silent && node --test "dist/**/*.test.js"` printed `# tests 735`, `# pass 735`, `# fail 0`,
    exit 0.
  - The ci.yml check printed `ci-runs-python`, exit 0.
  - The python-runtime check printed `ci-runs-runtime-tests`, exit 0.
  - `python3 -c "import yaml; yaml.safe_load(...)"` parsed ci.yml. It showed the 3.13 step with `cache: pip` and
    the 3.11 step with the matrix expression.
  - actionlint: not run this round. It is not on PATH here, and installing it into a scratch venv was refused by
    this session's permissions.
  - The long accept runs were not re-run. Only ci.yml changed, and no accept script reads ci.yml. The
    operator said the round-1 runs (all six passing) stand.


## Review findings (round 1, single review)

SPEC
- The commands.md Test command prints `# fail 0`: MET (conductor)
- The three Python modes pass through their npm scripts (66 passed, 0 failed / 9 workflows passed, 0 failed / accept:regen: ok): MET (conductor)
- The three TypeScript suites still pass: MET (conductor)
- `ci.yml` runs each `:python` script and sets up Python 3.13: MET (conductor). Each of the three jobs is a matrix with a guarded `npm run accept:<x>:python` step, and each Python leg sets up 3.13 with the pinned setup-python SHA. The YAML parses.
- `ci.yml` runs python-runtime's pytest in the Python leg of `accept-backend`, and it passes here with a generated app's venv: MET (conductor).
- CI is green on the pull request, Python legs included: NOT MET. No pull request exists for feature/python-backend and the check runs for 8c0785c are `total_count 0`; ci.yml runs only on `pull_request`, pushes to main and `workflow_dispatch`, so nothing has run these legs yet. The branch also conflicts with main in README.md (main's PR #16 rewrote it), so a pull request needs main merged in first.
- scope: OK.
- test first: n/a (`Test first: no`)

QUALITY
Level 3, hostile-caller probe: matrix values static, CODEGEN_PYTHON from setup-python's output, pip cache scoped to the PR ref, token `contents: read` and no secrets, pytest with `-p no:cacheprovider` writes nothing. No way through. Docs match the code (pins, SQLite code table, PYTHON_FEATURES, CODEGEN_PYTHON default, custom-python targets, out/ paths, README anchor).

1. minor .github/workflows/ci.yml: the check names changed from `accept:backend`, `accept:ui` and `accept:regen` to `... (typescript)` and `... (python)`. If a branch-protection rule requires the old names it can no longer be met; confirm when the PR opens.
2. minor .github/workflows/ci.yml (accept-ui, python leg): both setup-python steps set `cache: pip` on the same `~/.cache/pip`, saving it twice under two keys. Drop `cache: pip` from one of the two.

REVIEW: FAIL
