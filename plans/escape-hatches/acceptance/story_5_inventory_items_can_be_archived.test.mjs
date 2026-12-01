// Story 5: Inventory items can be archived
// Needs network (the CLI runs `npm install`), /home/claude/.stepper-venv, the stepper checkout and the browser.
// The inventory app is generated the way accept:ui does it: targets/inventory/custom/ copied into a fresh
// folder, then `node dist/backend/build.js targets/inventory/spec.json <dir> --ui inventory`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  LONG, REPO, START, browse, generate, generatedOnce, lastLine, out, readJson, run, startApp, tempDir, uniq,
  withStepperLock,
} from './helpers.mjs';

const TARGET = join(REPO, 'targets', 'inventory');
const SPEC = join(TARGET, 'spec.json');
const CUSTOM = join(TARGET, 'custom');

/** The inventory --ui app with the committed custom file, generated once per file. */
const inventoryApp = () => generatedOnce('inventory', async () => {
  assert.ok(existsSync(SPEC), 'targets/inventory/spec.json should exist');
  assert.ok(existsSync(join(CUSTOM, 'src', 'server', 'item.custom.ts')), 'targets/inventory/custom/src/server/item.custom.ts should exist');
  const dir = join(tempDir('eh-inventory-'), 'app');
  cpSync(CUSTOM, dir, { recursive: true });
  return generate(SPEC, { dir, ui: 'inventory' });
});

async function withApp(fn) {
  const { dir } = await inventoryApp();
  const app = await startApp(dir);
  try { return await fn(app); } finally { app.stop(); }
}
async function makeItem(app, quantity = 5) {
  const r = await app.call('POST', '/items', { sku: uniq('SKU'), name: uniq('Item'), quantity });
  assert.equal(r.status, 201, `creating an item should answer 201; got ${r.status} ${r.text}`);
  return r.body;
}

// - [ ] `targets/inventory/requests.md` states the requirement; the inventory target is generated from
//       `targets/inventory/spec.json` (the old spec plus an `archived` field, the `archive` action and a
//       `beforeUpdate` hook) and its committed `targets/inventory/custom/src/server/item.custom.ts`.
//       `targets/inventory/target.json` is unchanged: its keys are still exactly `spec` and `acceptance`, and
//       `spec` still names `examples/http/inventory.spec.json`, which `npm run accept:backend` keeps using.
test('requests.md states archiving and targets/inventory/spec.json is the old spec plus archived, archive and beforeUpdate', () => {
  assert.match(readFileSync(join(TARGET, 'requests.md'), 'utf8'), /archiv/i, 'requests.md should state the archiving requirement');
  assert.ok(existsSync(SPEC), 'targets/inventory/spec.json should exist');
  const old = readJson(join(REPO, 'examples', 'http', 'inventory.spec.json')).resources[0];
  const now = readJson(SPEC).resources;
  assert.equal(now.length, 1, 'the spec should still have one resource');
  const item = now[0];
  for (const key of ['name', 'path', 'refs', 'operations', 'filters', 'counters']) assert.deepEqual(item[key], old[key], `${key} should be the old spec's`);
  for (const f of old.fields) assert.deepEqual(item.fields.find((x) => x.name === f.name), f, `field ${f.name} should be the old spec's`);
  const archived = item.fields.find((f) => f.name === 'archived');
  assert.ok(archived, 'the spec should add an archived field');
  assert.equal(archived.type, 'boolean', 'archived should be a boolean');
  assert.equal(item.fields.length, old.fields.length + 1, 'only archived should be added');
  assert.ok((item.actions ?? []).some((a) => a.name === 'archive'), 'the spec should declare the archive action');
  assert.ok((item.hooks ?? []).includes('beforeUpdate'), 'the spec should declare a beforeUpdate hook');
  assert.ok(existsSync(join(CUSTOM, 'src', 'server', 'item.custom.ts')), 'targets/inventory/custom/src/server/item.custom.ts should be committed');
});

test('target.json is unchanged and npm run accept:backend still uses it and prints 27 passed, 0 failed', LONG, async () => {
  assert.ok(existsSync(SPEC), 'targets/inventory/spec.json should exist (the UI spec lives beside target.json)');
  const then = spawnSync('git', ['-C', REPO, 'show', `${START}:targets/inventory/target.json`], { encoding: 'utf8' }).stdout;
  assert.equal(readFileSync(join(TARGET, 'target.json'), 'utf8'), then, 'target.json should be byte-identical to the start commit');
  const t = readJson(join(TARGET, 'target.json'));
  assert.deepEqual(Object.keys(t).sort(), ['acceptance', 'spec']);
  assert.equal(t.spec, 'examples/http/inventory.spec.json');
  const r = await run('npm', ['run', 'accept:backend']);
  assert.match(out(r), /27 passed, 0 failed/, `npm run accept:backend should print 27 passed, 0 failed; got:\n${out(r).slice(-3000)}`);
});

