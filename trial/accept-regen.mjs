// Story 3's done-when in one command: regenerate an app after a spec change without losing hand-written code.
// usage: node trial/accept-regen.mjs [--backend typescript|python]
//   (after npm run build; npm run accept:regen does both). Needs the network.
// In out/accept-regen/ (removed first): generate examples/http/todos.spec.json with one hook and one action added
// (spec.1.json) with --ui todo; edit the custom file; add an optional string field (spec.2.json) and regenerate.
// Then check that the edit is kept and that the files that changed are exactly the generated files the spec
// change explains (plus the manifest, and drizzle/, which drizzle-kit owns), each with its rendered bytes.
// With --backend python, the same scenario in out/accept-regen-python/ with --backend python --ui todo: the custom
// file is server/todo_custom.py, the expected files come from renderPythonBackend (with the UI), new files under
// migrations/versions/ (Alembic's, as drizzle/ is drizzle-kit's) are allowed, and the tool output (.venv/, the Python
// tools' caches, __pycache__/, node_modules/, dist/) is not compared. Any other argument exits 1 with the usage line.
// Then computed fields, in out/accept-regen[-python]/computed/: src/fixtures/python-computed.spec.json (n at most
// 60000) with only big, regenerated with a plain field c added, then with every computed field, then with big's formula
// changed; each build must pass its gate. With --backend python a database file (SQLITE_PATH) holding one row is
// migrated after each build, as the app migrates it at start: the row is kept and worked out anew, a row breaking
// both n's max and big's CHECK is refused by big's (Postgres works big out first), and the schema ends up exactly
// a fresh build's of the last spec (built in computed-fresh/).
// Last line: "accept:regen: ok — ..." (exit 0) or "accept:regen: FAILED — <why>" (exit 1).
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const USAGE = "usage: node trial/accept-regen.mjs [--backend typescript|python]";
const argv = process.argv.slice(2);
if (!(argv.length === 0 || (argv.length === 2 && argv[0] === "--backend" && ["typescript", "python"].includes(argv[1])))) {
  console.error(`--backend takes "typescript" or "python", once, and nothing else is accepted. ${USAGE}`);
  process.exit(1);
}
const python = argv[1] === "python";

const repo = join(dirname(fileURLToPath(import.meta.url)), "..");
const out = join(repo, "out", python ? "accept-regen-python" : "accept-regen");
const app = join(out, "app");
const cli = join(repo, "dist", "backend", "build.js");
const UI = "todo";
const CUSTOM = python ? "server/todo_custom.py" : "src/server/todo.custom.ts";
const EDIT = python ? '\n\nEDITED = "accept:regen"\n' : 'export const EDITED = "accept:regen";\n';
/** Files the field must change: the row's model and table. */
const FIELD_FILES = python ? ["server/models/todo.py", "server/tables/todo.py"] : ["src/shared/todo.ts", "src/db/todo-schema.ts"];
/** Folders the tools own, never compared: dependencies, build output, the Python tools' caches. */
const SKIPPED = python ? new Set([".venv", ".mypy_cache", ".ruff_cache", ".pytest_cache", "__pycache__", "node_modules", "dist"]) : new Set(["node_modules", "dist"]);
const TIMEOUT = 15 * 60_000;

function fail(why) {
  console.log(`accept:regen: FAILED — ${why}`);
  process.exit(1);
}

if (!existsSync(cli)) fail(`${cli} is missing: run npm run build first (npm run accept:regen does)`);
const require = createRequire(import.meta.url);
const { buildApiModel } = require(join(repo, "dist", "http", "generate.js"));
const { renderBackend } = require(join(repo, "dist", "backend", "render.js"));
const { renderWeb } = require(join(repo, "dist", "web", "render.js"));
const { renderPythonBackend } = require(join(repo, "dist", "backend", "python", "render.js"));

const sha256 = (bytes) => createHash("sha256").update(bytes).digest("hex");

/** The files build.ts writes for a spec, from the same functions: path -> text. */
function render(spec) {
  const model = buildApiModel(spec);
  if (python) return renderPythonBackend(model, { ui: UI });
  const files = renderBackend(model);
  for (const [path, text] of renderWeb(model, UI)) files.set(path, text);
  return files;
}

