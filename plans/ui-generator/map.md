# Map: ui-generator

## Destination

`node dist/backend/build.js <spec> <outDir> --ui <name>` writes a whole app from one `ApiSpec`: the Phase 1
backend, a React 19 + Vite UI on our panel-frame-ui copy (vendored tarball from commit `e7c7820`) that the
same Express process serves under `/ui/`, and a stepper site (`poms/<name>/`, `stepper/sites/<name>/`) with
generic per-resource actions. `stepper-ext/` holds a stdlib-only stepper `http` domain, and
`trial/stepper.mjs` installs both into a stepper checkout and removes them again. Each of the five wired
targets has stepper workflows written from its `requests.md` only, and `npm run accept:ui` runs them all with
healing off and screenshots every page in light and dark.

**The bar.** `npm run accept:ui` exits 0 and its last line is
`accept:ui: <W> workflows passed, 0 failed, <S> screenshots` (every step of every workflow `passed`, none
`failed`, `healed` or `skipped`; every page of `ui-pages.json` captured in light and dark under
`out/screenshots/<target>/`; every app passed strict `tsc` and its generated tests in the CLI gate); and
`npm run accept:backend` still prints `27 passed, 0 failed`. Ticket 06 runs it.

## How to work this

- See what is ready: `python3 scripts/flow-status.py ui-generator`. Take the lowest numbered READY ticket.
- Claim: set `Status: claimed` in the ticket and save before starting.
- Resolve: write the result under `## Answer`, set `Status: resolved`, then add one line to
  Decisions so far below.
- See the graph: `python3 scripts/flow-status.py ui-generator --mermaid` (coloured by status, drawn on demand).
- Commands live in `commands.md` (frozen). Lessons live in `learnings.md` (append only).
- Status lives only in the ticket files. This map never repeats it.

## Decisions so far

Facts the plan relies on, checked before planning (2026-11-30):

