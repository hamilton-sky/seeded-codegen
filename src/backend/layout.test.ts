import { test } from "node:test";
import { strict as assert } from "node:assert";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { checkLayout, describe, KEEP, MANIFEST } from "./layout";

const sha = (text: string): string => createHash("sha256").update(text).digest("hex");

/** A temp app folder with the given files and a manifest listing `generated` with their hashes. */
function app(generated: Record<string, string>, other: Record<string, string> = {}, manifest = true): string {
  const dir = mkdtempSync(join(tmpdir(), "layout-test-"));
  process.on("exit", () => rmSync(dir, { recursive: true, force: true }));
  for (const [path, text] of Object.entries({ ...generated, ...other })) {
    mkdirSync(dirname(join(dir, path)), { recursive: true });
    writeFileSync(join(dir, path), text);
  }
  if (manifest) {
    const files = Object.fromEntries(Object.entries(generated).map(([p, t]) => [p, sha(t)]));
    writeFileSync(join(dir, MANIFEST), JSON.stringify({ generator: "seeded-codegen", files }));
  }
  return dir;
}

const GEN = { "package.json": "{}\n", "src/server/app.ts": "export {};\n", "src/db/schema.ts": "export {};\n" };

test("a freshly generated app is clean", () => {
  assert.deepEqual(checkLayout(app(GEN)), []);
});

test("custom files, kept paths, the keep file and tool output are allowed", () => {
  const dir = app(GEN, {
    "src/server/todo.custom.ts": "export {};\n",
    "notes/README.md": "mine\n",
    [KEEP]: "# mine\nnotes/README.md\n",
    "node_modules/x/index.js": "",
    "dist/web/index.html": "",
    "drizzle/0000_init.sql": "",
    "package-lock.json": "{}",
    "tsconfig.tsbuildinfo": "",
  });
  assert.deepEqual(checkLayout(dir), []);
});

test("a hand edit to a generated file is reported", () => {
  const dir = app(GEN);
  writeFileSync(join(dir, "src/server/app.ts"), "export const hacked = 1;\n");
  assert.deepEqual(checkLayout(dir), [{ kind: "edited", path: "src/server/app.ts" }]);
});

test("a kept path may be edited", () => {
  const dir = app(GEN, { [KEEP]: "src/server/app.ts\n" });
  writeFileSync(join(dir, "src/server/app.ts"), "export const mine = 1;\n");
  assert.deepEqual(checkLayout(dir), []);
});

test("a stray file is reported, also one nested inside an ignored name below the top level", () => {
  const dir = app(GEN, { "src/server/extra.ts": "export {};\n", "src/dist/x.ts": "" });
  assert.deepEqual(checkLayout(dir), [
    { kind: "stray", path: "src/dist/x.ts" },
    { kind: "stray", path: "src/server/extra.ts" },
  ]);
});

test("a generated file missing from disk is reported", () => {
  const dir = app(GEN);
  rmSync(join(dir, "src/db/schema.ts"));
  assert.deepEqual(checkLayout(dir), [{ kind: "missing", path: "src/db/schema.ts" }]);
});

test("no manifest, or a broken one, is a problem and nothing else is checked", () => {
  assert.deepEqual(checkLayout(app(GEN, {}, false)), [{ kind: "no-manifest" }]);
  const dir = app(GEN);
  writeFileSync(join(dir, MANIFEST), "{not json");
  const [p] = checkLayout(dir);
  assert.equal(p?.kind, "bad-manifest");
  writeFileSync(join(dir, MANIFEST), JSON.stringify({ generator: "seeded-codegen", files: { "a.ts": "nothex" } }));
  assert.equal(checkLayout(dir)[0]?.kind, "bad-manifest");
});

test("every problem has a `- ` line naming the way on", () => {
  for (const p of [
    { kind: "no-manifest" },
    { kind: "bad-manifest", why: "x" },
    { kind: "edited", path: "a.ts" },
    { kind: "missing", path: "a.ts" },
    { kind: "stray", path: "a.ts" },
  ] as const) {
    const line = describe(p);
    assert.ok(line.startsWith("- "), line);
  }
  assert.match(describe({ kind: "stray", path: "a.ts" }), /\.custom\.ts.*\.codegen-keep/);
});

test("the CLI exits 0 on a clean app, 5 with problems, 1 on usage", () => {
  const cli = join(__dirname, "check-layout.js");
  const run = (...args: string[]) => spawnSync(process.execPath, [cli, ...args], { encoding: "utf8" });
  const clean = run(app(GEN));
  assert.equal(clean.status, 0, clean.stdout + clean.stderr);
  assert.match(clean.stdout, /^ok: layout clean/);
  const dirty = run(app(GEN, { "stray.ts": "" }));
  assert.equal(dirty.status, 5);
  assert.match(dirty.stdout, /^- stray\.ts is not generated/);
  assert.equal(run().status, 1);
});
