// Runs the compiled CLI offline: only the paths that stop before `npm install`.
import { test } from "node:test";
import { strict as assert } from "node:assert";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { validateApiSpec, type ApiSpec } from "../http/spec";
import { PFU_SHA256, PFU_TARBALL_NAME } from "../web/vendor";

const cli = join(__dirname, "build.js");

function run(args: string[], env: NodeJS.ProcessEnv = process.env) {
  const r = spawnSync(process.execPath, [cli, ...args], { encoding: "utf8", env });
  return { status: r.status, stdout: r.stdout, stderr: r.stderr };
}

function scratch(): string {
  const d = mkdtempSync(join(tmpdir(), "backend-build-test-"));
  process.on("exit", () => rmSync(d, { recursive: true, force: true }));
  return d;
}

test("no arguments, or one, exits 1 with the usage line", () => {
  for (const args of [[], ["spec.json"]]) {
    const r = run(args);
    assert.equal(r.status, 1, r.stdout + r.stderr);
    assert.ok((r.stdout + r.stderr).includes("usage: build <spec.json> <outDir>"), r.stdout + r.stderr);
  }
});

const todos = join(__dirname, "..", "..", "examples", "http", "todos.spec.json");
const repoTarball = join(__dirname, "..", "..", "vendor", "panel-frame-ui", PFU_TARBALL_NAME);

/** The folder does not exist, or holds nothing. */
function nothingWritten(dir: string): boolean {
  return !existsSync(dir) || readdirSync(dir).length === 0;
}

test("--ui without a name, or an unknown argument, exits 1 with the usage line naming --ui", () => {
  const d = scratch();
  for (const extra of [["--ui"], ["--nope"], ["--ui", "todo", "more"]]) {
    const out = join(d, "app");
    const r = run([todos, out, ...extra]);
    assert.equal(r.status, 1, `${extra.join(" ")}: ${r.stdout}${r.stderr}`);
    assert.ok((r.stdout + r.stderr).includes("usage: build <spec.json> <outDir> [--ui <name>]"), r.stdout + r.stderr);
    assert.ok(nothingWritten(out), extra.join(" "));
  }
});

test("--ui with a name that is not ^[a-z][a-z0-9]*$ exits 2 with a - line and writes nothing", () => {
  const d = scratch();
  for (const name of ["Todo", "1todo", "to-do", "to_do", "todo app", ""]) {
    const out = join(d, "app");
    const r = run([todos, out, "--ui", name]);
    assert.equal(r.status, 2, `${JSON.stringify(name)}: ${r.stdout}${r.stderr}`);
    assert.match(r.stdout, /^- .*\^\[a-z\]\[a-z0-9\]\*\$/m, JSON.stringify(name));
    assert.ok(nothingWritten(out), JSON.stringify(name));
  }
});

test("--ui with a reserved stepper name exits 2 with a - line naming it and writes nothing", () => {
  const d = scratch();
  for (const name of ["shared", "http", "db", "mac", "ti", "pathly", "openlibrary", "saucedemo", "phptravels"]) {
    const out = join(d, "app");
    const r = run([todos, out, "--ui", name]);
    assert.equal(r.status, 2, `${name}: ${r.stdout}${r.stderr}`);
    assert.match(r.stdout, new RegExp(`^- .*"${name}".*reserved`, "m"), name);
    assert.ok(nothingWritten(out), name);
  }
});

test("--ui with a spec that has a resource whose path is ui exits 2 with a - line and writes nothing", () => {
  const d = scratch();
  const spec = join(d, "ui-path.json");
  const page = { name: "Page", path: "ui", fields: [{ name: "title", type: "string" }], refs: [], operations: ["create", "list"], filters: [], counters: [] };
  writeFileSync(spec, JSON.stringify({ resources: [page] }));
  const out = join(d, "app");
  const r = run([spec, out, "--ui", "pages"]);
  assert.equal(r.status, 2, r.stdout + r.stderr);
  assert.match(r.stdout, /^- Page: path "ui" /m);
  assert.ok(nothingWritten(out));
});

