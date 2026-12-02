// trial/accept-backend.mjs offline: its --backend argument and target.json's "backend" key. The runner is copied into a
// scratch checkout whose dist/backend/build.js is a stand-in that records how it was called and fails, so nothing is
// installed or generated and no acceptance file runs.
import { test } from "node:test";
import { strict as assert } from "node:assert";
import { spawnSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const runner = join(__dirname, "..", "trial", "accept-backend.mjs");

/** A scratch checkout with the runner, a recording build.js and the given targets ({name: target.json value}). */
function checkout(targets: Record<string, unknown>): string {
  const root = mkdtempSync(join(tmpdir(), "accept-backend-test-"));
  process.on("exit", () => rmSync(root, { recursive: true, force: true }));
  mkdirSync(join(root, "trial"));
  copyFileSync(runner, join(root, "trial", "accept-backend.mjs"));
  mkdirSync(join(root, "dist", "backend"), { recursive: true });
  writeFileSync(
    join(root, "dist", "backend", "build.js"),
    `require("node:fs").appendFileSync(${JSON.stringify(join(root, "calls.log"))}, JSON.stringify(process.argv.slice(2)) + "\\n");\nprocess.exit(1);\n`,
  );
  writeFileSync(join(root, "spec.json"), JSON.stringify({ resources: [] }));
  writeFileSync(join(root, "acceptance.test.mjs"), 'import { test } from "node:test";\ntest("one", () => {});\n');
  for (const [name, target] of Object.entries(targets)) {
    mkdirSync(join(root, "targets", name), { recursive: true });
    writeFileSync(join(root, "targets", name, "target.json"), JSON.stringify(target));
  }
  return root;
}

const target = (extra: Record<string, unknown> = {}) => ({ spec: "spec.json", acceptance: "acceptance.test.mjs", ...extra });

function run(root: string, args: string[]) {
  const { NODE_TEST_CONTEXT: _outer, ...env } = process.env;
  const r = spawnSync(process.execPath, [join(root, "trial", "accept-backend.mjs"), ...args], { cwd: root, env, encoding: "utf8" });
  return { status: r.status, stdout: r.stdout, stderr: r.stderr };
}

/** The argument lists build.js was called with, in order. */
const calls = (root: string): string[][] =>
  existsSync(join(root, "calls.log")) ? readFileSync(join(root, "calls.log"), "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l) as string[]) : [];

test("--backend with a value other than typescript or python, none, or twice exits 1 naming the two backends, before it generates anything", () => {
  const root = checkout({ todo: target() });
  for (const args of [["--backend", "ruby"], ["--backend", "ruby", "todo"], ["--backend"], ["--backend", "python", "--backend", "typescript", "todo"]]) {
    const r = run(root, args);
    assert.equal(r.status, 1, `${args.join(" ")}: ${r.stdout}${r.stderr}`);
    assert.ok((r.stdout + r.stderr).includes("typescript") && (r.stdout + r.stderr).includes("python"), `${args.join(" ")}: ${r.stdout}${r.stderr}`);
    assert.doesNotMatch(r.stdout, /^todo: /m, "no target runs");
    assert.deepEqual(calls(root), [], "build.js is never called");
    assert.equal(existsSync(join(root, "out")), false, "nothing is generated");
  }
});

test("a target.json backend other than typescript or python is that target's error line, counted as failed; the others still run", () => {
  const root = checkout({ "zz-bad": target({ backend: "ruby" }), "zz-num": target({ backend: 5 }), "zz-ok": target() });
  const r = run(root, []);
  assert.equal(r.status, 1, r.stdout + r.stderr);
  for (const name of ["zz-bad", "zz-num"]) {
    const file = join(root, "targets", name, "target.json");
    assert.ok(r.stdout.split("\n").includes(`${file}: "backend" must be "typescript" or "python"`), r.stdout);
    assert.match(r.stdout, new RegExp(`^${name}: 0 passed, 1 failed$`, "m"));
  }
  assert.deepEqual(calls(root).map((c) => c[0]), [join(root, "spec.json")], "only zz-ok is generated");
  assert.match(r.stdout, /^zz-ok: 0 passed, 1 failed$/m, "zz-ok ran (its stand-in generation fails)");
  for (const dir of existsSync(join(root, "out")) ? readdirSync(join(root, "out")) : []) {
    assert.equal(existsSync(join(root, "out", dir, "zz-bad")), false, `nothing is generated for zz-bad under out/${dir}`);
  }
});

test('"backend": "python" builds that target with --backend python into out/accept-backend-python/; no key is TypeScript, as today', () => {
  const root = checkout({ "zz-py": target({ backend: "python" }), "zz-ts": target({ backend: "typescript" }), "zz-none": target() });
  run(root, []);
  assert.deepEqual(calls(root), [
    [join(root, "spec.json"), join(root, "out", "accept-backend", "zz-none", "app")],
    [join(root, "spec.json"), join(root, "out", "accept-backend-python", "zz-py", "app"), "--backend", "python"],
    [join(root, "spec.json"), join(root, "out", "accept-backend", "zz-ts", "app")],
  ]);
});

test("--backend given to the runner wins over target.json for every target", () => {
  const root = checkout({ "zz-py": target({ backend: "python" }), "zz-ts": target({ backend: "typescript" }) });
  run(root, ["--backend", "typescript"]);
  assert.deepEqual(calls(root), [
    [join(root, "spec.json"), join(root, "out", "accept-backend", "zz-py", "app")],
    [join(root, "spec.json"), join(root, "out", "accept-backend", "zz-ts", "app")],
  ]);
  rmSync(join(root, "calls.log"));
  run(root, ["--backend", "python", "zz-ts"]);
  assert.deepEqual(calls(root), [[join(root, "spec.json"), join(root, "out", "accept-backend-python", "zz-ts", "app"), "--backend", "python"]]);
});
