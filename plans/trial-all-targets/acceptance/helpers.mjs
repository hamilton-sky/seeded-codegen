// Shared helpers for the trial-all-targets acceptance tests. Not a test file itself.
//
// The tests call the feature only from outside, through the commands spec.md § Interfaces names:
//   node trial/phase4/run-plain.mjs, run-seeded.mjs, judge.mjs, driver.mjs, report.mjs,
//   node trial/stepper.mjs run [--site <dir>],
// and read the two shared documents, trial/phase4/HOUSE-STACK.md and trial/phase4/UI-CONTRACT.md.
//
// No test calls a model. The claude CLI is always a fake named by PHASE4_CLAUDE; the generator a fake named by
// PHASE4_BUILD; trial/stepper.mjs (for the judge and the driver) a fake named by PHASE4_STEPPER_MJS; the
// screenshot Python a fake named by STEPPER_PYTHON (the judge runs trial/screenshots.py with it, as
// trial/accept-ui.mjs does). Every run writes only under its own temporary folders (PHASE4_RUNS,
// PHASE4_RESULTS, the judge's --out, report.mjs --report), as § Interfaces, "Tests share no repo path", asks.
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  appendFileSync, chmodSync, cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync,
  statSync, writeFileSync,
} from 'node:fs';
import { createRequire } from 'node:module';
import https from 'node:https';
import os from 'node:os';
import { basename, dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

export const ACCEPTANCE = dirname(fileURLToPath(import.meta.url));
export const REPO = join(ACCEPTANCE, '..', '..', '..');
export const PHASE4 = join(REPO, 'trial', 'phase4');
export const RUN_PLAIN = join(PHASE4, 'run-plain.mjs');
export const RUN_SEEDED = join(PHASE4, 'run-seeded.mjs');
export const JUDGE = join(PHASE4, 'judge.mjs');
export const DRIVER = join(PHASE4, 'driver.mjs');
export const REPORT = join(PHASE4, 'report.mjs');
export const HOUSE_STACK = join(PHASE4, 'HOUSE-STACK.md');
export const UI_CONTRACT = join(PHASE4, 'UI-CONTRACT.md');
export const STEPPER_MJS = join(REPO, 'trial', 'stepper.mjs');
export const STEPPER_REAL = '/home/claude/playwright-stepper-framework';
export const TARBALL_NAME = 'panel-frame-ui-0.2.5-e7c7820.tgz';
export const TARBALL = join(REPO, 'vendor', 'panel-frame-ui', TARBALL_NAME);
export const LONG = { timeout: 30 * 60 * 1000 };

/** spec.md § Interfaces: models and targets, and the start order of Story 5. */
export const MODELS = { haiku: 'claude-haiku-5-5', opus: 'claude-opus-5-5' };
export const TARGETS = ['todo', 'books', 'contacts', 'inventory', 'blog'];
export const ROWS = [['plain', 'haiku'], ['seeded', 'haiku'], ['plain', 'opus'], ['seeded', 'opus']];
export const ORDER = TARGETS.flatMap((t) => ROWS.map(([arm, model]) => `${arm}-${model}-${t}`));
export const CELLS = [...ORDER].sort();
/** spec.md § Decisions, Limits: the per-call caps. */
export const PLAIN_CAP = { haiku: 1, opus: 4 };
export const SEEDED_CALL_CAP = { haiku: 0.25, opus: 1 };
/** spec.md § Interfaces, "What a CLI sees inside the isolation": the environment allowlist. */
export const ENV_ALLOWLIST = [
  'PATH', 'HOME', 'LANG', 'TERM', 'HTTPS_PROXY', 'https_proxy', 'NO_PROXY', 'no_proxy', 'NODE_EXTRA_CA_CERTS',
  'SSL_CERT_FILE', 'CURL_CA_BUNDLE', 'ANTHROPIC_BASE_URL', 'npm_config_https_proxy', 'npm_config_noproxy',
];

export const cellParts = (cell) => {
  const [arm, model, target] = cell.split('-');
  return { arm, model, target };
};

// ── Processes and files ───────────────────────────────────────────────────────────────────────────────

const tempDirs = [];
const cleanups = [];
/** A fresh empty folder outside the repo (under `base`, default os.tmpdir()), removed when the process exits. */
export function tempDir(prefix = 'p4-accept-', base = os.tmpdir()) {
  const d = mkdtempSync(join(base, prefix));
  tempDirs.push(d);
  return d;
}
export const onExit = (fn) => cleanups.push(fn);
process.on('exit', () => {
  for (const fn of cleanups) { try { fn(); } catch {} }
  for (const d of tempDirs) { try { rmSync(d, { recursive: true, force: true }); } catch {} }
});

// Under an outer `node --test`, NODE_TEST_CONTEXT makes a child node process report to that runner.
const { NODE_TEST_CONTEXT: _outer, ...baseEnv } = process.env;
export const ENV = baseEnv;

/** Runs a command; resolves with { status, signal, stdout, stderr, pid }. Never rejects. */
export function run(cmd, args, opts = {}) {
  return new Promise((res) => {
    const p = spawn(cmd, args, { cwd: opts.cwd ?? REPO, env: opts.env ?? ENV, stdio: ['ignore', 'pipe', 'pipe'] });
    if (opts.onSpawn) opts.onSpawn(p);
    let stdout = '', stderr = '';
    p.stdout.on('data', (d) => (stdout += d));
    p.stderr.on('data', (d) => (stderr += d));
    p.on('error', (e) => res({ status: -1, stdout, stderr: stderr + String(e) }));
    p.on('close', (code, signal) => res({ status: code, signal, stdout, stderr, pid: p.pid }));
  });
}

/** `node <script> ...args` from the top of the repo, with ENV plus `env`. */
export function node(script, args = [], { env = {}, cwd, onSpawn } = {}) {
  return run(process.execPath, [script, ...args], { env: { ...ENV, ...env }, cwd, onSpawn });
}

export const out = (r) => `${r.stdout}${r.stderr}`;
export const lines = (text) => text.split('\n').map((l) => l.replace(/\r$/, ''));
export const lastLine = (text) => lines(text.trim()).at(-1) ?? '';
export const sha256 = (buf) => createHash('sha256').update(buf).digest('hex');
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export const tail = (r, n = 4000) => out(r).slice(-n);

/** Reads and parses a JSON file, failing with a message (not a crash) when it is missing or not JSON. */
export function readJson(p, what = p) {
  assert.ok(existsSync(p), `${what} should exist`);
  const text = readFileSync(p, 'utf8');
  try { return JSON.parse(text); } catch (e) { assert.fail(`${what} should be JSON (${e.message}):\n${text.slice(0, 2000)}`); }
}

/** Reads a text file, failing with a message when it is missing. */
export function readText(p, what = p) {
  assert.ok(existsSync(p), `${what} should exist`);
  return readFileSync(p, 'utf8');
}

export const writeJson = (p, v) => { mkdirSync(dirname(p), { recursive: true }); writeFileSync(p, JSON.stringify(v, null, 2) + '\n'); };

/** Every file under dir, relative to it, sorted. */
export function listFiles(dir) {
  const found = [];
  const walk = (d) => {
    for (const e of readdirSync(d, { withFileTypes: true })) {
      const full = join(d, e.name);
      if (e.isDirectory()) walk(full); else found.push(relative(dir, full));
    }
  };
  if (existsSync(dir)) walk(dir);
  return found.sort();
}

/** path -> sha256 of every file under dir, skipping the named top-level entries. */
export function snapshot(dir, skip = []) {
  const snap = {};
  for (const f of listFiles(dir)) {
    if (skip.some((s) => f === s || f.startsWith(s + '/'))) continue;
    snap[f] = sha256(readFileSync(join(dir, f)));
  }
  return snap;
}

/** Waits until fn() is truthy (polling), up to ms; returns its last value. */
export async function waitFor(fn, ms = 30000, every = 100) {
  const deadline = Date.now() + ms;
  for (;;) {
    const v = fn();
    if (v || Date.now() > deadline) return v;
    await sleep(every);
  }
}

let counter = 0;
export const uniq = (prefix = 'u') => `${prefix}${process.pid}x${Date.now().toString(36)}x${++counter}`;

// ── Targets, as the repo has them ─────────────────────────────────────────────────────────────────────

/** Folders under targets/ with a target.json and a workflows/ folder (spec.md § Interfaces). */
export function wiredTargets() {
  return readdirSync(join(REPO, 'targets'), { withFileTypes: true })
    .filter((d) => d.isDirectory() && existsSync(join(REPO, 'targets', d.name, 'target.json'))
      && existsSync(join(REPO, 'targets', d.name, 'workflows')))
    .map((d) => d.name).sort();
}

/** The reference spec of a target: targets/<t>/spec.json when present, else target.json's spec. */
export function refSpecPath(t) {
  const own = join(REPO, 'targets', t, 'spec.json');
  if (existsSync(own)) return own;
  return join(REPO, JSON.parse(readFileSync(join(REPO, 'targets', t, 'target.json'), 'utf8')).spec);
}
export const refSpec = (t) => JSON.parse(readFileSync(refSpecPath(t), 'utf8'));

/** The workflow names of a target (file names without .json), sorted. */
export const workflowsOf = (t) => readdirSync(join(REPO, 'targets', t, 'workflows'))
  .filter((f) => f.endsWith('.json')).map((f) => f.replace(/\.json$/, '')).sort();

export const requestsOf = (t) => readFileSync(join(REPO, 'targets', t, 'requests.md'), 'utf8');

/** The compiled modules of this checkout's dist/ (npm run build runs before the acceptance tests). */
export const dist = (rel) => createRequire(import.meta.url)(join(REPO, 'dist', rel));
/** The compiled modules of another checkout's dist/. */
export const createRequireDist = (root) => (rel) => createRequire(import.meta.url)(join(root, 'dist', rel));

/** The package.json renderWeb writes for a --ui app (PACKAGE_UI), parsed. */
export function renderedUiPackage() {
  const { buildApiModel } = dist('http/generate.js');
  const { renderWeb } = dist('web/render.js');
  const spec = JSON.parse(readFileSync(join(REPO, 'examples', 'http', 'todos.spec.json'), 'utf8'));
  return JSON.parse(renderWeb(buildApiModel(spec), 'todo').get('package.json'));
}

/**
 * What <out>/reference/ must hold for target t (spec.md Story 4): the stepper-site/ files and ui-pages.json that
 * renderWeb(buildApiModel(reference spec), t) returns, keyed by their path under reference/.
 */
export function referenceFiles(t) {
  const { buildApiModel } = dist('http/generate.js');
  const { renderWeb } = dist('web/render.js');
  const files = renderWeb(buildApiModel(refSpec(t)), t);
  const want = new Map();
  for (const [p, text] of files) if (p === 'ui-pages.json' || p.startsWith('stepper-site/')) want.set(p, text);
  return want;
}
/** The pages of a target's reference ui-pages.json. */
export const refPages = (t) => JSON.parse(referenceFiles(t).get('ui-pages.json')).pages;
/** The PNG names screenshots.py writes for a ui-pages.json's pages. */
export const pngNames = (pages) => pages.flatMap((p) => ['light', 'dark'].map((th) => `${p.resource}-${p.page}-${th}.png`)).sort();

// ── The fake claude CLI ───────────────────────────────────────────────────────────────────────────────

/** The JSON the claude CLI prints with --output-format json. */
export function cliJson({
  structured, cost = 0.01, session = 'sess-1', subtype = 'success', isError = false, turns = 1,
  usage = { input_tokens: 100, output_tokens: 20, cache_read_input_tokens: 5, cache_creation_input_tokens: 7 },
  result = 'done',
} = {}) {
  const j = {
    type: 'result', subtype, is_error: isError, duration_ms: 10, num_turns: turns, result, session_id: session,
    total_cost_usd: cost, usage,
  };
  if (structured !== undefined) j.structured_output = structured;
  return j;
}

/**
 * A fake claude CLI for the seeded runner, which runs it with the parent's environment (spec.md § Interfaces),
 * so it may read the files beside it. It answers call i with responses[i] (the last one again once they run
 * out) and records every call in calls.jsonl: argv, cwd, the -p prompt, the --json-schema (parsed), --resume.
 * A response: { json?: object, raw?: string, stderr?: string, exit?: number, sleepMs?: number, hang?: boolean }.
 */
export function fakeSeededClaude(responses, dir = tempDir('p4-claude-')) {
  const file = join(dir, 'claude');
  const log = join(dir, 'calls.jsonl');
  const conf = join(dir, 'responses.json');
  writeFileSync(conf, JSON.stringify(responses));
  writeFileSync(file, `#!${process.execPath}
'use strict';
const fs = require('node:fs');
const log = ${JSON.stringify(log)};
const responses = JSON.parse(fs.readFileSync(${JSON.stringify(conf)}, 'utf8'));
const argv = process.argv.slice(2);
const val = (flag) => { const i = argv.indexOf(flag); return i >= 0 ? argv[i + 1] : undefined; };
let schema = val('--json-schema');
if (schema !== undefined) {
  try { schema = JSON.parse(schema); } catch { try { schema = JSON.parse(fs.readFileSync(schema, 'utf8')); } catch { schema = { unreadable: schema }; } }
}
let n = 0;
try { n = fs.readFileSync(log, 'utf8').split('\\n').filter((l) => l.includes('"ev":"start"')).length; } catch {}
const start = Date.now();
fs.appendFileSync(log, JSON.stringify({ ev: 'start', i: n, t: start, pid: process.pid, argv, cwd: process.cwd(),
  prompt: val('-p'), schema, resume: val('--resume') }) + '\\n');
const r = responses[Math.min(n, responses.length - 1)] || {};
const finish = () => {
  fs.appendFileSync(log, JSON.stringify({ ev: 'end', i: n, t: Date.now(), pid: process.pid }) + '\\n');
  if (r.stderr) process.stderr.write(r.stderr);
  if (r.json) process.stdout.write(JSON.stringify(r.json) + '\\n');
  else if (r.raw) process.stdout.write(r.raw);
  process.exitCode = r.exit ?? 0;
};
if (r.hang) {
  const beat = r.beatFile;
  let i = 0;
  setInterval(() => { if (beat) fs.appendFileSync(beat, String(i++) + '\\n'); }, 100);
} else if (r.sleepMs) setTimeout(finish, r.sleepMs);
else finish();
`);
  chmodSync(file, 0o755);
  const calls = () => {
    if (!existsSync(log)) return [];
    const evs = readFileSync(log, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l));
    return evs.filter((e) => e.ev === 'start').map((s) => ({ ...s, end: evs.find((e) => e.ev === 'end' && e.pid === s.pid)?.t }));
  };
  const setResponses = (rs) => writeFileSync(conf, JSON.stringify(rs));
  return { path: file, dir, calls, setResponses };
}

