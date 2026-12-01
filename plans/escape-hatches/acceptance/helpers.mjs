// Shared helpers for the escape-hatches acceptance tests. Not a test file itself.
// They call the feature only from outside: the CLI `node dist/backend/build.js`, the generator functions
// spec.md § Interfaces names (imported from the compiled dist/), `npm start` in a generated app (over HTTP and
// in a real browser), the stepper's own CLI with a generated site copied into a sandbox copy of the stepper
// checkout, `node trial/stepper.mjs`, and the npm scripts named by the bar.
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync,
} from 'node:fs';
import { createRequire } from 'node:module';
import net from 'node:net';
import os from 'node:os';
import { basename, dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

export const ACCEPTANCE = dirname(fileURLToPath(import.meta.url));
export const REPO = join(ACCEPTANCE, '..', '..', '..');
export const FIXTURES = join(ACCEPTANCE, 'fixtures');
export const CLI = join(REPO, 'dist', 'backend', 'build.js');
export const V2_CLI_REL = join('dist', 'http', 'build.js');
export const START = '57020de735be7df2b0fd8ce3d10a57d86392db23';
export const STEPPER_REAL = '/home/claude/playwright-stepper-framework';
export const PYTHON = '/home/claude/.stepper-venv/bin/python';
export const BROWSER = '/opt/pw-browsers/chromium';
export const EXAMPLES = ['blog', 'books', 'contacts', 'inventory', 'todos'];
export const HOOKS = ['beforeCreate', 'afterCreate', 'beforeUpdate', 'afterUpdate', 'beforeDelete'];
export const MANIFEST = '.codegen-manifest.json';
export const KEEP = '.codegen-keep';
export const LONG = { timeout: 60 * 60 * 1000 };

const tempDirs = [];
const apps = new Set();

/** A fresh empty folder outside the repo, removed when the process exits. */
export function tempDir(prefix = 'eh-accept-') {
  const d = mkdtempSync(join(os.tmpdir(), prefix));
  tempDirs.push(d);
  return d;
}

process.on('exit', () => {
  for (const a of apps) a.stop();
  for (const d of tempDirs) { try { rmSync(d, { recursive: true, force: true }); } catch {} }
});

// Under an outer `node --test`, NODE_TEST_CONTEXT makes a child node process report to that runner.
const { NODE_TEST_CONTEXT: _outer, ...baseEnv } = process.env;
export const ENV = baseEnv;

/** Runs a command; resolves with { status, signal, stdout, stderr }. Never rejects. */
export function run(cmd, args, opts = {}) {
  return new Promise((res) => {
    const p = spawn(cmd, args, { cwd: opts.cwd ?? REPO, env: opts.env ?? ENV, stdio: ['ignore', 'pipe', 'pipe'] });
    let stdout = '', stderr = '';
    p.stdout.on('data', (d) => (stdout += d));
    p.stderr.on('data', (d) => (stderr += d));
    p.on('error', (e) => res({ status: -1, stdout, stderr: stderr + String(e) }));
    p.on('close', (code, signal) => res({ status: code, signal, stdout, stderr }));
  });
}

export const out = (r) => `${r.stdout}${r.stderr}`;
export const lines = (text) => text.split('\n').map((l) => l.replace(/\r$/, ''));
export const lastLine = (text) => lines(text.trim()).at(-1) ?? '';
/** The `- ` lines of a run's stdout. */
export const dashLines = (r) => lines(r.stdout).filter((l) => l.startsWith('- '));
export const sha256 = (buf) => createHash('sha256').update(buf).digest('hex');
export const readJson = (p) => JSON.parse(readFileSync(p, 'utf8'));

/** `node dist/backend/build.js ...args` from the top of the repo. */
export function runCli(args, opts = {}) {
  return run(process.execPath, [CLI, ...args], opts);
}

/** Writes a spec object to a fresh temp file and returns its path. */
export function specFile(spec, name = 'acceptance') {
  const f = join(tempDir('eh-spec-'), `${name}.spec.json`);
  writeFileSync(f, JSON.stringify(spec, null, 2));
  return f;
}

/** Writes `files` ({relPath: text}) into dir, creating folders. */
export function putFiles(dir, files) {
  for (const [rel, text] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, rel)), { recursive: true });
    writeFileSync(join(dir, rel), text);
  }
}

