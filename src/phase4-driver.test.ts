// trial/phase4/driver.mjs and trial/phase4/report.mjs, checked with no model, no browser and no network. The claude CLI
// is a fake named by PHASE4_CLAUDE (one self-contained file both arms can run: the seeded runner runs it with the
// parent's environment, the plain runner inside its isolation, where it can write only into the cell's app/), the
// generator a fake named by PHASE4_BUILD, trial/stepper.mjs a fake named by PHASE4_STEPPER_MJS (the real one is never
// run here) and the screenshot Python a fake named by STEPPER_PYTHON. Plain runs get PHASE4_UNSHARE=/nonexistent
// (isolation_unavailable, no call) except in the start-order test, which builds the real isolation (Linux and root, as
// commands.md says) around the fake with a dummy HOME, sign-in file and probe server. Every run writes only under its
// own temporary PHASE4_RUNS, PHASE4_RESULTS and --report (spec.md § Interfaces, "Tests share no repo path").
import { test } from "node:test";
import { strict as assert } from "node:assert";
import { spawn, spawnSync, type ChildProcess } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import * as https from "node:https";
import { tmpdir } from "node:os";
import { basename, dirname, join, relative } from "node:path";

const repo = join(__dirname, "..");
const DRIVER = join(repo, "trial", "phase4", "driver.mjs");
const REPORT = join(repo, "trial", "phase4", "report.mjs");
const LONG = { timeout: 10 * 60 * 1000 };

const ROWS: [string, string][] = [["plain", "haiku"], ["seeded", "haiku"], ["plain", "opus"], ["seeded", "opus"]];
/**
 * The cells come from the wired targets (folders of targets/ with target.json and workflows/), as the driver counts
 * them, so this file holds with 5 targets or 8. spec.md § Story 5: target by target, and within a target plain-haiku,
 * seeded-haiku, plain-opus, seeded-opus.
 */
const { startOrder, wiredTargets } = require(DRIVER) as { startOrder: (t: string[]) => string[]; wiredTargets: () => string[] };
const ORDER: string[] = startOrder(wiredTargets());
const TARGETS: string[] = [...new Set(ORDER.map((c) => c.split("-").slice(2).join("-")))];
const CELLS = [...ORDER].sort();
/** spec.md § Interfaces, `RULE_WORKFLOWS`, written here on its own: each rule target and its rule workflow. */
const RULE_WORKFLOWS: Record<string, string> = { inventory: "inventory_archive", booking: "booking_overlaps", orders: "orders_stock", projects: "projects_workflow" };
/** The five targets of run 1, which the run-2 report compares. */
const OLD_TARGETS = ["todo", "books", "contacts", "inventory", "blog"];
const MODELS: Record<string, string> = { haiku: "claude-haiku-5-5", opus: "claude-opus-5-5" };
/** spec.md § Interfaces, the driver's spend rule: plain $1 / $4, seeded 5 x $0.25 / 5 x $1. */
const CELL_CAP: Record<string, number> = { "plain-haiku": 1, "plain-opus": 4, "seeded-haiku": 1.25, "seeded-opus": 5 };
const capOf = (cell: string): number => CELL_CAP[cell.split("-").slice(0, 2).join("-")]!;
const partsOf = (cell: string) => {
  const [arm, model, ...rest] = cell.split("-");
  return { arm: arm!, model: model!, target: rest.join("-") };
};
const DEPS = ["express", "zod", "drizzle-orm", "@electric-sql/pglite", "react", "panel-frame-ui"];

const temps: string[] = [];
process.on("exit", () => { for (const d of temps) rmSync(d, { recursive: true, force: true }); });
function temp(prefix: string): string {
  const d = mkdtempSync(join(tmpdir(), prefix));
  temps.push(d);
  return d;
}

const read = (p: string): string => readFileSync(p, "utf8");
const readJson = (p: string): any => JSON.parse(read(p));
const writeJson = (p: string, v: unknown): void => { mkdirSync(dirname(p), { recursive: true }); writeFileSync(p, JSON.stringify(v, null, 2) + "\n"); };
const linesOf = (t: string): string[] => t.split("\n").map((l) => l.replace(/\r$/, ""));
const lastLine = (t: string): string => linesOf(t.trim()).at(-1) ?? "";
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Every file under dir with its content, relative to dir, sorted. */
function snapshot(dir: string): [string, string][] {
  const out: [string, string][] = [];
  const walk = (d: string) => {
    for (const e of readdirSync(d, { withFileTypes: true })) {
      const full = join(d, e.name);
      if (e.isDirectory()) walk(full); else out.push([relative(dir, full), read(full)]);
    }
  };
  if (existsSync(dir)) walk(dir);
  return out.sort((a, b) => a[0].localeCompare(b[0]));
}

interface Ran { status: number | null; signal: NodeJS.Signals | null; stdout: string; out: string }
function run(cmd: string, args: string[], env: NodeJS.ProcessEnv, onSpawn?: (p: ChildProcess) => void): Promise<Ran> {
  return new Promise((done) => {
    const p = spawn(cmd, args, { cwd: repo, env, stdio: ["ignore", "pipe", "pipe"] });
    if (onSpawn) onSpawn(p);
    let stdout = "";
    let stderr = "";
    p.stdout.on("data", (d) => { stdout += d; });
    p.stderr.on("data", (d) => { stderr += d; });
    p.on("close", (status, signal) => done({ status, signal, stdout, out: stdout + stderr }));
  });
}

/** Our environment without the outer test runner's context and without any PHASE4_ variable. */
function baseEnv(): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = { ...process.env };
  delete env.NODE_TEST_CONTEXT;
  for (const k of Object.keys(env)) if (k.startsWith("PHASE4_")) delete env[k];
  return env;
}

// ---------- The fakes ----------

interface FakeCli { mode?: "ok" | "nojson" | "hang"; cost?: number; sleepMs?: number; breakLedger?: boolean }

/**
 * One fake claude CLI for both arms, self-contained (the plain runner binds only this file into its isolation). Each
 * call records {ev: start|end, cell, t, pid}: a seeded call (it has --json-schema; cwd <runs>/seeded/<t>/<m>) into the
 * log beside it, a plain call (cwd <runs>/plain/<t>/<m>/app, the only place it can write) into fake-calls.jsonl there.
 * `ok` prints the CLI's JSON with total_cost_usd `cost`, `nojson` prints nothing and exits 137, `hang` never ends and
 * appends to a beat file every 100 ms. With breakLedger a seeded call first turns <runs>/spend.jsonl into a folder, so
 * the driver's next ledger append fails.
 */
function fakeClaude(o: FakeCli, dir = temp("p4-driver-claude-")): { path: string; log: string; beat: string } {
  const log = join(dir, "calls.jsonl");
  const beat = join(dir, "beat.txt");
  const cfg = { mode: o.mode ?? "ok", cost: o.cost ?? 0.01, sleepMs: o.sleepMs ?? 0, breakLedger: o.breakLedger ?? false, log, beat };
  const file = join(dir, "claude");
  writeFileSync(file, `#!${process.execPath}
'use strict';
const CFG = ${JSON.stringify(cfg)};
const fs = require('node:fs');
const path = require('node:path');
const argv = process.argv.slice(2);
const seeded = argv.includes('--json-schema');
const cwd = process.cwd();
const parts = cwd.split('/');
const [arm, target, model] = seeded ? parts.slice(-3) : parts.slice(-4, -1);
const cell = arm + '-' + model + '-' + target;
const rec = (ev) => fs.appendFileSync(seeded ? CFG.log : path.join(cwd, 'fake-calls.jsonl'),
  JSON.stringify({ ev, cell, t: Date.now(), pid: process.pid }) + '\\n');
rec('start');
if (CFG.breakLedger && seeded) {
  const ledger = path.join(cwd, '..', '..', '..', 'spend.jsonl');
  fs.rmSync(ledger, { force: true });
  fs.mkdirSync(ledger, { recursive: true });
}
const finish = () => {
  rec('end');
  if (CFG.mode === 'nojson') { process.stderr.write('killed\\n'); process.exitCode = 137; return; }
  process.stdout.write(JSON.stringify({ type: 'result', subtype: 'success', is_error: false, num_turns: 1, result: 'done',
    session_id: 'sess-' + cell, total_cost_usd: CFG.cost, structured_output: { resources: [] },
    usage: { input_tokens: 100, output_tokens: 20, cache_read_input_tokens: 5, cache_creation_input_tokens: 7 } }) + '\\n');
};
if (CFG.mode === 'hang') setInterval(() => fs.appendFileSync(CFG.beat, 'x'), 100);
else setTimeout(finish, CFG.sleepMs);
`);
  chmodSync(file, 0o755);
  return { path: file, log, beat };
}

/** A fake generator: makes app/ and exits 0; with killParent it SIGKILLs the seeded runner first (no run.json). */
function fakeBuild(o: { killParent?: boolean } = {}): string {
  const file = join(temp("p4-driver-build-"), "build.js");
  writeFileSync(file, `'use strict';
const fs = require('node:fs');
const [, app] = process.argv.slice(2);
if (${JSON.stringify(Boolean(o.killParent))}) process.kill(process.ppid, 'SIGKILL');
fs.mkdirSync(app, { recursive: true });
console.log('ok: a fake generation');
`);
  return file;
}

interface FakeStepper {
  /** Workflow stems `validate` reports invalid, with a misspelled param. */
  invalid?: string[];
  /** `validate` cannot run: it prints this and exits 2. */
  validateFails?: string;
  /** `run` refuses: it prints this and exits 2. */
  runRefuses?: string;
}

/**
 * A fake trial/stepper.mjs with the real one's lines. `run`: every workflow passes. `validate --spec <f> --name <t>
 * <workflow.json>...`: each workflow valid (or invalid, as told), then the totals. Every call is recorded in `log`: its
 * argv and the variables the driver's validate passes on (and one it must not).
 */
function fakeStepper(o: FakeStepper = {}): { path: string; log: string; calls: () => { argv: string[]; env: Record<string, string | null> }[] } {
  const dir = temp("p4-driver-stepper-");
  const file = join(dir, "stepper.mjs");
  const log = join(dir, "calls.jsonl");
  writeFileSync(file, `import fs from 'node:fs';
import path from 'node:path';
const CFG = ${JSON.stringify({ ...o, log })};
const [cmd, ...rest] = process.argv.slice(2);
const env = {};
for (const k of ['STEPPER_DIR', 'STEPPER_PYTHON', 'P4_TEST_SECRET']) env[k] = process.env[k] ?? null;
fs.appendFileSync(CFG.log, JSON.stringify({ argv: process.argv.slice(2), env }) + '\\n');
const stem = (w) => path.basename(w).replace(/\\.json$/, '');
if (cmd === 'validate') {
  if (CFG.validateFails) { console.error(CFG.validateFails); process.exit(2); }
  let args = rest;
  while (args[0] && args[0].startsWith('--')) args = args.slice(2);
  let bad = 0;
  for (const w of args) {
    if ((CFG.invalid ?? []).includes(stem(w))) {
      bad++;
      console.log(stem(w) + ': invalid');
      console.log("  steps[4].extra.store_ide_as unknown_param: todo_create has no param 'store_ide_as'; fix: use 'store_id_as'");
    } else console.log(stem(w) + ': valid');
  }
  console.log((args.length - bad) + ' valid, ' + bad + ' invalid');
  process.exit(bad ? 1 : 0);
}
if (CFG.runRefuses) { console.error(CFG.runRefuses); process.exit(2); }
const wfs = process.argv.slice(2).filter((a) => a.endsWith('.json'));
for (const w of wfs) console.log(stem(w) + ': passed');
console.log(wfs.length + ' passed, 0 failed');
`);
  const calls = () => (existsSync(log) ? read(log).split("\n").filter(Boolean).map((l) => JSON.parse(l)) : []);
  return { path: file, log, calls };
}

/**
 * A fake STEPPER_PYTHON for screenshots.py: one PNG per page and theme of <appDir>/ui-pages.json. It also answers the
 * seeded runner's `stepper/main.py book <chapter>` with a line of text.
 */
