// src/web/stepper-tools.ts, checked without the real stepper: a fake checkout (a folder with the http domain's
// register.py, a .git, bytecode and reports that must not be copied) and a fake Python that answers
// `stepper/main.py validate --json <paths>` and `stepper/main.py book <chapter>` the way the stepper does.
import { test } from "node:test";
import { strict as assert } from "node:assert";
import { spawn, spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";
import { acquireStepperLock, readBook, StepperUnavailable, stepperLockPath, UnknownChapter, validateWorkflows } from "./stepper-tools";

/** Where the tests' own folders go: read once, as the tests point TMPDIR elsewhere while the code under test runs. */
const SCRATCH_BASE = tmpdir();

function scratch(): string {
  const d = mkdtempSync(join(SCRATCH_BASE, "stepper-tools-test-"));
  process.on("exit", () => rmSync(d, { recursive: true, force: true }));
  return d;
}

/** Every path under dir, relative to it, sorted; folders end in "/". */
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

/** A folder shaped like a stepper checkout on main 491814f or later, with what a copy must leave out. */
function fakeCheckout(): string {
  const d = scratch();
  for (const dir of [".git", "stepper/domains/http", "stepper/sites/db", "stepper/__pycache__", "stepper/reports/old_run", "poms/shared"]) {
    mkdirSync(join(d, dir), { recursive: true });
  }
  writeFileSync(join(d, ".git/HEAD"), "ref: refs/heads/main\n");
  writeFileSync(join(d, "stepper/main.py"), "# the stepper's entry point\n");
  writeFileSync(join(d, "stepper/domains/http/register.py"), "# the stepper's http domain\n");
  writeFileSync(join(d, "stepper/sites/db/register.py"), "# db\n");
  writeFileSync(join(d, "stepper/__pycache__/main.cpython-313.pyc"), "bytecode");
  writeFileSync(join(d, "stepper/reports/old_run/run.log"), "an old run\n");
  writeFileSync(join(d, "poms/shared/config.py"), "# config\n");
  return d;
}

/** A site laid out like a rendered stepper-site/: poms/probe/ and stepper/sites/probe/. */
function fakeSite(): string {
  const d = scratch();
  mkdirSync(join(d, "poms/probe/pages"), { recursive: true });
  mkdirSync(join(d, "stepper/sites/probe"), { recursive: true });
  writeFileSync(join(d, "poms/probe/pages/base_page.py"), "# probe pom\n");
  writeFileSync(join(d, "stepper/sites/probe/register.py"), "# probe site\n");
  return d;
}

type Mode = "stepper" | "garbage";

/**
 * A fake STEPPER_PYTHON. Each call appends { cwd, args, has } to calls.jsonl, `has` saying which paths exist in its
 * working folder. In "stepper" mode, `validate --json` reports every path given: a workflow whose text holds
 * store_ide_as is invalid (unknown_param), one with a top-level domain is valid with a warning; one path gives one
 * report, several a map keyed by path; exit 1 when any is invalid. `book rulez` is unknown, as the stepper says it;
 * any other chapter prints "# <chapter>" and a line. In "garbage" mode it prints no JSON and exits 1.
 */
function fakePython(mode: Mode = "stepper"): { path: string; calls: () => { cwd: string; args: string[]; has: Record<string, boolean> }[] } {
  const dir = scratch();
  const py = join(dir, "python");
  const log = join(dir, "calls.jsonl");
  writeFileSync(py, `#!${process.execPath}
const fs = require("node:fs");
const args = process.argv.slice(2);
const has = {};
for (const p of [".git", "stepper/__pycache__", "stepper/reports", "stepper/main.py", "stepper/domains/http/register.py",
  "poms/shared/config.py", "poms/probe/pages/base_page.py", "stepper/sites/probe/register.py"]) has[p] = fs.existsSync(p);
fs.appendFileSync(${JSON.stringify(log)}, JSON.stringify({ cwd: process.cwd(), args, has }) + "\\n");
if (${JSON.stringify(mode)} === "garbage") {
  process.stdout.write("Traceback (most recent call last):\\n  File \\"stepper/main.py\\", line 1\\n");
  process.stderr.write("ImportError: boom from the fake\\n");
  process.exit(1);
}
if (args[0] !== "stepper/main.py") process.exit(9);
if (args[1] === "validate" && args[2] === "--json") {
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
  if (args[2] === "rulez") {
    console.error("error: no chapter 'rulez' — did you mean rules? Try book('contents').");
    process.exit(1);
  }
  console.log("# " + args[2] + "\\n\\nThe text of " + args[2] + ".");
  process.exit(0);
}
process.exit(9);
`);
  chmodSync(py, 0o755);
  const calls = () => (existsSync(log) ? readFileSync(log, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l)) : []);
  return { path: py, calls };
}