- Versions current on the npm registry and pinned for generated apps: react and react-dom 19.3.1,
  @types/react 19.3.3, @types/react-dom 19.3.0, vite 8.4.0, @vitejs/plugin-react 6.3.0 (peer `vite ^8.0.0`).
  vite 8.4.0 and plugin-react 6.3.0 need Node `^20.19.0 || >=22.12.0`; this host runs Node 22.23.5.
  (docs: https://www.npmjs.com/package/vite, https://www.npmjs.com/package/@vitejs/plugin-react,
  https://www.npmjs.com/package/react, read with `npm view <pkg>@<version> engines peerDependencies`)
- panel-frame-ui at `e7c7820` (local clone `/home/claude/upstream-pfu`, branch `feat/table-checkbox`) is
  `0.2.5`, peer `react >=19.0.0 <20.0.0`, exports `Table`, `Checkbox`, `TextArea`, `Pagination`,
  `DescriptionList`, `Form`, `FilterBar`, `ConfirmDialog`, `DashboardShell`, `ThemeProvider`, `ThemeSelect`,
  `getThemeBootstrapScript` and the primitives (`src/index.ts`). Its `prepack` runs `pnpm run build`.
- Spike (scratchpad): `git archive e7c7820` + the clone's `node_modules` → `npm run build` (tsc, 3 s) →
  `npm pack --ignore-scripts` gave a 31 KB `panel-frame-ui-0.2.5.tgz`. An app with that tarball as
  `file:` dependency plus react 19.3.1 installed in 6 s; `node --test` on a `.ts` file rendered `TextField`,
  `Checkbox`, `Table`, `ConfirmDialog` and `Pagination` with `react-dom/server` (no DOM); `Table` needs
  `rowKey` and `caption`. `vite build` (root `src/web`, base `/ui/`) built a page importing
  `panel-frame-ui` and `panel-frame-ui/styles.css` in 0.2 s.
- `ThemeProvider` stores the choice in localStorage under `panel-frame-theme` and sets
  `document.documentElement.dataset.theme` (`src/theme-provider.tsx` in the clone).
- Stepper (`/home/claude/playwright-stepper-framework`, read-only): sites are found only by the glob
  `stepper/sites/*/register.py`; `poms/<x>` and `stepper/sites/<x>` must match case-insensitively;
  `python stepper/main.py run <path.json>` accepts a path outside `sites/`; `--heal` defaults to 0;
  `--ci-output <file>` writes `{total_steps, passed, failed, healed, skipped, steps[]}`; `run` exits 1 on any
  `failed` or `healed` step. Non-browser domains follow `stepper/sites/db/` (Domain + `register_domain`,
  `ActionStrategy`, `{{name}}` resolution via `stepper.engine.runner.interpolation`).
  (docs: `docs/adding-your-app.md`, `docs/statuses-and-exit-codes.md`, `.claude/rules/*.md` in the checkout)
- The stepper unit suite in a sandbox copy with `/home/claude/.stepper-venv/bin/python`: 2174 passed,
  3 failed before any change (`test_ai_providers.py` ×2: no `anthropic`; `test_packaging.py`: no
  `setuptools`), 26 s. The checkout without `.git` is 9.1 MB. The sandbox imported its own `stepper`
  package (not the original).
- The browser: `/opt/pw-browsers/chromium` → chromium-1243; set `BROWSER_EXECUTABLE_PATH` to it.
- `express.static` refuses path traversal: express 5.3.0 (pinned in `src/backend/render.ts` `PACKAGE`)
  installs serve-static 2.2.1 and send 1.2.1. send decodes the URL path, then answers 403 for any path
  matching `UP_PATH_REGEXP` (`/(?:^|[\\/])\.\.(?:[\\/]|$)/`, comment "malicious path"), so `..%2f` and
  `%2e%2e` are caught after decoding; serve-static with the default `fallthrough: true` turns a 4xx from
  send into `next()`, so the request reaches the app's JSON 404. Read in `send/index.js` and
  `serve-static/index.js` of an installed Phase 1 app's `node_modules`. The fix that added this check is
  CVE-2014-6394 (docs: https://security.snyk.io/vuln/npm:send:20140912).
- Node's type stripping cannot run JSX: the Node TypeScript docs list "`.tsx` files are unsupported"
  (docs: https://nodejs.org/download/release/v24.4.1/docs/api/typescript.html; the v22 page refused the
  fetch). Checked on this host's Node 22.23.5: `node a.tsx` fails with `SyntaxError: Unexpected token '<'`
  and JSX inside a `.ts` file fails with `ERR_INVALID_TYPESCRIPT_SYNTAX`. So generated tests that
  `node --test` runs are plain `.ts` using `createElement`.
- panel-frame-ui `Pagination` (`src/data-display.tsx` in the clone) renders `<nav aria-label>` with
  buttons `Previous` and `Next` and a status `Page <n>` (or `Page <n> of <m>`); `EmptyState` renders its
  `title` as an `h2` and takes no extra props (so its testid sits on a wrapper); `Skeleton` (rendered
  `aria-hidden`) and `Badge` pass extra props through, but `<p>-loading` also sits on a wrapper. The spec's
  testids and visible texts for those states rest on this.
- panel-frame-ui field errors (`src/primitives.tsx` `Field`/`FieldMessages`, `src/checkbox.tsx`): given
  `id`, `TextField`, `TextArea`, `SelectField` and `Checkbox` render the error as
  `<span class="pf-field-error" id="<id>-error">` and set `aria-invalid` and `aria-describedby` (containing
  that id) on the control; extra props such as `data-testid` go to the control, never the error span. `Form`
  (`src/form.tsx`) renders its `error` inside `<Alert tone="error">`, which has `role="alert"`.
- panel-frame-ui theme (`src/theme-select.tsx`, `src/theme-provider.tsx`): `ThemeSelect` takes `value`,
  `onChange`, `label` (default `Theme`) and `aria-label` (default `Color theme`, which wins over the visible
  label as accessible name) and no `data-testid`; options `System`, `Light`, `Dark` (values `system`,
  `light`, `dark`); `ThemeProvider` defaults to `system` and with the default `systemMode` writes the choice
  itself to `<html data-theme>`, so a fresh page has `data-theme="system"`.
- Phase 1's generated `test/app.test.ts` (`renderTests` in `src/backend/render-tests.ts`) asserts
  `GET / is 404 with a JSON error`; a `--ui` app's redirect breaks it, so ticket 01 gives `renderTests` a
  `ui` option (spec.md § Decisions).
- Outside facts came from the npm registry, the local clones, the installed packages named above and the
  two web pages cited above.

## Open questions

- None blocking. Choices a person may want to overrule are in `spec.md` § Decisions: counters get a
  form on the detail page; long-text fields by name get a `TextArea`; the UI lives under `/ui/` with `/`
  redirecting there; labels come from field names; the panel-frame-ui tarball is committed in this repo.
- Dropped in the lazy pass (overrule if wanted): an `<app>_assert_rows` order action (the API order is
  checked by `http_assert_json`, the UI shows the API's order); vitest + jsdom in generated apps; a separate
  acceptance-only ticket (ticket 06 builds the accept script and runs the bar).
01 — `--ui <name>` on the CLI: renderWeb (src/web/render.ts) merges over renderBackend; panel-frame-ui tarball vendored (sha256 cc558a47…, pinned in src/web/vendor.ts, rebuilt by vendor/panel-frame-ui/pack.mjs); web-runtime/server/web.ts serves dist/web at /ui with an index.html fallback; renderApp/renderTests take { ui }; PFU_COMPONENTS lives in the generated test/ui-components.test.ts.
01 — (round 2) the theme bootstrap is injected into the built index.html <head> by a themeBootstrap() vite plugin calling the installed panel-frame-ui getThemeBootstrapScript; no copy of the script in the generator.
01 — (round 3) no code change: the Story 1 acceptance file belongs to ticket 04 after the plan repair; all Done when re-proved at 84fcdbf.
02 — resource pages on a hand-written runtime (web-runtime/web/: router, api, form helpers, List/Form/DetailPage); per-resource src/web/<kebab>.tsx holds data + typed api only; routes.tsx, ui-pages.json, src/web/samples.ts; Story 2 acceptance 23/25, tests 2 and 24 ruled test-side by the architect.
03 — stepper-ext/stepper/sites/http/ (stdlib, ActionStrategy, HttpClient keeps `last`, redirects not followed) + 86 unit tests; trial/stepper.mjs install/remove/check/run with a per-path manifest at out/stepper-installed.json; an unset STEPPER_HTTP_BASE_URL fails `http_request`, not preflight (spec Story 3 over the ticket); `run` passes `--ci` with `--ci-output`.
03 — (round 2) test first redone: src/stepper-ext.test.ts (node, no Python) checks the domain layout and trial/stepper.mjs install/remove against a scratch STEPPER_DIR; production files restored unchanged.
03 — (round 3) no code change: plan repair put src/stepper-ext.test.ts in Touches; all three Done when re-proved (check ok, 1 passed 0 failed, stepper clean).
04 — stepper site per app: src/web/render-stepper.ts + Python templates in src/web/stepper-site/ (base_page, config, one generic glue module); per-resource POM modules hold only Locators/fields/RESOURCE; 8 generic actions check the page after acting; smoke workflow parents first, deletes children first; trial/stepper.mjs run moves stepper/sites/<site>/artifacts out before remove (extra file).
05 — one request-only workflow per target in targets/<t>/workflows/ (domain web, <t>_ UI steps checked by http_ steps both ways); README lists workflows/ and accept:ui; inventory's non-whole adjustment left uncovered (no endpoint in the request).
04 — (round 2) no code change: plan repair put trial/stepper.mjs in Touches; all Done when re-proved at 191bf19 (182/182 unit, check ok, blog 16/16 and inventory 9/9 smoke steps).
04 — (round 3) no code change: plan repair put targets/ in Touches (05's batch commit ff9906f, not 04's); all Done when re-proved at 0f4102e (182/182 unit, check ok, blog 16/16 and inventory 9/9 smoke steps).
06 — trial/accept-ui.mjs + trial/screenshots.py (STEPPER_PYTHON, one browser context per shot, waits for data-theme); bar run: accept:ui 5 workflows passed, 0 failed, 68 screenshots; accept:backend 27/27; unit 182/182; stepper clean.
02 — (round 4) no code change: the po chose option (a), tests 2 and 24 of Story 2 are test-side and go to the tester; all Done when re-proved at 5f730e7 (183/183 unit, blog and inventory ok:, manifest 0 —, acceptance 23/25).
07 — the nav lists only resources with a list page (spec edge case "links to it are left out"); homeUrl unchanged for back buttons.
08 — inventory_counter accepts a non-whole amount only with expect_error, so inventory_stock checks the non-whole adjustment (UI refusal + quantity unchanged over HTTP); trial/stepper.mjs run moves stepper/sites/shared/artifacts to out/stepper-run/artifacts/shared and refuses to start when it already exists (accept-ui refuses it too).
09 — trial/stepper.mjs run puts stepper/reports/ back as it was: new run folders, allure-results files and a rewritten summary/all_tests_summary.json go to out/stepper-run/reports/, the summary gets its old bytes; one tidy() (artifacts, reports, remove, each in a finally) for finally and signals.
