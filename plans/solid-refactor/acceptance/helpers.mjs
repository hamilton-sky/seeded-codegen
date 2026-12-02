// Shared helpers for the solid-refactor acceptance tests. Not a test file itself.
// They call the feature only from outside, the way spec.md § Interfaces names it: the CLIs
// `node dist/backend/build.js` and `node dist/backend/check-layout.js`, the script `node trial/compare-generated.mjs`,
// and the compiled modules' exports (dist/model/features.js, dist/backend/target.js, dist/backend/targets.js,
// dist/backend/pipeline.js, dist/backend/layout.js, dist/backend/regen.js, dist/web/render.js, dist/web/host.js,
// dist/web/packages.js, dist/http/spec.js, dist/http/ui-options.js, dist/web/kits.js).
// "Today" is `main` at the branch point, `git merge-base HEAD main` (spec.md Story 1), built from `git archive` into a
// temporary folder: the generator as it was before this feature.
// Needs no network, no Python and no browser.
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync,
} from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const ACCEPTANCE = dirname(fileURLToPath(import.meta.url));
export const REPO = resolve(ACCEPTANCE, '..', '..', '..');
export const CLI = join(REPO, 'dist', 'backend', 'build.js');
export const LAYOUT_CLI = join(REPO, 'dist', 'backend', 'check-layout.js');
export const COMPARE = join(REPO, 'trial', 'compare-generated.mjs');
export const LONG = { timeout: 3 * 60 * 60 * 1000 };
/** Today's usage line (spec.md Story 3). */
export const USAGE = 'usage: build <spec.json> <outDir> [--ui <name>] [--backend typescript|python] [--force]';
/** Today's Python refusal of examples/business/helpdesk.spec.json (spec.md Story 2), one line. */
export const HELPDESK_PYTHON_LINE =
  '- The Python backend does not render auth, jobs, owner, permissions and webhooks yet (it renders aggregates, computed, readOnly, stateMachine and whileParent): build this spec with --backend typescript, or take those out of the spec.';
/** Every feature spec.md Story 2 names. */
export const ALL_FEATURES = ['actions', 'aggregates', 'auth', 'computed', 'hooks', 'jobs', 'owner', 'permissions', 'readOnly', 'stateMachine', 'ui', 'webhooks', 'whileParent'];
/** What the Python target does not support (spec.md Story 2). */
export const PYTHON_UNSUPPORTED = ['auth', 'jobs', 'owner', 'permissions', 'webhooks'];