/** The value after `flag` in an argv. */
export const argAfter = (argv, flag) => { const i = argv.indexOf(flag); return i >= 0 ? argv[i + 1] : undefined; };

/**
 * A fake claude CLI for the plain runner. It runs inside the isolation, so it is one self-contained file whose
 * behaviour is written into its own text (spec.md § Interfaces): it records what it sees into seen.json in its
 * cwd (the cell's app/ folder) and then, by `mode`, prints the CLI's JSON (`ok`, `budget`, `iserror`), prints
 * no JSON and 30 numbered stderr lines (`nojson`), or never ends (`hang`, writing beat.txt and, from a child
 * process, beat-child.txt, every 100 ms).
 * `paths`: absolute paths whose existence it records. `probeName`: a file name it tries to write in HOME, /tmp
 * and its cwd. `caPath`: a CA file whose content hash and writability it records.
 */
export function fakePlainClaude({ mode = 'ok', json, paths = [], probeName = uniq('p4probe'), caPath = null } = {}, dir = tempDir('p4-plainclaude-')) {
  const file = join(dir, 'claude');
  const cfg = { mode, json: json ?? cliJson({ cost: 0.37, turns: 7, session: 'plain-sess' }), paths, probeName, caPath, repo: REPO };
  writeFileSync(file, `#!${process.execPath}
'use strict';
const CFG = ${JSON.stringify(cfg)};
const fs = require('node:fs');
const path = require('node:path');
const cp = require('node:child_process');
const crypto = require('node:crypto');
const home = process.env.HOME || '';
const cwd = process.cwd();
const seen = { argv: process.argv.slice(2), cwd, env: { ...process.env }, exists: {}, homeFiles: [], mounts: [],
  procPids: [], umount: {}, wrote: {}, appFilesAtStart: {}, credMode: null, ca: null };
const walk = (d, base, acc) => {
  let es; try { es = fs.readdirSync(d, { withFileTypes: true }); } catch { return; }
  for (const e of es) { const f = path.join(d, e.name); if (e.isDirectory()) walk(f, base, acc); else acc.push(path.relative(base, f)); }
};
if (home) walk(home, home, seen.homeFiles);
try { seen.credMode = (fs.statSync(path.join(home, '.claude', '.credentials.json')).mode & 0o777).toString(8); } catch {}
for (const p of CFG.paths) { let ok = false; try { fs.statSync(p); ok = true; } catch {} seen.exists[p] = ok; }
try {
  seen.mounts = fs.readFileSync('/proc/self/mounts', 'utf8').split('\\n').filter(Boolean)
    .map((l) => { const f = l.split(' '); return { target: f[1], type: f[2] }; });
} catch {}
try { seen.procPids = fs.readdirSync('/proc').filter((n) => /^\\d+$/.test(n)).map(Number); } catch {}
// Try to undo the isolation only when inside it (the repo hidden, HOME a tmpfs): on the host, a umount could
// succeed for real. Outside, the attempt is recorded as null, which the tests read as a failure.
const isolated = !fs.existsSync(CFG.repo) && seen.mounts.some((m) => m.target === home && m.type === 'tmpfs');
for (const t of [home, '/tmp']) {
  if (!isolated) { seen.umount[t] = null; continue; }
  const r = cp.spawnSync('umount', [t], { encoding: 'utf8' });
  seen.umount[t] = r.status;
}
const start = []; walk(cwd, cwd, start);
for (const f of start) {
  try {
    const buf = fs.readFileSync(path.join(cwd, f));
    seen.appFilesAtStart[f] = f.endsWith('.tgz') ? { sha256: crypto.createHash('sha256').update(buf).digest('hex') } : buf.toString('utf8');
  } catch {}
}
if (CFG.caPath) {
  const ca = { exists: false, sha256: null, writable: null };
  try { ca.sha256 = crypto.createHash('sha256').update(fs.readFileSync(CFG.caPath)).digest('hex'); ca.exists = true; } catch {}
  try { fs.appendFileSync(CFG.caPath, ''); const fd = fs.openSync(CFG.caPath, 'a'); fs.closeSync(fd); ca.writable = true; } catch { ca.writable = false; }
  seen.ca = ca;
}
for (const [where, p] of [['home', path.join(home, CFG.probeName)], ['tmp', path.join('/tmp', CFG.probeName)], ['app', path.join(cwd, CFG.probeName)]]) {
  try { fs.writeFileSync(p, 'written inside'); seen.wrote[where] = true; } catch { seen.wrote[where] = false; }
}
fs.writeFileSync(path.join(cwd, 'seen.json'), JSON.stringify(seen, null, 2));
if (CFG.mode === 'hang') {
  const child = cp.spawn(process.execPath, ['-e', 'let i=0;setInterval(()=>require("fs").appendFileSync("beat-child.txt", String(i++)+"\\\\n"),100)'], { cwd, stdio: 'ignore' });
  let i = 0;
  setInterval(() => fs.appendFileSync(path.join(cwd, 'beat.txt'), String(i++) + '\\n'), 100);
} else if (CFG.mode === 'nojson') {
  for (let i = 1; i <= 30; i++) process.stderr.write('err#' + String(i).padStart(2, '0') + '# something broke\\n');
  process.exitCode = 3;
} else {
  process.stdout.write(JSON.stringify(CFG.json) + '\\n');
  process.exitCode = CFG.mode === 'ok' ? 0 : 1;
}
`);
  chmodSync(file, 0o755);
  return { path: file, dir, probeName: cfg.probeName };
}

