// renderPythonBackend(model, { ui, checks, uiOptions }): every file of a generated Python app (FastAPI + Pydantic v2 +
// SQLAlchemy 2 + Alembic on Python 3.13), except the tool output: .venv/ and migrations/versions/ (written by the
// gate's Alembic autogenerate), and the kit tarball (build.ts adds it, for both backends). Paths are relative to the
// app folder. The hand-written runtime, python-runtime/, is copied as is, as src/backend/render.ts copies
// backend-runtime/. With `ui`, the UI files are renderUi's, as the TypeScript --ui app has them, and the Python web
// host's (web-host.ts) are composed over the app's: package.json, pyproject.toml, server/web.py, tests/test_web.py and
// the zod and drizzle files the pages import their schemas and row types from.
import { readdirSync, readFileSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { hasWorkspaces, type ApiModel } from "../../model/api-model";
import { type SpecFeature, specFeatures } from "../../model/features";
import { HINTS_PATH, renderHints } from "../../migrate/hints";
import type { MigrationPlan } from "../../migrate/types";
import { usesRuntimeKinds } from "../../model/field-kinds";
import type { Check } from "../../http/spec";
import { repoAsset } from "../../shared/assets";
import { PY_BACKEND_HASH_HEADER } from "../../shared/headers";
import type { UiOptions } from "../../http/ui-options";
import { uiPackages } from "../../web/packages";
import { renderUi } from "../../web/render";
import { declaresCustom } from "../render-custom";
import { capabilityErrors } from "../target";
import { TYPESCRIPT_TARGET } from "../typescript-target";
import { usesFiles } from "../../model/files";
import { moduleName, tableVar } from "./names";
import { renderApp, renderRouter } from "./render-fastapi";
import { HEADER, renderPydantic } from "./render-pydantic";
import { renderPyJobs, renderPyMain, renderPyWebhooks } from "./render-jobs";
import { renderPyLoginTests, renderPyTestEnv } from "./render-login-pytest";
import { renderPytest } from "./render-pytest";
import { renderPyAuditTests, renderPyScopeGuardTest, renderPyWorkspaceTests } from "./render-pytest-workspaces";
import { checkPythonNames, renderSqlAlchemy, renderTablesIndex } from "./render-sqlalchemy";
import { PYTHON_HOST_REPLACES, pythonWebHost } from "./web-host";

/**
 * The business rules (src/http/business.ts businessFeatures) the Python backend renders. A spec that uses any other is
 * refused before anything is rendered (the pipeline's validate, through capabilityErrors; renderPythonBackend throws
 * the same message for a caller that skips it), never rendered with that part silently left out.
 */
export const PYTHON_FEATURES: ReadonlySet<string> = new Set(["aggregates", "audit", "auth", "computed", "jobs", "owner", "permissions", "readOnly", "stateMachine", "webhooks", "whileParent", "uniqueRules", "noOverlap", "number", "archive", "capacity", "monotonic", "userFields", "workspaces"]);

/**
 * What the Python backend declares to the capability check: its --backend id, its name, and every spec feature it
 * renders (the business rules above, hooks, actions and the UI). python/target.ts is this plus the rest of the target;
 * it is declared here because renderPythonBackend runs the same check.
 */
export const PYTHON_CAPABILITIES: { id: string; label: string; supports: ReadonlySet<SpecFeature> } = {
  id: "python",
  label: "Python",
  supports: new Set<SpecFeature>([...(PYTHON_FEATURES as ReadonlySet<SpecFeature>), "hooks", "actions", "files", "csv", "ui"]),
};

/** The spec features a model uses that the Python backend does not render, sorted. */
export function unsupportedFeatures(model: ApiModel): string[] {
  return specFeatures(model).filter((f) => !PYTHON_CAPABILITIES.supports.has(f));
}

/** The hand-written runtime, copied as is: python-runtime/ beside dist/ and src/. */
const RUNTIME_DIR = repoAsset("python-runtime");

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
  // fastapi 0.165 pulls opentelemetry-api unpinned; 1.46.0 makes every request answer 500, so a fresh .venv must get 1.45.0.
  "opentelemetry-api==1.45.0",
];

/**
 * What `auth.providers` adds (the sign-in code of python-runtime/optional/login.py): Authlib (the Google OpenID Connect
 * client; 1.9.11 is the current release), argon2-cffi (Argon2id password hashes) and joserfc (the ID token's signature),
 * which Authlib itself builds on and login.py imports directly, so it is pinned too.
 */
export const LOGIN_PINS = ["authlib==1.9.11", "argon2-cffi==25.1.0", "joserfc==1.8.0"];

/** `npm start` runs the app with its own .venv: how every harness in this repo starts an app. */
export const PACKAGE = {
  name: "generated-backend",
  private: true,
  scripts: { start: ".venv/bin/python -m server.main" },
};

