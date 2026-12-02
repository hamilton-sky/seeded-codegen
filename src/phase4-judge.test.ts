// trial/phase4/judge.mjs, checked without the real trial/stepper.mjs, a browser or the network. PHASE4_STEPPER_MJS
// is a fake that prints the real one's lines and records its arguments, STEPPER_PYTHON a fake that writes the PNGs
// trial/screenshots.py would, and the app a fake whose npm scripts append their names to a log in the test's temp
// folder. Every judgement writes under a temp --out (spec.md § Interfaces, "Tests share no repo path").
import { test } from "node:test";
import { strict as assert } from "node:assert";
import { spawn } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, relative } from "node:path";

const repo = join(__dirname, "..");
const script = join(repo, "trial", "phase4", "judge.mjs");
const LONG = { timeout: 5 * 60 * 1000 };
const DEPS = ["express", "zod", "drizzle-orm", "@electric-sql/pglite", "react", "panel-frame-ui"];

const temps: string[] = [];
process.on("exit", () => { for (const d of temps) rmSync(d, { recursive: true, force: true }); });
function temp(prefix: string): string {
  const d = mkdtempSync(join(tmpdir(), prefix));
  temps.push(d);
  return d;
}

const read = (p: string) => readFileSync(p, "utf8");
const readJson = (p: string): any => JSON.parse(read(p));
const lines = (p: string): string[] => (existsSync(p) ? read(p).split("\n").filter(Boolean) : []);

/** Every file under dir, relative to it, sorted (folders end in /). */
function tree(dir: string): string[] {
  const out: string[] = [];
  const walk = (d: string) => {
    for (const e of readdirSync(d, { withFileTypes: true })) {
      const full = join(d, e.name);
      if (e.isDirectory()) { out.push(relative(dir, full) + "/"); walk(full); } else out.push(relative(dir, full));
    }
  };
  if (existsSync(dir)) walk(dir);
  return out.sort();
}

/** What renderWeb renders for target t from its reference spec: the stepper-site/ files and ui-pages.json. */
function reference(t: string): Map<string, string> {
  const { buildApiModel } = require(join(repo, "dist", "http", "generate.js"));
  const { renderWeb } = require(join(repo, "dist", "web", "render.js"));
  const own = join(repo, "targets", t, "spec.json");
  const specPath = existsSync(own) ? own : join(repo, readJson(join(repo, "targets", t, "target.json")).spec);
  const files: Map<string, string> = renderWeb(buildApiModel(readJson(specPath)), t);
  return new Map([...files].filter(([p]) => p === "ui-pages.json" || p.startsWith("stepper-site/")));
}
const pngs = (t: string): string[] => (JSON.parse(reference(t).get("ui-pages.json")!).pages as { resource: string; page: string }[])
  .flatMap((p) => ["light", "dark"].map((th) => `${p.resource}-${p.page}-${th}.png`)).sort();
const workflowsOf = (t: string): string[] => readdirSync(join(repo, "targets", t, "workflows"))
  .filter((f) => f.endsWith(".json")).map((f) => f.replace(/\.json$/, "")).sort();

interface AppOpts {
  build?: number | null; typecheck?: number | null; test?: number | null;
  deps?: string[]; nodeModules?: boolean; extra?: Record<string, string>;
}

/**
 * An app folder: package.json with `build`, `typecheck` and `test` scripts (null leaves one out) that append their
 * name to a log outside the app and exit with the given code, a `start` that appends `start` and answers `{}` on
 * PORT, and `deps` as dependencies.
 */
