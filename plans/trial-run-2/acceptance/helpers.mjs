// Shared helpers for the trial-run-2 acceptance tests. Not a test file itself.
//
// The tests meet the feature only from outside, through what spec.md § Interfaces names:
//   node trial/stepper.mjs validate | book | run, node trial/accept-ui.mjs, node trial/accept-backend.mjs,
//   node trial/phase4/driver.mjs (--validate, --status, a run), node trial/phase4/report.mjs,
//   node trial/phase4/run-seeded.mjs, node dist/backend/build.js, trial/acceptance/harness.mjs startApp(dir, readyPath),
//   the exported validateHouseSpec, RULE_WORKFLOWS and outOfCoverage(), and the files the stories name.
//
// No test calls a model: the claude CLI is always a fake named by PHASE4_CLAUDE, and the plain runner's isolation a
// missing binary (PHASE4_UNSHARE). Every run writes under its own temporary folders, except the commands whose output
// folders are fixed in the repo (accept-backend, accept-ui, stepper.mjs run): those run one at a time across every
// test file, through exclusive().
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import {
  chmodSync, cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, symlinkSync,
  writeFileSync,
} from 'node:fs';
import { createRequire } from 'node:module';
import net from 'node:net';
import os from 'node:os';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const ACCEPTANCE = dirname(fileURLToPath(import.meta.url));
export const REPO = resolve(ACCEPTANCE, '..', '..', '..');
export const TRIAL = join(REPO, 'trial');
export const PHASE4 = join(TRIAL, 'phase4');
export const STEPPER_MJS = join(TRIAL, 'stepper.mjs');
export const ACCEPT_UI = join(TRIAL, 'accept-ui.mjs');
export const ACCEPT_BACKEND = join(TRIAL, 'accept-backend.mjs');
export const HARNESS = join(TRIAL, 'acceptance', 'harness.mjs');
export const DRIVER = join(PHASE4, 'driver.mjs');
export const REPORT = join(PHASE4, 'report.mjs');
export const RUN_SEEDED = join(PHASE4, 'run-seeded.mjs');
export const UI_CONTRACT = join(PHASE4, 'UI-CONTRACT.md');
export const BUILD_JS = join(REPO, 'dist', 'backend', 'build.js');
export const STEPPER_DIR = resolve(process.env.STEPPER_DIR || '/home/claude/playwright-stepper-framework');
export const STEPPER_PYTHON = process.env.STEPPER_PYTHON || '/home/claude/.stepper-venv/bin/python';
/** spec.md Story 2: the stepper main the trial moves to, or later. */
export const MIN_STEPPER = '491814f';
export const OLD_TARGETS = ['todo', 'books', 'contacts', 'inventory', 'blog'];
export const NEW_TARGETS = ['booking', 'orders', 'projects'];
export const ALL_TARGETS = [...OLD_TARGETS, ...NEW_TARGETS];
export const ROWS = [['plain', 'haiku'], ['seeded', 'haiku'], ['plain', 'opus'], ['seeded', 'opus']];
export const startOrder = (targets) => targets.flatMap((t) => ROWS.map(([a, m]) => `${a}-${m}-${t}`));
export const RULE_WORKFLOWS = { inventory: 'inventory_archive', booking: 'booking_overlaps', orders: 'orders_stock', projects: 'projects_workflow' };

export const MIN = 60_000;
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
export const lines = (text) => String(text).split('\n').map((l) => l.replace(/\r$/, ''));
export const out = (r) => `${r.stdout}${r.stderr}`;
export const tail = (r, n = 4000) => out(r).slice(-n);

// ── Temporary folders and cleanup ─────────────────────────────────────────────────────────────────────

const tempDirs = [];
const cleanups = [];
/** A fresh empty folder outside the repo, removed when the test process exits. */
export function tempDir(prefix = 'tr2-') {
  const d = mkdtempSync(join(os.tmpdir(), prefix));
  tempDirs.push(d);
  return d;
}
export const onExit = (fn) => cleanups.push(fn);
process.on('exit', () => {
  for (const fn of cleanups) { try { fn(); } catch {} }
  for (const d of tempDirs) { try { rmSync(d, { recursive: true, force: true }); } catch {} }
});

