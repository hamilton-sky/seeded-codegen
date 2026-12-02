// Shared helpers for the python-backend acceptance tests. Not a test file itself.
// They call the feature only from outside, the way spec.md § Interfaces names it: the CLI
// `node dist/backend/build.js ... --backend python`, `node dist/backend/check-layout.js`, the renderer
// `renderPythonBackend` (dist/backend/python/render.js), `npm start` in a generated app (over HTTP), the app's own
// tools in its `.venv/`, raw SQL on a `SQLITE_PATH` file through Python's sqlite3, and the accept runners
// `node trial/accept-backend.mjs`, `node trial/accept-ui.mjs`, `node trial/accept-regen.mjs` and their npm scripts.
// Needs the network (pip install, npm install), Python 3.13, and for the UI runs the stepper checkout and browser.
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  chmodSync, cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, symlinkSync,
  writeFileSync,
} from 'node:fs';
import http from 'node:http';
import { createRequire } from 'node:module';
import net from 'node:net';
import os from 'node:os';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

export const ACCEPTANCE = dirname(fileURLToPath(import.meta.url));
export const REPO = join(ACCEPTANCE, '..', '..', '..');
export const FIXTURES = join(ACCEPTANCE, 'fixtures');
export const CLI = join(REPO, 'dist', 'backend', 'build.js');
export const LAYOUT_CLI = join(REPO, 'dist', 'backend', 'check-layout.js');
/**
 * The commit the "unchanged since the start" checks compare against: main's tip as merged into this branch at b8f3ffe
 * (a1ce2c7, PR #14), not the original start bf08c97, since main's UI kits, TanStack/Zustand and business rules moved
 * renderWeb, the golden file and the targets after it (map.md § Decisions).
 */
export const START = 'a1ce2c7951f1df2e6f72055f726a492152b81733';
export const STEPPER_DIR = '/home/claude/playwright-stepper-framework';
export const LONG = { timeout: 3 * 60 * 60 * 1000 };
/** The usage line spec.md Story 1 gives. */
export const USAGE = 'usage: build <spec.json> <outDir> [--ui <name>] [--backend typescript|python] [--force]';
/** The pins spec.md § Decisions lists for requirements.txt. */
export const PINS = [
  'fastapi==0.165.0', 'pydantic==2.14.4', 'sqlalchemy==2.1.9', 'alembic==1.20.1', 'uvicorn==0.55.0', 'ruff==0.17.6',
  'mypy==2.4.1', 'pytest==9.2.0', 'httpx2==2.17.0',
];
/** The 8 wired targets and their acceptance test counts (map.md: 6 + 6 + 5 + 5 + 5 + 11 + 14 + 14 = 66). */
export const TARGET_COUNTS = { todo: 6, books: 6, contacts: 5, inventory: 5, blog: 5, booking: 11, orders: 14, projects: 14 };
/** An ISO 8601 UTC timestamp as the TypeScript app writes createdAt (Date#toISOString). */
export const ISO_UTC = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;

const tempDirs = [];
const apps = new Set();

