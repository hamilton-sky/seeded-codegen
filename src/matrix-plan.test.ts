import { test } from "node:test";
import { strict as assert } from "node:assert";
import { spawnSync } from "node:child_process";
import { join } from "node:path";

// trial/matrix.mjs --dry-run prints the plan and builds nothing: the cell counts the roadmap promises.
const matrix = join(__dirname, "..", "trial", "matrix.mjs");
const dry = (...args: string[]) => spawnSync(process.execPath, [matrix, "--dry-run", ...args], { encoding: "utf8", env: { ...process.env, NODE_TEST_CONTEXT: "" } });

test("matrix --dry-run: the CI subset is 24 cells, 3 generator builds, 3 theme swaps, 12 runs", () => {
  const r = dry();
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /matrix \(ci\): 24 cells = 3 kit\(s\)/);
  assert.match(r.stdout, /3 generator build\(s\), 3 theme swap\(s\) \+ vite build, 12 screenshot run\(s\)/);
  assert.match(r.stdout, /panel-frame-ui: default \(generator\), terminal \(swap\)/);
  assert.match(r.stdout, /shadcn: default \(generator\), dark-compact \(swap\)/);
  assert.match(r.stdout, /mui: default \(generator\), paper \(swap\)/);
});

test("matrix --dry-run --subset full: 60 cells, 3 generator builds, 12 theme swaps, 30 runs", () => {
  const r = dry("--subset", "full");
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /matrix \(full\): 60 cells/);
  assert.match(r.stdout, /3 generator build\(s\), 12 theme swap\(s\) \+ vite build, 30 screenshot run\(s\)/);
});

test("matrix --dry-run: filters narrow the plan, and a bad value is a usage error", () => {
  assert.match(dry("--kit", "mui").stdout, /matrix \(ci\): 8 cells = 1 kit/);
  assert.equal(dry("--kit", "bootstrap").status, 2);
  assert.equal(dry("--subset", "some").status, 2);
  assert.equal(dry("--frobnicate").status, 2);
});

test("matrix --dry-run creates nothing", () => {
  const r = dry("--out", join(__dirname, "..", "out", "matrix-dry-run-should-not-exist"));
  assert.equal(r.status, 0);
  const { existsSync } = require("node:fs") as typeof import("node:fs");
  assert.equal(existsSync(join(__dirname, "..", "out", "matrix-dry-run-should-not-exist")), false);
});
