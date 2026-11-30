// Shared helpers for the backend-generator acceptance tests. Not a test file itself.
// They call the feature only from outside: the CLI `node dist/backend/build.js`, `npm start` in a
// generated app, the app's npm scripts, and `npm run accept:backend` / `node trial/accept-backend.mjs`.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

export const ACCEPTANCE = dirname(fileURLToPath(import.meta.url));
export const REPO = join(ACCEPTANCE, '..', '..', '..');
export const FIXTURES = join(ACCEPTANCE, 'fixtures');
export const CLI = join(REPO, 'dist', 'backend', 'build.js');
export const KITCHEN_SPEC = join(FIXTURES, 'kitchen.spec.json');
export const BLOG_SPEC = join(REPO, 'examples', 'http', 'blog.spec.json');
export const LONG = { timeout: 30 * 60 * 1000 };

const tempDirs = [];
const apps = new Set();

/** A fresh empty folder outside the repo, removed when the process exits. */
export function tempDir(prefix = 'bg-accept-') {
  const d = mkdtempSync(join(os.tmpdir(), prefix));
  tempDirs.push(d);
  return d;
}

process.on('exit', () => {
  for (const a of apps) a.stop();
  for (const d of tempDirs) { try { rmSync(d, { recursive: true, force: true }); } catch {} }
});

/** Runs a command; resolves with { status, stdout, stderr }. Never rejects. */
export function run(cmd, args, opts = {}) {
  return new Promise((res) => {
    const p = spawn(cmd, args, { cwd: opts.cwd ?? REPO, env: opts.env ?? process.env, stdio: ['ignore', 'pipe', 'pipe'] });
    let stdout = '', stderr = '';
    p.stdout.on('data', (d) => (stdout += d));
    p.stderr.on('data', (d) => (stderr += d));
    p.on('error', (e) => res({ status: -1, stdout, stderr: stderr + String(e) }));
    p.on('close', (code) => res({ status: code, stdout, stderr }));
  });
}

/** `node dist/backend/build.js ...args` from the top of the repo. */
export function runCli(args, opts = {}) {
  return run(process.execPath, [CLI, ...args], opts);
}

/** Generates `specPath` into a fresh folder (or `outDir`) and asserts the CLI succeeded. */
export async function generate(specPath, outDir) {
  const dir = outDir ?? join(tempDir(), 'app');
  const r = await runCli([specPath, dir]);
  assert.equal(r.status, 0, `the generator CLI should exit 0 for ${relative(REPO, specPath)}; got ${r.status}\nstdout:\n${r.stdout}\nstderr:\n${r.stderr}`);
  return { dir, ...r };
}

/** One generation per spec per test file (each test file is its own process). */
const generated = new Map();
export function generatedApp(specPath = KITCHEN_SPEC) {
  if (!generated.has(specPath)) generated.set(specPath, generate(specPath));
  return generated.get(specPath);
}

export const freePort = () => new Promise((res) => {
  const s = net.createServer();
  s.listen(0, () => { const p = s.address().port; s.close(() => res(p)); });
});

export const portIsFree = (port) => new Promise((res) => {
  const s = net.createServer();
  s.once('error', () => res(false));
  s.listen(port, '127.0.0.1', () => s.close(() => res(true)));
});

/**
 * Starts a generated app with `npm start` and waits until it answers HTTP.
 * env: extra environment; set `PORT: undefined` to leave PORT unset (then `port` must be given).
 */