// ── Processes ─────────────────────────────────────────────────────────────────────────────────────────

// Under an outer `node --test`, NODE_TEST_CONTEXT makes a child node process report to that runner.
const { NODE_TEST_CONTEXT: _outer, ...baseEnv } = process.env;
export const ENV = baseEnv;

const live = new Set();
onExit(() => { for (const p of live) { try { process.kill(-p.pid, 'SIGKILL'); } catch {} } });

/**
 * Runs a command in its own process group; resolves with { status, signal, stdout, stderr, timedOut }. Never
 * rejects. After timeoutMs the whole group is killed.
 */
export function run(cmd, args, { cwd = REPO, env = ENV, timeoutMs = 10 * MIN, onSpawn } = {}) {
  return new Promise((res) => {
    let p;
    try {
      p = spawn(cmd, args, { cwd, env, stdio: ['ignore', 'pipe', 'pipe'], detached: true });
    } catch (e) {
      res({ status: -1, signal: null, stdout: '', stderr: String(e), timedOut: false });
      return;
    }
    live.add(p);
    if (onSpawn) onSpawn(p);
    let stdout = '';
    let stderr = '';
    let timedOut = false;
    const timer = setTimeout(() => { timedOut = true; try { process.kill(-p.pid, 'SIGKILL'); } catch {} }, timeoutMs);
    p.stdout.on('data', (d) => { stdout += d; });
    p.stderr.on('data', (d) => { stderr += d; });
    p.on('error', (e) => { clearTimeout(timer); live.delete(p); res({ status: -1, signal: null, stdout, stderr: stderr + String(e), timedOut }); });
    p.on('close', (code, signal) => {
      clearTimeout(timer);
      live.delete(p);
      try { process.kill(-p.pid, 'SIGKILL'); } catch {}
      res({ status: code, signal, stdout, stderr, timedOut });
    });
  });
}

/** `node <script> ...args` from the top of the repo, with ENV plus `env`. */
export const node = (script, args = [], { env = {}, ...opts } = {}) =>
  run(process.execPath, [script, ...args], { env: { ...ENV, ...env }, ...opts });

export const stepperMjs = (args, opts = {}) => node(STEPPER_MJS, args, opts);

/** Whether a pid is a running process. */
export const alive = (pid) => { try { process.kill(pid, 0); return true; } catch (e) { return e.code === 'EPERM'; } };

/**
 * Runs fn while holding a lock shared by every acceptance test process: the commands that write fixed paths in the
 * repo's out/ or install into STEPPER_DIR (accept-backend, accept-ui, stepper.mjs run) and the tests that look at
 * those paths never overlap.
 */
export async function exclusive(fn) {
  const lock = join(os.tmpdir(), 'trial-run-2-acceptance.lock');
  const pidFile = join(lock, 'pid');
  for (;;) {
    try {
      mkdirSync(lock);
      writeFileSync(pidFile, String(process.pid));
      break;
    } catch (e) {
      if (e.code !== 'EEXIST') throw e;
      let pid = null;
      try { pid = Number(readFileSync(pidFile, 'utf8')); } catch {}
      if (pid && !alive(pid)) { rmSync(lock, { recursive: true, force: true }); continue; }
      await sleep(500);
    }
  }
  const release = () => {
    try { if (Number(readFileSync(pidFile, 'utf8')) === process.pid) rmSync(lock, { recursive: true, force: true }); } catch {}
  };
  onExit(release);
  try { return await fn(); } finally { release(); }
}

// ── Targets ───────────────────────────────────────────────────────────────────────────────────────────

