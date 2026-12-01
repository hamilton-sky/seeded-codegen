// Story 3: Check the API from a stepper workflow
// Needs network (the CLI runs `npm install`), /home/claude/.stepper-venv and the stepper checkout at
// /home/claude/playwright-stepper-framework. The http domain is exercised through the stepper's own CLI in a
// sandbox copy of the checkout; `trial/stepper.mjs` is called as the spec names it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import {
  ENV, LONG, PYTHON, REPO, STEPPER_REAL, TODOS_SPEC, assertAllActed, gitStatus, installHttpDomain, lastLine,
  lines, out, run, runWorkflow, startApp, stepAt, stepperSandbox, stepsText, tempDir, uiApp, withStepperLock, writeJson,
} from './helpers.mjs';

const EXT = join(REPO, 'stepper-ext');
const STEPPER_MJS = join(REPO, 'trial', 'stepper.mjs');
const todoApp = () => uiApp(TODOS_SPEC, 'todo');

/** A sandbox with the http domain installed, and a fresh todo app. */
async function httpSetup() {
  const sandbox = stepperSandbox();
  installHttpDomain(sandbox);
  const { dir } = await todoApp();
  const app = await startApp(dir);
  return { sandbox, app, env: { STEPPER_HTTP_BASE_URL: app.base } };
}

const wf = (steps, name = 'http_check') => ({ file: name, name, domain: 'http', steps });

// - [ ] `stepper-ext/` holds the domain laid out as in the stepper (`stepper/sites/http/`: register, session,
//       preflight, config, actions) plus its unit tests (`stepper/tests/unit/test_http_domain.py`), standard
//       library only.
test('stepper-ext holds stepper/sites/http/ (register, session, config, ...) and stepper/tests/unit/test_http_domain.py', () => {
  for (const f of ['stepper/sites/http/register.py', 'stepper/sites/http/config.py', 'stepper/tests/unit/test_http_domain.py']) {
    assert.ok(existsSync(join(EXT, f)), `stepper-ext/${f} should exist`);
  }
  const files = readdirSync(join(EXT, 'stepper', 'sites', 'http'), { recursive: true }).map(String);
  assert.ok(files.some((f) => /session/.test(f)), `stepper-ext/stepper/sites/http/ should hold the session; got ${files.join(', ')}`);
});

test('the http domain and its tests use the standard library only', async () => {
  assert.ok(existsSync(join(EXT, 'stepper', 'sites', 'http')), 'stepper-ext/stepper/sites/http/ should exist');
  const script = `
import ast, pathlib, sys
bad = []
for p in pathlib.Path(sys.argv[1]).rglob('*.py'):
    for node in ast.walk(ast.parse(p.read_text())):
        names = []
        if isinstance(node, ast.Import):
            names = [a.name for a in node.names]
        elif isinstance(node, ast.ImportFrom) and node.level == 0 and node.module:
            names = [node.module]
        for n in names:
            top = n.split('.')[0]
            if top not in sys.stdlib_module_names and top not in ('stepper', 'poms', '__future__', 'pytest'):
                bad.append(f'{p}: {n}')
print('\\n'.join(bad))
`;
  const r = await run(PYTHON, ['-c', script, EXT]);
  assert.equal(r.status, 0, out(r));
  assert.equal(r.stdout.trim(), '', `stepper-ext should import only the standard library (and the stepper):\n${r.stdout}`);
});

test('the http domain\'s unit tests pass inside the stepper', LONG, async () => {
  const sandbox = stepperSandbox();
  installHttpDomain(sandbox);
  const r = await run(PYTHON, ['-m', 'pytest', '-q', 'stepper/tests/unit/test_http_domain.py'], { cwd: sandbox, env: { ...ENV, PYTHONDONTWRITEBYTECODE: '1' } });
  assert.equal(r.status, 0, `test_http_domain.py should pass:\n${out(r).slice(-3000)}`);
});