/** path -> sha256 of every file in the app, except under the SKIPPED folders (at any depth). */
function snapshot(dir) {
  const snap = {};
  const walk = (sub) => {
    for (const e of readdirSync(join(dir, sub), { withFileTypes: true })) {
      const rel = sub ? `${sub}/${e.name}` : e.name;
      if (SKIPPED.has(python ? e.name : rel)) continue;
      if (e.isDirectory()) walk(rel);
      else snap[rel] = sha256(readFileSync(join(dir, rel)));
    }
  };
  walk("");
  return snap;
}

/** Runs the generator; fails the check unless it exits 0 with an ok: line. */
function generate(specFile, label) {
  const args = python ? [cli, specFile, app, "--backend", "python", "--ui", UI] : [cli, specFile, app, "--ui", UI];
  const r = spawnSync(process.execPath, args, { cwd: repo, encoding: "utf8", timeout: TIMEOUT, maxBuffer: 256 << 20 });
  const output = `${r.stdout ?? ""}${r.stderr ?? ""}`;
  if (r.status !== 0 || !/^ok: /m.test(r.stdout ?? "")) {
    console.log(output.trimEnd());
    fail(`${label} generation ${r.error ? `failed (${r.error.message})` : `exited ${r.status ?? r.signal}`} without an ok: line`);
  }
  return r.stdout;
}

rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });

const base = JSON.parse(readFileSync(join(repo, "examples", "http", "todos.spec.json"), "utf8"));
const spec1 = structuredClone(base);
spec1.resources[0].hooks = ["beforeCreate"];
spec1.resources[0].actions = [{ name: "archive" }];
const spec2 = structuredClone(spec1);
spec2.resources[0].fields.push({ name: "note", type: "string", optional: true });
const spec1File = join(out, "spec.1.json");
const spec2File = join(out, "spec.2.json");
writeFileSync(spec1File, `${JSON.stringify(spec1, null, 2)}\n`);
writeFileSync(spec2File, `${JSON.stringify(spec2, null, 2)}\n`);

const first = generate(spec1File, "first");
if (!first.split("\n").includes(`wrote stub: ${CUSTOM}`)) fail(`the first generation did not print "wrote stub: ${CUSTOM}"`);

appendFileSync(join(app, CUSTOM), EDIT);
const edited = readFileSync(join(app, CUSTOM));
// Recorded after the edit, so a difference below is one the regeneration made.
const before = snapshot(app);

generate(spec2File, "second");
const after = snapshot(app);

if (!readFileSync(join(app, CUSTOM)).equals(edited)) fail(`${CUSTOM} is not byte-equal to the edited file`);

const r1 = render(spec1);
const r2 = render(spec2);
const expected = [...new Set([...r1.keys(), ...r2.keys()])].filter((p) => r1.get(p) !== r2.get(p)).sort();
for (const p of FIELD_FILES) {
  if (!expected.includes(p)) fail(`the field should change ${p}, but rendering spec.1 and spec.2 gives the same bytes`);
}

const changed = [...new Set([...Object.keys(before), ...Object.keys(after)])].filter((p) => before[p] !== after[p]).sort();
const drizzleOk = (p) =>
  python ? p.startsWith("migrations/versions/") && before[p] === undefined : p.startsWith("drizzle/") && (before[p] === undefined || p === "drizzle/meta/_journal.json");
// The migration bookkeeping the build rewrites on every spec change: the spec it applied (both backends) and, for
// TypeScript, the hashes of drizzle/. They are checked for content below, not just let through.
const CODEGEN_FILES = python ? [".codegen/applied-spec.json"] : [".codegen/applied-spec.json", ".codegen/migration-history.json"];
const allowed = new Set([...expected, ".codegen-manifest.json", ...CODEGEN_FILES]);
const unexplained = changed.filter((p) => !allowed.has(p) && !drizzleOk(p));
if (unexplained.length) fail(`files changed that the spec change does not explain: ${unexplained.join(", ")}`);
const unchanged = expected.filter((p) => !changed.includes(p));
if (unchanged.length) fail(`files the spec change explains did not change: ${unchanged.join(", ")}`);
for (const p of expected) {
  if (!r2.has(p)) continue;
  if (!existsSync(join(app, p)) || !readFileSync(join(app, p)).equals(Buffer.from(r2.get(p)))) fail(`${p} is not byte-equal to spec.2's rendered bytes`);
}