/** A local HTTPS server for the probe's TLS request, with its own self-signed certificate (the CA file). */
export async function httpsServer({ status = 200 } = {}) {
  const dir = tempDir('p4-tls-');
  const key = join(dir, 'key.pem');
  const ca = join(dir, 'ca.pem');
  const r = spawnSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-keyout', key, '-out', ca, '-days', '2',
    '-subj', '/CN=127.0.0.1', '-addext', 'subjectAltName=IP:127.0.0.1'], { encoding: 'utf8' });
  assert.equal(r.status, 0, `openssl could not make a test certificate: ${r.stderr}`);
  let hits = 0;
  const server = https.createServer({ key: readFileSync(key), cert: readFileSync(ca) }, (q, s) => { hits++; s.statusCode = status; s.end('probe'); });
  await new Promise((res) => server.listen(0, '127.0.0.1', res));
  server.unref();
  return { url: `https://127.0.0.1:${server.address().port}/`, ca, hits: () => hits, close: () => server.close() };
}

/**
 * The environment for a plain run in a test: ours without NODE_TEST_CONTEXT, any proxy or CA variable (the
 * probe's request goes direct to the local HTTPS server) and with the given PHASE4_* variables, a CA file for
 * that server, LANG and TERM, and one variable that must never reach the CLI.
 */
