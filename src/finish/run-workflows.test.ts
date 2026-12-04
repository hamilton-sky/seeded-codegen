// findWorkflows and runWorkflows with a fake trial/stepper.mjs runner: which files are run, in which order, and how its
// verdict lines and the stepper's CI summaries become Failures.
import { test } from "node:test";
import { strict as assert } from "node:assert";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Runner } from "./exec";
import { findWorkflows, GateSetupError, parseVerdicts, runWorkflows } from "./run-workflows";

const dirs: string[] = [];
process.on("exit", () => { for (const d of dirs) rmSync(d, { recursive: true, force: true }); });
const tmp = (): string => { const d = mkdtempSync(join(tmpdir(), "finish-wf-")); dirs.push(d); return d; };

/** An app folder whose stepper site is `site`, with these workflow file names. */
function app(site: string, names: string[]): string {
  const dir = tmp();
  const wf = join(dir, "stepper-site", "stepper", "sites", site, "workflows");
  mkdirSync(wf, { recursive: true });
  for (const n of names) writeFileSync(join(wf, n), "{}");
  return dir;
}

test("findWorkflows: the smoke first, then the checks by name; other files in the folder are not run", () => {
  const dir = app("shop", ["shop_check_b.json", "notes.txt", "shop_smoke.json", "shop_check_a.json", "other_smoke.json", "shop_checkout.json"]);
  const found = findWorkflows(dir);
  assert.deepEqual(found.map((f) => [f.stem, f.role]), [["shop_smoke", "smoke"], ["shop_check_a", "check"], ["shop_check_b", "check"]]);
  assert.ok(found.every((f) => f.site === "shop" && f.path.endsWith(`${f.stem}.json`)));
  assert.deepEqual(findWorkflows(tmp()), [], "an app with no stepper site has none");
});

test("parseVerdicts reads passed, failed and invalid lines", () => {
  const v = parseVerdicts(["noise", "a_smoke: passed", "a_check_x: failed (1 failed of 3 steps; first: step 2)", "a_check_y: invalid", "  steps[0].extra.bad unknown_param: nope; fix: remove it", "  warning x y: z", "1 passed, 2 failed"].join("\n"));
  assert.deepEqual(v.passed, ["a_smoke"]);
  assert.equal(v.failed.get("a_check_x"), "1 failed of 3 steps; first: step 2");
  assert.deepEqual(v.invalid.get("a_check_y"), ["steps[0].extra.bad unknown_param: nope; fix: remove it", "warning x y: z"]);
});

function fakeRun(output: string, o: { code?: number; timedOut?: boolean } = {}): { run: Runner; calls: { args: string[]; env: NodeJS.ProcessEnv }[] } {
  const calls: { args: string[]; env: NodeJS.ProcessEnv }[] = [];
  return { calls, run: async (_cmd, args, { env }) => { calls.push({ args, env }); return { code: o.code ?? 0, signal: null, output, timedOut: o.timedOut ?? false }; } };
}

test("the stepper is run once with --sandbox over the smoke and every check; nothing fails when everything passes", async () => {
  const dir = app("shop", ["shop_smoke.json", "shop_check_a.json"]);
  const f = fakeRun("shop_smoke: passed\nshop_check_a: passed\n2 passed, 0 failed\n");
  const r = await runWorkflows(dir, { run: f.run, stepperScript: "/x/trial/stepper.mjs", stepperDir: "/the/stepper", python: "/py", browser: "/chrome", ciDir: tmp() });
  assert.deepEqual([r.ran, r.passed, r.failures], [2, 2, []]);
  assert.equal(f.calls.length, 1);
  assert.deepEqual(f.calls[0]!.args.slice(0, 3), ["/x/trial/stepper.mjs", "run", "--sandbox"]);
  assert.ok(f.calls[0]!.args[4]!.endsWith("shop_smoke.json") && f.calls[0]!.args[5]!.endsWith("shop_check_a.json"));
  assert.equal(f.calls[0]!.env.STEPPER_DIR, "/the/stepper");
  assert.equal(f.calls[0]!.env.STEPPER_PYTHON, "/py");
  assert.equal(f.calls[0]!.env.BROWSER_EXECUTABLE_PATH, "/chrome");
});

