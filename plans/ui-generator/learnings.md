# Learnings: ui-generator

Things a fresh worker would otherwise waste time rediscovering: a command that works, a
trap, a quirk of the environment. Append one or two lines, newest last, tagged with your
ticket number. Never edit or delete another line. Keep it short; a human prunes it.
- (01) A `--ui todo` app generates and gates in about 20 s (`node dist/backend/build.js examples/http/todos.spec.json out/x --ui todo`). Traversal checks must send the path raw (`http.request` or `curl --path-as-is`): `fetch` normalises `%2e%2e` away.
- (01) `npm pack --ignore-scripts` of the e7c7820 archive is byte-for-byte reproducible, so `pack.mjs --check` compares sha256 directly.
- (01) The floor guard reads `catch {}` inside a template string as an empty catch: never paste upstream script text (e.g. panel-frame-ui theme bootstrap) into the generator; get it from the installed package at build time.
- (02) panel-frame-ui `SelectField` (and `TextField` etc.) put the control inside its `<label>`, so a select's accessible name also holds the chosen option; pass `aria-label={label}` or `get_by_label(label, exact=True)` finds nothing. `Table` rows and `ConfirmDialog` buttons take no props: testids go on via a layout effect.
- (02) Iterate on runtime/page code with `node dist/backend/build.js <spec> out/check-ui-02/<x> --ui <x>` into an existing folder (~8 s, node_modules kept). Playwright 1.56: `page.unroute_all()` releases held routes itself, so `route.continue_()` after it raises "already handled".
- (03) The stepper writes `--ci-output` only together with `--ci`; and any preflight reason makes `run` refuse at plan time with no CI summary, so a "this step must fail" case cannot live in preflight.
- (03) `node trial/stepper.mjs check stepper-ext` takes ~60 s (two unit-suite runs in out/stepper-sandbox); per-test pytest logs land in out/stepper-check/, workflow logs and CI summaries in out/stepper-run/.
- (03) Test first only sees the Test command (`dist/**/*.test.js`, compiled from src/): a Python test under stepper-ext/ never counts; a node test in src/ that drives trial/stepper.mjs with STEPPER_DIR=<scratch> does, needs no Python, and takes ~1 s.
- (04) The stepper writes run screenshots to `stepper/sites/<site>/artifacts/`, `<site>` taken from the workflow's path (`sites/<x>/` in it, else `shared`); read page text with `textContent` — panel-frame-ui table headers are uppercased by CSS, so `innerText` says `NAME`.
- (04) Iterate on the generated stepper site with `node dist/backend/build.js examples/http/blog.spec.json out/check-ui-04/blog --ui blog` (~20 s) then `node trial/stepper.mjs run --sandbox out/check-ui-04/blog <smoke.json>` (~20 s); per-step CI results in `out/stepper-run/01-<wf>.json`.
- (06) `node trial/accept-ui.mjs todo` with `STEPPER_DIR=<git copy of the checkout>` takes ~40 s and proves the whole path safely; the full `npm run accept:ui` takes ~3 min. panel-frame-ui `e7c7820` has no dark CSS, so dark screenshots look light although `data-theme="dark"` is set.
- (02) Acceptance checks that read `.count()` once (no wait) race the edit form's row load; a value only in an `<input>` is not page text, so read-only values are rendered as text. Story 2 acceptance takes ~105 s.
- (07) The full acceptance run takes ~8 min; the ticket's "failing run" excerpt may omit the failing test, so grep the fresh log for `^not ok`.
- (08) trial/stepper.mjs `run` can be tested with no Python and no browser: STEPPER_PYTHON pointing at a node script (`#!<node>`) that writes the `--ci-output` summary, plus an app dir whose `npm start` is a 1-line node http server (src/stepper-ext.test.ts).
- (09) Each real stepper run writes stepper/reports/<date>_<time>_<wf>_NNN/, reports/allure-results/<uuid>-result.json and rewrites reports/summary/all_tests_summary.json (all git-ignored, so git status alone never shows them); check with `git status --porcelain --ignored` in a clone.
