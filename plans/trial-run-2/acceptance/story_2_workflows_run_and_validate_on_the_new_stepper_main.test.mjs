// Story 2: Workflows run and validate on the new stepper main.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
  ACCEPT_UI, ENV, MIN, MIN_STEPPER, REPO, STEPPER_DIR, STEPPER_PYTHON, checkoutState, esc, exclusive, existsSync,
  fakeApp, fakePythonPrinting, join, lines, misspelledTodoWorkflow, node, oldLayoutCheckout, out, pathState,
  readFileSync, readJson, readdirSync, renderSite, stepperMjs, tail, tempDir, treeState, wiredTargets, workflowFiles,
  writeWorkflow,
} from './helpers.mjs';

const git = (...args) => spawnSync('git', ['-C', STEPPER_DIR, ...args], { encoding: 'utf8' });
const TODO_SPEC = join(REPO, 'examples', 'http', 'todos.spec.json');
const INVENTORY_SPEC = join(REPO, 'targets', 'inventory', 'spec.json');
const SANDBOX = join(REPO, 'out', 'stepper-sandbox');
const MANIFEST = join(REPO, 'out', 'stepper-installed.json');

/** The refusal spec.md asks for on a pre-491814f checkout: exit 2, a message to update to main 491814f or later. */
function assertOldLayoutRefusal(r, what) {
  assert.equal(r.status, 2, `${what} should refuse a checkout without stepper/domains/http/register.py with exit 2:\n${tail(r)}`);
  assert.match(out(r), new RegExp(MIN_STEPPER), `${what}'s message should say to update the checkout to main ${MIN_STEPPER} or later`);
}

// - [ ] The checkout at `STEPPER_DIR` (default `/home/claude/playwright-stepper-framework`) is on
//       playwright-stepper-framework main, 491814f or later.
test(`the stepper checkout is on main, ${MIN_STEPPER} or later`, () => {
  const ancestor = git('merge-base', '--is-ancestor', MIN_STEPPER, 'HEAD');
  assert.equal(ancestor.status, 0, `${STEPPER_DIR} HEAD (${git('rev-parse', '--short', 'HEAD').stdout.trim()}) should contain ${MIN_STEPPER}`);
  const onMain = git('merge-base', '--is-ancestor', 'HEAD', 'origin/main');
  assert.equal(onMain.status, 0, `${STEPPER_DIR} HEAD should be a commit of playwright-stepper-framework main`);
  assert.ok(existsSync(join(STEPPER_DIR, 'stepper', 'domains', 'http', 'register.py')), 'the checkout should have stepper/domains/http/register.py');
});

// - [ ] `trial/stepper.mjs run` and `trial/accept-ui.mjs` refuse (exit 2, nothing installed) a checkout without
//       `stepper/domains/http/register.py`. The message says to update the checkout to main 491814f or later.
describe('a checkout of the old layout is refused', () => {
  test('trial/stepper.mjs run refuses it, installs nothing and starts nothing', { timeout: 30 * MIN }, async () => {
    const old = oldLayoutCheckout();
    const before = treeState(old);
    const { app, started } = fakeApp(`require('node:http').createServer((q, r) => { r.end('[]'); }).listen(Number(process.env.PORT), '127.0.0.1');`);
    const wf = writeWorkflow('tr2_any', { name: 'any', description: 'any', steps: [{ action: 'http_request', description: 'list', extra: { method: 'GET', path: '/todos' } }] });
    const r = await exclusive(() => stepperMjs(['run', app, wf], { env: { STEPPER_DIR: old, STEPPER_PYTHON: fakePythonPrinting('{}', 1) }, timeoutMs: 2 * MIN }));
    assertOldLayoutRefusal(r, 'trial/stepper.mjs run');
    assert.equal(treeState(old), before, 'nothing should be installed into the old checkout');
    assert.ok(!started(), 'no app should be started');
  });

  test('trial/accept-ui.mjs refuses it before it builds anything', { timeout: 30 * MIN }, async () => {
    const old = oldLayoutCheckout();
    const before = treeState(old);
    const r = await exclusive(() => node(ACCEPT_UI, ['todo'], { env: { STEPPER_DIR: old, STEPPER_PYTHON: fakePythonPrinting('{}', 1) }, timeoutMs: 90_000 }));
    assert.ok(!r.timedOut, 'accept-ui should refuse at once, not go on to build the app');
    assertOldLayoutRefusal(r, 'trial/accept-ui.mjs');
    assert.equal(treeState(old), before, 'nothing should be installed into the old checkout');
  });

  test('trial/stepper.mjs validate and book refuse it the same way', { timeout: 10 * MIN }, async () => {
    const old = oldLayoutCheckout();
    const wf = join(REPO, 'targets', 'todo', 'workflows', 'todo_lifecycle.json');
    const v = await stepperMjs(['validate', '--spec', TODO_SPEC, '--name', 'todo', wf], { env: { STEPPER_DIR: old }, timeoutMs: 3 * MIN });
    assertOldLayoutRefusal(v, 'trial/stepper.mjs validate');
    const b = await stepperMjs(['book', '--spec', TODO_SPEC, '--name', 'todo', 'rules'], { env: { STEPPER_DIR: old }, timeoutMs: 3 * MIN });
    assertOldLayoutRefusal(b, 'trial/stepper.mjs book');
  });
});