function fakeApp(o: AppOpts = {}): { app: string; log: string; events: () => string[] } {
  const root = temp("p4-judge-app-");
  const app = join(root, "app");
  const log = join(root, "events.log");
  mkdirSync(app);
  writeFileSync(join(root, "ev.cjs"), `require("node:fs").appendFileSync(${JSON.stringify(log)}, process.argv[2] + "\\n"); process.exit(Number(process.argv[3]));\n`);
  writeFileSync(join(root, "srv.cjs"), `require("node:fs").appendFileSync(${JSON.stringify(log)}, "start\\n");
require("node:http").createServer((q, r) => { r.setHeader("content-type", "application/json"); r.end("{}"); }).listen(Number(process.env.PORT), "127.0.0.1");
`);
  const scripts: Record<string, string> = { start: `node ${JSON.stringify(join(root, "srv.cjs"))}` };
  const ev = (name: string, code: number) => `echo ${name} says this went wrong && node ${JSON.stringify(join(root, "ev.cjs"))} ${name} ${code}`;
  for (const [name, code] of [["build", o.build ?? 0], ["typecheck", o.typecheck ?? 0], ["test", o.test ?? 0]] as const) {
    if (o[name] !== null) scripts[name] = ev(name, code as number);
  }
  const deps = Object.fromEntries((o.deps ?? DEPS).map((d) => [d, "1.0.0"]));
  writeFileSync(join(app, "package.json"), JSON.stringify({ name: "judged", private: true, scripts, dependencies: deps }, null, 2));
  writeFileSync(join(app, "server.js"), "// the app's source\n");
  if (o.nodeModules ?? true) mkdirSync(join(app, "node_modules"));
  for (const [rel, text] of Object.entries(o.extra ?? {})) {
    mkdirSync(dirname(join(app, rel)), { recursive: true });
    writeFileSync(join(app, rel), text);
  }
  return { app, log, events: () => lines(log) };
}

interface StepperOpts { fail?: string[]; refuse?: string; noTotals?: boolean; log?: string }

/**
 * A fake trial/stepper.mjs: prints `<workflow>: passed|failed (<why>)` and `<P> passed, <F> failed` as the real one
 * does (unless noTotals), exits 1 when any failed, or prints `refuse` and exits 2. Records its argv in calls.jsonl
 * and appends `workflows` to `log` when given.
 */
function fakeStepper(o: StepperOpts = {}): { path: string; calls: () => string[][] } {
  const dir = temp("p4-judge-stepper-");
  const file = join(dir, "stepper.mjs");
  const calls = join(dir, "calls.jsonl");
  writeFileSync(file, `import fs from "node:fs";
import path from "node:path";
const argv = process.argv.slice(2);
fs.appendFileSync(${JSON.stringify(calls)}, JSON.stringify(argv) + "\\n");
if (${JSON.stringify(o.log ?? null)}) fs.appendFileSync(${JSON.stringify(o.log ?? "")}, "workflows\\n");
if (${JSON.stringify(o.refuse ?? null)}) { console.error(${JSON.stringify(o.refuse ?? "")}); process.exit(2); }
let p = 0, f = 0;
for (const w of argv.filter((a) => a.endsWith(".json"))) {
  const name = path.basename(w).replace(/\\.json$/, "");
  if (${JSON.stringify(o.fail ?? [])}.includes(name)) { f++; console.log(name + ": failed (1 failed of 3 steps; first: click failed)"); }
  else { p++; console.log(name + ": passed"); }
}
if (!${JSON.stringify(o.noTotals ?? false)}) console.log(p + " passed, " + f + " failed");
process.exit(f ? 1 : 0);
`);
  return { path: file, calls: () => lines(calls).map((l) => JSON.parse(l)) };
}

/** A fake STEPPER_PYTHON for `screenshots.py <appDir> <base> <outDir>`: one PNG per page and theme of <appDir>/ui-pages.json. */
function fakePython(log?: string): { path: string; calls: () => string[][] } {
  const dir = temp("p4-judge-python-");
  const file = join(dir, "python");
  const calls = join(dir, "calls.jsonl");
  writeFileSync(file, `#!${process.execPath}
const fs = require("node:fs");
const path = require("node:path");
const argv = process.argv.slice(2);
fs.appendFileSync(${JSON.stringify(calls)}, JSON.stringify(argv) + "\\n");
if (${JSON.stringify(log ?? null)}) fs.appendFileSync(${JSON.stringify(log ?? "")}, "screenshots\\n");
const [, appDir, , outDir] = argv;
const { pages } = JSON.parse(fs.readFileSync(path.join(appDir, "ui-pages.json"), "utf8"));
fs.rmSync(outDir, { recursive: true, force: true });
fs.mkdirSync(outDir, { recursive: true });
for (const p of pages) for (const th of ["light", "dark"]) fs.writeFileSync(path.join(outDir, p.resource + "-" + p.page + "-" + th + ".png"), "png");
console.log(pages.length * 2 + " screenshots");
`);
  chmodSync(file, 0o755);
  return { path: file, calls: () => lines(calls).map((l) => JSON.parse(l)) };
}

