import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../src/app.js';

let server;
let base;

before(async () => {
  server = createApp();
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  base = `http://127.0.0.1:${port}`;
});

after(async () => {
  await new Promise((resolve) => server.close(resolve));
});

async function call(method, path, body) {
  const init = { method, headers: {} };
  if (body !== undefined) {
    init.headers['Content-Type'] = 'application/json';
    init.body = typeof body === 'string' ? body : JSON.stringify(body);
  }
  const res = await fetch(base + path, init);
  const text = await res.text();
  const json = text ? JSON.parse(text) : undefined;
  return { status: res.status, body: json, headers: res.headers };
}

async function makeAuthor(name = 'Ada') {
  const res = await call('POST', '/authors', { name });
  assert.equal(res.status, 201);
  return res.body;
}

async function makePost(authorId, overrides = {}) {
  const res = await call('POST', '/posts', {
    authorId,
    title: 'Title',
    body: 'Body',
    ...overrides,
  });
  assert.equal(res.status, 201);
  return res.body;
}

// ---- Authors ----

test('POST /authors creates an author with a server-chosen string id', async () => {
  const res = await call('POST', '/authors', { name: 'Grace' });
  assert.equal(res.status, 201);
  assert.equal(typeof res.body.id, 'string');
  assert.ok(res.body.id.length > 0);
  assert.equal(res.body.name, 'Grace');
});

test('POST /authors ignores a client-supplied id', async () => {
  const res = await call('POST', '/authors', { id: 'mine', name: 'Linus' });
  assert.equal(res.status, 201);
  assert.notEqual(res.body.id, 'mine');
});

test('POST /authors rejects missing or invalid name with 400', async () => {
  for (const body of [{}, { name: '' }, { name: '   ' }, { name: 42 }]) {
    const res = await call('POST', '/authors', body);
    assert.equal(res.status, 400, JSON.stringify(body));
    assert.equal(typeof res.body.error, 'string');
  }
});

test('POST /authors rejects malformed JSON with 400 JSON error', async () => {
  const res = await call('POST', '/authors', '{not json');
  assert.equal(res.status, 400);
  assert.equal(typeof res.body.error, 'string');
});

test('GET /authors lists authors', async () => {
  const a = await makeAuthor('List Author');
  const res = await call('GET', '/authors');
  assert.equal(res.status, 200);
  assert.ok(Array.isArray(res.body));
  assert.ok(res.body.some((x) => x.id === a.id));
});

test('GET /authors/:id returns the author or 404', async () => {
  const a = await makeAuthor('Get Author');
  const ok = await call('GET', `/authors/${a.id}`);
  assert.equal(ok.status, 200);
  assert.deepEqual(ok.body, a);

  const missing = await call('GET', '/authors/does-not-exist');
  assert.equal(missing.status, 404);
  assert.equal(typeof missing.body.error, 'string');
});

test('DELETE /authors/:id returns 404 for unknown id', async () => {
  const res = await call('DELETE', '/authors/nope');
  assert.equal(res.status, 404);
});

test('DELETE /authors/:id returns 204 when author has no posts', async () => {
  const a = await makeAuthor('Lonely');
  const res = await call('DELETE', `/authors/${a.id}`);
  assert.equal(res.status, 204);
  assert.equal((await call('GET', `/authors/${a.id}`)).status, 404);
});

test('DELETE /authors/:id returns 409 when author still has posts', async () => {
  const a = await makeAuthor('Busy');
  const p = await makePost(a.id);
  const res = await call('DELETE', `/authors/${a.id}`);
  assert.equal(res.status, 409);
  assert.equal(typeof res.body.error, 'string');
  // Author and post must still exist.
  assert.equal((await call('GET', `/authors/${a.id}`)).status, 200);
  assert.equal((await call('GET', `/posts/${p.id}`)).status, 200);
});

test('DELETE author succeeds after its posts are deleted', async () => {
  const a = await makeAuthor('Cleanup');
  const p = await makePost(a.id);
  assert.equal((await call('DELETE', `/authors/${a.id}`)).status, 409);
  assert.equal((await call('DELETE', `/posts/${p.id}`)).status, 204);
  assert.equal((await call('DELETE', `/authors/${a.id}`)).status, 204);
});

test('GET /authors/:id/posts lists that author\'s posts only', async () => {
  const a = await makeAuthor('Writer A');
  const b = await makeAuthor('Writer B');
  const pa = await makePost(a.id, { title: 'A1' });
  await makePost(b.id, { title: 'B1' });

  const res = await call('GET', `/authors/${a.id}/posts`);
  assert.equal(res.status, 200);
  assert.deepEqual(res.body.map((p) => p.id), [pa.id]);
});

test('GET /authors/:id/posts returns [] for author with no posts', async () => {
  const a = await makeAuthor('Silent');
  const res = await call('GET', `/authors/${a.id}/posts`);
  assert.equal(res.status, 200);
  assert.deepEqual(res.body, []);
});

test('GET /authors/:id/posts returns 404 for unknown author', async () => {
  const res = await call('GET', '/authors/ghost/posts');
  assert.equal(res.status, 404);
});

// ---- Posts ----

