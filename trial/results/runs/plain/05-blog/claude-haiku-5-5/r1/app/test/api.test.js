'use strict';

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { createServer } = require('../server.js');

let server;
let base;

before(async () => {
  server = createServer();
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
  const json = text === '' ? null : JSON.parse(text);
  return { status: res.status, body: json, headers: res.headers };
}

async function makeAuthor(name = 'Ada') {
  const res = await call('POST', '/authors', { name });
  assert.equal(res.status, 201);
  return res.body;
}

async function makePost(authorId, extra = {}) {
  const res = await call('POST', '/posts', {
    authorId,
    title: 'Title',
    body: 'Body text',
    ...extra,
  });
  assert.equal(res.status, 201);
  return res.body;
}

test('author create, list, get', async () => {
  const author = await makeAuthor('Grace');
  assert.equal(typeof author.id, 'string');
  assert.equal(author.name, 'Grace');

  const list = await call('GET', '/authors');
  assert.equal(list.status, 200);
  assert.ok(list.body.some((a) => a.id === author.id));

  const got = await call('GET', `/authors/${author.id}`);
  assert.equal(got.status, 200);
  assert.deepEqual(got.body, author);
});

test('author validation and 404s', async () => {
  assert.equal((await call('POST', '/authors', {})).status, 400);
  assert.equal((await call('POST', '/authors', { name: '' })).status, 400);
  assert.equal((await call('POST', '/authors', { name: 42 })).status, 400);
  assert.equal((await call('POST', '/authors', '{bad json')).status, 400);
  assert.equal((await call('POST', '/authors', '[]')).status, 400);

  const missing = await call('GET', '/authors/does-not-exist');
  assert.equal(missing.status, 404);
  assert.equal(typeof missing.body.error, 'string');
  assert.equal((await call('GET', '/authors/does-not-exist/posts')).status, 404);
  assert.equal((await call('DELETE', '/authors/does-not-exist')).status, 404);
});

test('author delete: 409 when posts exist, 204 when none', async () => {
  const author = await makeAuthor('Linus');
  const post = await makePost(author.id);

  const blocked = await call('DELETE', `/authors/${author.id}`);
  assert.equal(blocked.status, 409);
  assert.equal(typeof blocked.body.error, 'string');
  assert.equal((await call('GET', `/authors/${author.id}`)).status, 200);

  assert.equal((await call('DELETE', `/posts/${post.id}`)).status, 204);

  const ok = await call('DELETE', `/authors/${author.id}`);
  assert.equal(ok.status, 204);
  assert.equal((await call('GET', `/authors/${author.id}`)).status, 404);
});

test('post create requires an existing author and valid fields', async () => {
  const author = await makeAuthor('Ken');

  const created = await call('POST', '/posts', {
    authorId: author.id,
    title: 'Hello',
    body: 'World',
  });
  assert.equal(created.status, 201);
  assert.equal(created.body.authorId, author.id);
  assert.equal(created.body.title, 'Hello');
  assert.equal(created.body.body, 'World');
  assert.equal(created.body.published, false);
  assert.equal(typeof created.body.id, 'string');

  const unknownAuthor = await call('POST', '/posts', {
    authorId: 'nope',
    title: 'T',
    body: 'B',
  });
  assert.equal(unknownAuthor.status, 400);

  assert.equal(
    (await call('POST', '/posts', { title: 'T', body: 'B' })).status,
    400,
    'authorId missing',
  );
  assert.equal(
    (await call('POST', '/posts', { authorId: author.id, body: 'B' })).status,
    400,
    'title missing',
  );
  assert.equal(
    (await call('POST', '/posts', { authorId: author.id, title: 'T' })).status,
    400,
    'body missing',
  );
  assert.equal(
    (
      await call('POST', '/posts', {
        authorId: author.id,
        title: 'T',
        body: 'B',
        published: 'yes',
      })
    ).status,
    400,
    'published not boolean',
  );
});

test('post create honours published flag', async () => {
  const author = await makeAuthor('Mary');
  const post = await makePost(author.id, { published: true });
  assert.equal(post.published, true);
});

test('get, patch, delete a post', async () => {
  const author = await makeAuthor('Barbara');
  const post = await makePost(author.id);

  const got = await call('GET', `/posts/${post.id}`);
  assert.equal(got.status, 200);
  assert.deepEqual(got.body, post);

  const patched = await call('PATCH', `/posts/${post.id}`, {
    title: 'New title',
    published: true,
  });
  assert.equal(patched.status, 200);
  assert.equal(patched.body.title, 'New title');
  assert.equal(patched.body.published, true);
  assert.equal(patched.body.body, post.body);
  assert.equal(patched.body.id, post.id);

  const bad = await call('PATCH', `/posts/${post.id}`, { title: '' });
  assert.equal(bad.status, 400);
  const badPub = await call('PATCH', `/posts/${post.id}`, { published: 'x' });
  assert.equal(badPub.status, 400);
  const badAuthor = await call('PATCH', `/posts/${post.id}`, { authorId: 'nope' });
  assert.equal(badAuthor.status, 400);

  // A rejected PATCH must not partially apply.
  const unchanged = await call('GET', `/posts/${post.id}`);
  assert.equal(unchanged.body.title, 'New title');

  assert.equal((await call('DELETE', `/posts/${post.id}`)).status, 204);
  assert.equal((await call('GET', `/posts/${post.id}`)).status, 404);
  assert.equal((await call('PATCH', `/posts/${post.id}`, { title: 'x' })).status, 404);
  assert.equal((await call('DELETE', `/posts/${post.id}`)).status, 404);
});

test('GET /posts lists all, and filters by published', async () => {
  const author = await makeAuthor('Donald');
  const draft = await makePost(author.id, { published: false });
  const live = await makePost(author.id, { published: true });

  const all = await call('GET', '/posts');
  assert.equal(all.status, 200);
  const allIds = all.body.map((p) => p.id);
  assert.ok(allIds.includes(draft.id));
  assert.ok(allIds.includes(live.id));

  const pub = await call('GET', '/posts?published=true');
  assert.equal(pub.status, 200);
  assert.ok(pub.body.every((p) => p.published === true));
  const pubIds = pub.body.map((p) => p.id);
  assert.ok(pubIds.includes(live.id));
  assert.ok(!pubIds.includes(draft.id));

  const unpub = await call('GET', '/posts?published=false');
  assert.equal(unpub.status, 200);
  assert.ok(unpub.body.every((p) => p.published === false));

  assert.equal((await call('GET', '/posts?published=maybe')).status, 400);
});

test('GET /authors/:id/posts lists only that author’s posts', async () => {
  const a = await makeAuthor('Edsger');
  const b = await makeAuthor('Alan');
  const aPost = await makePost(a.id, { published: true });
  const aDraft = await makePost(a.id);
  const bPost = await makePost(b.id, { published: true });

  const res = await call('GET', `/authors/${a.id}/posts`);
  assert.equal(res.status, 200);
  const ids = res.body.map((p) => p.id);
  assert.ok(ids.includes(aPost.id));
  assert.ok(ids.includes(aDraft.id));
  assert.ok(!ids.includes(bPost.id));
  assert.ok(res.body.every((p) => p.authorId === a.id));

  const pub = await call('GET', `/authors/${a.id}/posts?published=true`);
  assert.equal(pub.status, 200);
  assert.deepEqual(
    pub.body.map((p) => p.id),
    [aPost.id],
  );
});

test('unknown routes return a JSON 404', async () => {
  const res = await call('GET', '/nothing-here');
  assert.equal(res.status, 404);
  assert.equal(typeof res.body.error, 'string');
});