test("PFU_TARBALL naming a copy with one byte changed exits 2 naming both sha256 and writes nothing", () => {
  const d = scratch();
  const bytes = readFileSync(repoTarball);
  assert.equal(createHash("sha256").update(bytes).digest("hex"), PFU_SHA256, "the repo tarball is the pinned one");
  const middle = bytes.length >> 1;
  bytes[middle] = bytes[middle]! ^ 0xff;
  const actual = createHash("sha256").update(bytes).digest("hex");
  const changed = join(d, PFU_TARBALL_NAME);
  writeFileSync(changed, bytes);
  const out = join(d, "app");
  const r = run([todos, out, "--ui", "todo"], { ...process.env, PFU_TARBALL: changed });
  assert.equal(r.status, 2, r.stdout + r.stderr);
  const line = r.stdout.split("\n").find((l) => l.startsWith("- ") && l.includes(PFU_SHA256) && l.includes(actual));
  assert.ok(line, `a - line names ${PFU_SHA256} and ${actual}:\n${r.stdout}`);
  assert.ok(nothingWritten(out));
});

test("PFU_TARBALL naming a missing file exits 2 with a - line and writes nothing", () => {
  const d = scratch();
  const out = join(d, "app");
  const r = run([todos, out, "--ui", "todo"], { ...process.env, PFU_TARBALL: join(d, "missing.tgz") });
  assert.equal(r.status, 2, r.stdout + r.stderr);
  assert.match(r.stdout, /^- .*missing\.tgz/m);
  assert.ok(nothingWritten(out));
});

test("a file that is not JSON exits 2 and writes nothing", () => {
  const d = scratch();
  const spec = join(d, "bad.json");
  writeFileSync(spec, "{ not json");
  const out = join(d, "app");
  const r = run([spec, out]);
  assert.equal(r.status, 2, r.stdout + r.stderr);
  assert.match(r.stdout, /^- The spec is not valid JSON: .+/m);
  assert.equal(existsSync(out), false);
});

test("a missing spec file exits 2 and writes nothing", () => {
  const d = scratch();
  const out = join(d, "app");
  const r = run([join(d, "missing.json"), out]);
  assert.equal(r.status, 2, r.stdout + r.stderr);
  assert.match(r.stdout, /^- /m);
  assert.equal(existsSync(out), false);
});

test("a spec failing validateApiSpec exits 2, prints - lines and creates no output folder", () => {
  const d = scratch();
  const res = (name: string, path: string) => ({ name, path, fields: [{ name: "id", type: "string" }], refs: [], operations: ["list"], filters: [], counters: [] });
  const bad = { resources: [res("Thing", "things"), res("Thing", "things")] };
  const messages = validateApiSpec(bad as unknown as ApiSpec);
  assert.ok(messages.length >= 2, "the fixture spec has several messages");
  const spec = join(d, "invalid.json");
  writeFileSync(spec, JSON.stringify(bad));
  const out = join(d, "app");
  const r = run([spec, out]);
  assert.equal(r.status, 2, r.stdout + r.stderr);
  const lines = r.stdout.split("\n");
  for (const m of messages) assert.ok(lines.includes(`- ${m}`), `stdout has "- ${m}":\n${r.stdout}`);
  assert.equal(existsSync(out), false);
});

test("JSON that is not a spec object exits 2 with a - line and creates no output folder", () => {
  const d = scratch();
  for (const text of ["[1]", "null", "{}", `{"resources": [{}]}`]) {
    const spec = join(d, "shape.json");
    writeFileSync(spec, text);
    const out = join(d, "app");
    const r = run([spec, out]);
    assert.equal(r.status, 2, `${text}: ${r.stdout}${r.stderr}`);
    assert.match(r.stdout, /^- .+/m, text);
    assert.equal(existsSync(out), false, text);
  }
});

