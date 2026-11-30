// Runs the compiled CLI offline: only the paths that stop before `npm install`.
import { test } from "node:test";
import { strict as assert } from "node:assert";
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { validateApiSpec, type ApiSpec } from "../http/spec";

const cli = join(__dirname, "build.js");

function run(args: string[]) {
  const r = spawnSync(process.execPath, [cli, ...args], { encoding: "utf8" });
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
