// The gate end to end with fakes for the two things that need a machine (the stepper run and the screenshot tool), and the
// command's exit codes against the real compiled gate.js.
import { test } from "node:test";
import { strict as assert } from "node:assert";
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Runner } from "./exec";
import { finishGate } from "./index";
import { cellLabel, longSamples } from "./screenshots";
import type { StartedApp } from "./start-app";

const dirs: string[] = [];
process.on("exit", () => { for (const d of dirs) rmSync(d, { recursive: true, force: true }); });
const tmp = (): string => { const d = mkdtempSync(join(tmpdir(), "finish-gate-")); dirs.push(d); return d; };

const LONG = "L".repeat(160);
/** A generated-looking app: manifest, ui-pages.json with a long sample, a stepper site with a smoke and a check. */
function generatedApp(): string {
  const dir = join(tmp(), "app");
  const wf = join(dir, "stepper-site", "stepper", "sites", "shop", "workflows");
  mkdirSync(wf, { recursive: true });
  writeFileSync(join(wf, "shop_smoke.json"), "{}");
  writeFileSync(join(wf, "shop_check_a.json"), "{}");
  writeFileSync(join(dir, ".codegen-manifest.json"), JSON.stringify({ generator: "seeded-codegen", files: { "src/server/main.ts": "0".repeat(64) } }));
  writeFileSync(join(dir, "ui-pages.json"), JSON.stringify({ pages: [], samples: [], longSamples: [{ resource: "items", body: { name: LONG } }] }));
  mkdirSync(join(dir, "src", "web", "ui"), { recursive: true });
  writeFileSync(join(dir, "src/web/ui/theme.ts"), 'export const THEME = {\n  "id": "terminal",\n};\n');
  writeFileSync(join(dir, "src/web/ui/index.tsx"), 'import { x } from "shadcn";\n');
  return dir;
}

const fakeApp = (): { start: () => Promise<StartedApp>; started: () => number; stopped: () => number } => {
  let started = 0, stopped = 0;
  return {
    start: async () => { started++; return { base: "http://127.0.0.1:1", port: 1, kind: "typescript", pid: 1, stop: async () => { stopped++; }, output: () => "" }; },
    started: () => started, stopped: () => stopped,
  };
};

/** Fake trial/stepper.mjs: all workflows pass. */
const stepperOk: Runner = async () => ({ code: 0, signal: null, output: "shop_smoke: passed\nshop_check_a: passed\n2 passed, 0 failed\n", timedOut: false });

/** Fake tools/screenshots.py: writes the probes file with these violations, prints the way the tool does. */
function shotsTool(violations: object[], code = violations.length ? 3 : 0): { run: Runner; calls: string[][] } {
  const calls: string[][] = [];
  return {
    calls,
    run: async (_py, args) => {
      calls.push(args);
      const probes = args[args.indexOf("--probes") + 1]!;
      writeFileSync(probes, JSON.stringify({ violations: violations.map((v) => ({ ...v, png: "p.png", viewport: args[args.indexOf("--viewport") + 1] })) }));
      return { code, signal: null, output: "4 screenshots\n", timedOut: false };
    },
  };
}

const headingViolation = { rule: "heading-uuid", resource: "items", page: "items-detail", mode: "light", detail: "the h1 shows an id", text: "Item: a7c1a9ff-7233" };