test("a spec whose generated names clash exits 2 with a - line and creates no output folder", () => {
  const d = scratch();
  const clash = {
    resources: [
      { name: "Alpha", path: "a-1", fields: [{ name: "title", type: "string" }], refs: [], operations: ["create"], filters: [], counters: [] },
      { name: "Beta", path: "a1", fields: [{ name: "title", type: "string" }], refs: [], operations: ["create"], filters: [], counters: [] },
    ],
  };
  assert.deepEqual(validateApiSpec(clash as unknown as ApiSpec), [], "the clash spec passes validateApiSpec");
  const spec = join(d, "clash.json");
  writeFileSync(spec, JSON.stringify(clash));
  const out = join(d, "app");
  const r = run([spec, out]);
  assert.equal(r.status, 2, r.stdout + r.stderr);
  assert.match(r.stdout, /^- Beta: path "a1" gives the table name "a1"/m);
  assert.equal(existsSync(out), false);
});

test("a spec whose hooks or actions are invalid exits 2 with one - line per problem and creates no output folder", () => {
  const d = scratch();
  const item = (extra: Record<string, unknown>) => ({
    name: "Item", path: "items", fields: [{ name: "label", type: "string" }, { name: "quantity", type: "integer", default: 0 }],
    refs: [], operations: ["create", "list", "get", "update", "delete"], filters: [], counters: [{ action: "adjust", field: "quantity", input: "delta" }], ...extra,
  });
  const cases: [Record<string, unknown>[], RegExp[]][] = [
    [[item({ hooks: ["beforeSave"] })], [/^- Item: .*"beforeSave".*beforeCreate, afterCreate, beforeUpdate, afterUpdate, beforeDelete/m]],
    [[item({ hooks: "beforeCreate" })], [/^- resources\[0\]\.hooks must be an array/m]],
    [[item({ actions: { name: "archive" } })], [/^- resources\[0\]\.actions must be an array/m]],
    [[item({ actions: [{ name: "adjust" }] }), { ...item({ hooks: ["afterSave"] }), name: "Box", path: "boxes" }], [/^- Item: .*adjust.*\/items\/:id\/adjust/m, /^- Box: .*afterSave/m]],
  ];
  for (const [resources, expected] of cases) {
    const spec = join(d, "hooks.json");
    writeFileSync(spec, JSON.stringify({ resources }));
    const out = join(d, "app");
    const r = run([spec, out]);
    assert.equal(r.status, 2, r.stdout + r.stderr);
    assert.equal(r.stdout.split("\n").filter((l) => l.startsWith("- ")).length, expected.length, r.stdout);
    for (const e of expected) assert.match(r.stdout, e);
    assert.equal(existsSync(out), false);
  }
});

const USAGE = "usage: build <spec.json> <outDir> [--ui <name>] [--force]";

test("the usage line names --force; a repeated or misplaced flag exits 1 with it and writes nothing", () => {
  const d = scratch();
  const out = join(d, "app");
  for (const args of [[], ["spec.json"], [todos, out, "--force", "--force"], [todos, out, "--ui", "a", "--ui", "b"], [todos, out, "--force", "--ui"], [todos, "--force", out]]) {
    const r = run(args);
    assert.equal(r.status, 1, `${args.join(" ")}: ${r.stdout}${r.stderr}`);
    assert.ok((r.stdout + r.stderr).includes(USAGE), `${args.join(" ")}: ${r.stdout}${r.stderr}`);
    assert.ok(nothingWritten(out), args.join(" "));
  }
});

/** path -> sha256 of every file under dir. */
function snapshot(dir: string): Record<string, string> {
  const snap: Record<string, string> = {};
  const walk = (sub: string): void => {
    for (const e of readdirSync(join(dir, sub), { withFileTypes: true })) {
      const rel = sub ? `${sub}/${e.name}` : e.name;
      if (e.isDirectory()) walk(rel);
      else snap[rel] = createHash("sha256").update(readFileSync(join(dir, rel))).digest("hex");
    }
  };
  walk("");
  return snap;
}