/** A folder shaped like a stepper checkout with its http domain, for STEPPER_DIR. */
function fakeStepperDir(): string {
  const d = temp("p4-judge-stepperdir-");
  mkdirSync(join(d, "stepper", "domains", "http"), { recursive: true });
  writeFileSync(join(d, "stepper", "domains", "http", "register.py"), "# the stepper's http domain\n");
  return d;
}

interface Judged { status: number | null; out: string; stdout: string; outDir: string; judge: () => any }

function judge(args: string[], env: NodeJS.ProcessEnv = {}): Promise<{ status: number | null; stdout: string; out: string }> {
  const e: NodeJS.ProcessEnv = { ...process.env, ...env };
  delete e.NODE_TEST_CONTEXT;
  return new Promise((done) => {
    const p = spawn(process.execPath, [script, ...args], { cwd: repo, env: e, stdio: ["ignore", "pipe", "pipe"] });
    let stdout = "";
    let stderr = "";
    p.stdout.on("data", (d) => { stdout += d; });
    p.stderr.on("data", (d) => { stderr += d; });
    p.on("close", (status) => done({ status, stdout, out: stdout + stderr }));
  });
}

async function runJudge(arm: string, t: string, app: string, o: { stepper: { path: string }; python: { path: string }; stepperDir?: string }): Promise<Judged> {
  const outDir = join(temp("p4-judge-out-"), "out");
  const r = await judge(["--arm", arm, "--target", t, "--app", app, "--out", outDir], {
    PHASE4_STEPPER_MJS: o.stepper.path, STEPPER_PYTHON: o.python.path, STEPPER_DIR: o.stepperDir ?? fakeStepperDir(),
  });
  return { ...r, outDir, judge: () => readJson(join(outDir, "judge.json")) };
}
const lastLine = (s: string) => s.trim().split("\n").at(-1) ?? "";

for (const arm of ["plain", "seeded"]) {
  test(`--arm ${arm}: build runs first, ahead of every start and of the workflows; then the checks in order`, LONG, async () => {
    const a = fakeApp();
    const r = await runJudge(arm, "todo", a.app, { stepper: fakeStepper({ log: a.log }), python: fakePython(a.log) });
    assert.equal(r.status, 0, r.out);
    const ev = a.events();
    assert.equal(ev[0], "build", `the log begins with build: ${ev.join(", ")}`);
    assert.ok(ev.includes("start") && ev.includes("workflows"), ev.join(", "));
    const at = (n: string) => ev.indexOf(n);
    assert.ok(at("start") < at("workflows"), `acceptance starts the app before the workflows: ${ev.join(", ")}`);
    assert.ok(ev.slice(at("workflows"), at("screenshots")).includes("start"), `a fresh start for the screenshots: ${ev.join(", ")}`);
    assert.ok(at("screenshots") < at("typecheck") && at("typecheck") < at("test"), ev.join(", "));
    const j = r.judge();
    assert.equal(j.arm, arm);
    assert.equal(j.target, "todo");
    assert.equal(j.app, a.app);
    assert.equal(j.infra, false);
    assert.equal(typeof j.judgeSeconds, "number");
    assert.equal(j.acceptance.ran, true);
    assert.ok(j.acceptance.fail > 0, "an app answering {} fails the todo acceptance file");
    assert.equal(j.acceptance.ok, false);
    assert.ok(j.acceptance.reason, "a failing acceptance says why");
    assert.equal(j.reason, j.acceptance.reason, "the top-level reason is the first failing check's");
    assert.deepEqual(j.workflows, { ok: true, ran: true, passed: 1, failed: 0, reason: "",
      results: [{ workflow: "todo_lifecycle", passed: true, reason: "" }] });
    assert.deepEqual(j.fits, { ok: true, ran: true, missingDeps: [], reason: "",
      typecheck: { ok: true, reason: "" }, test: { ok: true, reason: "" }, build: { ok: true, reason: "" } });
    const n = pngs("todo").length;
    assert.equal(j.screenshots.expected, n);
    assert.equal(j.screenshots.taken, n);
    assert.equal(j.screenshots.ok, true);
    assert.deepEqual(j.screenshots.files.map((f: string) => relative(join(r.outDir, "screenshots"), f)).sort(), pngs("todo"));
    assert.equal(lastLine(r.stdout),
      `judge ${arm} todo: acceptance ${j.acceptance.pass}/${j.acceptance.pass + j.acceptance.fail}, workflows 1/1, fits yes, screenshots ${n}/${n}`);
  });
}

