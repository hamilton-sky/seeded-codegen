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
  // The layout rotates: each kit sees both, and the next kit starts with the other one.
  assert.match(r.stdout, /panel-frame-ui: default\+sidebar \(generator\), terminal\+topbar \(swap\)/);
  assert.match(r.stdout, /shadcn: default\+topbar \(generator\), dark-compact\+sidebar \(swap\)/);
  assert.match(r.stdout, /mui: default\+sidebar \(generator\), paper\+topbar \(swap\)/);
});

test("matrix --dry-run --subset full: both layouts, 120 cells, 3 generator builds, 27 swaps, 60 runs", () => {
  const r = dry("--subset", "full");
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /matrix \(full\): 120 cells/);
  assert.match(r.stdout, /3 generator build\(s\), 27 theme swap\(s\) \+ vite build, 60 screenshot run\(s\)/);
  for (const layout of ["sidebar", "topbar"]) assert.match(r.stdout, new RegExp(`mui/paper/${layout}/phone`));
});

test("matrix --dry-run --layout keeps one layout, and a bad layout is a usage error", () => {
  assert.match(dry("--subset", "full", "--layout", "topbar").stdout, /matrix \(full\): 60 cells/);
  assert.equal(dry("--layout", "rail").status, 2);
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
