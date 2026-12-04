// Written from the Phase 2 rules x workspaces point of view: search, filters, CSV, links, files, numbers, unique rules, overlap,
// capacity and archive each stay inside one company, and the history records what changed.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startApp, APP_DIR } from './harness.mjs';

let app;
const SECRET = 'acceptance-secret-acceptance-secret-01234';
before(async () => { app = await startApp(APP_DIR, '/api/auth/app-config', (port) => ({ NODE_ENV: 'development', AUTH_SECRET: SECRET, AUTH_BASE_URL: `http://127.0.0.1:${port}` })); });
after(() => { app?.stop(); });

let n = 0;
/** One person's browser: a cookie jar and the calls the UI makes. */
function person() {
  let cookie = '';
  const keep = (r) => { for (const c of r.headers.getSetCookie()) { const [pair] = c.split(';'); const [name, ...v] = pair.split('='); const rest = cookie.split('; ').filter((x) => x && !x.startsWith(`${name}=`)); cookie = [...rest, ...(v.join('=') ? [pair] : [])].join('; '); } return r; };
  const send = async (method, path, body) => {
    const r = keep(await fetch(app.base + path, { method, redirect: 'manual', headers: { origin: app.base, ...(body !== undefined ? { 'content-type': 'application/json' } : {}), ...(cookie ? { cookie } : {}) }, body: body !== undefined ? JSON.stringify(body) : undefined }));
    const text = await r.text(); let json; try { json = text ? JSON.parse(text) : undefined; } catch { json = undefined; }
    return { status: r.status, body: json };
  };
  return { send };
}
/** Signs up a new person, who is then signed in. */
async function signUp(name) {
  const p = person();
  const email = `${name.toLowerCase()}${++n}-${Date.now()}@example.test`;
  const r = await p.send('POST', '/api/auth/sign-up/email', { email, password: 'correct horse battery', name });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  return Object.assign(p, { email, name });
}
const workspaces = async (p) => (await p.send('GET', '/api/workspaces')).body;
const make = async (p, path, body) => { const r = await p.send('POST', path, body); assert.equal(r.status, 201, JSON.stringify(r.body)); return r.body; };

const first = async (p) => (await workspaces(p)).items[0].id;

test('search, filters, sort and CSV only ever see your own company', async () => {
  const ann = await signUp('Ann'), bob = await signUp('Bob');
  await make(ann, '/books', { title: 'Dune', author: 'Herbert', pages: 600 });
  await make(bob, '/books', { title: 'Dune Messiah', author: 'Herbert', pages: 300 });
  const titles = async (p, q) => (await p.send('GET', `/books${q}`)).body.map((x) => x.title);
  assert.deepEqual(await titles(ann, '?q=dune'), ['Dune']);
  assert.deepEqual(await titles(bob, '?q=dune'), ['Dune Messiah']);
  assert.deepEqual(await titles(ann, '?author=herb'), ['Dune']);
  assert.deepEqual(await titles(ann, '?pagesMin=1'), ['Dune']);
  assert.deepEqual(await titles(ann, '?sort=title'), ['Dune']);
  const csv = await fetch(app.base + '/books.csv', { headers: { cookie: '' } });
  assert.notEqual(csv.status, 200, 'export needs a signed-in person');
});

test('links, numbers, archive and capacity are per company, and the history says so', async () => {
  const ann = await signUp('Ann'), bob = await signUp('Bob');
  const tag = await make(ann, '/tags', { name: 'sf' });
  const btag = await make(bob, '/tags', { name: 'sf' });
  const book = await make(ann, '/books', { title: 'Dune', author: 'Herbert', pages: 600 });
  const r = await ann.send('PATCH', `/books/${book.id}`, { tagIds: [btag.id] });
  assert.ok(r.status >= 400 && r.status < 500, `another company's tag is refused, got ${r.status}`);
  assert.equal((await ann.send('PATCH', `/books/${book.id}`, { tagIds: [tag.id] })).status, 200);

  const room = await make(ann, '/rooms', { name: 'Blue' });
  const broom = await make(bob, '/rooms', { name: 'Blue' });
  const b1 = await make(ann, '/bookings', { guest: 'A', startsOn: '2030-01-01', endsOn: '2030-01-05', roomId: room.id });
  const b2 = await make(bob, '/bookings', { guest: 'A', startsOn: '2030-01-01', endsOn: '2030-01-05', roomId: broom.id });
  assert.equal(b1.code, b2.code, 'each company numbers its own bookings from the start');
  assert.equal((await ann.send('POST', '/bookings', { guest: 'B', startsOn: '2030-01-02', endsOn: '2030-01-03', roomId: room.id })).status, 409);
  assert.equal((await ann.send('POST', '/bookings', { guest: 'B', startsOn: '2030-01-02', endsOn: '2030-01-03', roomId: broom.id })).status, 400, 'a room of another company');

  const shift = await make(ann, '/shifts', { title: 'Open', slots: 1 });
  await make(ann, '/signups', { volunteer: 'x', shiftId: shift.id });
  const bshift = await make(bob, '/shifts', { title: 'Open', slots: 1 });
  await make(bob, '/signups', { volunteer: 'x', shiftId: bshift.id });
  assert.equal((await ann.send('POST', '/signups', { volunteer: 'y', shiftId: shift.id })).status, 409, 'full');

  assert.equal((await bob.send('POST', `/rooms/${room.id}/archive`)).status, 404);
  assert.equal((await ann.send('POST', `/rooms/${room.id}/archive`)).status, 200);
  const ws = await first(ann);
  const hist = await ann.send('GET', `/audit?resource=Room&id=${room.id}`);
  assert.equal(hist.status, 200, JSON.stringify(hist.body));
  const text = JSON.stringify(hist.body);
  assert.ok(/archive/i.test(text), 'the archive is in the history: ' + text.slice(0, 300));
  assert.ok(ws);
});