/** Folders under targets/ (of `repo`) with a target.json and a workflows/ folder. */
export function wiredTargets(repo = REPO) {
  const dir = join(repo, 'targets');
  return readdirSync(dir, { withFileTypes: true })
    .filter((d) => d.isDirectory() && existsSync(join(dir, d.name, 'target.json')) && existsSync(join(dir, d.name, 'workflows')))
    .map((d) => d.name).sort();
}
export const readJson = (p) => JSON.parse(readFileSync(p, 'utf8'));
export const targetJson = (t) => readJson(join(REPO, 'targets', t, 'target.json'));
/** The reference spec of a target: targets/<t>/spec.json when present, else target.json's spec. */
export function refSpecPath(t) {
  const own = join(REPO, 'targets', t, 'spec.json');
  if (existsSync(own)) return own;
  return join(REPO, targetJson(t).spec);
}
export const workflowFiles = (t, repo = REPO) => readdirSync(join(repo, 'targets', t, 'workflows'))
  .filter((f) => f.endsWith('.json')).sort().map((f) => join(repo, 'targets', t, 'workflows', f));
export const stem = (p) => p.split('/').at(-1).replace(/\.json$/, '');
export const requestsOf = (t) => readFileSync(join(REPO, 'targets', t, 'requests.md'), 'utf8');

/** The text of every `code span` in a markdown text. */
export const codeSpans = (text) => [...String(text).matchAll(/`([^`\n]+)`/g)].map((m) => m[1]);
/** Whether `name` appears as a whole word inside some code span of the text. */
export function namedInBackticks(text, name) {
  const re = new RegExp(`(^|[^A-Za-z0-9_])${esc(name)}($|[^A-Za-z0-9_])`);
  return codeSpans(text).some((s) => re.test(s));
}

/** The compiled modules of this checkout's dist/ (the acceptance command runs npm run build first). */
export const dist = (rel) => createRequire(import.meta.url)(join(REPO, 'dist', rel));

/** Writes the stepper site renderWeb renders for a spec and name into a fresh folder; returns the site folder. */
export function renderSite(specPath, name) {
  const { buildApiModel } = dist('http/generate.js');
  const { renderWeb } = dist('web/render.js');
  const files = renderWeb(buildApiModel(readJson(specPath)), name);
  const root = tempDir('tr2-site-');
  for (const [p, text] of files) {
    if (!p.startsWith('stepper-site/')) continue;
    mkdirSync(dirname(join(root, p)), { recursive: true });
    writeFileSync(join(root, p), text);
  }
  return join(root, 'stepper-site');
}

/** A workflow file in a fresh folder, named <name>.json. */
export function writeWorkflow(name, wf) {
  const p = join(tempDir('tr2-wf-'), `${name}.json`);
  writeFileSync(p, JSON.stringify(wf, null, 2) + '\n');
  return p;
}

/**
 * targets/todo/workflows/todo_lifecycle.json with its top-level `domain` key dropped (a warning on the new stepper)
 * and steps[4] (a todo_create) given `store_ide_as` for its `store_id_as`: spec.md's misspelled param.
 */
export function misspelledTodoWorkflow(name = 'todo_misspelled') {
  const wf = readJson(join(REPO, 'targets', 'todo', 'workflows', 'todo_lifecycle.json'));
  delete wf.domain;
  const step = wf.steps[4];
  assert.equal(step.action, 'todo_create', 'targets/todo/workflows/todo_lifecycle.json steps[4] should be a todo_create');
  const extra = { ...step.extra };
  extra.store_ide_as = extra.store_id_as ?? 'milk_id';
  delete extra.store_id_as;
  step.extra = extra;
  return writeWorkflow(name, wf);
}

// ── Stepper checkouts ─────────────────────────────────────────────────────────────────────────────────

/** `git status --porcelain -uall` of the stepper checkout: what is changed or new in it. */
export const checkoutState = (dir = STEPPER_DIR) =>
  spawnSync('git', ['-C', dir, 'status', '--porcelain', '-uall'], { encoding: 'utf8' }).stdout;

/** A stepper checkout of the old 0238d32 layout: stepper/sites/http/register.py, no stepper/domains/. */
export function oldLayoutCheckout() {
  const dir = tempDir('tr2-oldstepper-');
  for (const [rel, text] of Object.entries({
    'stepper/__init__.py': '',
    'stepper/main.py': 'import sys\nprint("old stepper", sys.argv)\nsys.exit(1)\n',
    'stepper/sites/__init__.py': '',
    'stepper/sites/http/__init__.py': '',
    'stepper/sites/http/register.py': 'def register(registry):\n    pass\n',
    'poms/__init__.py': '',
  })) {
    mkdirSync(dirname(join(dir, rel)), { recursive: true });
    writeFileSync(join(dir, rel), text);
  }
  return dir;
}

/** Every file under dir, relative to it, with its size and mtime: to see that nothing was written there. */
export function treeState(dir) {
  const found = [];
  const walk = (d) => {
    for (const e of readdirSync(d, { withFileTypes: true })) {
      const full = join(d, e.name);
      if (e.isDirectory()) { found.push(`${relative(dir, full)}/`); walk(full); } else {
        const st = statSync(full);
        found.push(`${relative(dir, full)} ${st.size} ${st.mtimeMs}`);
      }
    }
  };
  if (existsSync(dir)) walk(dir);
  return found.sort().join('\n');
}

/** The state of a path that must not be touched: absent, or its listing. */
export const pathState = (p) => (existsSync(p) ? (statSync(p).isDirectory() ? `dir\n${treeState(p)}` : `file ${statSync(p).mtimeMs}`) : 'absent');

/** A fake STEPPER_PYTHON: a script that prints `text` and exits `code`, whatever it is asked. */
export function fakePythonPrinting(text, code = 0) {
  const dir = tempDir('tr2-py-');
  const file = join(dir, 'python');
  writeFileSync(file, `#!/bin/sh\ncat <<'EOF'\n${text}\nEOF\nexit ${code}\n`);
  chmodSync(file, 0o755);
  return file;
}

