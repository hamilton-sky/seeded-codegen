import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startApp, APP_DIR } from './harness.mjs';
// Written from targets/library-tags/requests.md: a book list that can be searched, filtered by a range, sorted and
// tagged. Run against both backends.
let app; before(async () => { app = await startApp(APP_DIR, '/books'); }); after(() => app?.stop());
let n = 0;
const ok = (r, status) => { assert.equal(r.status, status, JSON.stringify(r.body)); return r.body; };
const shelf = async () => ok(await app.call('POST', '/shelves', { code: `S${++n}-${Date.now() % 100000}`, room: 'Main' }), 201);
const tag = async (name = `tag-${++n}-${Date.now() % 100000}`) => ok(await app.call('POST', '/tags', { name }), 201);
const book = async (shelfId, extra = {}) => ok(await app.call('POST', '/books', { shelfId, title: `Book ${++n}`, author: 'Anon', pages: 100, price: 10, ...extra }), 201);
const hasError = (r, field) => { assert.ok(typeof r.body?.error === 'string' && r.body.error.length > 0, JSON.stringify(r.body)); if (field) assert.equal(r.body.field, field, JSON.stringify(r.body)); };
const list = async (query) => { const r = await app.call('GET', `/books?${query}&limit=100`); assert.equal(r.status, 200, JSON.stringify(r.body)); return r.body; };
const titles = (page) => page.items.map((b) => b.title);

test('a book is created with the ids of its tags, and every answer carries them', async () => {
  const s = await shelf(); const [a, b] = [await tag(), await tag()];
  const created = await book(s.id, { tagIds: [b.id, a.id, a.id] });
  assert.deepEqual([...created.tagIds].sort(), [a.id, b.id].sort(), 'duplicates collapse');
  const one = ok(await app.call('GET', `/books/${created.id}`), 200);
  assert.deepEqual([...one.tagIds].sort(), [a.id, b.id].sort());
  const plain = await book(s.id);
  assert.deepEqual(plain.tagIds, []);
  assert.ok((await list('')).items.every((x) => Array.isArray(x.tagIds)), 'the list carries them too');
});

test('an id that is not a tag is a 400 naming tagIds, and nothing is stored', async () => {
  const s = await shelf(); const a = await tag();
  const before = (await list('')).total;
  const r = await app.call('POST', '/books', { shelfId: s.id, title: 'Ghost tag', author: 'X', pages: 1, price: 1, tagIds: [a.id, 'no-such-tag'] });
  assert.equal(r.status, 400, JSON.stringify(r.body)); hasError(r, 'tagIds');
  assert.equal((await list('')).total, before, 'the book was not stored');
  for (const bad of ['not-an-array', [1], { id: a.id }]) {
    const x = await app.call('POST', '/books', { shelfId: s.id, title: 'Bad ids', author: 'X', pages: 1, price: 1, tagIds: bad });
    assert.equal(x.status, 400, JSON.stringify(x.body)); hasError(x, 'tagIds');
  }
});

test('PATCH with tagIds replaces the whole set; without it the set stays; PUT without it empties it', async () => {
  const s = await shelf(); const [a, b, c] = [await tag(), await tag(), await tag()];
  const created = await book(s.id, { tagIds: [a.id, b.id] });
  const sorted = (x) => [...x.tagIds].sort();
  assert.deepEqual(sorted(ok(await app.call('PATCH', `/books/${created.id}`, { tagIds: [c.id] }), 200)), [c.id]);
  assert.deepEqual(sorted(ok(await app.call('PATCH', `/books/${created.id}`, { title: 'Renamed' }), 200)), [c.id], 'left alone');
  assert.deepEqual(sorted(ok(await app.call('PATCH', `/books/${created.id}`, { tagIds: [a.id, b.id] }), 200)), [a.id, b.id].sort());
  const bad = await app.call('PATCH', `/books/${created.id}`, { tagIds: [a.id, 'nope'] });
  assert.equal(bad.status, 400); hasError(bad, 'tagIds');
  assert.deepEqual(sorted(ok(await app.call('GET', `/books/${created.id}`), 200)), [a.id, b.id].sort(), 'a refused change leaves the set as it was');
  assert.deepEqual(ok(await app.call('PATCH', `/books/${created.id}`, { tagIds: [] }), 200).tagIds, []);
  await app.call('PATCH', `/books/${created.id}`, { tagIds: [a.id] });
  const put = ok(await app.call('PUT', `/books/${created.id}`, { shelfId: s.id, title: 'Replaced', author: 'Y', pages: 5, price: 5, status: 'available' }), 200);
  assert.deepEqual(put.tagIds, [], 'PUT replaces the whole book');
});