test("an edited generated file exits 4 with a - line naming it and --force, and writes nothing", () => {
  const d = scratch();
  const out = join(d, "app");
  mkdirSync(out);
  // As a generation left it, then edited: the manifest lists package.json with the hash of other bytes.
  const original = '{"name": "as generated"}\n';
  writeFileSync(join(out, ".codegen-manifest.json"), `${JSON.stringify({ generator: "seeded-codegen", files: { "package.json": createHash("sha256").update(original).digest("hex") } }, null, 2)}\n`);
  writeFileSync(join(out, "package.json"), '{"name": "edited by hand"}\n');
  const before = snapshot(out);
  const r = run([todos, out]);
  assert.equal(r.status, 4, r.stdout + r.stderr);
  const line = r.stdout.split("\n").find((l) => l.startsWith("- ") && l.includes("package.json"));
  assert.ok(line, `a - line names package.json:\n${r.stdout}`);
  assert.match(line!, /--force/);
  assert.match(line!, /\.codegen-keep/);
  assert.deepEqual(snapshot(out), before, "nothing written or deleted");
});

test("a broken manifest exits 4 naming it, even with --force and in any flag order, and writes nothing", () => {
  const d = scratch();
  const out = join(d, "app");
  mkdirSync(out);
  writeFileSync(join(out, ".codegen-manifest.json"), "{ not json");
  const before = snapshot(out);
  for (const flags of [[], ["--force"], ["--force", "--ui", "todo"], ["--ui", "todo", "--force"]]) {
    const r = run([todos, out, ...flags]);
    assert.equal(r.status, 4, `${flags.join(" ")}: ${r.stdout}${r.stderr}`);
    assert.match(r.stdout, /^- \.codegen-manifest\.json .*not valid JSON/m, flags.join(" "));
    assert.deepEqual(snapshot(out), before, `${flags.join(" ")}: nothing written`);
  }
});

test("no manifest and a file at a generated path exits 4 listing it, even with --force, and writes nothing", () => {
  const d = scratch();
  const out = join(d, "app");
  mkdirSync(join(out, "src", "server"), { recursive: true });
  writeFileSync(join(out, "package.json"), "{}\n");
  writeFileSync(join(out, "src", "server", "app.ts"), "// mine\n");
  const before = snapshot(out);
  for (const flags of [[], ["--force"]]) {
    const r = run([todos, out, ...flags]);
    assert.equal(r.status, 4, r.stdout + r.stderr);
    for (const p of ["package.json", "src/server/app.ts"]) assert.match(r.stdout, new RegExp(`^- ${p.replace(/\./g, "\\.")} `, "m"));
    assert.deepEqual(snapshot(out), before);
  }
});

// ---------- Spec checks: validated with the stepper before anything is written (spec.md Story 4) ----------
// The stepper is a fake: a checkout holding only stepper/domains/http/register.py, and a fake STEPPER_PYTHON that
// answers `stepper/main.py validate --json <paths>` as the real one does (one bare report for one path, a map keyed by
// path for several; exit 1 when any is not ok). It refuses `store_ide_as` and `expectd` the way the real one does,
// `expectd` with the missing_param that follows from it, and records each call. CI's unit job has no stepper.

const CHECK = {
  name: "smoke",
  description: "A todo added in the UI can be looked up over HTTP.",
  steps: [
    { action: "todo_create", description: "UI: add a todo", extra: { resource: "todos", values: { Title: "Buy milk" }, store_id_as: "milk_id" } },
    { action: "http_request", description: "API: look it up", extra: { method: "GET", path: "/todos/{{milk_id}}" } },
    { action: "http_assert_status", description: "API: it is there", extra: { expected: 200 } },
  ],
};
type CheckLike = { name: unknown; description: unknown; steps: { action: string; description: string; extra?: Record<string, unknown> }[] };
/** CHECK with its first step's store_id_as spelled store_ide_as. */
function misspelled(name = "smoke"): CheckLike {
  const c = JSON.parse(JSON.stringify(CHECK)) as CheckLike;
  c.name = name;
  const extra = c.steps[0]!.extra!;
  extra.store_ide_as = extra.store_id_as;
  delete extra.store_id_as;
  return c;
}

