import { test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { createApp } from '../src/app.js';

let server;
let base;

// Each test gets a fresh app (and so a fresh in-memory store).
beforeEach(async () => {
  server = createServer(createApp());
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  base = `http://127.0.0.1:${server.address().port}`;
});

afterEach(async () => {
  server.closeAllConnections();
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
  let json;
  try {
    json = text ? JSON.parse(text) : undefined;
  } catch {
    json = undefined;
  }
  return { status: res.status, text, json, headers: res.headers };
}

const ada = { name: 'Ada Lovelace', email: 'ada@example.com', phone: '555-0100' };

test('POST creates a contact with a server-chosen string id (201)', async () => {
  const r = await call('POST', '/contacts', ada);
  assert.equal(r.status, 201);
  assert.equal(typeof r.json.id, 'string');
  assert.equal(r.json.name, 'Ada Lovelace');
  assert.equal(r.json.email, 'ada@example.com');
  assert.equal(r.json.phone, '555-0100');
  assert.match(r.headers.get('content-type'), /application\/json/);
});

test('phone is optional', async () => {
  const r = await call('POST', '/contacts', { name: 'No Phone', email: 'a@b.co' });
  assert.equal(r.status, 201);
  assert.equal('phone' in r.json, false);
});

test('GET /contacts/:id returns the contact; unknown id is 404', async () => {
  const created = await call('POST', '/contacts', ada);
  const got = await call('GET', `/contacts/${created.json.id}`);
  assert.equal(got.status, 200);
  assert.deepEqual(got.json, created.json);

  const missing = await call('GET', '/contacts/does-not-exist');
  assert.equal(missing.status, 404);
  assert.equal(typeof missing.json.error, 'string');
});

test('DELETE removes a contact (204), then it is 404', async () => {
  const created = await call('POST', '/contacts', ada);
  const del = await call('DELETE', `/contacts/${created.json.id}`);
  assert.equal(del.status, 204);
  assert.equal(del.text, '');
  assert.equal((await call('GET', `/contacts/${created.json.id}`)).status, 404);
  assert.equal((await call('DELETE', `/contacts/${created.json.id}`)).status, 404);
});

test('validation: bad name, bad email, bad phone, bad JSON all return 400 with error', async () => {
  const bad = [
    { email: 'a@b.co' },
    { name: '   ', email: 'a@b.co' },
    { name: 42, email: 'a@b.co' },
    { name: 'X' },
    { name: 'X', email: 'not-an-email' },
    { name: 'X', email: 'a@b' },
    { name: 'X', email: 'a b@c.com' },
    { name: 'X', email: 'a@@b.com' },
    { name: 'X', email: 'a@b.co', phone: 5551234 },
  ];
  for (const body of bad) {
    const r = await call('POST', '/contacts', body);
    assert.equal(r.status, 400, JSON.stringify(body));
    assert.equal(typeof r.json.error, 'string');
  }
  const malformed = await call('POST', '/contacts', '{"name":');
  assert.equal(malformed.status, 400);
  assert.equal(typeof malformed.json.error, 'string');

  const array = await call('POST', '/contacts', '[]');
  assert.equal(array.status, 400);
});

test('GET /contacts: empty list, defaults, total', async () => {
  const r = await call('GET', '/contacts');
  assert.equal(r.status, 200);
  assert.deepEqual(r.json, { items: [], total: 0 });
});

test('GET /contacts sorts case-insensitively by name and pages', async () => {
  const names = ['carol', 'Alice', 'bob', 'Dave', 'alice2', 'Eve'];
  for (const name of names) {
    await call('POST', '/contacts', { name, email: `${name.toLowerCase()}@x.org` });
  }
  const all = await call('GET', '/contacts');
  assert.equal(all.json.total, 6);
  assert.deepEqual(
    all.json.items.map((c) => c.name),
    ['Alice', 'alice2', 'bob', 'carol', 'Dave', 'Eve'],
  );

  const page1 = await call('GET', '/contacts?limit=2&offset=0');
  assert.deepEqual(page1.json.items.map((c) => c.name), ['Alice', 'alice2']);
  assert.equal(page1.json.total, 6);

  const page2 = await call('GET', '/contacts?limit=2&offset=2');
  assert.deepEqual(page2.json.items.map((c) => c.name), ['bob', 'carol']);

  const tail = await call('GET', '/contacts?limit=2&offset=5');
  assert.deepEqual(tail.json.items.map((c) => c.name), ['Eve']);

  const past = await call('GET', '/contacts?offset=100');
  assert.deepEqual(past.json, { items: [], total: 6 });

  const zero = await call('GET', '/contacts?limit=0');
  assert.deepEqual(zero.json, { items: [], total: 6 });
});

test('GET /contacts default limit is 20 and max limit 100 is accepted', async () => {
  for (let i = 0; i < 25; i++) {
    await call('POST', '/contacts', { name: `N${String(i).padStart(2, '0')}`, email: `n${i}@x.org` });
  }
  const def = await call('GET', '/contacts');
  assert.equal(def.json.items.length, 20);
  assert.equal(def.json.total, 25);
  const max = await call('GET', '/contacts?limit=100');
  assert.equal(max.status, 200);
  assert.equal(max.json.items.length, 25);
});

test('GET /contacts rejects invalid limit/offset and limit > 100 with 400', async () => {
  const bad = [
    '/contacts?limit=101',
    '/contacts?limit=-1',
    '/contacts?limit=abc',
    '/contacts?limit=1.5',
    '/contacts?limit=',
    '/contacts?limit=1e2',
    '/contacts?limit=%20',
    '/contacts?offset=-1',
    '/contacts?offset=x',
    '/contacts?offset=2.0',
    '/contacts?offset=',
    '/contacts?limit=1&limit=2',
  ];
  for (const path of bad) {
    const r = await call('GET', path);
    assert.equal(r.status, 400, path);
    assert.equal(typeof r.json.error, 'string', path);
  }
});

test('unknown routes return 404 JSON', async () => {
  const r = await call('GET', '/nope');
  assert.equal(r.status, 404);
  assert.equal(typeof r.json.error, 'string');
});

test('malformed percent-encoding in an id is a 404, not a crash', async () => {
  const r = await call('GET', '/contacts/%E0%A4%A');
  assert.equal(r.status, 404);
});
