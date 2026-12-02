// trial/stepper.mjs, checked without Python, a network or the real stepper checkout: install/remove of a scratch
// site against a scratch folder standing in for STEPPER_DIR, and run's refusals and clean-up. The http domain the
// workflows use is the stepper's own (stepper/domains/http/ in playwright-stepper-framework main 491814f or later),
// tested there.
import { test } from "node:test";
import { strict as assert } from "node:assert";
import { spawn, spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";
import { stepperLockPath } from "./web/stepper-tools";

const repo = join(__dirname, "..");
const script = join(repo, "trial", "stepper.mjs");
const manifest = join(repo, "out", "stepper-installed.json");

const read = (p: string) => readFileSync(p, "utf8");

function scratch(): string {
  const d = mkdtempSync(join(tmpdir(), "stepper-mjs-test-"));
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

/** A folder shaped like a stepper checkout with its http domain, and files install must never touch. */
function fakeStepper(): string {
  const d = scratch();
  for (const dir of ["stepper/sites/db/pages", "stepper/domains/http", "stepper/tests/unit", "poms/shared"]) {
    mkdirSync(join(d, dir), { recursive: true });
  }
  writeFileSync(join(d, "stepper/sites/db/register.py"), "# db\n");
  writeFileSync(join(d, "stepper/domains/http/register.py"), "# the stepper's http domain\n");
  writeFileSync(join(d, "stepper/tests/unit/test_db_domain.py"), "# db tests\n");
  writeFileSync(join(d, "poms/shared/config.py"), "# config\n");
  return d;
}

/** A source laid out like a generated app's stepper-site/: a POM, a site and a unit test, 4 files. */
function fakeSite(): string {
  const d = scratch();
  for (const dir of ["poms/probe/pages", "stepper/sites/probe/pages", "stepper/tests/unit"]) mkdirSync(join(d, dir), { recursive: true });
  writeFileSync(join(d, "poms/probe/pages/base_page.py"), "# pom\n");
  writeFileSync(join(d, "stepper/sites/probe/register.py"), "# probe site\n");
  writeFileSync(join(d, "stepper/sites/probe/pages/probe_page.py"), "# glue\n");
  writeFileSync(join(d, "stepper/tests/unit/test_probe.py"), "# probe tests\n");
  return d;
}

const noManifest = () => assert.ok(!existsSync(manifest),
  `${manifest} records an install that was not removed; run node trial/stepper.mjs remove before this test`);

test("install copies a site into STEPPER_DIR and remove deletes exactly what it created", () => {
  noManifest();
  const target = fakeStepper();
  const before = tree(target);
  const src = fakeSite();
  writeFileSync(join(src, "README.md"), "# not installed\n");

  const ins = stepper(["install", src], target);
  assert.equal(ins.status, 0, ins.out);
  assert.match(ins.out, /installed 4 file\(s\)/);
  const after = tree(target);
  for (const p of before) assert.ok(after.includes(p), `${p} went missing`);
  assert.equal(read(join(target, "stepper/sites/db/register.py")), "# db\n");
  assert.equal(read(join(target, "stepper/sites/probe/register.py")), "# probe site\n");
  assert.ok(after.includes("stepper/tests/unit/test_probe.py"));
  assert.ok(!after.includes("README.md"), "only poms/ and stepper/ are installed");

  const m = JSON.parse(read(manifest)) as { created: { type: string; path: string }[] };
  const created = m.created.map((c) => c.path + (c.type === "dir" ? "/" : "")).sort();
  assert.deepEqual(created, after.filter((p) => !before.includes(p)), "the manifest records every created path");

  const again = stepper(["install", src], target);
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
  mkdirSync(join(target, "stepper/sites/probe"));
  writeFileSync(join(target, "stepper/sites/probe/register.py"), "# someone else's\n");
  const before = tree(target);

  const r = stepper(["install", fakeSite()], target);
  assert.equal(r.status, 2, r.out);
  assert.match(r.out, /refusing to install/);
  assert.match(r.out, /stepper\/sites\/probe\/register\.py/);
  assert.deepEqual(tree(target), before, "nothing was written");
  assert.equal(read(join(target, "stepper/sites/probe/register.py")), "# someone else's\n");
  assert.ok(!existsSync(manifest), "no manifest after a refusal");
});

test("remove deletes nothing it did not create, even inside a folder it created", () => {
  noManifest();
  const target = fakeStepper();
  assert.equal(stepper(["install", fakeSite()], target).status, 0);
  writeFileSync(join(target, "stepper/sites/probe/notes.txt"), "kept\n");

  const r = stepper(["remove"], target);
  assert.equal(r.status, 1, r.out);
  assert.match(r.out, /stepper\/sites\/probe\b/);
  assert.equal(read(join(target, "stepper/sites/probe/notes.txt")), "kept\n");
  assert.ok(!existsSync(join(target, "stepper/sites/probe/register.py")), "the installed files are gone");

  rmSync(join(target, "stepper/sites/probe/notes.txt"));
  const done = stepper(["remove"], target);
  assert.equal(done.status, 0, done.out);
  assert.ok(!existsSync(join(target, "stepper/sites/probe")));
  assert.equal(read(join(target, "stepper/domains/http/register.py")), "# the stepper's http domain\n");
  assert.ok(!existsSync(manifest));
});

test("usage and input errors exit 2", () => {
  const target = fakeStepper();
  for (const [args, msg] of [
    [[], /usage/],
    [["install"], /usage/],
    [["install", "src"], /neither poms\/ nor stepper\//],
    [["install", "no-such-dir"], /not a directory/],
    [["run", "trial"], /usage/],
    [["run", "trial", "README.md"], /no package\.json/],
  ] as [string[], RegExp][]) {
    const r = stepper(args, target);
    assert.equal(r.status, 2, `${args.join(" ")}: ${r.out}`);
    assert.match(r.out, msg, args.join(" "));
  }
  assert.ok(!existsSync(manifest));
});

/**
 * The fakes' answer to `stepper/main.py validate --json <paths>`, as the stepper gives it: one report for one path, a map
 * keyed by path for several; every workflow valid, exit 0.
 */
const VALIDATE_ALL_OK = `if (args[1] === "validate" && args[2] === "--json") {
  const ok = { ok: true, errors: [], warnings: [], domains: ["http"] };
  const paths = args.slice(3);
  console.log(JSON.stringify(paths.length === 1 ? ok : Object.fromEntries(paths.map((p) => [p, ok]))));
  process.exit(0);
}`;

/**
 * A stand-in for the stepper's Python: for `stepper/main.py run <wf> ... --ci-output <file>` it writes a
 * screenshot where the real stepper puts one for a workflow outside sites/<x>/ (stepper/sites/shared/artifacts/),
 * the reports the real stepper writes (stepper/reports/<run>/, a file in reports/allure-results/, and
 * reports/summary/all_tests_summary.json rewritten) and a CI summary of one passed step. `validate --json` reports
 * every workflow valid and writes nothing.
 */
function fakePython(dir: string): string {
  const py = join(dir, "fake-python");
  writeFileSync(py, `#!${process.execPath}
const fs = require("node:fs");
const path = require("node:path");
const args = process.argv.slice(2);
${VALIDATE_ALL_OK}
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

test("run refuses before installing anything when STEPPER_DIR has no http domain", () => {
  noManifest();
  const target = fakeStepper();
  rmSync(join(target, "stepper/domains/http"), { recursive: true });
  const before = tree(target);
  const work = scratch();
  const wf = join(work, "no-http-probe.json");
  writeFileSync(wf, JSON.stringify({ name: "probe", steps: [] }));

  const r = stepper(["run", fakeApp(work), wf], target, { STEPPER_PYTHON: fakePython(work) });
  assert.equal(r.status, 2, r.out);
  assert.match(r.out, /has no stepper\/domains\/http\/register\.py/);
  assert.deepEqual(tree(target), before, "nothing was written");
  assert.ok(!existsSync(manifest), "no manifest after a refusal");
});

test("run refuses an old-layout checkout (http under stepper/sites/) before installing anything, naming main 491814f", () => {
  noManifest();
  const target = fakeStepper();
  // Before 491814f the domains lived beside the sites, under stepper/sites/.
  rmSync(join(target, "stepper/domains"), { recursive: true });
  for (const domain of ["db", "http"]) {
    mkdirSync(join(target, "stepper", "sites", domain), { recursive: true });
    writeFileSync(join(target, "stepper", "sites", domain, "register.py"), `# the old layout's ${domain} domain\n`);
  }
  const before = tree(target);
  const work = scratch();
  const app = fakeApp(work);
  namedSite(join(app, "stepper-site"), "own");
  const wf = join(work, "old-layout-probe.json");
  writeFileSync(wf, JSON.stringify({ name: "probe", steps: [] }));
  const py = recordingPython(work);

  const r = stepper(["run", app, wf], target, { STEPPER_PYTHON: py.path });
  assert.equal(r.status, 2, r.out);
  assert.match(r.out, /has no stepper\/domains\/http\/register\.py/);
  assert.match(r.out, /update the checkout to (?:playwright-stepper-framework )?main 491814f or later/);
  assert.deepEqual(py.records(), [], "no workflow ran");
  assert.deepEqual(tree(target), before, "nothing was installed");
  for (const domain of ["db", "http"]) {
    assert.equal(read(join(target, "stepper", "sites", domain, "register.py")), `# the old layout's ${domain} domain\n`);
  }
  assert.ok(!existsSync(manifest), "no manifest after a refusal");
});

test("accept-ui refuses an old-layout checkout with exit 2 before it builds anything, naming main 491814f", () => {
  noManifest();
  const target = fakeStepper();
  // Before 491814f the domains lived beside the sites, under stepper/sites/.
  rmSync(join(target, "stepper/domains"), { recursive: true });
  for (const domain of ["db", "http"]) {
    mkdirSync(join(target, "stepper", "sites", domain), { recursive: true });
    writeFileSync(join(target, "stepper", "sites", domain, "register.py"), `# the old layout's ${domain} domain\n`);
  }
  const before = tree(target);
  const py = recordingPython(scratch());
  // accept-ui removes and recreates out/accept-ui/<t>/ first thing per target, so the same folder (or still none)
  // afterwards means nothing was built.
  const todoOut = join(repo, "out", "accept-ui", "todo");
  const stamp = () => existsSync(todoOut) ? `${statSync(todoOut).ino}:${statSync(todoOut).mtimeMs}` : "absent";
  const outBefore = stamp();

  const env: NodeJS.ProcessEnv = { ...process.env, STEPPER_DIR: target, STEPPER_PYTHON: py.path };
  delete env.NODE_TEST_CONTEXT;
  const r = spawnSync(process.execPath, [join(repo, "trial", "accept-ui.mjs"), "todo"],
    { encoding: "utf8", env, cwd: repo, timeout: 60_000 });
  const out = (r.stdout ?? "") + (r.stderr ?? "");
  assert.equal(r.status, 2, out);
  assert.match(out, /has no stepper\/domains\/http\/register\.py/);
  assert.match(out, /update the checkout to (?:playwright-stepper-framework )?main 491814f or later/);
  assert.doesNotMatch(out, /workflows passed/, "no target was run");
  assert.deepEqual(py.records(), [], "no workflow ran");
  assert.deepEqual(tree(target), before, "nothing was installed");
  assert.equal(stamp(), outBefore, "out/accept-ui/todo/ was not touched");
  assert.ok(!existsSync(manifest), "no manifest after a refusal");
});

test("accept-ui --backend with an unknown value, without one, or given twice exits 1 naming both backends before it builds anything", () => {
  noManifest();
  const target = fakeStepper();
  const before = tree(target);
  const py = recordingPython(scratch());
  const outs = ["accept-ui", "accept-ui-python"].map((d) => join(repo, "out", d, "todo"));
  const stamp = () => outs.map((o) => (existsSync(o) ? `${statSync(o).ino}:${statSync(o).mtimeMs}` : "absent")).join(" ");
  const outBefore = stamp();
  const env: NodeJS.ProcessEnv = { ...process.env, STEPPER_DIR: target, STEPPER_PYTHON: py.path };
  delete env.NODE_TEST_CONTEXT;
  for (const args of [["--backend", "ruby", "todo"], ["todo", "--backend"], ["--backend", "python", "--backend", "python", "todo"]]) {
    const r = spawnSync(process.execPath, [join(repo, "trial", "accept-ui.mjs"), ...args], { encoding: "utf8", env, cwd: repo, timeout: 60_000 });
    const out = (r.stdout ?? "") + (r.stderr ?? "");
    assert.equal(r.status, 1, `${args.join(" ")}: ${out}`);
    assert.match(out, /"typescript" or "python"/, args.join(" "));
    assert.doesNotMatch(out, /workflows passed/, "no target was run");
  }
  assert.deepEqual(py.records(), [], "no workflow ran");
  assert.deepEqual(tree(target), before, "nothing was installed");
  assert.equal(stamp(), outBefore, "out/accept-ui/todo/ and out/accept-ui-python/todo/ were not touched");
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

/** A site laid out like a reference stepper-site/: poms/<name>/ and stepper/sites/<name>/, 2 files. */
function namedSite(dir: string, name: string): string {
  mkdirSync(join(dir, "poms", name, "pages"), { recursive: true });
  mkdirSync(join(dir, "stepper", "sites", name), { recursive: true });
  writeFileSync(join(dir, "poms", name, "pages", "base_page.py"), `# ${name} pom\n`);
  writeFileSync(join(dir, "stepper", "sites", name, "register.py"), `# ${name} site\n`);
  return dir;
}

/**
 * A stand-in for the stepper's Python that records, per workflow, which sites are installed under stepper/sites/
 * and poms/, the domains under stepper/domains/, and every *_BASE_URL variable it got, then writes a CI summary of
 * one passed step. `validate --json` reports every workflow valid and records nothing.
 */
function recordingPython(dir: string): { path: string; records: () => { sites: string[]; domains: string[]; poms: string[]; urls: Record<string, string> }[] } {
  const py = join(dir, "recording-python");
  const log = join(dir, "records.jsonl");
  writeFileSync(py, `#!${process.execPath}
const fs = require("node:fs");
const args = process.argv.slice(2);
${VALIDATE_ALL_OK}
const urls = Object.fromEntries(Object.entries(process.env).filter(([k]) => k.endsWith("_BASE_URL")));
fs.appendFileSync(${JSON.stringify(log)}, JSON.stringify({ sites: fs.readdirSync("stepper/sites").sort(), domains: fs.readdirSync("stepper/domains").sort(), poms: fs.readdirSync("poms").sort(), urls }) + "\\n");
fs.writeFileSync(args[args.indexOf("--ci-output") + 1], JSON.stringify({ total_steps: 1, passed: 1, failed: 0, healed: 0, skipped: 0,
  steps: [{ action: "probe", status: "passed" }] }));
`);
  chmodSync(py, 0o755);
  const records = () => (existsSync(log) ? read(log).split("\n").filter(Boolean).map((l) => JSON.parse(l)) : []);
  return { path: py, records };
}

test("run --site <dir> installs the site from <dir>, not <appDir>/stepper-site/, and removes it after", () => {
  noManifest();
  const target = fakeStepper();
  const before = tree(target);
  const work = scratch();
  const app = fakeApp(work);
  namedSite(join(app, "stepper-site"), "own");
  const given = namedSite(join(work, "reference-site"), "given");
  const wf = join(work, "site-probe.json");
  writeFileSync(wf, JSON.stringify({ name: "probe", steps: [] }));
  const py = recordingPython(work);

  const r = stepper(["run", "--site", given, app, wf], target, { STEPPER_PYTHON: py.path });
  assert.equal(r.status, 0, r.out);
  assert.match(r.out, /site-probe: passed/);
  assert.match(r.out, /^1 passed, 0 failed$/m);
  const [rec] = py.records();
  assert.ok(rec, "the workflow ran");
  assert.ok(rec.sites.includes("given") && rec.poms.includes("given"), `the --site folder was installed: ${JSON.stringify(rec)}`);
  assert.ok(!rec.sites.includes("own") && !rec.poms.includes("own"), "the app's own stepper-site/ was not installed");
  assert.ok(rec.domains.includes("http"), "the stepper's http domain is still there");
  assert.match(rec.urls.GIVEN_BASE_URL ?? "", /^http:\/\/127\.0\.0\.1:\d+\/ui$/, "the base URL is named after the --site folder's site");
  assert.equal(rec.urls.OWN_BASE_URL, undefined);
  assert.deepEqual(tree(target), before, "what --site installed is removed");
  assert.equal(read(join(target, "stepper/domains/http/register.py")), "# the stepper's http domain\n");
  assert.ok(!existsSync(manifest));

  // Without --site, as before: the app's own stepper-site/.
  const own = stepper(["run", app, wf], target, { STEPPER_PYTHON: py.path });
  assert.equal(own.status, 0, own.out);
  const second = py.records()[1];
  assert.ok(second?.sites.includes("own") && !second.sites.includes("given"), JSON.stringify(second));
  assert.match(second?.urls.OWN_BASE_URL ?? "", /\/ui$/);
  assert.deepEqual(tree(target), before);
  assert.ok(!existsSync(manifest));
});

test("run --site with a folder that does not exist, or is not a folder, exits 2 before installing anything", () => {
  noManifest();
  const target = fakeStepper();
  const before = tree(target);
  const work = scratch();
  const app = fakeApp(work);
  const wf = join(work, "site-probe.json");
  writeFileSync(wf, JSON.stringify({ name: "probe", steps: [] }));
  const py = recordingPython(work);
  for (const [args, msg] of [
    [["run", "--site", join(work, "no-such-site"), app, wf], /no-such-site is not a folder/],
    [["run", "--site", wf, app, wf], /site-probe\.json is not a folder/],
    [["run", "--site"], /usage/],
    [["run", "--site", join(work, "no-such-site")], /usage/],
  ] as [string[], RegExp][]) {
    const r = stepper(args, target, { STEPPER_PYTHON: py.path });
    assert.equal(r.status, 2, `${args.join(" ")}: ${r.out}`);
    assert.match(r.out, msg, args.join(" "));
  }
  assert.deepEqual(py.records(), [], "no workflow ran");
  assert.deepEqual(tree(target), before, "nothing was written");
  assert.ok(!existsSync(manifest));
});

test("the run usage line names --site", () => {
  const r = stepper(["run"], fakeStepper());
  assert.equal(r.status, 2, r.out);
  assert.match(r.out, /usage: node trial\/stepper\.mjs run \[--sandbox\] \[--site <dir>\] <appDir> <workflow\.json>\.\.\./);
});

/**
 * A fake STEPPER_PYTHON for validate, book and run. Every call is appended to calls.jsonl with its working folder and
 * which sites are installed there (`stepper/sites/`). `validate --json`: a workflow whose text holds store_ide_as is
 * invalid (unknown_param), one with a top-level domain valid with a warning, any other valid; one path gives one
 * report, several a map; exit 1 when any is invalid. With `garbage`, validate prints a traceback and no JSON. `book
 * rulez` is unknown as the stepper says it; any other chapter prints "# <chapter>" and a line. `run` writes `summary`
 * as the CI summary and exits `runExit`.
 */
function stepperPython(dir: string, o: { garbage?: boolean; summary?: unknown; runExit?: number } = {}) {
  const py = join(dir, "stepper-python");
  const log = join(dir, "stepper-calls.jsonl");
  writeFileSync(py, `#!${process.execPath}
const fs = require("node:fs");
const args = process.argv.slice(2);
const sites = fs.existsSync("stepper/sites") ? fs.readdirSync("stepper/sites").sort() : [];
fs.appendFileSync(${JSON.stringify(log)}, JSON.stringify({ cwd: process.cwd(), args, sites }) + "\\n");
if (args[1] === "validate") {
  if (${JSON.stringify(Boolean(o.garbage))}) {
    console.log("Traceback (most recent call last):");
    console.error("ModuleNotFoundError: no module named stepper.fake");
    process.exit(1);
  }
  const paths = args.slice(3);
  const report = (p) => {
    const text = fs.readFileSync(p, "utf8");
    if (text.includes("store_ide_as")) return { ok: false, errors: [{ path: "steps[0].extra.store_ide_as", code: "unknown_param",
      message: "probe_create has no param 'store_ide_as' — did you mean 'store_id_as'?", severity: "error",
      fix: "use 'store_id_as'", did_you_mean: ["store_id_as"], see: "block/probe_create" }], warnings: [], domains: [] };
    const warnings = JSON.parse(text).domain ? [{ path: "domain", code: "deprecated_domain_key", message: "a top-level domain is ignored", severity: "warning" }] : [];
    return { ok: true, errors: [], warnings, domains: ["http"] };
  };
  const reports = Object.fromEntries(paths.map((p) => [p, report(p)]));
  console.log(JSON.stringify(paths.length === 1 ? reports[paths[0]] : reports, null, 2));
  process.exit(Object.values(reports).every((r) => r.ok) ? 0 : 1);
}
if (args[1] === "book") {
  if (args[2] === "rulez") { console.error("error: no chapter 'rulez' — did you mean rules? Try book('contents')."); process.exit(1); }
  console.log("# " + args[2] + "\\n\\nThe text of " + args[2] + ".");
  process.exit(0);
}
if (args[1] === "run") {
  fs.writeFileSync(args[args.indexOf("--ci-output") + 1], JSON.stringify(${JSON.stringify(o.summary ?? { total_steps: 1, passed: 1, failed: 0, healed: 0, skipped: 0, steps: [{ action: "probe", status: "passed" }] })}));
  process.exit(${o.runExit ?? 0});
}
process.exit(9);
`);
  chmodSync(py, 0o755);
  const calls = (): { cwd: string; args: string[]; sites: string[] }[] =>
    (existsSync(log) ? read(log).split("\n").filter(Boolean).map((l) => JSON.parse(l)) : []);
  return { path: py, calls };
}

/** A workflow file `<name>.json` in dir with one probe_create step taking `extra`, plus the `top` keys. */
function probeWorkflow(dir: string, name: string, extra: Record<string, unknown>, top: Record<string, unknown> = {}): string {
  const p = join(dir, `${name}.json`);
  writeFileSync(p, JSON.stringify({ name, ...top, steps: [{ action: "probe_create", description: "add one", extra }] }));
  return p;
}

const lines = (s: string) => s.split("\n");

test("validate --site: a verdict per workflow in order, warnings and errors under it, the totals; exit 0 or 1", () => {
  noManifest();
  const target = fakeStepper();
  const before = tree(target);
  const work = scratch();
  const site = namedSite(join(work, "site"), "probe");
  const good = probeWorkflow(work, "good", { resource: "items" });
  const warned = probeWorkflow(work, "warned", { resource: "items" }, { domain: "web" });
  const bad = probeWorkflow(work, "bad", { store_ide_as: "x" });
  const py = stepperPython(work);

  const ok = stepper(["validate", "--site", site, good, warned], target, { STEPPER_PYTHON: py.path });
  assert.equal(ok.status, 0, ok.out);
  assert.deepEqual(lines(ok.out.trim()), [
    "good: valid",
    "warned: valid",
    "  warning domain deprecated_domain_key: a top-level domain is ignored",
    "2 valid, 0 invalid",
  ]);
  const [call] = py.calls();
  assert.ok(call, "the validator ran");
  assert.deepEqual(call.args, ["stepper/main.py", "validate", "--json", good, warned]);
  assert.notEqual(call.cwd, target, "it validates in a copy, not STEPPER_DIR");
  assert.ok(call.sites.includes("probe"), `the site is installed in the copy: ${JSON.stringify(call)}`);
  assert.ok(!existsSync(call.cwd), "the copy is removed");

  const mixed = stepper(["validate", "--site", site, bad, good], target, { STEPPER_PYTHON: py.path });
  assert.equal(mixed.status, 1, mixed.out);
  assert.deepEqual(lines(mixed.out.trim()), [
    "bad: invalid",
    "  steps[0].extra.store_ide_as unknown_param: probe_create has no param 'store_ide_as' — did you mean 'store_id_as'?; fix: use 'store_id_as'; see block/probe_create",
    "good: valid",
    "1 valid, 1 invalid",
  ]);
  assert.deepEqual(tree(target), before, "STEPPER_DIR is not written");
  assert.ok(!existsSync(manifest), "validate records no install");
});

test("validate --spec --name renders that site, and src/fixtures/bad-param.workflow.json is invalid with unknown_param", () => {
  const target = fakeStepper();
  const py = stepperPython(scratch());
  const r = stepper(["validate", "--spec", join(repo, "src/fixtures/hooks.spec.json"), "--name", "hooks",
    join(repo, "src/fixtures/bad-param.workflow.json")], target, { STEPPER_PYTHON: py.path });
  assert.equal(r.status, 1, r.out);
  assert.match(r.out, /^bad-param\.workflow: invalid$/m);
  assert.match(r.out, /^ {2}steps\[0\]\.extra\.store_ide_as unknown_param: /m);
  assert.match(r.out, /^0 valid, 1 invalid$/m);
  const [call] = py.calls();
  assert.ok(call?.sites.includes("hooks"), `the site rendered from the spec is installed: ${JSON.stringify(call)}`);
  // The fixture's one step is a hooks_create with store_ide_as where store_id_as belongs.
  const wf = JSON.parse(read(join(repo, "src/fixtures/bad-param.workflow.json"))) as { domain?: unknown; steps: { action: string; extra: Record<string, unknown> }[] };
  assert.equal(wf.steps.length, 1);
  assert.equal(wf.steps[0]!.action, "hooks_create");
  assert.ok("store_ide_as" in wf.steps[0]!.extra && !("store_id_as" in wf.steps[0]!.extra));
  assert.equal(wf.domain, undefined, "no top-level domain");
});

test("validate exits 2 when the validator gives no JSON, naming the command and its last output lines", () => {
  const target = fakeStepper();
  const work = scratch();
  const py = stepperPython(work, { garbage: true });
  const r = stepper(["validate", "--site", namedSite(join(work, "site"), "probe"), probeWorkflow(work, "good", {})], target, { STEPPER_PYTHON: py.path });
  assert.equal(r.status, 2, r.out);
  assert.match(r.out, /stepper\/main\.py validate --json/);
  assert.match(r.out, /ModuleNotFoundError: no module named stepper\.fake/);
  assert.doesNotMatch(r.out, /valid, \d+ invalid/, "no totals line");
  const [call] = py.calls();
  assert.ok(call && !existsSync(call.cwd), "the copy is removed");
});

test("validate and book: usage and input errors, and an old-layout checkout, exit 2", () => {
  const target = fakeStepper();
  const work = scratch();
  const site = namedSite(join(work, "site"), "probe");
  const wf = probeWorkflow(work, "good", {});
  const py = stepperPython(work);
  for (const [args, msg] of [
    [["validate"], /usage: node trial\/stepper\.mjs validate/],
    [["validate", wf], /usage/],
    [["validate", "--site", site], /usage/],
    [["validate", "--site", site, "--spec", join(repo, "src/fixtures/hooks.spec.json"), "--name", "hooks", wf], /usage/],
    [["validate", "--spec", join(repo, "src/fixtures/hooks.spec.json"), wf], /usage/],
    [["validate", "--site", join(work, "no-such-site"), wf], /no-such-site is not a folder/],
    [["validate", "--site", site, join(work, "missing.json")], /missing\.json is not a file/],
    [["validate", "--spec", join(repo, "src/fixtures/hooks.spec.json"), "--name", "Bad Name", wf], /--ui name/],
    [["book"], /usage: node trial\/stepper\.mjs book/],
    [["book", "--site", site], /usage/],
  ] as [string[], RegExp][]) {
    const r = stepper(args, target, { STEPPER_PYTHON: py.path });
    assert.equal(r.status, 2, `${args.join(" ")}: ${r.out}`);
    assert.match(r.out, msg, args.join(" "));
  }
  assert.deepEqual(py.calls(), [], "the validator never ran");

  rmSync(join(target, "stepper/domains"), { recursive: true });
  for (const args of [["validate", "--site", site, wf], ["book", "--site", site, "rules"]]) {
    const r = stepper(args, target, { STEPPER_PYTHON: py.path });
    assert.equal(r.status, 2, `${args[0]}: ${r.out}`);
    assert.match(r.out, /stepper\/domains\/http\/register\.py/);
    assert.match(r.out, /main 491814f or later/);
  }
  assert.deepEqual(py.calls(), []);
});

test("book prints each chapter in turn, separated by a blank line; an unknown chapter exits 2 with the suggestion", () => {
  const target = fakeStepper();
  const work = scratch();
  const site = namedSite(join(work, "site"), "probe");
  const py = stepperPython(work);
  const r = stepper(["book", "--site", site, "rules", "site/probe"], target, { STEPPER_PYTHON: py.path });
  assert.equal(r.status, 0, r.out);
  assert.equal(r.out, "# rules\n\nThe text of rules.\n\n# site/probe\n\nThe text of site/probe.\n");
  const calls = py.calls();
  assert.deepEqual(calls.map((c) => c.args), [["stepper/main.py", "book", "rules"], ["stepper/main.py", "book", "site/probe"]]);
  assert.ok(calls[0]!.sites.includes("probe"), "the site is installed in the copy");
  assert.ok(!existsSync(calls[0]!.cwd), "the copy is removed");

  const unknown = stepper(["book", "--site", site, "rulez"], target, { STEPPER_PYTHON: py.path });
  assert.equal(unknown.status, 2, unknown.out);
  assert.match(unknown.out, /did you mean rules/);
});

test("run refuses an invalid workflow before any app starts, naming it and its first error, and removes its install", () => {
  noManifest();
  const target = fakeStepper();
  const before = tree(target);
  const work = scratch();
  const app = join(work, "app");
  const startedFile = join(work, "app-started");
  mkdirSync(app);
  writeFileSync(join(app, "package.json"), JSON.stringify({ name: "probe", private: true, scripts: { start: "node server.js" } }));
  writeFileSync(join(app, "server.js"), `require("node:fs").writeFileSync(${JSON.stringify(startedFile)}, "started");
require("node:http").createServer((q, r) => r.end("ok")).listen(Number(process.env.PORT), "127.0.0.1");\n`);
  namedSite(join(app, "stepper-site"), "probe");
  const good = probeWorkflow(work, "good", { resource: "items" });
  const bad = probeWorkflow(work, "bad", { store_ide_as: "x" });
  const py = stepperPython(work);

  const r = stepper(["run", app, good, bad], target, { STEPPER_PYTHON: py.path });
  assert.equal(r.status, 2, r.out);
  assert.equal(lines(r.out)[0], `refusing to run: bad does not validate on ${target}: steps[0].extra.store_ide_as unknown_param: `
    + "probe_create has no param 'store_ide_as' — did you mean 'store_id_as'?");
  const calls = py.calls();
  assert.deepEqual(calls.map((c) => c.args.slice(0, 3)), [["stepper/main.py", "validate", "--json"]], "only the validator ran");
  assert.deepEqual(calls[0]!.args.slice(3), [good, bad]);
  assert.equal(calls[0]!.cwd, target, "run validates in its own install");
  assert.ok(calls[0]!.sites.includes("probe"), "after the site was installed");
  assert.ok(!existsSync(startedFile), "no app was started");
  assert.deepEqual(tree(target), before, "what run installed is removed");
  assert.ok(!existsSync(manifest), "no manifest left");
});

test("a failed workflow's verdict names the first failing step out of the workflow file's step count", () => {
  noManifest();
  const target = fakeStepper();
  const work = scratch();
  const wf = join(work, "first-failure.json");
  writeFileSync(wf, JSON.stringify({ name: "first failure", steps: [
    { action: "http_request", description: "API: ask for something missing", extra: { method: "GET", path: "/missing" } },
    { action: "http_assert_status", description: "API: the missing thing is there", extra: { expected: 200 } },
    { action: "http_request", description: "API: list", extra: { method: "GET", path: "/todos" } },
    { action: "http_assert_status", description: "API: the list answers", extra: { expected: 200 } },
  ] }));
  const py = stepperPython(work, { runExit: 1, summary: { total_steps: 2, passed: 1, failed: 1, healed: 0, skipped: 0, steps: [
    { description: "API: ask for something missing", action: "http_request", status: "passed", error: null },
    { description: "API: the missing thing is there", action: "http_assert_status", status: "failed", error: "answered 404, expected 200\nsecond line" },
  ] } });

  const r = stepper(["run", fakeApp(work), wf], target, { STEPPER_PYTHON: py.path });
  assert.equal(r.status, 1, r.out);
  assert.match(r.out, /^first-failure: failed \(1 failed of 4 steps; first: step 2 of 4 "API: the missing thing is there" http_assert_status failed \(answered 404, expected 200\); log \S+01-first-failure\.log\)$/m);
  assert.match(r.out, /^0 passed, 1 failed$/m);
  assert.ok(!existsSync(manifest));
});

// ── The checkout lock ─────────────────────────────────────────────────────────

/**
 * A STEPPER_PYTHON that records, per call, what the checkout's lock file holds and its own parent's pid (the
 * trial/stepper.mjs that started it), then hands the call to `inner` and exits as it did.
 */
function lockRecordingPython(dir: string, lock: string, inner: string): { path: string; records: () => { lock: string | null; ppid: number; args: string[] }[] } {
  const py = join(dir, "lock-recording-python");
  const log = join(dir, "lock-records.jsonl");
  writeFileSync(py, `#!${process.execPath}
const fs = require("node:fs");
const args = process.argv.slice(2);
const lock = fs.existsSync(${JSON.stringify(lock)}) ? fs.readFileSync(${JSON.stringify(lock)}, "utf8").trim() : null;
fs.appendFileSync(${JSON.stringify(log)}, JSON.stringify({ lock, ppid: process.ppid, args }) + "\\n");
const r = require("node:child_process").spawnSync(${JSON.stringify(inner)}, args, { stdio: "inherit" });
process.exit(r.status ?? 1);
`);
  chmodSync(py, 0o755);
  const records = () => (existsSync(log) ? read(log).split("\n").filter(Boolean).map((l) => JSON.parse(l)) : []);
  return { path: py, records };
}

test("run holds the checkout lock from before its install until it is removed, and releases it after a pass and after a failure", () => {
  noManifest();
  const target = fakeStepper();
  const before = tree(target);
  const lock = stepperLockPath(target);
  assert.ok(!lock.startsWith(target + "/"), "the lock lies outside the checkout");
  const work = scratch();
  const app = fakeApp(work);
  namedSite(join(app, "stepper-site"), "probe");
  const wf = probeWorkflow(work, "good", { resource: "items" });

  const passing = lockRecordingPython(work, lock, stepperPython(work).path);
  const ok = stepper(["run", app, wf], target, { STEPPER_PYTHON: passing.path });
  assert.equal(ok.status, 0, ok.out);
  const seen = passing.records();
  assert.deepEqual(seen.map((x) => x.args[1]), ["validate", "run"]);
  for (const x of seen) assert.equal(x.lock, String(x.ppid), `${x.args[1]} ran while trial/stepper.mjs (pid ${x.ppid}) held the lock`);
  assert.ok(!existsSync(lock), "released after a pass");

  const failWork = scratch();
  const failing = lockRecordingPython(failWork, lock, stepperPython(failWork, { runExit: 1, summary: { total_steps: 1, passed: 0, failed: 1,
    healed: 0, skipped: 0, steps: [{ description: "add one", action: "probe_create", status: "failed", error: "no" }] } }).path);
  const bad = stepper(["run", app, wf], target, { STEPPER_PYTHON: failing.path });
  assert.equal(bad.status, 1, bad.out);
  assert.ok(failing.records().every((x) => x.lock === String(x.ppid)));
  assert.ok(!existsSync(lock), "released after a failed workflow");

  const refused = stepper(["run", app, probeWorkflow(work, "bad", { store_ide_as: "x" })], target, { STEPPER_PYTHON: stepperPython(scratch()).path });
  assert.equal(refused.status, 2, refused.out);
  assert.ok(!existsSync(lock), "released after an invalid workflow's refusal");
  assert.deepEqual(tree(target), before);
  assert.ok(!existsSync(manifest));
});

test("install, remove and run wait for a live holder of the checkout lock and give up with exit 2, writing nothing; install and remove release it", async () => {
  noManifest();
  const target = fakeStepper();
  const before = tree(target);
  const lock = stepperLockPath(target);
  const work = scratch();
  const app = fakeApp(work);
  const wf = probeWorkflow(work, "good", { resource: "items" });
  const holder = spawn(process.execPath, ["-e", "setTimeout(() => {}, 60000)"], { stdio: "ignore" });
  try {
    writeFileSync(lock, `${holder.pid}\n`);
    const wait = { STEPPER_LOCK_WAIT_MS: "300" };
    for (const args of [["install", fakeSite()], ["run", app, wf]]) {
      const r = stepper(args, target, { ...wait, STEPPER_PYTHON: stepperPython(scratch()).path });
      assert.equal(r.status, 2, `${args[0]}: ${r.out}`);
      assert.match(r.out, new RegExp(`locked by pid ${holder.pid}`), args[0]);
      assert.deepEqual(tree(target), before, `${args[0]} wrote nothing`);
      assert.ok(!existsSync(manifest));
    }
    assert.equal(read(lock), `${holder.pid}\n`, "a live holder's lock is left alone");
  } finally {
    holder.kill("SIGKILL");
    await new Promise((done) => holder.once("exit", done));
  }

  // The holder is gone: its lock is taken over, and each command releases what it took.
  const ins = stepper(["install", fakeSite()], target);
  assert.equal(ins.status, 0, ins.out);
  assert.ok(!existsSync(lock), "install released the lock");
  const refused = stepper(["install", fakeSite()], target);
  assert.equal(refused.status, 2, refused.out);
  assert.ok(!existsSync(lock), "a refused install released the lock");
  writeFileSync(lock, `${process.pid}\n`);
  const held = stepper(["remove"], target, { STEPPER_LOCK_WAIT_MS: "300" });
  assert.equal(held.status, 2, held.out);
  assert.ok(existsSync(manifest), "remove removed nothing while the lock was held");
  rmSync(lock);
  const rm = stepper(["remove"], target);
  assert.equal(rm.status, 0, rm.out);
  assert.ok(!existsSync(lock), "remove released the lock");
  assert.deepEqual(tree(target), before);
  assert.ok(!existsSync(manifest));
});