function fakePython(): string {
  const file = join(temp("p4-driver-python-"), "python");
  writeFileSync(file, `#!${process.execPath}
const fs = require('node:fs');
const path = require('node:path');
if (process.argv[2] === 'stepper/main.py' && process.argv[3] === 'book') { console.log('the book chapter ' + process.argv[4]); process.exit(0); }
const [, appDir, , outDir] = process.argv.slice(2);
const { pages } = JSON.parse(fs.readFileSync(path.join(appDir, 'ui-pages.json'), 'utf8'));
fs.mkdirSync(outDir, { recursive: true });
for (const p of pages) for (const th of ['light', 'dark']) fs.writeFileSync(path.join(outDir, p.resource + '-' + p.page + '-' + th + '.png'), 'png');
console.log(pages.length * 2 + ' screenshots');
`);
  chmodSync(file, 0o755);
  return file;
}

/** A local HTTPS server with a self-signed certificate, for the plain runner's probe; its CA lies under /tmp. */
let tlsServer: Promise<{ url: string; ca: string }> | undefined;
function tls(): Promise<{ url: string; ca: string }> {
  tlsServer ??= (async (): Promise<{ url: string; ca: string }> => {
    const dir = temp("p4-driver-tls-");
    const key = join(dir, "key.pem");
    const ca = join(dir, "ca.pem");
    const r = spawnSync("openssl", ["req", "-x509", "-newkey", "rsa:2048", "-nodes", "-keyout", key, "-out", ca, "-days", "2",
      "-subj", "/CN=127.0.0.1", "-addext", "subjectAltName=IP:127.0.0.1"], { encoding: "utf8" });
    assert.equal(r.status, 0, `openssl could not make a test certificate: ${r.stderr}`);
    const server = https.createServer({ key: readFileSync(key), cert: readFileSync(ca) }, (_q, s) => { s.end("probe"); });
    return new Promise<{ url: string; ca: string }>((res) => server.listen(0, "127.0.0.1", () => {
      server.unref();
      const addr = server.address();
      res({ url: `https://127.0.0.1:${typeof addr === "object" && addr ? addr.port : 0}/`, ca });
    }));
  })();
  return tlsServer;
}

// ---------- A driver setup ----------

interface Call { cell: string; start: number; end?: number }

interface SetupOpts extends FakeCli { limit?: number; isolation?: boolean; killParent?: boolean }

async function setup(o: SetupOpts = {}) {
  const root = temp("p4-driver-");
  const runs = join(root, "runs");
  const results = join(root, "results");
  mkdirSync(runs);
  const claude = fakeClaude(o);
  // A dummy HOME and sign-in file, so neither the host's credentials nor its token is ever looked at.
  const home = join(root, "home");
  mkdirSync(join(home, ".claude"), { recursive: true });
  writeFileSync(join(home, ".claude", ".credentials.json"), "{\"dummy\":true}", { mode: 0o600 });
  const signIn = join(root, "signin", ".claude", "remote", ".oauth_token");
  mkdirSync(dirname(signIn), { recursive: true });
  writeFileSync(signIn, "dummy-token", { mode: 0o600 });
  const stepperDir = join(root, "stepper-checkout");
  mkdirSync(join(stepperDir, "stepper", "domains", "http"), { recursive: true });
  writeFileSync(join(stepperDir, "stepper", "domains", "http", "register.py"), "");
  let env: NodeJS.ProcessEnv = baseEnv();
  if (o.isolation) {
    // As src/phase4-plain.test.ts does: no proxy or CA variable of ours, the probe goes direct to the local server.
    for (const k of Object.keys(env)) if (/proxy/i.test(k) || ["NODE_EXTRA_CA_CERTS", "SSL_CERT_FILE", "CURL_CA_BUNDLE"].includes(k)) delete env[k];
    const t = await tls();
    env = { ...env, LANG: "C.UTF-8", TERM: "xterm-256color", PHASE4_PROBE_URL: t.url, NODE_EXTRA_CA_CERTS: t.ca };
  } else {
    env.PHASE4_UNSHARE = "/nonexistent/unshare";
  }
  env = {
    ...env, HOME: home, PHASE4_SIGN_IN_FILE: signIn, PHASE4_RUNS: runs, PHASE4_RESULTS: results, PHASE4_CLAUDE: claude.path,
    PHASE4_BUILD: fakeBuild({ killParent: o.killParent }), PHASE4_STEPPER_MJS: fakeStepper().path, STEPPER_PYTHON: fakePython(),
    STEPPER_DIR: stepperDir, PHASE4_MAX_TOTAL_USD: String(o.limit ?? 0),
  };
  const cellDir = (cell: string) => { const p = partsOf(cell); return join(runs, p.arm, p.target, p.model); };
  const s = {
    root, runs, results, env, claude,
    driver: (args: string[] = [], extra: NodeJS.ProcessEnv = {}, onSpawn?: (p: ChildProcess) => void) =>
      run(process.execPath, [DRIVER, ...args], { ...env, ...extra }, onSpawn),
    cellDir,
    runPath: (cell: string) => join(cellDir(cell), "run.json"),
    resultPath: (cell: string) => join(results, "runs", `${cell}.json`),
    hasResult: (cell: string) => existsSync(join(results, "runs", `${cell}.json`)),
    result: (cell: string): any => readJson(join(results, "runs", `${cell}.json`)),
    allRuns: (): any[] => readJson(join(results, "all-runs.json")),
    ledgerText: () => (existsSync(join(runs, "spend.jsonl")) ? read(join(runs, "spend.jsonl")) : ""),
    ledger: (): any[] => s.ledgerText().split("\n").filter(Boolean).map((l) => JSON.parse(l)),
    /** Model calls in the order they started, both arms. */
    calls: (): Call[] => {
      const evs: any[] = [];
      if (existsSync(claude.log)) evs.push(...read(claude.log).split("\n").filter(Boolean).map((l) => JSON.parse(l)));
      for (const t of TARGETS) for (const m of ["haiku", "opus"]) {
        const p = join(runs, "plain", t, m, "app", "fake-calls.jsonl");
        if (existsSync(p)) evs.push(...read(p).split("\n").filter(Boolean).map((l) => JSON.parse(l)));
      }
      return evs.filter((e) => e.ev === "start").sort((a, b) => a.t - b.t)
        .map((e) => ({ cell: e.cell, start: e.t, end: evs.find((x) => x.ev === "end" && x.cell === e.cell && x.pid === e.pid)?.t }));
    },
    /** A run.json as an arm runner writes it (spec.md § Interfaces), for a cell that then needs judging only. */
    writeRun: (cell: string, over: Record<string, unknown> = {}) => {
      const p = partsOf(cell);
      const dir = cellDir(cell);
      const app = over.app === undefined ? join(dir, "app") : over.app;
      if (typeof app === "string") mkdirSync(app, { recursive: true });
      const r = {
        arm: p.arm, target: p.target, model: p.model, modelId: MODELS[p.model], status: "ok", reason: "", seconds: 42, calls: 1,
        costUsd: 0.1, costEstimated: false, tokens: { input: 1000, output: 200, cacheRead: 10, cacheCreation: 20 }, turns: 5,
        startedAt: new Date(Date.now() - 3_600_000).toISOString(), subtype: "success", isError: false,
        retries: p.arm === "plain" ? null : 0, app, ...(p.arm === "seeded" ? { spec: null, custom: [] } : {}), ...over,
      };
      writeJson(join(dir, "run.json"), r);
      return r;
    },
    writeResult: (cell: string, over: Record<string, unknown> = {}) => writeJson(join(results, "runs", `${cell}.json`), makeResult(cell, over)),
  };
  return s;
}

/** The prefix sums of the ledger in line order: recorded spend before each line. */
const spentBefore = (ledger: any[]) => ledger.map((_, i) => ledger.slice(0, i).reduce((a, l) => a + l.costUsd, 0));

// ---------- A result as spec.md § Interfaces gives it, for the report ----------

function makeResult(cell: string, over: Record<string, unknown> = {}): any {
  const { arm, model, target } = partsOf(cell);
  const ooc = (handling: string) => (RULE_WORKFLOWS[target]
    ? { handling, declared: { hooks: [], actions: [] }, archivedField: false, customWritten: false, ruleWorkflowPassed: false, stoppedAt: null }
    : null);
  if (over.status === "budget_stop") {
    return {
      cell, arm, model, modelId: MODELS[model], target, status: "budget_stop",
      reason: "budget stop: $24.00 recorded + $0.00 reserved + $4.00 cap > $25 limit", infra: false, seconds: null,
      judgeSeconds: null, calls: 0, costUsd: 0, costEstimated: false,
      tokens: { input: null, output: null, cacheRead: null, cacheCreation: null }, turns: null, retries: null,
      subtype: null, isError: null, startedAt: null, ...(arm === "seeded" ? { spec: null, custom: [] } : {}),
      acceptance: null, workflows: null, fits: null, screenshots: null, outOfCoverage: ooc("not run"), ...over,
    };
  }
  const wfs = readdirSync(join(repo, "targets", target, "workflows")).filter((f) => f.endsWith(".json")).map((f) => f.replace(/\.json$/, "")).sort();
  return {
    cell, arm, model, modelId: MODELS[model], target, status: "ok", reason: "acceptance: 2 of 6 failed", infra: false,
    seconds: 300, judgeSeconds: 90, calls: arm === "plain" ? 1 : 2, costUsd: 0.5, costEstimated: false,
    tokens: { input: 5000, output: 1200, cacheRead: 300, cacheCreation: 400 }, turns: 12, retries: arm === "plain" ? null : 1,
    subtype: "success", isError: false, startedAt: "2026-12-01T10:00:00.000Z",
    ...(arm === "seeded" ? { spec: "/x/spec.json", custom: [] } : {}),
    acceptance: { ok: false, ran: true, pass: 4, fail: 2, reason: "2 of 6 failed" },
    workflows: { ok: true, ran: true, passed: wfs.length, failed: 0, results: wfs.map((w) => ({ workflow: w, passed: true, reason: "" })), reason: "" },
    fits: { ok: true, ran: true, missingDeps: [], typecheck: { ok: true, reason: "" }, test: { ok: true, reason: "" }, build: { ok: true, reason: "" }, reason: "" },
    screenshots: { ok: false, ran: true, taken: 0, expected: 12, files: [], reason: "the app did not answer" },
    outOfCoverage: ooc(arm === "plain" ? "plain" : "implemented"),
    ...over,
  };
}

// ---------- The driver ----------

test("every cell gets a result with a reason and all-runs.json holds every cell, sorted; a second run skips them all; a run.json with no result is judged", LONG, async () => {
  const s = await setup();
  for (const cell of CELLS) s.writeRun(cell);
  const r = await s.driver();
  assert.equal(r.status, 0, r.out);
  assert.equal(lastLine(r.stdout), `phase4: ${CELLS.length} of ${CELLS.length} cells have a result`);
  const printed = linesOf(r.stdout);
  for (const cell of CELLS) {
    const res = s.result(cell);
    assert.equal(res.cell, cell);
    assert.ok(typeof res.reason === "string" && res.reason.length > 0, `${cell} says why`);
    assert.ok(printed.includes(`${cell}: ${res.reason}`), `the driver prints "${cell}: ${res.reason}"`);
    assert.ok(!("app" in res), "run.json's app is not carried");
    assert.equal(res.acceptance.reason, "no package.json", `${cell} was judged`);
    assert.equal(res.costUsd, 0.1, "run.json's fields are merged in");
  }
  assert.deepEqual(s.allRuns().map((x) => x.cell), CELLS, `all-runs.json: ${CELLS.length} entries sorted by cell`);
  assert.deepEqual(s.allRuns(), CELLS.map((c) => s.result(c)));
  assert.deepEqual(s.calls(), [], "cells with a run.json need no model call");

  const before = CELLS.map((c) => read(s.resultPath(c)));
  const again = await s.driver();
  assert.equal(again.status, 0, again.out);
  for (const cell of CELLS) assert.ok(linesOf(again.stdout).includes(`${cell}: skipped (result exists)`), `${cell} is skipped`);
  assert.deepEqual(CELLS.map((c) => read(s.resultPath(c))), before, "no result is rewritten");
  assert.deepEqual(s.calls(), [], "no model call");

  rmSync(s.resultPath("seeded-haiku-books"));
  const third = await s.driver();
  assert.equal(third.status, 0, third.out);
  assert.equal(s.result("seeded-haiku-books").acceptance.reason, "no package.json", "judged again from its run.json");
  assert.deepEqual(s.calls(), [], "no model call");
  assert.ok(existsSync(s.runPath("seeded-haiku-books")), "its run.json is kept");
});