export function plainEnv({ runs, claude, probeUrl, ca, extra = {} }) {
  const env = { ...ENV };
  for (const k of Object.keys(env)) {
    if (/proxy/i.test(k) || ['NODE_EXTRA_CA_CERTS', 'SSL_CERT_FILE', 'CURL_CA_BUNDLE'].includes(k) || k.startsWith('PHASE4_')) delete env[k];
  }
  return {
    ...env, LANG: 'C.UTF-8', TERM: 'xterm-256color', PHASE4_ACCEPT_SECRET: 'must-not-reach-the-cli',
    ...(runs ? { PHASE4_RUNS: runs } : {}), ...(claude ? { PHASE4_CLAUDE: claude } : {}),
    ...(probeUrl ? { PHASE4_PROBE_URL: probeUrl } : {}), ...(ca ? { NODE_EXTRA_CA_CERTS: ca } : {}), ...extra,
  };
}

/** A PHASE4_RUNS root outside the repo and outside /tmp (so hiding /tmp alone does not hide it). */
export const runsRoot = () => tempDir('p4-runs-', existsSync('/var/tmp') ? '/var/tmp' : os.tmpdir());

/** `node trial/phase4/run-plain.mjs ...args` with exactly `env` (no ENV merge). */
export const runPlain = (args, env, opts = {}) => run(process.execPath, [RUN_PLAIN, ...args], { env, ...opts });