// .codegen/applied-spec.json is spec.2 (what the build applied), and the history hashes are those of drizzle/ as it is now.
const appliedFile = join(app, ".codegen", "applied-spec.json");
if (!existsSync(appliedFile)) fail(".codegen/applied-spec.json was not written");
if (JSON.stringify(JSON.parse(readFileSync(appliedFile, "utf8"))) !== JSON.stringify(spec2)) fail(".codegen/applied-spec.json is not spec.2");
if (!python) {
  const historyFile = join(app, ".codegen", "migration-history.json");
  if (!existsSync(historyFile)) fail(".codegen/migration-history.json was not written");
  const recorded = JSON.parse(readFileSync(historyFile, "utf8")).history ?? {};
  const actual = {};
  const walkDrizzle = (rel) => {
    if (!existsSync(join(app, rel))) return;
    for (const name of readdirSync(join(app, rel)).sort()) {
      const path = `${rel}/${name}`;
      if (statSync(join(app, path)).isDirectory()) walkDrizzle(path);
      else if (name.endsWith(".sql") || name.endsWith(".json")) actual[path] = sha256(readFileSync(join(app, path)));
    }
  };
  walkDrizzle("drizzle");
  if (Object.keys(actual).length === 0) fail("drizzle/ holds no migration after the second generation");
  if (JSON.stringify(recorded) !== JSON.stringify(actual)) fail(".codegen/migration-history.json does not hold the hashes of drizzle/ as it is now");
  if (!Object.keys(actual).some((p) => p.endsWith(".sql") && before[p] === undefined)) fail("the new field produced no new migration file");
}

// ---------- computed fields: each regeneration builds, the database keeps its rows and becomes a fresh build's ----------

const computedOut = join(out, "computed");
const computedApp = join(computedOut, "app");
const freshApp = join(computedOut, "fresh");
mkdirSync(computedOut, { recursive: true });
const ratio = JSON.parse(readFileSync(join(repo, "src", "fixtures", "python-computed.spec.json"), "utf8"));
ratio.resources[0].fields.find((f) => f.name === "n").max = 60000;
const byName = (name) => ratio.resources[0].computed.find((c) => c.name === name);
const steps = [];
const step = (label, change) => {
  const spec = structuredClone(steps.length ? steps[steps.length - 1].spec : ratio);
  change(spec.resources[0]);
  steps.push({ label, spec });
};
step("only big", (r) => (r.computed = [byName("big")]));
step("a plain field added", (r) => r.fields.push({ name: "c", type: "number", default: 1 }));
step("every computed field", (r) => (r.computed = structuredClone(ratio.resources[0].computed)));
step("a formula changed", (r) => (r.computed.find((c) => c.name === "big").formula = "n * n + 1"));

/** Builds a spec into dir (no --ui); fails the check unless it exits 0 with an ok: line. */
function build(spec, dir, label, allowDestructive = false) {
  const file = join(computedOut, `${label.replace(/[^a-z]+/g, "-")}.json`);
  writeFileSync(file, `${JSON.stringify(spec, null, 2)}\n`);
  const r = spawnSync(process.execPath, [cli, file, dir, ...(python ? ["--backend", "python"] : []), ...(allowDestructive ? ["--allow-destructive"] : [])], { cwd: repo, encoding: "utf8", timeout: TIMEOUT, maxBuffer: 256 << 20 });
  if (r.status !== 0 || !/^ok: /m.test(r.stdout ?? "")) {
    console.log(`${r.stdout ?? ""}${r.stderr ?? ""}`.trimEnd());
    fail(`computed fields, ${label}: the build ${r.error ? `failed (${r.error.message})` : `exited ${r.status ?? r.signal}`} without an ok: line`);
  }
}