// - [ ] Every action of the generated stepper site (`src/web/stepper-site/resource_actions.py`) declares `params` (the
//       stepper's `stepper.engine.params.Param`) for exactly the `extra` keys it reads, and its PageModule sets
//       `action_prefix`. A step with a misspelled param fails validation with the stepper's `unknown_param`.
describe('the generated stepper site declares its params', () => {
  test('the rendered resource_actions.py declares Param params and sets action_prefix', () => {
    const site = renderSite(TODO_SPEC, 'todo');
    const found = spawnSync('find', [site, '-name', 'resource_actions.py'], { encoding: 'utf8' }).stdout.trim().split('\n').filter(Boolean);
    assert.equal(found.length, 1, `the todo site should hold one resource_actions.py, found ${found.join(', ')}`);
    const text = readFileSync(found[0], 'utf8');
    assert.match(text, /stepper\.engine\.params/, 'it should use the stepper\'s stepper.engine.params');
    assert.match(text, /\bParam\(/, 'its actions should declare Param(...) params');
    assert.match(text, /\bparams\s*=/, 'its actions should set params');
    assert.match(text, /\baction_prefix\s*=/, 'its PageModule should set action_prefix');
  });

  test('every target workflow validates against its reference site', { timeout: 15 * MIN }, async () => {
    const problems = [];
    for (const t of wiredTargets()) {
      const spec = existsSync(join(REPO, 'targets', t, 'spec.json')) ? join(REPO, 'targets', t, 'spec.json') : join(REPO, readJson(join(REPO, 'targets', t, 'target.json')).spec);
      const files = workflowFiles(t);
      const r = await stepperMjs(['validate', '--spec', spec, '--name', t, ...files], { timeoutMs: 5 * MIN });
      if (r.status !== 0) problems.push(`${t}: exit ${r.status}\n${tail(r, 2000)}`);
      else if (!lines(r.stdout).includes(`${files.length} valid, 0 invalid`)) problems.push(`${t}: no "${files.length} valid, 0 invalid" line:\n${r.stdout}`);
    }
    assert.deepEqual(problems, [], problems.join('\n'));
  });

  test('a step with a misspelled param fails validation with unknown_param', { timeout: 10 * MIN }, async () => {
    const wf = misspelledTodoWorkflow('todo_misspelled');
    const r = await stepperMjs(['validate', '--spec', TODO_SPEC, '--name', 'todo', wf], { timeoutMs: 5 * MIN });
    assert.equal(r.status, 1, `an invalid workflow should exit 1:\n${tail(r)}`);
    const ls = lines(r.stdout);
    assert.ok(ls.includes('todo_misspelled: invalid'), `expected "todo_misspelled: invalid" in:\n${r.stdout}`);
    assert.ok(ls.some((l) => l.startsWith('  steps[4].extra.store_ide_as unknown_param: ')), `expected an indented "steps[4].extra.store_ide_as unknown_param: ..." line in:\n${r.stdout}`);
  });
});

// - [ ] No workflow in `targets/*/workflows/` or `src/fixtures/` has a top-level `domain` key.
test('no workflow in targets/*/workflows/ or src/fixtures/ has a top-level domain key', () => {
  const files = [];
  for (const t of readdirSync(join(REPO, 'targets'))) {
    const dir = join(REPO, 'targets', t, 'workflows');
    if (existsSync(dir)) for (const f of readdirSync(dir)) if (f.endsWith('.json')) files.push(join(dir, f));
  }
  for (const f of readdirSync(join(REPO, 'src', 'fixtures'))) if (f.endsWith('.json')) files.push(join(REPO, 'src', 'fixtures', f));
  const withDomain = files.filter((f) => { const w = readJson(f); return Array.isArray(w.steps) && Object.hasOwn(w, 'domain'); })
    .map((f) => f.slice(REPO.length + 1));
  assert.ok(files.length > 0);
  assert.deepEqual(withDomain, [], `these workflows still have a top-level "domain" key: ${withDomain.join(', ')}`);
});

// - [ ] `.github/workflows/ci.yml`'s accept:ui job checks out the stepper at the same commit as the local checkout
//       (491814f or later), no longer 0238d32, and passes there.
test('CI\'s accept:ui job checks out the stepper at the local checkout\'s commit, 491814f or later', () => {
  const ci = readFileSync(join(REPO, '.github', 'workflows', 'ci.yml'), 'utf8');
  const job = ci.slice(ci.indexOf('accept-ui:'));
  const m = /repository:\s*\S*playwright-stepper-framework\s*\n\s*ref:\s*['"]?([0-9a-f]{7,40})/.exec(job);
  assert.ok(m, 'the accept:ui job should check out playwright-stepper-framework at a pinned ref');
  const pin = m[1];
  assert.ok(!'0238d32d7dc1da0e97ebbba2dc1d06f7216c8948'.startsWith(pin), 'the pin should no longer be 0238d32');
  const head = git('rev-parse', 'HEAD').stdout.trim();
  assert.ok(head.startsWith(pin), `the pin ${pin} should be the local checkout's commit ${head}`);
  assert.equal(git('merge-base', '--is-ancestor', MIN_STEPPER, pin).status, 0, `the pin should be ${MIN_STEPPER} or later`);
});

// - [ ] `node trial/stepper.mjs validate (--site <dir> | --spec <spec.json> --name <name>) <workflow.json>...` validates
//       each workflow with the stepper's `validate --json`, with that site installed in a throw-away copy of the
//       checkout. It prints a verdict per workflow and a totals line, and exits 0 when all are valid (Interfaces).
describe('trial/stepper.mjs validate', () => {
  test('--spec/--name: a verdict per workflow, in order, and the totals line; exit 0 when all are valid', { timeout: 10 * MIN }, async () => {
    const files = [join(REPO, 'targets', 'inventory', 'workflows', 'inventory_stock.json'), join(REPO, 'targets', 'inventory', 'workflows', 'inventory_archive.json')];
    const r = await stepperMjs(['validate', '--spec', INVENTORY_SPEC, '--name', 'inventory', ...files], { timeoutMs: 5 * MIN });
    assert.equal(r.status, 0, tail(r));
    const verdicts = lines(r.stdout).filter((l) => /^\S+: (valid|invalid)$/.test(l));
    assert.deepEqual(verdicts, ['inventory_stock: valid', 'inventory_archive: valid']);
    assert.equal(lines(r.stdout.trim()).at(-1), '2 valid, 0 invalid');
  });

  test('--site <dir>: the site in that folder is the one installed', { timeout: 10 * MIN }, async () => {
    const site = renderSite(TODO_SPEC, 'todo');
    const wf = join(REPO, 'targets', 'todo', 'workflows', 'todo_lifecycle.json');
    const r = await stepperMjs(['validate', '--site', site, wf], { timeoutMs: 5 * MIN });
    assert.equal(r.status, 0, tail(r));
    assert.ok(lines(r.stdout).includes('todo_lifecycle: valid'), r.stdout);
    assert.equal(lines(r.stdout.trim()).at(-1), '1 valid, 0 invalid');
  });

  test('an invalid workflow: its errors under it, the totals, exit 1', { timeout: 10 * MIN }, async () => {
    const good = join(REPO, 'targets', 'todo', 'workflows', 'todo_lifecycle.json');
    const bad = misspelledTodoWorkflow('todo_bad');
    const r = await stepperMjs(['validate', '--spec', TODO_SPEC, '--name', 'todo', bad, good], { timeoutMs: 5 * MIN });
    assert.equal(r.status, 1, tail(r));
    const ls = lines(r.stdout);
    const i = ls.indexOf('todo_bad: invalid');
    const j = ls.indexOf('todo_lifecycle: valid');
    assert.ok(i >= 0 && j > i, `expected "todo_bad: invalid" and then "todo_lifecycle: valid" in:\n${r.stdout}`);
    const errors = ls.slice(i + 1, j);
    assert.ok(errors.length >= 1 && errors.every((l) => l.startsWith('  ')), `todo_bad's errors should be indented under it:\n${r.stdout}`);
    assert.match(errors[0], /^ {2}steps\[4\]\.extra\.store_ide_as unknown_param: \S/);
    assert.equal(lines(r.stdout.trim()).at(-1), '1 valid, 1 invalid');
  });

  test('a warning is printed under a valid workflow', { timeout: 10 * MIN }, async () => {
    const p = writeWorkflow('tr2_warned', {
      name: 'warned', description: 'a workflow with a top-level domain key', domain: 'http',
      steps: [{ action: 'http_request', description: 'list the todos', extra: { method: 'GET', path: '/todos' } }],
    });
    const r = await stepperMjs(['validate', '--spec', TODO_SPEC, '--name', 'todo', p], { timeoutMs: 5 * MIN });
    assert.equal(r.status, 0, tail(r));
    const ls = lines(r.stdout);
    const i = ls.indexOf('tr2_warned: valid');
    assert.ok(i >= 0, r.stdout);
    assert.match(ls[i + 1] ?? '', /^ {2}warning \S+ deprecated_domain_key: \S/);
  });

  test('it never writes the checkout, out/stepper-sandbox/ or the install manifest, and removes its copy', { timeout: 15 * MIN }, async () => {
    await exclusive(async () => {
      const before = { checkout: checkoutState(), sandbox: pathState(SANDBOX), manifest: pathState(MANIFEST) };
      const tmp = tempDir('tr2-tmpdir-');
      const wf = join(REPO, 'targets', 'todo', 'workflows', 'todo_lifecycle.json');
      const r = await stepperMjs(['validate', '--spec', TODO_SPEC, '--name', 'todo', wf], { env: { TMPDIR: tmp }, timeoutMs: 5 * MIN });
      assert.equal(r.status, 0, tail(r));
      assert.equal(checkoutState(), before.checkout, `${STEPPER_DIR} should be left as it was`);
      assert.equal(pathState(SANDBOX), before.sandbox, 'out/stepper-sandbox/ should not be touched');
      assert.equal(pathState(MANIFEST), before.manifest, 'out/stepper-installed.json should not be touched');
      assert.deepEqual(readdirSync(tmp), [], 'the throw-away copy should be removed');
    });
  });
});

// - [ ] `node trial/stepper.mjs book (--site <dir> | --spec <spec.json> --name <name>) <chapter>...` prints those
//       chapters of the stepper book, with that site installed in a throw-away copy.
describe('trial/stepper.mjs book', () => {
  test('prints each chapter asked for, in turn, with the site installed', { timeout: 10 * MIN }, async () => {
    const direct = spawnSync(STEPPER_PYTHON, ['stepper/main.py', 'book', 'rules'], { cwd: STEPPER_DIR, encoding: 'utf8', env: { ...ENV, PYTHONDONTWRITEBYTECODE: '1' } });
    assert.equal(direct.status, 0, `the stepper's own book rules should print: ${direct.stderr}`);
    const rules = direct.stdout.trim();
    const r = await stepperMjs(['book', '--spec', TODO_SPEC, '--name', 'todo', 'rules', 'site/todo'], { timeoutMs: 5 * MIN });
    assert.equal(r.status, 0, tail(r));
    const at = r.stdout.indexOf(rules);
    assert.ok(at >= 0, 'the rules chapter should be printed as the stepper gives it');
    const site = r.stdout.slice(at + rules.length);
    assert.match(site, /^\n\n/, 'the chapters should be separated by a blank line');
    assert.match(site, /todo_create/, 'site/todo should list the installed site\'s blocks');
  });

  test('an unknown chapter exits 2 and passes on the stepper\'s suggestion', { timeout: 10 * MIN }, async () => {
    const r = await stepperMjs(['book', '--spec', TODO_SPEC, '--name', 'todo', 'rulez'], { timeoutMs: 5 * MIN });
    assert.equal(r.status, 2, tail(r));
    assert.match(out(r), /did you mean rules/);
  });
});

// - [ ] `trial/stepper.mjs run` validates every workflow it was given after installing the site, before starting any
//       app. If any workflow is invalid, it refuses (exit 2): the first line names the workflow and its first error.
//       Nothing is started, and what it installed is removed.
test('trial/stepper.mjs run refuses an invalid workflow before starting any app, and removes its install', { timeout: 30 * MIN }, async () => {
  const site = renderSite(TODO_SPEC, 'todo');
  const { app, started } = fakeApp(`require('node:http').createServer((q, r) => { r.setHeader('content-type', 'application/json'); r.end('[]'); }).listen(Number(process.env.PORT), '127.0.0.1');`);
  const good = writeWorkflow('tr2_list', { name: 'list', description: 'list the todos',
    steps: [{ action: 'http_request', description: 'API: list the todos', extra: { method: 'GET', path: '/todos' } }] });
  const bad = misspelledTodoWorkflow('todo_bad');
  await exclusive(async () => {
    const before = checkoutState();
    const r = await stepperMjs(['run', '--site', site, app, good, bad], { timeoutMs: 15 * MIN });
    assert.equal(r.status, 2, `run should refuse an invalid workflow with exit 2:\n${tail(r)}`);
    const first = [r.stderr, r.stdout].map((s) => lines(s.trim())[0] ?? '');
    const want = new RegExp(`^refusing to run: todo_bad does not validate on ${esc(STEPPER_DIR)}: steps\\[4\\]\\.extra\\.store_ide_as unknown_param: \\S`);
    assert.ok(first.some((l) => want.test(l)), `the first line should name the workflow and its first error, got:\n${first.join('\n')}`);
    assert.ok(!started(), 'no app should be started');
    assert.equal(checkoutState(), before, 'what run installed should be removed');
    assert.ok(!existsSync(join(STEPPER_DIR, 'stepper', 'sites', 'todo')), 'the todo site should not be left installed');
  });
});

// - [ ] A failed workflow's verdict names the first failing step:
//       `first: step <i> of <n> "<description>" <action> <status> (<error>)`. Here `<n>` is the workflow file's step
//       count.
test('a failed workflow\'s verdict names the first failing step, out of the file\'s step count', { timeout: 30 * MIN }, async () => {
  const { app } = fakeApp(`require('node:http').createServer((q, r) => {
  r.setHeader('content-type', 'application/json');
  if (q.url === '/todos') { r.end('[]'); return; }
  r.statusCode = 404; r.end('{"error":"not found"}');
}).listen(Number(process.env.PORT), '127.0.0.1');`);
  const wf = writeWorkflow('tr2_first_failure', {
    name: 'first failure', description: 'the second of four steps fails',
    steps: [
      { action: 'http_request', description: 'API: ask for something missing', extra: { method: 'GET', path: '/missing' } },
      { action: 'http_assert_status', description: 'API: the missing thing is there', extra: { expected: 200 } },
      { action: 'http_request', description: 'API: list the todos', extra: { method: 'GET', path: '/todos' } },
      { action: 'http_assert_status', description: 'API: the list answers', extra: { expected: 200 } },
    ],
  });
  const r = await exclusive(() => stepperMjs(['run', app, wf], { timeoutMs: 15 * MIN }));
  assert.equal(r.status, 1, tail(r));
  const verdict = lines(r.stdout).find((l) => l.startsWith('tr2_first_failure: '));
  assert.ok(verdict, r.stdout);
  assert.match(verdict, /^tr2_first_failure: failed \(\d+ failed of 4 steps; first: step 2 of 4 "API: the missing thing is there" http_assert_status failed \(.+\); log \S+\)$/);
});