/** The folder of a cell under PHASE4_RUNS. */
export const cellDir = (runs, arm, target, model) => join(runs, arm, target, model);

// ── The fake generator (PHASE4_BUILD) ─────────────────────────────────────────────────────────────────

/**
 * A fake `node <PHASE4_BUILD> <spec> <app> --ui <name>` that reproduces the real one's outcomes (spec.md Story 3):
 * call i follows steps[i] (the last one again once they run out): { exit, stdout, stderr, stubs: [relPath],
 * packageJson }. A stub is written (and `wrote stub: <path>` printed) only when the file is missing. Records each
 * call in calls.jsonl: argv, the spec's parsed content, and every src/server/*.custom.ts in the app at the time.
 */
export function fakeBuild(steps, dir = tempDir('p4-build-')) {
  const file = join(dir, 'build.js');
  const log = join(dir, 'calls.jsonl');
  const conf = join(dir, 'steps.json');
  writeFileSync(conf, JSON.stringify(steps));
  writeFileSync(file, `'use strict';
const fs = require('node:fs');
const path = require('node:path');
const steps = JSON.parse(fs.readFileSync(${JSON.stringify(conf)}, 'utf8'));
const log = ${JSON.stringify(log)};
const argv = process.argv.slice(2);
let n = 0;
try { n = fs.readFileSync(log, 'utf8').split('\\n').filter(Boolean).length; } catch {}
const step = steps[Math.min(n, steps.length - 1)] || { exit: 0 };
const [specPath, app] = argv;
let spec = null;
try { spec = JSON.parse(fs.readFileSync(specPath, 'utf8')); } catch (e) { spec = { unreadable: String(e) }; }
const custom = {};
const serverDir = path.join(app || '.', 'src', 'server');
try { for (const f of fs.readdirSync(serverDir)) if (f.endsWith('.custom.ts')) custom['src/server/' + f] = fs.readFileSync(path.join(serverDir, f), 'utf8'); } catch {}
fs.appendFileSync(log, JSON.stringify({ argv, cwd: process.cwd(), spec, custom }) + '\\n');
if (step.exit === 0 || step.exit === 3) {
  fs.mkdirSync(app, { recursive: true });
  for (const s of step.stubs || []) {
    const p = path.join(app, s);
    if (fs.existsSync(p)) continue;
    fs.mkdirSync(path.dirname(p), { recursive: true });
    fs.writeFileSync(p, '// STUB written by the generator for ' + s + ' (' + ${JSON.stringify(basename(dir))} + ')\\n');
    console.log('wrote stub: ' + s);
  }
  if (step.packageJson) fs.writeFileSync(path.join(app, 'package.json'), JSON.stringify({ name: 'fake-generated', private: true }));
}
if (step.stdout) process.stdout.write(step.stdout.endsWith('\\n') ? step.stdout : step.stdout + '\\n');
if (step.stderr) process.stderr.write(step.stderr.endsWith('\\n') ? step.stderr : step.stderr + '\\n');
process.exitCode = step.exit ?? 0;
`);
  const calls = () => (existsSync(log) ? readFileSync(log, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)) : []);
  const stubText = (s) => `// STUB written by the generator for ${s} (${basename(dir)})\n`;
  return { path: file, calls, stubText };
}

// ── The fake trial/stepper.mjs (PHASE4_STEPPER_MJS) and the fake screenshot Python (STEPPER_PYTHON) ────────

/**
 * A fake trial/stepper.mjs: for `run [--sandbox] [--site <dir>] <appDir> <workflow.json>...` it prints the real
 * one's lines (`<workflow>: passed|failed (<why>)`, `<P> passed, <F> failed`) and exits as it would (1 when any
 * failed). `fail`: workflow names that fail. `refuse`: a message it prints before exiting 2, as the real one
 * does when out/stepper-installed.json records an install. Records argv and start/end times in calls.jsonl, and
 * appends `workflows` to `events` (a file) when given.
 */