/** Authlib ships no type hints: what login.py takes from it is untyped to strict mypy, which is told so (only for an app that imports it). */
const MYPY_AUTHLIB = `
[[tool.mypy.overrides]]
module = ["authlib", "authlib.*"]
ignore_missing_imports = true
`;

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

# Tests are not the app: a test reads r.json() (typed Any) and returns pieces of it, and a model or a person writing a hook's
# test does not fail the gate for that. The server's own code stays strict.
[[tool.mypy.overrides]]
module = ["tests.*"]
warn_return_any = false
disallow_any_generics = false
disallow_untyped_defs = false
disallow_incomplete_defs = false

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
  const login = model.auth?.providers !== undefined;
  const webhooks = model.webhooks.length > 0;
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
    `from migrations import hints`,
    `from server import schema`,
    `from server.db import database_url, make_engine, migration_connection`,
    ...[
      ...modules.map((r) => [moduleName(r), `from server.tables import ${moduleName(r)} as ${moduleName(r)}_table`]),
      ...(login ? [["auth", "from server.tables import auth as auth_table"]] : []),
      ...(hasWorkspaces(model) ? [["workspaces", "from server.tables import workspaces as workspaces_table"]] : []),
      ...(model.audit ? [["audit", "from server.tables import audit as audit_table"]] : []),
      ...(webhooks ? [["webhook_outbox", "from server.tables import webhook_outbox as webhook_outbox_table"]] : []),
      // Names imported without `as` share one statement, sorted (ruff's isort).
      ["metadata", `from server.tables import metadata${model.resources.some((r) => r.number !== undefined) ? ", number_sequences" : ""}`],
    ]
      .sort(([a], [b]) => (a! < b! ? -1 : 1))
      .map(([, line]) => line!),
    ``,
    `#: Every table, so the MetaData holds them all when Alembic compares it with the database.`,
    `TABLES = [${[...modules.map((r) => `${moduleName(r)}_table.${tableVar(r)}`), ...(model.resources.some((r) => r.number !== undefined) ? ["number_sequences.number_sequences"] : []), ...(login ? ["auth_table.user", "auth_table.session", "auth_table.account", "auth_table.verification"] : []), ...(hasWorkspaces(model) ? ["workspaces_table.workspace", "workspaces_table.membership", "workspaces_table.active_workspace"] : []), ...(model.audit ? ["audit_table.audit_log"] : []), ...(webhooks ? ["webhook_outbox_table.outbox"] : [])].join(", ")}]`,
    ``,
    ``,
    `def run(connection: Connection) -> None:`,
    `    """Runs the migrations (or the comparison) on \`connection\`."""`,
    `    context.configure(`,
    `        connection=connection,`,
    `        target_metadata=metadata,`,
    `        render_as_batch=True,`,
    `        process_revision_directives=schema.directives(metadata, schema.Hints(hints.RENAMES, hints.TABLE_RENAMES, hints.BACKFILLS)),`,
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

/** The app's pyproject.toml: with real sign-in, Authlib's missing type hints are allowed for mypy. */
export const pyprojectFor = (model: ApiModel): string => (model.auth?.providers !== undefined ? `${PYPROJECT}${MYPY_AUTHLIB}` : PYPROJECT);

/** How the Python backend hosts a --ui app (web-host.ts), given this app's package.json and pyproject.toml. */
export const PYTHON_WEB_HOST = pythonWebHost({ package: PACKAGE, pyproject: pyprojectFor });

/** What renderPythonBackend takes besides the model: the --ui name, the spec's checks and its `ui` (kit, theme, motion). */
export type PythonRenderOptions = { ui?: string; checks?: Check[]; uiOptions?: Partial<UiOptions>; migration?: MigrationPlan };

