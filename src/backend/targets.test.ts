// Loaded first, on its own: the registry must load without the rest of the generator having been loaded before it.
import { DEFAULT_TARGET, PYTHON_TARGET, TARGETS, TYPESCRIPT_TARGET, targetById } from "./targets";
import { test } from "node:test";
import { strict as assert } from "node:assert";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { buildApiModel } from "../model/api-model";
import { SPEC_FEATURES, type SpecFeature } from "../model/features";
import type { ApiSpec } from "../http/spec";
import { checkLayout, describe, listAppFiles } from "./layout";
import { type BuildArgs, parseArgs, validate } from "./pipeline";
import { PYTHON_FEATURES } from "./python/render";
import { applyRegen, manifestText, planRegen, readManifest } from "./regen";
import { type BackendTarget, capabilityErrors } from "./target";

const sha = (text: string): string => createHash("sha256").update(text).digest("hex");
const USAGE = "usage: build <spec.json> <outDir> [--ui <name>] [--backend typescript|python] [--force] [--allow-destructive]";

/** A fresh folder holding `files`, removed when the process exits. */
function folder(files: Record<string, string> = {}): string {
  const dir = mkdtempSync(join(tmpdir(), "targets-test-"));
  process.on("exit", () => rmSync(dir, { recursive: true, force: true }));
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, path)), { recursive: true });
    writeFileSync(join(dir, path), text);
  }
  return dir;
}

/** A third backend, as a maintainer would add it: its own custom files, custom folder, tool output and extension. */
function standIn(over: Partial<BackendTarget> = {}): BackendTarget {
  return {
    id: "cobol",
    label: "COBOL",
    supports: new Set<SpecFeature>(SPEC_FEATURES.filter((f) => f !== "ui")),
    render: () => new Map([["main.cob", "DISPLAY.\n"]]),
    stubs: () => new Map(),
    isCustomFile: (path) => path.endsWith("_custom.cob"),
    customPattern: "*_custom.cob",
    sourceExtensions: [".cob"],
    customDirs: ["cobol"],
    ignored: { dirs: ["_build"], paths: ["cobol/gen"], files: ["cobol.lock"], anyDepthDirs: ["__cobcache__"], suffixes: [".cobo"] },
    gate: () => ({ ok: true, value: { okLine: "ok: cobol" } }),
    ...over,
  };
}

test("TARGETS is TypeScript then Python; targetById finds each; TypeScript is the default", () => {
  assert.deepEqual(TARGETS.map((t) => t.id), ["typescript", "python"]);
  assert.equal(TARGETS[0], TYPESCRIPT_TARGET);
  assert.equal(TARGETS[1], PYTHON_TARGET);
  assert.deepEqual(TARGETS.map((t) => t.label), ["TypeScript", "Python"]);
  assert.equal(targetById("typescript"), TYPESCRIPT_TARGET);
  assert.equal(targetById("python"), PYTHON_TARGET);
  assert.equal(targetById("ruby"), undefined);
  assert.equal(targetById(""), undefined);
  assert.equal(DEFAULT_TARGET, TYPESCRIPT_TARGET);
});

test("supports: TypeScript renders every feature, Python every one but the workspaces and the audit log", () => {
  assert.deepEqual([...TYPESCRIPT_TARGET.supports].sort(), [...SPEC_FEATURES].sort());
  // Workspaces and the audit log are TypeScript only until the Python backend has them (docs/workspaces.md).
  assert.deepEqual([...PYTHON_TARGET.supports].sort(), [...SPEC_FEATURES].filter((f) => f !== "audit" && f !== "workspaces").sort());
  for (const f of PYTHON_FEATURES) assert.ok(PYTHON_TARGET.supports.has(f as SpecFeature), `Python renders ${f} today`);
});