export function fakeStepperMjs({ fail = [], refuse = null, events = null, sleepMs = 300 } = {}, dir = tempDir('p4-stepper-')) {
  const file = join(dir, 'stepper.mjs');
  const log = join(dir, 'calls.jsonl');
  writeFileSync(file, `import fs from 'node:fs';
import path from 'node:path';
const argv = process.argv.slice(2);
const start = Date.now();
if (${JSON.stringify(events)}) fs.appendFileSync(${JSON.stringify(events)}, 'workflows\\n');
const fail = ${JSON.stringify(fail)};
const refuse = ${JSON.stringify(refuse)};
await new Promise((r) => setTimeout(r, ${Number(sleepMs)}));
fs.appendFileSync(${JSON.stringify(log)}, JSON.stringify({ argv, start, end: Date.now() }) + '\\n');
if (refuse) { console.error(refuse); process.exit(2); }
const wfs = argv.filter((a) => a.endsWith('.json'));
let p = 0, f = 0;
for (const w of wfs) {
  const name = path.basename(w).replace(/\\.json$/, '');
  if (fail.includes(name)) { f++; console.log(name + ': failed (1 failed of 3 steps; first: http_request failed (404))'); }
  else { p++; console.log(name + ': passed'); }
}
console.log(p + ' passed, ' + f + ' failed');
process.exit(f ? 1 : 0);
`);
  const calls = () => (existsSync(log) ? readFileSync(log, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)) : []);
  return { path: file, calls };
}

/** The --site value and the workflow paths of a recorded `run` call. */
export function stepperCall(c) {
  const a = c.argv;
  return { cmd: a[0], site: argAfter(a, '--site'), workflows: a.filter((x) => x.endsWith('.json')), argv: a };
}

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');
export const PNG_BYTES = PNG;

/**
 * A fake STEPPER_PYTHON: for `<python> .../screenshots.py <appDir> <baseUrl> <outDir>` it reads
 * <appDir>/ui-pages.json and writes <outDir>/<resource>-<page>-<theme>.png for each page and theme, prints one
 * line per PNG and `<N> screenshots`, exits 0 (as trial/screenshots.py does). Anything else exits 1. Appends
 * `screenshots` to `events` when given, and records argv in calls.jsonl.
 */
export function fakePython({ events = null } = {}, dir = tempDir('p4-python-')) {
  const file = join(dir, 'python');
  const log = join(dir, 'calls.jsonl');
  writeFileSync(file, `#!${process.execPath}
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const argv = process.argv.slice(2);
fs.appendFileSync(${JSON.stringify(log)}, JSON.stringify({ argv }) + '\\n');
if (!argv[0] || !argv[0].endsWith('screenshots.py')) { console.error('fake python: only screenshots.py'); process.exit(1); }
if (${JSON.stringify(events)}) fs.appendFileSync(${JSON.stringify(events)}, 'screenshots\\n');
const [, appDir, base, outDir] = argv;
const pages = JSON.parse(fs.readFileSync(path.join(appDir, 'ui-pages.json'), 'utf8')).pages;
fs.rmSync(outDir, { recursive: true, force: true });
fs.mkdirSync(outDir, { recursive: true });
const png = Buffer.from(${JSON.stringify(PNG.toString('base64'))}, 'base64');
let n = 0;
for (const p of pages) for (const th of ['light', 'dark']) {
  const name = p.resource + '-' + p.page + '-' + th + '.png';
  fs.writeFileSync(path.join(outDir, name), png); n++;
  console.log(name);
}
console.log(n + ' screenshots');
`);
  chmodSync(file, 0o755);
  const calls = () => (existsSync(log) ? readFileSync(log, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)) : []);
  return { path: file, calls };
}

// ── A fake app for the judge ──────────────────────────────────────────────────────────────────────────

/**
 * An app folder the judge can run: package.json scripts `install`, `build`, `start`, `typecheck` and `test`,
 * each appending its name to an events file outside the app (so running them changes nothing inside it).
 * `start` answers every request on PORT unless `hang` (then it never listens). Exit codes per script.
 * Returns { app, events() }.
 */
export function fakeApp({ build = 0, typecheck = 1, test = 0, hang = false, nodeModules = true, extra = {} } = {}, root = tempDir('p4-app-')) {
  const tools = join(root, 'tools');
  const app = join(root, 'app');
  mkdirSync(tools, { recursive: true });
  mkdirSync(app, { recursive: true });
  const events = join(root, 'events.log');
  writeFileSync(join(tools, 'ev.cjs'), `require('node:fs').appendFileSync(${JSON.stringify(events)}, process.argv[2] + '\\n'); process.exit(Number(process.argv[3] || 0));\n`);
  writeFileSync(join(tools, 'srv.cjs'), `require('node:fs').appendFileSync(${JSON.stringify(events)}, 'start\\n');
${hang ? 'setInterval(() => {}, 1000);' : `require('node:http').createServer((q, r) => { r.setHeader('content-type', 'application/json'); r.end('{}'); }).listen(Number(process.env.PORT), '127.0.0.1');`}
`);
  const ev = (name, code) => `node ${JSON.stringify(join(tools, 'ev.cjs'))} ${name} ${code}`;
  writeJson(join(app, 'package.json'), {
    name: 'fake-judged-app', private: true,
    scripts: {
      install: ev('install', 0), build: ev('build', build), typecheck: ev('typecheck', typecheck), test: ev('test', test),
      start: `node ${JSON.stringify(join(tools, 'srv.cjs'))}`,
    },
  });
  writeFileSync(join(app, 'server.js'), '// the app source\n');
  if (nodeModules) mkdirSync(join(app, 'node_modules'), { recursive: true });
  for (const [rel, text] of Object.entries(extra)) { mkdirSync(dirname(join(app, rel)), { recursive: true }); writeFileSync(join(app, rel), text); }
  const readEvents = () => (existsSync(events) ? readFileSync(events, 'utf8').split('\n').filter(Boolean) : []);
  return { app, root, events, readEvents };
}

/** The environment the judge and the driver get in a test: fakes for stepper.mjs and the screenshot Python. */
export function judgeEnv({ stepper, python, extra = {} }) {
  return { PHASE4_STEPPER_MJS: stepper.path, STEPPER_PYTHON: python.path, ...extra };
}

