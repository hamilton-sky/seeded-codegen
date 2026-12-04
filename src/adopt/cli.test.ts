import { test } from "node:test";
import { strict as assert } from "node:assert";
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { renderBackend } from "../backend/render";
import { buildApiModel } from "../model/api-model";

const cli = join(__dirname, "cli.js");
const FIXTURES = join(__dirname, "..", "..", "src", "adopt", "fixtures");

function run(args: string[]) {
  const r = spawnSync(process.execPath, ["--no-warnings", cli, ...args], { encoding: "utf8" });
  return { status: r.status, stdout: r.stdout, stderr: r.stderr };
}
function scratch(): string {
  const d = mkdtempSync(join(tmpdir(), "adopt-cli-"));
  process.on("exit", () => rmSync(d, { recursive: true, force: true }));
  return d;
}

test("no arguments, or both sources, or no --out: exit 1 with the usage line", () => {
  for (const args of [[], ["--db", "x.sqlite"], ["--db", "a", "--openapi", "b", "--out", "o.json"], ["--out", "o.json"], ["--schema", "s", "--openapi", "b", "--out", "o.json"], ["--wat"]]) {
    const r = run(args);
    assert.equal(r.status, 1, JSON.stringify(args));
    assert.match(r.stderr, /usage: adopt/);
  }
});

test("--db file.sqlite writes spec.json, the extended spec and the report", () => {
  const dir = scratch();
  const file = join(dir, "app.sqlite");
  const db = new DatabaseSync(file);
  db.exec(`CREATE TABLE notes (id INTEGER PRIMARY KEY, title VARCHAR(80) NOT NULL, body TEXT); CREATE VIEW v AS SELECT * FROM notes;`);
  db.close();
  const out = join(dir, "out", "spec.json");
  const r = run(["--db", file, "--out", out]);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  const spec = JSON.parse(readFileSync(out, "utf8"));
  assert.equal(spec.resources[0].name, "Note");
  assert.ok(existsSync(join(dir, "out", "adopt-report.md")));
  assert.match(readFileSync(join(dir, "out", "adopt-report.md"), "utf8"), /## Refused \(1\)/);
  const ext = JSON.parse(readFileSync(join(dir, "out", "spec.extended.json"), "utf8"));
  assert.deepEqual(ext.resources[0].id, { type: "integer" });
  assert.match(r.stdout, /Adopted 1 resource/);
});

test("--strict makes a refused table a refusal: exit 2, '- ' lines, the report still written", () => {
  const dir = scratch();
  const file = join(dir, "app.sqlite");
  const db = new DatabaseSync(file);
  db.exec(`CREATE TABLE notes (id TEXT PRIMARY KEY, title TEXT NOT NULL); CREATE TABLE heap (a TEXT);`);
  db.close();
  const out = join(dir, "spec.json");
  const r = run(["--db", file, "--out", out, "--strict"]);
  assert.equal(r.status, 2, r.stdout);
  assert.match(r.stdout, /^- heap: No primary key/m);
  assert.ok(existsSync(join(dir, "adopt-report.md")));
  assert.ok(!existsSync(out), "no spec.json for a refusal");
  assert.equal(run(["--db", file, "--out", out]).status, 0, "without --strict the other table is adopted");
});

test("nothing adoptable, a missing file, a bad document and an unreachable server are exit 2", () => {
  const dir = scratch();
  const empty = join(dir, "empty.sqlite");
  new DatabaseSync(empty).close();
  for (const args of [
    ["--db", empty, "--out", join(dir, "a.json")],
    ["--db", join(dir, "nope.sqlite"), "--out", join(dir, "b.json")],
    ["--openapi", join(dir, "nope.yaml"), "--out", join(dir, "c.json")],
    ["--db", "postgres://u:p@127.0.0.1:1/none", "--out", join(dir, "d.json")],
  ]) {
    const r = run(args);
    assert.equal(r.status, 2, `${args.join(" ")}: ${r.stdout}${r.stderr}`);
    assert.match(r.stdout, /^- /m);
  }
});

test("--openapi reads a YAML file", () => {
  const dir = scratch();
  const out = join(dir, "spec.json");
  const r = run(["--openapi", join(FIXTURES, "petstore30.yaml"), "--out", out]);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.deepEqual(JSON.parse(readFileSync(out, "utf8")).resources.map((x: { name: string }) => x.name), ["Pet", "Owner"]);
  writeFileSync(join(dir, "swagger.json"), JSON.stringify({ swagger: "2.0", info: { title: "x", version: "1" }, paths: {} }));
  assert.equal(run(["--openapi", join(dir, "swagger.json"), "--out", join(dir, "s.json")]).status, 2);
});

test("an adopted spec renders: the generator takes spec.json as a build input", () => {
  const dir = scratch();
  for (const name of ["library31.json", "petstore30.yaml"]) {
    const out = join(dir, `${name}.spec.json`);
    assert.equal(run(["--openapi", join(FIXTURES, name), "--out", out]).status, 0);
    const files = renderBackend(buildApiModel(JSON.parse(readFileSync(out, "utf8"))));
    assert.ok(files.has("src/server/app.ts"), name);
  }
});