interface FakeStepper { dir: string; python: string; calls: () => { argv: string[]; site: boolean; workflows: Record<string, unknown> }[] }

function fakeStepper(mode: "validate" | "garbage" = "validate"): FakeStepper {
  const root = scratch();
  const dir = join(root, "stepper-checkout");
  mkdirSync(join(dir, "stepper", "domains", "http"), { recursive: true });
  writeFileSync(join(dir, "stepper", "domains", "http", "register.py"), "def register(registry):\n    pass\n");
  const log = join(root, "calls.jsonl");
  const python = join(root, "python");
  writeFileSync(python, `#!${process.execPath}
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const argv = process.argv.slice(2);
const [main, cmd, flag, ...paths] = argv;
const workflows = {};
for (const p of paths) { try { workflows[p] = JSON.parse(fs.readFileSync(p, 'utf8')); } catch { workflows[p] = null; } }
fs.appendFileSync(${JSON.stringify(log)}, JSON.stringify({ argv, site: fs.existsSync(path.join(process.cwd(), 'stepper', 'sites', 'todo', 'register.py')), workflows }) + '\\n');
if (${JSON.stringify(mode)} === 'garbage') { console.log('Traceback: something broke'); process.exit(1); }
if (main !== 'stepper/main.py' || cmd !== 'validate' || flag !== '--json') { console.error('unexpected: ' + argv.join(' ')); process.exit(2); }
const reports = {};
for (const p of paths) {
  const errors = [];
  (workflows[p].steps || []).forEach((s, i) => {
    const extra = s.extra || {};
    if ('store_ide_as' in extra) errors.push({ path: 'steps[' + i + '].extra.store_ide_as', code: 'unknown_param', severity: 'error',
      message: s.action + " has no param 'store_ide_as' \u2014 did you mean 'store_id_as'?", fix: "use 'store_id_as'", see: 'block/' + s.action, did_you_mean: ['store_id_as'] });
    if ('expectd' in extra) {
      errors.push({ path: 'steps[' + i + '].extra.expectd', code: 'unknown_param', severity: 'error',
        message: s.action + " has no param 'expectd' \u2014 did you mean 'expected'?", fix: "use 'expected'", see: 'block/' + s.action, did_you_mean: ['expected'] });
      errors.push({ path: 'steps[' + i + '].extra.expected', code: 'missing_param', severity: 'error',
        message: s.action + ' needs extra.expected (int)', fix: 'add extra.expected', see: 'block/' + s.action });
    }
  });
  reports[p] = { ok: errors.length === 0, errors, warnings: [], domains: ['web', 'http'] };
}
console.log(JSON.stringify(paths.length === 1 ? reports[paths[0]] : reports));
process.exit(Object.values(reports).some((r) => !r.ok) ? 1 : 0);
`);
  chmodSync(python, 0o755);
  const calls = () => (existsSync(log) ? readFileSync(log, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l)) : []);
  return { dir, python, calls };
}

/** The todos example spec with these checks, written to a file. */
function checksSpec(d: string, checks: unknown[]): string {
  const spec = join(d, "checks.spec.json");
  writeFileSync(spec, JSON.stringify({ ...JSON.parse(readFileSync(todos, "utf8")), checks }));
  return spec;
}

/** The environment of a build with a fake stepper and no npm on PATH: the gate stops at npm install, after writing. */
function stepperEnv(f: { dir: string; python: string }): NodeJS.ProcessEnv {
  const bin = join(scratch(), "bin");
  mkdirSync(bin);
  return { PATH: bin, HOME: process.env.HOME, TMPDIR: process.env.TMPDIR, STEPPER_DIR: f.dir, STEPPER_PYTHON: f.python };
}

const problemLines = (stdout: string): string[] => stdout.split("\n").filter((l) => l.startsWith("- "));

