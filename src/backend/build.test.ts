// Runs the compiled CLI offline: only the paths that stop before `npm install`.
import { test } from "node:test";
import { strict as assert } from "node:assert";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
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