const tempDirs = [];
/** A fresh empty folder outside the repo, removed when the process exits. */
export function tempDir(prefix = 'sr-accept-') {
  const d = mkdtempSync(join(os.tmpdir(), prefix));
  tempDirs.push(d);
  return d;
}
process.on('exit', () => {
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
export const sha256 = (buf) => createHash('sha256').update(buf).digest('hex');
export const readJson = (p) => JSON.parse(readFileSync(p, 'utf8'));
export const tail = (text, n = 6000) => (text.length > n ? `...${text.slice(-n)}` : text);
/** Printed lines (console.log / console.error of each entry) as the text a process would write. */
export const printed = (xs) => xs.map((x) => `${x}\n`).join('');

/** A compiled module of this checkout's dist/ (a missing module makes the calling test fail). */
const req = createRequire(import.meta.url);
export function dist(rel) {
  return req(join(REPO, 'dist', rel));
}
/** A compiled module of this checkout's dist/, or undefined when there is none. */
export function distOptional(rel) {
  return existsSync(join(REPO, 'dist', rel)) ? req(join(REPO, 'dist', rel)) : undefined;
}

/** `git merge-base HEAD main`: main at the branch point (spec.md Story 1). */
export function branchPoint(cwd = REPO) {
  for (const main of ['main', 'origin/main']) {
    const r = spawnSync('git', ['-C', cwd, 'merge-base', 'HEAD', main], { encoding: 'utf8' });
    if (r.status === 0 && r.stdout.trim()) return r.stdout.trim();
  }
  assert.fail('git merge-base HEAD main found no branch point');
}

let baselineDir;
/** main at the branch point, compiled into a temp folder: the generator as it is today. */
export function baseline() {
  if (baselineDir) return baselineDir;
  const dir = tempDir('sr-baseline-');
  const ar = spawnSync('sh', ['-c', `git -C "${REPO}" archive ${branchPoint()} | tar -x -C "${dir}"`], { encoding: 'utf8' });
  assert.equal(ar.status, 0, `could not extract the branch point: ${ar.stderr}`);
  symlinkSync(join(REPO, 'node_modules'), join(dir, 'node_modules'));
  const tsc = spawnSync(join(REPO, 'node_modules', '.bin', 'tsc'), ['-p', 'tsconfig.json'], { cwd: dir, encoding: 'utf8' });
  assert.equal(tsc.status, 0, `could not build the branch point: ${tsc.stdout}${tsc.stderr}`);
  baselineDir = dir;
  return dir;
}
export function baselineDist(rel) {
  return req(join(baseline(), 'dist', rel));
}

/**
 * A copy of this checkout (its .git and every tracked or untracked, not ignored, file as it is in the working tree),
 * with node_modules linked, built with `npm run build`. Changes to it never touch this checkout.
 */
export function repoCopy({ build = true } = {}) {
  const dir = join(tempDir('sr-copy-'), 'repo');
  mkdirSync(dir);
  const ls = spawnSync('git', ['-C', REPO, 'ls-files', '-co', '--exclude-standard', '-z'], { encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 });
  assert.equal(ls.status, 0, ls.stderr);
  const files = ls.stdout.split('\0').filter((f) => f && existsSync(join(REPO, f)) && statSync(join(REPO, f)).isFile());
  const list = join(tempDir('sr-list-'), 'files');
  writeFileSync(list, files.join('\0'));
  const tar = spawnSync('sh', ['-c', `tar -C "${REPO}" --null -T "${list}" -cf - | tar -x -C "${dir}" && cp -a "${REPO}/.git" "${dir}/.git"`], { encoding: 'utf8' });
  assert.equal(tar.status, 0, `could not copy the checkout: ${tar.stderr}`);
  symlinkSync(join(REPO, 'node_modules'), join(dir, 'node_modules'));
  if (build) buildIn(dir);
  return dir;
}
export function buildIn(dir) {
  const b = spawnSync(join(REPO, 'node_modules', '.bin', 'tsc'), ['-p', 'tsconfig.json'], { cwd: dir, encoding: 'utf8' });
  assert.equal(b.status, 0, `could not build ${dir}: ${b.stdout}${b.stderr}`);
}

/** Every non-test .ts/.tsx file under dir (recursively), as absolute paths. */
export function sourceFiles(dir) {
  const found = [];
  const walk = (d) => {
    for (const name of readdirSync(d)) {
      const full = join(d, name);
      if (statSync(full).isDirectory()) walk(full);
      else if (/\.tsx?$/.test(name) && !/\.test\.tsx?$/.test(name) && !name.endsWith('.d.ts')) found.push(full);
    }
  };
  walk(dir);
  return found.sort();
}

/** Every module specifier a TypeScript source imports, re-exports, requires or dynamically imports. */
export function importSpecifiers(text) {
  const specs = [];
  const patterns = [
    /\bfrom\s*["']([^"']+)["']/g,
    /\bimport\s*["']([^"']+)["']/g,
    /\brequire\s*\(\s*["']([^"']+)["']\s*\)/g,
    /\bimport\s*\(\s*["']([^"']+)["']\s*\)/g,
  ];
  for (const p of patterns) for (const m of text.matchAll(p)) specs.push(m[1]);
  return specs;
}

/** The imports of `file` that resolve into `folder` (both absolute), as specifiers. */
export function importsInto(file, folder) {
  const text = readFileSync(file, 'utf8');
  return importSpecifiers(text).filter((s) => {
    if (!s.startsWith('.')) return false;
    const target = resolve(dirname(file), s);
    const rel = relative(folder, target);
    return rel === '' || (!rel.startsWith('..') && !rel.startsWith('/'));
  });
}

/** Writes a spec object to a fresh temp file and returns its path. */
export function specFile(spec, name = 'acceptance') {
  const f = join(tempDir('sr-spec-'), `${name}.spec.json`);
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

/** Every file under dir, relative to dir with `/`, sorted. */
export function listFiles(dir) {
  const found = [];
  const walk = (d) => {
    for (const name of readdirSync(d)) {
      const full = join(d, name);
      const st = statSync(full, { throwIfNoEntry: false });
      if (!st) continue;
      if (st.isDirectory()) walk(full); else found.push(relative(dir, full).split('\\').join('/'));
    }
  };
  if (existsSync(dir)) walk(dir);
  return found.sort();
}

/** path -> bytes of every file under dir. */
export function tree(dir) {
  return new Map(listFiles(dir).map((p) => [p, readFileSync(join(dir, p))]));
}

/**
 * An environment that stops the gate at its first step, as spec.md Story 1 does: an `npm` on PATH that prints
 * `fake npm` and exits 1, and CODEGEN_PYTHON naming an interpreter that does not exist.
 */
export function stoppedGateEnv(extra = {}) {
  const bin = tempDir('sr-bin-');
  writeFileSync(join(bin, 'npm'), '#!/bin/sh\necho fake npm\nexit 1\n');
  chmodSync(join(bin, 'npm'), 0o755);
  return { ...ENV, PATH: `${bin}:${ENV.PATH}`, CODEGEN_PYTHON: join(bin, 'no-such-python'), ...extra };
}

/** `node <cli> ...args` (this checkout's build.js unless `cli` says otherwise). */
export function runCli(args, opts = {}) {
  return run(process.execPath, [opts.cli ?? CLI, ...args], { ...opts, timeoutMs: opts.timeoutMs ?? 20 * 60 * 1000 });
}
/** The branch point's build.js. */
export const baselineCli = () => join(baseline(), 'dist', 'backend', 'build.js');

/** Sorted [path, text] entries of a Map, for deepEqual. */
export const entries = (m) => [...m].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)).map(([k, v]) => [k, Buffer.isBuffer(v) || v instanceof Uint8Array ? sha256(v) : v]);

/** Asserts two Maps of path -> text hold the same paths and the same text, naming the first difference. */
export function assertSameFiles(actual, expected, what) {
  const a = [...actual.keys()].sort(), e = [...expected.keys()].sort();
  const missing = e.filter((p) => !actual.has(p)), extra = a.filter((p) => !expected.has(p));
  assert.ok(!missing.length && !extra.length, `${what}: missing ${JSON.stringify(missing)}, not expected ${JSON.stringify(extra)}`);
  for (const p of e) {
    const x = actual.get(p), y = expected.get(p);
    const same = typeof x === 'string' && typeof y === 'string' ? x === y : Buffer.compare(Buffer.from(x), Buffer.from(y)) === 0;
    assert.ok(same, `${what}: ${p} differs`);
  }
}

// ── Specs ─────────────────────────────────────────────────────────────────────────────────────────────

export const res = (r) => ({ refs: [], filters: [], counters: [], ...r });
const OPS = ['create', 'list', 'get', 'update', 'delete'];
const note = (extra = {}) => res({ name: 'Note', path: 'notes', fields: [{ name: 'title', type: 'string' }], operations: OPS, ...extra });
const status = { name: 'status', type: 'string', values: ['open', 'done'], default: 'open' };
const machine = { field: 'status', transitions: [{ name: 'finish', from: ['open'], to: 'done' }] };
const comment = (ref = {}) => res({
  name: 'Comment', path: 'comments',
  fields: [{ name: 'body', type: 'string' }, { name: 'minutes', type: 'integer', min: 0, default: 0 }],
  refs: [{ resource: 'Note', field: 'noteId', onDelete: 'cascade', ...ref }],
  operations: ['create', 'list', 'get', 'delete'],
});
const perms = { create: ['user'], read: ['anyone'], update: ['user'], delete: ['admin'] };

/** A valid spec using no feature at all. */
export const plainSpec = () => ({ resources: [note()] });

/**
 * One valid spec per feature, using that feature and only what it needs (an owner needs permissions and auth,
 * permissions need auth, whileParent needs the parent's state machine), with the features it uses, sorted.
 */
export const FEATURE_SPECS = {
  auth: { spec: { auth: { roles: ['admin'] }, resources: [note()] }, features: ['auth'] },
  owner: { spec: { auth: { roles: ['admin'] }, resources: [note({ owner: 'ownerId', permissions: { create: ['user'], read: ['owner'], update: ['owner'], delete: ['owner'] } })] }, features: ['auth', 'owner', 'permissions'] },
  permissions: { spec: { auth: { roles: ['admin'] }, resources: [note({ permissions: perms })] }, features: ['auth', 'permissions'] },
  jobs: { spec: { resources: [note()], jobs: [{ name: 'nightly', every: '1d', custom: true }] }, features: ['jobs'] },
  webhooks: { spec: { resources: [note()], webhooks: [{ name: 'events', urlEnv: 'EVENTS_URL', events: ['Note.created'] }] }, features: ['webhooks'] },
  stateMachine: { spec: { resources: [note({ fields: [{ name: 'title', type: 'string' }, status], stateMachine: machine })] }, features: ['stateMachine'] },
  readOnly: { spec: { resources: [note({ fields: [{ name: 'title', type: 'string' }, { name: 'views', type: 'integer', min: 0, default: 0, readOnly: true }] })] }, features: ['readOnly'] },
  computed: { spec: { resources: [note({ fields: [{ name: 'a', type: 'number' }, { name: 'b', type: 'number' }], computed: [{ name: 'total', type: 'number', formula: 'a * b' }] })] }, features: ['computed'] },
  aggregates: { spec: { resources: [note({ aggregates: [{ name: 'commentCount', op: 'count', children: 'Comment' }] }), comment()] }, features: ['aggregates'] },
  whileParent: { spec: { resources: [note({ fields: [{ name: 'title', type: 'string' }, status], stateMachine: machine }), comment({ whileParent: { states: ['open'] } })] }, features: ['stateMachine', 'whileParent'] },
  hooks: { spec: { resources: [note({ hooks: ['beforeCreate'] })] }, features: ['hooks'] },
  actions: { spec: { resources: [note({ actions: [{ name: 'archive' }] })] }, features: ['actions'] },
};

export const readSpec = (rel) => readJson(join(REPO, rel));
export const HELPDESK = 'examples/business/helpdesk.spec.json';

/** Every spec the generator ships: targets/*\/spec.json, examples/**\/*.spec.json, src/fixtures/*.spec.json (repo-relative). */
export function shippedSpecs() {
  const found = [];
  for (const t of readdirSync(join(REPO, 'targets')).sort()) if (existsSync(join(REPO, 'targets', t, 'spec.json'))) found.push(`targets/${t}/spec.json`);
  const walk = (rel) => {
    for (const name of readdirSync(join(REPO, rel)).sort()) {
      const r = `${rel}/${name}`;
      if (statSync(join(REPO, r)).isDirectory()) walk(r);
      else if (name.endsWith('.spec.json')) found.push(r);
    }
  };
  walk('examples');
  for (const f of readdirSync(join(REPO, 'src', 'fixtures')).sort()) if (f.endsWith('.spec.json')) found.push(`src/fixtures/${f}`);
  return found;
}

// ── Stand-in targets ──────────────────────────────────────────────────────────────────────────────────

/**
 * A stand-in third backend: an object implementing BackendTarget (spec.md § Interfaces) with its own custom files
 * (`*_custom.cob` at any depth, scanned in `cobol/`), tool output and source extension. `supports` defaults to every
 * feature but `ui` (it has no webHost).
 */
export function standInTarget(over = {}) {
  const supports = over.supports ?? ALL_FEATURES.filter((f) => f !== 'ui');
  const t = {
    id: 'cobol',
    label: 'COBOL',
    render: () => new Map([['main.cob', 'DISPLAY "HELLO".\n']]),
    stubs: () => new Map(),
    isCustomFile: (path) => /_custom\.cob$/.test(path),
    customPattern: '*_custom.cob',
    sourceExtensions: ['.cob'],
    customDirs: ['cobol'],
    ignored: { dirs: ['_build'], paths: ['cobol/gen'], files: ['cobol.lock'], anyDepthDirs: ['__cobcache__'], suffixes: ['.cobo'] },
    gate: () => ({ ok: true, value: { okLine: 'ok: cobol' } }),
    ...over,
  };
  t.supports = new Set(supports);
  return t;
}

/** A GateRunner that records every call and answers with `answer(step, command, args)` (default: success). */
export function recorder(answer = () => ({})) {
  const calls = [];
  const runner = (step, command, args, options) => {
    calls.push({ step, command, args: [...args], cwd: options?.cwd, env: options?.env });
    return { status: 0, signal: null, stdout: '', stderr: '', ...answer(step, command, args) };
  };
  return { runner, calls };
}

/**
 * Runs fn with process.exit, console.log/error/warn/info and (while fn runs synchronously) process.stdout/stderr
 * write replaced by recorders; returns { value, exits, prints } (value awaited when fn returns a promise).
 */
export async function guarded(fn) {
  const exits = [], prints = [];
  const saved = { exit: process.exit, log: console.log, error: console.error, warn: console.warn, info: console.info, out: process.stdout.write, err: process.stderr.write };
  process.exit = (code) => { exits.push(code); throw new Error(`process.exit(${code}) was called`); };
  for (const k of ['log', 'error', 'warn', 'info']) console[k] = (...a) => { prints.push(a.join(' ')); };
  process.stdout.write = (chunk, ...rest) => { prints.push(String(chunk)); return true; };
  process.stderr.write = (chunk, ...rest) => { prints.push(String(chunk)); return true; };
  let value, error;
  try {
    const p = fn();
    // Streams back for the asynchronous part: the test runner writes to them.
    process.stdout.write = saved.out;
    process.stderr.write = saved.err;
    value = await p;
  } catch (e) {
    error = e;
  } finally {
    process.exit = saved.exit;
    console.log = saved.log; console.error = saved.error; console.warn = saved.warn; console.info = saved.info;
    process.stdout.write = saved.out; process.stderr.write = saved.err;
  }
  return { value, error, exits, prints };
}