test("--rejudge re-judges a cell with no model call and leaves the ledger and run.json as they were; it refuses a cell with no run.json", LONG, async () => {
  const s = await setup();
  for (const cell of CELLS) s.writeResult(cell, { reason: "pre-existing" });
  s.writeRun("plain-haiku-todo");
  await s.driver();
  const ledger = s.ledgerText();
  assert.equal(s.ledger().length, 1, `one ledger line for the run.json: ${ledger}`);
  const runBytes = read(s.runPath("plain-haiku-todo"));
  const others = CELLS.filter((c) => c !== "plain-haiku-todo").map((c) => read(s.resultPath(c)));
  const r = await s.driver(["--rejudge", "plain-haiku-todo"]);
  assert.equal(r.status, 0, r.out);
  const res = s.result("plain-haiku-todo");
  assert.notEqual(res.reason, "pre-existing", "judged again");
  assert.equal(res.acceptance.reason, "no package.json");
  assert.equal(s.ledgerText(), ledger, "the ledger is as it was");
  assert.equal(read(s.runPath("plain-haiku-todo")), runBytes, "run.json is kept as it was");
  assert.deepEqual(CELLS.filter((c) => c !== "plain-haiku-todo").map((c) => read(s.resultPath(c))), others);
  assert.deepEqual(s.calls(), []);

  const blog = read(s.resultPath("seeded-opus-blog"));
  const refused = await s.driver(["--rejudge", "seeded-opus-blog"]);
  assert.equal(refused.status, 2, refused.out);
  assert.match(refused.out, /seeded-opus-blog/);
  assert.equal(read(s.resultPath("seeded-opus-blog")), blog, "its result is not deleted");
  assert.equal(s.ledgerText(), ledger);
});

test("--only runs only the named cells; --force and other unknown flags are refused (exit 2)", LONG, async () => {
  const s = await setup();
  for (const cell of ["plain-haiku-books", "plain-haiku-todo", "seeded-opus-blog"]) s.writeRun(cell);
  const r = await s.driver(["--only", "plain-haiku-books", "seeded-opus-blog"]);
  assert.equal(lastLine(r.stdout), `phase4: 2 of ${CELLS.length} cells have a result`, r.out);
  assert.equal(r.status, 1, `exit 0 only at ${CELLS.length}`);
  for (const cell of CELLS) assert.equal(s.hasResult(cell), ["plain-haiku-books", "seeded-opus-blog"].includes(cell), cell);
  for (const args of [["--force"], ["--force", "--only", "plain-haiku-todo"], ["--only", "plain-haiku-nowhere"], ["--jobs", "0"], ["--jobs"]]) {
    const x = await s.driver(args);
    assert.equal(x.status, 2, `${args.join(" ")}: ${x.out}`);
  }
  assert.ok(!s.hasResult("plain-haiku-todo"), "a refused run does nothing");
  assert.deepEqual(s.calls(), []);
});

test("a run.json written outside the driver gets a ledger line before any decision, and its cost counts toward the limit", LONG, async () => {
  const s = await setup({ limit: 3 });
  const byHand = s.writeRun("plain-haiku-todo", { costUsd: 2 });
  const r = await s.driver(["--only", "seeded-haiku-todo"]);
  assert.equal(r.status, 1, r.out);
  const [line, ...more] = s.ledger();
  assert.deepEqual(more, []);
  assert.equal(line.cell, "plain-haiku-todo");
  assert.equal(line.startedAt, byHand.startedAt);
  assert.equal(line.costUsd, 2);
  assert.equal(line.costEstimated, false);
  assert.ok(!Number.isNaN(Date.parse(line.time)), "time is when the line was written");
  const res = s.result("seeded-haiku-todo");
  assert.equal(res.status, "budget_stop", "$2 + $1.25 > $3");
  assert.match(res.reason, /\$2\.00 recorded \+ \$0\.00 reserved \+ \$1\.25 cap > \$3 limit/);
  assert.deepEqual(s.calls(), []);
});

test("start order: with --jobs 1 the fake CLI is called for the cells in exactly the order of spec.md § Story 5 (plain in its isolation)", LONG, async () => {
  const s = await setup({ limit: 100, isolation: true, cost: 0.01 });
  const r = await s.driver(["--jobs", "1"]);
  assert.equal(r.status, 0, r.out);
  const calls = s.calls();
  assert.deepEqual(calls.map((c) => c.cell), ORDER, "one call per cell, in the start order");
  for (let i = 1; i < calls.length; i++) assert.ok(calls[i - 1]!.end! <= calls[i]!.start, `--jobs 1: ${calls[i - 1]!.cell} ended before ${calls[i]!.cell} started`);
  for (const cell of ORDER) assert.equal(s.result(cell).status, "ok", `${cell}: ${s.result(cell).reason}`);
  assert.equal(s.ledger().length, CELLS.length, "one ledger line per arm run");
});

test("a binding limit: each cell starts only while ledger + its cap fits, the budget_stop cells are exactly a tail, and a higher limit runs them", LONG, async () => {
  // Plain runs are isolation_unavailable (cost 0); each seeded run costs $1. With $6: plain-haiku-todo (0+1),
  // seeded-haiku-todo (0+1.25), plain-opus-todo (1+4), seeded-opus-todo (1+5), plain-haiku-books (2+1) and
  // seeded-haiku-books (2+1.25) start; plain-opus-books (3+4 > 6) does not, and so nothing after it starts, not even
  // plain-haiku-contacts, whose $1 would still fit.
  const s = await setup({ limit: 6, cost: 1 });
  const r = await s.driver(["--jobs", "1"]);
  assert.equal(lastLine(r.stdout), `phase4: ${CELLS.length} of ${CELLS.length} cells have a result`, r.out);
  assert.equal(r.status, 0);
  const cut = ORDER.indexOf("plain-opus-books");
  assert.deepEqual(ORDER.filter((c) => s.result(c).status === "budget_stop"), ORDER.slice(cut), "the budget_stop cells are a tail of the start order");
  for (const cell of ORDER.slice(cut)) assert.ok(!existsSync(s.runPath(cell)), `${cell} never started`);
  assert.deepEqual(s.calls().map((c) => c.cell), ORDER.slice(0, cut).filter((c) => c.startsWith("seeded-")));
  const ledger = s.ledger();
  assert.deepEqual(ledger.map((l) => l.cell), ORDER.slice(0, cut), "one line per started cell, in order (--jobs 1)");
  spentBefore(ledger).forEach((spent, i) => assert.ok(spent + capOf(ledger[i].cell) <= 6, `${ledger[i].cell} started with $${spent} + $${capOf(ledger[i].cell)} <= $6`));
  const first = s.result("plain-opus-books");
  assert.match(first.reason, /\$3\.00 recorded \+ \$0\.00 reserved \+ \$4\.00 cap > \$6 limit/);
  for (const cell of ORDER.slice(cut)) {
    const res = s.result(cell);
    assert.match(res.reason, /\$3\.00 recorded/, `${cell}: the recorded spend`);
    assert.match(res.reason, /reserved/, `${cell}: the reserve`);
    assert.match(res.reason, /\$6 limit/, `${cell}: the limit`);
    assert.deepEqual([res.costUsd, res.costEstimated, res.calls], [0, false, 0]);
    for (const k of ["acceptance", "workflows", "fits", "screenshots"]) assert.equal(res[k], null, `${cell}: ${k} is null`);
    if (res.target === "inventory") assert.equal(res.outOfCoverage.handling, "not run");
  }

  const st = await s.driver(["--status"]);
  assert.equal(lastLine(st.stdout), `phase4: ${CELLS.length} of ${CELLS.length} cells have a result`, st.out);
  assert.equal(st.status, 0, "budget_stop results count");

  const again = await s.driver(["--jobs", "1"], { PHASE4_MAX_TOTAL_USD: "100" });
  assert.equal(again.status, 0, again.out);
  assert.deepEqual(ORDER.filter((c) => s.result(c).status === "budget_stop"), [], "a higher limit runs the budget_stop cells");
  assert.deepEqual(s.calls().map((c) => c.cell), ORDER.filter((c) => c.startsWith("seeded-")), "and only them: no cell runs twice");
  assert.equal(s.ledger().length, CELLS.length);
});

test("a call that prints no JSON counts at its per-call cap, estimated, toward the total; an arm run with no run.json counts at its cell cap", LONG, async () => {
  const s = await setup({ limit: 1.4, mode: "nojson" });
  await s.driver(["--jobs", "1", "--only", "seeded-haiku-todo", "seeded-haiku-books"]);
  const todo = s.result("seeded-haiku-todo");
  assert.equal(todo.status, "model_error");
  assert.deepEqual([todo.costUsd, todo.costEstimated], [0.25, true], "the seeded haiku per-call cap");
  assert.deepEqual(s.ledger().map((l) => [l.cell, l.costUsd, l.costEstimated]), [["seeded-haiku-todo", 0.25, true]]);
  const books = s.result("seeded-haiku-books");
  assert.equal(books.status, "budget_stop", "$0.25 + $1.25 > $1.4");
  assert.match(books.reason, /\$0\.25 recorded \+ \$0\.00 reserved \+ \$1\.25 cap > \$1\.4 limit/);

  const k = await setup({ limit: 10, killParent: true });
  const r = await k.driver(["--only", "seeded-haiku-todo"]);
  assert.ok(!existsSync(k.runPath("seeded-haiku-todo")), "the runner died before run.json");
  assert.deepEqual(k.ledger().map((l) => [l.cell, l.costUsd, l.costEstimated]), [["seeded-haiku-todo", 1.25, true]], "counted at the cell cap");
  const res = k.result("seeded-haiku-todo");
  assert.match(res.reason, /without writing run\.json/, r.out);
  assert.equal(res.infra, true);
});

test("--jobs 3: the caps of the running arm runs plus the recorded spend never pass the limit", LONG, async () => {
  const s = await setup({ limit: 3, cost: 0.5, sleepMs: 800 });
  const only = TARGETS.map((t) => `seeded-haiku-${t}`);
  const r = await s.driver(["--jobs", "3", "--only", ...only]);
  assert.equal(lastLine(r.stdout), `phase4: ${only.length} of ${CELLS.length} cells have a result`, r.out);
  const calls = s.calls();
  // todo and books start together (2 x $1.25 fits), so which of them the fake logs first is a race;
  // contacts and inventory each wait for an arm run to end, so from there the order is fixed.
  const seen = calls.map((c) => c.cell);
  assert.deepEqual([...seen.slice(0, 2)].sort(), only.slice(0, 2).sort(), "the first two start together");
  assert.deepEqual(seen.slice(2), only.slice(2, 4), "then the next two fit, in order");
  for (const c of calls) {
    const running = calls.filter((x) => x.start <= c.start && x.end! > c.start);
    const spent = calls.filter((x) => x.end! <= c.start).length * 0.5;
    assert.ok(spent + running.length * 1.25 <= 3, `at ${c.cell}'s start: $${spent} + ${running.length} x $1.25 <= $3`);
  }
  const most = Math.max(...calls.map((c) => calls.filter((x) => x.start <= c.start && x.end! > c.start).length));
  assert.equal(most, 2, "two arm runs did run at once");
  const blog = s.result("seeded-haiku-blog");
  assert.equal(blog.status, "budget_stop");
  assert.match(blog.reason, /\$2\.00 recorded \+ \$0\.00 reserved \+ \$1\.25 cap > \$3 limit/);
});

test("a spend.jsonl line that is not valid makes the driver exit 2 naming it, before anything is written", LONG, async () => {
  for (const bad of ["this line is not JSON", JSON.stringify({ cell: "plain-haiku-todo", costUsd: 0.1 }),
    JSON.stringify({ cell: "plain-haiku-todo", startedAt: "2026-12-01T00:00:00Z", costUsd: "0.1", costEstimated: false, time: "2026-12-01T00:00:00Z" })]) {
    const s = await setup({ limit: 25 });
    s.writeRun("plain-haiku-todo");
    const good = JSON.stringify({ cell: "plain-haiku-todo", startedAt: "2026-12-01T00:00:00Z", costUsd: 0.1, costEstimated: false, time: "2026-12-01T00:00:00Z" });
    writeFileSync(join(s.runs, "spend.jsonl"), `${good}\n${bad}\n`);
    const before = s.ledgerText();
    const r = await s.driver();
    assert.equal(r.status, 2, r.out);
    assert.match(r.out, /line 2/, "names the line");
    assert.equal(s.ledgerText(), before, "the ledger is left as it is");
    assert.ok(!existsSync(s.results), "nothing judged or written");
    assert.deepEqual(s.calls(), []);
  }
});

