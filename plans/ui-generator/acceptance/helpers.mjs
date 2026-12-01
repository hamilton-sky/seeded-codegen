// Shared helpers for the ui-generator acceptance tests. Not a test file itself.
// They call the feature only from outside: the CLI `node dist/backend/build.js ... --ui <name>`, `npm start`
// in a generated app (over HTTP and in a real browser), the stepper's own CLI (`python stepper/main.py`)
// with the generated site and the http domain copied into a sandbox copy of the stepper checkout,
// `node trial/stepper.mjs`, `node trial/accept-ui.mjs` and `npm run accept:ui` / `npm run accept:backend`.
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync,
} from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import os from 'node:os';
import { basename, dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

export const ACCEPTANCE = dirname(fileURLToPath(import.meta.url));
export const REPO = join(ACCEPTANCE, '..', '..', '..');
export const FIXTURES = join(ACCEPTANCE, 'fixtures');
export const CLI = join(REPO, 'dist', 'backend', 'build.js');
export const SHOP_SPEC = join(FIXTURES, 'shop.spec.json');
export const TODOS_SPEC = join(REPO, 'examples', 'http', 'todos.spec.json');
export const BLOG_SPEC = join(REPO, 'examples', 'http', 'blog.spec.json');
export const STEPPER_REAL = '/home/claude/playwright-stepper-framework';
export const PYTHON = '/home/claude/.stepper-venv/bin/python';
export const BROWSER = '/opt/pw-browsers/chromium';
export const PFU_NAME = 'panel-frame-ui-0.2.5-e7c7820.tgz';
export const REPO_TARBALL = join(REPO, 'vendor', 'panel-frame-ui', PFU_NAME);
export const TARGETS = ['todo', 'books', 'contacts', 'inventory', 'blog'];
export const RESERVED = ['shared', 'http', 'db', 'mac', 'ti', 'pathly', 'openlibrary', 'saucedemo', 'phptravels'];
export const LONG = { timeout: 60 * 60 * 1000 };

const tempDirs = [];
const apps = new Set();

/** A fresh empty folder outside the repo, removed when the process exits. */
export function tempDir(prefix = 'ui-accept-') {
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
    const p = spawn(cmd, args, {
      cwd: opts.cwd ?? REPO, env: opts.env ?? ENV, stdio: ['ignore', 'pipe', 'pipe'], detached: !!opts.detached,
    });
    let stdout = '', stderr = '';
    p.stdout.on('data', (d) => (stdout += d));
    p.stderr.on('data', (d) => (stderr += d));
    if (opts.onSpawn) opts.onSpawn(p);
    p.on('error', (e) => res({ status: -1, stdout, stderr: stderr + String(e) }));
    p.on('close', (code, signal) => res({ status: code, signal, stdout, stderr }));
  });
}

export const out = (r) => `${r.stdout}${r.stderr}`;
export const lines = (text) => text.split('\n').map((l) => l.replace(/\r$/, ''));
export const lastLine = (text) => lines(text.trim()).at(-1) ?? '';

/** `node dist/backend/build.js ...args` from the top of the repo. */
export function runCli(args, opts = {}) {
  return run(process.execPath, [CLI, ...args], opts);
}

/** Generates `specPath` with `--ui <name>` into a fresh folder; asserts the CLI succeeded and wrote the UI. */
export async function generateUi(specPath, name, { outDir, env } = {}) {
  const dir = outDir ?? join(tempDir(), 'app');
  const r = await runCli([specPath, dir, '--ui', name], env ? { env } : {});
  assert.equal(r.status, 0, `node dist/backend/build.js ${relative(REPO, specPath)} <outDir> --ui ${name} should exit 0; got ${r.status}\n${out(r)}`);
  assert.ok(existsSync(join(dir, 'src', 'web')), `--ui ${name} should write the UI under <outDir>/src/web/; it is missing`);
  return { dir, ...r };
}

/** One --ui generation per spec and name per test file (each test file is its own process). */
const generated = new Map();
export function uiApp(specPath = SHOP_SPEC, name = 'shop') {
  const key = `${specPath}\0${name}`;
  if (!generated.has(key)) generated.set(key, generateUi(specPath, name));
  return generated.get(key);
}

/** Generates without --ui into a fresh folder; asserts exit 0. */
export async function generatePlain(specPath) {
  const dir = join(tempDir(), 'app');
  const r = await runCli([specPath, dir]);
  assert.equal(r.status, 0, `the CLI without --ui should exit 0; got ${r.status}\n${out(r)}`);
  return { dir, ...r };
}

export const freePort = () => new Promise((res) => {
  const s = net.createServer();
  s.listen(0, () => { const p = s.address().port; s.close(() => res(p)); });
});

