# Add the backend CLI and the app scaffold: write, npm install, drizzle-kit, strict tsc, generated tests

Type: task
Status: open
Blocked by: 03
Test first: yes
Level: 3
Builder: backend
Touches: src/backend/render.ts, src/backend/render-express.ts, src/backend/render-tests.ts, src/backend/build.ts, src/backend/render-zod.ts, src/backend/render-drizzle.ts, src/backend/names.ts, backend-runtime/, src/backend/render.test.ts, src/backend/build.test.ts

Make the new generator produce a complete app that installs, builds its own database and type-checks, with
no routes yet (spec.md § Story 3, § Design). Level 3: the runtime error handler is the first thing a hostile
request meets, and the new `backend-runtime/http.ts` is on the `Sensitive:` line.

- `src/backend/render.ts` (new): `renderBackend(model): Map<string, string>` with `package.json` (name
  `generated-backend`, `private`, `"type": "module"`; scripts `start: node src/server/main.ts`,
  `test: node --test test/`, `typecheck: tsc -p tsconfig.json`, `db:generate: drizzle-kit generate`;
  dependencies and devDependencies pinned exactly to the versions in spec.md § Interfaces),
  `tsconfig.json` (strict, `noUncheckedIndexedAccess`, ES2022, `nodenext`, `allowImportingTsExtensions`,
  `erasableSyntaxOnly`, `noEmit`, `skipLibCheck`, `types: ["node"]`, covering `src`, `test` and
  `drizzle.config.ts`), `drizzle.config.ts` (dialect `postgresql`, schema `./src/db/schema.ts` of the new app, out
  `./drizzle`), the per-resource files from ticket 03, and the new app files `src/db/schema.ts`, `src/server/app.ts`,
  `test/app.test.ts` (new in the app), and every file under `backend-runtime/` copied as is to `src/db/` or `src/server/`
  (read relative to the compiled module, e.g. `join(__dirname, "..", "..", "backend-runtime")`).
- `src/backend/render-express.ts` (new): `renderApp(model)` → `src/server/app.ts` exporting
  `createApp(db)`: `express()`, `express.json()`, the runtime 404 handler and error handler. Routers come
  in ticket 05.
- `src/backend/render-tests.ts` (new): `renderTests(model)` → `test/app.test.ts` on `node:test` that opens
  an in-memory database with `openDb()`, serves `createApp(db)` on port 0, and checks `GET /` is 404 with
  an `error` string and that every table can be selected from. Ticket 06 grows it into the full contract.
- New runtime files in `backend-runtime/`: `client.ts` with `openDb(dataDir = process.env.PGLITE_DATA_DIR)`
  (PGlite in memory when unset, `drizzle({ client })` from `drizzle-orm/pglite`, then `migrate()` from
  `drizzle-orm/pglite/migrator` with the app's `drizzle/` folder found relative to the file);
  `main.ts` (`openDb()`, then `createApp(db).listen(Number(process.env.PORT ?? 3000))`); `http.ts` with
  `HttpError(status, message)`, a 404 handler answering `{"error": "not found"}`, and an error handler:
  `HttpError` → its status, Express's JSON parse failure → 400, anything else → logged and
  500 `{"error": "internal error"}` (no stack or SQL in the body).
- `src/backend/build.ts` (new): the CLI, copied from `src/http/build.ts` (same usage line, same exit codes
  1, 2, 3, same "not valid JSON" and `- <message>` output, same render-twice determinism check). After
  writing the files it runs, in the app folder, `npm install --no-audit --no-fund`, `npm run db:generate`,
  the app's own `node_modules/.bin/tsc -p tsconfig.json`, and `node --test test/`. A failing step prints
  `GATE FAILED (<npm install|drizzle-kit|tsc|generated tests>):` with its output and exits 3. Success
  prints `ok: <N> resources, strict tsc clean, generated tests passed -> <outDir>`. Rendered files are
  overwritten; an existing `drizzle/` is kept, so a rerun with the same spec adds no migration.

Fix in `render-zod.ts` / `render-drizzle.ts` whatever strict `tsc` finds in ticket 03's output.

## Not in this ticket

- Routers, `validate()`, paging, filters and the Postgres error-code mapping — ticket 05.
- The full generated contract tests — ticket 06.
- `npm run accept:backend` — ticket 07.

## Done when

- `src/backend/render.test.ts` (new) checks for todos and blog: the file set (per resource `src/shared/`, `src/db/` files; `package.json` with the pinned versions and the four scripts; `tsconfig.json` with `strict` and `skipLibCheck`), runtime files equal to `backend-runtime/`, and that rendering twice is identical.
- `src/backend/build.test.ts` (new) runs `dist/backend/build.js` offline: no arguments exits 1 with the usage line; a non-JSON file exits 2; a spec failing `validateApiSpec` exits 2, prints `- ` lines and creates no output folder.
- Generating `examples/http/blog.spec.json` prints `ok: 2 resources`; generating it again into the same folder leaves exactly one `.sql` file in `drizzle/`.
- The generated app starts with `npm start` and answers `GET /` with 404 and a JSON `error`.

```check
# The conductor runs this block before review.
$ npm run build --silent && node --test dist/backend/render.test.js dist/backend/build.test.js
prints # fail 0
$ npm run build --silent && node --test "dist/**/*.test.js"
exit 0
$ npm run build --silent && d=$(mktemp -d) && node dist/backend/build.js examples/http/blog.spec.json $d/app && node dist/backend/build.js examples/http/blog.spec.json $d/app && echo "migrations: $(ls $d/app/drizzle/*.sql | wc -l | tr -d ' ')"
prints migrations: 1
needs network
$ npm run build --silent && d=$(mktemp -d) && node dist/backend/build.js examples/http/todos.spec.json $d/app >/dev/null && APP_DIR=$d/app node --input-type=module -e 'import { startApp, APP_DIR } from "./trial/acceptance/harness.mjs"; const a = await startApp(APP_DIR); const r = await a.call("GET", "/"); a.stop(); console.log("root", r.status, typeof r.body?.error)'
prints root 404 string
needs network
```

## Reference

- spec.md § Story 3, § Design (app layout), § Decisions (runtime as files, drizzle-kit in the app, database location, strict tsc, which tsc), § Interfaces
- `src/http/build.ts` (read-only): the CLI to copy
- `trial/acceptance/harness.mjs` (read-only): how the app is started (`npm start --silent`, `PORT`, any answer to `GET /`)
- map.md § Decisions so far: the spike (migrator import, `skipLibCheck`, HTML default pages)