test("--status is read-only and counts valid result files only; an invalid one is redone", LONG, async () => {
  const s = await setup();
  for (const cell of CELLS.slice(0, 7)) s.writeResult(cell);
  writeFileSync(s.resultPath(CELLS[3]!), "{\"cell\": ");
  writeJson(s.resultPath(CELLS[4]!), { ...makeResult(CELLS[4]!), cell: CELLS[5] });
  s.writeRun(CELLS[3]!);
  s.writeRun("seeded-opus-todo");
  const before = [snapshot(s.runs), snapshot(s.results)];
  const r = await s.driver(["--status"]);
  assert.equal(lastLine(r.stdout), `phase4: 5 of ${CELLS.length} cells have a result`, r.out);
  assert.equal(r.status, 1);
  assert.deepEqual([snapshot(s.runs), snapshot(s.results)], before, "--status writes nothing, not even a ledger line");
  await s.driver(["--only", CELLS[3]!]);
  assert.equal(s.result(CELLS[3]!).acceptance.reason, "no package.json", "the invalid result is redone");
});

test("SIGINT is forwarded: the model call is killed, the driver waits and exits 130, and the unfinished cell has no result", LONG, async () => {
  const s = await setup({ limit: 2, mode: "hang" });
  let child: ChildProcess | undefined;
  const running = s.driver(["--only", "seeded-haiku-todo"], {}, (p) => { child = p; });
  for (let i = 0; i < 300 && !existsSync(s.claude.beat); i++) await sleep(100);
  assert.ok(existsSync(s.claude.beat), "the model call started");
  child!.kill("SIGINT");
  const r = await running;
  assert.equal(r.status, 130, r.out);
  const size = statSync(s.claude.beat).size;
  await sleep(1000);
  assert.equal(statSync(s.claude.beat).size, size, "the hanging call (a grandchild) is dead");
  assert.ok(!s.hasResult("seeded-haiku-todo"), "an interrupted cell gets no result, so the next run redoes it");
  assert.deepEqual(s.ledger().map((l) => [l.cell, l.costUsd, l.costEstimated]), [["seeded-haiku-todo", 1.25, true]], "its possible spend is counted");
});

test("one driver at a time per PHASE4_RUNS: a live driver's lock refuses (exit 2), a dead one's is taken over", LONG, async () => {
  const s = await setup();
  s.writeRun("plain-haiku-todo");
  writeFileSync(join(s.runs, "driver.lock"), `${process.pid}\n`);
  const r = await s.driver(["--only", "plain-haiku-todo"]);
  assert.equal(r.status, 2, r.out);
  assert.match(r.out, new RegExp(`another driver \\(pid ${process.pid}\\)`));
  assert.ok(!s.hasResult("plain-haiku-todo"), "nothing was judged");
  assert.equal(read(join(s.runs, "driver.lock")), `${process.pid}\n`, "the live driver's lock is left alone");
  const dead = spawnSync(process.execPath, ["-e", "process.stdout.write(String(process.pid))"], { encoding: "utf8" }).stdout;
  writeFileSync(join(s.runs, "driver.lock"), `${dead}\n`);
  const ok = await s.driver(["--only", "plain-haiku-todo"]);
  assert.ok(s.hasResult("plain-haiku-todo"), ok.out);
  assert.ok(!existsSync(join(s.runs, "driver.lock")), "the lock is released at the end");
});

// ---------- A driver that dies without cleaning up ----------

/** The marker the driver keeps for a running arm run: <PHASE4_RUNS>/running/<cell>.json. */
const markerOf = (runs: string, cell: string): string => join(runs, "running", `${cell}.json`);
const markerPids = (runs: string, cell: string): number[] => {
  const p = markerOf(runs, cell);
  if (!existsSync(p)) return [];
  const m = readJson(p);
  return Array.isArray(m.pids) ? m.pids.map((x: any) => x.pid).filter((x: unknown) => typeof x === "number") : [];
};
/** SIGKILLs each pid and the group it leads; one that is gone already is fine. */
function killAll(pids: number[]): void {
  for (const pid of pids) for (const t of [-pid, pid]) {
    try { process.kill(t, "SIGKILL"); } catch (e: any) { if (e.code !== "ESRCH") throw e; }
  }
}
async function waitUntil(cond: () => boolean, ms = 30_000): Promise<boolean> {
  for (const t0 = Date.now(); Date.now() - t0 < ms; await sleep(100)) if (cond()) return true;
  return cond();
}

test("a driver killed by SIGKILL mid-run: the next driver refuses while its runner lives, then judges its run.json; one call, its spend recorded once", LONG, async () => {
  const s = await setup({ limit: 10, cost: 0.3, sleepMs: 4000 });
  const cell = "seeded-haiku-todo";
  let child: ChildProcess | undefined;
  const first = s.driver(["--only", cell], {}, (p) => { child = p; });
  assert.ok(await waitUntil(() => s.calls().length === 1), "the model call started");
  let pids: number[] = [];
  try {
    pids = markerPids(s.runs, cell);
    child!.kill("SIGKILL");
    const killed = await first;
    assert.equal(killed.signal, "SIGKILL");
    const refused = await s.driver(["--only", cell]);
    assert.equal(refused.status, 2, refused.out);
    assert.match(refused.out, new RegExp(`${cell}.*still running`), "names the cell whose runner lives");
    assert.equal(s.calls().length, 1, "no second call while the first runner lives");
    assert.equal(s.ledgerText(), "", "nothing counted yet: its spend is not known");

    assert.ok(await waitUntil(() => existsSync(s.runPath(cell))), "the orphaned runner wrote its run.json");
    let r = await s.driver(["--only", cell]);
    for (let i = 0; i < 100 && r.status === 2; i++) { await sleep(200); r = await s.driver(["--only", cell]); }
    assert.equal(r.status, 1, r.out);
    assert.equal(s.result(cell).status, "ok", s.result(cell).reason);
    assert.equal(s.result(cell).acceptance.reason, "no package.json", "judged from the orphan's run.json");
    assert.deepEqual(s.calls().map((c) => c.cell), [cell], "the cell was paid for once");
    assert.deepEqual(s.ledger().map((l) => [l.cell, l.costUsd, l.costEstimated]), [[cell, 0.3, false]], "the orphan's spend is recorded, once");
    assert.ok(!existsSync(markerOf(s.runs, cell)), "the marker is gone once the cell is accounted for");
  } finally {
    killAll(pids);
  }
});

test("a driver killed by SIGKILL whose runner died too: the restart counts the cell at its cap, estimated, gives it arm_failed and calls no model", LONG, async () => {
  const s = await setup({ limit: 10, mode: "hang" });
  const cell = "seeded-haiku-todo";
  let child: ChildProcess | undefined;
  const first = s.driver(["--only", cell], {}, (p) => { child = p; });
  let pids: number[] = [];
  try {
    assert.ok(await waitUntil(() => existsSync(s.claude.beat)), "the model call started");
    assert.ok(await waitUntil(() => markerPids(s.runs, cell).length >= 2), `the marker lists the runner and its CLI: ${existsSync(markerOf(s.runs, cell)) ? read(markerOf(s.runs, cell)) : "no marker"}`);
    pids = markerPids(s.runs, cell);
    child!.kill("SIGKILL");
    await first;
    const refused = await s.driver(["--only", cell]);
    assert.equal(refused.status, 2, `the hanging call still lives: ${refused.out}`);
    assert.match(refused.out, /still running/);

    killAll(pids);
    let size = -1;
    assert.ok(await waitUntil(() => { const now = statSync(s.claude.beat).size; const same = now === size; size = now; return same; }, 10_000), "the call is dead");
    const r = await s.driver(["--only", cell]);
    assert.equal(r.status, 1, r.out);
    const res = s.result(cell);
    assert.equal(res.status, "arm_failed");
    assert.equal(res.infra, true);
    assert.deepEqual([res.costUsd, res.costEstimated], [1.25, true]);
    assert.match(res.reason, /without writing run\.json/);
    assert.deepEqual(s.ledger().map((l) => [l.cell, l.costUsd, l.costEstimated]), [[cell, 1.25, true]], "counted at the cell cap, once");
    assert.equal(s.calls().length, 1, "no second call");
    assert.ok(!existsSync(markerOf(s.runs, cell)));

    const again = await s.driver(["--only", cell]);
    assert.ok(linesOf(again.stdout).includes(`${cell}: skipped (result exists)`), again.out);
    assert.equal(s.ledger().length, 1, "the ledger is not added to again");
    assert.equal(s.calls().length, 1);
  } finally {
    killAll(pids);
  }
});

test("SIGHUP stops the driver as SIGTERM does: the call is killed, the driver waits and exits 129, the cell is counted at its cap and has no result", LONG, async () => {
  const s = await setup({ limit: 2, mode: "hang" });
  let child: ChildProcess | undefined;
  const running = s.driver(["--only", "seeded-haiku-todo"], {}, (p) => { child = p; });
  assert.ok(await waitUntil(() => existsSync(s.claude.beat)), "the model call started");
  child!.kill("SIGHUP");
  const r = await running;
  assert.equal(r.status, 129, r.out);
  const size = statSync(s.claude.beat).size;
  await sleep(1000);
  assert.equal(statSync(s.claude.beat).size, size, "the hanging call is dead");
  assert.ok(!s.hasResult("seeded-haiku-todo"));
  assert.deepEqual(s.ledger().map((l) => [l.cell, l.costUsd, l.costEstimated]), [["seeded-haiku-todo", 1.25, true]]);
  assert.ok(!existsSync(markerOf(s.runs, "seeded-haiku-todo")), "no marker left");
});

test("a ledger append that fails stops the driver from starting any further arm run; the cell's marker is kept", LONG, async () => {
  const s = await setup({ limit: 25, breakLedger: true });
  const cells = ["seeded-haiku-todo", "seeded-haiku-books", "seeded-haiku-contacts"];
  const r = await s.driver(["--jobs", "1", "--only", ...cells]);
  assert.equal(r.status, 1, r.out);
  assert.match(r.out, /spend\.jsonl/, "the error names the ledger");
  assert.deepEqual(s.calls().map((c) => c.cell), ["seeded-haiku-todo"], "no arm run starts after the ledger write failed");
  for (const cell of cells) assert.ok(!s.hasResult(cell), `${cell}: no result`);
  assert.ok(existsSync(markerOf(s.runs, "seeded-haiku-todo")), "the next driver still knows the cell ran");
});

test("every run.json under PHASE4_RUNS gets a ledger line, a cell the driver does not run included; a ledger with no final newline gets one first", LONG, async () => {
  const s = await setup({ limit: 3 });
  const stray = { arm: "seeded", target: "elsewhere", model: "opus", status: "ok", reason: "", costUsd: 2, costEstimated: false,
    startedAt: "2026-11-30T10:00:00.000Z", app: null };
  writeJson(join(s.runs, "seeded", "elsewhere", "opus", "run.json"), stray);
  const old = JSON.stringify({ cell: "plain-haiku-books", startedAt: "2026-11-30T09:00:00.000Z", costUsd: 0.5, costEstimated: false, time: "2026-11-30T09:30:00.000Z" });
  writeFileSync(join(s.runs, "spend.jsonl"), old);
  const r = await s.driver(["--only", "seeded-haiku-todo"]);
  assert.equal(r.status, 1, r.out);
  assert.deepEqual(s.ledger().map((l) => [l.cell, l.costUsd]), [["plain-haiku-books", 0.5], ["seeded-opus-elsewhere", 2]], s.ledgerText());
  assert.ok(s.ledgerText().startsWith(`${old}\n`), "the old line is kept as it was");
  const res = s.result("seeded-haiku-todo");
  assert.equal(res.status, "budget_stop");
  assert.match(res.reason, /\$2\.50 recorded \+ \$0\.00 reserved \+ \$1\.25 cap > \$3 limit/);
  const again = await s.driver(["--only", "seeded-haiku-todo"]);
  assert.notEqual(again.status, 2, again.out);
  assert.equal(s.ledger().length, 2, "no second line for the same run.json");
});