test("a clean app: the smoke, the checks and every (profile, viewport) run pass, each with its own app, all stopped", async () => {
  const dir = generatedApp();
  const app = fakeApp();
  const tool = shotsTool([]);
  const r = await finishGate(dir, { outDir: join(tmp(), "evidence"), workflows: { run: stepperOk, stepperScript: "/x/trial/stepper.mjs", ciDir: tmp() }, shots: { run: tool.run, start: app.start } });
  assert.equal(r.ok, true);
  assert.equal(r.exit, undefined);
  assert.deepEqual(r.lines, ["finish gate: ok"]);
  assert.deepEqual(r.report, { ok: true, rounds: 1, failures: [] });
  assert.equal(tool.calls.length, 4, "default and long, desktop and phone");
  assert.deepEqual(tool.calls.map((a) => [a[a.indexOf("--profile") + 1], a[a.indexOf("--viewport") + 1]]), [["default", "desktop"], ["default", "phone"], ["long", "desktop"], ["long", "phone"]]);
  assert.equal(app.started(), 4);
  assert.equal(app.stopped(), 4, "a fresh app per run, always stopped");
  assert.ok(tool.calls.every((a) => a[a.indexOf("--cell") + 1] === "shadcn/terminal"), "the cell is the kit and theme the app was built with");
});

test("a spec-owned probe failure exits 6 with a hint and a chapter; --viewports and --profiles narrow the runs; the report is kept", async () => {
  const dir = generatedApp();
  const out = join(tmp(), "evidence");
  const tool = shotsTool([headingViolation]);
  const r = await finishGate(dir, { outDir: out, round: 2, viewports: ["phone"], profiles: ["long"], skipWorkflows: true, shots: { run: tool.run, start: fakeApp().start } });
  assert.equal(r.ok, false);
  assert.equal(r.exit, 6);
  assert.equal(tool.calls.length, 1);
  const f = r.report!.failures;
  assert.equal(f.length, 1);
  assert.deepEqual([f[0]!.owner, f[0]!.kind, f[0]!.chapter], ["spec", "probe", "layout"]);
  assert.ok(f[0]!.hint && f[0]!.screenshot!.endsWith("shots/long/phone/p.png"), f[0]!.screenshot);
  assert.equal(r.report!.rounds, 2);
  assert.ok(existsSync(join(out, "report.2.json")));
  assert.match(r.lines!.join("\n"), /1 failure\(s\): 1 spec, 0 generator, 0 custom/);
});

test("workflow and probe failures come together; the generator's are in the report but not spec-owned", async () => {
  const dir = generatedApp();
  const stepper: Runner = async () => ({ code: 1, signal: null, output: "shop_smoke: failed (1 failed of 4 steps)\nshop_check_a: passed\n", timedOut: false });
  const r = await finishGate(dir, { outDir: join(tmp(), "e"), viewports: ["desktop"], profiles: ["default"], workflows: { run: stepper, stepperScript: "/x/trial/stepper.mjs", ciDir: tmp() }, shots: { run: shotsTool([{ ...headingViolation, rule: "nav-landmark" }]).run, start: fakeApp().start } });
  assert.equal(r.exit, 6);
  assert.deepEqual(r.report!.failures.map((f) => [f.kind, f.owner]), [["workflow", "generator"], ["a11y", "generator"]]);
});

test("pages that were not captured are a generator-owned boot failure, and the pages that were are still judged", async () => {
  const dir = generatedApp();
  const tool = shotsTool([headingViolation], 1);
  const r = await finishGate(dir, { outDir: join(tmp(), "e"), viewports: ["phone"], profiles: ["default"], skipWorkflows: true, shots: { run: async (p, a, o) => ({ ...(await tool.run(p, a, o)), output: "3 screenshots\nnot captured (1):\n  items-menu-open-light: timeout\n" }), start: fakeApp().start } });
  assert.deepEqual(r.report!.failures.map((f) => [f.kind, f.owner]), [["boot", "generator"], ["probe", "spec"]]);
  assert.match(r.report!.failures[0]!.message, /items-menu-open-light: timeout/);
});

test("an app that will not start is a boot failure for that run, and the other runs still go", async () => {
  const dir = generatedApp();
  let n = 0;
  const tool = shotsTool([]);
  const r = await finishGate(dir, { outDir: join(tmp(), "e"), skipWorkflows: true, shots: { run: tool.run, start: async () => { if (n++ === 0) throw new Error("port in use"); return fakeApp().start(); } } });
  assert.equal(r.exit, 6);
  assert.equal(r.report!.failures.length, 1);
  assert.match(r.report!.failures[0]!.message, /did not start for the default profile at desktop: port in use/);
  assert.equal(tool.calls.length, 3);
});

