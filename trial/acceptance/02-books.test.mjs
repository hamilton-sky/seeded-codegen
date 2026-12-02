import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startApp, APP_DIR } from './harness.mjs';
let app; before(async () => { app = await startApp(APP_DIR, '/books'); }); after(() => app?.stop());
const book = (o = {}) => ({ title: 'Dune', author: 'Herbert', isbn: String(Math.random()), price: 9.5, ...o });

test('create returns 201', async () => {
  const r = await app.call('POST', '/books', book());
  assert.equal(r.status, 201); assert.equal(r.body.author, 'Herbert'); assert.equal(r.body.price, 9.5); assert.equal(typeof r.body.id, 'string');
});
test('missing fields or negative price is 400', async () => {
  for (const k of ['title', 'author', 'isbn', 'price']) { const b = book(); delete b[k]; assert.equal((await app.call('POST', '/books', b)).status, 400, k); }
  assert.equal((await app.call('POST', '/books', book({ price: -1 }))).status, 400);
  assert.equal((await app.call('POST', '/books', book({ price: 0 }))).status, 201);
});
test('duplicate isbn is 409', async () => {
  assert.equal((await app.call('POST', '/books', book({ isbn: 'dup-1' }))).status, 201);
  assert.equal((await app.call('POST', '/books', book({ isbn: 'dup-1' }))).status, 409);
});
test('filter by author', async () => {
  await app.call('POST', '/books', book({ author: 'Le Guin' }));
  const r = await app.call('GET', '/books?author=Le%20Guin');
  assert.equal(r.status, 200); assert.ok(r.body.length >= 1); assert.ok(r.body.every(b => b.author === 'Le Guin'));
  const all = await app.call('GET', '/books'); assert.ok(all.body.length > r.body.length);
});
test('patch partial, validates, keeps isbn unique', async () => {
  const a = (await app.call('POST', '/books', book({ isbn: 'p-a' }))).body;
  await app.call('POST', '/books', book({ isbn: 'p-b' }));
  const p = await app.call('PATCH', `/books/${a.id}`, { price: 12 });
  assert.equal(p.status, 200); assert.equal(p.body.price, 12); assert.equal(p.body.title, 'Dune');
  assert.equal((await app.call('PATCH', `/books/${a.id}`, { price: -3 })).status, 400);
  assert.equal((await app.call('PATCH', `/books/${a.id}`, { isbn: 'p-b' })).status, 409);
  assert.equal((await app.call('PATCH', `/books/${a.id}`, { isbn: 'p-a' })).status, 200);
});
test('get/delete and 404s', async () => {
  const a = (await app.call('POST', '/books', book())).body;
  assert.equal((await app.call('GET', `/books/${a.id}`)).status, 200);
  assert.equal((await app.call('DELETE', `/books/${a.id}`)).status, 204);
  assert.equal((await app.call('GET', `/books/${a.id}`)).status, 404);
  assert.equal((await app.call('PATCH', '/books/nope', { price: 1 })).status, 404);
});