// ── Apps ──────────────────────────────────────────────────────────────────────────────────────────────

export const freePort = () => new Promise((res) => {
  const s = net.createServer();
  s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => res(p)); });
});

/**
 * An app folder `npm start` runs: server.cjs is `source` (a CommonJS script that may use PORT). Starting it appends
 * "start" to the returned `marker` file, outside the app.
 */
export function fakeApp(source) {
  const root = tempDir('tr2-app-');
  const app = join(root, 'app');
  mkdirSync(app, { recursive: true });
  const marker = join(root, 'started.log');
  writeFileSync(join(app, 'package.json'), JSON.stringify({ name: 'tr2-fake-app', private: true, scripts: { start: 'node server.cjs' } }, null, 2));
  // It ends itself after 5 minutes: a harness that never stops it must not leave it running.
  writeFileSync(join(app, 'server.cjs'), `require('node:fs').appendFileSync(${JSON.stringify(marker)}, 'start\\n');\nconsole.log('TR2-APP-LOG-LINE');\nsetTimeout(() => process.exit(0), 5 * 60 * 1000).unref();\n${source}\n`);
  return { app, marker, started: () => existsSync(marker) };
}

/** A JSON client for a base URL: call(method, path, body) -> { status, body, text }. */
export function client(base) {
  return async (method, path, body) => {
    const r = await fetch(base + path, {
      method,
      redirect: 'manual',
      headers: body !== undefined ? { 'content-type': 'application/json' } : {},
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    const text = await r.text();
    let json;
    try { json = text ? JSON.parse(text) : undefined; } catch { json = undefined; }
    return { status: r.status, body: json, text };
  };
}

/** `npm start` in app on a free port, ready once GET readyPath answers 2xx (60 s); { base, call, stop, log }. */
export async function startServer(app, readyPath) {
  const port = await freePort();
  const env = { ...ENV, PORT: String(port) };
  const proc = spawn('npm', ['start', '--silent'], { cwd: app, env, stdio: ['ignore', 'pipe', 'pipe'], detached: true });
  live.add(proc);
  let log = '';
  proc.stdout.on('data', (d) => { log += d; });
  proc.stderr.on('data', (d) => { log += d; });
  const stop = () => { try { process.kill(-proc.pid, 'SIGKILL'); } catch {} live.delete(proc); };
  const base = `http://127.0.0.1:${port}`;
  const deadline = Date.now() + MIN;
  for (;;) {
    if (proc.exitCode !== null) { stop(); throw new Error(`the app exited before it answered:\n${log}`); }
    try {
      const r = await fetch(base + readyPath, { redirect: 'manual' });
      if (r.status >= 200 && r.status < 300) break;
    } catch {}
    if (Date.now() > deadline) { stop(); throw new Error(`the app did not answer GET ${readyPath} with 2xx in 60 s:\n${log}`); }
    await sleep(200);
  }
  return { base, call: client(base), stop, log: () => log };
}

/**
 * The reference app of a target, as accept-backend builds it: targets/<t>/custom/ copied in, then
 * `node dist/backend/build.js <target.json spec> <app>`. Resolves { app, r } (r: the build's run result).
 */
export async function buildReference(t) {
  const app = join(tempDir(`tr2-ref-${t}-`), 'app');
  mkdirSync(app, { recursive: true });
  const custom = join(REPO, 'targets', t, 'custom');
  if (existsSync(custom)) cpSync(custom, app, { recursive: true });
  const tj = existsSync(join(REPO, 'targets', t, 'target.json')) ? targetJson(t) : {};
  const spec = tj.spec ? join(REPO, tj.spec) : join(REPO, 'targets', t, 'spec.json');
  const r = await node(BUILD_JS, [spec, app], { timeoutMs: 15 * MIN });
  return { app, r };
}

/**
 * A target's reference app, built and started, for a describe block: call `await ref.start()` in before(), then
 * `ref.call(...)` in the tests; `ref.need()` fails a test with why the app is not there.
 */
export function referenceApp(t, readyPath) {
  const ref = { app: null, error: null, server: null };
  ref.start = async () => {
    try {
      const b = await buildReference(t);
      if (b.r.status !== 0) { ref.error = `node dist/backend/build.js for ${t}'s reference spec exited ${b.r.status}:\n${tail(b.r)}`; return; }
      ref.server = await startServer(b.app, readyPath);
      ref.app = b.app;
    } catch (e) {
      ref.error = `${t}'s reference app could not be built and started: ${e.message}`;
    }
  };
  ref.stop = () => ref.server?.stop();
  ref.need = () => { assert.ok(ref.server, ref.error ?? `${t}'s reference app is not running`); };
  ref.call = (...a) => ref.server.call(...a);
  return ref;
}

// ── A copy of this checkout ───────────────────────────────────────────────────────────────────────────

let baseCopy;
/**
 * A copy of this checkout's files (tracked and untracked, not ignored; no plans/ and no trial/results-phase4 folders),
 * with the built dist/ copied and node_modules linked. Made once per test file; mutableCopy() copies it again.
 */
export function repoCopy() {
  if (baseCopy) return baseCopy;
  const dir = join(tempDir('tr2-repo-'), 'repo');
  const ls = spawnSync('git', ['-C', REPO, 'ls-files', '-co', '--exclude-standard', '-z'], { encoding: 'utf8', maxBuffer: 64 << 20 });
  assert.equal(ls.status, 0, `git ls-files failed: ${ls.stderr}`);
  for (const rel of ls.stdout.split('\0').filter(Boolean)) {
    if (rel.startsWith('plans/') || rel.startsWith('trial/results-phase4')) continue;
    const from = join(REPO, rel);
    if (!existsSync(from) || statSync(from).isDirectory()) continue;
    mkdirSync(dirname(join(dir, rel)), { recursive: true });
    cpSync(from, join(dir, rel));
  }
  cpSync(join(REPO, 'dist'), join(dir, 'dist'), { recursive: true });
  symlinkSync(join(REPO, 'node_modules'), join(dir, 'node_modules'));
  baseCopy = dir;
  return dir;
}

/** A fresh copy of repoCopy() to change. */
export function mutableCopy() {
  const dest = join(tempDir('tr2-mut-'), 'repo');
  const r = spawnSync('cp', ['-a', repoCopy(), dest]);
  assert.equal(r.status, 0, `copying the checkout failed: ${r.stderr}`);
  return dest;
}

// ── The fake claude CLI ───────────────────────────────────────────────────────────────────────────────

/** The JSON the claude CLI prints with --output-format json. */
export function cliJson({ structured, cost = 0.01, session = 'sess-1', subtype = 'success', isError = false } = {}) {
  const j = {
    type: 'result', subtype, is_error: isError, duration_ms: 10, num_turns: 1, result: 'done', session_id: session,
    total_cost_usd: cost, usage: { input_tokens: 100, output_tokens: 20, cache_read_input_tokens: 5, cache_creation_input_tokens: 7 },
  };
  if (structured !== undefined) j.structured_output = structured;
  return j;
}

/**
 * A fake claude CLI. Call i answers responses[i] (the last one again once they run out) and is recorded in
 * calls.jsonl: argv, cwd, the -p prompt, the --json-schema (parsed). A response: { json?, exit?, waitFor?: <file>,
 * hangIf?: <substring of cwd> }. waitFor: it waits until that file exists first. hangIf: when its cwd contains the
 * substring it never answers (it ends itself after 5 minutes, so nothing outlives the test). With no json it prints
 * nothing on stdout and exits `exit` (default 1).
 */
export function fakeClaude(responses = [{}]) {
  const dir = tempDir('tr2-claude-');
  const file = join(dir, 'claude');
  const log = join(dir, 'calls.jsonl');
  const conf = join(dir, 'responses.json');
  writeFileSync(conf, JSON.stringify(responses));
  writeFileSync(file, `#!${process.execPath}
'use strict';
const fs = require('node:fs');
const responses = JSON.parse(fs.readFileSync(${JSON.stringify(conf)}, 'utf8'));
const argv = process.argv.slice(2);
const val = (flag) => { const i = argv.indexOf(flag); return i >= 0 ? argv[i + 1] : undefined; };
let schema = val('--json-schema');
if (schema !== undefined) { try { schema = JSON.parse(schema); } catch { schema = { unreadable: schema }; } }
let n = 0;
try { n = fs.readFileSync(${JSON.stringify(log)}, 'utf8').split('\\n').filter(Boolean).length; } catch {}
fs.appendFileSync(${JSON.stringify(log)}, JSON.stringify({ i: n, pid: process.pid, argv, cwd: process.cwd(), prompt: val('-p'), schema }) + '\\n');
const r = responses[Math.min(n, responses.length - 1)] || {};
setTimeout(() => process.exit(9), 5 * 60 * 1000).unref();
const answer = () => {
  if (r.json) { process.stdout.write(JSON.stringify(r.json) + '\\n'); process.exitCode = r.exit ?? 0; }
  else process.exitCode = r.exit ?? 1;
};
if (r.hangIf && process.cwd().includes(r.hangIf)) setInterval(() => {}, 1000);
else if (r.waitFor) { const t = setInterval(() => { if (fs.existsSync(r.waitFor)) { clearInterval(t); answer(); } }, 100); setTimeout(() => process.exit(9), 5 * 60 * 1000); }
else answer();
`);
  chmodSync(file, 0o755);
  const calls = () => (existsSync(log) ? readFileSync(log, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)) : []);
  return { path: file, dir, calls };
}

/** The environment of a driver or runner run in a test: its own PHASE4_RUNS and PHASE4_RESULTS, a fake claude. */
export function phase4Env(claude, extra = {}) {
  const root = tempDir('tr2-p4-');
  const runs = join(root, 'runs');
  const results = join(root, 'results');
  mkdirSync(runs, { recursive: true });
  return {
    root, runs, results,
    env: { PHASE4_RUNS: runs, PHASE4_RESULTS: results, PHASE4_CLAUDE: claude.path, PHASE4_UNSHARE: '/nonexistent/unshare', ...extra },
    result: (cell) => {
      const p = join(results, 'runs', `${cell}.json`);
      return existsSync(p) ? readJson(p) : null;
    },
    ledger: () => (existsSync(join(runs, 'spend.jsonl')) ? readFileSync(join(runs, 'spend.jsonl'), 'utf8') : ''),
  };
}

export { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync, cpSync, statSync, join, dirname, relative };
