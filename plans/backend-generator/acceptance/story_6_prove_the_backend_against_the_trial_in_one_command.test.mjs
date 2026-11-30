// Story 6: Prove the backend against the trial in one command
// Also holds the bar (spec.md § Goal and the bar): it is the same full run, and the tests here that add a
// short-lived target to targets/ must not run while another file runs every target.
// Needs network: every target is generated, and generation runs `npm install`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { FIXTURES, LONG, REPO, run } from './helpers.mjs';

const OUT = join(REPO, 'out', 'accept-backend');
const WIRED = ['todo', 'books', 'contacts', 'inventory', 'blog'];
const out = (r) => r.stdout + r.stderr;
const lines = (r) => r.stdout.split('\n').map((l) => l.trim()).filter(Boolean);
const targetLine = (r, name) => lines(r).find((l) => new RegExp(`^${name}: \\d+ passed, \\d+ failed$`).test(l));

/** Adds targets/<name>/target.json for the length of fn, then removes it and its output. */
async function withTarget(name, target, fn) {
  const dir = join(REPO, 'targets', name);
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'target.json'), JSON.stringify(target));
  try { return await fn(); } finally {
    rmSync(dir, { recursive: true, force: true });
    for (const d of existsSync(OUT) ? readdirSync(OUT) : []) if (d.includes(name)) rmSync(join(OUT, d), { recursive: true, force: true });
  }
}

let full;
const fullRun = () => (full ??= run('npm', ['run', 'accept:backend']));

// The bar: `npm run accept:backend` generates all five example specs (`examples/http/*.spec.json`) with the
// new generator, every generated app passes strict `tsc`, and it runs `trial/acceptance/*.test.mjs` against
// each app. It prints `27 passed, 0 failed` and exits 0.
test('the bar: npm run accept:backend prints 27 passed, 0 failed and exits 0', LONG, async () => {
  const r = await fullRun();
  assert.equal(r.status, 0, `npm run accept:backend should exit 0:\n${out(r)}`);
  assert.equal(lines(r).at(-1), '27 passed, 0 failed', `the last line should be the total; got:\n${r.stdout}`);
});

// - [ ] `npm run accept:backend` builds the repo, generates every target that has a `target.json` with the new
//       generator into a fresh folder under `out/accept-backend/`, and runs that target's acceptance file
//       against it.
test('npm run accept:backend generates every wired target under out/accept-backend/ and runs its acceptance file', LONG, async () => {
  const r = await fullRun();
  assert.equal(r.status, 0, out(r));
  assert.ok(existsSync(OUT), 'out/accept-backend/ should exist');
  const apps = [];
  const walk = (d, depth) => {
    if (depth > 3) return;
    for (const n of readdirSync(d, { withFileTypes: true })) {
      if (!n.isDirectory() || n.name === 'node_modules') continue;
      const full = join(d, n.name);
      if (existsSync(join(full, 'drizzle.config.ts')) && existsSync(join(full, 'package.json'))) apps.push(relative(OUT, full));
      else walk(full, depth + 1);
    }
  };
  walk(OUT, 0);
  for (const t of WIRED) {
    assert.ok(apps.some((a) => a.split('/').some((part) => part.includes(t))), `a generated house-stack app for ${t} should be under out/accept-backend/; found: ${apps.join(', ')}`);
    assert.ok(targetLine(r, t), `the run should report the ${t} target`);
  }
});

// - [ ] It prints one line per target (`<target>: <pass> passed, <fail> failed`) and a final total line
//       `<P> passed, <F> failed`; on the current five targets the total is `27 passed, 0 failed`.
test('it prints one line per target and a final total line; the five targets total 27 passed, 0 failed', LONG, async () => {
  const r = await fullRun();
  let sum = 0;
  for (const t of WIRED) {
    const l = targetLine(r, t);
    assert.ok(l, `a line "${t}: <pass> passed, <fail> failed" should be printed; got:\n${r.stdout}`);
    const [, pass, fail] = l.match(/: (\d+) passed, (\d+) failed$/);
    assert.equal(Number(fail), 0, l);
    sum += Number(pass);
  }
  assert.equal(sum, 27, 'the per-target passes add up to the total');
  assert.equal(lines(r).at(-1), '27 passed, 0 failed');
});

// - [ ] It exits non-zero when any generation fails (the CLI's output is printed) or any test fails.
test('it exits non-zero and prints the CLI output when a generation fails', LONG, async () => {
  const name = `zz-acceptance-badgen-${process.pid}`;
  const target = { spec: relative(REPO, join(FIXTURES, 'invalid.spec.json')), acceptance: 'trial/acceptance/01-todos.test.mjs' };
  const r = await withTarget(name, target, () => run(process.execPath, ['trial/accept-backend.mjs', name]));
  assert.notEqual(r.status, 0, `a failed generation should make the run exit non-zero:\n${out(r)}`);
  assert.ok(out(r).includes('- Thing: operations must include "create".'), `the CLI's output should be printed; got:\n${out(r)}`);
});

test('it exits non-zero when a test fails', LONG, async () => {
  const name = `zz-acceptance-badtest-${process.pid}`;
  const target = { spec: 'examples/http/todos.spec.json', acceptance: relative(REPO, join(FIXTURES, 'always-fails.check.mjs')) };
  const r = await withTarget(name, target, () => run(process.execPath, ['trial/accept-backend.mjs', name]));
  assert.notEqual(r.status, 0, `a failing test should make the run exit non-zero:\n${out(r)}`);
  assert.ok(lines(r).includes(`${name}: 0 passed, 1 failed`), `the target line should count the failure; got:\n${r.stdout}`);
  assert.equal(lines(r).at(-1), '0 passed, 1 failed');
});

// - [ ] `node trial/accept-backend.mjs <target> ...` runs only the named targets.
test('node trial/accept-backend.mjs <target> ... runs only the named targets', LONG, async () => {
  const r = await run(process.execPath, ['trial/accept-backend.mjs', 'todo', 'books']);
  assert.equal(r.status, 0, out(r));
  assert.match(targetLine(r, 'todo') ?? '', /^todo: 6 passed, 0 failed$/);
  assert.match(targetLine(r, 'books') ?? '', /^books: 6 passed, 0 failed$/);
  for (const t of ['contacts', 'inventory', 'blog']) assert.equal(targetLine(r, t), undefined, `${t} should not run`);
  assert.equal(lines(r).at(-1), '12 passed, 0 failed');
});
