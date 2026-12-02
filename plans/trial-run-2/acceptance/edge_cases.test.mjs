// Edge cases: one test (or more) per row of spec.md's edge cases table, the row's trigger in the comment above it.
import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import {
  ACCEPT_UI, ALL_TARGETS, BUILD_JS, DRIVER, HARNESS, MIN, MIN_STEPPER, REPO, REPORT, RUN_SEEDED, STEPPER_DIR,
  checkoutState, cpSync, esc, exclusive, existsSync, fakeApp, fakeClaude, fakePythonPrinting, join, lines,
  misspelledTodoWorkflow, mkdirSync, mutableCopy, node, oldLayoutCheckout, out, pathState, phase4Env, readFileSync,
  readJson, readdirSync, referenceApp, renderSite, run, sleep, stepperMjs, tail, tempDir, treeState, writeFileSync,
  writeWorkflow,
} from './helpers.mjs';

const TODO_SPEC = join(REPO, 'examples', 'http', 'todos.spec.json');
const harness = async () => {
  process.env.APP_DIR ??= tempDir('tr2-appdir-');
  return import(HARNESS);
};
const startOutcome = async (dir, readyPath) => {
  const { startApp } = await harness();
  try { return { app: await startApp(dir, readyPath) }; } catch (error) { return { error }; }
};
const otherPid = () => {
  const p = spawn('sleep', ['600'], { stdio: 'ignore', detached: true });
  return { pid: p.pid, kill: () => { try { process.kill(p.pid, 'SIGKILL'); } catch {} } };
};
const SMOKE = {
  name: 'smoke', description: 'A todo can be listed.',
  steps: [
    { action: 'http_request', description: 'API: list the todos', extra: { method: 'GET', path: '/todos', store_as: 'listed' } },
    { action: 'http_assert_status', description: 'API: the list answers', extra: { expected: 200 } },
  ],
};
async function buildWithChecks(checks, args = ['--ui', 'todo'], env = {}) {
  const dir = tempDir('tr2-edge-build-');
  const specPath = join(dir, 'spec.json');
  writeFileSync(specPath, JSON.stringify({ ...readJson(TODO_SPEC), checks }));
  const app = join(dir, 'app');
  const r = await node(BUILD_JS, [specPath, app, ...args], { env, timeoutMs: 15 * MIN });
  return { r, written: existsSync(app) ? readdirSync(app) : [] };
}