export async function startApp(dir, { env = {}, port } = {}) {
  const usePort = port ?? (env.PORT !== undefined ? Number(env.PORT) : await freePort());
  const fullEnv = { ...process.env, PORT: String(usePort), ...env };
  for (const k of Object.keys(fullEnv)) if (fullEnv[k] === undefined) delete fullEnv[k];
  const proc = spawn('npm', ['start', '--silent'], { cwd: dir, env: fullEnv, stdio: ['ignore', 'pipe', 'pipe'], detached: true });
  let log = '';
  proc.stdout.on('data', (d) => (log += d));
  proc.stderr.on('data', (d) => (log += d));
  const base = `http://127.0.0.1:${usePort}`;
  const stop = () => { try { process.kill(-proc.pid, 'SIGKILL'); } catch {} apps.delete(app); };
  const app = { base, stop, log: () => log, proc };
  apps.add(app);
  const deadline = Date.now() + 90000;
  for (;;) {
    if (proc.exitCode !== null) { stop(); assert.fail('the generated app exited early:\n' + log); }
    if (Date.now() > deadline) { stop(); assert.fail('the generated app did not answer within 90 s:\n' + log); }
    try { await fetch(base + '/'); break; } catch { await new Promise((r) => setTimeout(r, 200)); }
  }
  /** JSON call: body is JSON-encoded with content-type application/json when given. */
  app.call = async (method, path, body) => {
    const r = await fetch(base + path, {
      method,
      headers: body !== undefined ? { 'content-type': 'application/json' } : {},
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    return parse(r);
  };
  /** Raw call: body text and headers as given. */
  app.raw = async (method, path, { body, headers = {} } = {}) => parse(await fetch(base + path, { method, headers, body }));
  return app;
}

async function parse(r) {
  const text = await r.text();
  let json;
  try { json = text ? JSON.parse(text) : undefined; } catch { json = undefined; }
  return { status: r.status, body: json, text, contentType: r.headers.get('content-type') ?? '' };
}

/** Generates the spec once per file and starts one shared app from it. */
const shared = new Map();
export function sharedApp(specPath = KITCHEN_SPEC) {
  if (!shared.has(specPath)) shared.set(specPath, generatedApp(specPath).then((g) => startApp(g.dir)));
  return shared.get(specPath);
}

/** Starts a fresh app (fresh in-memory database) from the once-generated spec. */
export async function freshApp(specPath = KITCHEN_SPEC, opts) {
  const g = await generatedApp(specPath);
  return startApp(g.dir, opts);
}

/** Asserts an error answer: the status and a JSON body {"error": "<non-empty string>"}. */
export function assertError(r, status, what = '') {
  assert.equal(r.status, status, `${what} should answer ${status}; got ${r.status} ${r.text}`);
  assert.ok(r.body && typeof r.body === 'object' && !Array.isArray(r.body), `${what} should answer a JSON object; got ${JSON.stringify(r.text)}`);
  assert.equal(typeof r.body.error, 'string', `${what} should answer {"error": "<message>"}; got ${r.text}`);
  assert.ok(r.body.error.length > 0, `${what}: the error message should not be empty`);
}

let counter = 0;
/** A value unique within this run, for unique fields and test isolation. */
export const uniq = (prefix = 'v') => `${prefix}-${process.pid}-${Date.now().toString(36)}-${++counter}`;

/** Test-data builders for the kitchen spec. */
export async function makeTeam(app, extra = {}) {
  const r = await app.call('POST', '/teams', { name: uniq('team'), code: uniq('code'), ...extra });
  assert.equal(r.status, 201, `creating a team should answer 201; got ${r.status} ${r.text}`);
  return r.body;
}
export function playerBody(teamId, extra = {}) {
  return { name: uniq('player'), email: `${uniq('p')}@example.com`, age: 30, teamId, ...extra };
}
export async function makePlayer(app, teamId, extra = {}) {
  const r = await app.call('POST', '/players', playerBody(teamId, extra));
  assert.equal(r.status, 201, `creating a player should answer 201; got ${r.status} ${r.text}`);
  return r.body;
}

/** Every file under dir, as paths relative to dir, skipping the named top-level folders. */
export function listFiles(dir, skip = []) {
  const out = [];
  const walk = (d) => {
    for (const name of readdirSync(d)) {
      const full = join(d, name);
      const rel = relative(dir, full);
      if (skip.some((s) => rel === s || rel.startsWith(s + '/'))) continue;
      if (statSync(full).isDirectory()) walk(full); else out.push(rel);
    }
  };
  if (existsSync(dir)) walk(dir);
  return out.sort();
}

/** The migration SQL files under <app>/drizzle/, and their concatenated text. */
export function migrations(appDir) {
  const d = join(appDir, 'drizzle');
  const files = existsSync(d) ? readdirSync(d).filter((f) => f.endsWith('.sql')).sort() : [];
  return { files, sql: files.map((f) => readFileSync(join(d, f), 'utf8')).join('\n') };
}

export const readJson = (p) => JSON.parse(readFileSync(p, 'utf8'));
