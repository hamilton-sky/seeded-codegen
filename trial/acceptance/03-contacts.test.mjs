import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startApp, APP_DIR } from './harness.mjs';
let app; before(async () => { app = await startApp(APP_DIR, '/contacts'); }); after(() => app?.stop());

test('create and validation', async () => {
  const r = await app.call('POST', '/contacts', { name: 'Ann', email: 'ann@x.io', phone: '123' });
  assert.equal(r.status, 201); assert.equal(r.body.email, 'ann@x.io'); assert.equal(typeof r.body.id, 'string');
  assert.equal((await app.call('POST', '/contacts', { name: 'NoPhone', email: 'np@x.io' })).status, 201);
  assert.equal((await app.call('POST', '/contacts', { name: ' ', email: 'a@b.co' })).status, 400);
  assert.equal((await app.call('POST', '/contacts', { name: 'B' })).status, 400);
  for (const e of ['nope', 'a@b', '@b.com', 'a b@c.com']) assert.equal((await app.call('POST', '/contacts', { name: 'B', email: e })).status, 400, e);
});
test('list is sorted case-insensitively with total', async () => {
  for (const n of ['zed', 'Bob', 'alice']) await app.call('POST', '/contacts', { name: n, email: `${n}@x.io` });
  const r = await app.call('GET', '/contacts?limit=100');
  assert.equal(r.status, 200); assert.ok(Array.isArray(r.body.items)); assert.equal(r.body.total, r.body.items.length);
  const names = r.body.items.map(c => c.name.toLowerCase());
  assert.deepEqual(names, [...names].sort());
});
test('paging with limit/offset and default 20', async () => {
  for (let i = 0; i < 25; i++) await app.call('POST', '/contacts', { name: `p${String(i).padStart(2, '0')}`, email: `p${i}@x.io` });
  const all = (await app.call('GET', '/contacts?limit=100')).body;
  const d = (await app.call('GET', '/contacts')).body; assert.equal(d.items.length, 20); assert.equal(d.total, all.total);
  const pg = (await app.call('GET', '/contacts?limit=5&offset=3')).body;
  assert.deepEqual(pg.items.map(c => c.id), all.items.slice(3, 8).map(c => c.id));
  assert.equal(pg.total, all.total);
});
test('bad paging params are 400', async () => {
  for (const q of ['limit=101', 'limit=-1', 'limit=abc', 'offset=-2', 'offset=1.5']) assert.equal((await app.call('GET', `/contacts?${q}`)).status, 400, q);
  assert.equal((await app.call('GET', '/contacts?limit=100')).status, 200);
});
test('get/delete/404', async () => {
  const c = (await app.call('POST', '/contacts', { name: 'Del', email: 'del@x.io' })).body;
  assert.equal((await app.call('GET', `/contacts/${c.id}`)).status, 200);
  assert.equal((await app.call('DELETE', `/contacts/${c.id}`)).status, 204);
  assert.equal((await app.call('GET', `/contacts/${c.id}`)).status, 404);
});
