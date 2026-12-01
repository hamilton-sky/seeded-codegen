// The stepper http domain (stepper-ext/) and trial/stepper.mjs, checked without Python, a network or the real
// stepper checkout: the domain's layout and imports read off its source, the sample workflow's shape, and
// trial/stepper.mjs install/remove against a scratch folder standing in for STEPPER_DIR. The Python unit tests
// (stepper-ext/stepper/tests/unit/test_http_domain.py) run under `node trial/stepper.mjs check stepper-ext`.
import { test } from "node:test";
import { strict as assert } from "node:assert";
import { spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";

const repo = join(__dirname, "..");
const ext = join(repo, "stepper-ext");
const site = join(ext, "stepper", "sites", "http");
const script = join(repo, "trial", "stepper.mjs");
const manifest = join(repo, "out", "stepper-installed.json");

const read = (p: string) => readFileSync(p, "utf8");

function scratch(): string {
  const d = mkdtempSync(join(tmpdir(), "stepper-ext-test-"));
  process.on("exit", () => rmSync(d, { recursive: true, force: true }));
  return d;
}

/** Every file under dir, relative to it, sorted. */
function tree(dir: string): string[] {
  const out: string[] = [];
  const walk = (d: string) => {
    for (const e of readdirSync(d, { withFileTypes: true })) {
      const full = join(d, e.name);
      if (e.isDirectory()) { out.push(relative(dir, full) + "/"); walk(full); } else out.push(relative(dir, full));
    }
  };
  walk(dir);
  return out.sort();
}

function stepper(args: string[], stepperDir: string, extraEnv: NodeJS.ProcessEnv = {}) {
  const env: NodeJS.ProcessEnv = { ...process.env, STEPPER_DIR: stepperDir, ...extraEnv };
  delete env.NODE_TEST_CONTEXT;
  const r = spawnSync(process.execPath, [script, ...args], { encoding: "utf8", env, cwd: repo });
  return { status: r.status, out: (r.stdout ?? "") + (r.stderr ?? "") };
}

/** A folder shaped like a stepper checkout, with files install must never touch. */
function fakeStepper(): string {
  const d = scratch();
  for (const dir of ["stepper/sites/db/pages", "stepper/tests/unit", "poms/shared"]) mkdirSync(join(d, dir), { recursive: true });
  writeFileSync(join(d, "stepper/sites/db/register.py"), "# db\n");
  writeFileSync(join(d, "stepper/tests/unit/test_db_domain.py"), "# db tests\n");
  writeFileSync(join(d, "poms/shared/config.py"), "# config\n");
  return d;
}

const noManifest = () => assert.ok(!existsSync(manifest),
  `${manifest} records an install that was not removed; run node trial/stepper.mjs remove before this test`);

test("the http domain is laid out as a stepper site, as stepper/sites/db/ is", () => {
  for (const f of ["__init__.py", "config.py", "session.py", "register.py", "pages/__init__.py", "pages/http_page.py"]) {
    assert.ok(existsSync(join(site, f)), `stepper-ext/stepper/sites/http/${f} is missing`);
  }
  assert.ok(existsSync(join(ext, "stepper/tests/unit/test_http_domain.py")), "the domain's unit tests are missing");

  const page = read(join(site, "pages/http_page.py"));
  assert.match(page, /class HttpPage\(PageModule\)/);
  for (const name of ["http_request", "http_assert_status", "http_assert_json", "http_store"]) {
    assert.match(page, new RegExp(`action_name\\s*=\\s*"${name}"`), `${name} is not an action`);
  }
  assert.match(page, /site\s*=\s*"http"/);
  assert.match(page, /domain\s*=\s*"http"/);
  assert.match(page, /stepper\.engine\.runner\.interpolation/, "{{name}} must reuse the stepper's interpolation");

  const register = read(join(site, "register.py"));
  assert.match(register, /^HTTP_DOMAIN\s*=\s*Domain\(/m);
  assert.match(register, /register_domain\(HTTP_DOMAIN\)/);
  assert.match(read(join(site, "session.py")), /class HttpSession\b/);
  assert.match(read(join(site, "session.py")), /def http_preflight\b/);
  const config = read(join(site, "config.py"));
  assert.match(config, /def load_settings\b/);
  assert.match(config, /load_config_data/);
  for (const v of ["STEPPER_HTTP_BASE_URL", "STEPPER_HTTP_TIMEOUT"]) assert.ok(config.includes(v), `${v} is not read`);
});

test("the http domain imports only the standard library and the stepper", () => {
  const stdlib = new Set(["__future__", "json", "logging", "math", "socket", "urllib", "http", "dataclasses",
    "pathlib", "typing", "os", "re", "collections", "contextlib", "functools", "enum"]);
  const own = new Set(["stepper", "poms"]);
  const files = tree(site).filter((f) => f.endsWith(".py"));
  assert.ok(files.length >= 6, `found ${files.length} Python files`);
  for (const f of files) {
    for (const m of read(join(site, f)).matchAll(/^\s*(?:from\s+([\w.]+)\s+import|import\s+([\w.]+))/gm)) {
      const top = (m[1] ?? m[2] ?? "").split(".")[0]!;
      assert.ok(stdlib.has(top) || own.has(top), `stepper/sites/http/${f} imports ${top}, which is not the standard library`);
    }
  }
});

test("the sample workflow creates a todo, checks it, deletes it and checks it is gone", () => {
  const wf = JSON.parse(read(join(ext, "workflows/http_todo_smoke.json"))) as
    { domain?: string; steps: { action: string; extra?: Record<string, unknown> }[] };
  assert.equal(wf.domain, "http");
  assert.ok(wf.steps.every((s) => s.action.startsWith("http_")), "every step is an http action");
  const requests = wf.steps.filter((s) => s.action === "http_request").map((s) => s.extra?.method);
  assert.deepEqual([...new Set(requests)].sort(), ["DELETE", "GET", "POST"]);
  const stored = wf.steps.find((s) => s.extra?.store_as)?.extra?.store_as;
  assert.equal(typeof stored, "string", "the created id is stored");
  assert.ok(wf.steps.some((s) => s.action === "http_request" && String(s.extra?.path).includes(`{{${stored}}}`)),
    "a later request uses the stored id");
  const statuses = wf.steps.filter((s) => s.action === "http_assert_status").map((s) => s.extra?.expected);
  assert.equal(statuses.at(-1), 404, "the last status check is the 404 after the delete");
  assert.ok(!JSON.stringify(wf).match(/"(css|xpath|selector)"/), "no selectors in a flow");
});

test("install copies the domain into STEPPER_DIR and remove deletes exactly what it created", () => {
  noManifest();
  const target = fakeStepper();
  const before = tree(target);

  const ins = stepper(["install", "stepper-ext"], target);
  assert.equal(ins.status, 0, ins.out);
  assert.match(ins.out, /installed 7 file\(s\)/);
  const after = tree(target);
  for (const p of before) assert.ok(after.includes(p), `${p} went missing`);
  assert.equal(read(join(target, "stepper/sites/db/register.py")), "# db\n");
  assert.equal(read(join(target, "stepper/sites/http/register.py")), read(join(site, "register.py")));
  assert.ok(after.includes("stepper/tests/unit/test_http_domain.py"));
  assert.ok(!after.some((p) => p.startsWith("workflows")), "the sample workflow is not installed");

  const m = JSON.parse(read(manifest)) as { created: { type: string; path: string }[] };
  const created = m.created.map((c) => c.path + (c.type === "dir" ? "/" : "")).sort();
  assert.deepEqual(created, after.filter((p) => !before.includes(p)), "the manifest records every created path");

  const again = stepper(["install", "stepper-ext"], target);
  assert.equal(again.status, 2, again.out);
  assert.match(again.out, /not removed/);

  const rm = stepper(["remove"], target);
  assert.equal(rm.status, 0, rm.out);
  assert.deepEqual(tree(target), before, "remove leaves the folder as it was");
  assert.ok(!existsSync(manifest), "remove deletes the manifest");
  assert.match(stepper(["remove"], target).out, /nothing is installed/);
});

test("install refuses before copying anything when a target file exists", () => {
  noManifest();
  const target = fakeStepper();
  mkdirSync(join(target, "stepper/sites/http"));
  writeFileSync(join(target, "stepper/sites/http/config.py"), "# someone else's\n");
  const before = tree(target);

  const r = stepper(["install", "stepper-ext"], target);
  assert.equal(r.status, 2, r.out);
  assert.match(r.out, /refusing to install/);
  assert.match(r.out, /stepper\/sites\/http\/config\.py/);
  assert.deepEqual(tree(target), before, "nothing was written");
  assert.equal(read(join(target, "stepper/sites/http/config.py")), "# someone else's\n");
  assert.ok(!existsSync(manifest), "no manifest after a refusal");
});

test("remove deletes nothing it did not create, even inside a folder it created", () => {
  noManifest();
  const target = fakeStepper();
  assert.equal(stepper(["install", "stepper-ext"], target).status, 0);
  writeFileSync(join(target, "stepper/sites/http/notes.txt"), "kept\n");

  const r = stepper(["remove"], target);
  assert.equal(r.status, 1, r.out);
  assert.match(r.out, /stepper\/sites\/http\b/);
  assert.equal(read(join(target, "stepper/sites/http/notes.txt")), "kept\n");
  assert.ok(!existsSync(join(target, "stepper/sites/http/register.py")), "the installed files are gone");

  rmSync(join(target, "stepper/sites/http/notes.txt"));
  const done = stepper(["remove"], target);
  assert.equal(done.status, 0, done.out);
  assert.ok(!existsSync(join(target, "stepper/sites/http")));
  assert.ok(!existsSync(manifest));
});

test("usage and input errors exit 2", () => {
  const target = fakeStepper();
  for (const [args, msg] of [
    [[], /usage/],
    [["install"], /usage/],
    [["install", "src"], /neither poms\/ nor stepper\//],
    [["install", "no-such-dir"], /not a directory/],
    [["run", "stepper-ext"], /usage/],
    [["run", "stepper-ext", "stepper-ext/workflows/http_todo_smoke.json"], /no package\.json/],
  ] as [string[], RegExp][]) {
    const r = stepper(args, target);
    assert.equal(r.status, 2, `${args.join(" ")}: ${r.out}`);
    assert.match(r.out, msg, args.join(" "));
  }
  assert.ok(!existsSync(manifest));
});

/**
 * A stand-in for the stepper's Python: for `stepper/main.py run <wf> ... --ci-output <file>` it writes a
 * screenshot where the real stepper puts one for a workflow outside sites/<x>/ (stepper/sites/shared/artifacts/),
 * the reports the real stepper writes (stepper/reports/<run>/, a file in reports/allure-results/, and
 * reports/summary/all_tests_summary.json rewritten) and a CI summary of one passed step.
 */
function fakePython(dir: string): string {
  const py = join(dir, "fake-python");
  writeFileSync(py, `#!${process.execPath}
const fs = require("node:fs");
const path = require("node:path");
const args = process.argv.slice(2);
const shots = path.join(process.cwd(), "stepper", "sites", "shared", "artifacts", "screenshots");
fs.mkdirSync(shots, { recursive: true });
fs.writeFileSync(path.join(shots, "shared-artifacts-probe.png"), "png");
const reports = path.join(process.cwd(), "stepper", "reports");
const run = path.join(reports, "2026-12-01_00-00-00_reports-probe_001", "logs");
fs.mkdirSync(run, { recursive: true });
fs.writeFileSync(path.join(run, "run.log"), "log");
fs.mkdirSync(path.join(reports, "allure-results"), { recursive: true });
fs.writeFileSync(path.join(reports, "allure-results", "reports-probe-result.json"), "{}");
fs.mkdirSync(path.join(reports, "summary"), { recursive: true });
fs.writeFileSync(path.join(reports, "summary", "all_tests_summary.json"), '{"rewritten": true}');
const ci = args[args.indexOf("--ci-output") + 1];
fs.writeFileSync(ci, JSON.stringify({ total_steps: 1, passed: 1, failed: 0, healed: 0, skipped: 0,
  steps: [{ action: "probe", status: "passed" }] }));
`);
  chmodSync(py, 0o755);
  return py;
}

/** An app `npm start` can start: answers every request on PORT. */
function fakeApp(dir: string): string {
  const app = join(dir, "app");
  mkdirSync(app);
  writeFileSync(join(app, "package.json"), JSON.stringify({ name: "probe", private: true, scripts: { start: "node server.js" } }));
  writeFileSync(join(app, "server.js"),
    'require("node:http").createServer((q, r) => r.end("ok")).listen(Number(process.env.PORT), "127.0.0.1");\n');
  return app;
}

test("run leaves no stepper/sites/shared/artifacts behind and keeps the screenshots under out/", () => {
  noManifest();
  const target = fakeStepper();
  const before = tree(target);
  const work = scratch();
  const app = fakeApp(work);
  const wf = join(work, "shared-artifacts-probe.json");
  writeFileSync(wf, JSON.stringify({ name: "probe", steps: [] }));
  const kept = join(repo, "out", "stepper-run", "artifacts", "shared", "screenshots", "shared-artifacts-probe.png");
  rmSync(kept, { force: true });

  const r = stepper(["run", app, wf], target, { STEPPER_PYTHON: fakePython(work) });
  assert.equal(r.status, 0, r.out);
  assert.match(r.out, /shared-artifacts-probe: passed/);
  assert.ok(!existsSync(join(target, "stepper/sites/shared/artifacts")), "the run's screenshots were left in the stepper");
  assert.deepEqual(tree(target), before, "the run leaves the stepper as it was");
  assert.ok(existsSync(kept), "the screenshots were moved to out/stepper-run/artifacts/shared/");
  assert.ok(!existsSync(manifest));
  rmSync(kept, { force: true });
});

test("run refuses before installing anything when stepper/sites/shared/artifacts already exists", () => {
  noManifest();
  const target = fakeStepper();
  mkdirSync(join(target, "stepper/sites/shared/artifacts"), { recursive: true });
  writeFileSync(join(target, "stepper/sites/shared/artifacts/theirs.png"), "theirs");
  const before = tree(target);
  const work = scratch();
  const wf = join(work, "shared-artifacts-probe.json");
  writeFileSync(wf, JSON.stringify({ name: "probe", steps: [] }));

  const r = stepper(["run", fakeApp(work), wf], target, { STEPPER_PYTHON: fakePython(work) });
  assert.equal(r.status, 2, r.out);
  assert.match(r.out, /refusing to start: .*stepper\/sites\/shared\/artifacts already exists/);
  assert.deepEqual(tree(target), before, "nothing was written");
  assert.equal(read(join(target, "stepper/sites/shared/artifacts/theirs.png")), "theirs");
  assert.ok(!existsSync(manifest), "no manifest after a refusal");
});

test("run puts stepper/reports/ back as it was and keeps the run's reports under out/", () => {
  noManifest();
  const target = fakeStepper();
  const reports = join(target, "stepper/reports");
  mkdirSync(join(reports, "2026-11-30_10-00-00_theirs_001"), { recursive: true });
  writeFileSync(join(reports, "2026-11-30_10-00-00_theirs_001/summary.json"), "theirs");
  mkdirSync(join(reports, "allure-results"));
  writeFileSync(join(reports, "allure-results/theirs-result.json"), "theirs");
  mkdirSync(join(reports, "summary"));
  writeFileSync(join(reports, "summary/all_tests_summary.json"), "their summary");
  const before = tree(target);
  const work = scratch();
  const wf = join(work, "reports-probe.json");
  writeFileSync(wf, JSON.stringify({ name: "probe", steps: [] }));
  const kept = join(repo, "out", "stepper-run", "reports");
  const keptRun = join(kept, "2026-12-01_00-00-00_reports-probe_001");
  const keptAllure = join(kept, "allure-results", "reports-probe-result.json");
  const keptSummary = join(kept, "summary", "all_tests_summary.json");
  for (const p of [keptRun, keptAllure, keptSummary]) rmSync(p, { recursive: true, force: true });

  const r = stepper(["run", fakeApp(work), wf], target, { STEPPER_PYTHON: fakePython(work) });
  assert.equal(r.status, 0, r.out);
  assert.deepEqual(tree(target), before, "the run leaves the stepper as it was");
  assert.equal(read(join(reports, "summary/all_tests_summary.json")), "their summary", "the summary got its old bytes back");
  assert.equal(read(join(reports, "allure-results/theirs-result.json")), "theirs");
  assert.equal(read(join(keptRun, "logs", "run.log")), "log", "the run's report folder moved to out/stepper-run/reports/");
  assert.equal(read(keptAllure), "{}");
  assert.equal(read(keptSummary), '{"rewritten": true}');
  assert.ok(!existsSync(manifest));
  for (const p of [keptRun, keptAllure, keptSummary]) rmSync(p, { recursive: true, force: true });
});
