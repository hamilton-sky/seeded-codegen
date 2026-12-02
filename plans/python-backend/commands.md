# Commands: python-backend

The real commands for this project, read from its own config (`package.json`: `build`, `gate`,
`accept:backend`, `accept:ui`, `accept:regen`; `.github/workflows/ci.yml`). There is no lint tool and no `test`
script, so Test runs the compiled unit tests directly, as in `plans/trial-run-2/commands.md`; strict `tsc` (the
Build) is the typecheck. Approved by a human when the plan is approved. Workers read this file and must not
change it.

Build, Test and Smoke need no network, no Python and no browser. The Phase 4 runner's isolation tests need Linux
and root, as the build host has. Checks that generate an app need the network (`npm install`, `pip install`) and
Python 3.13; checks that run the stepper need `/home/claude/.stepper-venv`, the stepper checkout and the browser at
`/opt/pw-browsers/chromium`; their `needs` lines say so. After renaming or removing a test, run `rm -rf dist`
before Test: `tsc` leaves stale outputs.

Mode: `small`
Build: `npm run build`
Test: `npm run build && node --test "dist/**/*.test.js"`
Smoke: `npm run build && node --test "dist/**/*.test.js"`
Acceptance: `npm run build --silent && node --test "plans/python-backend/acceptance/*.test.mjs"`
Shared: `README.md, targets/README.md, package.json, src/backend/build.ts, src/backend/build.test.ts, src/backend/python/render-pytest.ts, src/backend/python/, python-runtime/`
Sensitive: `.github/workflows/ci.yml, python-runtime/, backend-runtime/, src/backend/regen.ts, src/backend/layout.ts, trial/stepper.mjs`