describe('edge cases', { concurrency: true }, () => {
  // | An acceptance file posts `{ "delta": 3 }` and `requests.md` never says `` `delta` `` | `phase4-requests.test.js`
  //   fails naming the target, the file and `delta` | 03 |
  test('requests.md never names `delta`: the requests test fails naming the target, the file and delta', { timeout: 15 * MIN }, async () => {
    const copy = mutableCopy();
    assert.ok(existsSync(join(copy, 'dist', 'phase4-requests.test.js')), 'dist/phase4-requests.test.js should exist');
    const req = join(copy, 'targets', 'inventory', 'requests.md');
    writeFileSync(req, readFileSync(req, 'utf8').replace(/delta/g, 'change'));
    const r = await run(process.execPath, ['--test', 'dist/phase4-requests.test.js'], { cwd: copy, timeoutMs: 5 * MIN });
    assert.notEqual(r.status, 0, tail(r));
    assert.match(out(r), /inventory/);
    assert.match(out(r), /04-inventory\.test\.mjs|inventory_archive/);
    assert.match(out(r), /\bdelta\b/);
  });

  // | A test asserts `204` and the request never says 204 | the requests test fails naming the status | 03 |
  test('a test asserts 204 and the request never says 204: the requests test fails naming the status', { timeout: 15 * MIN }, async () => {
    const copy = mutableCopy();
    assert.ok(existsSync(join(copy, 'dist', 'phase4-requests.test.js')), 'dist/phase4-requests.test.js should exist');
    const req = join(copy, 'targets', 'todo', 'requests.md');
    writeFileSync(req, readFileSync(req, 'utf8').replace(/\b204\b/g, 'two hundred and four'));
    const r = await run(process.execPath, ['--test', 'dist/phase4-requests.test.js'], { cwd: copy, timeoutMs: 5 * MIN });
    assert.notEqual(r.status, 0, tail(r));
    assert.match(out(r), /todo/);
    assert.match(out(r), /\b204\b/);
  });

  // | The app's `/` redirects to itself, but `/contacts` answers 200 | the harness counts the app as started; the API
  //   tests run | 03 |
  test('/ redirects to itself but /contacts answers 200: the app counts as started', { timeout: 3 * MIN }, async () => {
    const { app } = fakeApp(`require('node:http').createServer((q, r) => {
  if (q.url === '/contacts') { r.setHeader('content-type', 'application/json'); r.end('[]'); return; }
  r.statusCode = 302; r.setHeader('location', '/'); r.end();
}).listen(Number(process.env.PORT), '127.0.0.1');`);
    const o = await startOutcome(app, '/contacts');
    try {
      assert.ok(o.app, `the app should count as started: ${o.error?.message}`);
      const list = await o.app.call('GET', '/contacts');
      assert.equal(list.status, 200);
      assert.deepEqual(list.body, []);
    } finally { o.app?.stop(); }
  });

  // | `GET /todos` keeps answering 302 to `/todos` | after 60 s: `app did not start in 60s: GET /todos: redirect loop
  //   (302 to /todos)` and the app's log | 03 |
  test('GET /todos keeps answering 302 to /todos: a redirect loop, and the app\'s log', { timeout: 3 * MIN }, async () => {
    const { app } = fakeApp(`require('node:http').createServer((q, r) => { r.statusCode = 302; r.setHeader('location', '/todos'); r.end(); }).listen(Number(process.env.PORT), '127.0.0.1');`);
    const o = await startOutcome(app, '/todos');
    o.app?.stop();
    assert.ok(o.error, 'the app should not count as started');
    assert.ok(o.error.message.startsWith('app did not start in 60s: GET /todos: redirect loop (302 to /todos)'), o.error.message.slice(0, 400));
    assert.match(o.error.message, /TR2-APP-LOG-LINE/);
  });

  // | Nothing listens on the port | after 60 s: `... GET /todos: <connection error>` and the log | 03 |
  test('nothing listens on the port: the connection error, and the app\'s log', { timeout: 3 * MIN }, async () => {
    const { app } = fakeApp('setInterval(() => {}, 1000);');
    const o = await startOutcome(app, '/todos');
    o.app?.stop();
    assert.ok(o.error, 'the app should not count as started');
    assert.match(o.error.message, /^app did not start in 60s: GET \/todos: \S/);
    assert.doesNotMatch(o.error.message, /^app did not start in 60s: GET \/todos: (redirect|\d{3})/);
    assert.match(o.error.message, /TR2-APP-LOG-LINE/);
  });

  // | `UI-CONTRACT.md` uses `adjust`/`amount` (inventory's counter) as an example | `phase4-docs.test.js` fails naming it | 03 |
  test('UI-CONTRACT.md uses adjust as an example: the docs test fails naming it', { timeout: 15 * MIN }, async () => {
    const copy = mutableCopy();
    const file = join(copy, 'trial', 'phase4', 'UI-CONTRACT.md');
    writeFileSync(file, `${readFileSync(file, 'utf8')}\nA counter such as \`adjust\` with the input \`amount\` gives \`Adjust amount\`.\n`);
    const r = await run(process.execPath, ['--test', 'dist/phase4-docs.test.js'], { cwd: copy, timeoutMs: 5 * MIN });
    assert.notEqual(r.status, 0, tail(r));
    assert.match(out(r), /\badjust\b/);
  });

  // | `STEPPER_DIR` is the old 0238d32 layout (`stepper/sites/http/`) | `stepper.mjs run` and `accept-ui.mjs` exit 2:
  //   update to main 491814f or later (ticket 01); `validate` and `book` refuse the same way (ticket 02) | 01, 02 |
  test('STEPPER_DIR of the old layout: run, accept-ui, validate and book exit 2 asking for main 491814f or later', { timeout: 30 * MIN }, async () => {
    const old = oldLayoutCheckout();
    const before = treeState(old);
    const env = { STEPPER_DIR: old, STEPPER_PYTHON: fakePythonPrinting('{}', 1) };
    const { app, started } = fakeApp(`require('node:http').createServer((q, r) => { r.end('[]'); }).listen(Number(process.env.PORT), '127.0.0.1');`);
    const wf = join(REPO, 'targets', 'todo', 'workflows', 'todo_lifecycle.json');
    const results = await exclusive(async () => ({
      run: await stepperMjs(['run', app, wf], { env, timeoutMs: 2 * MIN }),
      ui: await node(ACCEPT_UI, ['todo'], { env, timeoutMs: 90_000 }),
    }));
    results.validate = await stepperMjs(['validate', '--spec', TODO_SPEC, '--name', 'todo', wf], { env, timeoutMs: 3 * MIN });
    results.book = await stepperMjs(['book', '--spec', TODO_SPEC, '--name', 'todo', 'rules'], { env, timeoutMs: 3 * MIN });
    for (const [what, r] of Object.entries(results)) {
      assert.equal(r.status, 2, `${what} should exit 2:\n${tail(r)}`);
      assert.match(out(r), new RegExp(MIN_STEPPER), `${what} should say to update to main ${MIN_STEPPER} or later`);
    }
    assert.equal(treeState(old), before, 'nothing should be installed');
    assert.ok(!started(), 'no app should start');
  });

  // | A workflow passes `store_ide_as` to `todo_create` | `stepper.mjs validate`: `<wf>: invalid` /
  //   `steps[4].extra.store_ide_as unknown_param: ...`; exit 1 | 02 |
  test('a workflow passes store_ide_as to todo_create: invalid, unknown_param, exit 1', { timeout: 10 * MIN }, async () => {
    const wf = misspelledTodoWorkflow('todo_typo');
    const r = await stepperMjs(['validate', '--spec', TODO_SPEC, '--name', 'todo', wf], { timeoutMs: 5 * MIN });
    assert.equal(r.status, 1, tail(r));
    const ls = lines(r.stdout);
    const at = ls.indexOf('todo_typo: invalid');
    assert.ok(at >= 0, r.stdout);
    assert.match(ls[at + 1] ?? '', /^ {2}steps\[4\]\.extra\.store_ide_as unknown_param: \S/);
  });

  // | `stepper.mjs run` is given an invalid workflow | exit 2 before any app starts, first line naming the workflow and
  //   its first error; the install is removed; the judge records `infra` with that line | 02 |
  test('stepper.mjs run is given an invalid workflow: exit 2 before any app starts; the install is removed', { timeout: 30 * MIN }, async () => {
    const site = renderSite(TODO_SPEC, 'todo');
    const { app, started } = fakeApp(`require('node:http').createServer((q, r) => { r.end('[]'); }).listen(Number(process.env.PORT), '127.0.0.1');`);
    const bad = misspelledTodoWorkflow('todo_typo');
    await exclusive(async () => {
      const before = checkoutState();
      const r = await stepperMjs(['run', '--site', site, app, bad], { timeoutMs: 15 * MIN });
      assert.equal(r.status, 2, tail(r));
      const first = [r.stderr, r.stdout].map((s) => lines(s.trim())[0] ?? '');
      const want = new RegExp(`^refusing to run: todo_typo does not validate on ${esc(STEPPER_DIR)}: steps\\[4\\]\\.extra\\.store_ide_as unknown_param: `);
      assert.ok(first.some((l) => want.test(l)), first.join('\n'));
      assert.ok(!started(), 'no app should start');
      assert.equal(checkoutState(), before, 'the install should be removed');
    });
  });

  // | `stepper.mjs validate` cannot run Python, or the output is not JSON | exit 2 naming the command and its last output
  //   lines; the temp copy is removed | 02 |
  test('stepper.mjs validate cannot run Python: exit 2 naming the command; the temp copy is removed', { timeout: 10 * MIN }, async () => {
    const tmp = tempDir('tr2-tmpdir-');
    const wf = join(REPO, 'targets', 'todo', 'workflows', 'todo_lifecycle.json');
    const r = await stepperMjs(['validate', '--spec', TODO_SPEC, '--name', 'todo', wf], { env: { STEPPER_PYTHON: '/nonexistent/python3', TMPDIR: tmp }, timeoutMs: 5 * MIN });
    assert.equal(r.status, 2, tail(r));
    assert.match(out(r), /\/nonexistent\/python3/, 'the message should name the command');
    assert.deepEqual(readdirSync(tmp), [], 'the temp copy should be removed');
  });

  test('stepper.mjs validate gets output that is not JSON: exit 2 naming the command and its last output lines', { timeout: 10 * MIN }, async () => {
    const tmp = tempDir('tr2-tmpdir-');
    const python = fakePythonPrinting('Traceback (most recent call last):\nTR2-NOT-JSON-LAST-LINE', 0);
    const wf = join(REPO, 'targets', 'todo', 'workflows', 'todo_lifecycle.json');
    const r = await stepperMjs(['validate', '--spec', TODO_SPEC, '--name', 'todo', wf], { env: { STEPPER_PYTHON: python, TMPDIR: tmp }, timeoutMs: 5 * MIN });
    assert.equal(r.status, 2, tail(r));
    assert.ok(out(r).includes(python), 'the message should name the command');
    assert.match(out(r), /TR2-NOT-JSON-LAST-LINE/, 'the message should carry its last output lines');
    assert.deepEqual(readdirSync(tmp), [], 'the temp copy should be removed');
  });

  // | Two seeded builds validate checks at the same time, and the judge is running a workflow | each validates in its
  //   own `mkdtemp` copy; `out/stepper-sandbox/` and the install manifest are not touched | 02, 04 |
  test('two validations at once each get their own copy; out/stepper-sandbox/ and the manifest are not touched', { timeout: 20 * MIN }, async () => {
    await exclusive(async () => {
      const sandbox = join(REPO, 'out', 'stepper-sandbox');
      const manifest = join(REPO, 'out', 'stepper-installed.json');
      const before = { sandbox: pathState(sandbox), manifest: pathState(manifest), checkout: checkoutState() };
      const inv = join(REPO, 'targets', 'inventory', 'workflows', 'inventory_stock.json');
      const todo = join(REPO, 'targets', 'todo', 'workflows', 'todo_lifecycle.json');
      const [a, b] = await Promise.all([
        stepperMjs(['validate', '--spec', join(REPO, 'targets', 'inventory', 'spec.json'), '--name', 'inventory', inv], { timeoutMs: 10 * MIN }),
        stepperMjs(['validate', '--spec', TODO_SPEC, '--name', 'todo', todo], { timeoutMs: 10 * MIN }),
      ]);
      assert.equal(a.status, 0, tail(a));
      assert.equal(b.status, 0, tail(b));
      assert.ok(lines(a.stdout).includes('inventory_stock: valid'), a.stdout);
      assert.ok(lines(b.stdout).includes('todo_lifecycle: valid'), b.stdout);
      assert.equal(pathState(sandbox), before.sandbox, 'out/stepper-sandbox/ should not be touched');
      assert.equal(pathState(manifest), before.manifest, 'the install manifest should not be touched');
      assert.equal(checkoutState(), before.checkout, 'the checkout should not be touched');
    });
  });

  // | A `checks[i].name` is `../x` or `A B` | `validateHouseSpec`: `checks[0]: name must match ^[a-z][a-z0-9_]{0,40}$`;
  //   exit 2; nothing written | 04 |
  for (const name of ['../x', 'A B']) {
    test(`a check named ${JSON.stringify(name)}: refused by validateHouseSpec, exit 2, nothing written`, { timeout: 15 * MIN }, async () => {
      const { r, written } = await buildWithChecks([{ ...SMOKE, name }]);
      assert.equal(r.status, 2, tail(r));
      assert.ok(lines(r.stdout).includes('- checks[0]: name must match ^[a-z][a-z0-9_]{0,40}$'), r.stdout);
      assert.deepEqual(written, []);
    });
  }

  // | A check step uses a block the app does not have, or a site block with `css` | exit 2, one `- checks[...]` line
  //   carrying the book's message | 04 |
  test('a check step with a block the app does not have, or a site block with css: exit 2, one line each', { timeout: 15 * MIN }, async () => {
    const { r, written } = await buildWithChecks([
      { ...SMOKE, name: 'unknown_block', steps: [{ action: 'todo_teleport', description: 'no such block', extra: {} }] },
      { ...SMOKE, name: 'with_css', steps: [{ action: 'todo_open_list', description: 'UI: list by selector', extra: { resource: 'todos', css: '.list' } }] },
    ]);
    assert.equal(r.status, 2, tail(r));
    const ps = lines(r.stdout).filter((l) => l.startsWith('- '));
    assert.equal(ps.filter((l) => l.startsWith('- checks[0] "unknown_block": ')).length, 1, r.stdout);
    assert.match(ps.find((l) => l.startsWith('- checks[0] ')) ?? '', /todo_teleport/);
    assert.equal(ps.filter((l) => l.startsWith('- checks[1] "with_css": ')).length, 1, r.stdout);
    assert.match(ps.find((l) => l.startsWith('- checks[1] ')) ?? '', /css/);
    assert.deepEqual(written, []);
  });

  // | A spec with `checks` and no `--ui` | exit 2: checks are written into the stepper site, which needs `--ui` | 04 |
  test('a spec with checks and no --ui: exit 2 saying the checks need --ui', { timeout: 15 * MIN }, async () => {
    const { r, written } = await buildWithChecks([SMOKE], []);
    assert.equal(r.status, 2, tail(r));
    assert.match(out(r), /--ui/);
    assert.deepEqual(written, []);
  });

  // | `checks` given but `STEPPER_DIR` is missing | exit 3 `GATE FAILED (stepper validate): ...`; nothing written | 04 |
  test('checks given but STEPPER_DIR is missing: exit 3 GATE FAILED (stepper validate); nothing written', { timeout: 15 * MIN }, async () => {
    const { r, written } = await buildWithChecks([SMOKE], ['--ui', 'todo'], { STEPPER_DIR: join(tempDir('tr2-gone-'), 'missing') });
    assert.equal(r.status, 3, tail(r));
    assert.match(out(r), /GATE FAILED \(stepper validate\): /);
    assert.deepEqual(written, []);
  });

  // | The seeded runner cannot read the book (no stepper) | exit 2 before any model call; the driver stops as for any
  //   refusal | 04 |
  test('the seeded runner cannot read the book: exit 2 before any model call', { timeout: 10 * MIN }, async () => {
    const claude = fakeClaude([{ exit: 1 }]);
    const p = phase4Env(claude, { STEPPER_DIR: join(tempDir('tr2-gone-'), 'missing') });
    const r = await node(RUN_SEEDED, ['todo', 'haiku'], { env: p.env, timeoutMs: 5 * MIN });
    assert.equal(r.status, 2, tail(r));
    assert.equal(claude.calls().length, 0);
  });

  // | A hooks-only stub with only `afterCreate` | no `HttpError` import (it says nothing about throwing it) | 04 |
  test('a stub with only afterCreate has no HttpError import, while a beforeCreate stub has one', { timeout: 15 * MIN }, async () => {
    const res = (name, path, hooks) => ({ name, path, fields: [{ name: 'title', type: 'string' }], refs: [], operations: ['create', 'list', 'get'], filters: [], counters: [], hooks });
    const dir = tempDir('tr2-after-');
    const specPath = join(dir, 'spec.json');
    writeFileSync(specPath, JSON.stringify({ resources: [res('Note', 'notes', ['afterCreate']), res('Memo', 'memos', ['beforeCreate'])] }));
    const app = join(dir, 'app');
    const bin = join(dir, 'bin');
    mkdirSync(bin);
    const r = await node(BUILD_JS, [specPath, app], { env: { PATH: bin }, timeoutMs: 10 * MIN });
    const note = join(app, 'src', 'server', 'note.custom.ts');
    const memo = join(app, 'src', 'server', 'memo.custom.ts');
    assert.ok(existsSync(note) && existsSync(memo), `both stubs should be written:\n${tail(r)}`);
    const IMPORT = 'import { HttpError } from "./http.ts";';
    assert.ok(!readFileSync(note, 'utf8').includes(IMPORT), 'the afterCreate-only stub should not import HttpError');
    assert.doesNotMatch(readFileSync(note, 'utf8'), /throw new HttpError/i, 'it says nothing about throwing it');
    assert.ok(readFileSync(memo, 'utf8').includes(IMPORT), 'the beforeCreate stub should import HttpError');
  });

  // | A target workflow is invalid when the driver starts | exit 2 before any arm, listing the problems; no ledger line | 05 |
  test('a target workflow is invalid when the driver starts: exit 2 before any arm, the problems listed, no ledger line', { timeout: 20 * MIN }, async () => {
    const copy = mutableCopy();
    cpSync(misspelledTodoWorkflow('todo_bad'), join(copy, 'targets', 'todo', 'workflows', 'todo_bad.json'));
    const claude = fakeClaude();
    const p = phase4Env(claude);
    const r = await node(join(copy, 'trial', 'phase4', 'driver.mjs'), ['--only', 'plain-haiku-todo', 'seeded-haiku-todo'], { env: p.env, cwd: copy, timeoutMs: 15 * MIN });
    assert.equal(r.status, 2, tail(r));
    assert.match(out(r), /todo_bad/);
    assert.match(out(r), /store_ide_as/);
    assert.equal(claude.calls().length, 0);
    assert.equal(p.ledger(), '');
  });

  // | Another driver took the lock over between two cells | the first driver starts no further arm runs, finishes what
  //   runs, prints `driver.lock now holds pid <p>; stopped starting cells` on stderr, and exits 1 | 05 |
  test('another driver took the lock over between two cells: no further arm runs, exit 1', { timeout: 30 * MIN }, async () => {
    const gate = join(tempDir('tr2-gate-'), 'go');
    const claude = fakeClaude([{ waitFor: gate, exit: 1 }]);
    const p = phase4Env(claude);
    const other = otherPid();
    try {
      const running = node(DRIVER, ['--jobs', '1', '--only', 'seeded-haiku-todo', 'seeded-haiku-books'], { env: p.env, timeoutMs: 20 * MIN });
      const deadline = Date.now() + 15 * MIN;
      while (claude.calls().length === 0 && Date.now() < deadline) await sleep(200);
      writeFileSync(join(p.runs, 'driver.lock'), `${other.pid}\n`);
      writeFileSync(gate, 'go');
      const r = await running;
      assert.equal(r.status, 1, tail(r));
      assert.ok(r.stderr.includes(`driver.lock now holds pid ${other.pid}; stopped starting cells`), r.stderr);
      assert.equal(claude.calls().length, 1);
    } finally { other.kill(); }
  });

  // | A marker has `pid: null` | `arm_failed`; the reason says the runner may never have started and that deleting
  //   `<PHASE4_RESULTS>/runs/<cell>.json` lets it run again | 05 |
  test('a marker has pid null: arm_failed, the reason naming <PHASE4_RESULTS>/runs/<cell>.json', { timeout: 20 * MIN }, async () => {
    const claude = fakeClaude();
    const p = phase4Env(claude);
    mkdirSync(join(p.runs, 'running'), { recursive: true });
    writeFileSync(join(p.runs, 'running', 'plain-haiku-todo.json'),
      JSON.stringify({ cell: 'plain-haiku-todo', startedAt: new Date(Date.now() - 600_000).toISOString(), pid: null, pids: [] }));
    const r = await node(DRIVER, ['--only', 'plain-haiku-todo'], { env: p.env, timeoutMs: 15 * MIN });
    const res = p.result('plain-haiku-todo');
    assert.ok(res, tail(r));
    assert.equal(res.status, 'arm_failed');
    assert.match(res.reason, /never (have )?started|may not have started/i, res.reason);
    assert.ok(res.reason.includes(join(p.results, 'runs', 'plain-haiku-todo.json')), res.reason);
    assert.match(res.reason, /delet/i, res.reason);
  });

  // | A child's log file cannot be written (a folder in its place, EACCES, disk full) | the child is stopped; that run
  //   fails with `could not write its log <file>: <message>` (`arm_failed` `reason`, or the judge result's `crash`); the
  //   driver goes on | 05 |
  test('a child\'s log file cannot be written: the run fails with the reason and the driver goes on', { timeout: 30 * MIN }, async () => {
    const claude = fakeClaude([{ hangIf: '/books/', exit: 1 }]);
    const p = phase4Env(claude);
    const log = join(p.runs, 'logs', 'seeded-haiku-books.arm.log');
    mkdirSync(log, { recursive: true });
    const r = await node(DRIVER, ['--jobs', '1', '--only', 'seeded-haiku-books', 'seeded-haiku-contacts'], { env: p.env, timeoutMs: 20 * MIN });
    const books = p.result('seeded-haiku-books');
    assert.ok(books, tail(r));
    assert.equal(books.status, 'arm_failed');
    assert.equal(books.infra, true);
    assert.ok(books.reason.includes(`could not write its log ${log}: `), books.reason);
    assert.ok(p.result('seeded-haiku-contacts'), 'the driver should go on');
  });

  // | A seeded cell with hooks and custom files fails its rule workflow at step 11 of 15 | its result gets `stoppedAt`
  //   `{step: 11, of: 15, description}` and the label `declared, failed at step 11 of 15`; the report's row shows both | 05 |
  test('a seeded cell fails its rule workflow at step 11 of 15: stoppedAt and the label, shown in the report', { timeout: 15 * MIN }, async () => {
    const { outOfCoverage } = await import(DRIVER);
    const reason = '1 failed of 15 steps; first: step 11 of 15 "API: is a conflict" http_assert_status failed (http_assert_status FAILED: answered 400, expected 409); log out/stepper-run/01-inventory_archive.log';
    const o = outOfCoverage({
      target: 'inventory', arm: 'seeded', status: 'ok',
      run: { app: '/tmp/app', custom: [{ path: 'src/server/item.custom.ts', written: true }] },
      spec: { resources: [{ name: 'Item', path: 'items', fields: [{ name: 'archived', type: 'boolean' }], hooks: ['beforeUpdate'], actions: [{ name: 'archive' }] }] },
      workflows: { results: [{ workflow: 'inventory_archive', passed: false, reason }] },
    });
    assert.deepEqual(o.stoppedAt, { step: 11, of: 15, description: 'API: is a conflict' });
    assert.equal(o.handling, 'declared, failed at step 11 of 15');
    // The report's row.
    const res = join(tempDir('tr2-edge-results-'), 'results');
    cpSync(join(REPO, 'trial', 'results-phase4'), res, { recursive: true });
    const all = readJson(join(res, 'all-runs.json'));
    const cell = all.find((x) => x.cell === 'seeded-opus-inventory');
    cell.outOfCoverage = o;
    writeFileSync(join(res, 'all-runs.json'), JSON.stringify(all, null, 2) + '\n');
    const report = join(tempDir('tr2-edge-report-'), 'REPORT.md');
    const r = await node(REPORT, ['--write', '--report', report, '--compare', join(REPO, 'trial', 'results-phase4', 'all-runs.json')], { env: { PHASE4_RESULTS: res }, timeoutMs: 5 * MIN });
    assert.ok(existsSync(report), tail(r));
    const row = lines(readFileSync(report, 'utf8')).find((l) => l.startsWith('|') && l.includes('declared, failed at step 11 of 15'));
    assert.ok(row && row.includes('API: is a conflict'), 'the out-of-coverage row should show the label and the failing step');
  });

  // | The $50 limit binds before cell 32 | the rest get `budget_stop`; `--status` still prints 32 of 32 | 09 |
  test('the limit binds before cell 32: the rest get budget_stop and --status still prints 32 of 32', { timeout: 30 * MIN }, async () => {
    const claude = fakeClaude();
    const p = phase4Env(claude, { PHASE4_MAX_TOTAL_USD: '0' });
    const r = await node(DRIVER, [], { env: p.env, timeoutMs: 20 * MIN });
    assert.equal(claude.calls().length, 0, 'no arm fits a $0 limit');
    const results = ALL_TARGETS.flatMap((t) => ['plain-haiku', 'seeded-haiku', 'plain-opus', 'seeded-opus'].map((am) => p.result(`${am}-${t}`)));
    assert.ok(results.every((x) => x && x.status === 'budget_stop'), tail(r));
    const s = await node(DRIVER, ['--status'], { env: p.env, timeoutMs: 5 * MIN });
    assert.equal(lines(s.stdout.trim()).at(-1), 'phase4: 32 of 32 cells have a result');
  });
});