/** Starts a generated app with `npm start` (PORT set) and waits until it answers HTTP. */
export async function startApp(dir, { env = {} } = {}) {
  const port = await freePort();
  const proc = spawn('npm', ['start', '--silent'], {
    cwd: dir, env: { ...ENV, PORT: String(port), ...env }, stdio: ['ignore', 'pipe', 'pipe'], detached: true,
  });
  let log = '';
  proc.stdout.on('data', (d) => (log += d));
  proc.stderr.on('data', (d) => (log += d));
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
  app.call = async (method, path, body) => parse(await fetch(base + path, {
    method,
    redirect: 'manual',
    headers: body !== undefined ? { 'content-type': 'application/json' } : {},
    body: body !== undefined ? JSON.stringify(body) : undefined,
  }));
  /** A GET with the path sent exactly as written (no URL normalisation), for traversal checks. */
  app.rawGet = (path) => new Promise((res, rej) => {
    const req = http.request({ host: '127.0.0.1', port, path, method: 'GET' }, (r) => {
      let text = '';
      r.on('data', (d) => (text += d));
      r.on('end', () => res({ status: r.statusCode, text, headers: r.headers, body: tryJson(text), contentType: r.headers['content-type'] ?? '' }));
    });
    req.on('error', rej);
    req.end();
  });
  return app;
}

const tryJson = (text) => { try { return text ? JSON.parse(text) : undefined; } catch { return undefined; } };

async function parse(r) {
  const text = await r.text();
  return { status: r.status, body: tryJson(text), text, contentType: r.headers.get('content-type') ?? '', headers: r.headers };
}

/** A fresh app (fresh in-memory database) from the once-generated --ui app of this file. */
export async function freshApp(specPath = SHOP_SPEC, name = 'shop') {
  const g = await uiApp(specPath, name);
  return startApp(g.dir);
}

/** Asserts an error answer: the status and a JSON body {"error": "<non-empty string>"}. */
export function assertJsonError(r, status, what = '') {
  assert.equal(r.status, status, `${what} should answer ${status}; got ${r.status} ${r.text}`);
  assert.ok(r.body && typeof r.body === 'object' && typeof r.body.error === 'string' && r.body.error.length > 0,
    `${what} should answer JSON {"error": "<message>"}; got ${JSON.stringify(r.text)}`);
}

let counter = 0;
/** A value unique within this run. */
export const uniq = (prefix = 'v') => `${prefix}${process.pid}x${Date.now().toString(36)}x${++counter}`;

/** Test data for the shop fixture, made over the API. */
export async function makeTeam(app, extra = {}) {
  const r = await app.call('POST', '/teams', { name: uniq('Team'), code: uniq('C'), ...extra });
  assert.equal(r.status, 201, `creating a team should answer 201; got ${r.status} ${r.text}`);
  return r.body;
}
export async function makePlayer(app, teamId, extra = {}) {
  const r = await app.call('POST', '/players', { name: uniq('Player'), email: `${uniq('p')}@example.com`, age: 30, height: 1.8, teamId, ...extra });
  assert.equal(r.status, 201, `creating a player should answer 201; got ${r.status} ${r.text}`);
  return r.body;
}

/**
 * Runs Python `code` against a page of the app at `base` (see browser_runner.py for the names in scope).
 * Asserts the check raised nothing and recorded no failure; returns its `data`.
 */