function workflow(dir: string, name: string, extra: Record<string, unknown>, top: Record<string, unknown> = {}): string {
  const p = join(dir, `${name}.json`);
  writeFileSync(p, JSON.stringify({ name, ...top, steps: [{ action: "probe_create", description: "add one", extra }] }));
  return p;
}

/** Runs fn with TMPDIR pointing at a fresh folder; gives fn's outcome and what is left in that folder afterwards. */
async function settled<T>(fn: () => Promise<T>) {
  const tmp = scratch();
  const saved = process.env.TMPDIR;
  process.env.TMPDIR = tmp;
  let value: T | undefined;
  let error: unknown;
  try { value = await fn(); } catch (e) { error = e; } finally {
    if (saved === undefined) delete process.env.TMPDIR; else process.env.TMPDIR = saved;
  }
  return { value, error, left: readdirSync(tmp) };
}

test("validateWorkflows: one valid workflow, run in a copy holding the site, and the copy is gone afterwards", async () => {
  const checkout = fakeCheckout();
  const before = tree(checkout);
  const site = fakeSite();
  const py = fakePython();
  const wf = workflow(scratch(), "good", { resource: "items" });

  const r = await settled(() => validateWorkflows({ siteDir: site, workflows: [wf], stepperDir: checkout, python: py.path }));
  assert.equal(r.error, undefined, String(r.error));
  assert.deepEqual(r.value, { reports: [{ path: wf, ok: true, errors: [], warnings: [] }] });
  const [call] = py.calls();
  assert.ok(call, "the fake Python ran");
  assert.deepEqual(call.args, ["stepper/main.py", "validate", "--json", wf]);
  assert.notEqual(call.cwd, checkout, "it runs in a copy, not the checkout");
  assert.equal(call.has["stepper/main.py"], true);
  assert.equal(call.has["stepper/domains/http/register.py"], true);
  assert.equal(call.has["poms/shared/config.py"], true);
  assert.equal(call.has["poms/probe/pages/base_page.py"], true, "the site's poms/ is copied in");
  assert.equal(call.has["stepper/sites/probe/register.py"], true, "the site's stepper/ is copied in");
  assert.equal(call.has[".git"], false, ".git is left out");
  assert.equal(call.has["stepper/__pycache__"], false, "__pycache__ is left out");
  assert.equal(call.has["stepper/reports"], false, "stepper/reports is left out");
  assert.ok(!existsSync(call.cwd), "the copy is removed");
  assert.deepEqual(r.left, [], "nothing is left in TMPDIR");
  assert.deepEqual(tree(checkout), before, "the checkout is not written");
});

test("validateWorkflows: several workflows, valid and invalid, come back in the order given with their issues", async () => {
  const dir = scratch();
  const bad = workflow(dir, "bad", { store_ide_as: "x" });
  const good = workflow(dir, "good", { resource: "items" });
  const warned = workflow(dir, "warned", { resource: "items" }, { domain: "web" });

  const r = await settled(() => validateWorkflows({ siteDir: fakeSite(), workflows: [bad, good, warned, bad], stepperDir: fakeCheckout(), python: fakePython().path }));
  assert.equal(r.error, undefined, String(r.error));
  const reports = r.value!.reports;
  assert.deepEqual(reports.map((x) => [x.path, x.ok]), [[bad, false], [good, true], [warned, true], [bad, false]]);
  assert.deepEqual(reports[0]!.errors, [{
    path: "steps[0].extra.store_ide_as", code: "unknown_param", severity: "error",
    message: "probe_create has no param 'store_ide_as' — did you mean 'store_id_as'?",
    fix: "use 'store_id_as'", see: "block/probe_create", did_you_mean: ["store_id_as"],
  }]);
  assert.deepEqual(reports[1]!.warnings, []);
  assert.deepEqual(reports[2]!.warnings.map((w) => w.code), ["deprecated_domain_key"]);
  assert.deepEqual(r.left, []);
});

