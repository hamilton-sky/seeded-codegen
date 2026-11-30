'use strict';

const { test, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const { createApp } = require('../src/app');

// Fresh server and empty store for each test.
let currentServer;
let base;
beforeEach(async () => {
  currentServer = createApp();
  await new Promise((resolve) => currentServer.listen(0, '127.0.0.1', resolve));
  base = `http://127.0.0.1:${currentServer.address().port}`;
});
afterEach(() => new Promise((resolve) => currentServer.close(resolve)));

async function call(method, path, body, rawBody) {
  const opts = { method, headers: {} };
  if (rawBody !== undefined) {
    opts.body = rawBody;
    opts.headers['Content-Type'] = 'application/json';
  } else if (body !== undefined) {
    opts.body = JSON.stringify(body);
    opts.headers['Content-Type'] = 'application/json';
  }
  const res = await fetch(base + path, opts);
  const text = await res.text();
  let json;
  if (text) json = JSON.parse(text);
  return { status: res.status, body: json };
}

async function createItem(fields = {}) {
  const r = await call('POST', '/items', { sku: 'SKU-1', name: 'Widget', ...fields });
  assert.equal(r.status, 201);
  return r.body;
}

test('POST /items creates an item with defaults and returns 201', async () => {
  const r = await call('POST', '/items', { sku: 'A-1', name: 'Bolt' });
  assert.equal(r.status, 201);
  assert.equal(typeof r.body.id, 'string');
  assert.equal(r.body.sku, 'A-1');
  assert.equal(r.body.name, 'Bolt');
  assert.equal(r.body.quantity, 0);
});

test('POST /items accepts an explicit quantity', async () => {
  const item = await createItem({ sku: 'Q', quantity: 7 });
  assert.equal(item.quantity, 7);
});

test('POST /items rejects missing or invalid sku/name with 400', async () => {
  assert.equal((await call('POST', '/items', { name: 'x' })).status, 400);
  assert.equal((await call('POST', '/items', { sku: 'x' })).status, 400);
  assert.equal((await call('POST', '/items', { sku: '', name: 'x' })).status, 400);
  assert.equal((await call('POST', '/items', { sku: 5, name: 'x' })).status, 400);
  assert.equal((await call('POST', '/items', { sku: 'x', name: 5 })).status, 400);
});

test('POST /items rejects invalid quantity with 400', async () => {
  for (const quantity of [-1, 1.5, '3', null, true]) {
    const r = await call('POST', '/items', { sku: `q-${String(quantity)}`, name: 'x', quantity });
    assert.equal(r.status, 400, `quantity ${JSON.stringify(quantity)} should be 400`);
    assert.equal(typeof r.body.error, 'string');
  }
});

test('POST /items returns 409 for a duplicate sku', async () => {
  await createItem({ sku: 'DUP' });
  const r = await call('POST', '/items', { sku: 'DUP', name: 'Other' });
  assert.equal(r.status, 409);
  assert.equal(typeof r.body.error, 'string');
});

test('POST /items with malformed JSON returns 400 JSON error', async () => {
  const r = await call('POST', '/items', undefined, '{not json');
  assert.equal(r.status, 400);
  assert.equal(typeof r.body.error, 'string');
});

test('GET /items lists all items', async () => {
  await createItem({ sku: 'L1' });
  await createItem({ sku: 'L2' });
  const r = await call('GET', '/items');
  assert.equal(r.status, 200);
  assert.ok(Array.isArray(r.body));
  assert.deepEqual(r.body.map((i) => i.sku).sort(), ['L1', 'L2']);
});

test('GET /items/:id returns the item, 404 when unknown', async () => {
  const item = await createItem();
  const ok = await call('GET', `/items/${item.id}`);
  assert.equal(ok.status, 200);
  assert.deepEqual(ok.body, item);

  const missing = await call('GET', '/items/does-not-exist');
  assert.equal(missing.status, 404);
  assert.equal(typeof missing.body.error, 'string');
});

test('PATCH /items/:id updates name and quantity', async () => {
  const item = await createItem();
  const r = await call('PATCH', `/items/${item.id}`, { name: 'Renamed', quantity: 12 });
  assert.equal(r.status, 200);
  assert.equal(r.body.name, 'Renamed');
  assert.equal(r.body.quantity, 12);
  assert.equal(r.body.sku, item.sku);

  const again = await call('GET', `/items/${item.id}`);
  assert.equal(again.body.name, 'Renamed');
  assert.equal(again.body.quantity, 12);
});

test('PATCH /items/:id allows partial updates', async () => {
  const item = await createItem({ quantity: 4 });
  const r = await call('PATCH', `/items/${item.id}`, { name: 'Only name' });
  assert.equal(r.body.name, 'Only name');
  assert.equal(r.body.quantity, 4);
});

test('PATCH /items/:id rejects sku with 400', async () => {
  const item = await createItem();
  const r = await call('PATCH', `/items/${item.id}`, { sku: 'NEW' });
  assert.equal(r.status, 400);
  const unchanged = await call('GET', `/items/${item.id}`);
  assert.equal(unchanged.body.sku, item.sku);
});

test('PATCH /items/:id validates fields with 400 and 404 for unknown id', async () => {
  const item = await createItem();
  assert.equal((await call('PATCH', `/items/${item.id}`, { quantity: -2 })).status, 400);
  assert.equal((await call('PATCH', `/items/${item.id}`, { quantity: 2.5 })).status, 400);
  assert.equal((await call('PATCH', `/items/${item.id}`, { name: '' })).status, 400);
  assert.equal((await call('PATCH', '/items/nope', { name: 'x' })).status, 404);
});

test('DELETE /items/:id returns 204 and then 404', async () => {
  const item = await createItem();
  const r = await call('DELETE', `/items/${item.id}`);
  assert.equal(r.status, 204);
  assert.equal((await call('GET', `/items/${item.id}`)).status, 404);
  assert.equal((await call('DELETE', `/items/${item.id}`)).status, 404);
});

test('DELETE frees the sku for reuse', async () => {
  const item = await createItem({ sku: 'REUSE' });
  await call('DELETE', `/items/${item.id}`);
  const r = await call('POST', '/items', { sku: 'REUSE', name: 'New' });
  assert.equal(r.status, 201);
});

test('POST /items/:id/adjust adds a positive or negative delta', async () => {
  const item = await createItem({ quantity: 5 });
  const up = await call('POST', `/items/${item.id}/adjust`, { delta: 3 });
  assert.equal(up.status, 200);
  assert.equal(up.body.quantity, 8);
  assert.equal(up.body.id, item.id);

  const down = await call('POST', `/items/${item.id}/adjust`, { delta: -8 });
  assert.equal(down.status, 200);
  assert.equal(down.body.quantity, 0);
});

test('adjust returns 409 and leaves quantity unchanged when result would be negative', async () => {
  const item = await createItem({ quantity: 2 });
  const r = await call('POST', `/items/${item.id}/adjust`, { delta: -3 });
  assert.equal(r.status, 409);
  assert.equal(typeof r.body.error, 'string');
  const after = await call('GET', `/items/${item.id}`);
  assert.equal(after.body.quantity, 2);
});

test('adjust rejects non-integer delta with 400', async () => {
  const item = await createItem({ quantity: 2 });
  for (const delta of [1.5, '2', null, undefined, true]) {
    const r = await call('POST', `/items/${item.id}/adjust`, { delta });
    assert.equal(r.status, 400, `delta ${JSON.stringify(delta)} should be 400`);
  }
  assert.equal((await call('GET', `/items/${item.id}`)).body.quantity, 2);
});

test('adjust returns 404 for unknown id', async () => {
  const r = await call('POST', '/items/nope/adjust', { delta: 1 });
  assert.equal(r.status, 404);
});

test('unknown routes return 404 JSON', async () => {
  const r = await call('GET', '/nothing-here');
  assert.equal(r.status, 404);
  assert.equal(typeof r.body.error, 'string');
});
