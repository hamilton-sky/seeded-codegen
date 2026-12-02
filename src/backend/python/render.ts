// renderPythonBackend(model, { ui, checks, uiOptions }): every file of a generated Python app (FastAPI + Pydantic v2 +
// SQLAlchemy 2 + Alembic on Python 3.13), except the tool output: .venv/ and migrations/versions/ (written by the
// gate's Alembic autogenerate), and the kit tarball (build.ts adds it, for both backends). Paths are relative to the
// app folder. The hand-written runtime, python-runtime/, is copied as is, as src/backend/render.ts copies
// backend-runtime/. With `ui`, the UI files are renderWeb's, as the TypeScript --ui app has them, minus the Express
// ones, plus the zod and drizzle files the pages import their schemas and row types from.
import { readdirSync, readFileSync } from "node:fs";
import { join, relative, sep } from "node:path";
import type { ApiModel } from "../../model/api-model";
import { type SpecFeature, specFeatures } from "../../model/features";
import type { Check } from "../../http/spec";
import { repoAsset } from "../../shared/assets";
import { PY_BACKEND_HASH_HEADER } from "../../shared/headers";
import type { UiOptions } from "../../web/kits";
import { renderWeb } from "../../web/render";
import { kebab } from "../names";
import { declaresCustom } from "../render-custom";
import { capabilityErrors } from "../target";
import { TYPESCRIPT_TARGET } from "../typescript-target";
import { renderDrizzle } from "../render-drizzle";
import { renderZod } from "../render-zod";
import { moduleName, tableVar } from "./names";
import { renderApp, renderRouter } from "./render-fastapi";
import { HEADER, renderPydantic } from "./render-pydantic";
import { renderPytest, renderPytestWeb } from "./render-pytest";
import { checkPythonNames, renderSqlAlchemy, renderTablesIndex } from "./render-sqlalchemy";

/**
 * The business rules (src/http/business.ts businessFeatures) the Python backend renders. A spec that uses any other is
 * refused before anything is rendered (the pipeline's validate, through capabilityErrors; renderPythonBackend throws
 * the same message for a caller that skips it), never rendered with that part silently left out.
 */
export const PYTHON_FEATURES: ReadonlySet<string> = new Set(["aggregates", "computed", "readOnly", "stateMachine", "whileParent"]);

/**
 * What the Python backend declares to the capability check: its --backend id, its name, and every spec feature it
 * renders (the business rules above, hooks, actions and the UI). python/target.ts is this plus the rest of the target;
 * it is declared here because renderPythonBackend runs the same check.
 */
export const PYTHON_CAPABILITIES: { id: string; label: string; supports: ReadonlySet<SpecFeature> } = {
  id: "python",
  label: "Python",
  supports: new Set<SpecFeature>([...(PYTHON_FEATURES as ReadonlySet<SpecFeature>), "hooks", "actions", "ui"]),
};

/** The spec features a model uses that the Python backend does not render, sorted. */
export function unsupportedFeatures(model: ApiModel): string[] {
  return specFeatures(model).filter((f) => !PYTHON_CAPABILITIES.supports.has(f));
}

/** The hand-written runtime, copied as is: python-runtime/ beside dist/ and src/. */
const RUNTIME_DIR = repoAsset("python-runtime");

/** The TypeScript backend's runtime: its columns.ts is the UI's src/db/columns.ts, which the drizzle schemas import. */
const BACKEND_RUNTIME_DIR = repoAsset("backend-runtime");

/** The pins (spec.md § Decisions), == only; installed by the gate into the app's .venv. */
export const PINS = [
  "fastapi==0.165.0",
  "starlette==1.10.0",
  "pydantic==2.14.4",
  "sqlalchemy==2.1.9",
  "alembic==1.20.1",
  "uvicorn==0.55.0",
  "ruff==0.17.6",
  "mypy==2.4.1",
  "pytest==9.2.0",
  "httpx2==2.17.0",
];

/** `npm start` runs the app with its own .venv: how every harness in this repo starts an app. */
export const PACKAGE = {
  name: "generated-backend",
  private: true,
  scripts: { start: ".venv/bin/python -m server.main" },
};