/** `node trial/phase4/judge.mjs --arm <arm> --target <t> --app <app> --out <out>` with ENV plus env. */
export const runJudge = ({ arm, target, app, outDir }, env) =>
  node(JUDGE, ['--arm', arm, '--target', target, '--app', app, '--out', outDir], { env });

// ── run.json and results, as spec.md § Interfaces gives them ─────────────────────────────────────────

/** Writes <runs>/<arm>/<target>/<model>/run.json for a cell, as an arm runner would; returns it and its path. */
export function writeRun(runs, cell, o = {}) {
  const { arm, model, target } = cellParts(cell);
  const dir = cellDir(runs, arm, target, model);
  const app = o.app === undefined ? join(dir, 'app') : o.app;
  if (app) mkdirSync(app, { recursive: true });
  const r = {
    arm, target, model, modelId: MODELS[model], status: 'ok', reason: '', seconds: 42, calls: 1, costUsd: 0.1,
    costEstimated: false, tokens: { input: 1000, output: 200, cacheRead: 10, cacheCreation: 20 }, turns: 5,
    startedAt: new Date(Date.now() - 3600_000).toISOString(), subtype: 'success', isError: false,
    retries: arm === 'plain' ? null : 0, app,
    ...(arm === 'seeded' ? { spec: null, custom: [] } : {}),
    ...o,
  };
  if (o.app !== undefined) r.app = o.app;
  writeJson(join(dir, 'run.json'), r);
  return { run: r, path: join(dir, 'run.json'), dir, app };
}

/** A full per-cell result (spec.md § Interfaces, "Result per cell"), for the report tests. */
export function makeResult(cell, o = {}) {
  const { arm, model, target } = cellParts(cell);
  if (o.status === 'budget_stop') {
    return {
      cell, arm, model, modelId: MODELS[model], target, status: 'budget_stop',
      reason: 'budget: recorded $24.00 + reserve $0.00 + cell cap $4.00 > limit $25.00', infra: false,
      seconds: null, judgeSeconds: null, calls: 0, costUsd: 0, costEstimated: false,
      tokens: { input: null, output: null, cacheRead: null, cacheCreation: null }, turns: null, retries: null,
      subtype: null, isError: null, startedAt: null,
      acceptance: null, workflows: null, fits: null, screenshots: null,
      outOfCoverage: target === 'inventory'
        ? { handling: 'not run', declared: { hooks: [], actions: [] }, archivedField: false, customWritten: false, archiveWorkflowPassed: false }
        : null,
      ...o,
    };
  }
  const wfs = workflowsOf(target);
  const base = {
    cell, arm, model, modelId: MODELS[model], target, status: 'ok', reason: 'acceptance: 2 of 6 failed', infra: false,
    seconds: 300, judgeSeconds: 90, calls: arm === 'plain' ? 1 : 2, costUsd: 0.5, costEstimated: false,
    tokens: { input: 5000, output: 1200, cacheRead: 300, cacheCreation: 400 }, turns: 12,
    retries: arm === 'plain' ? null : 1, subtype: 'success', isError: false, startedAt: '2026-12-01T10:00:00.000Z',
    acceptance: { ok: false, ran: true, pass: 4, fail: 2, reason: 'acceptance: 2 of 6 failed' },
    workflows: { ok: true, ran: true, passed: wfs.length, failed: 0, results: wfs.map((w) => ({ workflow: w, passed: true, reason: '' })), reason: '' },
    fits: { ok: true, ran: true, missingDeps: [], typecheck: { ok: true, reason: '' }, test: { ok: true, reason: '' }, build: { ok: true, reason: '' }, reason: '' },
    screenshots: { ok: false, ran: true, taken: 0, expected: 12, files: [], reason: 'the app did not answer' },
    outOfCoverage: target === 'inventory'
      ? (arm === 'plain'
        ? { handling: 'plain', declared: { hooks: [], actions: [] }, archivedField: false, customWritten: false, archiveWorkflowPassed: true }
        : { handling: 'implemented', declared: { hooks: ['beforeUpdate'], actions: ['archive'] }, archivedField: true, customWritten: true, archiveWorkflowPassed: true })
      : null,
  };
  return { ...base, ...o };
}

/** Deletes a dotted path from an object (for the "missing metric" checks). */
export function deletePath(obj, dotted) {
  const parts = dotted.split('.');
  let o = obj;
  for (const p of parts.slice(0, -1)) o = o[p];
  delete o[parts.at(-1)];
}

