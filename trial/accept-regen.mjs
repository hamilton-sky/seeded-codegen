// Story 3's done-when in one command: regenerate an app after a spec change without losing hand-written code.
// usage: node trial/accept-regen.mjs [--backend typescript|python]
//   (after npm run build; npm run accept:regen does both). Needs the network.
// In out/accept-regen/ (removed first): generate examples/http/todos.spec.json with one hook and one action added
// (spec.1.json) with --ui todo; edit the custom file; add an optional string field (spec.2.json) and regenerate.
// Then check that the edit is kept and that the files that changed are exactly the generated files the spec
// change explains (plus the manifest, and drizzle/, which drizzle-kit owns), each with its rendered bytes.
// With --backend python, the same scenario in out/accept-regen-python/ with --backend python (no --ui): the custom
// file is server/todo_custom.py, the expected files come from renderPythonBackend, new files under
// migrations/versions/ (Alembic's, as drizzle/ is drizzle-kit's) are allowed, and the Python tool output (.venv/,
// the tools' caches, __pycache__/) is not compared. Any other argument exits 1 with the usage line.
// Last line: "accept:regen: ok — ..." (exit 0) or "accept:regen: FAILED — <why>" (exit 1).
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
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
const SKIPPED = python ? new Set([".venv", ".mypy_cache", ".ruff_cache", ".pytest_cache", "__pycache__"]) : new Set(["node_modules", "dist"]);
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
  if (python) return renderPythonBackend(model);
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
  const args = python ? [cli, specFile, app, "--backend", "python"] : [cli, specFile, app, "--ui", UI];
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
const allowed = new Set([...expected, ".codegen-manifest.json"]);
const unexplained = changed.filter((p) => !allowed.has(p) && !drizzleOk(p));
if (unexplained.length) fail(`files changed that the spec change does not explain: ${unexplained.join(", ")}`);
const unchanged = expected.filter((p) => !changed.includes(p));
if (unchanged.length) fail(`files the spec change explains did not change: ${unchanged.join(", ")}`);
for (const p of expected) {
  if (!r2.has(p)) continue;
  if (!existsSync(join(app, p)) || !readFileSync(join(app, p)).equals(Buffer.from(r2.get(p)))) fail(`${p} is not byte-equal to spec.2's rendered bytes`);
}

console.log(`accept:regen: ok — custom edit kept, ${expected.length} generated files changed, app built and tested`);
