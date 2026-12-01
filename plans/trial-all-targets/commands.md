# Commands: trial-all-targets

The real commands for this project, read from its own config (`package.json`: `build`, `gate`,
`accept:backend`, `accept:ui`, `accept:regen`; there is no lint tool and no `test` script, so Test runs the
compiled unit tests directly, as in `plans/escape-hatches/commands.md`). Approved by a human when the plan is
approved. Workers read this file and must not change it.

Build, Test and Smoke need no network, no model, no Python and no browser. The plain runner's tests need
Linux and root (they set up the mount + pid namespace with `unshare` and `setpriv`), as the build host has.
Checks that call a model, generate an app (`npm install`) or run the stepper say so on their `needs` line.

Mode: `small`
Build: `npm run build`
Test: `npm run build && node --test "dist/**/*.test.js"`
Smoke: `npm run build && node --test "dist/**/*.test.js"`
Acceptance: `npm run build && node --test "plans/trial-all-targets/acceptance/*.test.mjs"`
Sensitive: `trial/stepper.mjs, trial/phase4/run-plain.mjs, trial/phase4/claude.mjs`