test("a failed build is recorded in fits.build and acceptance, workflows and screenshots still run", LONG, async () => {
  const a = fakeApp({ build: 1 });
  const stepper = fakeStepper({ log: a.log });
  const r = await runJudge("plain", "todo", a.app, { stepper, python: fakePython(a.log) });
  assert.equal(r.status, 0, r.out);
  const j = r.judge();
  assert.equal(j.fits.build.ok, false);
  assert.match(j.fits.build.reason, /build says this went wrong/, "the last lines of the build's output");
  assert.equal(j.fits.ok, false);
  assert.match(j.fits.reason, /build/);
  for (const k of ["acceptance", "workflows", "screenshots"]) assert.equal(j[k].ran, true, `${k} still ran`);
  assert.equal(stepper.calls().length, 1);
  for (const e of ["start", "workflows", "screenshots", "typecheck", "test"]) assert.ok(a.events().includes(e), e);
  assert.match(lastLine(r.stdout), /fits no/);
});

test("a folder with no package.json: every check fails with that reason, nothing starts, STEPPER_DIR untouched", LONG, async () => {
  const app = temp("p4-judge-nopkg-");
  writeFileSync(join(app, "notes.txt"), "not an app\n");
  const stepperDir = fakeStepperDir();
  const before = tree(stepperDir);
  const stepper = fakeStepper();
  const python = fakePython();
  const r = await runJudge("plain", "todo", app, { stepper, python, stepperDir });
  assert.equal(r.status, 0, r.out);
  const j = r.judge();
  for (const k of ["acceptance", "workflows", "fits", "screenshots"]) {
    assert.equal(j[k].ok, false, k);
    assert.equal(j[k].ran, false, k);
    assert.equal(j[k].reason, "no package.json", k);
  }
  for (const s of ["build", "typecheck", "test"]) assert.deepEqual(j.fits[s], { ok: false, reason: "no package.json" }, s);
  assert.equal(j.reason, "no package.json");
  assert.deepEqual([j.acceptance.pass, j.acceptance.fail], [0, 0]);
  assert.equal(j.workflows.passed, 0);
  assert.equal(j.workflows.failed, 1);
  assert.deepEqual(j.workflows.results, [{ workflow: "todo_lifecycle", passed: false, reason: "no package.json" }]);
  assert.equal(j.screenshots.taken, 0);
  assert.equal(j.screenshots.expected, pngs("todo").length);
  assert.deepEqual(stepper.calls(), [], "trial/stepper.mjs never ran");
  assert.deepEqual(python.calls(), [], "no screenshots");
  assert.deepEqual(tree(stepperDir), before, "STEPPER_DIR untouched");
  assert.deepEqual(tree(app), ["notes.txt"], "the folder is not written");
  assert.equal(lastLine(r.stdout), `judge plain todo: acceptance 0/0, workflows 0/1, fits no, screenshots 0/${pngs("todo").length}`);
});

for (const arm of ["plain", "seeded"]) {
  test(`--arm ${arm} renders <out>/reference/ from targets/inventory/spec.json, and only that, without the network`, LONG, async () => {
    const app = temp("p4-judge-empty-");
    const r = await runJudge(arm, "inventory", app, { stepper: fakeStepper(), python: fakePython() });
    assert.equal(r.status, 0, r.out);
    const want = reference("inventory");
    const ref = join(r.outDir, "reference");
    assert.deepEqual(tree(ref).filter((p) => !p.endsWith("/")), [...want.keys()].sort());
    for (const [p, text] of want) assert.equal(read(join(ref, p)), text, p);
    assert.ok(existsSync(join(ref, "stepper-site", "poms", "inventory")));
    assert.ok(existsSync(join(ref, "stepper-site", "stepper", "sites", "inventory")));
    assert.equal(r.judge().workflows.failed, 2, "inventory has two workflows");
  });
}