test("a spec with checks and no --ui exits 2 with a - line naming --ui, writes nothing and runs no stepper", () => {
  const d = scratch();
  const f = fakeStepper();
  const out = join(d, "app");
  const r = run([checksSpec(d, [CHECK]), out], stepperEnv(f));
  assert.equal(r.status, 2, r.stdout + r.stderr);
  assert.ok(problemLines(r.stdout).some((l) => l.includes("--ui") && l.includes("checks")), r.stdout);
  assert.ok(nothingWritten(out));
  assert.deepEqual(f.calls(), [], "no validate call");
});

test("a check whose name breaks the rule exits 2 with validateHouseSpec's line before any stepper call", () => {
  const d = scratch();
  const f = fakeStepper();
  const out = join(d, "app");
  const r = run([checksSpec(d, [{ ...CHECK, name: "../x" }]), out, "--ui", "todo"], stepperEnv(f));
  assert.equal(r.status, 2, r.stdout + r.stderr);
  assert.deepEqual(problemLines(r.stdout), ["- checks[0]: name must match ^[a-z][a-z0-9_]{0,40}$"]);
  assert.ok(nothingWritten(out));
  assert.deepEqual(f.calls(), []);
});

test("checks the stepper rejects exit 2 with one - checks[i] line per problem, with the message, fix and see; nothing is written", () => {
  const d = scratch();
  const f = fakeStepper();
  const out = join(d, "app");
  const again = misspelled("again");
  again.steps.push({ action: "http_assert_status", description: "API: misspelled too", extra: { expectd: 200 } });
  const r = run([checksSpec(d, [misspelled(), again]), out, "--ui", "todo"], stepperEnv(f));
  assert.equal(r.status, 2, r.stdout + r.stderr);
  assert.deepEqual(problemLines(r.stdout), [
    `- checks[0] "smoke": steps[0].extra.store_ide_as unknown_param: todo_create has no param 'store_ide_as' \u2014 did you mean 'store_id_as'?; fix: use 'store_id_as'; see book block/todo_create`,
    `- checks[1] "again": steps[0].extra.store_ide_as unknown_param: todo_create has no param 'store_ide_as' \u2014 did you mean 'store_id_as'?; fix: use 'store_id_as'; see book block/todo_create`,
    `- checks[1] "again": steps[3].extra.expectd unknown_param: http_assert_status has no param 'expectd' \u2014 did you mean 'expected'?; fix: use 'expected'; see book block/http_assert_status`,
  ], "the missing_param that only follows from the misspelling is the same problem, so it is not a line of its own");
  assert.ok(nothingWritten(out));
  const calls = f.calls();
  assert.equal(calls.length, 1, "one validate call for every check");
  assert.equal(calls[0]!.site, true, "the app's own site is installed where the stepper validates");
  const sent = Object.values(calls[0]!.workflows);
  assert.deepEqual(sent.map((w) => (w as { name: string }).name), ["todo — check: smoke", "todo — check: again"]);
  assert.deepEqual(Object.keys(calls[0]!.workflows).map((p) => p.split("/").at(-1)), ["todo_check_smoke.json", "todo_check_again.json"]);
});

test("a stepper that cannot be run exits 3 with GATE FAILED (stepper validate) and writes nothing", () => {
  const d = scratch();
  const garbage = fakeStepper("garbage");
  const missing = { dir: join(d, "no-such-checkout"), python: garbage.python };
  for (const [what, f] of [["a missing STEPPER_DIR", missing], ["a validator that prints no report", garbage]] as const) {
    const out = join(d, "app");
    const r = run([checksSpec(d, [CHECK]), out, "--ui", "todo"], stepperEnv(f));
    assert.equal(r.status, 3, `${what}: ${r.stdout}${r.stderr}`);
    assert.match(r.stderr, /^GATE FAILED \(stepper validate\): \S/m, what);
    assert.ok(nothingWritten(out), what);
  }
  assert.equal(garbage.calls().length, 1, "the missing checkout is refused before Python runs");
});

