# Add the --ui flag: vendored panel-frame-ui, the app shell, Vite build and static serving

Type: task
Status: resolved
Blocked by: —
Test first: yes
Level: 3
Touches: vendor/panel-frame-ui/, web-runtime/, src/web/, src/backend/build.ts, src/backend/build.test.ts, src/backend/render.ts, src/backend/render.test.ts, src/backend/render-express.ts, src/backend/render-express.test.ts, src/backend/render-tests.ts, src/backend/render-tests.test.ts

The pipeline for the UI, end to end, with only the app shell as UI (pages come in ticket 02). Level 3:
the new `web-runtime/server/web.ts` serves files to any caller (Sensitive).

- **Vendored panel-frame-ui** (`vendor/panel-frame-ui/`, new): `pack.mjs` rebuilds the tarball from the
  pinned commit: `git -C $PFU_DIR archive e7c7820` (default `PFU_DIR=/home/claude/upstream-pfu`) into a temp
  folder, build with the clone's `node_modules` (`npm run build`; symlink or `NODE_PATH`, never install
  into the clone), `npm pack --ignore-scripts`, write `panel-frame-ui-0.2.5-e7c7820.tgz` here and print its
  sha256. `pack.mjs --check` rebuilds into a temp folder and prints `tarball matches <sha256>` or exits 1.
  Commit the tarball (31 KB in the spike). The sha256 is a constant in `src/web/` (for example
  a new `src/web/vendor.ts`); the CLI reads the tarball from
  `vendor/panel-frame-ui/panel-frame-ui-0.2.5-e7c7820.tgz` (new, written by `pack.mjs`), or from the file named by the env var
  `PFU_TARBALL` when set (so a test can point it at a changed copy), and refuses (exit 2, naming both hashes,
  nothing written) a tarball that does not match.
- **CLI** (`src/backend/build.ts`): accept `--ui <name>` after the two positional arguments. Usage line
  becomes `usage: build <spec.json> <outDir> [--ui <name>]` (the existing test checks the prefix). With
  `--ui`: refuse (exit 2, `- ` lines, nothing written) a name not matching `^[a-z][a-z0-9]*$` or in the
  reserved list of spec.md Story 1, and a spec with a resource `path` of `ui`. Merge `renderWeb(model, name)`
  (new, `src/web/render.ts`) over `renderBackend(model)`, copy the tarball to `<outDir>/vendor/`, and gate:
  `npm install`, `drizzle-kit`, `tsc`, `tsc (web)` (`tsc -p tsconfig.web.json`), `vite build`
  (`npm run build`), `generated tests`. Without `--ui` nothing changes.
- **`renderApp(model, { ui })`** (`src/backend/render-express.ts`): with `ui: true`, import `web` from
  `./web.ts` (new), redirect `GET /` to `/ui/` and mount `app.use("/ui", web())` before `notFound`. Without the
  option the text is byte-identical to today (add a test that says so for all five example specs).
