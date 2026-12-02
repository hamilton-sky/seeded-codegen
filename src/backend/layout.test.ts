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

const PY_GEN = { "package.json": "{}\n", "server/app.py": "x = 1\n", "server/models/todo.py": "y = 2\n", "migrations/env.py": "z = 3\n" };

test("a Python app: *_custom.py files are custom, and the Python tool output is ignored at any depth", () => {
  const dir = app(PY_GEN, {
    "server/todo_custom.py": "mine = 1\n",
    "server/models/x_custom.py": "mine = 2\n",
    ".venv/bin/python": "",
    ".venv/lib/python3.13/site-packages/x.py": "",
    "migrations/versions/abc123_schema.py": "",
    "server/__pycache__/app.cpython-313.pyc": "",
    "__pycache__/x.pyc": "",
    "tests/__pycache__/test_app.cpython-313-pytest-9.2.0.pyc": "",
    "server/stale.pyc": "",
    ".mypy_cache/3.13/x.json": "",
    ".ruff_cache/0.17.6/x": "",
    ".pytest_cache/v/cache/nodeids": "",
  });
  assert.deepEqual(checkLayout(dir), []);
});

test("a Python app: an edited generated file, a missing one and a stray one are still problems", () => {
  const dir = app(PY_GEN, { "server/extra.py": "stray = 1\n", "migrations/other.py": "" });
  writeFileSync(join(dir, "server/app.py"), "x = 2\n");
  rmSync(join(dir, "migrations/env.py"));
  assert.deepEqual(checkLayout(dir), [
    { kind: "stray", path: "migrations/other.py" },
    { kind: "edited", path: "server/app.py" },
    { kind: "stray", path: "server/extra.py" },
    { kind: "missing", path: "migrations/env.py" },
  ]);
});

test("a stray .py file's line suggests *_custom.py; every other line keeps its text", () => {
  assert.equal(
    describe({ kind: "stray", path: "server/extra.py" }),
    "- server/extra.py is not generated, not a *_custom.py file and not in .codegen-keep. Remove it, rename it to *_custom.py, or list it in .codegen-keep.",
  );
  assert.equal(
    describe({ kind: "stray", path: "src/server/extra.ts" }),
    "- src/server/extra.ts is not generated, not a *.custom.ts file and not in .codegen-keep. Remove it, rename it to *.custom.ts, or list it in .codegen-keep.",
  );
  assert.equal(
    describe({ kind: "edited", path: "server/app.py" }),
    "- server/app.py is a generated file and was edited by hand. Change the spec instead, move the code to a *.custom.ts file, or list the path in .codegen-keep to own it.",
  );
});

test("a folder named like Python tool output is still checked below the top level, except __pycache__", () => {
  const dir = app(PY_GEN, { "server/.venv/x.py": "", "server/migrations/versions/y.py": "" });
  assert.deepEqual(checkLayout(dir), [
    { kind: "stray", path: "server/.venv/x.py" },
    { kind: "stray", path: "server/migrations/versions/y.py" },
  ]);
});