/** A fresh empty folder outside the repo, removed when the process exits. */
export function tempDir(prefix = 'pb-accept-') {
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

/** Runs a command; resolves with { status, signal, stdout, stderr, timedOut }. Never rejects. */
export function run(cmd, args, opts = {}) {
  return new Promise((res) => {
    const p = spawn(cmd, args, {
      cwd: opts.cwd ?? REPO, env: opts.env ?? ENV, stdio: ['ignore', 'pipe', 'pipe'], detached: true,
    });
    let stdout = '', stderr = '', timedOut = false;
    p.stdout.on('data', (d) => (stdout += d));
    p.stderr.on('data', (d) => (stderr += d));
    const timer = opts.timeoutMs ? setTimeout(() => { timedOut = true; try { process.kill(-p.pid, 'SIGKILL'); } catch {} }, opts.timeoutMs) : null;
    p.on('error', (e) => { if (timer) clearTimeout(timer); res({ status: -1, signal: null, stdout, stderr: stderr + String(e), timedOut }); });
    p.on('close', (code, signal) => { if (timer) clearTimeout(timer); res({ status: code, signal, stdout, stderr, timedOut }); });
  });
}

export const out = (r) => `${r.stdout}${r.stderr}`;
export const lines = (text) => text.split('\n').map((l) => l.replace(/\r$/, ''));
export const nonEmptyLines = (text) => lines(text).map((l) => l.trim()).filter(Boolean);
export const lastLine = (text) => nonEmptyLines(text).at(-1) ?? '';
export const dashLines = (r) => lines(r.stdout).filter((l) => l.startsWith('- '));
export const sha256 = (buf) => createHash('sha256').update(buf).digest('hex');
export const readJson = (p) => JSON.parse(readFileSync(p, 'utf8'));
export const tail = (text, n = 6000) => (text.length > n ? `...${text.slice(-n)}` : text);

/** `node dist/backend/build.js ...args`, from the top of the repo unless `cwd` says otherwise. */
export function runCli(args, opts = {}) {
  return run(process.execPath, [opts.cli ?? CLI, ...args], { ...opts, timeoutMs: opts.timeoutMs ?? 40 * 60 * 1000 });
}

/** Writes a spec object to a fresh temp file and returns its path. */
export function specFile(spec, name = 'acceptance') {
  const f = join(tempDir('pb-spec-'), `${name}.spec.json`);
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

/** Every file under dir, relative to dir with `/`, skipping the named folders (at any depth) and files. */
export function listFiles(dir, skip = []) {
  const found = [];
  const walk = (d) => {
    for (const name of readdirSync(d)) {
      const full = join(d, name);
      const rel = relative(dir, full);
      if (skip.some((s) => rel === s || rel.startsWith(s + '/') || name === s)) continue;
      const st = statSync(full, { throwIfNoEntry: false });
      if (!st) continue;
      if (st.isDirectory()) walk(full); else found.push(rel);
    }
  };
  if (existsSync(dir)) walk(dir);
  return found.sort();
}

/** Reads dir/p, failing with a message (not a crash) when it is not there. */
export function readIn(dir, p) {
  assert.ok(existsSync(join(dir, p)), `${p} should exist in ${dir}`);
  return readFileSync(join(dir, p), 'utf8');
}

/** A Python app as spec.md § Design lays it out; a TypeScript app as the generator writes it today. */
export const isPythonApp = (dir) => existsSync(join(dir, 'requirements.txt')) && existsSync(join(dir, 'server', 'app.py'))
  && existsSync(join(dir, 'package.json')) && !existsSync(join(dir, 'drizzle.config.ts'));
export const isTsApp = (dir) => existsSync(join(dir, 'drizzle.config.ts')) && existsSync(join(dir, 'src', 'server', 'app.ts'))
  && !existsSync(join(dir, 'server', 'app.py'));

// ── The generator's own functions ────────────────────────────────────────────────────────────────────

/** A compiled module of this checkout's dist/ (a missing module makes the calling test fail). */
export function dist(rel) {
  return createRequire(import.meta.url)(join(REPO, 'dist', rel));
}

/** What `build` writes for the TypeScript backend: renderBackend, with renderWeb (and the spec's `ui` options) merged when `ui` is given. */
export function renderTs(spec, ui) {
  const { buildApiModel } = dist('http/generate.js');
  const model = buildApiModel(spec);
  const files = dist('backend/render.js').renderBackend(model);
  if (ui !== undefined) for (const [p, t] of dist('web/render.js').renderWeb(model, ui, spec.checks, spec.ui)) files.set(p, t);
  return files;
}

/** renderPythonBackend(buildApiModel(spec), {ui}) (spec.md § Interfaces, Renderer). */
export function renderPy(spec, ui) {
  const path = join(REPO, 'dist', 'backend', 'python', 'render.js');
  assert.ok(existsSync(path), 'dist/backend/python/render.js (renderPythonBackend) should exist after npm run build');
  const { renderPythonBackend } = dist('backend/python/render.js');
  assert.equal(typeof renderPythonBackend, 'function', 'dist/backend/python/render.js should export renderPythonBackend');
  const { buildApiModel } = dist('http/generate.js');
  const files = renderPythonBackend(buildApiModel(spec), ui === undefined ? undefined : { ui });
  assert.ok(files instanceof Map, 'renderPythonBackend should return a Map');
  return files;
}

const TITLE = /^\s*test\(("(?:[^"\\]|\\.)*"),/gm;
/** The titles of the test(...) calls in a TypeScript test file's text. */
export function testTitles(text) {
  const titles = [...text.matchAll(TITLE)].map((m) => JSON.parse(m[1]));
  assert.equal(titles.length, (text.match(/^\s*test\(/gm) ?? []).length, 'every test(...) title should be a string literal');
  return titles;
}

/** [name, docstring] of every `test_*` function in a Python file, read with Python's ast. */
export function pyTestFunctions(file) {
  assert.ok(existsSync(file), `${file} should exist`);
  const code = [
    'import ast, json, sys',
    'tree = ast.parse(open(sys.argv[1], encoding="utf-8").read())',
    'fns = [n for n in ast.walk(tree) if isinstance(n, (ast.FunctionDef, ast.AsyncFunctionDef)) and n.name.startswith("test_")]',
    'print(json.dumps([[n.name, ast.get_docstring(n)] for n in fns]))',
  ].join('\n');
  const r = spawnSync('python3', ['-I', '-c', code, file], { encoding: 'utf8' });
  assert.equal(r.status, 0, `${file} should parse as Python:\n${r.stderr}`);
  return JSON.parse(r.stdout);
}

/** Asserts two lists hold the same strings the same number of times, naming what differs. */
export function assertSameMultiset(actual, expected, what) {
  const count = (xs) => xs.reduce((m, x) => m.set(x, (m.get(x) ?? 0) + 1), new Map());
  const a = count(actual), e = count(expected);
  const missing = [...e].filter(([k, n]) => (a.get(k) ?? 0) < n).map(([k]) => k);
  const extra = [...a].filter(([k, n]) => (e.get(k) ?? 0) < n).map(([k]) => k);
  assert.ok(!missing.length && !extra.length,
    `${what}\nmissing (${missing.length}):\n  ${missing.join('\n  ')}\nnot expected (${extra.length}):\n  ${extra.map(String).join('\n  ')}`);
}

let baselineDir;
/** The start commit's sources compiled into a temp folder: the generator as it was before this feature. */
export function baseline() {
  if (baselineDir) return baselineDir;
  const dir = tempDir('pb-baseline-');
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

/** Paths that differ between the working tree and the start commit, under the given paths. */
export function changedSinceStart(...paths) {
  const r = spawnSync('git', ['-C', REPO, 'diff', '--name-only', START, '--', ...paths], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  const untracked = spawnSync('git', ['-C', REPO, 'ls-files', '--others', '--exclude-standard', '--', ...paths], { encoding: 'utf8' });
  return [...nonEmptyLines(r.stdout), ...nonEmptyLines(untracked.stdout)];
}

// ── Specs used by the tests ───────────────────────────────────────────────────────────────────────────

const res = (r) => ({ refs: [], filters: [], counters: [], ...r });

/**
 * Five resources without hooks or actions: every field type and option, a unique, an immutable, optional fields,
 * a date, values, bounds, a cascade ref with a nested list, a restrict ref, filters, a case-insensitive sort, a
 * counter with floor and ceiling, paging, and a resource whose path holds a `-`.
 */
export const kitchenSpec = () => ({
  resources: [
    res({
      name: 'Team', path: 'teams',
      fields: [
        { name: 'name', type: 'string', unique: true },
        { name: 'code', type: 'string', immutable: true },
        { name: 'founded', type: 'integer', optional: true },
      ],
      operations: ['create', 'list', 'get', 'replace', 'update', 'delete'],
    }),
    res({
      name: 'Player', path: 'players',
      fields: [
        { name: 'name', type: 'string' },
        { name: 'email', type: 'string', format: 'email', unique: true },
        { name: 'nickname', type: 'string', optional: true },
        { name: 'born', type: 'string', format: 'date', optional: true },
        { name: 'position', type: 'string', values: ['keeper', 'defender', 'forward'], optional: true },
        { name: 'age', type: 'integer', min: 10, max: 99 },
        { name: 'rating', type: 'number', min: 0, max: 10, default: 5 },
        { name: 'active', type: 'boolean', default: true },
        { name: 'goals', type: 'integer', default: 0 },
      ],
      refs: [{ resource: 'Team', field: 'teamId', onDelete: 'cascade', nestedList: true }],
      operations: ['create', 'list', 'get', 'replace', 'update', 'delete'],
      filters: ['active', 'rating', 'teamId'],
      sort: { field: 'name', caseInsensitive: true },
      counters: [{ action: 'score', field: 'goals', input: 'by', floor: 0, ceiling: 10 }],
    }),
    res({
      name: 'HeadCoach', path: 'head-coaches',
      fields: [{ name: 'name', type: 'string' }],
      refs: [{ resource: 'Team', field: 'teamId', onDelete: 'restrict' }],
      operations: ['create', 'list', 'get', 'delete'],
    }),
    res({
      name: 'Note', path: 'notes',
      fields: [{ name: 'text', type: 'string' }],
      operations: ['create', 'list', 'get'],
      paginate: { defaultLimit: 2, maxLimit: 100 },
    }),
    res({
      name: 'Tag', path: 'tags',
      fields: [{ name: 'label', type: 'string' }],
      operations: ['create', 'list'],
      sort: { field: 'label' },
    }),
  ],
});

/** Book with all five hooks, a counter and four actions; fixtures/book_custom.py implements them. */
export const shelfSpec = () => ({
  resources: [res({
    name: 'Book', path: 'books',
    fields: [
      { name: 'title', type: 'string' },
      { name: 'copies', type: 'integer', min: 0, default: 0 },
    ],
    operations: ['create', 'list', 'get', 'replace', 'update', 'delete'],
    counters: [{ action: 'lend', field: 'copies', input: 'by', floor: 0 }],
    hooks: ['beforeCreate', 'afterCreate', 'beforeUpdate', 'afterUpdate', 'beforeDelete'],
    actions: [{ name: 'stamp' }, { name: 'explode' }, { name: 'crash' }, { name: 'pass' }],
  })],
});

/** Note (a hook and an action unless told otherwise) and Tag (neither): the regeneration tests' spec. */
export function notesSpec({ field = false, tag = true, hooks = ['beforeCreate'], actions = [{ name: 'archive' }], max } = {}) {
  const note = res({
    name: 'Note', path: 'notes',
    fields: [
      { name: 'text', type: 'string' },
      { name: 'stars', type: 'integer', min: 0, ...(max === undefined ? {} : { max }) },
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

export const fixtureText = (name) => readFileSync(join(FIXTURES, name), 'utf8');

// ── Generating ────────────────────────────────────────────────────────────────────────────────────────

/**
 * Generates `spec` (an object or a spec file path) into `dir` (default: a fresh folder) with `--backend <backend>`
 * (default python; null: no --backend), first writing `files` ({relPath: text}) into it. Asserts the CLI exited
 * `expect` (default 0; null: any exit code).
 */
export async function generate(spec, { backend = 'python', dir, files = {}, ui, force = false, expect = 0, env, cli } = {}) {
  const outDir = dir ?? join(tempDir('pb-app-'), 'app');
  putFiles(outDir, files);
  const path = typeof spec === 'string' ? spec : specFile(spec);
  const args = [path, outDir];
  if (backend) args.push('--backend', backend);
  if (ui !== undefined) args.push('--ui', ui);
  if (force) args.push('--force');
  const r = await runCli(args, { env, cli });
  if (expect !== null) {
    assert.equal(r.status, expect, `node dist/backend/build.js ${args.join(' ')} should exit ${expect}; got ${r.status}\n${tail(out(r))}`);
  }
  return { dir: outDir, args, ...r };
}

/** One value per key per test file (each test file is its own process). */
const once = new Map();
export function generatedOnce(key, fn) {
  if (!once.has(key)) once.set(key, fn());
  return once.get(key);
}

/** The kitchen spec generated with --backend python, once per test file. */
export const kitchenPy = () => generatedOnce('kitchen-py', () => generate(kitchenSpec()));

/** `<appDir>/.venv/bin/python` with the given args, in the app folder. */
export function venvPython(dir, args, opts = {}) {
  const { SQLITE_PATH: _s, PORT: _p, ...env } = ENV;
  return run(join(dir, '.venv', 'bin', 'python'), args, { cwd: dir, env: { ...env, PYTHONDONTWRITEBYTECODE: '1', ...(opts.env ?? {}) }, timeoutMs: opts.timeoutMs ?? 30 * 60 * 1000 });
}

/** Runs pytest on `rel` in the app's venv; returns the run and the counts in its summary line. */
export async function pytest(dir, rel) {
  const r = await venvPython(dir, ['-m', 'pytest', '-p', 'no:cacheprovider', '-q', '-rfEsxX', rel]);
  const summary = lastLine(r.stdout);
  const n = (word) => Number(new RegExp(`(\\d+) ${word}`).exec(summary)?.[1] ?? 0);
  return { ...r, summary, passed: n('passed'), failed: n('failed'), errors: n('errors?'), skipped: n('skipped'), xfailed: n('xfailed'), xpassed: n('xpassed') };
}

/** Writes an executable `sh` script in a fresh folder and returns its path. */
export function shellScript(name, body) {
  const f = join(tempDir('pb-bin-'), name);
  writeFileSync(f, `#!/bin/sh\n${body}\n`);
  chmodSync(f, 0o755);
  return f;
}

// ── Running an app ────────────────────────────────────────────────────────────────────────────────────

export const freePort = () => new Promise((resolve) => {
  const s = net.createServer();
  s.listen(0, () => { const p = s.address().port; s.close(() => resolve(p)); });
});

const tryJson = (text) => { try { return text ? JSON.parse(text) : undefined; } catch { return undefined; } };

/**
 * One HTTP request with nothing normalised: `path` is sent as written. `body` (a string or Buffer) is sent with
 * its content-length; `headers` as given.
 */
export function request(base, method, path, { headers = {}, body } = {}) {
  const u = new URL(base);
  return new Promise((resolve, reject) => {
    const h = { ...headers };
    if (body !== undefined && !Object.keys(h).some((k) => k.toLowerCase() === 'content-length')) h['content-length'] = String(Buffer.byteLength(body));
    let done = false;
    const req = http.request({ host: u.hostname, port: u.port, method, path, headers: h, agent: false }, (r) => {
      const chunks = [];
      r.on('data', (c) => chunks.push(c));
      r.on('end', () => {
        done = true;
        const text = Buffer.concat(chunks).toString('utf8');
        resolve({ status: r.statusCode, headers: r.headers, text, body: tryJson(text), contentType: String(r.headers['content-type'] ?? '') });
      });
      r.on('error', (e) => { if (!done) reject(e); });
    });
    req.setTimeout(120000, () => req.destroy(new Error(`${method} ${path}: no answer within 120 s`)));
    req.on('error', (e) => { if (!done) reject(e); });
    if (body !== undefined) req.write(body);
    req.end();
  });
}

/**
 * Starts a generated app with `npm start` in its folder (PORT set to a free port unless env.PORT is given) and waits
 * until it answers HTTP. `env` adds to the environment; a value of undefined removes the variable.
 */
export async function startApp(dir, { env = {} } = {}) {
  const port = env.PORT !== undefined ? Number(env.PORT) : await freePort();
  const fullEnv = { ...ENV, PORT: String(port), ...env };
  for (const k of Object.keys(fullEnv)) if (fullEnv[k] === undefined) delete fullEnv[k];
  const proc = spawn('npm', ['start', '--silent'], { cwd: dir, env: fullEnv, stdio: ['ignore', 'pipe', 'pipe'], detached: true });
  let log = '';
  proc.stdout.on('data', (d) => (log += d));
  proc.stderr.on('data', (d) => (log += d));
  proc.unref();
  proc.stdout.unref();
  proc.stderr.unref();
  const exited = new Promise((r) => proc.on('exit', r));
  const base = `http://127.0.0.1:${port}`;
  const stop = async () => {
    try { process.kill(-proc.pid, 'SIGKILL'); } catch {}
    apps.delete(app);
    await Promise.race([exited, new Promise((r) => setTimeout(r, 5000))]);
  };
  const app = { base, port, stop, log: () => log, proc };
  apps.add(app);
  const deadline = Date.now() + 120000;
  for (;;) {
    if (proc.exitCode !== null) { await stop(); assert.fail(`the generated app exited early (npm start in ${dir}):\n${log}`); }
    if (Date.now() > deadline) { await stop(); assert.fail(`the generated app did not answer within 120 s (npm start in ${dir}):\n${log}`); }
    try { await request(base, 'GET', '/__acceptance_ready_check__'); break; } catch { await new Promise((r) => setTimeout(r, 250)); }
  }
  /** JSON call: `body` is JSON-encoded with content-type application/json when given. */
  app.call = (method, path, body) => request(base, method, path, body === undefined ? {} : { headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  /** A body sent as the exact text given, with content-type application/json unless headers say otherwise. */
  app.send = (method, path, text, headers = { 'content-type': 'application/json' }) => request(base, method, path, { headers, body: text });
  app.raw = (method, path, opts) => request(base, method, path, opts);
  return app;
}

/** One running app per key per test file. */
const running = new Map();
export function sharedApp(key, generated, opts) {
  if (!running.has(key)) running.set(key, generated().then((g) => startApp(g.dir, opts)));
  return running.get(key);
}

/** Runs `npm start` in dir with env and waits for it to exit (at most `ms`); resolves { status, log, timedOut }. */
export function startAndWaitForExit(dir, env, ms = 60000) {
  return new Promise((resolve) => {
    const fullEnv = { ...ENV, ...env };
    const p = spawn('npm', ['start', '--silent'], { cwd: dir, env: fullEnv, stdio: ['ignore', 'pipe', 'pipe'], detached: true });
    let log = '', timedOut = false;
    p.stdout.on('data', (d) => (log += d));
    p.stderr.on('data', (d) => (log += d));
    const timer = setTimeout(() => { timedOut = true; try { process.kill(-p.pid, 'SIGKILL'); } catch {} }, ms);
    p.on('close', (status) => { clearTimeout(timer); resolve({ status, log, timedOut }); });
  });
}

/** Asserts an answer is `status` with a JSON body {"error": "<message>"} (exactly `message` when given). */
export function assertError(r, status, message, what = '') {
  assert.equal(r.status, status, `${what} should answer ${status}; got ${r.status} ${r.text}`);
  assert.ok(r.body && typeof r.body === 'object' && !Array.isArray(r.body) && typeof r.body.error === 'string' && r.body.error.length > 0,
    `${what} should answer JSON {"error": "<message>"}; got ${JSON.stringify(r.text)}`);
  if (message !== undefined) assert.deepEqual(r.body, { error: message }, `${what} should answer {"error": ${JSON.stringify(message)}}; got ${r.text}`);
}

let counter = 0;
/** A value unique within this run. */
export const uniq = (prefix = 'v') => `${prefix}${process.pid}x${Date.now().toString(36)}x${++counter}`;

/** Test data for the kitchen spec. */
export async function makeTeam(app, extra = {}) {
  const r = await app.call('POST', '/teams', { name: uniq('team'), code: uniq('code'), ...extra });
  assert.equal(r.status, 201, `creating a team should answer 201; got ${r.status} ${r.text}`);
  return r.body;
}
export const playerBody = (teamId, extra = {}) => ({ name: uniq('player'), email: `${uniq('p')}@example.com`, age: 30, teamId, ...extra });
export async function makePlayer(app, teamId, extra = {}) {
  const r = await app.call('POST', '/players', playerBody(teamId, extra));
  assert.equal(r.status, 201, `creating a player should answer 201; got ${r.status} ${r.text}`);
  return r.body;
}

// ── Python's sqlite3, from outside the app ────────────────────────────────────────────────────────────

/** Runs a Python script (stdin: JSON args) with the system Python 3 and returns its printed JSON. */
export function python(script, args = {}) {
  const r = spawnSync('python3', ['-I', '-c', script], { input: JSON.stringify(args), encoding: 'utf8' });
  assert.equal(r.status, 0, `the Python check failed:\n${r.stdout}\n${r.stderr}`);
  return JSON.parse(lastLine(r.stdout));
}

// ── A copy of this checkout, for the accept runners ──────────────────────────────────────────────────

let baseCopy;
/**
 * A copy of this checkout's files (tracked and untracked, not ignored; without plans/, .feature-flow/ and the
 * trial's results folders), with the built dist/ copied and node_modules linked. Made once per test file;
 * mutableCopy() copies it again. The runners find the repo from their own path, so they act on the copy.
 */
export function repoCopy() {
  if (baseCopy) return baseCopy;
  const dir = join(tempDir('pb-repo-'), 'repo');
  const ls = spawnSync('git', ['-C', REPO, 'ls-files', '-co', '--exclude-standard', '-z'], { encoding: 'utf8', maxBuffer: 64 << 20 });
  assert.equal(ls.status, 0, `git ls-files failed: ${ls.stderr}`);
  for (const rel of ls.stdout.split('\0').filter(Boolean)) {
    if (/^(plans|\.feature-flow|\.claude)\//.test(rel) || /^trial\/results/.test(rel)) continue;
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
  const dest = join(tempDir('pb-mut-'), 'repo');
  const r = spawnSync('cp', ['-a', repoCopy(), dest]);
  assert.equal(r.status, 0, `copying the checkout failed: ${r.stderr}`);
  return dest;
}

/** Adds targets/<name>/target.json to a checkout copy. */
export function addTarget(root, name, target) {
  mkdirSync(join(root, 'targets', name), { recursive: true });
  writeFileSync(join(root, 'targets', name, 'target.json'), JSON.stringify(target));
}

/** `<name>: <pass> passed, <fail> failed` of a runner's output, as numbers, or undefined. */
export function targetLine(text, name) {
  const l = nonEmptyLines(text).find((x) => x.startsWith(`${name}: `) && /: \d+ passed, \d+ failed$/.test(x));
  if (!l) return undefined;
  const [, pass, fail] = /: (\d+) passed, (\d+) failed$/.exec(l);
  return { line: l, pass: Number(pass), fail: Number(fail) };
}

/** The app folders `<root>/out/<runnerDir>/<target>/app` that exist, for every out/ folder named like the runner. */
export function appsFor(root, runner, target) {
  const o = join(root, 'out');
  if (!existsSync(o)) return [];
  return readdirSync(o).filter((d) => d.startsWith(runner)).map((d) => join(o, d, target, 'app')).filter((d) => existsSync(d));
}

/**
 * Cross-file lock (shared with the earlier plans' acceptance tests): trial/stepper.mjs and trial/accept-ui.mjs install
 * into the one stepper checkout, so the tests that call them never overlap.
 */
export async function withStepperLock(fn) {
  const lock = join(os.tmpdir(), 'ui-generator-acceptance-stepper.lock');
  const deadline = Date.now() + 6 * 60 * 60 * 1000;
  for (;;) {
    try { mkdirSync(lock); break; } catch {
      try { if (Date.now() - statSync(lock).mtimeMs > 4 * 60 * 60 * 1000) rmSync(lock, { recursive: true, force: true }); } catch {}
      if (Date.now() > deadline) assert.fail('waited too long for the stepper lock');
      await new Promise((r) => setTimeout(r, 1000));
    }
  }
  try { return await fn(); } finally { rmSync(lock, { recursive: true, force: true }); }
}

/** Snake case of a kebab or Pascal name, as spec.md § Design names modules (`OrderLine`, `order-line` -> `order_line`). */
export const snake = (name) => name.replace(/-/g, '_').replace(/([a-z0-9])([A-Z])/g, '$1_$2').toLowerCase();
