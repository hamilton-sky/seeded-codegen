import { test } from "node:test";
import { strict as assert } from "node:assert";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, posix } from "node:path";
import { buildApiModel, type ApiModel } from "../../http/generate";
import { validateHouseSpec, type ApiSpec } from "../../http/spec";
import { businessFeatures } from "../../http/business";
import { renderBackend } from "../render";
import { renderWeb } from "../../web/render";
import { PYTHON_FEATURES, renderPythonBackend, runtimeFiles } from "./render";

const repo = join(__dirname, "..", "..", "..");
const runtimeDir = join(repo, "python-runtime");

function load(path: string): ApiModel {
  const spec = JSON.parse(readFileSync(join(repo, path), "utf8")) as ApiSpec;
  assert.deepEqual(validateHouseSpec(spec), [], `${path} is valid`);
  return buildApiModel(spec);
}

function file(files: Map<string, string>, path: string): string {
  const text = files.get(path);
  assert.ok(text !== undefined, `${path} is rendered`);
  return text;
}

const SPECS = ["src/fixtures/python-kitchen.spec.json", "examples/http/todos.spec.json", "examples/http/blog.spec.json"];

for (const path of SPECS) {
  test(`${path}: the file set of the Python app`, () => {
    const files = renderPythonBackend(load(path));
    for (const p of [
      "package.json", "pyproject.toml", "requirements.txt", "alembic.ini", "migrations/env.py", "migrations/script.py.mako",
      "server/__init__.py", "server/app.py", "server/models/__init__.py", "server/tables/__init__.py", "server/routers/__init__.py",
      "server/main.py", "server/db.py", "server/http.py", "server/listing.py", "tests/test_app.py",
    ]) file(files, p);
    for (const p of files.keys()) {
      assert.ok(!p.startsWith(".venv/") && !p.startsWith("migrations/versions/") && !p.includes("__pycache__") && !p.endsWith(".pyc"), `${p} is not tool output`);
      assert.ok(!p.startsWith("/") && !p.includes(".."), p);
      assert.ok(!p.endsWith(".ts") && p !== "drizzle.config.ts", `${p} is not a TypeScript file`);
    }
  });
}

test("one model, table and router module per resource, named in snake case", () => {
  const files = renderPythonBackend(load("src/fixtures/python-kitchen.spec.json"));
  for (const m of ["team", "player", "head_coach", "class_"]) {
    for (const dir of ["models", "tables", "routers"]) file(files, `server/${dir}/${m}.py`);
  }
});

test("package.json has only start, which runs the app's .venv", () => {
  const pkg = JSON.parse(file(renderPythonBackend(load("examples/http/todos.spec.json")), "package.json")) as Record<string, unknown>;
  assert.deepEqual(pkg.scripts, { start: ".venv/bin/python -m server.main" });
  assert.equal(pkg.private, true);
});

test("requirements.txt pins every package with == only, the spec's pins among them", () => {
  const req = file(renderPythonBackend(load("examples/http/todos.spec.json")), "requirements.txt");
  const pins = req.split("\n").filter(Boolean);
  for (const p of pins) assert.match(p, /^[A-Za-z0-9._-]+==[0-9][^=<>~!,;\s]*$/, p);
  for (const p of ["fastapi==0.165.0", "pydantic==2.14.4", "sqlalchemy==2.1.9", "alembic==1.20.1", "uvicorn==0.55.0", "ruff==0.17.6", "mypy==2.4.1", "pytest==9.2.0", "httpx2==2.17.0"]) {
    assert.ok(pins.includes(p), p);
  }
});

test("pyproject.toml configures ruff, strict mypy and pytest, and both tools skip migrations/versions/", () => {
  const toml = file(renderPythonBackend(load("examples/http/todos.spec.json")), "pyproject.toml");
  assert.match(toml, /^\[tool\.ruff\]$/m);
  assert.match(toml, /^extend-exclude = \["migrations\/versions"\]$/m);
  assert.match(toml, /^\[tool\.mypy\]\nstrict = true$/m);
  assert.match(toml, /^exclude = \["\^migrations\/versions\/"\]$/m);
  assert.match(toml, /^\[tool\.pytest\.ini_options\]$/m);
});