test("each target's layout and regen rules are today's", () => {
  const ts = TYPESCRIPT_TARGET;
  const py = PYTHON_TARGET;
  assert.deepEqual([ts.customPattern, py.customPattern], ["*.custom.ts", "*_custom.py"]);
  assert.deepEqual([[...ts.sourceExtensions], [...py.sourceExtensions]], [[".ts"], [".py"]]);
  assert.deepEqual([[...ts.customDirs], [...py.customDirs]], [["src/server"], ["server"]]);
  for (const p of ["src/server/todo.custom.ts", "a/b/x.custom.ts", ".custom.ts"]) assert.deepEqual([ts.isCustomFile(p), py.isCustomFile(p)], [true, false], p);
  for (const p of ["server/todo_custom.py", "a/b/x_custom.py"]) assert.deepEqual([ts.isCustomFile(p), py.isCustomFile(p)], [false, true], p);
  for (const p of ["src/server/app.ts", "server/app.py", "custom.ts", "custom.py", "x.custom.tsx"]) assert.deepEqual([ts.isCustomFile(p), py.isCustomFile(p)], [false, false], p);
  assert.deepEqual(ts.ignored, { dirs: ["node_modules", "dist", "drizzle", ".git", ".codegen"], paths: [], files: ["package-lock.json"], anyDepthDirs: [], suffixes: [".tsbuildinfo"] });
  assert.deepEqual(py.ignored, { dirs: [".codegen", ".venv", ".mypy_cache", ".ruff_cache", ".pytest_cache"], paths: ["migrations/versions"], files: [], anyDepthDirs: ["__pycache__"], suffixes: [".pyc"] });
});

test("parseArgs takes the --backend choices and the usage line from the registry it is given", () => {
  const cobol = standIn();
  const targets = [...TARGETS, cobol];
  const r = parseArgs(["spec.json", "out", "--backend", "cobol"], targets);
  assert.ok(r.ok, JSON.stringify(r));
  assert.equal(r.value.target, cobol);
  assert.equal(r.value.outDir, resolve("out"));
  const usage3 = "usage: build <spec.json> <outDir> [--ui <name>] [--backend typescript|python|cobol] [--force] [--allow-destructive]";
  assert.deepEqual(parseArgs(["spec.json", "out", "--backend", "fortran"], targets), { ok: false, exit: 1, stdout: [], stderr: [usage3] });
  assert.deepEqual(parseArgs(["spec.json"], targets), { ok: false, exit: 1, stdout: [], stderr: [usage3] });
  // The default registry: no cobol, and today's usage line.
  assert.deepEqual(parseArgs(["spec.json", "out", "--backend", "cobol"]), { ok: false, exit: 1, stdout: [], stderr: [USAGE] });
  // A registry without Python refuses --backend python.
  const tsOnly = parseArgs(["spec.json", "out", "--backend", "python"], [TYPESCRIPT_TARGET]);
  assert.deepEqual(tsOnly, { ok: false, exit: 1, stdout: [], stderr: ["usage: build <spec.json> <outDir> [--ui <name>] [--backend typescript] [--force] [--allow-destructive]"] });
});

