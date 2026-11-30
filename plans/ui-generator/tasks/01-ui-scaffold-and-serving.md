# Add the --ui flag: vendored panel-frame-ui, the app shell, Vite build and static serving

Type: task
Status: open
Blocked by: —
Test first: yes
Level: 3
Acceptance: npm run build --silent && node --test plans/ui-generator/acceptance/story_1_generate_a_whole_app_and_open_it_on_one_port.test.mjs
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