// - [ ] `node trial/stepper.mjs check stepper-ext` copies `STEPPER_DIR` to a sandbox, installs the domain and
//       its tests there, runs the stepper's unit suite before and after, and prints `stepper check: ok` when
//       the install adds no failing test (the suite's existing failures on this host are not counted).
test('node trial/stepper.mjs check stepper-ext prints "stepper check: ok" and leaves STEPPER_DIR untouched', LONG, () => withStepperLock(async () => {
  const before = gitStatus(STEPPER_REAL);
  const r = await run(process.execPath, [STEPPER_MJS, 'check', 'stepper-ext']);
  assert.equal(r.status, 0, `check should exit 0:\n${out(r).slice(-3000)}`);
  assert.ok(lines(r.stdout).includes('stepper check: ok'), `check should print "stepper check: ok"; got:\n${r.stdout.slice(-3000)}`);
  assert.equal(gitStatus(STEPPER_REAL), before, 'check should not change the stepper checkout');
}));

// - [ ] `node trial/stepper.mjs run --sandbox <appDir> <workflow.json>...` starts the app fresh for each
//       workflow, runs it with `--heal 0`, and prints `<workflow>: passed` per workflow and
//       `<P> passed, <F> failed` last; it exits 1 when any step is `failed`, `healed` or `skipped`.
const createAndCount = (name) => wf([
  { action: 'http_request', description: 'create a todo', extra: { method: 'POST', path: '/todos', json: { title: 'fresh' } } },
  { action: 'http_assert_status', description: 'created', extra: { expected: 201 } },
  { action: 'http_request', description: 'list', extra: { method: 'GET', path: '/todos' } },
  { action: 'http_assert_json', description: 'only this workflow\'s todo', extra: { path: '', length: 1 } },
], name);

test('run --sandbox starts the app fresh per workflow and prints "<workflow>: passed" and "<P> passed, <F> failed"', LONG, () => withStepperLock(async () => {
  const { dir } = await todoApp();
  const d = tempDir();
  const a = join(d, 'fresh_a.json');
  const b = join(d, 'fresh_b.json');
  writeJson(a, createAndCount('fresh_a'));
  writeJson(b, createAndCount('fresh_b'));
  const r = await run(process.execPath, [STEPPER_MJS, 'run', '--sandbox', dir, a, b]);
  assert.equal(r.status, 0, `run should exit 0 when every workflow passes:\n${out(r).slice(-3000)}`);
  for (const name of ['fresh_a', 'fresh_b']) {
    assert.ok(lines(r.stdout).some((l) => l.includes(name) && l.endsWith(': passed')), `run should print "<${name}>: passed"; got:\n${r.stdout}`);
  }
  assert.equal(lastLine(r.stdout), '2 passed, 0 failed');
}));

test('run --sandbox exits 1 when a step failed or was skipped, and counts those workflows as failed', LONG, () => withStepperLock(async () => {
  const { dir } = await todoApp();
  const d = tempDir();
  const good = join(d, 'good_one.json');
  const failing = join(d, 'failing_one.json');
  const skipping = join(d, 'skipping_one.json');
  writeJson(good, createAndCount('good_one'));
  writeJson(failing, wf([
    { action: 'http_request', description: 'list', extra: { method: 'GET', path: '/todos' } },
    { action: 'http_assert_status', description: 'wrong on purpose', extra: { expected: 418 } },
  ], 'failing_one'));
  writeJson(skipping, wf([
    { action: 'http_request', description: 'list', extra: { method: 'GET', path: '/todos' } },
    { action: 'http_assert_status', description: 'skipped by when', when: { context_greater_than: { key: 'nothing_here', value: 10 } }, extra: { expected: 200 } },
  ], 'skipping_one'));
  const r = await run(process.execPath, [STEPPER_MJS, 'run', '--sandbox', dir, good, failing, skipping]);
  assert.equal(r.status, 1, `run should exit 1:\n${out(r).slice(-3000)}`);
  assert.ok(lines(r.stdout).some((l) => l.includes('good_one') && l.endsWith(': passed')), r.stdout);
  for (const name of ['failing_one', 'skipping_one']) {
    assert.ok(lines(r.stdout).some((l) => l.includes(name) && /: failed/.test(l)), `run should print "<${name}>: failed (...)"; got:\n${r.stdout}`);
  }
  assert.equal(lastLine(r.stdout), '1 passed, 2 failed');
}));