test("the gate cannot run: not a generated app, no ui-pages.json, a tool that exits 2: exit 2 with a line, never a report", async () => {
  const bare = tmp();
  const a = await finishGate(bare);
  assert.deepEqual([a.ok, a.exit, a.report], [false, 2, undefined]);
  assert.match(a.lines![0]!, /^finish gate could not run: .*no \.codegen-manifest\.json/);
  const dir = generatedApp();
  rmSync(join(dir, "ui-pages.json"));
  const b = await finishGate(dir, { skipWorkflows: true });
  assert.match(b.lines![0]!, /ui-pages\.json is missing/);
  const c = await finishGate(generatedApp(), { skipWorkflows: true, outDir: join(tmp(), "e"), shots: { start: fakeApp().start, run: async () => ({ code: 2, signal: null, output: "bad input\n", timedOut: false }) } });
  assert.equal(c.exit, 2);
  assert.match(c.lines![0]!, /exited 2/);
});

test("cellLabel and longSamples read the app, and fall back when they cannot", () => {
  const dir = generatedApp();
  assert.equal(cellLabel(dir), "shadcn/terminal");
  assert.equal(cellLabel(tmp()), "app");
  assert.deepEqual(longSamples(dir), [{ resource: "items", body: { name: LONG } }]);
  assert.deepEqual(longSamples(tmp()), []);
});

// ---------- The command ----------

function cli(args: string[]): Promise<{ code: number | null; stdout: string; stderr: string }> {
  const { NODE_TEST_CONTEXT: _o, ...env } = process.env;
  return new Promise((res) => {
    const p = spawn(process.execPath, [join(__dirname, "gate.js"), ...args], { env, stdio: ["ignore", "pipe", "pipe"] });
    let stdout = "", stderr = "";
    p.stdout.on("data", (d) => (stdout += d));
    p.stderr.on("data", (d) => (stderr += d));
    p.on("close", (code) => res({ code, stdout, stderr }));
  });
}

test("gate.js: exit 0 when nothing is checked and nothing fails, with --json the report; exit 2 for a usage error or a folder that is not an app", async () => {
  const dir = generatedApp();
  const ok = await cli([dir, "--no-workflows", "--no-screenshots", "--json", "--out", join(tmp(), "e")]);
  assert.equal(ok.code, 0, ok.stderr);
  assert.deepEqual(JSON.parse(ok.stdout), { ok: true, rounds: 1, failures: [] });
  const plain = await cli([dir, "--no-workflows", "--no-screenshots", "--out", join(tmp(), "e")]);
  assert.equal(plain.stdout.trim(), "finish gate: ok");
  for (const args of [[], [dir, "--viewports", "tablet"], [dir, "--profiles", ""], [dir, "--nope"], [dir, "extra"], [dir, "--spec", "/no/such/spec.json"]]) {
    const r = await cli(args);
    assert.equal(r.code, 2, `${JSON.stringify(args)}: ${r.stdout}${r.stderr}`);
  }
  const notApp = await cli([tmp()]);
  assert.equal(notApp.code, 2);
  assert.match(notApp.stdout, /could not run/);
  const json = await cli([tmp(), "--json"]);
  assert.equal(json.code, 2);
  assert.ok(JSON.parse(json.stdout).error[0].includes("could not run"));
});

test("report files are never written inside the app (the layout check would call them stray)", async () => {
  const dir = generatedApp();
  await finishGate(dir, { skipWorkflows: true, shots: { run: shotsTool([]).run, start: fakeApp().start } });
  const evidence = join(dir, "..", "finish-app");
  assert.ok(existsSync(join(evidence, "report.1.json")));
  assert.ok(!existsSync(join(dir, "report.1.json")));
  assert.equal(JSON.parse(readFileSync(join(evidence, "report.1.json"), "utf8")).ok, true);
});