test("validateWorkflows without a site validates against the checkout as it is", async () => {
  const py = fakePython();
  const wf = workflow(scratch(), "good", { resource: "items" });
  const r = await settled(() => validateWorkflows({ workflows: [wf], stepperDir: fakeCheckout(), python: py.path }));
  assert.equal(r.error, undefined, String(r.error));
  assert.equal(r.value!.reports[0]!.ok, true);
  assert.equal(py.calls()[0]!.has["stepper/sites/probe/register.py"], false);
  assert.deepEqual(r.left, []);
});

test("output that is not JSON throws StepperUnavailable naming the command and its last output, and removes the copy", async () => {
  const py = fakePython("garbage");
  const wf = workflow(scratch(), "good", { resource: "items" });
  const r = await settled(() => validateWorkflows({ siteDir: fakeSite(), workflows: [wf], stepperDir: fakeCheckout(), python: py.path }));
  assert.ok(r.error instanceof StepperUnavailable, `expected StepperUnavailable, got ${String(r.error)}`);
  const message = (r.error as Error).message;
  assert.match(message, /stepper\/main\.py validate --json/, "it names the command");
  assert.ok(message.includes(py.path), "it names the Python it ran");
  assert.match(message, /ImportError: boom from the fake/, "it gives the last output lines");
  const [call] = py.calls();
  assert.ok(call && !existsSync(call.cwd), "the copy is removed after a failure too");
  assert.deepEqual(r.left, []);
});

test("a Python that cannot start throws StepperUnavailable, and the copy is removed", async () => {
  const missing = join(scratch(), "no-such-python");
  const r = await settled(() => validateWorkflows({ workflows: [workflow(scratch(), "good", {})], stepperDir: fakeCheckout(), python: missing }));
  assert.ok(r.error instanceof StepperUnavailable, `expected StepperUnavailable, got ${String(r.error)}`);
  assert.ok((r.error as Error).message.includes(missing));
  assert.deepEqual(r.left, []);
});

test("a checkout without stepper/domains/http/register.py is StepperUnavailable naming main 491814f, before any copy", async () => {
  const checkout = fakeCheckout();
  rmSync(join(checkout, "stepper/domains"), { recursive: true });
  const py = fakePython();
  const r = await settled(() => validateWorkflows({ workflows: [workflow(scratch(), "good", {})], stepperDir: checkout, python: py.path }));
  assert.ok(r.error instanceof StepperUnavailable, String(r.error));
  assert.match((r.error as Error).message, /stepper\/domains\/http\/register\.py/);
  assert.match((r.error as Error).message, /main 491814f or later/);
  assert.deepEqual(py.calls(), []);
  assert.deepEqual(r.left, []);

  const missing = await settled(() => validateWorkflows({ workflows: [workflow(scratch(), "good", {})], stepperDir: join(scratch(), "nothing-here"), python: py.path }));
  assert.ok(missing.error instanceof StepperUnavailable, String(missing.error));
  assert.deepEqual(missing.left, []);
});

test("a site file that is already in the checkout is refused, and the copy is removed", async () => {
  const checkout = fakeCheckout();
  const site = fakeSite();
  mkdirSync(join(site, "poms/shared"), { recursive: true });
  writeFileSync(join(site, "poms/shared/config.py"), "# the site's own\n");
  const py = fakePython();
  const r = await settled(() => validateWorkflows({ siteDir: site, workflows: [workflow(scratch(), "good", {})], stepperDir: checkout, python: py.path }));
  assert.ok(r.error instanceof Error, String(r.error));
  assert.match((r.error as Error).message, /poms\/shared\/config\.py/);
  assert.deepEqual(py.calls(), [], "nothing ran");
  assert.deepEqual(r.left, []);
  assert.equal(readFileSync(join(checkout, "poms/shared/config.py"), "utf8"), "# config\n");
});

