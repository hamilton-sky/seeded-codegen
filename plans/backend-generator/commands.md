# Commands: backend-generator

The real commands for this project, read from its own config (`package.json`: `build`, `gate`; there is
no lint tool and no `test` script, so Test runs the compiled unit tests directly). Approved by a human when
the plan is approved. Workers read this file and must not change it.

Generated apps need the network for `npm install`; Build, Test and Smoke never do. Checks that generate an
app say `needs network`.

Mode: `small`
Build: `npm run build`
Test: `npm run build && node --test "dist/**/*.test.js"`
Smoke: `npm run build && node --test "dist/**/*.test.js"`
Acceptance: `npm run build && node --test "plans/backend-generator/acceptance/*.test.mjs"`
Sensitive: `backend-runtime/http.ts`