const PYPROJECT = `${PY_BACKEND_HASH_HEADER}
# The settings of the app's gate: ruff, mypy (strict) and pytest. migrations/versions/ is Alembic's output: skipped.

[tool.ruff]
line-length = 120
target-version = "py313"
extend-exclude = ["migrations/versions"]

[tool.mypy]
strict = true
python_version = "3.13"
files = ["server", "tests", "migrations/env.py"]
exclude = ["^migrations/versions/"]
explicit_package_bases = true
mypy_path = "."

[tool.pytest.ini_options]
testpaths = ["tests"]
pythonpath = ["."]
addopts = "-p no:cacheprovider"
`;

const ALEMBIC_INI = `${PY_BACKEND_HASH_HEADER}
# Alembic's settings. migrations/env.py reads the database from SQLITE_PATH (unset: in memory); the app applies every
# revision itself at start (server/db.py).

[alembic]
script_location = %(here)s/migrations
prepend_sys_path = %(here)s
path_separator = os

[loggers]
keys = root,sqlalchemy,alembic

[handlers]
keys = console

[formatters]
keys = generic

[logger_root]
level = WARNING
handlers = console
qualname =

[logger_sqlalchemy]
level = WARNING
handlers =
qualname = sqlalchemy.engine

[logger_alembic]
level = INFO
handlers =
qualname = alembic

[handler_console]
class = StreamHandler
args = (sys.stderr,)
level = NOTSET
formatter = generic

[formatter_generic]
format = %(levelname)-5.5s [%(name)s] %(message)s
`;

const SCRIPT_MAKO = `"""\${message}

Revision ID: \${up_revision}
Revises: \${down_revision | comma,n}
Create Date: \${create_date}

"""
from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
\${imports if imports else ""}

# revision identifiers, used by Alembic.
revision: str = \${repr(up_revision)}
down_revision: str | Sequence[str] | None = \${repr(down_revision)}
branch_labels: str | Sequence[str] | None = \${repr(branch_labels)}
depends_on: str | Sequence[str] | None = \${repr(depends_on)}


def upgrade() -> None:
    """Upgrade schema."""
    \${upgrades if upgrades else "pass"}


def downgrade() -> None:
    """Downgrade schema."""
    \${downgrades if downgrades else "pass"}
`;

