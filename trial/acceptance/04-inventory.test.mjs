import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startApp, APP_DIR } from './harness.mjs';
let app; before(async () => { app = await startApp(APP_DIR, '/items'); }); after(() => app?.stop());
let n = 0; const sku = () => `SKU-${++n}`;

test('create, default quantity, validation', async () => {
  const r = await app.call('POST', '/items', { sku: sku(), name: 'bolt' });
  assert.equal(r.status, 201); assert.equal(r.body.quantity, 0); assert.equal(typeof r.body.id, 'string');
  assert.equal((await app.call('POST', '/items', { name: 'x' })).status, 400);
  assert.equal((await app.call('POST', '/items', { sku: sku() })).status, 400);
  assert.equal((await app.call('POST', '/items', { sku: sku(), name: 'x', quantity: -1 })).status, 400);
  assert.equal((await app.call('POST', '/items', { sku: sku(), name: 'x', quantity: 1.5 })).status, 400);
});
test('duplicate sku is 409', async () => {
  assert.equal((await app.call('POST', '/items', { sku: 'DUP', name: 'a' })).status, 201);
  assert.equal((await app.call('POST', '/items', { sku: 'DUP', name: 'b' })).status, 409);
});
test('patch name/quantity; sku cannot change', async () => {
  const it = (await app.call('POST', '/items', { sku: sku(), name: 'nut', quantity: 3 })).body;
  const p = await app.call('PATCH', `/items/${it.id}`, { quantity: 7 });
  assert.equal(p.status, 200); assert.equal(p.body.quantity, 7); assert.equal(p.body.name, 'nut');
  assert.equal((await app.call('PATCH', `/items/${it.id}`, { sku: 'NEW' })).status, 400);
  assert.equal((await app.call('PATCH', `/items/${it.id}`, { quantity: -2 })).status, 400);
});
test('adjust stock', async () => {
  const it = (await app.call('POST', '/items', { sku: sku(), name: 'gear', quantity: 5 })).body;
  const up = await app.call('POST', `/items/${it.id}/adjust`, { delta: 3 }); assert.equal(up.status, 200); assert.equal(up.body.quantity, 8);
  const dn = await app.call('POST', `/items/${it.id}/adjust`, { delta: -8 }); assert.equal(dn.status, 200); assert.equal(dn.body.quantity, 0);
  assert.equal((await app.call('POST', `/items/${it.id}/adjust`, { delta: -1 })).status, 409);
  assert.equal((await app.call('GET', `/items/${it.id}`)).body.quantity, 0);
  assert.equal((await app.call('POST', `/items/${it.id}/adjust`, { delta: 1.5 })).status, 400);
  assert.equal((await app.call('POST', `/items/${it.id}/adjust`, { delta: '2' })).status, 400);
  assert.equal((await app.call('POST', '/items/nope/adjust', { delta: 1 })).status, 404);
});
test('list/get/delete', async () => {
  const it = (await app.call('POST', '/items', { sku: sku(), name: 'cog' })).body;
  assert.ok((await app.call('GET', '/items')).body.some(x => x.id === it.id));
  assert.equal((await app.call('DELETE', `/items/${it.id}`)).status, 204);
  assert.equal((await app.call('GET', `/items/${it.id}`)).status, 404);
});