test("Alembic: batch mode, the shared-connection recipe, SQLITE_PATH from the environment, every table imported", () => {
  const files = renderPythonBackend(load("src/fixtures/python-kitchen.spec.json"));
  const env = file(files, "migrations/env.py");
  assert.ok(env.includes("render_as_batch=True"));
  assert.ok(env.includes(`context.config.attributes.get("connection")`));
  assert.ok(env.includes(`os.environ.get("SQLITE_PATH")`));
  assert.ok(env.includes("TABLES = [class__table.classes, head_coach_table.head_coaches, player_table.players, team_table.teams]"));
  assert.match(file(files, "alembic.ini"), /^script_location = %\(here\)s\/migrations$/m);
  assert.ok(file(files, "migrations/script.py.mako").includes("${upgrades if upgrades else \"pass\"}"));
});

test("Alembic's autogenerate writes migrations through server/schema.py: each table as its exact DDL, a changed table rebuilt", () => {
  const env = file(renderPythonBackend(load("src/fixtures/python-computed.spec.json")), "migrations/env.py");
  assert.ok(env.includes("from server import schema\n"), env);
  assert.ok(env.includes("process_revision_directives=schema.directives(metadata, schema.Hints(hints.RENAMES, hints.TABLE_RENAMES, hints.BACKFILLS))"), env);
  assert.ok(env.includes("from migrations import hints\n"), env);
});

test("the runtime is copied from python-runtime/ as is", () => {
  const files = renderPythonBackend(load("examples/http/todos.spec.json"));
  const names = readdirSync(join(runtimeDir, "server")).filter((n) => n.endsWith(".py")).sort();
  assert.deepEqual(names, ["db.py", "http.py", "listing.py", "main.py", "schema.py"]);
  for (const n of names) assert.equal(file(files, `server/${n}`), readFileSync(join(runtimeDir, "server", n), "utf8"), n);
});

test("the runtime's own tests (python-runtime/tests/) are not copied: the app's only test file is tests/test_app.py", () => {
  const files = renderPythonBackend(load("examples/http/todos.spec.json"));
  assert.ok(readdirSync(join(runtimeDir, "tests")).includes("test_runtime.py"));
  assert.deepEqual([...files.keys()].filter((p) => p.startsWith("tests/")), ["tests/test_app.py"]);
});

test("the main module checks PORT with the TypeScript app's message", () => {
  const main = file(renderPythonBackend(load("examples/http/todos.spec.json")), "server/main.py");
  assert.ok(main.includes(`PORT must be a whole number from 0 to 65535; got "{raw}"`));
  assert.ok(main.includes(`os.environ.get("SQLITE_PATH")`));
});

test("rendering is deterministic", () => {
  const m = load("src/fixtures/python-kitchen.spec.json");
  assert.deepEqual([...renderPythonBackend(m)], [...renderPythonBackend(m)]);
});

test("server/hooks.py is python-runtime/optional/hooks.py as is, only when some resource declares hooks, actions or effects", () => {
  const hooks = readFileSync(join(runtimeDir, "optional", "hooks.py"), "utf8");
  for (const path of ["src/fixtures/hooks.spec.json", "targets/booking/spec.json", "targets/orders/spec.json", "targets/inventory/spec.json", "src/fixtures/python-rules.spec.json"]) {
    assert.equal(file(renderPythonBackend(load(path)), "server/hooks.py"), hooks, path);
  }
  for (const path of [...SPECS, "targets/projects/spec.json"]) assert.ok(!renderPythonBackend(load(path)).has("server/hooks.py"), `${path} declares no hooks, actions or effects`);
  assert.ok(![...renderPythonBackend(load("src/fixtures/hooks.spec.json")).keys()].some((p) => p.startsWith("optional/")), "nothing else of optional/ is copied");
});

test("the custom files are not part of the render: they are stubs, written once by build", () => {
  const files = renderPythonBackend(load("src/fixtures/hooks.spec.json"));
  assert.ok(![...files.keys()].some((p) => p.endsWith("_custom.py")));
});

test("a resource whose module would end in _custom is refused: that suffix marks the person's own files", () => {
  const spec = { resources: [{ name: "PriceCustom", path: "price-customs", fields: [{ name: "n", type: "integer" }], refs: [], operations: ["create"], filters: [], counters: [] }] } as unknown as ApiSpec;
  assert.throws(() => renderPythonBackend(buildApiModel(spec)), /PriceCustom.*_custom/);
});

