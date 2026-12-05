# House stack (Python backend)

Build the app this way. It is the stack every Python app in this trial uses, and the app is judged against it.
The requests tell you what the app must do. This brief tells you what it is built with and how it is laid
out. `UI-CONTRACT.md` tells you what the UI's pages must carry.

The server is Python. The UI is the same React app every app in this trial has, built with Vite, so the app
folder holds both a Python project and a `package.json`.

## How the app is judged

The judge works in your app folder. It changes nothing in it but the two install folders.

1. `npm install`, only when `node_modules/` is missing.
2. `python3.13 -m venv .venv` and `.venv/bin/python -m pip install -r requirements.txt`, only when
   `.venv/` is missing.
3. `npm run build`, once. This must build the UI.
4. `npm start`, with `PORT` set. It must serve the built UI that `npm run build` just produced.
   No other build step runs, so a UI that is built only by some other command, or only in the
   browser, or only in development mode, is a UI the judge never sees.
5. HTTP tests against the API, browser tests against the UI (see `UI-CONTRACT.md`), and screenshots of
   every page in a light and a dark theme.
6. `.venv/bin/python -m mypy` (strict, configured in `pyproject.toml`) and, when `tsconfig.web.json` is
   there, `npx tsc -p tsconfig.web.json` for the UI; then `.venv/bin/python -m pytest -q`. Each must
   pass with no edits.
7. A check that the app uses the packages below.

## Runtime

- Python 3.13 (`python3.13`), in a virtual environment at `.venv/` in the app folder. Node 22 builds the UI.
- One server process, started by `npm start`, which runs `.venv/bin/python -m server.main`. It listens on
  `PORT` (3000 when unset) and answers:
  - the API at the root, one collection per resource at `/<path>` (for example `GET /<path>`,
    `POST /<path>`, `GET /<path>/<id>`);
  - the UI under `/ui/` (the built files, and `index.html` for every client route such as `/ui/<path>/new`);
  - `/`, which redirects to `/ui/`.

## Backend

- **FastAPI**, one router per resource, included at `/<path>`, served by **uvicorn**.
- **Pydantic** 2 checks every request body. An invalid body is a `400` with `{"error": "<message>"}` (not
  FastAPI's default 422 with `detail`). Every other error is JSON of the same shape too: `404` for an unknown
  id or route, `409` for a conflict.
- **SQLAlchemy** 2 on an embedded **SQLite** database. There is no database server. When the server starts it
  opens SQLite (in memory, or in the file `SQLITE_PATH` names) and brings it to the latest schema with the
  **Alembic** migrations in `migrations/`.
- JSON field names are camel case (`dueDate`), whatever the Python attribute names are.
- Ids are text (a random UUID), so an unknown id such as `nope` is a `404`, not a database error.

## UI

- **React 19** built with **Vite**. Vite's `root` is `src/web`, its `base` is `/ui/`, and it builds to
  `dist/web/`.
- The server serves `dist/web/` under `/ui/`: the files as they are, and `index.html` for any other path
  under `/ui/` that has no file extension.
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

## requirements.txt

Start from this file. Keep every package at exactly this version. You may add packages, but do not swap these
out.

```
fastapi==0.165.0
starlette==1.10.0
pydantic==2.14.4
sqlalchemy==2.1.9
alembic==1.20.1
uvicorn==0.55.0
ruff==0.17.6
mypy==2.4.1
pytest==9.2.0
httpx2==2.17.0
```

## package.json

Start from this file. Keep every dependency at exactly this version and every script exactly as written.
You may add packages, but do not swap these out.

```json
{
  "name": "app",
  "private": true,
  "type": "module",
  "scripts": {
    "start": ".venv/bin/python -m server.main",
    "build": "vite build"
  },
  "dependencies": {
    "@tanstack/react-query": "5.108.4",
    "lucide-react": "1.87.0",
    "panel-frame-ui": "file:vendor/panel-frame-ui-0.2.5-9a38c04.tgz",
    "react": "19.3.1",
    "react-dom": "19.3.1",
    "zustand": "5.1.0"
  },
  "devDependencies": {
    "@types/node": "24.19.4",
    "@types/react": "19.3.3",
    "@types/react-dom": "19.3.0",
    "@vitejs/plugin-react": "6.3.0",
    "typescript": "5.9.3",
    "vite": "8.4.0"
  }
}
```

## pyproject.toml

At least these settings, so `mypy` and `pytest` run with no arguments:

```toml
[tool.mypy]
strict = true
python_version = "3.13"
files = ["server", "tests"]
explicit_package_bases = true
mypy_path = "."

[tool.pytest.ini_options]
testpaths = ["tests"]
pythonpath = ["."]
```

## Layout

```
package.json
requirements.txt
pyproject.toml         mypy (strict) and pytest settings
alembic.ini
migrations/            env.py and versions/: the Alembic migrations
server/main.py         reads PORT, opens the database, applies the migrations, starts uvicorn
server/app.py          the FastAPI app: / redirect, one router per resource, /ui, JSON 400/404/409 errors
server/                the routers, the Pydantic models, the SQLAlchemy tables, and the code that serves dist/web/
tests/                 test_*.py, run with pytest (FastAPI's TestClient)
tsconfig.web.json      the UI: src/web, with "jsx": "react-jsx", "strict": true, "noEmit": true
vite.config.ts         root src/web, base /ui/, build.outDir ../../dist/web
src/web/               index.html, main.tsx and the pages
vendor/                panel-frame-ui-0.2.5-9a38c04.tgz (already there)
```

## Before you finish

Run these in the app folder, in this order, and make each one pass:

```
npm install
python3.13 -m venv .venv
.venv/bin/python -m pip install -r requirements.txt
npm run build
.venv/bin/python -m mypy
.venv/bin/python -m pytest -q
PORT=3000 npm start
```

With the server running, `/` must redirect to `/ui/`, and `npm start` serves the built UI from
`dist/web/` there. Stop the server when you are done: the judge starts its own.