test("a failed check names its first bad step from the CI summary; the smoke's failure is the generator's", async () => {
  const dir = app("shop", ["shop_smoke.json", "shop_check_a.json", "shop_check_b.json"]);
  const ci = tmp();
  writeFileSync(join(ci, "02-shop_check_a.json"), JSON.stringify({ steps: [
    { description: "Create", action: "shop_create", status: "passed", error: null },
    { description: "API: refuses an empty order", action: "http_assert_status", status: "failed", error: "expected 422, got 201\nmore" },
  ] }));
  writeFileSync(join(ci, "01-shop_smoke.json"), JSON.stringify({ steps: [{ description: "Open the list", action: "shop_open_list", status: "failed", error: "no row" }] }));
  const f = fakeRun("shop_smoke: failed (1 failed of 4 steps)\nshop_check_a: failed (1 failed of 2 steps)\nshop_check_b: passed\n1 passed, 2 failed\n", { code: 1 });
  const r = await runWorkflows(dir, { run: f.run, stepperScript: "/x/trial/stepper.mjs", ciDir: ci });
  assert.equal(r.failures.length, 2);
  const [smoke, check] = r.failures as [typeof r.failures[0], typeof r.failures[0]];
  assert.deepEqual([smoke.kind, smoke.owner, smoke.step], ["workflow", "generator", '1 "Open the list" (shop_open_list)']);
  assert.deepEqual([check.kind, check.owner, check.chapter], ["check", "spec", "checks"]);
  assert.equal(check.step, '2 "API: refuses an empty order" (http_assert_status)');
  assert.match(check.message, /expected 422, got 201$/);
});

test("a check that does not validate is a spec failure with the validator's lines", async () => {
  const dir = app("shop", ["shop_smoke.json", "shop_check_a.json"]);
  const f = fakeRun("refusing to run: shop_check_a does not validate on /s: steps[0] bad\nshop_check_a: invalid\n  steps[0].action unknown_action: no such block; fix: use shop_create\n", { code: 2 });
  const r = await runWorkflows(dir, { run: f.run, stepperScript: "/x/trial/stepper.mjs", ciDir: tmp() });
  assert.equal(r.failures.length, 1);
  assert.equal(r.failures[0]!.owner, "spec");
  assert.match(r.failures[0]!.message, /does not validate on the stepper: steps\[0\]\.action unknown_action/);
});

test("a failing step on the custom-action block is the person's; a timeout is a boot failure; no verdict at all is a setup error", async () => {
  const dir = app("shop", ["shop_check_a.json"]);
  const ci = tmp();
  writeFileSync(join(ci, "01-shop_check_a.json"), JSON.stringify({ steps: [{ description: "Archive it", action: "shop_action", status: "failed", error: "501" }] }));
  const custom = await runWorkflows(dir, { run: fakeRun("shop_check_a: failed (x)\n", { code: 1 }).run, stepperScript: "/x/trial/stepper.mjs", ciDir: ci });
  assert.equal(custom.failures[0]!.owner, "custom");
  const slow = await runWorkflows(dir, { run: fakeRun("", { timedOut: true }).run, stepperScript: "/x/trial/stepper.mjs", ciDir: ci, timeoutMs: 120_000 });
  assert.deepEqual([slow.failures[0]!.kind, slow.failures[0]!.owner], ["boot", "generator"]);
  assert.match(slow.failures[0]!.message, /within 2 minutes/);
  await assert.rejects(runWorkflows(dir, { run: fakeRun("STEPPER_DIR is not a directory\n", { code: 2 }).run, stepperScript: "/x/trial/stepper.mjs", ciDir: ci }), (e) => e instanceof GateSetupError && /gave no verdict \(exit 2\)/.test(e.message));
});

test("an app with no stepper site runs nothing", async () => {
  const f = fakeRun("");
  assert.deepEqual(await runWorkflows(tmp(), { run: f.run }), { ran: 0, passed: 0, failures: [] });
  assert.equal(f.calls.length, 0);
});