/** The app's database at SQLITE_PATH, migrated by server/db.py's open_db: its rows, its schema, and the refused row. */
const DB_PY = `import json
import sys

import sqlalchemy as sa

from server.db import open_db

db = open_db(sys.argv[1])
if sys.argv[2] == "seed":
    with db.transaction() as conn:
        conn.execute(sa.text("INSERT INTO ratios (id, created_at, a, b, n) VALUES ('kept', '2030-01-01 00:00:00', 2, 4, 3)"))
with db.transaction() as conn:
    rows = [dict(r._mapping) for r in conn.execute(sa.text("SELECT * FROM ratios"))]
    schema = [list(r) for r in conn.execute(sa.text("SELECT type, name, tbl_name, sql FROM sqlite_master WHERE name <> 'alembic_version' ORDER BY type, name"))]
refused = None
try:
    with db.transaction() as conn:
        conn.execute(sa.text("INSERT INTO ratios (id, created_at, n) VALUES ('x', '2030-01-01 00:00:00', 70000)"))
except sa.exc.IntegrityError as e:
    refused = str(e.orig)
print(json.dumps({"rows": rows, "schema": schema, "refused": refused}, default=str))
`;
const dbPy = join(computedOut, "db.py");
const database = join(computedOut, "app.sqlite");

/** Runs DB_PY with the app's venv on a database file. */
function db(dir, file, action) {
  const r = spawnSync(join(dir, ".venv", "bin", "python"), [dbPy, file, action], { cwd: dir, encoding: "utf8", env: { ...process.env, PYTHONPATH: dir } });
  if (r.status !== 0) fail(`computed fields: migrating ${file} failed:\n${r.stdout}${r.stderr}`);
  return JSON.parse(r.stdout);
}

/** The row's values the spec of each step gives it: a 2, b 4, n 3 (and c 1 once it exists). */
const WANT = [
  { a: 2, b: 4, n: 3, big: 9 },
  { a: 2, b: 4, n: 3, c: 1, big: 9 },
  { a: 2, b: 4, n: 3, c: 1, q: 0.5, big: 9, twice: 5 },
  { a: 2, b: 4, n: 3, c: 1, q: 0.5, big: 10, twice: 5 },
];

if (python) writeFileSync(dbPy, DB_PY);
for (const [i, { label, spec }] of steps.entries()) {
  // Changing a formula drops and adds the generated column (Postgres cannot alter it): a destructive plan, so it is asked for.
  build(spec, computedApp, label, label === "a formula changed");
  if (!python) continue;
  const state = db(computedApp, database, i === 0 ? "seed" : "read");
  const [row] = state.rows;
  const { id, created_at: _t, ...values } = row ?? {};
  if (state.rows.length !== 1 || id !== "kept" || JSON.stringify(values) !== JSON.stringify(WANT[i]))
    fail(`computed fields, ${label}: the database holds ${JSON.stringify(state.rows)}, not the kept row ${JSON.stringify(WANT[i])}`);
  if (state.refused !== "CHECK constraint failed: ratios_big_computed")
    fail(`computed fields, ${label}: a row breaking n's max and big's CHECK was refused with ${JSON.stringify(state.refused)}, not by ratios_big_computed`);
}
if (python) {
  build(steps[steps.length - 1].spec, freshApp, "fresh");
  const regenerated = db(computedApp, database, "read").schema;
  const built = db(freshApp, join(computedOut, "fresh.sqlite"), "read").schema;
  if (JSON.stringify(regenerated) !== JSON.stringify(built))
    fail(`computed fields: the regenerated database's schema is not a fresh build's:\n${JSON.stringify(regenerated, null, 1)}\n${JSON.stringify(built, null, 1)}`);
}

console.log(
  `accept:regen: ok — custom edit kept, ${expected.length} generated files changed, app built and tested; computed fields regenerated ${steps.length - 1} times` +
    (python ? ", the database's row kept and its schema a fresh build's" : ""),
);
