import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startApp, APP_DIR } from './harness.mjs';
let app; before(async () => { app = await startApp(APP_DIR, '/rooms'); }); after(() => app?.stop());
let n = 0; const room = async () => (await app.call('POST', '/rooms', { name: `Room ${++n}` })).body;
const book = (roomId, start, end, more = {}) => app.call('POST', '/bookings', { roomId, start, end, ...more });
const hasError = (r) => assert.ok(typeof r.body?.error === 'string' && r.body.error.length > 0, `expected {"error": <message>}, got ${JSON.stringify(r.body)}`);

test('room create and validation', async () => {
  const r = await app.call('POST', '/rooms', { name: 'Blue' });
  assert.equal(r.status, 201); assert.equal(r.body.name, 'Blue'); assert.ok(r.body.id !== undefined && r.body.id !== null);
  const bad = await app.call('POST', '/rooms', {}); assert.equal(bad.status, 400); hasError(bad);
  assert.ok((await app.call('GET', '/rooms')).body.some(x => x.id === r.body.id));
  const one = await app.call('GET', `/rooms/${r.body.id}`); assert.equal(one.status, 200); assert.equal(one.body.name, 'Blue');
  assert.equal((await app.call('GET', '/rooms/nope')).status, 404);
});
test('booking create: active status, an existing room, YYYY-MM-DD dates, end after start', async () => {
  const r = await room();
  const b = await book(r.id, '2031-02-01', '2031-02-03', { status: 'cancelled' });
  assert.equal(b.status, 201); assert.equal(b.body.status, 'active'); assert.equal(b.body.roomId, r.id);
  assert.equal(b.body.start, '2031-02-01'); assert.equal(b.body.end, '2031-02-03'); assert.ok(b.body.id !== undefined && b.body.id !== null);
  const other = await room();
  for (const res of [
    await book('nope', '2031-03-01', '2031-03-02'),
    await app.call('POST', '/bookings', { start: '2031-03-01', end: '2031-03-02' }),
    await app.call('POST', '/bookings', { roomId: other.id, end: '2031-03-02' }),
    await app.call('POST', '/bookings', { roomId: other.id, start: '2031-03-01' }),
    await book(other.id, '01/03/2031', '2031-03-02'),
    await book(other.id, '2031-3-1', '2031-03-02'),
    await book(other.id, '2031-02-30', '2031-03-02'),
    await book(other.id, '2031-03-01', 'tomorrow'),
    await book(other.id, '2031-03-01T10:00', '2031-03-02'),
    await book(other.id, 20310301, '2031-03-02'),
    await book(other.id, '2031-03-01', '2031-03-01'),
    await book(other.id, '2031-03-05', '2031-03-01'),
  ]) { assert.equal(res.status, 400, JSON.stringify(res.body)); hasError(res); }
  assert.deepEqual((await app.call('GET', `/rooms/${other.id}/bookings`)).body, []);
});
test('an overlapping booking is 409, and nothing is stored', async () => {
  const r = await room(); const other = await room();
  assert.equal((await book(r.id, '2031-04-10', '2031-04-15')).status, 201);
  for (const [s, e] of [['2031-04-12', '2031-04-13'], ['2031-04-08', '2031-04-11'], ['2031-04-14', '2031-04-20'], ['2031-04-01', '2031-04-30'], ['2031-04-10', '2031-04-15']]) {
    const res = await book(r.id, s, e); assert.equal(res.status, 409, `${s}..${e}`); hasError(res);
  }
  assert.equal((await app.call('GET', `/rooms/${r.id}/bookings`)).body.length, 1);
  assert.equal((await book(other.id, '2031-04-10', '2031-04-15')).status, 201);
});
test('two overlapping bookings sent at once: one 201, one 409, and one stored', async () => {
  const r = await room();
  const both = await Promise.all([book(r.id, '2031-11-01', '2031-11-05'), book(r.id, '2031-11-03', '2031-11-07')]);
  assert.deepEqual(both.map(x => x.status).sort(), [201, 409], JSON.stringify(both.map(x => x.body)));
  hasError(both.find(x => x.status === 409));
  assert.equal((await app.call('GET', `/rooms/${r.id}/bookings`)).body.length, 1);
});
test('back-to-back is not an overlap', async () => {
  const r = await room();
  assert.equal((await book(r.id, '2031-05-10', '2031-05-15')).status, 201);
  assert.equal((await book(r.id, '2031-05-15', '2031-05-18')).status, 201);
  assert.equal((await book(r.id, '2031-05-07', '2031-05-10')).status, 201);
  assert.equal((await app.call('GET', `/rooms/${r.id}/bookings`)).body.length, 3);
});
test('cancel, and the dates are free again', async () => {
  const r = await room();
  const b = (await book(r.id, '2031-07-01', '2031-07-05')).body;
  const c = await app.call('POST', `/bookings/${b.id}/cancel`);
  assert.equal(c.status, 200); assert.equal(c.body.id, b.id); assert.equal(c.body.status, 'cancelled');
  const got = await app.call('GET', `/bookings/${b.id}`); assert.equal(got.status, 200); assert.equal(got.body.status, 'cancelled');
  const again = await book(r.id, '2031-07-02', '2031-07-04'); assert.equal(again.status, 201); assert.equal(again.body.status, 'active');
  assert.equal((await book(r.id, '2031-07-03', '2031-07-06')).status, 409);
  assert.equal((await app.call('POST', '/bookings/nope/cancel')).status, 404);
});
test('cancelling twice is 409', async () => {
  const r = await room();
  const b = (await book(r.id, '2031-08-01', '2031-08-03')).body;
  assert.equal((await app.call('POST', `/bookings/${b.id}/cancel`)).status, 200);
  const twice = await app.call('POST', `/bookings/${b.id}/cancel`); assert.equal(twice.status, 409); hasError(twice);
  assert.equal((await app.call('GET', `/bookings/${b.id}`)).body.status, 'cancelled');
});
test('the nested list, and 404s', async () => {
  const r = await room(); const other = await room();
  const b = (await book(r.id, '2031-06-01', '2031-06-02')).body;
  await book(other.id, '2031-06-01', '2031-06-02');
  assert.ok((await app.call('GET', '/bookings')).body.some(x => x.id === b.id));
  const one = await app.call('GET', `/bookings/${b.id}`); assert.equal(one.status, 200); assert.equal(one.body.roomId, r.id);
  const mine = await app.call('GET', `/rooms/${r.id}/bookings`);
  assert.equal(mine.status, 200); assert.equal(mine.body.length, 1); assert.equal(mine.body[0].id, b.id);
  assert.ok(mine.body.every(x => x.roomId === r.id));
  const none = await app.call('GET', '/rooms/nope/bookings'); assert.equal(none.status, 404); hasError(none);
  assert.equal((await app.call('GET', '/bookings/nope')).status, 404);
});
test('a room with bookings cannot be deleted, cancelled or not', async () => {
  const r = await room();
  const b = (await book(r.id, '2031-09-01', '2031-09-02')).body;
  const del = await app.call('DELETE', `/rooms/${r.id}`); assert.equal(del.status, 409); hasError(del);
  await app.call('POST', `/bookings/${b.id}/cancel`);
  assert.equal((await app.call('DELETE', `/rooms/${r.id}`)).status, 409);
  assert.equal((await app.call('GET', `/rooms/${r.id}`)).status, 200);
});
test('a delete answers 204 with no body', async () => {
  const r = await room();
  const del = await app.call('DELETE', `/rooms/${r.id}`); assert.equal(del.status, 204); assert.equal(del.body, undefined);
  assert.equal((await app.call('GET', `/rooms/${r.id}`)).status, 404);
  assert.equal((await app.call('DELETE', `/rooms/${r.id}`)).status, 404);
});
test('a booking cannot be changed or deleted', async () => {
  const r = await room();
  const b = (await book(r.id, '2031-10-01', '2031-10-05')).body;
  for (const [method, body] of [['PATCH', { end: '2031-10-09' }], ['PUT', { roomId: r.id, start: '2031-10-01', end: '2031-10-09' }], ['DELETE', undefined]]) {
    const res = await app.call(method, `/bookings/${b.id}`, body); assert.ok(res.status >= 400 && res.status < 500, `${method}: ${res.status}`);
  }
  const now = await app.call('GET', `/bookings/${b.id}`);
  assert.equal(now.status, 200); assert.equal(now.body.end, '2031-10-05'); assert.equal(now.body.status, 'active');
});
