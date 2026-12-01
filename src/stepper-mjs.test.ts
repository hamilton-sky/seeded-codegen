// trial/stepper.mjs, checked without Python, a network or the real stepper checkout: install/remove of a scratch
// site against a scratch folder standing in for STEPPER_DIR, and run's refusals and clean-up. The http domain the
// workflows use is the stepper's own (stepper/domains/http/ in playwright-stepper-framework main 491814f or later),
// tested there.
import { test } from "node:test";
import { strict as assert } from "node:assert";
import { spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";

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
 * one passed step.
 */
function recordingPython(dir: string): { path: string; records: () => { sites: string[]; domains: string[]; poms: string[]; urls: Record<string, string> }[] } {
  const py = join(dir, "recording-python");
  const log = join(dir, "records.jsonl");
  writeFileSync(py, `#!${process.execPath}
const fs = require("node:fs");
const args = process.argv.slice(2);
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