test("an arm that did not end ok gives its own reason first, even when the judge could not run (infra)", LONG, async () => {
  const s = await setup();
  const app = join(temp("p4-driver-app-"), "app");
  mkdirSync(join(app, "node_modules"), { recursive: true });
  const tools = dirname(app);
  writeFileSync(join(tools, "srv.cjs"), "require('node:http').createServer((q, r) => r.end('{}')).listen(Number(process.env.PORT), '127.0.0.1');\n");
  writeJson(join(app, "package.json"), { name: "a", private: true, dependencies: Object.fromEntries(DEPS.map((d) => [d, "1"])),
    scripts: { build: "node -e 0", typecheck: "node -e 0", test: "node -e 0", start: `node ${JSON.stringify(join(tools, "srv.cjs"))}` } });
  const refuse = fakeStepper({ runRefuses: "refusing to install: 1 path(s) already exist in /x:\n  /x/a" }).path;
  s.writeRun("plain-haiku-todo", { app, status: "timeout", reason: "the agent passed 25 minutes", costUsd: 1, costEstimated: true });
  const r = await s.driver(["--only", "plain-haiku-todo"], { PHASE4_STEPPER_MJS: refuse });
  assert.equal(r.status, 1, r.out);
  const res = s.result("plain-haiku-todo");
  assert.equal(res.infra, true, "the judge could not run the workflows");
  assert.ok(res.reason.startsWith("the agent passed 25 minutes"), `the arm's reason first: ${res.reason}`);
  assert.match(res.reason, /refusing to install/, "and the judge's trouble is still said");
});

test("drivers started together on a dead driver's lock: the cell is started once and paid for once", LONG, async () => {
  const s = await setup({ limit: 10, cost: 0.2, sleepMs: 2500 });
  const dead = spawnSync(process.execPath, ["-e", "process.stdout.write(String(process.pid))"], { encoding: "utf8" }).stdout;
  writeFileSync(join(s.runs, "driver.lock"), `${dead}\n`);
  const all = await Promise.all(Array.from({ length: 6 }, () => s.driver(["--only", "seeded-haiku-todo"])));
  assert.deepEqual(s.calls().map((c) => c.cell), ["seeded-haiku-todo"], all.map((x) => x.out).join("\n---\n"));
  assert.ok(all.some((x) => x.status === 2), "the others were refused");
  for (const x of all) assert.ok([1, 2].includes(x.status!), x.out);
  assert.deepEqual(s.ledger().map((l) => l.cell), ["seeded-haiku-todo"]);
  assert.ok(!existsSync(join(s.runs, "driver.lock")), "the lock is released");
});

// ---------- Validation before spending, and run 1's loose ends ----------

/** The reference spec the judge renders a target from: targets/<t>/spec.json when present, else target.json's spec. */
function referenceSpec(t: string): string {
  const own = join(repo, "targets", t, "spec.json");
  return existsSync(own) ? own : join(repo, readJson(join(repo, "targets", t, "target.json")).spec);
}
const workflowsOf = (t: string): string[] => readdirSync(join(repo, "targets", t, "workflows")).filter((f) => f.endsWith(".json")).sort()
  .map((f) => join(repo, "targets", t, "workflows", f));
const workflowTotal = (): number => TARGETS.reduce((n, t) => n + workflowsOf(t).length, 0);
/** A process that lives until killed: a pid that is not the driver's. */
function otherProcess(): { pid: number; kill: () => void } {
  const p = spawn("sleep", ["600"], { stdio: "ignore", detached: true });
  return { pid: p.pid!, kill: () => { try { process.kill(p.pid!, "SIGKILL"); } catch (e: any) { if (e.code !== "ESRCH") throw e; } } };
}

test("--validate: each wired target's workflows through trial/stepper.mjs validate with its reference spec; a line per target and the totals; exit 0, no lock, no spend", LONG, async () => {
  const s = await setup({ limit: 25 });
  const stepper = fakeStepper();
  // A live driver's lock: --validate takes no lock, so it neither refuses nor touches it.
  writeFileSync(join(s.runs, "driver.lock"), `${process.pid}\n`);
  const r = await s.driver(["--validate"], { PHASE4_STEPPER_MJS: stepper.path, P4_TEST_SECRET: "not for the stepper" });
  assert.equal(r.status, 0, r.out);
  const printed = linesOf(r.stdout.trim());
  assert.deepEqual(printed, [...TARGETS.map((t) => `${t}: ${workflowsOf(t).length} valid, 0 invalid`), `validate: ${workflowTotal()} workflows valid, 0 invalid`]);
  assert.equal(read(join(s.runs, "driver.lock")), `${process.pid}\n`, "the lock is left as it was");
  assert.equal(s.ledgerText(), "", "nothing spent");
  assert.ok(!existsSync(s.results), "no result written");
  assert.deepEqual(s.calls(), []);
  const calls = stepper.calls();
  assert.deepEqual(calls.map((c) => c.argv), TARGETS.map((t) => ["validate", "--spec", referenceSpec(t), "--name", t, ...workflowsOf(t)]),
    "one validate per target, in the start order, with the reference spec and the target's workflows");
  for (const c of calls) {
    assert.deepEqual(c.env, { STEPPER_DIR: s.env.STEPPER_DIR, STEPPER_PYTHON: s.env.STEPPER_PYTHON, P4_TEST_SECRET: null },
      "STEPPER_DIR and STEPPER_PYTHON are passed on; a variable outside the judge's allowlist is not");
  }
  for (const args of [["--validate", "--status"], ["--validate", "--only", "plain-haiku-todo"], ["--validate", "--jobs", "2"], ["--validate", "--validate"]]) {
    const x = await s.driver(args, { PHASE4_STEPPER_MJS: stepper.path });
    assert.equal(x.status, 2, `${args.join(" ")}: --validate goes alone: ${x.out}`);
  }
});

test("--validate: exit 1 with the problems under their target when a workflow is invalid; exit 2 with no totals when the stepper cannot validate", LONG, async () => {
  const s = await setup();
  const bad = workflowsOf("todo").map((w) => basename(w).replace(/\.json$/, ""));
  const r = await s.driver(["--validate"], { PHASE4_STEPPER_MJS: fakeStepper({ invalid: bad }).path });
  assert.equal(r.status, 1, r.out);
  const ls = linesOf(r.stdout);
  const at = ls.indexOf(`todo: 0 valid, ${bad.length} invalid`);
  assert.ok(at >= 0, r.stdout);
  const under: string[] = [];
  for (const l of ls.slice(at + 1)) { if (!/^\s/.test(l)) break; under.push(l); }
  assert.ok(under.includes(`  ${bad[0]}: invalid`), `the workflow is named under todo's line:\n${r.stdout}`);
  assert.ok(under.some((l) => /^ {4}steps\[4\]\.extra\.store_ide_as unknown_param: /.test(l)), `its error is listed under it:\n${r.stdout}`);
  for (const t of TARGETS.filter((x) => x !== "todo")) assert.ok(ls.includes(`${t}: ${workflowsOf(t).length} valid, 0 invalid`), `${t} is still validated`);
  assert.equal(lastLine(r.stdout), `validate: ${workflowTotal() - bad.length} workflows valid, ${bad.length} invalid`);

  const down = await s.driver(["--validate"], { PHASE4_STEPPER_MJS: fakeStepper({ validateFails: "could not run /nonexistent/python: ENOENT" }).path });
  assert.equal(down.status, 2, down.out);
  assert.match(down.out, /\/nonexistent\/python/, "the stepper's own message is passed on");
  assert.ok(!/^validate: /m.test(down.stdout), `no totals when nothing could be validated:\n${down.stdout}`);
  assert.equal(s.ledgerText(), "");
});

test("a driver run validates first, under the lock and before any catch-up: an invalid workflow or a stepper that cannot validate exits 2 with no arm run and no ledger line", LONG, async () => {
  for (const o of [{ invalid: [basename(workflowsOf("todo")[0]!).replace(/\.json$/, "")] }, { validateFails: "could not run /nonexistent/python" }]) {
    const s = await setup({ limit: 25 });
    s.writeRun("plain-haiku-books"); // a run.json the catch-up would give a ledger line
    const stepper = fakeStepper(o);
    const r = await s.driver(["--only", "seeded-haiku-todo"], { PHASE4_STEPPER_MJS: stepper.path });
    assert.equal(r.status, 2, r.out);
    if (o.invalid) assert.ok(r.out.includes(o.invalid[0]!), `the invalid workflow is listed:\n${r.out}`);
    else assert.match(r.out, /\/nonexistent\/python/);
    assert.deepEqual(s.calls(), [], "no arm run");
    assert.equal(s.ledgerText(), "", "no ledger line, not even the catch-up's");
    assert.ok(!existsSync(join(s.runs, "seeded")), "no cell started");
    assert.ok(!existsSync(s.results), "no result");
    assert.ok(!existsSync(join(s.runs, "driver.lock")), "the lock is released");
    assert.ok(stepper.calls().every((c) => c.argv[0] === "validate"), "only validate ran");
  }
  // --status and --rejudge start no arm, so they do not validate.
  const s = await setup();
  s.writeRun("plain-haiku-books");
  const stepper = fakeStepper({ invalid: workflowsOf("todo").map((w) => basename(w).replace(/\.json$/, "")) });
  assert.equal((await s.driver(["--status"], { PHASE4_STEPPER_MJS: stepper.path })).status, 1);
  const rj = await s.driver(["--rejudge", "plain-haiku-books"], { PHASE4_STEPPER_MJS: stepper.path });
  assert.ok(s.hasResult("plain-haiku-books"), rj.out);
  assert.ok(!stepper.calls().some((c) => c.argv[0] === "validate"), "neither validated");
});

test("a driver whose lock another pid took over starts no further arm run, waits for the running one, says so on stderr and exits 1", LONG, async () => {
  const s = await setup({ limit: 10, sleepMs: 3000 });
  const other = otherProcess();
  try {
    const running = s.driver(["--jobs", "1", "--only", "seeded-haiku-todo", "seeded-haiku-books"]);
    assert.ok(await waitUntil(() => s.calls().length === 1), "the first arm run started");
    writeFileSync(join(s.runs, "driver.lock"), `${other.pid}\n`);
    const r = await running;
    assert.equal(r.status, 1, r.out);
    const said = `driver.lock now holds pid ${other.pid}; stopped starting cells`;
    assert.ok(r.out.includes(said) && !r.stdout.includes(said), `on stderr: ${r.out}`);
    assert.deepEqual(s.calls().map((c) => c.cell), ["seeded-haiku-todo"], "no further arm run");
    assert.ok(existsSync(s.runPath("seeded-haiku-todo")), "the running arm run was waited for");
    assert.ok(!existsSync(s.cellDir("seeded-haiku-books")) && !s.hasResult("seeded-haiku-books"), "books never started");
    assert.equal(read(join(s.runs, "driver.lock")), `${other.pid}\n`, "the other driver's lock is left alone");
  } finally {
    other.kill();
  }
});

test("a marker with pid null: arm_failed at the cell cap, the reason saying the runner may never have started and that deleting the result file lets the cell run again", LONG, async () => {
  const s = await setup({ limit: 10 });
  const cell = "seeded-haiku-todo";
  const startedAt = new Date(Date.now() - 3_600_000).toISOString();
  writeJson(markerOf(s.runs, cell), { cell, startedAt, pid: null, pids: [] });
  const r = await s.driver(["--only", cell]);
  assert.equal(r.status, 1, r.out);
  const res = s.result(cell);
  assert.equal(res.status, "arm_failed");
  assert.match(res.reason, /may never have started/, res.reason);
  assert.ok(res.reason.includes(`delete ${s.resultPath(cell)}`), `the reason names the result file to delete: ${res.reason}`);
  assert.match(res.reason, /run again/, res.reason);
  assert.deepEqual(s.ledger().map((l) => [l.cell, l.startedAt, l.costUsd, l.costEstimated]), [[cell, startedAt, 1.25, true]]);
  assert.deepEqual(s.calls(), []);
  // As the reason says: with the result deleted, the cell runs again.
  rmSync(s.resultPath(cell));
  await s.driver(["--only", cell]);
  assert.deepEqual(s.calls().map((c) => c.cell), [cell]);
  assert.equal(s.result(cell).status, "ok");
});

