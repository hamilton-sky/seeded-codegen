import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startApp, APP_DIR } from './harness.mjs';
let app; before(async () => { app = await startApp(APP_DIR, '/authors'); }); after(() => app?.stop());
const author = async (name = 'Ada') => (await app.call('POST', '/authors', { name })).body;

test('authors CRUD', async () => {
  const r = await app.call('POST', '/authors', { name: 'Ada' }); assert.equal(r.status, 201); assert.equal(typeof r.body.id, 'string');
  assert.equal((await app.call('POST', '/authors', {})).status, 400);
  assert.ok((await app.call('GET', '/authors')).body.some(a => a.id === r.body.id));
  assert.equal((await app.call('GET', `/authors/${r.body.id}`)).status, 200);
  assert.equal((await app.call('GET', '/authors/nope')).status, 404);
});
test('post needs an existing author and required fields', async () => {
  const a = await author();
  const p = await app.call('POST', '/posts', { authorId: a.id, title: 'T', body: 'B' });
  assert.equal(p.status, 201); assert.equal(p.body.published, false);
  assert.equal((await app.call('POST', '/posts', { authorId: 'ghost', title: 'T', body: 'B' })).status, 400);
  assert.equal((await app.call('POST', '/posts', { authorId: a.id, body: 'B' })).status, 400);
  assert.equal((await app.call('POST', '/posts', { authorId: a.id, title: 'T' })).status, 400);
});
test('published filter and patch', async () => {
  const a = await author();
  const p = (await app.call('POST', '/posts', { authorId: a.id, title: 'Draft', body: 'B' })).body;
  const pub = (await app.call('POST', '/posts', { authorId: a.id, title: 'Live', body: 'B', published: true })).body;
  const r = await app.call('GET', '/posts?published=true');
  assert.ok(r.body.some(x => x.id === pub.id)); assert.ok(!r.body.some(x => x.id === p.id)); assert.ok(r.body.every(x => x.published === true));
  const all = await app.call('GET', '/posts'); assert.ok(all.body.some(x => x.id === p.id));
  const u = await app.call('PATCH', `/posts/${p.id}`, { published: true }); assert.equal(u.status, 200); assert.equal(u.body.published, true); assert.equal(u.body.title, 'Draft');
});
test('author posts listing', async () => {
  const a = await author('Grace'); const b = await author('Linus');
  await app.call('POST', '/posts', { authorId: a.id, title: '1', body: 'x' });
  await app.call('POST', '/posts', { authorId: b.id, title: '2', body: 'x' });
  const r = await app.call('GET', `/authors/${a.id}/posts`);
  assert.equal(r.status, 200); assert.equal(r.body.length, 1); assert.equal(r.body[0].authorId, a.id);
  assert.equal((await app.call('GET', '/authors/nope/posts')).status, 404);
});
test('author deletion rules', async () => {
  const a = await author();
  const p = (await app.call('POST', '/posts', { authorId: a.id, title: 'T', body: 'B' })).body;
  assert.equal((await app.call('DELETE', `/authors/${a.id}`)).status, 409);
  assert.equal((await app.call('DELETE', `/posts/${p.id}`)).status, 204);
  assert.equal((await app.call('GET', `/posts/${p.id}`)).status, 404);
  assert.equal((await app.call('DELETE', `/authors/${a.id}`)).status, 204);
  assert.equal((await app.call('GET', `/authors/${a.id}`)).status, 404);
});
