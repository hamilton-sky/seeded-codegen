'use strict';

const { test, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const { createServer, _items, _skuIndex } = require('../src/server');

let server;
let base;

async function call(method, path, body, rawBody) {
  const init = { method, headers: {} };
  if (rawBody !== undefined) {
    init.body = rawBody;
    init.headers['Content-Type'] = 'application/json';
  } else if (body !== undefined) {
    init.body = JSON.stringify(body);
    init.headers['Content-Type'] = 'application/json';
  }
  const res = await fetch(base + path, init);
  const text = await res.text();
  const json = text ? JSON.parse(text) : undefined;
  return { status: res.status, body: json };
}

before(async () => {
  server = createServer();
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  base = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
  await new Promise((resolve) => server.close(resolve));
});

beforeEach(() => {
  _items.clear();
  _skuIndex.clear();
});

test('POST /items creates an item with defaulted quantity', async () => {
  const r = await call('POST', '/items', { sku: 'A-1', name: 'Widget' });
  assert.equal(r.status, 201);
  assert.equal(typeof r.body.id, 'string');
  assert.equal(r.body.sku, 'A-1');
  assert.equal(r.body.name, 'Widget');
  assert.equal(r.body.quantity, 0);
});

test('POST /items accepts an explicit quantity', async () => {
  const r = await call('POST', '/items', { sku: 'A-2', name: 'Gadget', quantity: 5 });
  assert.equal(r.status, 201);
  assert.equal(r.body.quantity, 5);
});

test('POST /items rejects duplicate sku with 409', async () => {
  await call('POST', '/items', { sku: 'DUP', name: 'One' });
  const r = await call('POST', '/items', { sku: 'DUP', name: 'Two' });
  assert.equal(r.status, 409);
  assert.equal(typeof r.body.error, 'string');
});

test('POST /items validates required fields and quantity with 400', async () => {
  assert.equal((await call('POST', '/items', { name: 'x' })).status, 400);
  assert.equal((await call('POST', '/items', { sku: 'x' })).status, 400);
  assert.equal((await call('POST', '/items', { sku: '', name: 'x' })).status, 400);
  assert.equal((await call('POST', '/items', { sku: 's', name: 'x', quantity: -1 })).status, 400);
  assert.equal((await call('POST', '/items', { sku: 's', name: 'x', quantity: 1.5 })).status, 400);
  assert.equal((await call('POST', '/items', { sku: 's', name: 'x', quantity: '3' })).status, 400);
});

test('POST /items rejects malformed JSON and non-object bodies with 400', async () => {
  const bad = await call('POST', '/items', undefined, '{not json');
  assert.equal(bad.status, 400);
  assert.equal(typeof bad.body.error, 'string');
  assert.equal((await call('POST', '/items', undefined, '[]')).status, 400);
  assert.equal((await call('POST', '/items', undefined, 'null')).status, 400);
});

test('GET /items lists all items; GET /items/:id returns one or 404', async () => {
  const created = await call('POST', '/items', { sku: 'L-1', name: 'Listed' });
  const list = await call('GET', '/items');
  assert.equal(list.status, 200);
  assert.equal(list.body.length, 1);

  const one = await call('GET', `/items/${created.body.id}`);
  assert.equal(one.status, 200);
  assert.deepEqual(one.body, created.body);

  const missing = await call('GET', '/items/nope');
  assert.equal(missing.status, 404);
  assert.equal(typeof missing.body.error, 'string');
});

test('PATCH /items/:id updates name and quantity partially', async () => {
  const { body: item } = await call('POST', '/items', { sku: 'P-1', name: 'Old', quantity: 2 });

  const r1 = await call('PATCH', `/items/${item.id}`, { name: 'New' });
  assert.equal(r1.status, 200);
  assert.equal(r1.body.name, 'New');
  assert.equal(r1.body.quantity, 2);

  const r2 = await call('PATCH', `/items/${item.id}`, { quantity: 9 });
  assert.equal(r2.status, 200);
  assert.equal(r2.body.name, 'New');
  assert.equal(r2.body.quantity, 9);
});

test('PATCH rejects sku changes, bad values, and unknown ids', async () => {
  const { body: item } = await call('POST', '/items', { sku: 'P-2', name: 'x' });

  assert.equal((await call('PATCH', `/items/${item.id}`, { sku: 'other' })).status, 400);
  assert.equal((await call('PATCH', `/items/${item.id}`, { quantity: -4 })).status, 400);
  assert.equal((await call('PATCH', `/items/${item.id}`, { name: '' })).status, 400);
  assert.equal((await call('PATCH', '/items/nope', { name: 'y' })).status, 404);

  const unchanged = await call('GET', `/items/${item.id}`);
  assert.equal(unchanged.body.sku, 'P-2');
  assert.equal(unchanged.body.name, 'x');
});

test('DELETE /items/:id returns 204, then 404 and frees the sku', async () => {
  const { body: item } = await call('POST', '/items', { sku: 'D-1', name: 'Gone' });

  const del = await call('DELETE', `/items/${item.id}`);
  assert.equal(del.status, 204);
  assert.equal(del.body, undefined);

  assert.equal((await call('GET', `/items/${item.id}`)).status, 404);
  assert.equal((await call('DELETE', `/items/${item.id}`)).status, 404);

  const reuse = await call('POST', '/items', { sku: 'D-1', name: 'Again' });
  assert.equal(reuse.status, 201);
});

test('POST /items/:id/adjust adds and subtracts stock', async () => {
  const { body: item } = await call('POST', '/items', { sku: 'S-1', name: 'Stock', quantity: 10 });

  const up = await call('POST', `/items/${item.id}/adjust`, { delta: 5 });
  assert.equal(up.status, 200);
  assert.equal(up.body.quantity, 15);

  const down = await call('POST', `/items/${item.id}/adjust`, { delta: -15 });
  assert.equal(down.status, 200);
  assert.equal(down.body.quantity, 0);
});

test('adjust below zero returns 409 and leaves quantity unchanged', async () => {
  const { body: item } = await call('POST', '/items', { sku: 'S-2', name: 'Low', quantity: 3 });

  const r = await call('POST', `/items/${item.id}/adjust`, { delta: -4 });
  assert.equal(r.status, 409);
  assert.equal(typeof r.body.error, 'string');

  const after = await call('GET', `/items/${item.id}`);
  assert.equal(after.body.quantity, 3);
});

test('adjust rejects non-integer delta with 400 and unknown ids with 404', async () => {
  const { body: item } = await call('POST', '/items', { sku: 'S-3', name: 'Frac', quantity: 1 });

  assert.equal((await call('POST', `/items/${item.id}/adjust`, { delta: 1.5 })).status, 400);
  assert.equal((await call('POST', `/items/${item.id}/adjust`, { delta: '2' })).status, 400);
  assert.equal((await call('POST', `/items/${item.id}/adjust`, {})).status, 400);
  assert.equal((await call('POST', '/items/nope/adjust', { delta: 1 })).status, 404);

  assert.equal((await call('GET', `/items/${item.id}`)).body.quantity, 1);
});

test('unknown routes return 404 JSON and wrong methods return 405 JSON', async () => {
  const unknown = await call('GET', '/nothing');
  assert.equal(unknown.status, 404);
  assert.equal(typeof unknown.body.error, 'string');

  const wrong = await call('PUT', '/items');
  assert.equal(wrong.status, 405);
  assert.equal(typeof wrong.body.error, 'string');
});