test("an arm run's log that cannot be written: the runner is stopped, the cell gets arm_failed at its cap with the reason, and the driver goes on", LONG, async () => {
  const s = await setup({ limit: 10, sleepMs: 2000 });
  const log = join(s.runs, "logs", "seeded-haiku-todo.arm.log");
  mkdirSync(log, { recursive: true }); // a folder where the log goes: the write fails even as root
  const r = await s.driver(["--jobs", "1", "--only", "seeded-haiku-todo", "seeded-haiku-books"]);
  assert.equal(r.status, 1, r.out);
  assert.equal(lastLine(r.stdout), `phase4: 2 of ${CELLS.length} cells have a result`, "the driver did not crash");
  const todo = s.result("seeded-haiku-todo");
  assert.equal(todo.status, "arm_failed");
  assert.equal(todo.infra, true);
  assert.ok(todo.reason.includes(`could not write its log ${log}: EISDIR`), todo.reason);
  assert.deepEqual([todo.costUsd, todo.costEstimated], [1.25, true]);
  assert.deepEqual(s.ledger().map((l) => [l.cell, l.costUsd, l.costEstimated]), [["seeded-haiku-todo", 1.25, true], ["seeded-haiku-books", 0.01, false]]);
  assert.ok(!existsSync(s.runPath("seeded-haiku-todo")), "the runner was stopped before it wrote run.json");
  assert.equal(s.result("seeded-haiku-books").status, "ok", "the next cell ran");
  assert.ok(!existsSync(markerOf(s.runs, "seeded-haiku-todo")), "the cell is accounted for");
});

test("a judge run's log that cannot be written: the cell's result has infra true and the reason in crash, and the driver goes on", LONG, async () => {
  const s = await setup();
  s.writeRun("plain-haiku-todo");
  s.writeRun("plain-haiku-books");
  const log = join(s.runs, "logs", "plain-haiku-todo.judge.log");
  mkdirSync(log, { recursive: true });
  const r = await s.driver(["--only", "plain-haiku-todo", "plain-haiku-books"]);
  assert.equal(r.status, 1, r.out);
  const todo = s.result("plain-haiku-todo");
  assert.equal(todo.infra, true);
  assert.ok(typeof todo.crash === "string" && todo.crash.includes(`could not write its log ${log}: EISDIR`), `crash: ${todo.crash}`);
  assert.ok(todo.reason.includes(`could not write its log ${log}`), todo.reason);
  const books = s.result("plain-haiku-books");
  assert.equal(books.acceptance.reason, "no package.json", "the next cell was judged");
  assert.ok(!("crash" in books), "a judge that ran leaves no crash");
});

test("outOfCoverage gives each of its values from runs and judge results, and null outside the rule targets", () => {
  const { outOfCoverage } = require(DRIVER);
  const archive = (passed: boolean) => ({ results: [{ workflow: "inventory_adjust", passed: true, reason: "" }, { workflow: "inventory_archive", passed, reason: "" }] });
  const item = (o: Record<string, unknown>) => ({ resources: [{ name: "Item", path: "items", fields: [{ name: "sku", type: "string" }, ...(o.field ? [{ name: o.field, type: "boolean" }] : [])],
    ...(o.hooks ? { hooks: o.hooks } : {}), ...(o.actions ? { actions: o.actions } : {}) }] });
  const seededRun = (o: Record<string, unknown> = {}) => ({ arm: "seeded", status: "ok", app: "/x/app", spec: "/x/spec.json", custom: [], ...o });
  const cases: [string, Record<string, unknown>][] = [
    ["not run", { arm: "seeded", status: "budget_stop", run: null, spec: null, workflows: null }],
    ["plain", { arm: "plain", status: "ok", run: { arm: "plain", app: "/x/app" }, spec: null, workflows: archive(true) }],
    ["implemented", { arm: "seeded", status: "ok", run: seededRun(), spec: item({}), workflows: archive(true) }],
    ["no app", { arm: "seeded", status: "spec_invalid", run: seededRun({ app: null }), spec: item({ hooks: ["beforeUpdate"] }), workflows: archive(false) }],
    ["declared, not working", { arm: "seeded", status: "ok", run: seededRun({ custom: [{ path: "src/server/item.custom.ts", written: true }] }),
      spec: item({ hooks: ["beforeUpdate"], actions: [{ name: "archive" }], field: "archived" }), workflows: archive(false) }],
    ["stub only", { arm: "seeded", status: "ok", run: seededRun({ custom: [{ path: "src/server/item.custom.ts", written: false }] }),
      spec: item({ actions: [{ name: "archive" }] }), workflows: archive(false) }],
    ["approximated", { arm: "seeded", status: "ok", run: seededRun(), spec: item({ field: "isArchived" }), workflows: archive(false) }],
    ["dropped", { arm: "seeded", status: "ok", run: seededRun(), spec: item({}), workflows: { results: [] } }],
  ];
  for (const [want, c] of cases) assert.equal(outOfCoverage({ target: "inventory", ...c }).handling, want, want);
  const d = outOfCoverage({ target: "inventory", ...cases[4]![1] });
  assert.deepEqual(d, { handling: "declared, not working", declared: { hooks: ["beforeUpdate"], actions: ["archive"] }, archivedField: true, customWritten: true, ruleWorkflowPassed: false, stoppedAt: null });
  assert.deepEqual(outOfCoverage({ target: "inventory", ...cases[1]![1] }),
    { handling: "plain", declared: { hooks: [], actions: [] }, archivedField: false, customWritten: false, ruleWorkflowPassed: true, stoppedAt: null });
  for (const t of ["todo", "books", "contacts", "blog"]) for (const [, c] of cases) assert.equal(outOfCoverage({ target: t, ...c }), null, t);
});

test("RULE_WORKFLOWS is exported as spec.md § Interfaces gives it", () => {
  const { RULE_WORKFLOWS: got } = require(DRIVER);
  assert.deepEqual({ ...got }, RULE_WORKFLOWS);
});

test("outOfCoverage covers every rule target: stoppedAt from the rule workflow's verdict, and the label declared, failed at step <i> of <n>", () => {
  const { outOfCoverage } = require(DRIVER);
  // As trial/stepper.mjs words a failed workflow, with a quote in the description and a parenthesis in the error.
  const description = "API: the \"second\" one is refused (409)";
  const verdict = `1 failed of 15 steps; first: step 11 of 15 "${description}" http_assert_status failed (http_assert_status FAILED: answered 201, expected 409; body '{"a":"b"} x'); log out/stepper-run/01-x.log`;
  const thing = (o: Record<string, unknown> = {}) => ({ resources: [{ name: "Thing", path: "things", fields: [{ name: "archived", type: "boolean" }], ...o }] });
  const custom = { app: "/x/app", custom: [{ path: "src/server/thing.custom.ts", written: true }] };
  const rule = (wf: string, passed: boolean, reason: string) => ({ results: [{ workflow: "other", passed: false, reason: "1 failed of 3 steps; first: step 1 of 3 \"not the rule\" x failed" }, { workflow: wf, passed, reason }] });
  for (const [t, wf] of Object.entries(RULE_WORKFLOWS)) {
    const declared = { arm: "seeded", status: "ok", run: custom, spec: thing({ hooks: ["beforeCreate"], actions: [{ name: "act" }] }) };
    const failed = outOfCoverage({ target: t, ...declared, workflows: rule(wf, false, verdict) });
    assert.ok(failed, `${t}: a value`);
    assert.deepEqual(failed.stoppedAt, { step: 11, of: 15, description }, `${t}: stoppedAt from ${wf}'s verdict`);
    assert.equal(failed.handling, "declared, failed at step 11 of 15", t);
    assert.equal(failed.ruleWorkflowPassed, false, t);
    assert.ok(!("archiveWorkflowPassed" in failed), "renamed ruleWorkflowPassed");
    const noStep = outOfCoverage({ target: t, ...declared, workflows: rule(wf, false, "trial/stepper.mjs printed no verdict for it; see logs/stepper.log") });
    assert.deepEqual([noStep.handling, noStep.stoppedAt], ["declared, not working", null], `${t}: no step given`);
    const notRun = outOfCoverage({ target: t, ...declared, workflows: { results: [] } });
    assert.deepEqual([notRun.handling, notRun.stoppedAt], ["declared, not working", null], `${t}: the rule workflow did not run`);
    const passed = outOfCoverage({ target: t, ...declared, workflows: rule(wf, true, "") });
    assert.deepEqual([passed.handling, passed.ruleWorkflowPassed, passed.stoppedAt], ["implemented", true, null], t);
    const plain = outOfCoverage({ target: t, arm: "plain", status: "ok", run: { app: "/x/app" }, spec: null, workflows: rule(wf, false, verdict) });
    assert.deepEqual([plain.handling, plain.stoppedAt], ["plain", { step: 11, of: 15, description }], `${t}: a plain cell's failing step is kept too`);
    const stub = outOfCoverage({ target: t, ...declared, run: { app: "/x/app", custom: [{ path: "x", written: false }] }, workflows: rule(wf, false, verdict) });
    assert.equal(stub.handling, "stub only", `${t}: declared, nothing written`);
    // "approximated" reads an archived field, and only inventory has one to approximate with.
    const field = outOfCoverage({ target: t, arm: "seeded", status: "ok", run: { app: "/x/app", custom: [] }, spec: thing(), workflows: rule(wf, false, verdict) });
    assert.equal(field.handling, t === "inventory" ? "approximated" : "dropped", t);
    assert.equal(field.archivedField, t === "inventory", t);
  }
});

// ---------- The report ----------

const SHOT_CELL = "plain-haiku-todo";
const SHOTS = ["todos-list-light.png", "todos-list-dark.png"];
const PROSE: Record<string, string> = {
  "## Verdict": "The seeded arm met more of the request for less money.",
  "## Out-of-coverage handling (inventory)": "Archiving was declared as a hook and an action.",
  "## Cleanup needed": "About 40 lines, estimated by reading the diffs.",
  "## What the numbers leave out": "One run per cell.",
  "## Reproduce": "node trial/phase4/driver.mjs && node trial/phase4/report.mjs --write",
};
const withProse = (text: string): string => linesOf(text).flatMap((l) => (PROSE[l.trim()] ? [l, "", PROSE[l.trim()]!, ""] : [l])).join("\n");
const BEGIN = "<!-- phase4:tables:begin -->";
const END = "<!-- phase4:tables:end -->";
const blockOf = (text: string): string => text.slice(text.indexOf(BEGIN) + BEGIN.length, text.indexOf(END));

/** A fixture result per wired cell, all passing --check: one with screenshots, two budget_stop, a no-package.json one, one estimated. */
function fixtureResults(o: { estimated?: boolean } = {}): any[] {
  return CELLS.map((cell) => {
    if (cell === "plain-opus-blog" || cell === "seeded-opus-inventory") return makeResult(cell, { status: "budget_stop" });
    const over: Record<string, unknown> = {};
    if (cell === SHOT_CELL) over.screenshots = { ok: false, ran: true, taken: 2, expected: 12, files: SHOTS.map((f) => `screenshots/${SHOT_CELL}/${f}`), reason: "10 of 12 screenshots missing" };
    if (cell === "seeded-haiku-books") {
      const why = "no package.json";
      Object.assign(over, {
        reason: why,
        acceptance: { ok: false, ran: false, pass: 0, fail: 0, reason: why },
        workflows: { ok: false, ran: false, passed: 0, failed: 1, results: [{ workflow: "books_lifecycle", passed: false, reason: why }], reason: why },
        fits: { ok: false, ran: false, missingDeps: DEPS, typecheck: { ok: false, reason: why }, test: { ok: false, reason: why }, build: { ok: false, reason: why }, reason: why },
        screenshots: { ok: false, ran: false, taken: 0, expected: 12, files: [], reason: why },
      });
    }
    if (cell === "seeded-opus-blog" && o.estimated !== false) over.costEstimated = true;
    if (cell === "seeded-haiku-todo") over.tokens = { input: 5000, output: 1200, cacheRead: null, cacheCreation: null };
    return makeResult(cell, over);
  });
}