test('POST /posts creates a post with published defaulting to false', async () => {
  const a = await makeAuthor('Poster');
  const res = await call('POST', '/posts', { authorId: a.id, title: 'Hi', body: 'There' });
  assert.equal(res.status, 201);
  assert.equal(typeof res.body.id, 'string');
  assert.equal(res.body.authorId, a.id);
  assert.equal(res.body.title, 'Hi');
  assert.equal(res.body.body, 'There');
  assert.equal(res.body.published, false);
});

test('POST /posts accepts published: true', async () => {
  const a = await makeAuthor('Publisher');
  const p = await makePost(a.id, { published: true });
  assert.equal(p.published, true);
});

test('POST /posts returns 400 when author does not exist', async () => {
  const res = await call('POST', '/posts', { authorId: 'nobody', title: 'T', body: 'B' });
  assert.equal(res.status, 400);
  assert.equal(typeof res.body.error, 'string');
});

test('POST /posts validates required fields and types with 400', async () => {
  const a = await makeAuthor('Validator');
  const bad = [
    {},
    { authorId: a.id, body: 'B' },
    { authorId: a.id, title: 'T' },
    { authorId: a.id, title: '', body: 'B' },
    { authorId: a.id, title: 'T', body: '' },
    { authorId: a.id, title: 'T', body: 'B', published: 'yes' },
    { authorId: a.id, title: 'T', body: 'B', published: null },
    { authorId: 123, title: 'T', body: 'B' },
  ];
  for (const body of bad) {
    const res = await call('POST', '/posts', body);
    assert.equal(res.status, 400, JSON.stringify(body));
  }
});

test('GET /posts/:id returns the post or 404', async () => {
  const a = await makeAuthor('Fetcher');
  const p = await makePost(a.id);
  const ok = await call('GET', `/posts/${p.id}`);
  assert.equal(ok.status, 200);
  assert.deepEqual(ok.body, p);
  assert.equal((await call('GET', '/posts/missing')).status, 404);
});

test('PATCH /posts/:id updates provided fields only', async () => {
  const a = await makeAuthor('Patcher');
  const p = await makePost(a.id, { title: 'Old', body: 'Old body' });
  const res = await call('PATCH', `/posts/${p.id}`, { title: 'New', published: true });
  assert.equal(res.status, 200);
  assert.equal(res.body.id, p.id);
  assert.equal(res.body.title, 'New');
  assert.equal(res.body.body, 'Old body');
  assert.equal(res.body.published, true);

  const again = await call('GET', `/posts/${p.id}`);
  assert.deepEqual(again.body, res.body);
});

test('PATCH /posts/:id validates input and returns 404 for unknown post', async () => {
  const a = await makeAuthor('PatchValidator');
  const p = await makePost(a.id);
  assert.equal((await call('PATCH', `/posts/${p.id}`, { published: 'no' })).status, 400);
  assert.equal((await call('PATCH', `/posts/${p.id}`, { title: '' })).status, 400);
  assert.equal((await call('PATCH', `/posts/${p.id}`, { authorId: 'nobody' })).status, 400);
  assert.equal((await call('PATCH', '/posts/missing', { title: 'x' })).status, 404);
});

test('PATCH /posts/:id can move a post to another existing author', async () => {
  const a = await makeAuthor('From');
  const b = await makeAuthor('To');
  const p = await makePost(a.id);
  const res = await call('PATCH', `/posts/${p.id}`, { authorId: b.id });
  assert.equal(res.status, 200);
  assert.equal(res.body.authorId, b.id);
});

test('DELETE /posts/:id returns 204 then 404', async () => {
  const a = await makeAuthor('Deleter');
  const p = await makePost(a.id);
  assert.equal((await call('DELETE', `/posts/${p.id}`)).status, 204);
  assert.equal((await call('GET', `/posts/${p.id}`)).status, 404);
  assert.equal((await call('DELETE', `/posts/${p.id}`)).status, 404);
});

test('GET /posts lists all posts and ?published=true filters', async () => {
  const a = await makeAuthor('Filter');
  const pub = await makePost(a.id, { published: true });
  const draft = await makePost(a.id, { published: false });

  const all = await call('GET', '/posts');
  assert.equal(all.status, 200);
  const allIds = all.body.map((p) => p.id);
  assert.ok(allIds.includes(pub.id));
  assert.ok(allIds.includes(draft.id));

  const onlyPub = await call('GET', '/posts?published=true');
  assert.equal(onlyPub.status, 200);
  assert.ok(onlyPub.body.every((p) => p.published === true));
  const pubIds = onlyPub.body.map((p) => p.id);
  assert.ok(pubIds.includes(pub.id));
  assert.ok(!pubIds.includes(draft.id));

  const onlyDrafts = await call('GET', '/posts?published=false');
  assert.equal(onlyDrafts.status, 200);
  assert.ok(onlyDrafts.body.every((p) => p.published === false));

  assert.equal((await call('GET', '/posts?published=maybe')).status, 400);
});

// ---- Routing ----

test('unknown routes return 404 JSON', async () => {
  const res = await call('GET', '/nothing/here');
  assert.equal(res.status, 404);
  assert.equal(typeof res.body.error, 'string');
});

test('wrong method on a known route returns 405 with Allow header', async () => {
  const res = await call('PUT', '/posts');
  assert.equal(res.status, 405);
  assert.ok(res.headers.get('allow').includes('GET'));
});