// - [ ] `http_request` with no base URL configured, a relative path that does not start with `/`, or a body
//       that is not JSON fails the step with a message naming the action; a 4xx answer is not a failure of
//       `http_request` (the assertions judge it).
test('http_request, http_assert_status, http_assert_json and http_store check the API from a workflow', LONG, async () => {
  const { sandbox, app, env } = await httpSetup();
  try {
    const res = await runWorkflow(sandbox, wf([
      { action: 'http_request', description: 'create', extra: { method: 'POST', path: '/todos', json: { title: 'Write tests' }, store_as: 'created' } },
      { action: 'http_assert_status', description: 'created', extra: { expected: 201 } },
      { action: 'http_assert_json', description: 'title', extra: { path: 'title', equals: 'Write tests' } },
      { action: 'http_assert_json', description: 'has an id', extra: { path: 'id', exists: true } },
      { action: 'http_store', description: 'keep the id', extra: { path: 'id', store_as: 'todo_id' } },
      { action: 'http_request', description: 'get it', extra: { method: 'GET', path: '/todos/{{todo_id}}' } },
      { action: 'http_assert_status', description: 'found', extra: { expected: 200 } },
      { action: 'http_assert_json', description: 'contains', extra: { path: 'title', contains: 'tests' } },
      { action: 'http_request', description: 'list', extra: { method: 'GET', path: '/todos' } },
      { action: 'http_assert_json', description: 'one row', extra: { path: '', length: 1 } },
      { action: 'http_assert_json', description: 'first title', extra: { path: '0.title', equals: 'Write tests' } },
    ]), env);
    assertAllActed(res, 'the http workflow');
    const list = await app.call('GET', '/todos');
    assert.equal(list.body.length, 1);
  } finally { app.stop(); }
});

test('an http assertion that does not hold fails its step', LONG, async () => {
  const { sandbox, app, env } = await httpSetup();
  try {
    const res = await runWorkflow(sandbox, wf([
      { action: 'http_request', description: 'list', extra: { method: 'GET', path: '/todos' } },
      { action: 'http_assert_json', description: 'wrong length', extra: { path: '', length: 3 } },
    ]), env);
    assert.equal(stepAt(res, 0).status, 'passed', stepsText(res));
    assert.equal(stepAt(res, 1).status, 'failed', stepsText(res));
    assert.equal(res.status, 1);
  } finally { app.stop(); }
});

test('http_request with no base URL configured fails the step with a message naming http_request', LONG, async () => {
  const sandbox = stepperSandbox();
  installHttpDomain(sandbox);
  const res = await runWorkflow(sandbox, wf([
    { action: 'http_request', description: 'list', extra: { method: 'GET', path: '/todos' } },
  ]), { STEPPER_HTTP_BASE_URL: undefined });
  const step = stepAt(res, 0);
  assert.equal(step.status, 'failed', stepsText(res));
  assert.match(step.error ?? '', /http_request/, stepsText(res));
});

test('http_request with a path that does not start with "/" fails the step with a message naming http_request', LONG, async () => {
  const { sandbox, app, env } = await httpSetup();
  try {
    const res = await runWorkflow(sandbox, wf([
      { action: 'http_request', description: 'relative', extra: { method: 'GET', path: 'todos' } },
    ]), env);
    const step = stepAt(res, 0);
    assert.equal(step.status, 'failed', stepsText(res));
    assert.match(step.error ?? '', /http_request/, stepsText(res));
  } finally { app.stop(); }
});

test('a 4xx answer is not a failure of http_request; the assertions judge it', LONG, async () => {
  const { sandbox, app, env } = await httpSetup();
  try {
    const res = await runWorkflow(sandbox, wf([
      { action: 'http_request', description: 'missing', extra: { method: 'GET', path: '/todos/no-such-id' } },
      { action: 'http_assert_status', description: 'not found', extra: { expected: 404 } },
      { action: 'http_assert_json', description: 'error message', extra: { path: 'error', exists: true } },
      { action: 'http_request', description: 'blank', extra: { method: 'POST', path: '/todos', json: { title: '' } } },
      { action: 'http_assert_status', description: 'bad request', extra: { expected: 400 } },
    ]), env);
    assertAllActed(res, 'a workflow checking 4xx answers');
  } finally { app.stop(); }
});