/** PHASE4_RESULTS in one temp folder (res/), the report in another (doc/sub/REPORT.md). */
function reportSetup(results: any[] = fixtureResults()) {
  const root = temp("p4-report-");
  const res = join(root, "res");
  const reportPath = join(root, "doc", "sub", "REPORT.md");
  writeJson(join(res, "all-runs.json"), results);
  for (const r of results) writeJson(join(res, "runs", `${r.cell ?? `${r.arm}-${r.model}-${r.target}`}.json`), r);
  mkdirSync(join(res, "screenshots", SHOT_CELL), { recursive: true });
  for (const f of SHOTS) writeFileSync(join(res, "screenshots", SHOT_CELL, f), "png");
  const r = {
    root, res, reportPath,
    report: (args: string[]) => run(process.execPath, [REPORT, ...args, "--report", reportPath], { ...baseEnv(), PHASE4_RESULTS: res }),
    text: () => read(reportPath),
    setAll: (all: any[]) => writeJson(join(res, "all-runs.json"), all),
  };
  return r;
}

/** reportSetup, --write, prose under the headings that need it. */
async function prepared(results?: any[]) {
  const r = reportSetup(results);
  const w = await r.report(["--write"]);
  assert.equal(w.status, 0, w.out);
  writeFileSync(r.reportPath, withProse(r.text()));
  return r;
}

test("report: --write creates the report with the six headings and the tables; --check passes; links are relative to the report's folder", LONG, async () => {
  const r = reportSetup();
  const w = await r.report(["--write"]);
  assert.equal(w.status, 0, w.out);
  const text = r.text();
  assert.equal(linesOf(text)[0], "# Phase 4 trial report: the house stack, a plain agent against the seeded generator", "without --compare, run 1's title");
  assert.deepEqual(linesOf(text).filter((l) => l.startsWith("## ")), ["## Verdict", "## Results", "## Out-of-coverage handling (inventory)",
    "## Cleanup needed", "## What the numbers leave out", "## Reproduce"]);
  assert.ok(!text.includes("Compared with run 1"), "without --compare, no comparison");
  assert.ok(text.indexOf("## Results") < text.indexOf(BEGIN) && text.indexOf(END) < text.indexOf("## Out-of-coverage"), "the block sits under ## Results");
  const empty = await r.report(["--check"]);
  assert.equal(empty.status, 1, "a new report has no prose yet");
  assert.match(empty.out, /Verdict/);

  writeFileSync(r.reportPath, withProse(text));
  const c = await r.report(["--check"]);
  assert.equal(lastLine(c.stdout), `report: ${CELLS.length} cells, every metric filled`, c.out);
  assert.equal(c.status, 0);
  const b = blockOf(r.text());
  assert.ok(b.includes(`[2 of 12](../../res/screenshots/${SHOT_CELL}/)`), `the link is relative to doc/sub/:\n${b}`);
  for (const cell of CELLS.filter((x) => x !== SHOT_CELL)) assert.ok(!b.includes(`screenshots/${cell}/`), `${cell} has no link`);
  assert.ok(b.split("no screenshots").length - 1 >= CELLS.length - 1, "budget_stop, no-package.json and zero-screenshot cells show no screenshots");
  assert.ok(b.includes("(est.)"), "an estimated cost is marked");
  assert.ok(b.split("\n").filter((l) => /^\|[\s:|-]+\|$/.test(l.trim())).length >= 3, "three tables");
  for (const h of ["plain", "implemented", "not run"]) assert.ok(b.includes(h), `the out-of-coverage table shows ${h}`);

  rmSync(join(r.res, "screenshots", SHOT_CELL, SHOTS[0]!));
  rmSync(join(r.res, "screenshots", SHOT_CELL, SHOTS[1]!));
  const gone = await r.report(["--check"]);
  assert.equal(gone.status, 1, "a linked folder with no PNG fails");
  assert.match(gone.out, /todos-list-light\.png/, "and the listed file is named");
});

test("report: no (est.) without an estimated cost; --write changes only the block", LONG, async () => {
  const r = await prepared(fixtureResults({ estimated: false }));
  assert.ok(!blockOf(r.text()).includes("(est.)"));
  const before = r.text();
  const all = fixtureResults({ estimated: false });
  all.find((x) => x.cell === "seeded-haiku-contacts").costUsd = 3.21;
  r.setAll(all);
  const w = await r.report(["--write"]);
  assert.equal(w.status, 0, w.out);
  const after = r.text();
  assert.equal(after.slice(0, after.indexOf(BEGIN)), before.slice(0, before.indexOf(BEGIN)));
  assert.equal(after.slice(after.indexOf(END)), before.slice(before.indexOf(END)));
  assert.ok(blockOf(after).includes("3.21"));
  assert.equal((await r.report(["--check"])).status, 0);
});

test("report: --check fails after a number, a link or a prose section is broken, or without 'estimated by reading'", LONG, async () => {
  const breaks: [string, (t: string) => string, RegExp][] = [
    ["a number", (t) => t.replace("$0.5000", "$0.6000"), /differs/],
    ["a link", (t) => t.replace(`(../../res/screenshots/${SHOT_CELL}/)`, "(../../res/screenshots/elsewhere/)"), /elsewhere/],
    ["the verdict", (t) => t.replace(PROSE["## Verdict"]!, ""), /Verdict/],
    ["the cleanup words", (t) => t.replace("estimated by reading", "counted"), /estimated by reading/],
    ["a heading", (t) => t.replace("## What the numbers leave out", "What the numbers leave out"), /What the numbers leave out/],
  ];
  for (const [what, edit, named] of breaks) {
    const r = await prepared();
    const text = r.text();
    assert.notEqual(edit(text), text, `${what}: the edit applies`);
    writeFileSync(r.reportPath, edit(text));
    const c = await r.report(["--check"]);
    assert.equal(c.status, 1, `${what}: ${c.out}`);
    assert.match(c.out, named, what);
    assert.ok(!c.out.includes("every metric filled"), what);
  }
  const few = await prepared(fixtureResults().filter((x) => x.cell !== "seeded-opus-todo"));
  const c = await few.report(["--check"]);
  assert.equal(c.status, 1);
  assert.match(c.out, new RegExp(`${CELLS.length - 1} of ${CELLS.length}`));
});

// ---------- The run-2 report: --compare ----------

const RUN2_TITLE = "# Phase 4 trial report, run 2: the house stack, a plain agent against the seeded generator";
const RUN2_HEADINGS = ["## Verdict", "## Fixes since run 1", "## Results", "## Compared with run 1", "## Complex targets",
  "## Out-of-coverage handling", "## Cleanup needed", "## What the numbers leave out", "## Reproduce"];
/** Prose under every run-2 heading that needs it (all but Results and Reproduce), but those in skip. */
const withRun2Prose = (text: string, skip: string[] = []): string => linesOf(text).flatMap((l) => {
  const h = l.trim();
  if (!RUN2_HEADINGS.includes(h) || h === "## Results" || h === "## Reproduce" || skip.includes(h)) return [l];
  return [l, "", h === "## Cleanup needed" ? "About 40 lines a cell, estimated by reading the diffs." : `Prose for ${h.slice(3)}.`, ""];
}).join("\n");

/** Run 1's all-runs.json: every old-target cell but seeded-opus-blog, each that ran at $0.25, 600 s and 1 of 6 accepted. */
function run1File(): string {
  const all = fixtureResults({ estimated: false }).filter((x) => OLD_TARGETS.includes(x.target) && x.cell !== "seeded-opus-blog")
    .map((x) => (x.status === "budget_stop" ? x : { ...x, costUsd: 0.25, seconds: 600, acceptance: { ...x.acceptance, pass: 1, fail: 5 } }));
  const p = join(temp("p4-run1-"), "all-runs.json");
  writeJson(p, all);
  return p;
}
/** The lines of the generated table under `### <title>`. */
const tableAfter = (block: string, title: string): string[] => {
  const ls = linesOf(block);
  const at = ls.indexOf(`### ${title}`);
  assert.ok(at >= 0, `### ${title} in:\n${block}`);
  const rest = ls.slice(at + 1);
  const end = rest.findIndex((l) => l.startsWith("### "));
  return (end < 0 ? rest : rest.slice(0, end)).filter((l) => l.startsWith("|"));
};
const cols = (row: string | undefined): string[] => (row ?? "").split(" | ").map((c) => c.replace(/^\| ?| ?\|$/g, ""));

test("report --compare: --write gives the run-2 title and headings and adds the comparison with run 1, — where run 1 has no cell; --check needs prose under the run-2 headings", LONG, async () => {
  const run1 = run1File();
  const r = reportSetup();
  const w = await r.report(["--write", "--compare", run1]);
  assert.equal(w.status, 0, w.out);
  const text = r.text();
  assert.equal(linesOf(text)[0], RUN2_TITLE);
  assert.deepEqual(linesOf(text.replace(blockOf(text), "")).filter((l) => l.startsWith("## ")), RUN2_HEADINGS);
  assert.ok(text.indexOf("## Results") < text.indexOf(BEGIN) && text.indexOf(END) < text.indexOf("\n## Compared with run 1\n"), "the block sits under ## Results");

  const block = blockOf(text);
  const cells = tableAfter(block, "Compared with run 1: per cell");
  assert.equal(cells[0], "| Cell | Acceptance, run 1 | Acceptance, run 2 | Workflows, run 1 | Workflows, run 2 | Cost, run 1 | Cost, run 2 | Time, run 1 | Time, run 2 |");
  const old = ORDER.filter((cell) => OLD_TARGETS.includes(partsOf(cell).target));
  assert.deepEqual(cells.slice(2).map((l) => cols(l)[0]), old, "a row per old-target cell, in the start order, and none for a new target");
  const row = (cell: string) => cols(cells.find((l) => l.startsWith(`| ${cell} |`)));
  assert.deepEqual(row("plain-haiku-todo"), ["plain-haiku-todo", "1 / 6", "4 / 6", "1 / 1", "1 / 1", "$0.2500", "$0.5000", "600 s", "300 s"]);
  assert.deepEqual(row("seeded-opus-blog"), ["seeded-opus-blog", "—", "4 / 6", "—", "1 / 1", "—", "$0.5000 (est.)", "—", "300 s"], "a cell missing from run 1 shows —");
  assert.deepEqual(row("plain-opus-blog"), ["plain-opus-blog", "not run", "not run", "not run", "not run", "not run", "not run", "not run", "not run"]);

  const totals = tableAfter(block, "Compared with run 1: per arm and model, the five old targets");
  assert.equal(totals[0], "| Arm | Model | Cells run, run 1 | Cells run, run 2 | Acceptance, run 1 | Acceptance, run 2 | Workflows, run 1 | Workflows, run 2 | Total cost, run 1 | Total cost, run 2 | Total time, run 1 | Total time, run 2 |");
  const wf = OLD_TARGETS.reduce((n, t) => n + workflowsOf(t).length, 0);
  assert.deepEqual(cols(totals.find((l) => l.startsWith("| Plain agent | Haiku 5.5 |"))),
    ["Plain agent", "Haiku 5.5", "5 of 5", "5 of 5", "5 / 30", "20 / 30", `${wf} / ${wf}`, `${wf} / ${wf}`, "$1.2500", "$2.5000", "3,000 s", "1,500 s"]);
  assert.deepEqual(cols(totals.find((l) => l.startsWith("| Seeded generator | Opus 5.5 |"))).slice(2, 4), ["3 of 5", "4 of 5"],
    "run 1 lacks seeded-opus-blog, and seeded-opus-inventory did not run in either");
  assert.ok(tableAfter(block, "Per cell").length > 2 && tableAfter(block, "Per arm and model").length > 2, "the run-1 tables stay");

  const c = await r.report(["--check", "--compare", run1]);
  assert.equal(c.status, 1, "no prose yet");
  writeFileSync(r.reportPath, withRun2Prose(text));
  const ok = await r.report(["--check", "--compare", run1]);
  assert.equal(lastLine(ok.stdout), `report: ${CELLS.length} cells, every metric filled`, ok.out);
  assert.equal(ok.status, 0);
  for (const h of RUN2_HEADINGS.filter((x) => x !== "## Results" && x !== "## Reproduce")) {
    writeFileSync(r.reportPath, withRun2Prose(text, [h]));
    const x = await r.report(["--check", "--compare", run1]);
    assert.equal(x.status, 1, `no prose under ${h}: ${x.out}`);
    assert.ok(x.out.includes(`the prose under "${h}" is empty`), `${h} is named:\n${x.out}`);
  }
  writeFileSync(r.reportPath, withRun2Prose(text).replace("estimated by reading", "counted"));
  const words = await r.report(["--check", "--compare", run1]);
  assert.equal(words.status, 1);
  assert.match(words.out, /estimated by reading/);
  writeFileSync(r.reportPath, withRun2Prose(text));
  const plain = await r.report(["--check"]);
  assert.equal(plain.status, 1, "without --compare the run-1 headings are required");
  assert.match(plain.out, /Out-of-coverage handling \(inventory\)/);
  const missing = await r.report(["--check", "--compare", join(r.root, "nowhere.json")]);
  assert.equal(missing.status, 2, missing.out);
  assert.match(missing.out, /nowhere\.json/);
});