test("a seeded app with its own, different stepper-site/ and ui-pages.json is judged with <out>/reference/", LONG, async () => {
  const a = fakeApp({ extra: {
    "stepper-site/poms/other/pages/base_page.py": "# the app's own\n",
    "stepper-site/stepper/sites/other/register.py": "# the app's own\n",
    "ui-pages.json": JSON.stringify({ pages: [{ resource: "tasks", page: "list", url: "/ui/tasks" }], samples: [] }),
  } });
  const stepper = fakeStepper();
  const python = fakePython();
  const r = await runJudge("seeded", "todo", a.app, { stepper, python });
  assert.equal(r.status, 0, r.out);
  const [argv] = stepper.calls();
  assert.ok(argv, "trial/stepper.mjs ran");
  assert.equal(argv[0], "run");
  assert.equal(argv[argv.indexOf("--site") + 1], join(r.outDir, "reference", "stepper-site"));
  assert.ok(argv.includes(a.app), "the app folder is passed");
  assert.deepEqual(argv.filter((x) => x.endsWith(".json")), [join(repo, "targets", "todo", "workflows", "todo_lifecycle.json")]);
  const [py] = python.calls();
  assert.equal(py?.[1], join(r.outDir, "reference"), "screenshots.py reads <out>/reference/ui-pages.json");
  assert.equal(r.judge().screenshots.expected, pngs("todo").length);
});

test("trial/stepper.mjs refusing (exit 2) gives infra: true and exit 1", LONG, async () => {
  const a = fakeApp();
  const refusal = "/x/out/stepper-installed.json records an install that was not removed; run node trial/stepper.mjs remove first";
  const r = await runJudge("plain", "todo", a.app, { stepper: fakeStepper({ refuse: refusal }), python: fakePython() });
  assert.equal(r.status, 1, r.out);
  const j = r.judge();
  assert.equal(j.infra, true);
  assert.equal(j.workflows.ran, false);
  assert.equal(j.workflows.ok, false);
  assert.match(j.workflows.reason, /records an install that was not removed/);
  assert.match(lastLine(r.stdout), /^judge plain todo: .*workflows 0\/1/);
});

test("trial/stepper.mjs ending without its totals line gives infra: true and exit 1", LONG, async () => {
  const a = fakeApp();
  const r = await runJudge("plain", "todo", a.app, { stepper: fakeStepper({ noTotals: true }), python: fakePython() });
  assert.equal(r.status, 1, r.out);
  const j = r.judge();
  assert.equal(j.infra, true);
  assert.equal(j.workflows.ran, false);
  assert.match(j.workflows.reason, /passed, <F> failed|totals/);
});

test("a failing workflow is a judgement (exit 0) with its reason", LONG, async () => {
  const a = fakeApp();
  const r = await runJudge("plain", "todo", a.app, { stepper: fakeStepper({ fail: ["todo_lifecycle"] }), python: fakePython() });
  assert.equal(r.status, 0, r.out);
  const j = r.judge();
  assert.equal(j.infra, false);
  assert.deepEqual([j.workflows.ok, j.workflows.ran, j.workflows.passed, j.workflows.failed], [false, true, 0, 1]);
  assert.deepEqual(j.workflows.results, [{ workflow: "todo_lifecycle", passed: false, reason: "1 failed of 3 steps; first: click failed" }]);
  assert.match(j.workflows.reason, /todo_lifecycle/);
});

test("fits the stack: failing and missing scripts, and a missing dependency", LONG, async () => {
  const a = fakeApp({ typecheck: 2, test: null, deps: DEPS.filter((d) => d !== "zod" && d !== "panel-frame-ui") });
  const r = await runJudge("plain", "todo", a.app, { stepper: fakeStepper(), python: fakePython() });
  assert.equal(r.status, 0, r.out);
  const { fits } = r.judge();
  assert.equal(fits.ok, false);
  assert.equal(fits.ran, true);
  assert.deepEqual(fits.missingDeps, ["zod", "panel-frame-ui"]);
  assert.equal(fits.build.ok, true);
  assert.equal(fits.typecheck.ok, false);
  assert.match(fits.typecheck.reason, /typecheck says this went wrong/);
  assert.deepEqual(fits.test, { ok: false, reason: "no test script" });
  assert.ok(fits.reason && !fits.reason.includes("\n"), "fits.reason is one line");
  assert.match(lastLine(r.stdout), /fits no/);

  const b = fakeApp({ build: null });
  const rb = await runJudge("plain", "todo", b.app, { stepper: fakeStepper(), python: fakePython() });
  assert.equal(rb.status, 0, rb.out);
  assert.deepEqual(rb.judge().fits.build, { ok: false, reason: "no build script" });
  assert.equal(rb.judge().fits.ok, false);
});