test('the books of a tag, the tags of a book, and deleting either side', async () => {
  const s = await shelf(); const [a, b] = [await tag(), await tag()];
  const one = await book(s.id, { tagIds: [a.id, b.id] }); const two = await book(s.id, { tagIds: [a.id] }); const three = await book(s.id);
  const withA = await list(`tagIds=${a.id}`);
  assert.deepEqual(titles(withA).sort(), [one.title, two.title].sort());
  assert.equal(withA.total, 2);
  assert.deepEqual(titles(await list(`tagIds=${b.id}`)), [one.title]);
  assert.equal((await list(`tagIds=${a.id}&tagIds=${b.id}`)).total, 2, 'any of several');
  assert.equal((await list(`tagIds=nope`)).total, 0);
  const nested = ok(await app.call('GET', `/books/${one.id}/tags`), 200);
  assert.deepEqual(nested.map((t) => t.name).sort(), [a.name, b.name].sort());
  assert.equal((await app.call('GET', '/books/missing/tags')).status, 404);
  // deleting a tag takes it off its books; deleting a book leaves the tag
  assert.equal((await app.call('DELETE', `/tags/${b.id}`)).status, 204);
  assert.deepEqual(ok(await app.call('GET', `/books/${one.id}`), 200).tagIds, [a.id]);
  assert.equal((await app.call('DELETE', `/books/${one.id}`)).status, 204);
  assert.equal((await app.call('GET', `/tags/${a.id}`)).status, 200);
  assert.deepEqual(titles(await list(`tagIds=${a.id}`)), [two.title]);
  void three;
});

test('range filters are inclusive on both ends, for integers, numbers and dates', async () => {
  const s = await shelf(); const tg = await tag(`range-${++n}`);
  const mk = (pages, price, publishedOn) => book(s.id, { pages, price, ...(publishedOn ? { publishedOn } : {}), tagIds: [tg.id], title: `R ${pages}/${price}/${publishedOn ?? '-'}` });
  const [b1, b2, b3, b4] = [await mk(100, 5, '2030-01-10'), await mk(200, 10.5, '2030-02-10'), await mk(300, 20, '2030-03-10'), await mk(400, 40)];
  const found = async (q) => titles(await list(`tagIds=${tg.id}&${q}`)).sort();
  const all = (...bs) => bs.map((b) => b.title).sort();
  assert.deepEqual(await found('pagesMin=200&pagesMax=300'), all(b2, b3));
  assert.deepEqual(await found('pagesMin=200'), all(b2, b3, b4));
  assert.deepEqual(await found('pagesMax=100'), all(b1));
  assert.deepEqual(await found('priceMin=10.5&priceMax=20'), all(b2, b3));
  assert.deepEqual(await found('priceMax=4.99'), []);
  assert.deepEqual(await found('publishedOnMin=2030-02-10&publishedOnMax=2030-03-10'), all(b2, b3));
  assert.deepEqual(await found('publishedOnMin=2030-02-11'), all(b3), 'a book with no date is in no date range');
  assert.deepEqual(await found('pagesMin=200&priceMax=10.5'), all(b2));
  assert.deepEqual(await found('pagesMin=&pagesMax='), all(b1, b2, b3, b4), 'empty bounds are no bounds');
  assert.equal((await list(`tagIds=${tg.id}&pagesMin=200&pagesMax=300`)).total, 2, 'total follows the range');
  for (const [q, field] of [['pagesMin=abc', 'pagesMin'], ['pagesMax=2.5', 'pagesMax'], ['priceMin=x', 'priceMin'], ['publishedOnMin=2030-02-30', 'publishedOnMin'], ['publishedOnMax=yesterday', 'publishedOnMax']]) {
    const r = await app.call('GET', `/books?${q}`);
    assert.equal(r.status, 400, `${q}: ${JSON.stringify(r.body)}`); hasError(r, field);
    assert.ok(r.body.error.includes(field), `the message names ${field}: ${r.body.error}`);
  }
});