- **`renderTests(model, { ui })`** (`src/backend/render-tests.ts`): Phase 1's generated app test (`<outDir>/test/app.test.ts`, in each app, not here)
  has `test("GET / is 404 with a JSON error", ...)`, which the redirect above breaks (fetch follows the 302
  to `index.html`, so the gate's `generated tests` step would fail for every `--ui` app). With `ui: true`,
  emit instead `test("GET / redirects to /ui/", ...)` (`fetch` with `redirect: "manual"`, status 302,
  `location` header `/ui/`) and `test("an unknown path is 404 with a JSON error", ...)` on `/no-such-route`;
  every other block unchanged (the `POST /` not-JSON test still answers 400, since `express.json` runs before
  the redirect, which is `GET` only). `renderWeb` sets that app file to `renderTests(model, { ui: true })`.
  Without the option the text is byte-identical to today: add a test in `src/backend/render-tests.test.ts`
  for the five example specs, and one that the `ui` variant has the redirect test and no
  `GET / is 404` block (spec.md § Decisions, "The generated root test with `--ui`").
- **`renderWeb`** (`src/web/render.ts`, new): overrides `package.json` (adds the deps and scripts of
  spec.md § Design: `build: vite build`, `typecheck` running both tsconfigs, pinned versions from map.md),
  `tsconfig.json` (Phase 1's, with `src/web` excluded), adds `tsconfig.web.json`, `vite.config.ts`,
  new `src/web/index.html` (inline `getThemeBootstrapScript` output so the theme applies before paint),
  new `src/web/main.tsx` (ThemeProvider + `DashboardShell` with one nav link per resource, `data-testid`
  `nav-<path>`, and the theme control of spec.md Story 2 and § Decisions: `ThemeSelect` fed by `useTheme()`,
  `aria-label="Theme"`, inside a wrapper with `data-testid="theme"`; a placeholder content area for ticket
  02), the runtime files, and
  a new `test/ui-components.test.ts`: renders, with `react-dom/server` under `node --test`, every panel-frame-ui
  component in an exported list `PFU_COMPONENTS` with the props the adapter uses, and asserts each label and
  `data-testid` appears. Plain `.ts` with `createElement` (Node's type stripping cannot run JSX).
- **Runtime** (`web-runtime/`, new, copied as Phase 1 copies `backend-runtime/`): `server/web.ts` →
  `src/server/web.ts` (new in the app): `web()` returns a router that serves `dist/web` with `express.static` (its `send` refuses `..` segments; with the default `fallthrough` that 4xx goes on
  to the next handler, see map.md) and answers
  `index.html` for a `GET` that names no file and has no extension; anything else that is not found falls
  through to the JSON 404. Never builds a filesystem path from the URL itself. A runtime test copied to
  the new `test/web-serve.test.ts` starts `createApp` on port 0 (after the gate's `vite build`) and checks spec.md
  Story 1's URLs (none of them new files), including `/ui/..%2fpackage.json`, `/ui/%2e%2e/package.json` and `/ui/assets/nope.js`.

## Not in this ticket

- List, form, detail and delete pages, the API client and the router — ticket 02.
- Stepper output (`stepper-site/`) and `ui-pages.json` — tickets 04 and 02.
- `docs/adapter-manifest.md` and README — tickets 02 and 06.

## Done when

- The unit tests pass, including new ones for `--ui` argument errors and a `PFU_TARBALL` copy with one byte
  changed (offline paths only), `renderApp` and `renderTests` byte-identity without `ui`, the `ui` variant
  of `renderTests` (redirect test present, no `GET / is 404` block), and `PFU_COMPONENTS` covering every
  component `main.tsx` imports.
- `node dist/backend/build.js examples/http/todos.spec.json out/check-ui-01/todo --ui todo` prints a line
  starting `ok:` (gate ran both tsc steps, `vite build` and the generated tests, including the serving test
  and the `GET / redirects to /ui/` test).
- `node dist/backend/build.js examples/http/todos.spec.json out/check-ui-01/bad --ui shared` exits 2.
- `npm run accept:backend` still prints `27 passed, 0 failed`.
- `node vendor/panel-frame-ui/pack.mjs --check` prints `tarball matches`.

```check
# The conductor runs this block before review.
$ npm run build --silent && node --test "dist/**/*.test.js"
prints # fail 0
$ npm run build --silent && node dist/backend/build.js examples/http/todos.spec.json out/check-ui-01/todo --ui todo
prints ok:
needs network
$ node dist/backend/build.js examples/http/todos.spec.json out/check-ui-01/bad --ui shared
exit 2
$ npm run accept:backend
prints 27 passed, 0 failed
needs network
$ node vendor/panel-frame-ui/pack.mjs --check
prints tarball matches
needs the panel-frame-ui clone at /home/claude/upstream-pfu with its node_modules
```

## Reference

- spec.md § Story 1, § Design (decisions on `/ui/`, the tarball, the component test), § Interfaces (CLI, URLs)
- `src/backend/render-tests.ts` (`renderTests`, the `GET / is 404 with a JSON error` block), `src/backend/build.ts`, `src/backend/render.ts` (`PACKAGE`, `TSCONFIG`, `RUNTIME_DIR` copying),
  `src/backend/render-express.ts` (`renderApp`), `backend-runtime/main.ts`, `backend-runtime/http.ts`
  (read-only: `notFound`, `errorHandler`)
- `/home/claude/upstream-pfu/src/index.ts`, `/home/claude/upstream-pfu/src/dashboard-shell.tsx`,
  `/home/claude/upstream-pfu/src/theme-provider.tsx`, `/home/claude/upstream-pfu/src/theme-bootstrap.ts` (read-only)
- map.md § Decisions so far (versions, spike results)

## Answer

Work started at commit `1ed3c0df890b968f7be4646a2f7b2f280230b837`; failing tests committed alone as `8ba76ac`.
Round 2 (floor guard fix) started at `f2cc2d4`; its failing test committed alone as `0bc3f87`.

**Built**

- `vendor/panel-frame-ui/pack.mjs` (new): `git archive e7c7820` of `$PFU_DIR` (default `/home/claude/upstream-pfu`)
  into a temp folder, `node_modules` symlinked from the clone, `npm run build`, `npm pack --ignore-scripts`;
  writes `panel-frame-ui-0.2.5-e7c7820.tgz` and prints its sha256. `--check` rebuilds in a temp folder and
  prints `tarball matches <sha256>` only when the rebuild equals both the committed tarball and the pin in
  `src/web/vendor.ts`, else exits 1.
- `vendor/panel-frame-ui/panel-frame-ui-0.2.5-e7c7820.tgz` (new, 31275 bytes, sha256
  `cc558a474882f61f53e08477ecdc418335c15654ffdae9f4cedc2e03d4eb92a5`).
- `src/web/vendor.ts` (new): `PFU_TARBALL_NAME`, `PFU_SHA256`, `REPO_PFU_TARBALL`, `readPfuTarball(path)`.
- `src/web/render.ts` (new): `renderWeb(model, name)`, `uiNameErrors`, `uiSpecErrors`, `RESERVED_UI_NAMES`.
  Renders `package.json`, `tsconfig.json` (Phase 1's + `exclude: ["src/web"]`),
  `tsconfig.web.json`, `vite.config.ts`, `src/web/index.html`, `src/web/main.tsx`, `src/server/app.ts`
  (`renderApp(model, { ui: true })`), `test/app.test.ts` (`renderTests(model, { ui: true })`),
  `test/ui-components.test.ts`, and copies `web-runtime/server/*.ts` → `src/server/`, `web-runtime/test/*.ts` → `test/`.
- `web-runtime/server/web.ts` (new): `web()` router = `express.static(dist/web)` + an index.html fallback
  (`res.sendFile("index.html", { root })`) for GET/HEAD with no extension; everything else falls through.
- `web-runtime/test/web-serve.test.ts` (new): the app's serving test (redirect, `/ui/`, client routes, a built
  asset, `/ui/assets/nope.js`, five traversal paths sent raw with `http.request`, POST under `/ui`, API 404).
- `src/backend/build.ts`: `--ui <name>` parsing, name/spec/tarball refusals (exit 2, nothing written),
  merge `renderWeb` over `renderBackend`, copy the tarball to `<outDir>/vendor/`, gate steps `tsc (web)` and
  `vite build`, a `--ui` ok line.
- `src/backend/render-express.ts`: `renderApp(model, { ui })`. `src/backend/render-tests.ts`:
  `renderTests(model, { ui })` via a `rootTests(ui)` helper. `src/backend/render.ts`: `PACKAGE` and
  `TSCONFIG` now exported (text unchanged).
- Tests: `src/backend/build.test.ts`, `src/backend/render-express.test.ts`, `src/backend/render-tests.test.ts`
  (additions), `src/web/render.test.ts` (new).

**Proof**

- Unit tests: `npm run build --silent && node --test dist/backend/build.test.js dist/backend/render-express.test.js
  dist/backend/render-tests.test.js dist/backend/render.test.js dist/web/render.test.js` → `# pass 96`,
  `# fail 0`. Includes `--ui` usage/name/reserved/path-`ui` errors, `PFU_TARBALL` copy with one byte changed
  (exit 2, `- ` line with both hashes, nothing written) and a missing `PFU_TARBALL`, renderApp and renderTests
  byte-identity for the five examples (sha256 pinned from commit 1ed3c0d), the `ui` variant of renderTests (redirect
  test present, no `GET / is 404` block, otherwise identical), and PFU_COMPONENTS covering every capitalised name
  the rendered `src/web/*.tsx` import from `panel-frame-ui`. The whole Test command: left to the conductor's gate.
- `node dist/backend/build.js examples/http/todos.spec.json out/check-ui-01/todo --ui todo` → exit 0,
  `ok: 1 resources, UI "todo" built, strict tsc clean (server and web), generated tests passed -> .../out/check-ui-01/todo`
  (19 s). In that app `node --test "test/**/*.test.ts"` → 23 pass, 0 fail, including `GET / redirects to /ui/`,
  `an unknown path is 404 with a JSON error`, the three component tests, the bootstrap test and the eight
  web-serve tests.
- `node dist/backend/build.js examples/http/todos.spec.json out/check-ui-01/bad --ui shared` → exit 2,
  `- The --ui name "shared" is reserved by the stepper (...)`; `out/check-ui-01/bad` not created.
- `npm run accept:backend` → last line `27 passed, 0 failed`, exit 0.
- `node vendor/panel-frame-ui/pack.mjs --check` → `tarball matches cc558a47...92a5`, exit 0. `pack.mjs` run twice
  gave the same sha256 (npm pack is deterministic here).
- For information: the Story 1 acceptance file → 12 pass, 1 fail; the failing test also wants `ui-pages.json`
  and `stepper-site/` (tickets 02 and 04).
- Manual probe of a running app (`curl --path-as-is`): `/ui/..%2fpackage.json`, `/ui/%2e%2e/package.json`,
  `/ui/assets/nope.js` → 404 JSON; `/ui/todos/new` → 200 HTML; with `dist/web` moved away `/ui/` → 404 JSON
  and `/todos` → `[]`.

**Decisions**

- The theme bootstrap (round 2, replacing round 1's copied constant): the generated `vite.config.ts` has a small
  `themeBootstrap()` plugin whose `transformIndexHtml` injects `<script>` +
  `getThemeBootstrapScript({ type: "localStorage", key: "panel-frame-theme" })` (imported from the installed
  panel-frame-ui) into `<head>` (`injectTo: "head"`). So the served `dist/web/index.html` runs it inline in
  `<head>`, before paint, and it can never drift from the package. The source `src/web/index.html` no longer holds
  the script. The app's `test/ui-components.test.ts` checks the built `dist/web/index.html` holds it before `</head>`
  (the gate runs `vite build` before the generated tests). Rejected: keeping a copy of upstream's script text in the
  generator (it contains upstream's `catch {}`, which the floor guard rightly reads as an empty catch, and it drifts);
  extracting and running `dist/theme-bootstrap.js` from the tarball at generation time (a tar reader and code
  evaluation in the generator for one string).
- `PFU_COMPONENTS` entries are `{ name, element, expect }`; the repo test treats a capitalised import from
  `panel-frame-ui` as a component (hooks `use*` and `getThemeBootstrapScript` are not).
- The CLI now refuses unknown extra arguments with the usage line (exit 1); before, extra arguments were ignored.
  Output for the two-argument call is unchanged.
- An empty `PFU_TARBALL` counts as unset.
- The theme control sits in the shell's `toolbar`; nav links use panel-frame-ui's `pf-sidebar-link` class and
  are labelled with the path capitalised (`blog-posts` → `Blog posts`). The content area is
  `<div id="app-content" />`, a placeholder for ticket 02.
- `vite.config.ts` is not in either tsconfig (vite bundles it itself); Phase 1's tsconfig is kept as is apart
  from the exclude.

**Shortcuts taken**

- `pack.mjs --check` reads the pin from `src/web/vendor.ts` with a regex; it breaks if that line's shape changes.

**For later tickets**

- Ticket 02: replace the placeholder `<div id="app-content" />` and the plain `<a>` nav in `mainTsx`
  (`src/web/render.ts`). Any new panel-frame-ui component the pages import must get a `PFU_COMPONENTS` entry in
  `componentTest`, or `src/web/render.test.ts` fails. Web runtime for the browser can go in a new
  `web-runtime/<folder>`, added to `RUNTIME_FOLDERS` with its app destination (e.g. `src/web/runtime`).
- Ticket 02/04: the Story 1 acceptance test "writes the backend, the UI and the stepper site" still needs
  `ui-pages.json` and `stepper-site/`.
- The generated app test with `--ui` hits `fetch(base + "/")` only through `rootTests`; `POST /` tests are unchanged.
- The theme bootstrap is in the built HTML only (vite plugin in `vite.config.ts`), not in `src/web/index.html`.

**Review fixes**

- Round 1, floor guard, `empty-catch: src/web/render.ts: } catch {}`: the line was inside `THEME_BOOTSTRAP`, a
  verbatim copy of panel-frame-ui's bootstrap output (upstream's own `catch {}` around `localStorage`), not a
  catch in our code. Fixed by removing the copy: `THEME_BOOTSTRAP` is gone and `vite.config.ts` asks the installed
  package for the script at build time (see Decisions). `grep -rn "catch" src/web web-runtime` now finds nothing.
  Proof after the fix: `node --test dist/backend/build.test.js dist/backend/render-express.test.js
  dist/backend/render-tests.test.js dist/backend/render.test.js dist/web/render.test.js` → `# pass 96`, `# fail 0`;
  the check block's `node --test "dist/**/*.test.js"` → `# pass 107`, `# fail 0`; `--ui todo` → `ok: 1 resources,
  UI "todo" built, strict tsc clean (server and web), generated tests passed` (17 s), and in that app
  `node --test "test/**/*.test.ts"` → 23 pass, 0 fail, including `the built index.html runs panel-frame-ui's theme
  bootstrap inline, before paint`; `--ui shared` → exit 2; `npm run accept:backend` → `27 passed, 0 failed`;
  `pack.mjs --check` → `tarball matches cc558a47...92a5`; Story 1 acceptance still 12 pass, 1 fail (tickets 02/04).
- Round 2, acceptance tests: answered by the plan repair `84fcdbf` (option 1 of the Ask below): the Story 1
  acceptance file now maps to ticket 04, and this ticket has no `Acceptance:` line. No code change in round 3.
  Proof re-run fresh at `84fcdbf` (round 3): `npm run build --silent && node --test "dist/**/*.test.js"` →
  `# pass 107`, `# fail 0`; `--ui todo` → exit 0, `ok: 1 resources, UI "todo" built, strict tsc clean (server and
  web), generated tests passed` (34 s), and in that app `node --test "test/**/*.test.ts"` → 23 pass, 0 fail,
  including `GET / redirects to /ui/` and `an unknown path is 404 with a JSON error`; `--ui shared` → exit 2,
  `out/check-ui-01/bad` not created; `npm run accept:backend` → `27 passed, 0 failed`, exit 0;
  `pack.mjs --check` → `tarball matches cc558a47...92a5`, exit 0.

## Review findings (round 1, floor guard)

floor guard: the diff weakens the bar instead of meeting it
empty-catch: src/web/render.ts: } catch {}
if a finding is intended, the ticket needs a line like: Floor: allow <category>

## Review findings (round 2, acceptance tests)

the acceptance tests this ticket's `Acceptance:` line maps to it fail: `npm run build --silent && node --test plans/ui-generator/acceptance/story_1_generate_a_whole_app_and_open_it_on_one_port.test.mjs`. the tester wrote them from spec.md, so make them pass; you cannot change them. if one asks for something spec.md does not say, add `## Ask: po` naming the test and the spec line, and stop. the last lines:

  ...
# Subtest: the app installs panel-frame-ui from the tarball the CLI copied into <outDir>/vendor/
ok 9 - the app installs panel-frame-ui from the tarball the CLI copied into <outDir>/vendor/
  ---
  duration_ms: 1.641859
  type: 'test'
  ...
# Subtest: PFU_TARBALL pointing at a changed copy: exit 2, a "- " line naming the expected and actual sha256, nothing written
ok 10 - PFU_TARBALL pointing at a changed copy: exit 2, a "- " line naming the expected and actual sha256, nothing written
  ---
  duration_ms: 39.224886
  type: 'test'
  ...
# Subtest: --ui with a name that is not ^[a-z][a-z0-9]*$ exits 2 with a message
ok 11 - --ui with a name that is not ^[a-z][a-z0-9]*$ exits 2 with a message
  ---
  duration_ms: 58.956947
  type: 'test'
  ...
# Subtest: --ui with a reserved stepper name exits 2 with a message
ok 12 - --ui with a reserved stepper name exits 2 with a message
  ---
  duration_ms: 92.635142
  type: 'test'
  ...
# Subtest: --ui with a spec that has a resource whose path is "ui" exits 2 with a message
ok 13 - --ui with a spec that has a resource whose path is "ui" exits 2 with a message
  ---
  duration_ms: 33.977335
  type: 'test'
  ...
1..13
# tests 13
# suites 0
# pass 12
# fail 1
# cancelled 0
# skipped 0
# todo 0
# duration_ms 33330.780385

## Ask: architect

Round 2 finding (acceptance tests): the finding's command is `npm run build --silent && node --test plans/ui-generator/acceptance/story_1_generate_a_whole_app_and_open_it_on_one_port.test.mjs`. I ran it fresh at `da61a9d`, and the result is 12 pass, 1 fail. The one failure is
`not ok 1 - --ui <name> exits 0, prints a line starting "ok:" and writes the backend, the UI and the stepper site`,
`error: 'the --ui app should hold ui-pages.json'`. The same test also checks for `stepper-site`.

What I checked:
- The test's demand is in spec.md. See § Happy path step 1 (line 183: the CLI writes "`ui-pages.json` and
  `stepper-site/`") and § Story 4. So this is not a PO question: the spec already settles what the feature must do.
- This ticket's "Not in this ticket" assigns that output elsewhere: "Stepper output (`stepper-site/`) and
  `ui-pages.json` — tickets 04 and 02". Ticket 02 is blocked by 01, and ticket 04 is blocked by 02 and 03. So nothing ticket 01
  is allowed to build can satisfy that one test. All twelve other tests pass, which covers everything this ticket owns.
- Writing an empty `ui-pages.json` and an empty `stepper-site/` just to turn the test green would fake the result
  and widen the ticket. I did not do it.

Options I see. The plan has to change, and I cannot edit this ticket above its Answer:
1. Map the Story 1 acceptance file to a later ticket (04, or 06 which is blocked by all of them), or have the gate treat
   test 1 as owned by tickets 02/04, and resolve 01 on its own Done when. Every bullet there passed in round 1/2.
2. Narrow ticket 01's `Acceptance:` line to the tests it owns (for example with `--test-name-pattern` excluding test 1).
3. Widen ticket 01 to emit `ui-pages.json` (pulled from 02) and a `stepper-site/` (pulled from 04). I do not recommend
   this, because those depend on the pages and on the stepper domain of ticket 03.

No code was changed in this round. The build from `84e9a33` stands as it is.