test("node_modules missing: npm install runs before the build", LONG, async () => {
  const a = fakeApp({ nodeModules: false, deps: [] });
  const pkg = readJson(join(a.app, "package.json"));
  pkg.scripts.install = `node ${JSON.stringify(join(dirname(a.app), "ev.cjs"))} install 0`;
  writeFileSync(join(a.app, "package.json"), JSON.stringify(pkg));
  const r = await runJudge("plain", "todo", a.app, { stepper: fakeStepper(), python: fakePython() });
  assert.equal(r.status, 0, r.out);
  const ev = a.events();
  assert.deepEqual(ev.slice(0, 2), ["install", "build"], ev.join(", "));
});

test("the judge never edits the app", LONG, async () => {
  const a = fakeApp();
  const before = tree(a.app).map((p) => [p, p.endsWith("/") ? "" : read(join(a.app, p))]);
  const r = await runJudge("plain", "todo", a.app, { stepper: fakeStepper(), python: fakePython() });
  assert.equal(r.status, 0, r.out);
  assert.deepEqual(tree(a.app).map((p) => [p, p.endsWith("/") ? "" : read(join(a.app, p))]), before);
});

test("usage errors exit 2", LONG, async () => {
  const a = fakeApp();
  const out = join(temp("p4-judge-out-"), "out");
  for (const [args, msg] of [
    [[], /usage/],
    [["--arm", "plain", "--target", "todo", "--app", a.app], /usage/],
    [["--arm", "both", "--target", "todo", "--app", a.app, "--out", out], /--arm/],
    [["--arm", "plain", "--target", "no-such-target", "--app", a.app, "--out", out], /no-such-target/],
    [["--arm", "plain", "--target", "todo", "--app", join(a.app, "missing"), "--out", out], /not a folder/],
    [["--arm", "plain", "--target", "todo", "--app", a.app, "--out", join(a.app, "judged")], /inside the app/],
    [["--arm", "plain", "--target", "todo", "--app", a.app, "--out", out, "--extra"], /usage|unknown/],
  ] as [string[], RegExp][]) {
    const r = await judge(args, { PHASE4_STEPPER_MJS: fakeStepper().path, STEPPER_PYTHON: fakePython().path });
    assert.equal(r.status, 2, `${args.join(" ")}: ${r.out}`);
    assert.match(r.out, msg, args.join(" "));
  }
  assert.ok(!existsSync(join(a.app, "judged")), "nothing written inside the app");
  assert.deepEqual(a.events(), [], "nothing ran");
});

/** A fake trial/stepper.mjs or STEPPER_PYTHON that records the names in its environment beside its argv. */
function envRecorder(kind: "stepper" | "python", log: string): string {
  const dir = temp(`p4-judge-env-${kind}-`);
  const file = join(dir, kind === "stepper" ? "stepper.mjs" : "python");
  const rec = `fs.appendFileSync(${JSON.stringify(log)}, JSON.stringify({ who: ${JSON.stringify(kind)}, argv: process.argv.slice(2), names: Object.keys(process.env) }) + "\\n");`;
  if (kind === "stepper") {
    writeFileSync(file, `import fs from "node:fs";
import path from "node:path";
${rec}
const wfs = process.argv.slice(2).filter((a) => a.endsWith(".json"));
for (const w of wfs) console.log(path.basename(w).replace(/\\.json$/, "") + ": passed");
console.log(wfs.length + " passed, 0 failed");
`);
  } else {
    writeFileSync(file, `#!${process.execPath}
const fs = require("node:fs");
const path = require("node:path");
${rec}
const [, appDir, , outDir] = process.argv.slice(2);
const { pages } = JSON.parse(fs.readFileSync(path.join(appDir, "ui-pages.json"), "utf8"));
fs.mkdirSync(outDir, { recursive: true });
for (const p of pages) for (const th of ["light", "dark"]) fs.writeFileSync(path.join(outDir, p.resource + "-" + p.page + "-" + th + ".png"), "png");
`);
    chmodSync(file, 0o755);
  }
  return file;
}

