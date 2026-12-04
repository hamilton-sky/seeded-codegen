import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startApp, APP_DIR } from './harness.mjs';
let app; before(async () => { app = await startApp(APP_DIR, '/rooms'); }); after(() => app?.stop());
let n = 0;
const hasError = (r) => assert.ok(typeof r.body?.error === 'string' && r.body.error.length > 0, `expected {"error": <message>}, got ${JSON.stringify(r.body)}`);
const room = async (more = {}) => (await app.call('POST', '/rooms', { name: `Room ${++n}`, ...more })).body;
const book = (roomId, startsOn, endsOn, more = {}) => app.call('POST', '/bookings', { roomId, guest: `Guest ${++n}`, startsOn, endsOn, ...more });
const ids = (r) => r.body.map((x) => x.id);

test('a room name is unique whatever the capitals, and seats default to 4', async () => {
  const a = await app.call('POST', '/rooms', { name: 'Blue Room' });
  assert.equal(a.status, 201); assert.equal(a.body.seats, 4);
  for (const name of ['Blue Room', 'BLUE ROOM', 'blue room']) { const d = await app.call('POST', '/rooms', { name }); assert.equal(d.status, 409, name); hasError(d); }
  assert.equal((await app.call('POST', '/rooms', { name: 'Blue Rooms' })).status, 201);
  const b = await room(); const changed = await app.call('PATCH', `/rooms/${b.id}`, { name: 'BLUE room' });
  assert.equal(changed.status, 409); hasError(changed);
  assert.equal((await app.call('POST', '/rooms', { name: 'Tiny', seats: 0 })).status, 400);
});
test('archive a room: it leaves the list, shows with archived=true or all, is read-only, and restore brings it back', async () => {
  const r = await room(); const live = await room();
  const a = await app.call('POST', `/rooms/${r.id}/archive`);
  assert.equal(a.status, 200); assert.equal(typeof a.body.archivedAt, 'string');
  assert.ok(!ids(await app.call('GET', '/rooms')).includes(r.id)); assert.ok(ids(await app.call('GET', '/rooms')).includes(live.id));
  const only = ids(await app.call('GET', '/rooms?archived=true')); assert.ok(only.includes(r.id) && !only.includes(live.id));
  const all = ids(await app.call('GET', '/rooms?archived=all')); assert.ok(all.includes(r.id) && all.includes(live.id));
  assert.equal((await app.call('GET', '/rooms?archived=maybe')).status, 400);
  assert.equal((await app.call('GET', `/rooms/${r.id}`)).status, 200);
  const edit = await app.call('PATCH', `/rooms/${r.id}`, { seats: 9 }); assert.equal(edit.status, 409); hasError(edit);
  const again = await app.call('POST', `/rooms/${r.id}/archive`); assert.equal(again.status, 409); hasError(again);
  const into = await book(r.id, '2031-02-01', '2031-02-03'); assert.equal(into.status, 409); hasError(into);
  const back = await app.call('POST', `/rooms/${r.id}/restore`); assert.equal(back.status, 200); assert.equal(back.body.archivedAt, null);
  assert.ok(ids(await app.call('GET', '/rooms')).includes(r.id));
  const live2 = await app.call('POST', `/rooms/${r.id}/restore`); assert.equal(live2.status, 409);
  assert.equal((await app.call('PATCH', `/rooms/${r.id}`, { seats: 9 })).body.seats, 9);
  assert.equal((await app.call('POST', '/rooms/nope/archive')).status, 404);
});
test('bookings get codes BK-<year>-NNNN in order, and a sent code is ignored', async () => {
  const r = await room();
  const a = (await book(r.id, '2031-03-01', '2031-03-02', { code: 'MINE-1' })).body;
  const b = (await book(r.id, '2031-03-05', '2031-03-06')).body;
  const year = new Date().getUTCFullYear();
  assert.match(a.code, new RegExp(`^BK-${year}-\\d{4}$`)); assert.match(b.code, new RegExp(`^BK-${year}-\\d{4}$`));
  assert.equal(Number(b.code.slice(-4)), Number(a.code.slice(-4)) + 1);
  assert.equal(a.status, 'booked');
  const patch = await app.call('PATCH', `/bookings/${a.id}`, { code: 'X-1', guest: 'Someone' });
  assert.equal(patch.status, 200); assert.equal(patch.body.code, a.code); assert.equal(patch.body.guest, 'Someone');
  const bad = await book(r.id, '2031-03-09', '2031-03-09'); assert.equal(bad.status, 400); hasError(bad);
  const refused = await book(r.id, '2031-03-01', '2031-03-02'); assert.equal(refused.status, 409);
  const c = (await book((await room()).id, '2031-03-20', '2031-03-21')).body;
  assert.equal(Number(c.code.slice(-4)), Number(b.code.slice(-4)) + 1, 'a refused booking does not use up a number');
});
test('overlapping booked bookings of one room are 409 and not stored; back to back and other rooms are fine', async () => {
  const r = await room(); const other = await room();
  assert.equal((await book(r.id, '2031-04-10', '2031-04-15')).status, 201);
  for (const [s, e] of [['2031-04-12', '2031-04-13'], ['2031-04-08', '2031-04-11'], ['2031-04-14', '2031-04-20'], ['2031-04-01', '2031-04-30'], ['2031-04-10', '2031-04-15']]) {
    const res = await book(r.id, s, e); assert.equal(res.status, 409, `${s}..${e}`); hasError(res);
  }
  assert.equal((await book(r.id, '2031-04-15', '2031-04-18')).status, 201);
  assert.equal((await book(r.id, '2031-04-07', '2031-04-10')).status, 201);
  assert.equal((await book(other.id, '2031-04-10', '2031-04-15')).status, 201);
  assert.equal((await app.call('GET', `/bookings?roomId=${r.id}`)).body.length, 3);
});
test('two overlapping bookings sent at once: one 201, one 409', async () => {
  const r = await room();
  const both = await Promise.all([book(r.id, '2031-11-01', '2031-11-05'), book(r.id, '2031-11-03', '2031-11-07')]);
  assert.deepEqual(both.map((x) => x.status).sort(), [201, 409], JSON.stringify(both));
  assert.equal((await app.call('GET', `/bookings?roomId=${r.id}`)).body.length, 1);
});
test('cancelled bookings free their days, a booking edited to overlap is refused, and a cancelled one may not be revived over another', async () => {
  const r = await room();
  const a = (await book(r.id, '2031-07-01', '2031-07-05')).body;
  assert.equal((await app.call('PATCH', `/bookings/${a.id}`, { status: 'cancelled' })).status, 200);
  const b = (await book(r.id, '2031-07-02', '2031-07-04')).body;
  assert.equal(b.status, 'booked');
  const revive = await app.call('PATCH', `/bookings/${a.id}`, { status: 'booked' }); assert.equal(revive.status, 409); hasError(revive);
  assert.equal((await app.call('GET', `/bookings/${a.id}`)).body.status, 'cancelled');
  const c = (await book(r.id, '2031-07-10', '2031-07-12')).body;
  const move = await app.call('PATCH', `/bookings/${c.id}`, { startsOn: '2031-07-03' }); assert.equal(move.status, 409);
  assert.equal((await app.call('GET', `/bookings/${c.id}`)).body.startsOn, '2031-07-10');
  assert.equal((await app.call('PATCH', `/bookings/${c.id}`, { startsOn: '2031-07-04' })).status, 200);
});
test('a guest has one booked booking per start day, whatever the capitals', async () => {
  const [r, other] = [await room(), await room()];
  assert.equal((await app.call('POST', '/bookings', { roomId: r.id, guest: 'Ann Lee', startsOn: '2031-09-01', endsOn: '2031-09-02' })).status, 201);
  const dup = await app.call('POST', '/bookings', { roomId: other.id, guest: 'ANN LEE', startsOn: '2031-09-01', endsOn: '2031-09-03' });
  assert.equal(dup.status, 409); hasError(dup);
  assert.equal((await app.call('POST', '/bookings', { roomId: other.id, guest: 'ann lee', startsOn: '2031-09-02', endsOn: '2031-09-03' })).status, 201);
  assert.equal((await app.call('POST', '/bookings', { roomId: other.id, guest: 'Ann Lee', startsOn: '2031-09-01', endsOn: '2031-09-03', status: 'cancelled' })).status, 201, 'a cancelled one is out of the rule');
});
const shift = async (more = {}) => (await app.call('POST', '/shifts', { title: `Shift ${++n}`, ...more })).body;
const signup = (shiftId, hours, more = {}) => app.call('POST', '/signups', { shiftId, volunteer: `V ${++n}`, ...(hours === undefined ? {} : { hours }), ...more });
test('a shift takes at most its slots of signups, and not more hours than maxHours', async () => {
  const s = await shift({ slots: 2, maxHours: 10 });
  assert.equal((await signup(s.id, 3)).status, 201); assert.equal((await signup(s.id, 3)).status, 201);
  const full = await signup(s.id, 1); assert.equal(full.status, 409); hasError(full);
  assert.equal((await app.call('GET', `/shifts/${s.id}/signups`)).body.length, 2);
  const t = await shift({ slots: 5, maxHours: 10 });
  assert.equal((await signup(t.id, 6)).status, 201);
  const over = await signup(t.id, 5); assert.equal(over.status, 409); hasError(over);
  const ok = await signup(t.id, 4); assert.equal(ok.status, 201);
  const raise = await app.call('PATCH', `/signups/${ok.body.id}`, { hours: 5 }); assert.equal(raise.status, 409);
  assert.equal((await app.call('GET', `/signups/${ok.body.id}`)).body.hours, 4);
  assert.equal((await app.call('DELETE', `/signups/${ok.body.id}`)).status, 204);
  assert.equal((await signup(t.id, 4)).status, 201, 'a deleted signup frees its hours');
  assert.equal((await signup(t.id, 0)).status, 400);
  assert.equal((await signup(s.id)).status, 409, 'hours default to 1, and the shift is full');
});
const vehicle = async (more = {}) => (await app.call('POST', '/vehicles', { plate: `PLATE${++n}`, ...more })).body;
const reading = (vehicleId, readOn, odometer, more = {}) => app.call('POST', '/readings', { vehicleId, readOn, odometer, ...more });
test('a vehicle plate is unique whatever the capitals; litres cannot exceed the tank', async () => {
  const v = await vehicle({ plate: 'ab-123', tank: 40 });
  assert.equal(v.tank, 40);
  assert.equal((await app.call('POST', '/vehicles', { plate: 'AB-123' })).status, 409);
  assert.equal((await reading(v.id, '2031-01-01', 10, { litres: 40 })).status, 201);
  const big = await reading(v.id, '2031-01-02', 20, { litres: 40.5 }); assert.equal(big.status, 400); hasError(big); assert.equal(big.body.field, 'litres');
});
test('the odometer of a vehicle may not go down from one day to the next, on create or edit', async () => {
  const v = await vehicle(); const other = await vehicle();
  const a = (await reading(v.id, '2031-05-01', 1000)).body; const c = (await reading(v.id, '2031-05-10', 1500)).body;
  const low = await reading(v.id, '2031-05-05', 900); assert.equal(low.status, 400); hasError(low); assert.equal(low.body.field, 'odometer');
  const high = await reading(v.id, '2031-05-05', 1600); assert.equal(high.status, 400);
  assert.equal((await reading(v.id, '2031-05-05', 1200)).status, 201);
  assert.equal((await reading(v.id, '2031-05-12', 1500)).status, 201, 'staying the same is fine');
  assert.equal((await reading(v.id, '2031-05-13', 1400)).status, 400);
  assert.equal((await reading(other.id, '2031-05-05', 5)).status, 201, 'another vehicle has its own readings');
  const edit = await app.call('PATCH', `/readings/${a.id}`, { odometer: 1300 }); assert.equal(edit.status, 400);
  assert.equal((await app.call('GET', `/readings/${a.id}`)).body.odometer, 1000);
  assert.equal((await app.call('PATCH', `/readings/${c.id}`, { odometer: 1700 })).status, 400, 'above a later day');
  assert.equal((await app.call('PATCH', `/readings/${c.id}`, { odometer: 1400 })).status, 200);
  assert.equal((await app.call('GET', `/vehicles/${v.id}/readings`)).body.length, 4);
});
