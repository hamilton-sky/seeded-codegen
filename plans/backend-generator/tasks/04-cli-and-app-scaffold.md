# Add the backend CLI and the app scaffold: write, npm install, drizzle-kit, strict tsc, generated tests

Type: task
Status: resolved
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
## Answer

Start commit: 1c0e7224bf79b5a3ae66dd640f03f1e863f30013. Test-first commit: `test(backend-generator): 04 failing test` (50ca7b0, only `src/backend/render.test.ts` and `src/backend/build.test.ts`); the Test command then failed at build with `src/backend/render.test.ts(8,31): error TS2307: Cannot find module './render'`.

**Built**

- `src/backend/render.ts` (new): `renderBackend(model)`: `package.json`, `tsconfig.json`, `drizzle.config.ts`, per resource `src/shared/<kebab>.ts` and `src/db/<kebab>-schema.ts`, `src/db/schema.ts`, `src/server/app.ts`, `test/app.test.ts`, and every `backend-runtime/*.ts` (`columns.ts`, `client.ts` to `src/db/`, all others to `src/server/`).
- `src/backend/render-express.ts` (new): `renderApp(model)` -> `createApp(db)` with `express.json()`, `notFound`, `errorHandler`.
- `src/backend/render-tests.ts` (new): `renderTests(model)` -> node:test on `openDb()` + `createApp(db)` on port 0: `GET /` 404 JSON, a non-JSON body 400 JSON, a bad gzip body 400 JSON, every table selects `[]`.
- `src/backend/build.ts` (new): the CLI.
- `backend-runtime/client.ts`, `backend-runtime/main.ts`, `backend-runtime/http.ts` (new).
- `src/backend/render.test.ts`, `src/backend/build.test.ts` (new): 17 tests.
- `render-zod.ts`, `render-drizzle.ts`, `names.ts`: unchanged. Strict tsc passed on ticket 03's output for all five examples and the acceptance kitchen fixture.

**Proof** (each run fresh after the last edit)

- render.test: `npm run build --silent && node --test dist/backend/render.test.js dist/backend/build.test.js` -> `# tests 17`, `# pass 17`, `# fail 0`. For todos and blog it checks the file set, `package.json` (pinned versions, four scripts), `tsconfig.json` (`strict`, `skipLibCheck`), that each runtime file is copied exactly once and is byte-equal to `backend-runtime/`, and that two renders are equal.
- build.test (offline): in the same run. No arguments or one argument -> exit 1 with the usage line. Non-JSON -> exit 2 with `- The spec is not valid JSON: ...` and no folder. A missing file -> exit 2. A spec failing `validateApiSpec` -> exit 2 with every message as `- <m>` and no folder. JSON of the wrong shape (`[1]`, `null`, `{}`, `{"resources":[{}]}`) -> exit 2 with a `- ` line and no folder. A name clash (`a-1`/`a1`) -> exit 2 with `- Beta: path "a1" gives the table name "a1"...` and no folder.
- The check block's second command, `npm run build --silent && node --test "dist/**/*.test.js"` -> exit 0. The whole Test command is otherwise left to the conductor's gate.
- Blog twice: the check-block command printed `ok: 2 resources, strict tsc clean, generated tests passed -> /tmp/tmp.jhrt0y9PXr/app` twice, then `migrations: 1`. `npm test` in that app -> `# tests 4`, `# pass 4`, `# fail 0`. Running `npm run db:generate` there again printed `No schema changes, nothing to migrate` and left one `.sql` file.
- npm start: the check-block harness command (todos) -> `root 404 string`.
- Extra probes: books, contacts, inventory and `acceptance/fixtures/kitchen.spec.json` (5 resources) each print `ok:`. With an unreachable registry the CLI prints `GATE FAILED (npm install):` + `npm error code ECONNREFUSED` and exits 3. `PORT=abc npm start` -> `PORT must be a whole number from 0 to 65535; got "abc"`, exit 1. With `PGLITE_DATA_DIR` the database files appear in that folder. Bad JSON -> 400 `{"error":"the body is not valid JSON"}`. Bad gzip -> 400 (before the fix in Decisions it was 500).

