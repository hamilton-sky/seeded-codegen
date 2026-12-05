# House stack

Build the app this way. It is the stack every app in this trial uses, and the app is judged against it.
The requests tell you what the app must do. This brief tells you what it is built with and how it is laid
out. `UI-CONTRACT.md` tells you what the UI's pages must carry.

## How the app is judged

The judge works in your app folder. It changes nothing in it.

1. `npm install`, only when `node_modules/` is missing.
2. `npm run build`, once. This must build the UI.
3. `npm start`, with `PORT` set. It must serve the built UI that `npm run build` just produced.
   No other build step runs, so a UI that is built only by some other command, or only in the
   browser, or only in development mode, is a UI the judge never sees.
4. HTTP tests against the API, browser tests against the UI (see `UI-CONTRACT.md`), and screenshots of
   every page in a light and a dark theme.
5. `npm run typecheck` and `npm test`, which must pass with no edits.
6. A check that the app uses the packages below.

## Runtime

- Node 22. The server runs TypeScript directly: `node src/server/main.ts`. There is no compile step for
  the server, so write only TypeScript that Node can strip (no `enum`, no `namespace`, no constructor
  parameter properties) and import local files with their `.ts` extension.
- One server process. It listens on `PORT` (3000 when unset) and answers:
  - the API at the root, one collection per resource at `/<path>` (for example `GET /<path>`,
    `POST /<path>`, `GET /<path>/<id>`);
  - the UI under `/ui/` (the built files, and `index.html` for every client route such as `/ui/<path>/new`);
  - `/`, which redirects to `/ui/`.

## Backend

- **Express** 5, one router per resource, mounted at `/<path>`.
- **zod** 4 checks every request body. An invalid body is a `400` with `{"error": "<message>"}`. Every other
  error is JSON of the same shape too: `404` for an unknown id or route, `409` for a conflict.
  Put the zod schemas in `src/shared/` so the UI checks its forms with the same schemas.
- **drizzle-orm** on an embedded **PGlite** database (`@electric-sql/pglite`). There is no database
  server. When the server starts it opens PGlite (in memory, or in the folder `PGLITE_DATA_DIR` names) and
  applies the migrations in `drizzle/` with `migrate` from `drizzle-orm/pglite/migrator`.
- **drizzle-kit** writes those migrations from the drizzle schema: `npm run db:generate`. Run it whenever
  the schema changes, and keep the generated `drizzle/` folder in the app: `npm start` applies it and never
  generates it.
- Ids are text (a random UUID from `node:crypto`), so an unknown id such as `nope` is a `404`, not a
  database error.

## UI

- **React 19** built with **Vite**. Vite's `root` is `src/web`, its `base` is `/ui/`, and it builds to
  `dist/web/`.
- The server serves `dist/web/` under `/ui/`, as every app built on this stack does: `express.static` on
  `dist/web/`, and `index.html` for any other path under `/ui/` that has no file extension.
- **panel-frame-ui** for every component: layout, tables, forms, buttons, dialogs, alerts and the theme.
  It is not on the npm registry. Install it from the tarball the run has already put in your app folder,
  `vendor/panel-frame-ui-0.2.5-9a38c04.tgz`, exactly as the `package.json` below does. Import its styles
  once: `import "panel-frame-ui/styles.css";`.
- **Lucide** (`lucide-react`, ISC) for icons, through panel-frame-ui's `Icon` and the `icon` prop of its
  `Button` and `EmptyState`. Import each glyph you use (`import { Calendar } from "lucide-react"`).
- **TanStack Query** (`@tanstack/react-query`) for server state: every read from and change to the API goes
  through one `QueryClient`, so pages share a cache, refetch what a change made stale and can update
  optimistically.
- **Zustand** (`zustand`) for UI state the server never sees, such as ticked rows, filter drafts and a form
  left half done: a small store per page, not one global store.

## package.json

Start from this file. Keep every dependency at exactly this version and every script exactly as written.
You may add packages, but do not swap these out.

```json
{
  "name": "app",
  "private": true,
  "type": "module",
  "scripts": {
    "start": "node src/server/main.ts",
    "test": "node --test \"test/**/*.test.ts\"",
    "typecheck": "tsc -p tsconfig.json && tsc -p tsconfig.web.json",
    "db:generate": "drizzle-kit generate",
    "build": "vite build"
  },
  "dependencies": {
    "@electric-sql/pglite": "0.6.1",
    "@tanstack/react-query": "5.108.4",
    "drizzle-orm": "0.45.4",
    "express": "5.3.0",
    "lucide-react": "1.87.0",
    "panel-frame-ui": "file:vendor/panel-frame-ui-0.2.5-9a38c04.tgz",
    "react": "19.3.1",
    "react-dom": "19.3.1",
    "zod": "4.6.7",
    "zustand": "5.1.0"
  },
  "devDependencies": {
    "@types/express": "5.0.6",
    "@types/node": "24.19.4",
    "@types/react": "19.3.3",
    "@types/react-dom": "19.3.0",
    "@vitejs/plugin-react": "6.3.0",
    "drizzle-kit": "0.31.11",
    "typescript": "5.9.3",
    "vite": "8.4.0"
  }
}
```

What each script is for:

| Script | Command | What it does |
|---|---|---|
| `start` | `node src/server/main.ts` | Opens the database, applies `drizzle/`, listens on `PORT`. |
| `test` | `node --test "test/**/*.test.ts"` | The app's own tests, run by Node's test runner. |
| `typecheck` | `tsc -p tsconfig.json && tsc -p tsconfig.web.json` | The server and tests, then the UI. |
| `db:generate` | `drizzle-kit generate` | Writes a migration into `drizzle/` from the schema. |
| `build` | `vite build` | Builds the UI into `dist/web/`. |

## Layout

```
package.json
tsconfig.json          server, shared code and tests; excludes src/web
tsconfig.web.json      the UI: src/web, with "jsx": "react-jsx"
vite.config.ts         root src/web, base /ui/, build.outDir ../../dist/web
drizzle.config.ts      dialect postgresql, schema ./src/db/schema.ts, out ./drizzle
drizzle/               the migrations drizzle-kit wrote
src/db/                the PGlite client, the drizzle schema (one file per resource)
src/shared/            the zod schemas (one file per resource), used by server and UI
src/server/main.ts     reads PORT, opens the database, starts the app
src/server/app.ts      the Express app: / redirect, one router per resource, /ui, JSON 404 and errors
src/server/            one router file per resource, and the code that serves dist/web/ under /ui/
src/web/               index.html, main.tsx and the pages
test/                  *.test.ts, run with node --test
vendor/                panel-frame-ui-0.2.5-9a38c04.tgz (already there)
```

Both tsconfig files use `"strict": true` and `"noEmit": true`. `tsconfig.json` needs
`"allowImportingTsExtensions": true` and `"module": "nodenext"`, because the server imports `.ts` files and
Node runs them as they are.

## Before you finish

Run these in the app folder, in this order, and make each one pass:

```
npm install
npm run build
npm run typecheck
npm test
PORT=3000 npm start
```

With the server running, `/` must redirect to `/ui/`, and `npm start` serves the built UI from
`dist/web/` there. Stop the server when you are done: the judge starts its own.
