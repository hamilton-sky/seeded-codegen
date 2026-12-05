// trial/phase4/gate-signature.mjs: what makes two generator gate failures the same failure (the seeded runner stops its
// retry loop on a repeat). Run in a child Node: the compiled tests are CommonJS and cannot import a .mjs.
import { test } from "node:test";
import { strict as assert } from "node:assert";
import { spawnSync } from "node:child_process";
import { join } from "node:path";

const repo = join(__dirname, "..");
const mod = join(repo, "trial", "phase4", "gate-signature.mjs");

function sig(...outputs: string[]): { same: boolean; signatures: string[]; summary: string[] } {
  const code = `
    import { failureSummary, gateSignature } from ${JSON.stringify(mod)};
    const outs = JSON.parse(process.argv[1]);
    const signatures = outs.map(gateSignature);
    console.log(JSON.stringify({ same: signatures.every((s) => s === signatures[0]), signatures, summary: outs.map((o) => failureSummary(o)) }));
  `;
  const r = spawnSync(process.execPath, ["--input-type=module", "-e", code, JSON.stringify(outputs)], { cwd: repo, encoding: "utf8" });
  assert.equal(r.status, 0, r.stderr);
  return JSON.parse(r.stdout);
}

test("a failed node test is the same failure whatever its number, duration or path", () => {
  const a = "GATE FAILED (generated tests):\nnot ok 105 - Session: two overlapping creates at once, one wins\n  duration_ms: 31.3\n  location: '/tmp/a/test/app.test.ts:150:3'";
  const b = "GATE FAILED (generated tests):\nnot ok 106 - Session: two overlapping creates at once, one wins\n  duration_ms: 44.9\n  location: '/tmp/b/test/app.test.ts:152:3'";
  const x = sig(a, b);
  assert.ok(x.same);
  assert.match(x.summary[0]!, /generated tests: 1 failed: Session: two overlapping creates at once, one wins/);
});

test("a different failing test, or a different step, is a different failure", () => {
  assert.ok(!sig("GATE FAILED (generated tests):\nnot ok 1 - A: x", "GATE FAILED (generated tests):\nnot ok 1 - A: y").same);
  assert.ok(!sig("GATE FAILED (tsc):\nnot ok 1 - A: x", "GATE FAILED (generated tests):\nnot ok 1 - A: x").same);
  assert.ok(!sig("GATE FAILED (generated tests):\nnot ok 1 - A: x", "GATE FAILED (generated tests):\nnot ok 1 - A: x\nnot ok 2 - A: y").same, "one more failing test is a change");
});

test("pytest, tsc, mypy and ruff failures are told by what failed, not where it sits", () => {
  const py = (n: number): string => `GATE FAILED (pytest):\nFAILED tests/test_app.py::test_signup_unique[${n}] - assert 1 == 2\n1 failed in ${n}.0s`;
  assert.ok(sig(py(1), py(2)).same);
  const ts = (l: number): string => `GATE FAILED (tsc):\nsrc/server/x.custom.ts(${l},9): error TS2339: Property 'total' does not exist`;
  assert.ok(sig(ts(10), ts(40)).same);
  assert.ok(!sig(ts(10), "GATE FAILED (tsc):\nsrc/server/x.custom.ts(10,9): error TS2304: Cannot find name 'q'").same);
  const my = (l: number): string => `GATE FAILED (mypy):\nserver/routers/feedback.py:${l}: error: Module "server" has no attribute "rules"  [attr-defined]`;
  assert.ok(sig(my(12), my(13)).same);
  const ruff = (l: number): string => `GATE FAILED (ruff):\nF841 Local variable \`row\` is assigned to but never used\n  --> server/routers/reading.py:${l}:9\n`;
  assert.ok(sig(ruff(91), ruff(93)).same);
});

test("a failure that names nothing recognisable is compared by its first lines with the numbers blanked", () => {
  assert.ok(sig("GATE FAILED (generated tests): 1 failed after 12 ms", "GATE FAILED (generated tests): 1 failed after 99 ms").same);
  assert.ok(!sig("GATE FAILED (generated tests): 1 failed", "GATE FAILED (generated tests): everything failed").same);
});
