import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startApp, APP_DIR } from './harness.mjs';
let app; before(async () => { app = await startApp(APP_DIR, '/todos'); }); after(() => app?.stop());

test('create returns 201 with defaults', async () => {
  const r = await app.call('POST', '/todos', { title: 'milk' });
  assert.equal(r.status, 201); assert.equal(r.body.title, 'milk'); assert.equal(r.body.completed, false); assert.equal(typeof r.body.id, 'string');
});
test('blank or missing title is 400', async () => {
  assert.equal((await app.call('POST', '/todos', { title: '   ' })).status, 400);
  assert.equal((await app.call('POST', '/todos', {})).status, 400);
});
test('list and get', async () => {
  const c = (await app.call('POST', '/todos', { title: 'eggs' })).body;
  const l = await app.call('GET', '/todos'); assert.equal(l.status, 200); assert.ok(Array.isArray(l.body)); assert.ok(l.body.some(t => t.id === c.id));
  const g = await app.call('GET', `/todos/${c.id}`); assert.equal(g.status, 200); assert.equal(g.body.title, 'eggs');
});
test('unknown id is 404', async () => {
  assert.equal((await app.call('GET', '/todos/nope')).status, 404);
  assert.equal((await app.call('PUT', '/todos/nope', { title: 'x', completed: true })).status, 404);
  assert.equal((await app.call('DELETE', '/todos/nope')).status, 404);
});
test('put replaces; requires both fields', async () => {
  const c = (await app.call('POST', '/todos', { title: 'bread' })).body;
  const p = await app.call('PUT', `/todos/${c.id}`, { title: 'rye bread', completed: true });
  assert.equal(p.status, 200); assert.equal(p.body.title, 'rye bread'); assert.equal(p.body.completed, true);
  assert.equal((await app.call('PUT', `/todos/${c.id}`, { title: 'x' })).status, 400);
  assert.equal((await app.call('PUT', `/todos/${c.id}`, { completed: false })).status, 400);
});
test('delete returns 204 and removes', async () => {
  const c = (await app.call('POST', '/todos', { title: 'jam' })).body;
  assert.equal((await app.call('DELETE', `/todos/${c.id}`)).status, 204);
  assert.equal((await app.call('GET', `/todos/${c.id}`)).status, 404);
});