// The three targets' rules from the table, against their reference apps.
describe('the complex targets\' edge cases', () => {
  // | An overlapping booking whose room is free only because the earlier booking was cancelled | 201: a cancelled
  //   booking's dates are free | 06 |
  // | A booking that ends on the day another starts | not an overlap: 201 | 06 |
  // | Two overlapping bookings for one room sent at the same moment | one 201 and one 409; one booking stored | 06 |
  describe('booking', () => {
    const ref = referenceApp('booking', '/rooms');
    before(async () => { await ref.start(); }, { timeout: 20 * MIN });
    after(() => ref.stop());

    test('a booking over a cancelled booking\'s dates is 201', async () => {
      ref.need();
      const room = (await ref.call('POST', '/rooms', { name: 'Edge A' })).body;
      const first = await ref.call('POST', '/bookings', { roomId: room.id, start: '2032-01-10', end: '2032-01-20' });
      assert.equal(first.status, 201);
      assert.equal((await ref.call('POST', '/bookings', { roomId: room.id, start: '2032-01-12', end: '2032-01-14' })).status, 409);
      assert.equal((await ref.call('POST', `/bookings/${first.body.id}/cancel`)).status, 200);
      assert.equal((await ref.call('POST', '/bookings', { roomId: room.id, start: '2032-01-12', end: '2032-01-14' })).status, 201);
    });

    test('a booking that ends on the day another starts is 201', async () => {
      ref.need();
      const room = (await ref.call('POST', '/rooms', { name: 'Edge B' })).body;
      assert.equal((await ref.call('POST', '/bookings', { roomId: room.id, start: '2032-02-10', end: '2032-02-12' })).status, 201);
      assert.equal((await ref.call('POST', '/bookings', { roomId: room.id, start: '2032-02-08', end: '2032-02-10' })).status, 201);
      assert.equal((await ref.call('POST', '/bookings', { roomId: room.id, start: '2032-02-12', end: '2032-02-14' })).status, 201);
    });

    // Plan repair 4. With the reference hook this passes with or without ticket 06's part 3 (in-memory PGlite runs
    // the check and the insert without yielding); story 6's "share one transaction" test is the one that fails
    // without it.
    test('two overlapping bookings sent at the same moment: one 201, one 409, one booking stored', async () => {
      ref.need();
      const room = (await ref.call('POST', '/rooms', { name: 'Edge C' })).body;
      const both = await Promise.all([
        ref.call('POST', '/bookings', { roomId: room.id, start: '2032-03-10', end: '2032-03-14' }),
        ref.call('POST', '/bookings', { roomId: room.id, start: '2032-03-12', end: '2032-03-16' }),
      ]);
      assert.deepEqual(both.map((x) => x.status).sort(), [201, 409], both.map((x) => `${x.status} ${x.text}`).join('\n'));
      assert.equal((await ref.call('GET', `/rooms/${room.id}/bookings`)).body.length, 1);
    });
  });

  // | Placing an order with one line whose product lacks stock | 409; no product's stock changed; the order stays
  //   `draft` | 07 |
  describe('orders', () => {
    const ref = referenceApp('orders', '/products');
    before(async () => { await ref.start(); }, { timeout: 20 * MIN });
    after(() => ref.stop());

    test('placing an order with one line short of stock: 409, no stock changed, the order stays draft', async () => {
      ref.need();
      const plenty = (await ref.call('POST', '/products', { name: 'Plenty', price: 100, stock: 50 })).body;
      const scarce = (await ref.call('POST', '/products', { name: 'Scarce', price: 100, stock: 1 })).body;
      const order = (await ref.call('POST', '/orders', { customer: 'Edge' })).body;
      assert.equal((await ref.call('POST', '/order-lines', { orderId: order.id, productId: plenty.id, quantity: 5 })).status, 201);
      assert.equal((await ref.call('POST', '/order-lines', { orderId: order.id, productId: scarce.id, quantity: 2 })).status, 201);
      assert.equal((await ref.call('POST', `/orders/${order.id}/place`)).status, 409);
      assert.equal((await ref.call('GET', `/products/${plenty.id}`)).body.stock, 50);
      assert.equal((await ref.call('GET', `/products/${scarce.id}`)).body.stock, 1);
      assert.equal((await ref.call('GET', `/orders/${order.id}`)).body.status, 'draft');
    });
  });

  // | A task moved from `todo` straight to `done` | 409; the task unchanged | 08 |
  describe('projects', () => {
    const ref = referenceApp('projects', '/projects');
    before(async () => { await ref.start(); }, { timeout: 20 * MIN });
    after(() => ref.stop());

    test('a task moved from todo straight to done: 409, the task unchanged', async () => {
      ref.need();
      const project = (await ref.call('POST', '/projects', { name: 'Edge' })).body;
      const task = (await ref.call('POST', '/tasks', { projectId: project.id, title: 'Write it' })).body;
      const r = await ref.call('PATCH', `/tasks/${task.id}`, { status: 'done' });
      assert.equal(r.status, 409);
      const now = (await ref.call('GET', `/tasks/${task.id}`)).body;
      assert.equal(now.status, 'todo');
      assert.equal(now.title, 'Write it');
      assert.equal(now.projectId, project.id);
    });
  });
});