export async function browse(base, code) {
  const r = await new Promise((res) => {
    const p = spawn(PYTHON, [join(ACCEPTANCE, 'browser_runner.py')], {
      env: { ...ENV, BROWSER_EXECUTABLE_PATH: ENV.BROWSER_EXECUTABLE_PATH ?? BROWSER, PYTHONDONTWRITEBYTECODE: '1' },
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    let stdout = '', stderr = '';
    p.stdout.on('data', (d) => (stdout += d));
    p.stderr.on('data', (d) => (stderr += d));
    p.on('close', (status) => res({ status, stdout, stderr }));
    p.stdin.end(JSON.stringify({ base, code: dedent(code) }));
  });
  const last = lastLine(r.stdout);
  let result;
  try { result = JSON.parse(last); } catch { assert.fail(`the browser check did not report (exit ${r.status}):\n${r.stdout}\n${r.stderr}`); }
  assert.equal(result.error, null, `the browser check stopped: ${result.error}`);
  assert.deepEqual(result.fails, [], `the browser check found:\n- ${result.fails.join('\n- ')}`);
  return result.data;
}

/** Removes the common leading indentation of a block of code. */
export function dedent(code) {
  const ls = code.replace(/^\n/, '').split('\n');
  const indent = Math.min(...ls.filter((l) => l.trim()).map((l) => l.match(/^ */)[0].length));
  return ls.map((l) => l.slice(indent)).join('\n');
}

/** Every file under dir, relative to dir, skipping the named top-level folders. */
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

export const readJson = (p) => JSON.parse(readFileSync(p, 'utf8'));
export const sha256 = (buf) => createHash('sha256').update(buf).digest('hex');

/**
 * Asserts an app generated without --ui holds exactly the files Phase 1 wrote for the same spec before this
 * feature: fixtures/<name>-phase1-files.json (path -> sha256), recorded from the CLI at the start commit.
 */
export function assertPhase1Files(dir, name) {
  const before = readJson(join(FIXTURES, `${name}-phase1-files.json`));
  assert.deepEqual(listFiles(dir, ['drizzle', 'node_modules', 'package-lock.json', '.codegen-manifest.json']), Object.keys(before).sort(),
    'without --ui the CLI should write exactly the files it wrote before this feature');
  for (const [path, hash] of Object.entries(before)) {
    assert.equal(sha256(readFileSync(join(dir, path))), hash, `${path} should be byte-identical to what the CLI wrote before this feature`);
  }
}

/** A copy of the stepper checkout (without .git) in a fresh temp folder. */
export function stepperSandbox() {
  const dir = join(tempDir('ui-accept-stepper-'), 'stepper');
  cpSync(STEPPER_REAL, dir, { recursive: true, filter: (src) => basename(src) !== '.git' && basename(src) !== '__pycache__' });
  return dir;
}

/** A copy of the stepper checkout made into its own git repository (clean status), for install/remove checks. */
export function stepperGitSandbox() {
  const dir = stepperSandbox();
  const git = (...args) => spawnSync('git', args, { cwd: dir, encoding: 'utf8' });
  git('init', '-q');
  git('add', '-A');
  git('-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-q', '-m', 'base');
  return dir;
}

export const gitStatus = (dir) => spawnSync('git', ['-C', dir, 'status', '--porcelain'], { encoding: 'utf8' }).stdout;

/** Copies `<src>/poms/` and `<src>/stepper/` into a stepper sandbox (what installing means in the spec). */
export function copyInto(sandbox, src) {
  assert.ok(existsSync(join(src, 'stepper')), `${src}/stepper/ should exist`);
  for (const part of ['poms', 'stepper']) {
    if (existsSync(join(src, part))) cpSync(join(src, part), join(sandbox, part), { recursive: true });
  }
}

/** Installs the http domain from stepper-ext/ into a sandbox. */
export function installHttpDomain(sandbox) {
  assert.ok(existsSync(join(REPO, 'stepper-ext', 'stepper', 'sites', 'http', 'register.py')),
    'stepper-ext/stepper/sites/http/register.py should exist');
  copyInto(sandbox, join(REPO, 'stepper-ext'));
}

/**
 * Runs one workflow with the stepper's own CLI in a sandbox, healing off (env values undefined are unset), and returns
 * { status, summary: the --ci-output JSON (or null), log }.
 */
export async function runWorkflow(sandbox, workflow, env = {}) {
  const dir = tempDir('ui-accept-wf-');
  const wfPath = typeof workflow === 'string' ? workflow : join(dir, `${workflow.file ?? 'acceptance_wf'}.json`);
  if (typeof workflow !== 'string') {
    const { file: _f, ...body } = workflow;
    writeFileSync(wfPath, JSON.stringify(body, null, 2));
  }
  const ci = join(dir, 'ci.json');
  const fullEnv = { ...ENV, PYTHONDONTWRITEBYTECODE: '1', BROWSER_EXECUTABLE_PATH: ENV.BROWSER_EXECUTABLE_PATH ?? BROWSER, ...env };
  for (const k of Object.keys(fullEnv)) if (fullEnv[k] === undefined) delete fullEnv[k];
  const r = await run(PYTHON, ['stepper/main.py', 'run', wfPath, '--heal', '0', '--ci', '--ci-output', ci], { cwd: sandbox, env: fullEnv });
  const summary = existsSync(ci) ? readJson(ci) : null;
  return { status: r.status, summary, log: out(r) };
}

/** Describes a run's steps for an assertion message. */
export const stepsText = (res) => res.summary
  ? res.summary.steps.map((s) => `${s.action}: ${s.status}${s.error ? ` (${s.error})` : ''}`).join('\n')
  : `no CI summary was written; log:\n${res.log.slice(-4000)}`;

/** Asserts every step of a run passed (none failed, healed or skipped). */
export function assertAllActed(res, what = 'the workflow') {
  assert.ok(res.summary, `${what}: ${stepsText(res)}`);
  const s = res.summary;
  assert.ok(s.total_steps > 0 && s.passed === s.total_steps && s.failed === 0 && s.healed === 0 && s.skipped === 0,
    `${what}: every step should pass;\n${stepsText(res)}`);
  assert.equal(res.status, 0, `${what}: the stepper should exit 0`);
}

/** The step result for the step at `index`. */
export function stepAt(res, index) {
  assert.ok(res.summary, stepsText(res));
  const step = res.summary.steps[index];
  assert.ok(step, `step ${index} should have run;\n${stepsText(res)}`);
  return step;
}

/**
 * Cross-file lock: trial/stepper.mjs and trial/accept-ui.mjs record what they install under out/, so the
 * tests that call them never overlap, whichever test files run in parallel.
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

/** Runs a command and sends SIGINT once `ready()` is true; resolves with the run's result. */
export function runAndInterrupt(cmd, args, opts, ready) {
  let child;
  const result = run(cmd, args, { ...opts, onSpawn: (p) => (child = p) });
  const timer = setInterval(() => {
    if (child && child.exitCode === null && ready()) { child.kill('SIGINT'); clearInterval(timer); }
  }, 100);
  return result.finally(() => clearInterval(timer));
}

export function writeJson(path, value) {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, JSON.stringify(value, null, 2));
}
