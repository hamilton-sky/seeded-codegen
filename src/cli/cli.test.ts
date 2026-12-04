// Spawns dist/cli/index.js (what `seeded-codegen` and `scg` run) and checks usage, exit codes and --json shapes. The old
// entry points (dist/backend/build.js, edit.js, check-layout.js) must print the same bytes for the same call.
import { test } from "node:test";
import { strict as assert } from "node:assert";
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const dist = join(__dirname, "..");
const repo = join(dist, "..");
const cli = join(__dirname, "index.js");

type Run = { status: number | null; stdout: string; stderr: string };
const node = (script: string, args: string[]): Run => {
  const r = spawnSync(process.execPath, [script, ...args], { encoding: "utf8" });
  return { status: r.status, stdout: r.stdout, stderr: r.stderr };
};
const scg = (...args: string[]): Run => node(cli, args);
const withDir = <T>(f: (dir: string) => T): T => {
  const dir = mkdtempSync(join(tmpdir(), "scg-cli-"));
  try {
    return f(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
};
const todos = (): string => readFileSync(join(repo, "examples", "http", "todos.spec.json"), "utf8");

test("no command: usage on stderr, exit 1; --help: usage on stdout, exit 0; unknown command: exit 1", () => {
  const none = scg();
  assert.equal(none.status, 1);
  assert.match(none.stderr, /usage: seeded-codegen <command>/);
  for (const name of ["init", "build", "edit", "check", "book", "topic", "lint", "adopt", "migrate", "gate", "mcp"]) assert.match(none.stderr, new RegExp(`^  ${name} `, "m"), name);
  const help = scg("--help");
  assert.equal(help.status, 0);
  assert.match(help.stdout, /usage: seeded-codegen/);
  const sub = scg("lint", "--help");
  assert.equal(sub.status, 0);
  assert.match(sub.stdout, /usage: lint <spec.json>/);
  const unknown = scg("frobnicate");
  assert.equal(unknown.status, 1);
  assert.match(unknown.stderr, /unknown command "frobnicate"/);
  assert.match(scg("--version").stdout, /^\d+\.\d+\.\d+/);
});

test("book, topic and schema", () => {
  assert.match(scg("book").stdout, /codegen: the book of this generator/);
  assert.match(scg("book", "start-here").stdout, /five rules/i);
  const json = JSON.parse(scg("book", "--json").stdout);
  assert.equal(json.id, null);
  assert.ok(json.chapters.some((c: { id: string }) => c.id === "start-here"));
  assert.match(scg("topic", "only", "a", "manager", "can", "approve").stdout, /^permissions\t/m);
  const hits = JSON.parse(scg("topic", "only a manager can approve", "--json").stdout);
  assert.equal(hits[0].id, "permissions");
  assert.equal(scg("topic").status, 1);
  assert.match(scg("topic", "zzzz").stdout, /nothing matches/);
  assert.equal(JSON.parse(scg("schema").stdout).type, "object");
});

test("lint: 0 clean, 2 errors, 6 for warnings under --strict, 1 for a bad call; --json is {ok, errors, warnings, info}", () =>
  withDir((dir) => {
    const clean = join(dir, "clean.json");
    writeFileSync(clean, todos());
    const r = scg("lint", clean, "--json");
    assert.equal(r.status, 0);
    const j = JSON.parse(r.stdout);
    assert.deepEqual(Object.keys(j).sort(), ["errors", "info", "ok", "warnings"]);
    assert.equal(j.ok, true);
    const warned = join(dir, "warned.json");
    writeFileSync(warned, readFileSync(join(repo, "targets", "inventory", "spec.json")));
    assert.equal(scg("lint", warned).status, 0, "warnings never block");
    assert.equal(scg("lint", warned, "--strict").status, 6);
    const bad = join(dir, "bad.json");
    writeFileSync(bad, "{ nope");
    const b = scg("lint", bad);
    assert.equal(b.status, 2);
    assert.match(b.stdout, /spec_not_json/);
    assert.equal(scg("lint").status, 1);
    assert.equal(scg("lint", clean, "--bogus").status, 1);
  }));

test("init writes spec.json, .codegen-keep and AGENTS.md; the spec lints clean; a second init is refused (2) unless --force", () =>
  withDir((dir) => {
    const app = join(dir, "app");
    const r = scg("init", app, "--json");
    assert.equal(r.status, 0);
    assert.deepEqual(JSON.parse(r.stdout).data.files, ["spec.json", ".codegen-keep", "AGENTS.md"]);
    for (const f of ["spec.json", ".codegen-keep", "AGENTS.md"]) assert.ok(existsSync(join(app, f)), f);
    assert.match(readFileSync(join(app, "AGENTS.md"), "utf8"), /book start-here/);
    assert.equal(scg("lint", join(app, "spec.json")).status, 0);
    const again = scg("init", app);
    assert.equal(again.status, 2);
    assert.match(again.stdout, /exists already/);
    assert.equal(scg("init", app, "--force").status, 0);
    assert.equal(scg("init").status, 1);
  }));

test("build: usage and a refused spec print the old build.js's bytes, with its exit codes", () =>
  withDir((dir) => {
    const old = join(dist, "backend", "build.js");
    const bad = join(dir, "bad.json");
    writeFileSync(bad, '{"resources":[{"name":"x"}]}');
    const notJson = join(dir, "notjson.json");
    writeFileSync(notJson, "{ nope");
    const out = join(dir, "out");
    for (const args of [[], [bad], [bad, out], [bad, out, "--ui", "Bad Name"], [notJson, out], [join(dir, "missing.json"), out], [bad, out, "--backend", "nope"], [bad, out, "--force", "--force"]]) {
      const a = node(old, args);
      const b = scg("build", ...args);
      assert.deepEqual(b, a, `build ${args.join(" ")}`);
    }
    assert.equal(scg("build", bad, out).status, 2);
    assert.equal(scg("build").status, 1);
    const j = JSON.parse(scg("build", bad, out, "--json").stdout);
    assert.equal(j.ok, false);
    assert.equal(j.exit, 2);
    assert.match(j.stdout[0], /^- resources\[0\]/);
  }));

test("edit: the dry run, the write and a refusal print the old edit.js's bytes", () =>
  withDir((dir) => {
    const old = join(dist, "backend", "edit.js");
    const spec = join(dir, "spec.json");
    const patch = join(dir, "patch.json");
    const refused = join(dir, "refused.json");
    writeFileSync(spec, todos());
    writeFileSync(patch, JSON.stringify([{ op: "add", path: "/resources/Todo/fields/-", value: { name: "notes", type: "string" } }]));
    writeFileSync(refused, JSON.stringify([{ op: "remove", path: "/resources/Nope" }]));
    for (const args of [[spec, patch, "--dry-run"], [spec, refused], [spec, join(dir, "none.json")], [join(dir, "none.json"), patch], [spec]]) {
      assert.deepEqual(scg("edit", ...args), node(old, args), `edit ${args.join(" ")}`);
    }
    assert.equal(readFileSync(spec, "utf8"), todos(), "a dry run and a refusal leave the spec alone");
    const applied = scg("edit", spec, patch);
    assert.equal(applied.status, 0);
    assert.match(applied.stdout, /\+ \/resources\/Todo\/fields\/notes/);
    assert.ok(JSON.parse(readFileSync(spec, "utf8")).resources[0].fields.some((f: { name: string }) => f.name === "notes"));
    assert.equal(scg("edit", spec, refused).status, 2);
  }));

test("check: an app folder with no manifest, and a folder that is not one, are exit 5 with check-layout.js's bytes", () =>
  withDir((dir) => {
    const old = join(dist, "backend", "check-layout.js");
    for (const args of [[dir], [join(dir, "nope")]]) assert.deepEqual(scg("check", ...args), node(old, args), `check ${args.join(" ")}`);
    assert.equal(scg("check", dir).status, 5);
    assert.equal(scg("check").status, 1, "usage");
    const j = JSON.parse(scg("check", dir, "--json").stdout);
    assert.equal(j.exit, 5);
    assert.equal(j.ok, false);
    assert.ok(j.data.problems.length > 0);
  }));

// The packages other work packages add: until they are merged, the commands answer "not yet" (exit 1); once they are,
// they do their own job, which their own tests cover.
test("adopt, migrate and gate: not-yet outcomes (or the real thing once merged)", () =>
  withDir((dir) => {
    const spec = join(dir, "spec.json");
    writeFileSync(spec, todos());
    const adopt = scg("adopt", "--db", join(dir, "none.sqlite"), "--out", join(dir, "out.json"), "--json");
    if (existsSync(join(dist, "adopt", "db.js"))) assert.equal(adopt.status, 2, "a database that is not there is refused");
    else {
      assert.equal(adopt.status, 1);
      assert.equal(JSON.parse(adopt.stdout).notYet, "adopt_db");
    }
    const plan = scg("migrate", "plan", dir, "--spec", spec, "--json");
    if (existsSync(join(dist, "migrate", "plan.js"))) assert.ok([1, 7].includes(plan.status ?? -1), "no applied spec to plan against");
    else assert.equal(JSON.parse(plan.stdout).notYet, "migrate_plan");
    const gate = scg("gate", dir, "--json");
    if (existsSync(join(dist, "finish", "index.js"))) assert.ok([0, 1, 6].includes(gate.status ?? -1));
    else {
      assert.equal(gate.status, 1);
      assert.equal(JSON.parse(gate.stdout).notYet, "gate");
    }
    assert.equal(scg("adopt").status, 1);
    assert.equal(scg("adopt", "--db", "a", "--openapi", "b").status, 1);
    assert.equal(scg("migrate").status, 1);
    assert.equal(scg("migrate", "plan", dir).status, 1);
    assert.equal(scg("gate").status, 1);
  }));
