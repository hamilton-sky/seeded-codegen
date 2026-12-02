# Commands: trial-run-2

The real commands for this project, read from its own config (`package.json`: `build`, `gate`,
`accept:backend`, `accept:ui`, `accept:regen`). There is no lint tool and no `test` script, so Test runs
the compiled unit tests directly, as in `plans/trial-all-targets/commands.md`. Approved by a human when
the plan is approved. Workers read this file and must not change it.

Build, Test and Smoke need no network, no model, no Python and no browser. The plain runner's tests need
Linux and root, as the build host has: they set up the mount + pid namespace with `unshare` and `setpriv`.
Checks that call a model, generate an app (`npm install`) or run the stepper say so on their `needs` line.
After renaming or removing a test, run `rm -rf dist` before Test: `tsc` leaves stale outputs.

Mode: `small`
Build: `npm run build`
Test: `npm run build && node --test "dist/**/*.test.js"`
Smoke: `npm run build && node --test "dist/**/*.test.js"`
Acceptance: `npm run build && node --test "plans/trial-run-2/acceptance/*.test.mjs"`
Shared: `README.md, targets/README.md`
Sensitive: `.github/workflows/ci.yml, trial/stepper.mjs, src/web/stepper-tools.ts, trial/phase4/run-plain.mjs, trial/phase4/claude.mjs, trial/phase4/driver.mjs`
