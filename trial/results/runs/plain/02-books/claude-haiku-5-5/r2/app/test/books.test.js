'use strict';

const { test, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const { createApp } = require('../server');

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

// Each test starts from an empty catalog. The store is private to createApp(),
// so we clean up by deleting every book the list endpoint reports.
beforeEach(async () => {
  const res = await fetch(`${base}/books`);
  const books = await res.json();
  for (const book of books) {
    await fetch(`${base}/books/${book.id}`, { method: 'DELETE' });
  }
});

const sample = {
  title: 'Dune',
  author: 'Frank Herbert',
  isbn: '9780441013593',
  price: 9.99,
};

function request(method, path, body, rawBody) {
  const init = { method, headers: {} };
  if (rawBody !== undefined) {
    init.body = rawBody;
    init.headers['Content-Type'] = 'application/json';
  } else if (body !== undefined) {
    init.body = JSON.stringify(body);
    init.headers['Content-Type'] = 'application/json';
  }
  return fetch(`${base}${path}`, init);
}

async function createBook(overrides = {}) {
  const res = await request('POST', '/books', { ...sample, ...overrides });
  assert.equal(res.status, 201);
  return res.json();
}

test('POST /books creates a book and returns it with a server-chosen id', async () => {
  const res = await request('POST', '/books', sample);
  assert.equal(res.status, 201);
  assert.match(res.headers.get('content-type'), /application\/json/);
  const book = await res.json();
  assert.equal(typeof book.id, 'string');
  assert.ok(book.id.length > 0);
  assert.deepEqual(book, { id: book.id, ...sample });
});

test('POST /books rejects a missing required field with 400', async () => {
  for (const field of ['title', 'author', 'isbn', 'price']) {
    const body = { ...sample };
    delete body[field];
    const res = await request('POST', '/books', body);
    assert.equal(res.status, 400, `missing ${field}`);
    assert.equal(typeof (await res.json()).error, 'string');
  }
});

test('POST /books rejects invalid price with 400', async () => {
  for (const price of [-1, '9.99', null, true]) {
    const res = await request('POST', '/books', { ...sample, price });
    assert.equal(res.status, 400, `price ${JSON.stringify(price)}`);
  }
});

test('POST /books accepts price 0', async () => {
  const res = await request('POST', '/books', { ...sample, price: 0 });
  assert.equal(res.status, 201);
  assert.equal((await res.json()).price, 0);
});

test('POST /books rejects empty or non-string text fields with 400', async () => {
  const res1 = await request('POST', '/books', { ...sample, title: '   ' });
  assert.equal(res1.status, 400);
  const res2 = await request('POST', '/books', { ...sample, author: 42 });
  assert.equal(res2.status, 400);
});

test('POST /books with a duplicate ISBN returns 409', async () => {
  await createBook();
  const res = await request('POST', '/books', { ...sample, title: 'Other' });
  assert.equal(res.status, 409);
  assert.equal(typeof (await res.json()).error, 'string');
});

test('POST /books with malformed JSON returns 400 with an error body', async () => {
  const res = await request('POST', '/books', undefined, '{"title": ');
  assert.equal(res.status, 400);
  assert.equal(typeof (await res.json()).error, 'string');
});

test('POST /books with a non-object JSON body returns 400', async () => {
  const res = await request('POST', '/books', undefined, '[1,2,3]');
  assert.equal(res.status, 400);
});

test('GET /books lists all books', async () => {
  await createBook();
  await createBook({ isbn: '1111111111', author: 'Ursula K. Le Guin', title: 'The Dispossessed' });
  const res = await request('GET', '/books');
  assert.equal(res.status, 200);
  const books = await res.json();
  assert.equal(books.length, 2);
});

test('GET /books?author= returns only exact-match author books', async () => {
  await createBook();
  await createBook({ isbn: '2222222222', title: 'Children of Dune' });
  await createBook({ isbn: '3333333333', author: 'Ursula K. Le Guin', title: 'Earthsea' });

  const res = await request('GET', '/books?author=Frank%20Herbert');
  assert.equal(res.status, 200);
  const books = await res.json();
  assert.equal(books.length, 2);
  assert.ok(books.every((b) => b.author === 'Frank Herbert'));

  const partial = await request('GET', '/books?author=Frank');
  assert.deepEqual(await partial.json(), []);
});

test('GET /books/:id returns the book, and 404 for an unknown id', async () => {
  const created = await createBook();
  const res = await request('GET', `/books/${created.id}`);
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), created);

  const missing = await request('GET', '/books/does-not-exist');
  assert.equal(missing.status, 404);
  assert.equal(typeof (await missing.json()).error, 'string');
});

test('PATCH /books/:id updates a subset of fields', async () => {
  const created = await createBook();
  const res = await request('PATCH', `/books/${created.id}`, { price: 12.5, title: 'Dune (Revised)' });
  assert.equal(res.status, 200);
  const updated = await res.json();
  assert.deepEqual(updated, { ...created, price: 12.5, title: 'Dune (Revised)' });

  const fetched = await (await request('GET', `/books/${created.id}`)).json();
  assert.deepEqual(fetched, updated);
});

test('PATCH /books/:id validates the fields it sets', async () => {
  const created = await createBook();
  const res = await request('PATCH', `/books/${created.id}`, { price: -5 });
  assert.equal(res.status, 400);
  const blank = await request('PATCH', `/books/${created.id}`, { author: '' });
  assert.equal(blank.status, 400);
});

test('PATCH /books/:id keeps ISBN unique, but allows keeping its own ISBN', async () => {
  const a = await createBook();
  const b = await createBook({ isbn: '4444444444', title: 'Second' });

  const clash = await request('PATCH', `/books/${b.id}`, { isbn: a.isbn });
  assert.equal(clash.status, 409);

  const same = await request('PATCH', `/books/${a.id}`, { isbn: a.isbn, title: 'Same ISBN' });
  assert.equal(same.status, 200);
  assert.equal((await same.json()).title, 'Same ISBN');
});

test('PATCH /books/:id with an unknown id returns 404', async () => {
  const res = await request('PATCH', '/books/nope', { price: 1 });
  assert.equal(res.status, 404);
});

test('DELETE /books/:id removes the book with 204', async () => {
  const created = await createBook();
  const res = await request('DELETE', `/books/${created.id}`);
  assert.equal(res.status, 204);
  assert.equal(await res.text(), '');

  const after = await request('GET', `/books/${created.id}`);
  assert.equal(after.status, 404);
});

test('DELETE /books/:id with an unknown id returns 404', async () => {
  const res = await request('DELETE', '/books/nope');
  assert.equal(res.status, 404);
  assert.equal(typeof (await res.json()).error, 'string');
});

test('deleted ISBN can be reused', async () => {
  const created = await createBook();
  await request('DELETE', `/books/${created.id}`);
  const res = await request('POST', '/books', sample);
  assert.equal(res.status, 201);
});

test('unknown routes return a JSON 404', async () => {
  const res = await request('GET', '/nope');
  assert.equal(res.status, 404);
  assert.equal(typeof (await res.json()).error, 'string');
});