/** Every file under dir, relative to dir, skipping the named top-level folders/files. */
export function listFiles(dir, skip = []) {
  const found = [];
  const walk = (d) => {
    for (const name of readdirSync(d)) {
      const full = join(d, name);
      const rel = relative(dir, full);
      if (skip.some((s) => rel === s || rel.startsWith(s + '/'))) continue;
      if (statSync(full).isDirectory()) walk(full); else found.push(rel);
    }
  };
  if (existsSync(dir)) walk(dir);
  return found.sort();
}

/** path -> sha256 of every file under dir except node_modules/: to prove a run wrote and deleted nothing. */
export function snapshot(dir) {
  const snap = {};
  for (const f of listFiles(dir, ['node_modules'])) snap[f] = sha256(readFileSync(join(dir, f)));
  return snap;
}

/** Reads dir/p, failing with a message (not a crash) when the generator did not write it. */
export function readGenerated(dir, p) {
  assert.ok(existsSync(join(dir, p)), `${p} should exist in the generated app`);
  return readFileSync(join(dir, p), 'utf8');
}

/** Copies a generated app folder (node_modules included) to a fresh folder. */
export function copyApp(dir) {
  const dest = join(tempDir('eh-copy-'), 'app');
  const r = spawnSync('cp', ['-a', dir, dest]);
  assert.equal(r.status, 0, `copying ${dir} failed: ${r.stderr}`);
  return dest;
}

// ── The generator's own functions (spec.md § Interfaces), now and at the start commit ─────────────────

/** The compiled modules of this checkout's dist/. A missing module makes the calling test fail. */
export function dist(rel) {
  return createRequire(import.meta.url)(join(REPO, 'dist', rel));
}

let baselineDir;
/**
 * The start commit's sources compiled into a temp folder (node_modules linked from the repo): the generator as
 * it was before this feature, to compare against. Built once per test file.
 */
export function baseline() {
  if (baselineDir) return baselineDir;
  const dir = tempDir('eh-baseline-');
  const ar = spawnSync('sh', ['-c', `git -C "${REPO}" archive ${START} | tar -x -C "${dir}"`], { encoding: 'utf8' });
  assert.equal(ar.status, 0, `could not extract the start commit: ${ar.stderr}`);
  symlinkSync(join(REPO, 'node_modules'), join(dir, 'node_modules'));
  const tsc = spawnSync(join(REPO, 'node_modules', '.bin', 'tsc'), ['-p', 'tsconfig.json'], { cwd: dir, encoding: 'utf8' });
  assert.equal(tsc.status, 0, `could not build the start commit: ${tsc.stdout}${tsc.stderr}`);
  baselineDir = dir;
  return dir;
}
export function baselineDist(rel) {
  return createRequire(import.meta.url)(join(baseline(), 'dist', rel));
}

/** renderBackend(buildApiModel(spec)) of this checkout, optionally merged with renderWeb(model, ui). */
export function rendered(spec, ui) {
  const { buildApiModel } = dist('http/generate.js');
  const { renderBackend } = dist('backend/render.js');
  const model = buildApiModel(spec);
  const files = renderBackend(model);
  if (ui !== undefined) for (const [p, t] of dist('web/render.js').renderWeb(model, ui)) files.set(p, t);
  return files;
}

/**
 * Ticket 01's Answer, read the way spec.md tells the tester to: the first non-empty line under `## Answer` in
 * plans/escape-hatches/tasks/01-settle-runtime-bytes.md. `B` selects option B; anything else, including an
 * empty Answer or a missing file, option A.
 */