test("a workflow that is not a file is refused before anything is copied", async () => {
  const py = fakePython();
  const r = await settled(() => validateWorkflows({ workflows: [join(scratch(), "missing.json")], stepperDir: fakeCheckout(), python: py.path }));
  assert.ok(r.error instanceof Error, String(r.error));
  assert.match((r.error as Error).message, /missing\.json/);
  assert.deepEqual(py.calls(), []);
  assert.deepEqual(r.left, []);
});

test("readBook: each chapter in turn, with the site installed, and the copy removed", async () => {
  const py = fakePython();
  const r = await settled(() => readBook({ siteDir: fakeSite(), chapters: ["rules", "site/probe"], stepperDir: fakeCheckout(), python: py.path }));
  assert.equal(r.error, undefined, String(r.error));
  assert.deepEqual(r.value, [
    { chapter: "rules", text: "# rules\n\nThe text of rules." },
    { chapter: "site/probe", text: "# site/probe\n\nThe text of site/probe." },
  ]);
  const calls = py.calls();
  assert.deepEqual(calls.map((c) => c.args), [["stepper/main.py", "book", "rules"], ["stepper/main.py", "book", "site/probe"]]);
  assert.equal(calls[0]!.cwd, calls[1]!.cwd, "both chapters are read in the same copy");
  assert.equal(calls[0]!.has["stepper/sites/probe/register.py"], true);
  assert.ok(!existsSync(calls[0]!.cwd));
  assert.deepEqual(r.left, []);
});

test("readBook: an unknown chapter throws UnknownChapter with the stepper's suggestion, and the copy is removed", async () => {
  const py = fakePython();
  const r = await settled(() => readBook({ chapters: ["rulez"], stepperDir: fakeCheckout(), python: py.path }));
  assert.ok(r.error instanceof UnknownChapter, String(r.error));
  assert.match((r.error as Error).message, /did you mean rules/);
  assert.deepEqual(r.left, []);
});

test("readBook: a stepper that answers with garbage is StepperUnavailable; a chapter that looks like an option is refused", async () => {
  const r = await settled(() => readBook({ chapters: ["rules"], stepperDir: fakeCheckout(), python: fakePython("garbage").path }));
  assert.ok(r.error instanceof StepperUnavailable, String(r.error));
  assert.match((r.error as Error).message, /stepper\/main\.py book rules/);
  assert.deepEqual(r.left, []);

  const py = fakePython();
  const opt = await settled(() => readBook({ chapters: ["--help"], stepperDir: fakeCheckout(), python: py.path }));
  assert.ok(opt.error instanceof Error, String(opt.error));
  assert.deepEqual(py.calls(), []);
  assert.deepEqual(opt.left, []);
});

// ── The checkout lock ─────────────────────────────────────────────────────────

const pause = (ms: number) => new Promise((done) => setTimeout(done, ms));

test("a held checkout lock makes validate wait without copying; it validates once the lock is released, and leaves no lock", async () => {
  const checkout = fakeCheckout();
  const py = fakePython();
  const wf = workflow(scratch(), "good", { resource: "items" });
  const lock = stepperLockPath(checkout);
  assert.ok(!lock.startsWith(checkout + "/"), `the lock ${lock} lies outside the checkout`);

  const release = await acquireStepperLock(checkout);
  assert.equal(readFileSync(lock, "utf8").trim(), String(process.pid), "the lock records its holder's pid");
  const r = settled(() => validateWorkflows({ siteDir: fakeSite(), workflows: [wf], stepperDir: checkout, python: py.path }));
  await pause(800);
  assert.equal(py.calls().length, 0, "nothing ran while the lock was held");
  release();
  const done = await r;
  assert.equal(done.error, undefined, String(done.error));
  assert.equal(done.value!.reports[0]!.ok, true);
  assert.equal(py.calls().length, 1);
  assert.deepEqual(done.left, [], "the copy is gone");
  assert.ok(!existsSync(lock), "validate released the lock");
});

