# Commands: ui-generator

The real commands for this project, read from its own config (`package.json`: `build`, `gate`,
`accept:backend`; there is no lint tool and no `test` script, so Test runs the compiled unit tests directly,
as in `plans/backend-generator/commands.md`). Approved by a human when the plan is approved. Workers read
this file and must not change it.

Build, Test and Smoke need no network, no Python and no browser. Checks that generate an app need the
network (`npm install`); checks that run the stepper need `/home/claude/.stepper-venv`, the stepper checkout
and the browser at `/opt/pw-browsers/chromium`; their `check` lines say so.

Mode: `small`
Build: `npm run build`
Test: `npm run build && node --test "dist/**/*.test.js"`
Smoke: `npm run build && node --test "dist/**/*.test.js"`
Acceptance: `npm run build && node --test "plans/ui-generator/acceptance/*.test.mjs"`
Sensitive: `web-runtime/server/, trial/stepper.mjs, backend-runtime/http.ts`
