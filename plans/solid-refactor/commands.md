# Commands: solid-refactor

The real commands for this project, read from its own config (`package.json`: `build`, `gate`, `accept:backend`,
`accept:ui`, `accept:regen` and their `:python` variants; `.github/workflows/ci.yml`). There is no lint tool and no
`test` script, so Test runs the compiled unit tests directly, as `plans/python-backend/commands.md` does; strict
`tsc` (the Build) is the typecheck. Approved by a human when the plan is approved. Workers read this file and must
not change it.

Build, Test and Smoke need no network, no Python and no browser. The Phase 4 runner's isolation tests need Linux and
root, as the build host has. `node trial/compare-generated.mjs` needs git and the local `main` branch, nothing else
(the gate is stopped at its first step on both sides); where the stepper is installed it also compares the `--ui`
builds of the specs with `checks`. Checks that generate and gate an app need the network (`npm install`,
`pip install`) and Python 3.13; checks that run the stepper need `/home/claude/.stepper-venv`, the stepper checkout
and the browser at `/opt/pw-browsers/chromium`; their `needs` lines say so. After removing or renaming a source or
test file, run `rm -rf dist` before Test: `tsc` leaves stale outputs that `node --test "dist/**/*.test.js"` would
still run. Ticket 05 adds the `ajv` devDependency; `npm ci` (Setup) installs it in a fresh worktree.

Mode: `small`
Build: `npm run build`
Test: `npm run build && node --test "dist/**/*.test.js"`
Smoke: `npm run build && node --test "dist/**/*.test.js"`
Setup: `npm ci`
Acceptance: `npm run build --silent && node --test "plans/solid-refactor/acceptance/*.test.mjs"`
Shared: `package.json, package-lock.json, docs/architecture.md`
Sensitive: `src/backend/regen.ts, src/backend/layout.ts, .github/workflows/ci.yml`