export function ticket01Option() {
  let text = '';
  try { text = readFileSync(join(REPO, 'plans', 'escape-hatches', 'tasks', '01-settle-runtime-bytes.md'), 'utf8'); } catch {}
  const ls = lines(text);
  const i = ls.findIndex((l) => /^##\s+Answer\s*$/.test(l));
  if (i < 0) return 'A';
  for (const l of ls.slice(i + 1)) {
    if (/^##\s/.test(l)) break;
    const t = l.trim().replace(/^[*_`>\s-]+/, '');
    if (!t) continue;
    return /^(option\s+)?B\b/i.test(t) ? 'B' : 'A';
  }
  return 'A';
}

// ── Specs used by the tests ───────────────────────────────────────────────────────────────────────────

const res = (r) => ({ refs: [], filters: [], counters: [], ...r });

/** Book with all five hooks, a counter and four actions; fixtures/book.custom.ts implements them. */
export const shelfSpec = () => ({
  resources: [res({
    name: 'Book', path: 'books',
    fields: [
      { name: 'title', type: 'string' },
      { name: 'copies', type: 'integer', min: 0, default: 0 },
    ],
    operations: ['create', 'list', 'get', 'replace', 'update', 'delete'],
    counters: [{ action: 'lend', field: 'copies', input: 'by', floor: 0 }],
    hooks: [...HOOKS],
    actions: [{ name: 'journal' }, { name: 'echo' }, { name: 'fail-http' }, { name: 'fail-other' }],
  })],
});

/** Note (a hook and an action) and Tag (neither): the regeneration tests' spec. */
export function notesSpec({ field = false, tag = true, hooks = ['beforeCreate'], actions = [{ name: 'archive' }] } = {}) {
  const note = res({
    name: 'Note', path: 'notes',
    fields: [
      { name: 'text', type: 'string' },
      { name: 'pinned', type: 'boolean', default: false },
      ...(field ? [{ name: 'color', type: 'string', optional: true }] : []),
    ],
    operations: ['create', 'list', 'get', 'update', 'delete'],
  });
  if (hooks) note.hooks = hooks;
  if (actions) note.actions = actions;
  const resources = [note];
  if (tag) resources.push(res({ name: 'Tag', path: 'tags', fields: [{ name: 'label', type: 'string' }], operations: ['create', 'list', 'get', 'delete'] }));
  return { resources };
}

/** Task with three actions (one labelled) and Memo with none: the UI and stepper tests' spec (--ui desk). */
export function deskSpec({ actions = true } = {}) {
  const task = res({
    name: 'Task', path: 'tasks',
    fields: [{ name: 'title', type: 'string' }, { name: 'done', type: 'boolean', default: false }],
    operations: ['create', 'list', 'get', 'update', 'delete'],
  });
  if (actions) task.actions = [{ name: 'mark-done' }, { name: 'reopen', label: 'Open again' }, { name: 'slow-touch' }];
  return {
    resources: [task, res({ name: 'Memo', path: 'memos', fields: [{ name: 'body', type: 'string' }], operations: ['create', 'list', 'get', 'delete'] })],
  };
}

export const fixtureText = (name) => readFileSync(join(FIXTURES, name), 'utf8');

// ── Generating ────────────────────────────────────────────────────────────────────────────────────────

/**
 * Generates `spec` (an object or a spec file path) into `dir` (default: a fresh folder), first writing
 * `files` ({relPath: text}) into it. Asserts the CLI exited `expect` (default 0; null: any exit code).
 */
export async function generate(spec, { dir, files = {}, ui, force = false, expect = 0 } = {}) {
  const outDir = dir ?? join(tempDir('eh-app-'), 'app');
  putFiles(outDir, files);
  const path = typeof spec === 'string' ? spec : specFile(spec);
  const args = [path, outDir];
  if (ui !== undefined) args.push('--ui', ui);
  if (force) args.push('--force');
  const r = await runCli(args);
  if (expect !== null) {
    assert.equal(r.status, expect, `node dist/backend/build.js ${args.join(' ')} should exit ${expect}; got ${r.status}\n${out(r).slice(-6000)}`);
  }
  return { dir: outDir, ...r };
}

/** One generation per key per test file (each test file is its own process). */
const once = new Map();
export function generatedOnce(key, fn) {
  if (!once.has(key)) once.set(key, fn());
  return once.get(key);
}

/** The shelf app (all five hooks, four actions, fixtures/book.custom.ts), generated once per file. */
export const shelfApp = () => generatedOnce('shelf', () => generate(shelfSpec(), { files: { 'src/server/book.custom.ts': fixtureText('book.custom.ts') } }));

/** The notes app (stub written by the generator), generated once per file; tests work on copies of it. */
export const notesApp = () => generatedOnce('notes', () => generate(notesSpec()));

/** The desk app with --ui desk and fixtures/task.custom.ts, generated once per file. */
export const deskApp = () => generatedOnce('desk', () => generate(deskSpec(), { ui: 'desk', files: { 'src/server/task.custom.ts': fixtureText('task.custom.ts') } }));

// ── Running an app ────────────────────────────────────────────────────────────────────────────────────

export const freePort = () => new Promise((resolve) => {
  const s = net.createServer();
  s.listen(0, () => { const p = s.address().port; s.close(() => resolve(p)); });
});

const tryJson = (text) => { try { return text ? JSON.parse(text) : undefined; } catch { return undefined; } };

/** Starts a generated app with `npm start` (PORT set) and waits until it answers HTTP. */
export async function startApp(dir) {
  const port = await freePort();
  const proc = spawn('npm', ['start', '--silent'], { cwd: dir, env: { ...ENV, PORT: String(port) }, stdio: ['ignore', 'pipe', 'pipe'], detached: true });
  let log = '';
  proc.stdout.on('data', (d) => (log += d));
  proc.stderr.on('data', (d) => (log += d));
  // A shared app must not keep the test file's process alive: the exit handler stops it.
  proc.unref();
  proc.stdout.unref();
  proc.stderr.unref();
  const base = `http://127.0.0.1:${port}`;
  const stop = () => { try { process.kill(-proc.pid, 'SIGKILL'); } catch {} apps.delete(app); };
  const app = { base, port, stop, log: () => log };
  apps.add(app);
  const deadline = Date.now() + 90000;
  for (;;) {
    if (proc.exitCode !== null) { stop(); assert.fail('the generated app exited early:\n' + log); }
    if (Date.now() > deadline) { stop(); assert.fail('the generated app did not answer within 90 s:\n' + log); }
    try { await fetch(base + '/no-such-route-ready-check', { redirect: 'manual' }); break; } catch { await new Promise((r) => setTimeout(r, 200)); }
  }
  app.call = async (method, path, body) => {
    const r = await fetch(base + path, {
      method, redirect: 'manual',
      headers: body !== undefined ? { 'content-type': 'application/json' } : {},
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    const text = await r.text();
    return { status: r.status, body: tryJson(text), text };
  };
  return app;
}

/** One running app per key per test file. */
const running = new Map();
export function sharedApp(key, generated) {
  if (!running.has(key)) running.set(key, generated().then((g) => startApp(g.dir)));
  return running.get(key);
}

/** Asserts an answer is `status` with exactly the JSON body {"error": message} (message optional). */
export function assertError(r, status, message, what = '') {
  assert.equal(r.status, status, `${what} should answer ${status}; got ${r.status} ${r.text}`);
  assert.ok(r.body && typeof r.body === 'object' && typeof r.body.error === 'string' && r.body.error.length > 0,
    `${what} should answer JSON {"error": "<message>"}; got ${JSON.stringify(r.text)}`);
  if (message !== undefined) assert.deepEqual(r.body, { error: message }, `${what} should answer {"error": ${JSON.stringify(message)}}`);
}

let counter = 0;
/** A value unique within this run. */
export const uniq = (prefix = 'v') => `${prefix}${process.pid}x${Date.now().toString(36)}x${++counter}`;

// ── Browser ───────────────────────────────────────────────────────────────────────────────────────────

/** Removes the common leading indentation of a block of code. */
export function dedent(code) {
  const ls = code.replace(/^\n/, '').split('\n');
  const indent = Math.min(...ls.filter((l) => l.trim()).map((l) => l.match(/^ */)[0].length));
  return ls.map((l) => l.slice(indent)).join('\n');
}

/**
 * Runs Python `code` against a page of the app at `base` (see browser_runner.py for the names in scope).
 * Asserts the check raised nothing and recorded no failure; returns its `data`.
 */
export async function browse(base, code) {
  const r = await new Promise((resolve) => {
    const p = spawn(PYTHON, [join(ACCEPTANCE, 'browser_runner.py')], {
      env: { ...ENV, BROWSER_EXECUTABLE_PATH: ENV.BROWSER_EXECUTABLE_PATH ?? BROWSER, PYTHONDONTWRITEBYTECODE: '1' },
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    let stdout = '', stderr = '';
    p.stdout.on('data', (d) => (stdout += d));
    p.stderr.on('data', (d) => (stderr += d));
    p.on('close', (status) => resolve({ status, stdout, stderr }));
    p.stdin.end(JSON.stringify({ base, code: dedent(code) }));
  });
  let result;
  try { result = JSON.parse(lastLine(r.stdout)); } catch { assert.fail(`the browser check did not report (exit ${r.status}):\n${r.stdout}\n${r.stderr}`); }
  assert.equal(result.error, null, `the browser check stopped: ${result.error}`);
  assert.deepEqual(result.fails, [], `the browser check found:\n- ${result.fails.join('\n- ')}`);
  return result.data;
}

// ── Stepper ───────────────────────────────────────────────────────────────────────────────────────────

/** A copy of the stepper checkout (without .git) in a fresh temp folder. */
export function stepperSandbox() {
  const dir = join(tempDir('eh-accept-stepper-'), 'stepper');
  cpSync(STEPPER_REAL, dir, { recursive: true, filter: (src) => basename(src) !== '.git' && basename(src) !== '__pycache__' });
  return dir;
}

/** Copies `<src>/poms/` and `<src>/stepper/` into a stepper sandbox. */
export function copyInto(sandbox, src) {
  assert.ok(existsSync(join(src, 'stepper')), `${src}/stepper/ should exist`);
  for (const part of ['poms', 'stepper']) {
    if (existsSync(join(src, part))) cpSync(join(src, part), join(sandbox, part), { recursive: true });
  }
}

/**
 * Runs one workflow (an object: {file?, name, steps}) with the stepper's own CLI in a sandbox, healing off,
 * and returns { status, summary: the --ci-output JSON (or null), log }.
 */
export async function runWorkflow(sandbox, workflow, env = {}) {
  const dir = tempDir('eh-accept-wf-');
  const { file = 'acceptance_wf', ...body } = workflow;
  const wfPath = join(dir, `${file}.json`);
  writeFileSync(wfPath, JSON.stringify(body, null, 2));
  const ci = join(dir, 'ci.json');
  const fullEnv = { ...ENV, PYTHONDONTWRITEBYTECODE: '1', BROWSER_EXECUTABLE_PATH: ENV.BROWSER_EXECUTABLE_PATH ?? BROWSER, ...env };
  const r = await run(PYTHON, ['stepper/main.py', 'run', wfPath, '--heal', '0', '--ci', '--ci-output', ci], { cwd: sandbox, env: fullEnv });
  const summary = existsSync(ci) ? readJson(ci) : null;
  return { status: r.status, summary, log: out(r) };
}

/** Describes a run's steps for an assertion message. */
export const stepsText = (r) => r.summary
  ? r.summary.steps.map((s) => `${s.action}: ${s.status}${s.error ? ` (${s.error})` : ''}`).join('\n')
  : `no CI summary was written; log:\n${r.log.slice(-4000)}`;

/** Asserts every step of a run passed. */
export function assertAllActed(r, what = 'the workflow') {
  assert.ok(r.summary, `${what}: ${stepsText(r)}`);
  const s = r.summary;
  assert.ok(s.total_steps > 0 && s.passed === s.total_steps && s.failed === 0 && s.healed === 0 && s.skipped === 0,
    `${what}: every step should pass;\n${stepsText(r)}`);
  assert.equal(r.status, 0, `${what}: the stepper should exit 0`);
}

/** The step result at `index`. */
export function stepAt(r, index) {
  assert.ok(r.summary, stepsText(r));
  const step = r.summary.steps[index];
  assert.ok(step, `step ${index} should have run;\n${stepsText(r)}`);
  return step;
}

/**
 * Cross-file lock (shared with the ui-generator acceptance tests): trial/stepper.mjs and trial/accept-ui.mjs
 * record what they install under out/, so the tests that call them never overlap.
 */
export async function withStepperLock(fn) {
  const lock = join(os.tmpdir(), 'ui-generator-acceptance-stepper.lock');
  const deadline = Date.now() + 4 * 60 * 60 * 1000;
  for (;;) {
    try { mkdirSync(lock); break; } catch {
      try { if (Date.now() - statSync(lock).mtimeMs > 3 * 60 * 60 * 1000) rmSync(lock, { recursive: true, force: true }); } catch {}
      if (Date.now() > deadline) assert.fail('waited too long for the stepper lock');
      await new Promise((r) => setTimeout(r, 1000));
    }
  }
  try { return await fn(); } finally { rmSync(lock, { recursive: true, force: true }); }
}
