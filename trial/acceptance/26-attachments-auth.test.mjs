// Written from targets/attachments-auth/requests.md only: who may upload, export and import.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startApp, APP_DIR } from './harness.mjs';
let app; before(async () => { app = await startApp(APP_DIR, '/projects'); }); after(() => app?.stop());

const as = (user, role) => (role ? { 'x-user-id': user, 'x-user-role': role } : { 'x-user-id': user });
const ANN = as('ann'); const FAY = as('fay', 'finance');
const ok = (r, status) => { assert.equal(r.status, status, JSON.stringify(r.body)); return r.body; };
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');
const upload = async (headers) => {
  const form = new FormData();
  form.append('file', new Blob([PNG], { type: 'image/png' }), 'a.png');
  const r = await fetch(app.base + '/files', { method: 'POST', body: form, headers });
  const text = await r.text();
  return { status: r.status, body: text ? JSON.parse(text) : undefined };
};
const csv = (path, headers, text) => fetch(app.base + path, { method: text === undefined ? 'GET' : 'POST', headers: text === undefined ? headers : { ...headers, 'content-type': 'text/csv' }, body: text });

test('an upload needs someone signed in', async () => {
  assert.equal((await upload({})).status, 401);
  ok(await upload(ANN), 201);
});

test('a claim attaches a photo, belongs to whoever filed it and only they change it', async () => {
  const p = ok(await app.call('POST', '/projects', { name: `P ${Date.now()}` }, FAY), 201);
  const photo = ok(await upload(ANN), 201);
  const c = ok(await app.call('POST', '/claims', { projectId: p.id, summary: 'Taxi', amount: 9, photo: photo.id }, ANN), 201);
  assert.equal(c.photo, photo.id); assert.equal(c.claimantId, 'ann');
  assert.equal((await app.call('PATCH', `/claims/${c.id}`, { summary: 'Cab' }, as('bob'))).status, 403);
});

test('only finance exports the claims and the projects', async () => {
  assert.equal((await csv('/claims.csv', {})).status, 401);
  assert.equal((await csv('/claims.csv', ANN)).status, 403);
  const r = await csv('/claims.csv', FAY);
  assert.equal(r.status, 200); assert.match(r.headers.get('content-type') ?? '', /^text\/csv/);
  assert.equal((await csv('/projects.csv', ANN)).status, 403);
  assert.equal((await csv('/projects.csv', FAY)).status, 200);
});

test('only finance imports, and every line or none', async () => {
  const name = `Imp ${Date.now()}`;
  assert.equal((await csv('/projects/import', {}, `name\r\n${name}\r\n`)).status, 401);
  assert.equal((await csv('/projects/import', ANN, `name\r\n${name}\r\n`)).status, 403);
  const done = await csv('/projects/import', FAY, `name\r\n${name}\r\n`);
  assert.equal(done.status, 201); assert.deepEqual(await done.json(), { imported: 1 });
  const bad = await csv('/projects/import', FAY, `name\r\nSecond ${name}\r\n${name}\r\n`);
  assert.ok(bad.status === 400 || bad.status === 409);
  assert.match((await bad.json()).error, /^Line 3/);
  assert.ok(!ok(await app.call('GET', '/projects', undefined, FAY), 200).some((q) => q.name === `Second ${name}`));
});