**Decisions**

- **Deviation: the test command is `node --test "test/**/*.test.ts"`, not `node --test test/`.** On Node 22.23.5, `node --test test/` loads the folder as a module and fails (`Error: Cannot find module '/tmp/.../app/test'`, `# fail 1`). The quoted glob runs `test/app.test.ts` (`# pass 3` at the time). The app's `scripts.test` and the CLI's gate step both use the glob. It does the same job (run every test under `test/`). spec.md § Interfaces and ticket 06's text still say `node --test test/`; a human may want to correct them.
- `tsconfig.json` also sets `verbatimModuleSyntax: true` and `moduleResolution: nodenext`, on top of the ticket's list. Under Node type stripping, a type imported without `import type` breaks at runtime even though plain tsc passes; this option makes tsc catch it.
- Error handler (`backend-runtime/http.ts`, Sensitive):
  - `HttpError` -> its status and message (5xx is also logged).
  - `entity.parse.failed` -> 400 `the body is not valid JSON`.
  - Any other error express.json() marks `expose: true` with a 4xx status (bad compression, too large, unsupported charset) -> that status with a fixed message (`the body is too large` for 413, otherwise `the body could not be read`).
  - Everything else -> `console.error` and 500 `{"error":"internal error"}`.
  - No error's own message reaches the body unless it is an `HttpError`.
  - I added the exposed-4xx branch beyond the ticket's three cases: without it, a client's corrupt gzip body was logged as a server fault and answered 500.
  - The `HttpError` constructor refuses a status outside 400-599.
- `openDb`: an empty `PGLITE_DATA_DIR` counts as unset (in memory). If the migrations fail, it closes the client and throws a message naming the folder (the cause is kept). `main.ts` refuses a bad `PORT`, and exits 1 with a message on a listen error.
- The CLI keeps v2's flow and messages. Additions:
  - a shape check before `validateApiSpec`, which crashes with a TypeError on a wrong shape (`{}`);
  - render errors (ticket 03's `checkNames`) print as `- <message>` and exit 2, before anything is written;
  - gate steps use `spawnSync` and print stdout+stderr (or the spawn error) after `GATE FAILED (<step>):`;
  - the generated-tests step runs without `PGLITE_DATA_DIR`, so the gate always uses an in-memory database.
- The generated test reaches tables as `schema.<tableConst>` through a namespace import, so a resource path like `test` or `db` cannot clash with the test's own names.

**Shortcuts taken**

- Files from an earlier render that the new spec no longer produces (a removed resource) are not deleted when you regenerate into the same folder. This only matters once specs change under an existing app (Phase 3's safe regeneration).
- `renderBackend` reads `backend-runtime/` from disk on every call, relative to `dist/backend/`. This breaks if `dist/` is shipped without `backend-runtime/` beside it.

**For later tickets**

- 05: mount routers in `render-express.ts` between `express.json()` and `notFound`. `Db` is exported from `src/db/client.ts` (`import type { Db } from "../db/client.ts"`). Throw `HttpError(status, message)` from `src/server/http.ts`. Put `validate()` and the Postgres code mapping in `http.ts` (a new `list.ts` in `backend-runtime/` lands in `src/server/` automatically). With `verbatimModuleSyntax`, type-only imports must use `import type`. If 05 sets a body `limit` on `express.json()`, the 413 is already answered as JSON.
- 06: grow `render-tests.ts`. The CLI and `npm test` run `node --test "test/**/*.test.ts"` (not `test/`, see Decisions), so new test files must end in `.test.ts`. The tests reach `db.$client` to close PGlite.
- 07: the CLI needs the network for `npm install` (about 10 s warm); a whole blog generation took about 12 s here.