test("the layout check knows a stand-in's custom files, tool output and stray pattern from the targets it is given", () => {
  const targets = [...TARGETS, standIn()];
  const dir = folder({
    ".codegen-manifest.json": manifestText({ "main.cob": sha("DISPLAY.\n") }),
    "main.cob": "DISPLAY.\n",
    "_build/out.o": "x",
    "cobol/gen/x.cob": "x",
    "cobol.lock": "x",
    "cobol/__cobcache__/y.bin": "x",
    "cobol/z.cobo": "x",
    "cobol/orders_custom.cob": "mine",
    "deep/er/still_custom.cob": "mine",
    "cobol/stray.cob": "x",
    "notes.txt": "x",
    "stray.py": "x",
    "nested/_build/kept.txt": "x",
  });
  const listed = listAppFiles(dir, targets);
  for (const p of ["_build/out.o", "cobol/gen/x.cob", "cobol.lock", "cobol/__cobcache__/y.bin", "cobol/z.cobo"]) assert.ok(!listed.includes(p), `${p} is tool output`);
  assert.ok(listed.includes("nested/_build/kept.txt"), "ignored.dirs are top-level folders only");
  assert.ok(listAppFiles(dir).includes("_build/out.o"), "the default registry does not know _build/");
  assert.deepEqual(checkLayout(dir, targets), [
    { kind: "stray", path: "cobol/stray.cob" },
    { kind: "stray", path: "nested/_build/kept.txt" },
    { kind: "stray", path: "notes.txt" },
    { kind: "stray", path: "stray.py" },
  ]);
  const stray = (path: string, pattern: string) =>
    `- ${path} is not generated, not a ${pattern} file and not in .codegen-keep. Remove it, rename it to ${pattern}, or list it in .codegen-keep.`;
  assert.equal(describe({ kind: "stray", path: "cobol/stray.cob" }, targets), stray("cobol/stray.cob", "*_custom.cob"));
  assert.equal(describe({ kind: "stray", path: "notes.txt" }, targets), stray("notes.txt", "*.custom.ts"));
  assert.equal(describe({ kind: "stray", path: "stray.py" }, targets), stray("stray.py", "*_custom.py"));
  assert.equal(describe({ kind: "stray", path: "cobol/stray.cob" }), stray("cobol/stray.cob", "*.custom.ts"), "the default registry: not a source extension it knows");
  assert.throws(() => describe({ kind: "stray", path: "x.txt" }, []), /no backend target/);
  const defaults = checkLayout(dir).map((p) => ("path" in p ? p.path : p.kind));
  for (const p of ["cobol/orders_custom.cob", "deep/er/still_custom.cob", "_build/out.o"]) assert.ok(defaults.includes(p), `${p} is a stray without the stand-in`);
});

test("regeneration never writes over, deletes or lists a stand-in's custom files, and notes the ones no longer asked for", () => {
  const targets = [...TARGETS, standIn()];
  const dir = folder({
    ".codegen-manifest.json": manifestText({ "main.cob": sha("old\n"), "cobol/old_custom.cob": sha("mine old\n") }),
    "main.cob": "old\n",
    "cobol/old_custom.cob": "mine old\n",
    "cobol/orphan_custom.cob": "mine orphan\n",
    "cobol/orders_custom.cob": "mine orders\n",
    "cobol/deeper/skipped_custom.cob": "mine, one level down\n",
    "server/orders_custom.py": "not a stand-in folder\n",
  });
  const files = new Map([["main.cob", "new\n"], ["cobol/orders_custom.cob", "generated over it\n"], ["lib/deep_custom.cob", "generated\n"]]);
  const stubs = new Map([["cobol/orders_custom.cob", "stub orders\n"], ["cobol/new_custom.cob", "stub new\n"]]);
  const plan = planRegen(dir, files, stubs, false, targets);
  assert.deepEqual(plan.refused, [], JSON.stringify(plan.refusals));
  assert.deepEqual(plan.write, ["main.cob"]);
  assert.deepEqual(plan.delete, []);
  assert.deepEqual(plan.stubs, ["cobol/new_custom.cob"]);
  assert.deepEqual(plan.notes, ["cobol/old_custom.cob", "cobol/orphan_custom.cob", "server/orders_custom.py"]);
  applyRegen(dir, plan, files, stubs, targets);
  assert.equal(readFileSync(join(dir, "main.cob"), "utf8"), "new\n");
  assert.equal(readFileSync(join(dir, "cobol/orders_custom.cob"), "utf8"), "mine orders\n", "never written over");
  assert.equal(readFileSync(join(dir, "cobol/old_custom.cob"), "utf8"), "mine old\n", "never deleted");
  assert.equal(existsSync(join(dir, "lib/deep_custom.cob")), false, "custom at any depth: never written");
  assert.equal(readFileSync(join(dir, "cobol/new_custom.cob"), "utf8"), "stub new\n");
  const manifest = readManifest(dir);
  assert.ok(!("error" in manifest));
  assert.deepEqual(Object.keys(manifest.files ?? {}), ["main.cob"]);
  // A second run asks for nothing new and writes nothing over the person's files.
  const again = planRegen(dir, files, stubs, false, targets);
  assert.deepEqual([again.refused, again.write, again.stubs], [[], ["main.cob"], []]);
  // Without the stand-in its files are ordinary paths: cobol/orders_custom.cob would be a refusal, not custom.
  assert.ok(planRegen(dir, files, stubs, false).refused.includes("cobol/orders_custom.cob"));
});

