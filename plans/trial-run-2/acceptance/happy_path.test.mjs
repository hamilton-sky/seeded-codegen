// Happy path: the steps of spec.md's happy path that a test can take from outside.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  BUILD_JS, DRIVER, MIN, REPO, existsSync, join, lines, node, readJson, stepperMjs, tail, tempDir, wiredTargets,
  workflowFiles, writeFileSync,
} from './helpers.mjs';

// 2. Ticket 02: `node trial/stepper.mjs validate --spec targets/inventory/spec.json --name inventory
//    targets/inventory/workflows/*.json` prints `2 valid, 0 invalid`.
test('step 2: stepper.mjs validate on inventory\'s spec and workflows prints "2 valid, 0 invalid"', { timeout: 15 * MIN }, async () => {
  const r = await stepperMjs(['validate', '--spec', 'targets/inventory/spec.json', '--name', 'inventory', ...workflowFiles('inventory')], { timeoutMs: 10 * MIN });
  assert.equal(r.status, 0, tail(r));
  assert.equal(lines(r.stdout.trim()).at(-1), '2 valid, 0 invalid');
});

// 4. Ticket 04: a seeded model's spec with a `checks` entry that misspells `store_id_as` gets back
//    `- checks[0] "smoke": steps[0].extra.store_ide_as: unknown_param: ...`. It then fixes the spelling, and the app is
//    written with `stepper-site/stepper/sites/todo/workflows/todo_check_smoke.json`.
test('step 4: a misspelled check param is sent back; once fixed, the app is written with todo_check_smoke.json', { timeout: 30 * MIN }, async () => {
  const dir = tempDir('tr2-happy-');
  const app = join(dir, 'app');
  const check = (key) => ({
    name: 'smoke', description: 'A todo added in the UI is listed over HTTP.',
    steps: [
      { action: 'todo_create', description: 'UI: add a todo', extra: { resource: 'todos', values: { Title: 'Buy milk' }, [key]: 'milk_id' } },
      { action: 'http_request', description: 'API: look it up', extra: { method: 'GET', path: '/todos/{{milk_id}}' } },
      { action: 'http_assert_status', description: 'API: it is there', extra: { expected: 200 } },
    ],
  });
  const spec = (key) => {
    const p = join(dir, `spec-${key}.json`);
    writeFileSync(p, JSON.stringify({ ...readJson(join(REPO, 'examples', 'http', 'todos.spec.json')), checks: [check(key)] }));
    return p;
  };
  const bad = await node(BUILD_JS, [spec('store_ide_as'), app, '--ui', 'todo'], { timeoutMs: 15 * MIN });
  assert.equal(bad.status, 2, tail(bad));
  assert.ok(lines(bad.stdout).some((l) => /^- checks\[0\] "smoke": steps\[0\]\.extra\.store_ide_as:? unknown_param: /.test(l)), bad.stdout);
  const good = await node(BUILD_JS, [spec('store_id_as'), app, '--ui', 'todo'], { timeoutMs: 15 * MIN });
  assert.equal(good.status, 0, tail(good));
  assert.ok(existsSync(join(app, 'stepper-site', 'stepper', 'sites', 'todo', 'workflows', 'todo_check_smoke.json')));
});

// 5. Ticket 05: `node trial/phase4/driver.mjs --validate` prints `validate: 6 workflows valid, 0 invalid` (9 once the
//    three new targets are wired, step 6).
test('step 5: driver.mjs --validate prints every wired workflow valid', { timeout: 20 * MIN }, async () => {
  const n = wiredTargets().reduce((s, t) => s + workflowFiles(t).length, 0);
  const r = await node(DRIVER, ['--validate'], { timeoutMs: 15 * MIN });
  assert.equal(r.status, 0, tail(r));
  assert.equal(lines(r.stdout.trim()).at(-1), `validate: ${n} workflows valid, 0 invalid`);
});