export function renderPythonBackend(model: ApiModel, options: PythonRenderOptions = {}): Map<string, string> {
  const refused = capabilityErrors(model, PYTHON_CAPABILITIES, { ui: options.ui !== undefined }, [TYPESCRIPT_TARGET, PYTHON_CAPABILITIES]);
  if (refused.length) throw new Error(refused.join(" "));
  checkPythonNames(model);
  const { ui } = options;
  const web = ui === undefined ? undefined : renderUi(model, ui, options.checks, options.uiOptions);
  const files = new Map<string, string>();
  files.set("package.json", json(PACKAGE));
  files.set("pyproject.toml", pyprojectFor(model));
  files.set("requirements.txt", `${[...PINS, ...(model.auth?.providers !== undefined ? LOGIN_PINS : [])].join("\n")}\n`);
  files.set("alembic.ini", ALEMBIC_INI);
  files.set("migrations/env.py", renderEnv(model));
  // What the next migration needs that a schema diff cannot see (renames, backfills); empty unless this build changes the spec.
  files.set(HINTS_PATH, renderHints(options.migration ?? { renameColumns: [], renameTables: [], backfills: [] }));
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
  // Who is calling (every spec with `auth`), and real sign-in (`auth.providers`): its routes, tables and tests.
  const optional = (from: string, to: string): void => {
    if (files.has(to)) throw new Error(`python-runtime/optional/${from} would overwrite the generated ${to}`);
    files.set(to, readFileSync(join(RUNTIME_DIR, "optional", from), "utf8"));
  };
  if (model.auth) optional("auth.py", "server/auth.py");
  // Webhooks queue events in the write's transaction and deliver them in the background; jobs (and that delivery) run on a schedule.
  if (model.webhooks.length > 0) {
    optional("events.py", "server/events.py");
    optional("webhook_outbox.py", "server/tables/webhook_outbox.py");
    files.set("server/webhooks.py", renderPyWebhooks(model));
  }
  if (model.audit) {
    optional("audit_tables.py", "server/tables/audit.py");
    optional("audit.py", "server/audit.py");
    files.set("tests/test_audit.py", renderPyAuditTests(model));
  }
  if (model.jobs.length > 0 || model.webhooks.length > 0) {
    optional("scheduler.py", "server/scheduler.py");
    files.set("server/jobs.py", renderPyJobs(model));
    files.set("server/main.py", renderPyMain(files.get("server/main.py")!));
  }
  if (model.auth?.providers) {
    optional("login.py", "server/login.py");
    optional("auth_tables.py", "server/tables/auth.py");
    if (hasWorkspaces(model)) {
      optional("workspace_tables.py", "server/tables/workspaces.py");
      optional("workspaces.py", "server/workspaces.py");
      files.set("tests/test_workspaces.py", renderPyWorkspaceTests(model));
      files.set("tests/test_workspace_scope.py", renderPyScopeGuardTest(model));
    }
    files.set("tests/support/__init__.py", packageInit("What the generated tests use besides the app: its test environment and the fake Google."));
    files.set("tests/support/env.py", renderPyTestEnv(model));
    if (model.auth.providers.includes("google")) optional("fake_oidc.py", "tests/support/fake_oidc.py");
    files.set("tests/test_login.py", renderPyLoginTests(model));
  }
  // The hooks runtime only when a router or a custom file uses it, so an app without hooks, actions or effects is what it
  // was before.
  const routers = [...files].filter(([path]) => path.startsWith("server/routers/")).map(([, text]) => text);
  if (model.resources.some(declaresCustom) || routers.some((t) => t.includes("from server.hooks import"))) {
    if (files.has("server/hooks.py")) throw new Error("python-runtime/optional/hooks.py would overwrite the generated server/hooks.py");
    files.set("server/hooks.py", readFileSync(join(RUNTIME_DIR, "optional", "hooks.py"), "utf8"));
  }
  // The value rules of the kinds beyond text, number and date, only for an app that has one.
  if (usesRuntimeKinds(model)) {
    if (files.has("server/kinds.py")) throw new Error("python-runtime/optional/kinds.py would overwrite the generated server/kinds.py");
    files.set("server/kinds.py", readFileSync(join(RUNTIME_DIR, "optional", "kinds.py"), "utf8"));
  }
  // Attachments and CSV, each runtime file only when a field or a resource uses it.
  if (usesFiles(model)) files.set("server/files.py", readFileSync(join(RUNTIME_DIR, "optional", "files.py"), "utf8"));
  if (model.resources.some((r) => r.csv !== undefined)) files.set("server/csvio.py", readFileSync(join(RUNTIME_DIR, "optional", "csvio.py"), "utf8"));
  // The rules runtime when a router imports it, and the record numbers' table when a resource has a `number`.
  if (routers.some((t) => /^from server import (?:\w+, )*rules(?:, \w+)*$/m.test(t))) files.set("server/rules.py", readFileSync(join(RUNTIME_DIR, "optional", "rules.py"), "utf8"));
  if (model.resources.some((r) => r.number !== undefined)) files.set("server/tables/number_sequences.py", readFileSync(join(RUNTIME_DIR, "optional", "number_sequences.py"), "utf8"));
  if (web !== undefined) {
    // The host's files replace package.json and pyproject.toml; neither they nor renderUi's write over any other.
    for (const [path, text] of PYTHON_WEB_HOST.compose(model, { name: ui!, files: web, packages: uiPackages(options.uiOptions) })) {
      if (files.has(path) && !PYTHON_HOST_REPLACES.has(path)) throw new Error(`the Python web host's ${path} would overwrite the generated ${path}`);
      files.set(path, text);
    }
    for (const [path, text] of web) {
      if (files.has(path)) throw new Error(`renderUi's ${path} would overwrite the generated ${path}`);
      files.set(path, text);
    }
  }
  return files;
}