// ── Business rules: what the Python backend renders, and the refusal of the rest ─────────────────────────

test("the Python backend renders every business rule; the fixtures use each", () => {
  assert.deepEqual([...PYTHON_FEATURES].sort(), ["aggregates", "archive", "audit", "auth", "capacity", "computed", "jobs", "monotonic", "noOverlap", "number", "owner", "permissions", "readOnly", "stateMachine", "uniqueRules", "userFields", "webhooks", "whileParent", "workspaces"]);
  const spec = JSON.parse(readFileSync(join(repo, "src/fixtures/python-rules.spec.json"), "utf8")) as ApiSpec;
  // The rules between rows (Phase 2) are used by the studio example: the two fixtures together use every feature.
  const studio = JSON.parse(readFileSync(join(repo, "examples/business/studio.spec.json"), "utf8")) as ApiSpec;
  const helpdesk = JSON.parse(readFileSync(join(repo, "examples/business/helpdesk.spec.json"), "utf8")) as ApiSpec;
  const tasks = JSON.parse(readFileSync(join(repo, "examples/business/tasks.spec.json"), "utf8")) as ApiSpec;
  // Workspaces and the audit log are used by the workspaces targets.
  const spaces = JSON.parse(readFileSync(join(repo, "targets/workspaces/spec.json"), "utf8")) as ApiSpec;
  assert.deepEqual([...new Set([...businessFeatures(spec), ...businessFeatures(studio), ...businessFeatures(helpdesk), ...businessFeatures(tasks), ...businessFeatures(spaces)])].sort(), [...PYTHON_FEATURES].sort());
  assert.deepEqual(businessFeatures(spec), ["aggregates", "computed", "readOnly", "stateMachine", "whileParent"]);
  const files = renderPythonBackend(load("src/fixtures/python-rules.spec.json"));
  for (const p of ["server/routers/board.py", "server/routers/card.py", "server/models/board.py", "server/tables/card.py"]) file(files, p);
  for (const p of ["server/auth.py", "server/jobs.py", "server/events.py", "server/scheduler.py", "server/webhooks.py", "server/tables/webhook_outbox.py"]) assert.ok(!files.has(p), `${p} only when the spec uses it`);
  assert.deepEqual(businessFeatures(helpdesk), ["aggregates", "auth", "computed", "jobs", "owner", "permissions", "readOnly", "stateMachine", "webhooks", "whileParent"]);
  const desk = renderPythonBackend(load("examples/business/helpdesk.spec.json"));
  for (const p of ["server/auth.py", "server/jobs.py", "server/events.py", "server/scheduler.py", "server/webhooks.py", "server/tables/webhook_outbox.py"]) file(desk, p);
  assert.match(file(desk, "server/main.py"), /start_jobs\(db, JOBS\)/, "main.py starts the jobs");
});