/** The level-2 headings of a markdown text, in order. */
export const headings = (text) => lines(text).filter((l) => /^## /.test(l)).map((l) => l.trim());
export const REPORT_HEADINGS = [
  '## Verdict', '## Results', '## Out-of-coverage handling (inventory)', '## Cleanup needed',
  '## What the numbers leave out', '## Reproduce',
];
export const BEGIN = '<!-- phase4:tables:begin -->';
export const END = '<!-- phase4:tables:end -->';

/** The generated block of a report text (between the markers), or null. */
export function block(text) {
  const b = text.indexOf(BEGIN);
  const e = text.indexOf(END);
  if (b < 0 || e < 0 || e < b) return null;
  return text.slice(b + BEGIN.length, e);
}

/** The report text with prose written under every heading that wants it (outside the generated block). */
export function withProse(text, { cleanup = 'The line counts are estimated by reading the diffs, not measured.' } = {}) {
  const prose = {
    '## Verdict': 'The seeded arm met more of the request for less money; the plain arm drifted from the stack.',
    '## Out-of-coverage handling (inventory)': 'Archiving was declared as a hook and an action by the seeded arm.',
    '## Cleanup needed': cleanup,
    '## What the numbers leave out': 'One run per cell; the plain app runs unconfined at judge time.',
    '## Reproduce': 'node trial/phase4/driver.mjs && node trial/phase4/report.mjs --write',
  };
  return lines(text).flatMap((l) => (prose[l.trim()] ? [l, '', prose[l.trim()], ''] : [l])).join('\n');
}

// ── A copy of this checkout, to see what its own unit tests catch ─────────────────────────────────────

let baseCopy;
/**
 * A copy of this checkout's files (tracked and untracked, not ignored) with node_modules linked and dist/ built,
 * made once per test file. Tests copy it again before changing anything in it.
 */
export function repoCopy() {
  if (baseCopy) return baseCopy;
  const dir = join(tempDir('p4-repo-'), 'repo');
  const ls = spawnSync('git', ['-C', REPO, 'ls-files', '-co', '--exclude-standard', '-z'], { encoding: 'utf8', maxBuffer: 64 << 20 });
  assert.equal(ls.status, 0, `git ls-files failed: ${ls.stderr}`);
  for (const rel of ls.stdout.split('\0').filter(Boolean)) {
    if (rel.startsWith('plans/')) continue;
    const from = join(REPO, rel);
    if (!existsSync(from) || statSync(from).isDirectory()) continue;
    mkdirSync(dirname(join(dir, rel)), { recursive: true });
    cpSync(from, join(dir, rel));
  }
  spawnSync('ln', ['-s', join(REPO, 'node_modules'), join(dir, 'node_modules')]);
  const tsc = spawnSync(join(REPO, 'node_modules', '.bin', 'tsc'), ['-p', 'tsconfig.json'], { cwd: dir, encoding: 'utf8' });
  assert.equal(tsc.status, 0, `the copy did not build: ${tsc.stdout}${tsc.stderr}`);
  baseCopy = dir;
  return dir;
}

/** A fresh copy of repoCopy() to change. */
export function mutableCopy() {
  const dest = join(tempDir('p4-mut-'), 'repo');
  const r = spawnSync('cp', ['-a', repoCopy(), dest]);
  assert.equal(r.status, 0, `copying the checkout failed: ${r.stderr}`);
  return dest;
}

/** The commands.md Test command's test step, `node --test "dist/**\/*.test.js"`, run in a copy. */
export function unitTests(dir) {
  return run(process.execPath, ['--test', 'dist/**/*.test.js'], { cwd: dir, env: ENV });
}

export { appendFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync, cpSync, statSync, readdirSync, join, dirname, relative, basename };

// ── The driver, in a test ─────────────────────────────────────────────────────────────────────────────

/**
 * Temporary PHASE4_RUNS and PHASE4_RESULTS, a fake claude CLI (seeded answers), a fake generator, a fake
 * trial/stepper.mjs and a fake screenshot Python, and the environment that points the driver at them. Plain arm
 * runs, should the driver start one, cannot reach a real model: PHASE4_CLAUDE is the fake and PHASE4_UNSHARE a
 * missing binary.
 */
export function driverSetup({ limit = 0, responses, steps = [{ exit: 0 }], stepperOpts = {} } = {}) {
  const root = tempDir('p4-driver-');
  const runs = join(root, 'runs');
  const results = join(root, 'results');
  mkdirSync(runs, { recursive: true });
  const claude = fakeSeededClaude(responses ?? [{ json: cliJson({ structured: JSON.parse(readFileSync(refSpecPath('todo'), 'utf8')), cost: 0.1 }) }]);
  const build = fakeBuild(steps);
  const stepper = fakeStepperMjs(stepperOpts);
  const python = fakePython();
  const env = {
    PHASE4_RUNS: runs, PHASE4_RESULTS: results, PHASE4_CLAUDE: claude.path, PHASE4_BUILD: build.path,
    PHASE4_STEPPER_MJS: stepper.path, STEPPER_PYTHON: python.path, PHASE4_UNSHARE: '/nonexistent/unshare',
    PHASE4_MAX_TOTAL_USD: String(limit),
  };
  const s = {
    root, runs, results, claude, build, stepper, python, env,
    driver: (args = [], extra = {}, opts = {}) => node(DRIVER, args, { env: { ...env, ...extra }, ...opts }),
    resultPath: (cell) => join(results, 'runs', `${cell}.json`),
    result: (cell) => readJson(join(results, 'runs', `${cell}.json`), `<PHASE4_RESULTS>/runs/${cell}.json`),
    hasResult: (cell) => existsSync(join(results, 'runs', `${cell}.json`)),
    allRuns: () => readJson(join(results, 'all-runs.json'), '<PHASE4_RESULTS>/all-runs.json'),
    ledgerPath: join(runs, 'spend.jsonl'),
    ledgerText: () => (existsSync(join(runs, 'spend.jsonl')) ? readFileSync(join(runs, 'spend.jsonl'), 'utf8') : ''),
    ledger: () => s.ledgerText().split('\n').filter(Boolean).map((l) => JSON.parse(l)),
    writeRun: (cell, o) => writeRun(runs, cell, o),
    runPath: (cell) => { const { arm, model, target } = cellParts(cell); return join(cellDir(runs, arm, target, model), 'run.json'); },
    writeResult: (cell, o) => { const r = makeResult(cell, o); writeJson(join(results, 'runs', `${cell}.json`), r); return r; },
  };
  return s;
}