test("capabilityErrors names the missing features, the target's label and the first target that renders them all", () => {
  const OPS = ["create", "list", "get", "update", "delete"];
  const spec = { resources: [{ name: "Note", path: "notes", fields: [{ name: "title", type: "string" }], refs: [], filters: [], counters: [], operations: OPS, hooks: ["beforeCreate"], actions: [{ name: "archive" }] }] } as unknown as ApiSpec;
  const model = buildApiModel(spec);
  const cobol = standIn({ supports: new Set<SpecFeature>(SPEC_FEATURES.filter((f) => !["hooks", "actions", "ui", "auth"].includes(f))) });
  assert.deepEqual(capabilityErrors(model, cobol, { ui: false }, [TYPESCRIPT_TARGET, cobol]), [
    "The COBOL backend does not render actions and hooks yet (it renders aggregates, archive, audit, capacity, computed, jobs, monotonic, noOverlap, number, owner, permissions, readOnly, stateMachine, uniqueRules, userFields, webhooks, whileParent and workspaces): build this spec with --backend typescript, or take those out of the spec.",
  ]);
  assert.deepEqual(capabilityErrors(model, cobol, { ui: false }, [cobol, PYTHON_TARGET, TYPESCRIPT_TARGET]), [
    "The COBOL backend does not render actions and hooks yet (it renders aggregates, archive, audit, capacity, computed, jobs, monotonic, noOverlap, number, owner, permissions, readOnly, stateMachine, uniqueRules, userFields, webhooks, whileParent and workspaces): build this spec with --backend python, or take those out of the spec.",
  ]);
  assert.deepEqual(capabilityErrors(model, cobol, { ui: true }, [cobol]), [
    "The COBOL backend does not render actions, hooks and ui yet (it renders aggregates, archive, audit, capacity, computed, jobs, monotonic, noOverlap, number, owner, permissions, readOnly, stateMachine, uniqueRules, userFields, webhooks, whileParent and workspaces): take those out of the spec.",
  ], "no target renders them all: only the way out");
  const bare = standIn({ supports: new Set<SpecFeature>(["hooks"]) });
  const hooked = buildApiModel({ ...spec, resources: [{ ...spec.resources[0]!, actions: undefined }] } as ApiSpec);
  assert.deepEqual(capabilityErrors(hooked, bare, { ui: true }, TARGETS), [
    "The COBOL backend does not render ui yet (it renders no business rules): build this spec with --backend typescript, or take that out of the spec.",
  ]);
  assert.deepEqual(capabilityErrors(hooked, bare, { ui: false }, TARGETS), []);
  for (const t of TARGETS) assert.deepEqual(capabilityErrors(model, t, { ui: true }, TARGETS), [], t.id);
});

test("both targets host the UI: each has a webHost, and supports ui exactly when it has one", () => {
  for (const t of TARGETS) {
    assert.equal(typeof t.webHost?.compose, "function", `${t.id} has a webHost`);
    assert.equal(t.supports.has("ui"), t.webHost !== undefined, `${t.id}: ui exactly when there is a webHost`);
  }
});