test('?q= finds a substring of the title or the author, any case, and %, _ and \\ are just characters', async () => {
  const s = await shelf(); const tg = await tag(`search-${++n}`);
  const mk = (title, author = 'Nobody') => book(s.id, { title, author, tagIds: [tg.id] });
  const [hail, cotton, plain, under, ax, slash, byAda] = [await mk('Hail and Roof'), await mk('100% Cotton'), await mk('100 Cotton'), await mk('a_b notes'), await mk('axb notes'), await mk('back\\slash'), await mk('Untitled', 'Ada Lovelace')];
  const q = async (text) => titles(await list(`tagIds=${tg.id}&q=${encodeURIComponent(text)}`)).sort();
  const t = (...bs) => bs.map((b) => b.title).sort();
  assert.deepEqual(await q('HAIL'), t(hail));
  assert.deepEqual(await q('roof hail'), t(hail), 'every word must match');
  assert.deepEqual(await q('lovelace'), t(byAda), 'the author is searched too');
  assert.deepEqual(await q('hail lovelace'), [], 'words are anded');
  assert.deepEqual(await q('%'), t(cotton), '% is not a wildcard');
  assert.deepEqual(await q('100%'), t(cotton));
  assert.deepEqual(await q('a_b'), t(under), '_ is not a wildcard');
  assert.deepEqual(await q('\\'), t(slash), '\\ is not an escape');
  assert.deepEqual(await q('cotton'), t(cotton, plain));
  assert.equal((await q('   ')).length, 7, 'a blank q is no search');
  assert.deepEqual(await q('zzz-nothing'), []);
  void ax;
  const withRange = await list(`tagIds=${tg.id}&q=cotton&pagesMin=101`);
  assert.equal(withRange.total, 0, 'search and range combine');
});

test('?sort= orders by a sortable field, - reverses it, empty values go last, and any other field is a 400', async () => {
  const s = await shelf(); const tg = await tag(`sort-${++n}`);
  const mk = (title, pages, publishedOn) => book(s.id, { title, pages, ...(publishedOn ? { publishedOn } : {}), tagIds: [tg.id] });
  await mk('banana', 30, '2030-03-01'); await mk('Apple', 10, '2030-01-01'); await mk('cherry', 20); await mk('Date', 40, '2030-02-01');
  const by = async (sort) => titles(await list(`tagIds=${tg.id}&sort=${sort}`));
  assert.deepEqual(await by('title'), ['Apple', 'banana', 'cherry', 'Date'], 'text sorts without regard to case');
  assert.deepEqual(await by('-title'), ['Date', 'cherry', 'banana', 'Apple']);
  assert.deepEqual(await by('pages'), ['Apple', 'cherry', 'banana', 'Date']);
  assert.deepEqual(await by('-pages'), ['Date', 'banana', 'cherry', 'Apple']);
  assert.deepEqual(await by('publishedOn'), ['Apple', 'Date', 'banana', 'cherry'], 'a book with no date is last');
  assert.deepEqual(await by('-publishedOn'), ['banana', 'Date', 'Apple', 'cherry'], 'and last again going down');
  for (const bad of ['secret', '-secret', 'id', '-']) {
    const r = await app.call('GET', `/books?sort=${bad}`);
    assert.equal(r.status, 400, `${bad}: ${JSON.stringify(r.body)}`); hasError(r, 'sort');
  }
  const paged = await app.call('GET', `/books?tagIds=${tg.id}&sort=-pages&limit=2&offset=1`);
  assert.deepEqual(titles(paged.body), ['banana', 'cherry']);
  assert.equal(paged.body.total, 4);
});

test('contains, any-of and exact filters', async () => {
  const s1 = await shelf(); const s2 = await shelf(); const tg = await tag(`mix-${++n}`);
  const x = await book(s1.id, { author: 'Ursula Le Guin', status: 'reserved', tagIds: [tg.id] });
  const y = await book(s2.id, { author: 'Octavia Butler', tagIds: [tg.id] });
  const z = await book(s2.id, { author: 'Ursula K', tagIds: [tg.id] });
  const found = async (q) => titles(await list(`tagIds=${tg.id}&${q}`)).sort();
  const t = (...bs) => bs.map((b) => b.title).sort();
  assert.deepEqual(await found('authorContains=URSULA'), t(x, z));
  assert.deepEqual(await found('authorContains=ursula%20le'), t(x));
  assert.deepEqual(await found(`shelfId=${s2.id}`), t(y, z));
  assert.deepEqual(await found('status=reserved'), t(x));
  assert.deepEqual(await found('status=reserved&status=available'), t(x, y, z), 'any of several');
  assert.deepEqual(await found('status=lost'), []);
  assert.deepEqual(await found(`shelfId=${s2.id}&authorContains=ursula`), t(z));
});