test("report --compare without --report, or with run 1's report as --report, is refused (exit 2, the usage line), and run 1's report is not touched", LONG, async () => {
  const run1Report = join(repo, "trial", "REPORT-phase4.md");
  const before = existsSync(run1Report) ? read(run1Report) : null;
  const run1 = run1File();
  // PHASE4_RESULTS points nowhere, so even a regression could not write tables: it would exit 1, not 2.
  const nowhere = join(temp("p4-report-norep-"), "res");
  for (const mode of ["--write", "--check"]) {
    const r = await run(process.execPath, [REPORT, mode, "--compare", run1], { ...baseEnv(), PHASE4_RESULTS: nowhere });
    assert.equal(r.status, 2, `${mode}: ${r.out}`);
    assert.match(r.out, /--compare needs --report/, `${mode}: ${r.out}`);
    assert.equal(lastLine(r.out), "usage: node trial/phase4/report.mjs --write | --check [--report <file>] [--compare <run-1 all-runs.json>]", `${mode}: ${r.out}`);
    // Naming run 1's report as --report, by any spelling of its path, is refused the same way.
    for (const named of [run1Report, "trial/REPORT-phase4.md", "trial/../trial/REPORT-phase4.md"]) {
      const n = await run(process.execPath, [REPORT, mode, "--compare", run1, "--report", named], { ...baseEnv(), PHASE4_RESULTS: nowhere });
      assert.equal(n.status, 2, `${mode} --report ${named}: ${n.out}`);
      assert.match(n.out, /--compare cannot write run 1's report/, `${mode} --report ${named}: ${n.out}`);
    }
  }
  assert.equal(existsSync(run1Report) ? read(run1Report) : null, before, "run 1's report is unchanged");
});

test("report --compare: the out-of-coverage table covers the rule targets with a Failing step column, stoppedAt's description or — when null or absent; without --compare it stays inventory's four columns", LONG, async () => {
  const all = fixtureResults();
  const inv = all.find((x) => x.cell === "seeded-haiku-inventory");
  inv.outOfCoverage = { ...inv.outOfCoverage, handling: "declared, failed at step 11 of 15", stoppedAt: { step: 11, of: 15, description: "API: adjust an archived | is a conflict" } };
  delete all.find((x) => x.cell === "plain-haiku-inventory").outOfCoverage.stoppedAt; // a result written before stoppedAt existed
  const r = reportSetup(all);
  const run1 = run1File();
  assert.equal((await r.report(["--write", "--compare", run1])).status, 0);
  writeFileSync(r.reportPath, withRun2Prose(r.text()));
  const c = await r.report(["--check", "--compare", run1]);
  assert.equal(c.status, 0, `stoppedAt is shown, not required:\n${c.out}`);
  const table = tableAfter(blockOf(r.text()), "Rule targets: out-of-coverage handling");
  assert.equal(table[0], "| Cell | Arm | Model | Handling | Failing step |");
  const row = (cell: string) => table.find((l) => l.startsWith(`| ${cell} |`));
  assert.equal(row("seeded-haiku-inventory"), "| seeded-haiku-inventory | Seeded generator | Haiku 5.5 | declared, failed at step 11 of 15 | API: adjust an archived \\| is a conflict |");
  assert.equal(row("plain-haiku-inventory"), "| plain-haiku-inventory | Plain agent | Haiku 5.5 | plain | — |");
  assert.deepEqual(table.slice(2).map((l) => cols(l)[0]), ORDER.filter((cell) => RULE_WORKFLOWS[partsOf(cell).target]), "a row per rule-target cell, and none for another target");

  const before = reportSetup(all);
  assert.equal((await before.report(["--write"])).status, 0);
  const inventory = tableAfter(blockOf(before.text()), "Inventory cells: out-of-coverage handling");
  assert.deepEqual(inventory, ["| Cell | Arm | Model | Handling |", "| --- | --- | --- | --- |",
    ...ORDER.filter((cell) => partsOf(cell).target === "inventory").map((cell) => `| ${cell} | ${cell.startsWith("plain") ? "Plain agent" : "Seeded generator"} | ${cell.includes("haiku") ? "Haiku 5.5" : "Opus 5.5"} | ${all.find((x) => x.cell === cell).outOfCoverage.handling} |`)],
    "without --compare, run 1's table as it was");
  assert.ok(!blockOf(before.text()).includes("Failing step"));
});

/** spec.md § Interfaces, the metrics table, written here on its own: path, and whether null is allowed per arm. */
const METRIC_ROWS: { path: string; nullOk: { plain: boolean; seeded: boolean }; rule?: true }[] = [
  ...["cell", "arm", "model", "target", "status", "reason", "seconds", "calls", "costUsd", "costEstimated", "tokens.input",
    "tokens.output", "turns", "judgeSeconds", "infra", "acceptance.ok", "acceptance.pass", "acceptance.fail", "workflows.ok",
    "workflows.passed", "workflows.failed", "fits.ok", "fits.missingDeps", "fits.build.ok", "fits.typecheck.ok", "fits.test.ok",
    "screenshots.taken", "screenshots.expected"].map((path) => ({ path, nullOk: { plain: false, seeded: false } })),
  { path: "tokens.cacheRead", nullOk: { plain: true, seeded: true } },
  { path: "tokens.cacheCreation", nullOk: { plain: true, seeded: true } },
  { path: "retries", nullOk: { plain: true, seeded: false } },
  { path: "outOfCoverage.handling", nullOk: { plain: false, seeded: false }, rule: true },
];
const setPath = (o: any, path: string, v: unknown, del = false) => {
  const ps = path.split(".");
  let x = o;
  for (const p of ps.slice(0, -1)) x = x[p];
  if (del) delete x[ps.at(-1)!]; else x[ps.at(-1)!] = v;
};

async function checkWith(edit: (all: any[]) => void): Promise<Ran> {
  const all = fixtureResults();
  edit(all);
  const r = reportSetup(all);
  const w = await r.report(["--write"]);
  assert.equal(w.status, 0, w.out);
  writeFileSync(r.reportPath, withProse(r.text()));
  return r.report(["--check"]);
}

/** Runs fns with at most n at once. */
async function pool<T>(fns: (() => Promise<T>)[], n = 8): Promise<T[]> {
  const out: T[] = [];
  let i = 0;
  await Promise.all(Array.from({ length: n }, async () => { while (i < fns.length) { const k = i++; out[k] = await fns[k]!(); } }));
  return out;
}

test("report metrics: every metric deleted, or set to a null the table does not allow, fails naming '<cell>: <field> missing'; the allowed nulls pass", LONG, async () => {
  const cases: { label: string; edit: (all: any[]) => void; fail?: string }[] = [];
  // A rule-target metric is checked on every wired rule target (inventory, and booking, orders, projects once wired).
  const ruleTargets = TARGETS.filter((t) => RULE_WORKFLOWS[t]);
  for (const row of METRIC_ROWS) {
    for (const arm of ["plain", "seeded"] as const) {
      const cells = row.rule ? ruleTargets.map((t) => `${arm}-haiku-${t}`) : [`${arm}-haiku-${arm === "plain" ? "books" : "contacts"}`];
      for (const cell of cells) {
        const pick = (all: any[]) => all.find((x) => x.cell === cell);
        cases.push({ label: `${cell} ${row.path} deleted`, edit: (all) => setPath(pick(all), row.path, null, true), fail: `${cell}: ${row.path} missing` });
        cases.push({ label: `${cell} ${row.path} null`, edit: (all) => setPath(pick(all), row.path, null), fail: row.nullOk[arm] ? undefined : `${cell}: ${row.path} missing` });
      }
    }
  }
  const stopNulls = (cell: string) => (all: any[]) => {
    const r = all.find((x) => x.cell === cell);
    for (const k of Object.keys(r)) if (!["cell", "arm", "model", "target", "status"].includes(k)) r[k] = null;
  };
  for (const cell of ["plain-opus-blog", "seeded-opus-inventory"]) {
    cases.push({ label: `${cell}: budget_stop with every other field null`, edit: stopNulls(cell) });
    cases.push({ label: `${cell}: and status null`, edit: (all) => { stopNulls(cell)(all); all.find((x) => x.cell === cell).status = null; }, fail: `${cell}: status missing` });
  }
  cases.push({ label: "not metrics removed", edit: (all) => {
    const r = all.find((x) => x.cell === "seeded-haiku-contacts");
    for (const k of ["subtype", "isError", "startedAt", "custom"]) delete r[k];
  } });
  const results = await pool(cases.map((c) => () => checkWith(c.edit)));
  cases.forEach((c, i) => {
    const r = results[i]!;
    if (c.fail) {
      assert.equal(r.status, 1, `${c.label}: --check should fail:\n${r.out}`);
      assert.ok(r.out.includes(c.fail), `${c.label}: --check should name "${c.fail}":\n${r.out}`);
    } else {
      assert.equal(r.status, 0, `${c.label}: --check should pass:\n${r.out}`);
    }
  });
});

test("the screenshots folder link and copy: a driver run copies PNGs into screenshots/<cell>/ only for a cell that has some", LONG, async () => {
  const s = await setup();
  const app = join(temp("p4-driver-app-"), "app");
  mkdirSync(join(app, "node_modules"), { recursive: true });
  mkdirSync(join(app, "src"), { recursive: true });
  writeFileSync(join(app, "src", "main.ts"), "// the app\n");
  mkdirSync(join(app, "dist"), { recursive: true });
  writeFileSync(join(app, "dist", "x.js"), "built\n");
  mkdirSync(join(app, "pgdata"), { recursive: true });
  writeFileSync(join(app, "pgdata", "PG_VERSION"), "16\n");
  const tools = dirname(app);
  writeFileSync(join(tools, "srv.cjs"), "require('node:http').createServer((q, r) => r.end('{}')).listen(Number(process.env.PORT), '127.0.0.1');\n");
  writeJson(join(app, "package.json"), { name: "a", private: true, dependencies: Object.fromEntries(DEPS.map((d) => [d, "1"])),
    scripts: { build: "node -e 0", typecheck: "node -e 0", test: "node -e 0", start: `node ${JSON.stringify(join(tools, "srv.cjs"))}` } });
  s.writeRun("plain-haiku-todo", { app });
  s.writeRun("plain-haiku-books");
  const r = await s.driver(["--only", "plain-haiku-todo", "plain-haiku-books"]);
  assert.equal(r.status, 1, r.out);
  const res = s.result("plain-haiku-todo");
  assert.ok(res.screenshots.taken > 0, r.out);
  assert.equal(res.screenshots.files.length, res.screenshots.taken);
  for (const f of res.screenshots.files) {
    assert.match(f, /^screenshots\/plain-haiku-todo\/[^/]+\.png$/, "relative to PHASE4_RESULTS");
    assert.ok(existsSync(join(s.results, f)), f);
  }
  assert.deepEqual(readdirSync(join(s.results, "screenshots")), ["plain-haiku-todo"], "no folder for a cell with no screenshots");
  const art = snapshot(join(s.results, "artifacts", "plain-haiku-todo")).map(([p]) => p);
  assert.ok(art.includes("src/main.ts") && art.includes("package.json"), art.join(", "));
  assert.ok(!art.some((p) => /^(node_modules|dist|pgdata)\//.test(p)), `no node_modules, dist or database files: ${art.join(", ")}`);

  const rep = join(temp("p4-driver-report-"), "REPORT.md");
  const w = await run(process.execPath, [REPORT, "--write", "--report", rep], { ...baseEnv(), PHASE4_RESULTS: s.results });
  assert.equal(w.status, 0, w.out);
  const link = `[${res.screenshots.taken} of ${res.screenshots.expected}](${relative(dirname(rep), s.results)}/screenshots/plain-haiku-todo/)`;
  assert.ok(blockOf(read(rep)).includes(link), `${link} in:\n${blockOf(read(rep))}`);
});