test("valid checks are written into the app's stepper site before the gate runs", () => {
  const d = scratch();
  const f = fakeStepper();
  const out = join(d, "app");
  const r = run([checksSpec(d, [CHECK]), out, "--ui", "todo"], stepperEnv(f));
  assert.equal(r.status, 3, r.stdout + r.stderr);
  assert.match(r.stderr, /^GATE FAILED \(npm install\)/m, "the build went on to the gate");
  const file = join(out, "stepper-site", "stepper", "sites", "todo", "workflows", "todo_check_smoke.json");
  assert.deepEqual(JSON.parse(readFileSync(file, "utf8")), { name: "todo — check: smoke", description: CHECK.description, steps: CHECK.steps });
  assert.equal(f.calls().length, 1);
});

test("a spec without checks never runs the stepper, even with --ui and no stepper at all", () => {
  const d = scratch();
  const f = fakeStepper("garbage");
  const out = join(d, "app");
  const r = run([todos, out, "--ui", "todo"], stepperEnv({ dir: join(d, "no-such-checkout"), python: f.python }));
  assert.equal(r.status, 3, r.stdout + r.stderr);
  assert.match(r.stderr, /^GATE FAILED \(npm install\)/m);
  assert.deepEqual(f.calls(), []);
  assert.ok(!readdirSync(join(out, "stepper-site", "stepper", "sites", "todo", "workflows")).some((n) => n.includes("_check_")));
});

test("a custom file that exports a handler the spec does not declare fails the gate before npm install", () => {
  const d = scratch();
  const out = join(d, "app");
  const spec = join(__dirname, "..", "..", "examples", "business", "helpdesk.spec.json");
  mkdirSync(join(out, "src", "server"), { recursive: true });
  writeFileSync(join(out, "src", "server", "ticket.custom.ts"), "export async function escalate(row: unknown) { return row; }\nexport async function cancel(row: unknown) { return row; }\n");
  const r = run([spec, out]);
  assert.equal(r.status, 3, r.stdout + r.stderr);
  assert.match(r.stderr, /^GATE FAILED \(custom exports\):\n- src\/server\/ticket\.custom\.ts exports cancel/m);
  assert.ok(!existsSync(join(out, "node_modules")), "npm install never ran");
});

test("edit: a valid patch prints its changes and rewrites the spec; a refused one exits 2 and leaves it", () => {
  const d = scratch();
  const spec = join(d, "spec.json");
  writeFileSync(spec, readFileSync(join(__dirname, "..", "..", "examples", "business", "helpdesk.spec.json")));
  const original = readFileSync(spec, "utf8");
  const edit = (patch: unknown, ...extra: string[]) => {
    const p = join(d, "patch.json");
    writeFileSync(p, JSON.stringify(patch));
    const r = spawnSync(process.execPath, [join(__dirname, "edit.js"), spec, p, ...extra], { encoding: "utf8" });
    return { status: r.status, out: r.stdout + r.stderr };
  };
  const bad = edit({ ops: [{ op: "remove", path: "/resources/Tickets" }] });
  assert.equal(bad.status, 2, bad.out);
  assert.match(bad.out, /^- ops\[0\] remove \/resources\/Tickets: /m);
  assert.equal(readFileSync(spec, "utf8"), original);
  const cancel = [{ op: "add", path: "/resources/Ticket/stateMachine/transitions/-", value: { name: "cancel", from: ["open"], to: "closed" } }];
  const dry = edit(cancel, "--dry-run");
  assert.equal(dry.status, 0, dry.out);
  assert.equal(readFileSync(spec, "utf8"), original, "--dry-run writes nothing");
  const done = edit(cancel);
  assert.equal(done.status, 0, done.out);
  assert.match(done.out, /^\+ \/resources\/Ticket\/stateMachine\/transitions\/cancel$/m);
  assert.ok(readFileSync(spec, "utf8").includes('"cancel"'));
});