test("no child of the judge sees the host's secrets: every one sees PATH, the started app PORT, and under acceptance APP_DIR", LONG, async () => {
  const root = temp("p4-judge-env-");
  const app = join(root, "app");
  mkdirSync(join(app, "node_modules"), { recursive: true });
  const seen = join(app, "env-seen.jsonl");
  writeFileSync(join(root, "rec.cjs"), `require("node:fs").appendFileSync(${JSON.stringify(seen)}, JSON.stringify({ who: process.argv[2], names: Object.keys(process.env) }) + "\\n");
if (process.argv[2] === "start") require("node:http").createServer((q, r) => { r.setHeader("content-type", "application/json"); r.end("{}"); }).listen(Number(process.env.PORT), "127.0.0.1");
`);
  const rec = (who: string) => `node ${JSON.stringify(join(root, "rec.cjs"))} ${who}`;
  writeFileSync(join(app, "package.json"), JSON.stringify({ name: "envs", private: true, dependencies: Object.fromEntries(DEPS.map((d) => [d, "1.0.0"])),
    scripts: { build: rec("build"), typecheck: rec("typecheck"), test: rec("test"), start: rec("start") } }, null, 2));
  const outDir = join(temp("p4-judge-out-"), "out");
  const r = await judge(["--arm", "plain", "--target", "todo", "--app", app, "--out", outDir], {
    PHASE4_STEPPER_MJS: envRecorder("stepper", seen), STEPPER_PYTHON: envRecorder("python", seen), STEPPER_DIR: fakeStepperDir(),
    GH_TOKEN: "x", AWS_SECRET_ACCESS_KEY: "y",
  });
  assert.equal(r.status, 0, r.out);
  const records = lines(seen).map((l) => JSON.parse(l) as { who: string; names: string[] });
  const who = new Set(records.map((x) => x.who));
  for (const w of ["build", "typecheck", "test", "start", "stepper", "python"]) assert.ok(who.has(w), `${w} ran and recorded its environment: ${[...who].join(", ")}`);
  for (const x of records) {
    assert.ok(!x.names.includes("GH_TOKEN"), `${x.who} must not see GH_TOKEN`);
    assert.ok(!x.names.includes("AWS_SECRET_ACCESS_KEY"), `${x.who} must not see AWS_SECRET_ACCESS_KEY`);
    assert.ok(x.names.includes("PATH"), `${x.who} sees PATH`);
  }
  const starts = records.filter((x) => x.who === "start");
  const underAcceptance = starts.filter((x) => x.names.includes("APP_DIR"));
  const forScreenshots = starts.filter((x) => !x.names.includes("APP_DIR"));
  assert.ok(underAcceptance.length > 0, "the acceptance run started the app");
  assert.ok(forScreenshots.length > 0, "the judge started the app for the screenshots");
  for (const x of starts) assert.ok(x.names.includes("PORT"), "the started app sees PORT");
  const py = records.find((x) => x.who === "python")!;
  for (const k of ["BROWSER_EXECUTABLE_PATH", "PYTHONDONTWRITEBYTECODE"]) assert.ok(py.names.includes(k), `the screenshots run sees ${k}`);
});

test("a refusal of several lines (trial/stepper.mjs exit 2) gives its first line as the workflows reason", LONG, async () => {
  const a = fakeApp();
  const refusal = "refusing to install: 2 path(s) already exist in /x/stepper-checkout:\n  poms/todo/pages/base_page.py\n  stepper/sites/todo/register.py";
  const r = await runJudge("plain", "todo", a.app, { stepper: fakeStepper({ refuse: refusal }), python: fakePython() });
  assert.equal(r.status, 1, r.out);
  const j = r.judge();
  assert.equal(j.infra, true);
  assert.match(j.workflows.reason, /refusing to install: 2 path\(s\) already exist in \/x\/stepper-checkout:/);
  assert.ok(!j.workflows.reason.includes("register.py"), `not the last path listed: ${j.workflows.reason}`);
});