test("a checkout lock whose pid is gone is taken over at once", async () => {
  const checkout = fakeCheckout();
  const py = fakePython();
  const wf = workflow(scratch(), "good", { resource: "items" });
  const dead = spawnSync(process.execPath, ["-e", ""]).pid;
  assert.ok(dead > 0);
  writeFileSync(stepperLockPath(checkout), `${dead}\n`);
  const t0 = Date.now();
  const done = await settled(() => validateWorkflows({ workflows: [wf], stepperDir: checkout, python: py.path }));
  assert.equal(done.error, undefined, String(done.error));
  assert.equal(done.value!.reports[0]!.ok, true);
  assert.ok(Date.now() - t0 < 5000, "no wait for a dead holder");
  assert.ok(!existsSync(stepperLockPath(checkout)), "the taken-over lock is released");
});

test("a takeover guard and a lock both left by dead pids are cleared, the lock taken at once, and neither is left", async () => {
  const checkout = fakeCheckout();
  const py = fakePython();
  const wf = workflow(scratch(), "good", { resource: "items" });
  const dead = spawnSync(process.execPath, ["-e", ""]).pid;
  assert.ok(dead > 0);
  const lock = stepperLockPath(checkout);
  writeFileSync(lock, `${dead}\n`);
  writeFileSync(`${lock}.takeover`, `${dead}\n`);
  const t0 = Date.now();
  const done = await settled(() => validateWorkflows({ workflows: [wf], stepperDir: checkout, python: py.path }));
  assert.equal(done.error, undefined, String(done.error));
  assert.equal(done.value!.reports[0]!.ok, true);
  assert.ok(Date.now() - t0 < 5000, "no wait for a dead holder or a dead taker");
  assert.ok(!existsSync(lock), "the taken-over lock is released");
  assert.ok(!existsSync(`${lock}.takeover`), "the dead taker's guard is gone");
});

test("a takeover guard a live process holds is left alone, and the dead lock is not moved under it", async () => {
  const checkout = fakeCheckout();
  const py = fakePython();
  const wf = workflow(scratch(), "good", { resource: "items" });
  const dead = spawnSync(process.execPath, ["-e", ""]).pid;
  const lock = stepperLockPath(checkout);
  writeFileSync(lock, `${dead}\n`);
  writeFileSync(`${lock}.takeover`, `${process.pid}\n`);
  const waiting = settled(() => validateWorkflows({ workflows: [wf], stepperDir: checkout, python: py.path }));
  await new Promise((r) => setTimeout(r, 300));
  assert.equal(readFileSync(lock, "utf8").trim(), String(dead), "no one moves the lock while a live taker holds the guard");
  assert.equal(py.calls().length, 0, "nothing ran meanwhile");
  rmSync(`${lock}.takeover`);
  const done = await waiting;
  assert.equal(done.error, undefined, String(done.error));
  assert.equal(done.value!.reports[0]!.ok, true);
  assert.ok(!existsSync(lock) && !existsSync(`${lock}.takeover`), "nothing is left");
});

test("a lock a live process keeps past STEPPER_LOCK_WAIT_MS is StepperUnavailable naming its pid, with no copy made", async () => {
  const checkout = fakeCheckout();
  const py = fakePython();
  const wf = workflow(scratch(), "good", { resource: "items" });
  const holder = spawn(process.execPath, ["-e", "setTimeout(() => {}, 60000)"], { stdio: "ignore" });
  const lock = stepperLockPath(checkout);
  writeFileSync(lock, `${holder.pid}\n`);
  const saved = process.env.STEPPER_LOCK_WAIT_MS;
  process.env.STEPPER_LOCK_WAIT_MS = "500";
  try {
    const done = await settled(() => validateWorkflows({ workflows: [wf], stepperDir: checkout, python: py.path }));
    assert.ok(done.error instanceof StepperUnavailable, String(done.error));
    assert.match((done.error as Error).message, new RegExp(`locked by pid ${holder.pid}`));
    assert.equal(py.calls().length, 0);
    assert.deepEqual(done.left, [], "no copy was made");
    assert.equal(readFileSync(lock, "utf8").trim(), String(holder.pid), "a live holder's lock is left alone");
  } finally {
    if (saved === undefined) delete process.env.STEPPER_LOCK_WAIT_MS; else process.env.STEPPER_LOCK_WAIT_MS = saved;
    holder.kill("SIGKILL");
    rmSync(lock, { force: true });
  }
});