test("--ui with a target that has no webHost fails validate with exit 2 and one line naming ui, its label and typescript", () => {
  const cobol = standIn();
  assert.equal(cobol.webHost, undefined);
  const spec = { resources: [{ name: "Note", path: "notes", fields: [{ name: "title", type: "string" }], refs: [], filters: [], counters: [], operations: ["create", "list", "get", "update", "delete"] }] };
  const args: BuildArgs = { specPath: "spec.json", outDir: resolve("out"), ui: undefined, target: TYPESCRIPT_TARGET, force: false };
  const refused = validate(spec, { ...args, ui: "app", target: cobol }, [TYPESCRIPT_TARGET, cobol]);
  assert.ok(!refused.ok, JSON.stringify(refused));
  assert.equal(refused.exit, 2);
  assert.deepEqual(refused.stderr, []);
  assert.equal(refused.stdout.length, 1, JSON.stringify(refused.stdout));
  const line = refused.stdout[0]!;
  assert.ok(line.startsWith("- "), line);
  for (const word of [/\bui\b/, /\bCOBOL\b/, /--backend typescript\b/]) assert.match(line, word);
  assert.equal(line, "- The COBOL backend does not render ui yet (it renders aggregates, archive, audit, auth, capacity, computed, jobs, monotonic, noOverlap, number, owner, permissions, readOnly, stateMachine, uniqueRules, userFields, webhooks, whileParent and workspaces): build this spec with --backend typescript, or take that out of the spec.");
  // Without --ui the stand-in renders the spec; TypeScript and Python take it with --ui.
  assert.equal(validate(spec, { ...args, target: cobol }, [TYPESCRIPT_TARGET, cobol]).ok, true);
  for (const t of TARGETS) assert.equal(validate(spec, { ...args, ui: "app", target: t }).ok, true, t.id);
});

test("a web host refuses to write over one of renderUi's files, and the Python app refuses a UI file it already has", () => {
  const model = buildApiModel({ resources: [{ name: "Note", path: "notes", fields: [{ name: "title", type: "string" }], refs: [], filters: [], counters: [], operations: ["create", "list"] }] } as unknown as ApiSpec);
  const packages = { dependencies: {}, devDependencies: {}, scripts: { build: "vite build" } };
  const ui = (path: string) => ({ name: "app", files: new Map([[path, "x"]]), packages });
  assert.throws(() => TYPESCRIPT_TARGET.webHost!.compose(model, ui("src/server/web.ts")), /web-runtime\/server\/web\.ts would overwrite the generated src\/server\/web\.ts/);
  assert.throws(() => TYPESCRIPT_TARGET.webHost!.compose(model, ui("test/web-serve.test.ts")), /would overwrite the generated test\/web-serve\.test\.ts/);
  assert.throws(() => PYTHON_TARGET.webHost!.compose(model, ui("server/web.py")), /python-runtime\/optional\/web\.py would overwrite the generated server\/web\.py/);
  assert.throws(() => PYTHON_TARGET.webHost!.compose(model, ui("src/db/columns.ts")), /would overwrite the generated src\/db\/columns\.ts/);
  assert.equal(TYPESCRIPT_TARGET.webHost!.compose(model, ui("src/web/x.tsx")).size, 6);
  const py = PYTHON_TARGET.webHost!.compose(model, ui("src/web/x.tsx"));
  assert.deepEqual([...py.keys()], ["package.json", "pyproject.toml", "server/web.py", "tests/test_web.py", "src/shared/note.ts", "src/db/note-schema.ts", "src/db/columns.ts"]);
  assert.deepEqual(JSON.parse(py.get("package.json")!).scripts, { start: ".venv/bin/python -m server.main", build: "vite build" });
});

/** The relative require() targets of a compiled module, as absolute .js paths. */
function requires(file: string): string[] {
  const text = readFileSync(file, "utf8");
  return [...text.matchAll(/\brequire\("(\.[^"]+)"\)/g)].map((m) => {
    const base = resolve(dirname(file), m[1]!);
    return existsSync(`${base}.js`) ? `${base}.js` : join(base, "index.js");
  });
}

test("the CommonJS import graph of build.js and check-layout.js has no cycle", () => {
  const state = new Map<string, "open" | "done">();
  const cycles: string[] = [];
  const visit = (file: string, path: string[]): void => {
    if (state.get(file) === "done") return;
    if (state.get(file) === "open") {
      cycles.push([...path.slice(path.indexOf(file)), file].map((f) => f.slice(dirname(__dirname).length + 1)).join(" -> "));
      return;
    }
    state.set(file, "open");
    for (const next of requires(file)) visit(next, [...path, file]);
    state.set(file, "done");
  };
  for (const entry of ["build.js", "check-layout.js", "pipeline.js", "targets.js", "layout.js", "regen.js", "target.js"]) visit(join(__dirname, entry), []);
  assert.deepEqual(cycles, []);
  assert.ok(state.size > 20, `walked ${state.size} modules`);
});