test("webhooks and jobs: an app without them is what it was; one with them gets the outbox, the scheduler and the jobs", () => {
  const todos = JSON.parse(readFileSync(join(repo, "examples/http/todos.spec.json"), "utf8")) as ApiSpec;
  const hooked = { ...todos, webhooks: [{ name: "out", urlEnv: "OUT_URL", events: ["Todo.created"] }] } as ApiSpec;
  assert.deepEqual(validateHouseSpec(hooked), []);
  const files = renderPythonBackend(buildApiModel(hooked));
  assert.match(file(files, "server/routers/todo.py"), /enqueue\(conn, "Todo.created", "Todo", answer\(row\)\)/);
  assert.match(file(files, "server/jobs.py"), /Job\("deliver-webhooks"/);
  assert.match(file(files, "migrations/env.py"), /webhook_outbox_table\.outbox/);
  assert.ok(!file(renderPythonBackend(buildApiModel(todos)), "server/main.py").includes("start_jobs"));
  const none = { ...todos, jobs: [], webhooks: [] } as ApiSpec;
  assert.ok(renderPythonBackend(buildApiModel(none)).has("server/app.py"), "empty jobs and webhooks use nothing");
});

test("tool caches left in python-runtime/ are not copied into an app", () => {
  const d = mkdtempSync(join(tmpdir(), "runtime-"));
  try {
    for (const dir of ["server", "server/__pycache__", ".mypy_cache/3.13", ".ruff_cache", ".pytest_cache", ".venv/bin"]) mkdirSync(join(d, dir), { recursive: true });
    for (const f of ["server/http.py", "server/__pycache__/http.cpython-313.pyc", "server/old.pyc", ".mypy_cache/3.13/cache.db", ".ruff_cache/CACHEDIR.TAG", ".pytest_cache/README.md", ".venv/bin/python", "pyproject.toml"]) writeFileSync(join(d, f), "x");
    assert.deepEqual(runtimeFiles(d), ["pyproject.toml", "server/http.py"]);
  } finally {
    rmSync(d, { recursive: true, force: true });
  }
});

// ── --ui: the TypeScript --ui app's UI files, byte for byte, and the Express-only files left out ──────────

/** The TypeScript --ui app, as build.ts renders it: renderBackend, then renderWeb with the spec's checks and ui. */
function renderTsUi(spec: ApiSpec, ui: string): Map<string, string> {
  const model = buildApiModel(spec);
  const files = renderBackend(model);
  for (const [p, t] of renderWeb(model, ui, spec.checks, spec.ui)) files.set(p, t);
  return files;
}

/** The Python --ui app, with the spec's checks and ui as build.ts passes them. */
function renderPyUi(spec: ApiSpec, ui: string): Map<string, string> {
  return renderPythonBackend(buildApiModel(spec), { ui, checks: spec.checks, uiOptions: spec.ui });
}

const UI_TOP_FILES = [
  "ui-pages.json", "vite.config.ts", "tsconfig.web.json", "test/ui-components.test.ts", "test/web-api.test.ts", "test/web-cache.test.ts",
  "test/web-form.test.ts", "test/web-router.test.ts", "test/web-store.test.ts",
];

/**
 * The UI files of a TypeScript --ui app (spec.md § Story 6): everything under src/web/ and stepper-site/, the listed
 * top files, and the src/shared/ and src/db/ files the pages import, followed through their own relative imports.
 */
function tsUiFiles(ts: Map<string, string>): Map<string, string> {
  const pick = new Map<string, string>();
  for (const [p, t] of ts) if (p.startsWith("src/web/") || p.startsWith("stepper-site/")) pick.set(p, t);
  for (const p of UI_TOP_FILES) pick.set(p, file(ts, p));
  const queue = [...pick.keys()].filter((p) => p.startsWith("src/web/"));
  const seen = new Set(queue);
  while (queue.length) {
    const p = queue.shift()!;
    for (const m of (ts.get(p) ?? "").matchAll(/^\s*import\s[^'"]*?["'](\.{1,2}\/[^"']+)["']/gm)) {
      const target = posix.normalize(posix.join(posix.dirname(p), m[1]!));
      if (!/^src\/(shared|db)\//.test(target) || seen.has(target)) continue;
      seen.add(target);
      queue.push(target);
      pick.set(target, file(ts, target));
    }
  }
  return pick;
}

const UI_SPECS: [string, string][] = [
  ["examples/http/blog.spec.json", "blog"],
  ["examples/http/books.spec.json", "books"],
  ["examples/http/contacts.spec.json", "contacts"],
  ["examples/http/inventory.spec.json", "inventory"],
  ["examples/http/todos.spec.json", "todo"],
  ["targets/inventory/spec.json", "inventory"], // ui.kit shadcn
  ["targets/orders/spec.json", "orders"], // ui.kit mui
];

test("the kits: the --ui specs cover panel-frame-ui (no ui), shadcn and mui", () => {
  const kits = UI_SPECS.map(([path]) => (JSON.parse(readFileSync(join(repo, path), "utf8")) as ApiSpec).ui?.kit ?? "panel-frame-ui");
  assert.deepEqual([...new Set(kits)].sort(), ["mui", "panel-frame-ui", "shadcn"]);
});

for (const [path, ui] of UI_SPECS) {
  test(`${path} --ui ${ui}: every UI file of the TypeScript --ui app is byte-equal in the Python --ui app`, () => {
    const spec = JSON.parse(readFileSync(join(repo, path), "utf8")) as ApiSpec;
    const want = tsUiFiles(renderTsUi(spec, ui));
    assert.ok([...want.keys()].some((p) => p.startsWith("src/shared/")) && [...want.keys()].some((p) => p.startsWith("src/db/")), "the pages import src/shared and src/db files");
    assert.ok(want.has("src/db/columns.ts"), "the drizzle schemas import src/db/columns.ts");
    const py = renderPyUi(spec, ui);
    for (const [p, text] of want) assert.equal(py.get(p), text, `${p} is byte-equal to the TypeScript --ui app's`);
    for (const p of py.keys()) {
      if (p.startsWith("src/web/") || p.startsWith("stepper-site/")) assert.ok(want.has(p), `${p} is not in the TypeScript --ui app`);
    }
    for (const p of ["test/app.test.ts", "test/web-serve.test.ts", "tsconfig.json", "drizzle.config.ts", "src/db/schema.ts", "src/db/client.ts"]) {
      assert.ok(!py.has(p), `${p} belongs to the Express app`);
    }
    assert.deepEqual([...py.keys()].filter((p) => p.startsWith("src/server/")), [], "nothing of the Express server");
    for (const p of ["tests/test_app.py", "tests/test_web.py", "server/web.py", "server/app.py"]) file(py, p);
  });
}

const EXPRESS_ONLY = ["express", "@electric-sql/pglite", "drizzle-kit", "@types/express"];
const without = (deps: Record<string, string>): Record<string, string> => Object.fromEntries(Object.entries(deps).filter(([name]) => !EXPRESS_ONLY.includes(name)));

for (const [path, ui] of [["examples/http/todos.spec.json", "todo"], ["targets/inventory/spec.json", "inventory"], ["targets/orders/spec.json", "orders"]] as const) {
  test(`${path} --ui ${ui}: package.json's dependencies are the TypeScript --ui app's minus the Express-only ones; start runs Python, build runs vite`, () => {
    const spec = JSON.parse(readFileSync(join(repo, path), "utf8")) as ApiSpec;
    type Pkg = { scripts: Record<string, string>; dependencies: Record<string, string>; devDependencies: Record<string, string>; type?: string };
    const ts = JSON.parse(file(renderTsUi(spec, ui), "package.json")) as Pkg;
    const py = JSON.parse(file(renderPyUi(spec, ui), "package.json")) as Pkg;
    for (const name of EXPRESS_ONLY) assert.ok(name in ts.dependencies || name in ts.devDependencies, `fixture sanity: the TypeScript app has ${name}`);
    assert.deepEqual(py.dependencies, without(ts.dependencies));
    assert.deepEqual(py.devDependencies, without(ts.devDependencies));
    assert.deepEqual(py.scripts, { start: ".venv/bin/python -m server.main", build: "vite build" });
    assert.equal(py.type, ts.type, "the web tests and vite.config.ts are ES modules, as in the TypeScript app");
  });
}

test("without --ui the Python app has no UI file, no server/web.py and no tests/test_web.py", () => {
  for (const path of SPECS) {
    const files = renderPythonBackend(load(path));
    assert.ok(![...files.keys()].some((p) => p.startsWith("src/") || p.startsWith("stepper-site/") || p.startsWith("test/") || p.endsWith(".ts")), path);
    for (const p of ["server/web.py", "tests/test_web.py", "ui-pages.json"]) assert.ok(!files.has(p), `${path}: ${p}`);
    assert.deepEqual(renderPythonBackend(load(path), {}), files, `${path}: no options is no --ui`);
  }
});

test("server/web.py is python-runtime/optional/web.py as is, only with --ui; the --ui render is deterministic", () => {
  const m = load("examples/http/todos.spec.json");
  const files = renderPythonBackend(m, { ui: "todo" });
  assert.equal(file(files, "server/web.py"), readFileSync(join(runtimeDir, "optional", "web.py"), "utf8"));
  assert.ok(!files.has("server/hooks.py"), "the hooks runtime still only with hooks");
  assert.deepEqual([...files.keys()].filter((p) => p.startsWith("tests/")).sort(), ["tests/test_app.py", "tests/test_web.py"]);
  assert.deepEqual([...renderPythonBackend(m, { ui: "todo" })], [...files]);
  assert.match(file(files, "pyproject.toml"), /^extend-exclude = \["migrations\/versions", "stepper-site"\]$/m, "ruff leaves the stepper's code to the stepper");
  assert.match(file(renderPythonBackend(m), "pyproject.toml"), /^extend-exclude = \["migrations\/versions"\]$/m);
});