// - [ ] Over HTTP: `POST /items/<id>/archive` answers 200 with `"archived": true`; afterwards
//       `POST /items/<id>/adjust` answers 409 with an error message and the quantity is unchanged; adjusting an
//       item that is not archived still works as before.
test('over HTTP: archive answers 200 with archived true, then adjust answers 409 and the quantity stays', LONG, () => withApp(async (app) => {
  const it = await makeItem(app, 5);
  assert.equal(it.archived, false, 'a new item should not be archived');
  const a = await app.call('POST', `/items/${it.id}/archive`, {});
  assert.equal(a.status, 200, `archive should answer 200; got ${a.status} ${a.text}`);
  assert.equal(a.body.archived, true, 'archive should answer the row with "archived": true');
  for (const delta of [1, -1]) {
    const r = await app.call('POST', `/items/${it.id}/adjust`, { delta });
    assert.equal(r.status, 409, `adjusting an archived item should answer 409; got ${r.status} ${r.text}`);
    assert.ok(typeof r.body?.error === 'string' && r.body.error.length > 0, 'the 409 should carry an error message');
  }
  assert.equal((await app.call('GET', `/items/${it.id}`)).body.quantity, 5, 'the quantity should be unchanged');
}));

test('over HTTP: adjusting an item that is not archived still works as before', LONG, () => withApp(async (app) => {
  const it = await makeItem(app, 5);
  const up = await app.call('POST', `/items/${it.id}/adjust`, { delta: 3 });
  assert.equal(up.status, 200, up.text);
  assert.equal(up.body.quantity, 8);
  const below = await app.call('POST', `/items/${it.id}/adjust`, { delta: -9 });
  assert.equal(below.status, 409, 'going below 0 is still refused');
  assert.equal((await app.call('GET', `/items/${it.id}`)).body.quantity, 8);
  assert.equal((await app.call('POST', `/items/${it.id}/adjust`, { delta: 'x' })).status, 400, 'bad input is still 400');
}));

// - [ ] In the UI: the item's page has an `Archive` button; after it, the page shows Archived `Yes`, and the
//       adjust counter shows the 409's message and leaves the quantity unchanged.
test('in the UI: Archive, then the page shows Archived Yes and the adjust counter shows the 409\'s message', LONG, () => withApp(async (app) => {
  const it = await makeItem(app, 5);
  await browse(app.base, `
    go('/ui/items/${it.id}')
    detail = tid('items-detail')
    expect(detail).to_be_visible()
    page.get_by_role('button', name='Archive', exact=True).click()
    expect(detail).to_contain_text(re.compile(r'Archived\\s*Yes'))
    status, before = api('POST', '/items/${it.id}/adjust', {'delta': 1})
    data['message'] = before.get('error') if isinstance(before, dict) else None
    tid('items-counter-adjust-input').fill('2')
    tid('items-counter-adjust-button').click()
    expect(tid('items-alert')).to_contain_text(data['message'] or 'no message')
  `);
  assert.equal((await app.call('GET', `/items/${it.id}`)).body.quantity, 5, 'the quantity should be unchanged');
}));

// - [ ] `targets/inventory/workflows/inventory_archive.json`, written from `requests.md` only, checks both and
//       passes under `npm run accept:ui`; `inventory_stock.json` still passes.
test('inventory_archive.json checks the UI and HTTP, and it and inventory_stock.json pass', LONG, async () => {
  const wf = join(TARGET, 'workflows', 'inventory_archive.json');
  assert.ok(existsSync(wf), 'targets/inventory/workflows/inventory_archive.json should exist');
  const steps = JSON.stringify(readJson(wf).steps ?? []);
  assert.match(steps, /"inventory_action"/, 'the workflow should drive the Archive button with inventory_action');
  assert.match(steps, /"http_/, 'the workflow should check over HTTP too');
  const { dir } = await inventoryApp();
  const r = await withStepperLock(() => run(process.execPath, [join(REPO, 'trial', 'stepper.mjs'), 'run', '--sandbox', dir, wf, join(TARGET, 'workflows', 'inventory_stock.json')]));
  assert.equal(lastLine(r.stdout), '2 passed, 0 failed', `both inventory workflows should pass:\n${out(r).slice(-4000)}`);
  assert.equal(r.status, 0);
});
