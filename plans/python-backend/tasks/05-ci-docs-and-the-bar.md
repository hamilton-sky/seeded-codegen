# Run the Python modes in CI, document the Python backend, and prove the bar

Type: task
Status: open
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