/** migrations/env.py: the app's connection when the app migrates itself, else the database at SQLITE_PATH. */
function renderEnv(model: ApiModel): string {
  const modules = [...model.resources].sort((a, b) => (moduleName(a) < moduleName(b) ? -1 : 1));
  return `${[
    HEADER,
    ``,
    `Alembic's environment. When the app migrates itself at start (server/db.py), the connection it passes is used; from`,
    `the command line (the gate: upgrade, check, revision --autogenerate) the database is SQLITE_PATH, in memory when unset.`,
    `Autogenerate writes each table as its exact DDL and rebuilds a table whose stored DDL changed (server/schema.py); the`,
    `MetaData's naming convention names every constraint.`,
    `"""`,
    ``,
    `import os`,
    `from logging.config import fileConfig`,
    ``,
    `from alembic import context`,
    `from sqlalchemy import Connection`,
    ``,
    `from server import schema`,
    `from server.db import database_url, make_engine, migration_connection`,
    ...[...modules.map((r) => [moduleName(r), `from server.tables import ${moduleName(r)} as ${moduleName(r)}_table`]), ["metadata", "from server.tables import metadata"]]
      .sort(([a], [b]) => (a! < b! ? -1 : 1))
      .map(([, line]) => line!),
    ``,
    `#: Every table, so the MetaData holds them all when Alembic compares it with the database.`,
    `TABLES = [${modules.map((r) => `${moduleName(r)}_table.${tableVar(r)}`).join(", ")}]`,
    ``,
    ``,
    `def run(connection: Connection) -> None:`,
    `    """Runs the migrations (or the comparison) on \`connection\`."""`,
    `    context.configure(`,
    `        connection=connection,`,
    `        target_metadata=metadata,`,
    `        render_as_batch=True,`,
    `        process_revision_directives=schema.directives(metadata),`,
    `    )`,
    `    with context.begin_transaction():`,
    `        context.run_migrations()`,
    ``,
    ``,
    `def main() -> None:`,
    `    """The app's own connection, or SQLITE_PATH's database from the command line."""`,
    `    given = context.config.attributes.get("connection")`,
    `    if isinstance(given, Connection):`,
    `        run(given)`,
    `        return`,
    `    if context.config.config_file_name is not None:`,
    `        fileConfig(context.config.config_file_name)`,
    `    path = os.environ.get("SQLITE_PATH") or None`,
    `    if context.is_offline_mode():`,
    `        context.configure(url=database_url(path), target_metadata=metadata, literal_binds=True, render_as_batch=True)`,
    `        with context.begin_transaction():`,
    `            context.run_migrations()`,
    `        return`,
    `    engine = make_engine(path)`,
    `    try:`,
    `        with migration_connection(engine) as connection:`,
    `            run(connection)`,
    `    finally:`,
    `        engine.dispose()`,
    ``,
    ``,
    `main()`,
  ].join("\n")}\n`;
}

/** A generated package's __init__.py: only its docstring. */
const packageInit = (what: string): string => `${HEADER}\n\n${what}\n"""\n`;

/** Tool output left in python-runtime/ by running a tool there; copying it would hand every app a stale cache. */
const TOOL_OUTPUT = new Set(["__pycache__", ".mypy_cache", ".ruff_cache", ".pytest_cache", ".venv"]);

/** Every file under dir, as `/`-separated paths relative to it, in sorted order; bytecode and tool caches are not copied. */
export function runtimeFiles(dir: string): string[] {
  const out: string[] = [];
  const walk = (d: string): void => {
    for (const entry of readdirSync(d, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : 1))) {
      if (TOOL_OUTPUT.has(entry.name) || entry.name.endsWith(".pyc")) continue;
      const full = join(d, entry.name);
      if (entry.isDirectory()) walk(full);
      else out.push(relative(dir, full).split(sep).join("/"));
    }
  };
  walk(dir);
  return out;
}

const json = (value: unknown): string => `${JSON.stringify(value, null, 2)}\n`;

/** The packages only the Express server uses: a Python --ui app's package.json leaves them out. */
const EXPRESS_PACKAGES: ReadonlySet<string> = new Set(["express", "@electric-sql/pglite", "drizzle-kit", "@types/express"]);

/** renderWeb's files that are the Express server's or test it: a Python --ui app has its own (server/, tests/). */
const isExpressFile = (path: string): boolean =>
  path.startsWith("src/server/") || ["tsconfig.json", "test/app.test.ts", "test/web-serve.test.ts"].includes(path);

type WebPackage = { type?: string; scripts: Record<string, string>; dependencies: Record<string, string>; devDependencies: Record<string, string> };

/**
 * package.json for a Python --ui app: the Python `start`, the web build, and the UI's dependencies, which are the ones
 * renderWeb's package.json gives the TypeScript --ui app (the kit's packages, React, TanStack Query, Zustand, zod and
 * drizzle-orm for the pages' types) minus the Express-only packages.
 */
function packageUi(webPackage: string): object {
  const web = JSON.parse(webPackage) as WebPackage;
  const build = web.scripts.build;
  if (build === undefined) throw new Error("renderWeb's package.json has no build script");
  const keep = (deps: Record<string, string>): Record<string, string> => Object.fromEntries(Object.entries(deps).filter(([name]) => !EXPRESS_PACKAGES.has(name)));
  return {
    name: PACKAGE.name,
    private: PACKAGE.private,
    type: web.type,
    scripts: { ...PACKAGE.scripts, build },
    dependencies: keep(web.dependencies),
    devDependencies: keep(web.devDependencies),
  };
}

/** What renderPythonBackend takes besides the model: the --ui name, the spec's checks and its `ui` (kit, theme, motion). */
export type PythonRenderOptions = { ui?: string; checks?: Check[]; uiOptions?: Partial<UiOptions> };

export function renderPythonBackend(model: ApiModel, options: PythonRenderOptions = {}): Map<string, string> {
  const refused = capabilityErrors(model, PYTHON_CAPABILITIES, { ui: options.ui !== undefined }, [TYPESCRIPT_TARGET, PYTHON_CAPABILITIES]);
  if (refused.length) throw new Error(refused.join(" "));
  checkPythonNames(model);
  const { ui } = options;
  const web = ui === undefined ? undefined : renderWeb(model, ui, options.checks, options.uiOptions);
  const files = new Map<string, string>();
  files.set("package.json", web === undefined ? json(PACKAGE) : json(packageUi(web.get("package.json")!)));
  // stepper-site/ is the stepper's code, installed into a stepper checkout and checked there, as in the TypeScript app.
  files.set("pyproject.toml", web === undefined ? PYPROJECT : PYPROJECT.replace(`extend-exclude = ["migrations/versions"]`, `extend-exclude = ["migrations/versions", "stepper-site"]`));
  files.set("requirements.txt", `${PINS.join("\n")}\n`);
  files.set("alembic.ini", ALEMBIC_INI);
  files.set("migrations/env.py", renderEnv(model));
  files.set("migrations/script.py.mako", SCRIPT_MAKO);
  files.set("server/__init__.py", packageInit("The generated app: create_app() in server/app.py, started by server/main.py."));
  files.set("server/models/__init__.py", packageInit("The Pydantic models: one module per resource."));
  files.set("server/tables/__init__.py", renderTablesIndex(model));
  files.set("server/routers/__init__.py", packageInit("The FastAPI routers: one module per resource."));
  for (const r of model.resources) {
    files.set(`server/models/${moduleName(r)}.py`, renderPydantic(r, model));
    files.set(`server/tables/${moduleName(r)}.py`, renderSqlAlchemy(r, model));
    files.set(`server/routers/${moduleName(r)}.py`, renderRouter(r, model));
  }
  files.set("server/app.py", renderApp(model, { ui: web !== undefined }));
  files.set("tests/test_app.py", renderPytest(model, { ui: web !== undefined }));
  for (const path of runtimeFiles(RUNTIME_DIR)) {
    if (path.startsWith("optional/")) continue; // copied only when something uses it (hooks and web, below)
    if (path.startsWith("tests/")) continue; // the runtime's own tests, run from python-runtime/; the app has tests/test_app.py
    if (files.has(path)) throw new Error(`python-runtime/${path} would overwrite the generated ${path}`);
    files.set(path, readFileSync(join(RUNTIME_DIR, path), "utf8"));
  }
  // The hooks runtime only when a router or a custom file uses it, so an app without hooks, actions or effects is what it
  // was before.
  const routers = [...files].filter(([path]) => path.startsWith("server/routers/")).map(([, text]) => text);
  if (model.resources.some(declaresCustom) || routers.some((t) => t.includes("from server.hooks import"))) {
    if (files.has("server/hooks.py")) throw new Error("python-runtime/optional/hooks.py would overwrite the generated server/hooks.py");
    files.set("server/hooks.py", readFileSync(join(RUNTIME_DIR, "optional", "hooks.py"), "utf8"));
  }
  if (web !== undefined) {
    const add = (path: string, text: string, from: string): void => {
      if (files.has(path)) throw new Error(`${from} would overwrite the generated ${path}`);
      files.set(path, text);
    };
    add("server/web.py", readFileSync(join(RUNTIME_DIR, "optional", "web.py"), "utf8"), "python-runtime/optional/web.py");
    add("tests/test_web.py", renderPytestWeb(), "the UI's serving tests");
    for (const [path, text] of web) if (path !== "package.json" && !isExpressFile(path)) add(path, text, `renderWeb's ${path}`);
    // The pages' schemas and row types, as the TypeScript app has them (spec.md § Decisions, "The UI keeps its TypeScript type sources").
    for (const r of model.resources) {
      add(`src/shared/${kebab(r.name)}.ts`, renderZod(r, model), "renderZod");
      add(`src/db/${kebab(r.name)}-schema.ts`, renderDrizzle(r, model), "renderDrizzle");
    }
    add("src/db/columns.ts", readFileSync(join(BACKEND_RUNTIME_DIR, "columns.ts"), "utf8"), "backend-runtime/columns.ts");
  }
  return files;
}
