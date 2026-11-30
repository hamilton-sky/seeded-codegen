'use strict';

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { createServer } = require('../server');

let server;
let base;

before(async () => {
  server = createServer();
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  base = `http://127.0.0.1:${port}`;
});

after(() => new Promise((resolve) => server.close(resolve)));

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
  return { status: res.status, text, json: text ? JSON.parse(text) : undefined };
}

test('POST /todos creates a todo with completed=false', async () => {
  const r = await call('POST', '/todos', { title: 'buy milk' });
  assert.equal(r.status, 201);
  assert.equal(typeof r.json.id, 'string');
  assert.equal(r.json.title, 'buy milk');
  assert.equal(r.json.completed, false);
});

test('POST /todos rejects missing, blank, and non-string titles with 400', async () => {
  for (const body of [{}, { title: '' }, { title: '   ' }, { title: 42 }, [], null]) {
    const r = await call('POST', '/todos', body);
    assert.equal(r.status, 400, JSON.stringify(body));
    assert.equal(typeof r.json.error, 'string');
  }
});

test('POST /todos rejects invalid JSON with 400', async () => {
  const r = await call('POST', '/todos', undefined, '{not json');
  assert.equal(r.status, 400);
  assert.equal(typeof r.json.error, 'string');
});

test('GET /todos lists todos and GET /todos/:id gets one', async () => {
  const created = await call('POST', '/todos', { title: 'listed' });
  const list = await call('GET', '/todos');
  assert.equal(list.status, 200);
  assert.ok(Array.isArray(list.json));
  assert.ok(list.json.some((t) => t.id === created.json.id));

  const one = await call('GET', `/todos/${created.json.id}`);
  assert.equal(one.status, 200);
  assert.deepEqual(one.json, created.json);
});

test('unknown id returns 404 on GET, PUT and DELETE', async () => {
  assert.equal((await call('GET', '/todos/nope')).status, 404);
  assert.equal((await call('PUT', '/todos/nope', { title: 'x', completed: true })).status, 404);
  assert.equal((await call('DELETE', '/todos/nope')).status, 404);
});

test('PUT /todos/:id replaces title and completed', async () => {
  const created = await call('POST', '/todos', { title: 'old' });
  const r = await call('PUT', `/todos/${created.json.id}`, { title: 'new', completed: true });
  assert.equal(r.status, 200);
  assert.deepEqual(r.json, { id: created.json.id, title: 'new', completed: true });

  const again = await call('GET', `/todos/${created.json.id}`);
  assert.deepEqual(again.json, r.json);
});

test('PUT requires both title and completed', async () => {
  const created = await call('POST', '/todos', { title: 'needs fields' });
  const path = `/todos/${created.json.id}`;
  assert.equal((await call('PUT', path, { title: 'x' })).status, 400);
  assert.equal((await call('PUT', path, { completed: true })).status, 400);
  assert.equal((await call('PUT', path, { title: '  ', completed: true })).status, 400);
  assert.equal((await call('PUT', path, { title: 'x', completed: 'yes' })).status, 400);
});

test('DELETE /todos/:id returns 204 and removes the todo', async () => {
  const created = await call('POST', '/todos', { title: 'bye' });
  const path = `/todos/${created.json.id}`;
  const r = await call('DELETE', path);
  assert.equal(r.status, 204);
  assert.equal(r.text, '');
  assert.equal((await call('GET', path)).status, 404);
});

test('unknown routes return 404 JSON', async () => {
  const r = await call('GET', '/nope');
  assert.equal(r.status, 404);
  assert.equal(typeof r.json.error, 'string');
});
