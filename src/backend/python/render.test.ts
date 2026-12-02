import { test } from "node:test";
import { strict as assert } from "node:assert";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { buildApiModel, type ApiModel } from "../../http/generate";
import { validateHouseSpec, type ApiSpec } from "../../http/spec";
import { businessFeatures } from "../../http/business";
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
  assert.ok(env.includes("process_revision_directives=schema.directives(metadata)"), env);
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

test("the Python backend renders state machines, readOnly, computed fields, aggregates and whileParent; the rules fixture uses each", () => {
  assert.deepEqual([...PYTHON_FEATURES].sort(), ["aggregates", "computed", "readOnly", "stateMachine", "whileParent"]);
  const spec = JSON.parse(readFileSync(join(repo, "src/fixtures/python-rules.spec.json"), "utf8")) as ApiSpec;
  assert.deepEqual(businessFeatures(spec), [...PYTHON_FEATURES].sort());
  const files = renderPythonBackend(load("src/fixtures/python-rules.spec.json"));
  for (const p of ["server/routers/board.py", "server/routers/card.py", "server/models/board.py", "server/tables/card.py"]) file(files, p);
});

test("a spec using a business rule the Python backend does not render is refused, naming each and --backend typescript", () => {
  const helpdesk = load("examples/business/helpdesk.spec.json");
  assert.throws(
    () => renderPythonBackend(helpdesk),
    (e: Error) => {
      assert.match(e.message, /does not render auth, jobs, owner, permissions and webhooks\b/, e.message);
      assert.match(e.message, /--backend typescript/);
      assert.ok(!e.message.includes("\n"), "one line");
      return true;
    },
  );
  const todos = JSON.parse(readFileSync(join(repo, "examples/http/todos.spec.json"), "utf8")) as ApiSpec;
  const hooked = { ...todos, webhooks: [{ name: "out", urlEnv: "OUT_URL", events: ["Todo.created"] }] } as ApiSpec;
  assert.deepEqual(validateHouseSpec(hooked), []);
  assert.throws(() => renderPythonBackend(buildApiModel(hooked)), /does not render webhooks yet/, "one feature: named alone");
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
