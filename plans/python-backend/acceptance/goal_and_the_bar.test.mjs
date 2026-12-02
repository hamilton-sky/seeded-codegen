// Goal and the bar (spec.md § Goal and the bar).
// The three accept runs below are the bar itself, run in this checkout as the bar words them (they write under its
// out/*-python/ folders). The npm script check runs in a copy (helpers.mjs repoCopy), since `npm run` rebuilds dist/.
// Needs the network (pip install, npm install), Python 3.13, the stepper checkout and the browser.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import {
  LONG, REPO, TARGET_COUNTS, baselineDist, changedSinceStart, dist, isPythonApp, lastLine, listFiles, mutableCopy,
  nonEmptyLines, out, readJson, run, tail, targetLine, withStepperLock,
} from './helpers.mjs';

// - `node trial/accept-backend.mjs --backend python` prints `66 passed, 0 failed` (all 8 targets: todo, books,
//   contacts, inventory, blog, booking, orders, projects), with no change to `trial/acceptance/`.
test('the bar: node trial/accept-backend.mjs --backend python prints 66 passed, 0 failed, with no change to trial/acceptance/', LONG, async () => {
  const r = await run(process.execPath, ['trial/accept-backend.mjs', '--backend', 'python']);
  for (const t of Object.keys(TARGET_COUNTS)) assert.ok(targetLine(r.stdout, t), `${t} should be run; got:\n${tail(out(r))}`);
  assert.equal(lastLine(r.stdout), '66 passed, 0 failed', `the last line; got:\n${tail(out(r))}`);
  assert.equal(r.status, 0);
  for (const t of Object.keys(TARGET_COUNTS)) assert.ok(isPythonApp(join(REPO, 'out', 'accept-backend-python', t, 'app')), `${t} should have been built as a Python app`);
  assert.deepEqual(changedSinceStart('trial/acceptance'), [], 'trial/acceptance/ should be unchanged');
});

// - `node trial/accept-ui.mjs --backend python` prints a last line starting
//   `accept:ui: 9 workflows passed, 0 failed`, with no change to `targets/*/workflows/` or to any UI file the
//   generator renders.
test('the bar: node trial/accept-ui.mjs --backend python ends "accept:ui: 9 workflows passed, 0 failed", with no change to the workflows or the rendered UI', LONG, async () => {
  const r = await withStepperLock(() => run(process.execPath, ['trial/accept-ui.mjs', '--backend', 'python']));
  assert.ok(lastLine(r.stdout).startsWith('accept:ui: 9 workflows passed, 0 failed'), `the last line; got:\n${tail(out(r))}`);
  assert.equal(r.status, 0);
  const targets = readdirSync(join(REPO, 'targets')).filter((t) => existsSync(join(REPO, 'targets', t, 'workflows')) && existsSync(join(REPO, 'targets', t, 'target.json')));
  for (const t of targets) assert.ok(isPythonApp(join(REPO, 'out', 'accept-ui-python', t, 'app')), `${t} should have been built as a Python --ui app`);
  assert.deepEqual(changedSinceStart(...targets.map((t) => `targets/${t}/workflows`)), [], 'targets/*/workflows/ should be unchanged');
  // Every UI file the generator renders, for every target, is what the start commit rendered.
  const { buildApiModel } = dist('http/generate.js');
  const { renderWeb } = dist('web/render.js');
  const before = baselineDist('web/render.js').renderWeb;
  const beforeModel = baselineDist('http/generate.js').buildApiModel;
  for (const t of targets) {
    const target = readJson(join(REPO, 'targets', t, 'target.json'));
    const specPath = existsSync(join(REPO, 'targets', t, 'spec.json')) ? join(REPO, 'targets', t, 'spec.json') : join(REPO, target.spec);
    const spec = readJson(specPath);
    // With the spec's own `ui` (kit, theme, motion), as build passes it.
    const now = renderWeb(buildApiModel(spec), t, spec.checks, spec.ui);
    const then = before(beforeModel(spec), t, spec.checks, spec.ui);
    assert.deepEqual([...now.keys()].sort(), [...then.keys()].sort(), `${t}: renderWeb should render the same files as at the start commit`);
    for (const [p, text] of then) assert.equal(now.get(p), text, `${t}: ${p} should render as at the start commit`);
  }
});

// - `node trial/accept-regen.mjs --backend python` prints a last line starting `accept:regen: ok` (a spec change
//   after an edit to a `*_custom.py` file regenerates the Python app without losing the edit).
test('the bar: node trial/accept-regen.mjs --backend python ends "accept:regen: ok", regenerating a Python app', LONG, async () => {
  const r = await run(process.execPath, ['trial/accept-regen.mjs', '--backend', 'python']);
  assert.ok(lastLine(r.stdout).startsWith('accept:regen: ok'), `the last line; got:\n${tail(out(r))}`);
  assert.equal(r.status, 0);
  const o = join(REPO, 'out', 'accept-regen-python');
  const customs = listFiles(o, ['.venv', 'node_modules']).filter((p) => /(^|\/)server\/[a-z0-9_]+_custom\.py$/.test(p));
  assert.ok(customs.length >= 1, 'out/accept-regen-python/ should hold the regenerated Python app with its *_custom.py');
});

// - `.github/workflows/ci.yml` runs the three Python modes, and CI is green on the pull request.
test('the bar: .github/workflows/ci.yml runs the three Python modes', () => {
  const ci = readFileSync(join(REPO, '.github', 'workflows', 'ci.yml'), 'utf8');
  for (const mode of ['backend', 'ui', 'regen']) {
    const direct = ci.includes(`accept:${mode}:python`) || new RegExp(`accept-${mode}\\.mjs[^\\n]*--backend[ =]python`).test(ci);
    // A matrix leg: the job that runs accept:<mode> takes --backend from a matrix that lists python.
    const jobs = ci.split(/\n(?=  [a-z][\w-]*:\s*\n)/);
    const job = jobs.find((j) => new RegExp(`accept:${mode}\\b|accept-${mode}\\.mjs`).test(j));
    const matrix = !!job && /matrix:[\s\S]*python/.test(job) && /--backend|accept:[a-z]+:\$\{\{|:\$\{\{\s*matrix/.test(job);
    assert.ok(direct || matrix, `ci.yml should run accept:${mode} with --backend python (a job or a matrix leg)`);
  }
});

// Scope / Interfaces: npm scripts `accept:backend:python`, `accept:ui:python`, `accept:regen:python`.
test('npm scripts accept:backend:python, accept:ui:python and accept:regen:python exist; accept:backend:python runs the Python mode', LONG, async () => {
  const scripts = readJson(join(REPO, 'package.json')).scripts ?? {};
  for (const s of ['accept:backend:python', 'accept:ui:python', 'accept:regen:python']) assert.equal(typeof scripts[s], 'string', `package.json should have the script ${s}`);
  const root = mutableCopy();
  const r = await run('npm', ['run', '--silent', 'accept:backend:python', '--', 'todo'], { cwd: root });
  assert.deepEqual([targetLine(r.stdout, 'todo')?.pass, targetLine(r.stdout, 'todo')?.fail], [6, 0], tail(out(r)));
  assert.equal(nonEmptyLines(r.stdout).at(-1), '6 passed, 0 failed');
  assert.ok(isPythonApp(join(root, 'out', 'accept-backend-python', 'todo', 'app')), 'npm run accept:backend:python should build the Python app');
});
