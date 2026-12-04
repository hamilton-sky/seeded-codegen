// Written from targets/kinds/requests.md only. Each test is one fact about the event listings: the moments are kept
// in UTC, the price is exact money, and the other kinds of value refuse what is not one of them.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startApp, APP_DIR } from './harness.mjs';
let app; before(async () => { app = await startApp(APP_DIR, '/events'); }); after(() => app?.stop());

const hasError = (r) => assert.ok(typeof r.body?.error === 'string' && r.body.error.length > 0, `expected {"error": <message>}, got ${JSON.stringify(r.body)}`);
const ok = (r, status) => { assert.equal(r.status, status, JSON.stringify(r.body)); return r.body; };
const base = { title: 'Jazz night', startsAt: '2031-04-10T19:30:00Z', endsAt: '2031-04-10T22:00:00Z', ticketPrice: '25.00', audience: ['members'] };
const make = (extra = {}) => app.call('POST', '/events', { ...base, ...extra });
const refused = async (extra, what) => { const r = await make(extra); assert.equal(r.status, 400, `${what}: ${JSON.stringify(r.body)}`); hasError(r); };

test('an event with every kind of value is kept as given, and read back the same', async () => {
  const e = ok(await make({ notes: 'Doors at 7.\nBring a friend.', discount: 12.5, website: 'https://venue.example/jazz', contactPhone: '+44 20 7946 0001', labels: ['jazz', 'outdoor'], audience: ['members', 'guests'] }), 201);
  assert.equal(e.title, 'Jazz night'); assert.equal(e.notes, 'Doors at 7.\nBring a friend.');
  assert.equal(e.startsAt, '2031-04-10T19:30:00.000Z'); assert.equal(e.endsAt, '2031-04-10T22:00:00.000Z');
  assert.equal(e.ticketPrice, '25.00'); assert.equal(e.discount, 12.5);
  assert.equal(e.website, 'https://venue.example/jazz'); assert.equal(e.contactPhone, '+44 20 7946 0001');
  assert.deepEqual(e.labels, ['jazz', 'outdoor']); assert.deepEqual(e.audience, ['members', 'guests']);
  assert.deepEqual(ok(await app.call('GET', `/events/${e.id}`), 200), e);
});

test('an event needs a title, a start, an end, a price and an audience; the rest is optional and the discount is 0 when left out', async () => {
  const e = ok(await make(), 201);
  assert.equal(e.discount, 0); assert.ok(e.notes == null); assert.ok(e.website == null); assert.ok(e.contactPhone == null);
  for (const key of ['title', 'startsAt', 'endsAt', 'ticketPrice', 'audience']) {
    const { [key]: _gone, ...rest } = base;
    const r = await app.call('POST', '/events', rest); assert.equal(r.status, 400, key); hasError(r);
  }
});

test('a moment is kept in UTC whatever zone it was written in, and must name its zone', async () => {
  const e = ok(await make({ startsAt: '2031-04-10T21:30:00+02:00', endsAt: '2031-04-10T23:00:00.5-00:00' }), 201);
  assert.equal(e.startsAt, '2031-04-10T19:30:00.000Z'); assert.equal(e.endsAt, '2031-04-10T23:00:00.500Z');
  await refused({ startsAt: '2031-04-10T19:30:00' }, 'no zone');
  await refused({ startsAt: '2031-04-10' }, 'a date is not a moment');
  await refused({ startsAt: 'tomorrow evening' }, 'not a moment');
  await refused({ startsAt: 1775849400000 }, 'a number is not a moment');
  await refused({ startsAt: '2031-02-30T10:00:00Z' }, 'there is no 30 February');
});

test('an event must end after it starts', async () => {
  await refused({ endsAt: '2031-04-10T19:30:00Z' }, 'ends when it starts');
  await refused({ endsAt: '2031-04-10T08:00:00Z' }, 'ends before it starts');
  await refused({ startsAt: '2031-04-10T21:30:00+02:00', endsAt: '2031-04-10T19:00:00Z' }, 'ends before it starts, in another zone');
  ok(await make({ startsAt: '2031-04-10T21:30:00+02:00', endsAt: '2031-04-10T19:30:01Z' }), 201);
});

test('a price is exact money: a decimal text with at most two decimals, never negative, never a number', async () => {
  assert.equal(ok(await make({ ticketPrice: '0' }), 201).ticketPrice, '0.00');
  assert.equal(ok(await make({ ticketPrice: '7.5' }), 201).ticketPrice, '7.50');
  assert.equal(ok(await make({ ticketPrice: '1234567.89' }), 201).ticketPrice, '1234567.89');
  await refused({ ticketPrice: '24.999' }, 'a third decimal');
  await refused({ ticketPrice: '-1.00' }, 'negative');
  await refused({ ticketPrice: 25 }, 'a JSON number');
  await refused({ ticketPrice: '12,50' }, 'a comma');
  await refused({ ticketPrice: '' }, 'blank');
  await refused({ ticketPrice: '1e3' }, 'exponent');
  await refused({ ticketPrice: '99999999999999999999.00' }, 'too big');
});

test('a discount is a number from 0 to 100 with at most two decimals', async () => {
  assert.equal(ok(await make({ discount: 100 }), 201).discount, 100);
  assert.equal(ok(await make({ discount: 0.25 }), 201).discount, 0.25);
  for (const bad of [-1, 100.01, 12.345, '12', null]) await refused({ discount: bad }, `discount ${JSON.stringify(bad)}`);
});

test('a website is an http or https address and a phone number has 7 to 20 digits and signs', async () => {
  for (const bad of ['venue.example', 'ftp://venue.example', 'https://', 'https://venue .example', 42]) await refused({ website: bad }, `website ${JSON.stringify(bad)}`);
  for (const bad of ['12345', 'call me', '+44 20 7946 0001 ext 5', '1'.repeat(21)]) await refused({ contactPhone: bad }, `phone ${JSON.stringify(bad)}`);
  assert.equal(ok(await make({ contactPhone: '(020) 7946-0001' }), 201).contactPhone, '(020) 7946-0001');
});

test('notes can be long, but not absurdly so', async () => {
  assert.equal(ok(await make({ notes: 'x'.repeat(10000) }), 201).notes.length, 10000);
  await refused({ notes: 'x'.repeat(10001) }, 'too long');
  await refused({ title: 'x'.repeat(81) }, 'title over 80');
});

test('labels are free short words, in lower case, once each, at most 20; the audience is one to three of members, guests, press', async () => {
  assert.deepEqual(ok(await make({ labels: [' Jazz ', 'OUTDOOR', 'jazz'] }), 201).labels, ['jazz', 'outdoor']);
  assert.deepEqual(ok(await make({ labels: [] }), 201).labels, []);
  await refused({ labels: Array.from({ length: 21 }, (_, i) => `l${i}`) }, 'twenty-one labels');
  await refused({ labels: ['x'.repeat(41)] }, 'a long label');
  await refused({ labels: [''] }, 'a blank label');
  await refused({ labels: 'jazz' }, 'a text, not a list');
  await refused({ audience: [] }, 'no audience');
  await refused({ audience: ['everyone'] }, 'an unknown audience');
  assert.deepEqual(ok(await make({ audience: ['press', 'members', 'press'] }), 201).audience, ['press', 'members']);
});

test('events are listed by when they start, and found by discount and by contact phone', async () => {
  const stamp = Date.now() % 100000;
  const phone = `+44 20 7946 ${String(stamp).padStart(5, '0')}`;
  const late = ok(await make({ title: `Late ${stamp}`, startsAt: '2090-01-01T20:00:00Z', endsAt: '2090-01-01T22:00:00Z', discount: 33.5, contactPhone: phone }), 201);
  const early = ok(await make({ title: `Early ${stamp}`, startsAt: '2089-01-01T20:00:00Z', endsAt: '2089-01-01T22:00:00Z', discount: 33.5 }), 201);
  const all = ok(await app.call('GET', '/events?limit=100'), 200);
  const rows = Array.isArray(all) ? all : all.items;
  const at = (id) => rows.findIndex((e) => e.id === id);
  assert.ok(at(early.id) >= 0 && at(late.id) > at(early.id), 'earlier start first');
  const both = ok(await app.call('GET', '/events?discount=33.5'), 200);
  assert.deepEqual((Array.isArray(both) ? both : both.items).map((e) => e.id).sort(), [early.id, late.id].sort());
  const one = ok(await app.call('GET', `/events?contactPhone=${encodeURIComponent(phone)}`), 200);
  assert.deepEqual((Array.isArray(one) ? one : one.items).map((e) => e.id), [late.id]);
});

test('an event can be replaced, changed and deleted, and the same rules apply', async () => {
  const e = ok(await make({ labels: ['a'] }), 201);
  const changed = ok(await app.call('PATCH', `/events/${e.id}`, { ticketPrice: '30.10', labels: ['b'] }), 200);
  assert.equal(changed.ticketPrice, '30.10'); assert.deepEqual(changed.labels, ['b']);
  assert.equal(changed.startsAt, e.startsAt);
  assert.equal((await app.call('PATCH', `/events/${e.id}`, { endsAt: '2031-04-10T10:00:00Z' })).status, 400);
  assert.equal((await app.call('PATCH', `/events/${e.id}`, { ticketPrice: 30.1 })).status, 400);
  ok(await app.call('PUT', `/events/${e.id}`, { ...base, discount: 0, title: 'Replaced' }), 200);
  assert.equal(ok(await app.call('GET', `/events/${e.id}`), 200).title, 'Replaced');
  assert.equal((await app.call('DELETE', `/events/${e.id}`)).status, 204);
  assert.equal((await app.call('GET', `/events/${e.id}`)).status, 404);
});

const reserve = (eventId, amount, guest = 'Ada') => app.call('POST', '/reservations', { eventId, guest, amount });
const sums = async (id) => { const e = ok(await app.call('GET', `/events/${id}`), 200); return [e.reservationCount, e.takings, e.smallest, e.largest, e.average]; };

test('an event with no reservations shows none taken, and no smallest, largest or average', async () => {
  const e = ok(await make(), 201);
  assert.deepEqual([e.reservationCount, e.takings, e.smallest, e.largest, e.average], [0, '0.00', null, null, null]);
  assert.deepEqual(await sums(e.id), [0, '0.00', null, null, null]);
});

test('reservations add up exactly, and the average is rounded to the cent, a half cent to the even cent', async () => {
  const e = ok(await make(), 201);
  const r = ok(await reserve(e.id, '10.5'), 201);
  assert.equal(r.amount, '10.50');
  assert.deepEqual(await sums(e.id), [1, '10.50', '10.50', '10.50', '10.50']);
  ok(await reserve(e.id, '20'), 201); ok(await reserve(e.id, '0.01'), 201);
  assert.deepEqual(await sums(e.id), [3, '30.51', '0.01', '20.00', '10.17']);
  const half = ok(await make(), 201);
  ok(await reserve(half.id, '0.01'), 201); ok(await reserve(half.id, '0.02'), 201);
  assert.deepEqual(await sums(half.id), [2, '0.03', '0.01', '0.02', '0.02'], '0.015 goes to 0.02');
  const other = ok(await make(), 201);
  ok(await reserve(other.id, '0.02'), 201); ok(await reserve(other.id, '0.03'), 201);
  assert.deepEqual(await sums(other.id), [2, '0.05', '0.02', '0.03', '0.02'], '0.025 goes to 0.02');
  const big = ok(await make(), 201);
  for (let i = 0; i < 3; i++) ok(await reserve(big.id, '9007199254740.99'), 201);
  assert.equal((await sums(big.id))[1], '27021597764222.97', 'a total past 2^53 minor units stays exact');
});

test('a reservation needs an event that exists, a guest and an exact, non-negative amount; it goes with its event', async () => {
  const e = ok(await make(), 201);
  for (const bad of [{ eventId: 'nope', guest: 'A', amount: '1.00' }, { eventId: e.id, guest: '', amount: '1.00' }, { eventId: e.id, guest: 'A', amount: 5 }, { eventId: e.id, guest: 'A', amount: '-1' }, { eventId: e.id, guest: 'A', amount: '1.001' }, { eventId: e.id, guest: 'x'.repeat(61), amount: '1.00' }]) {
    const r = await app.call('POST', '/reservations', bad); assert.equal(r.status, 400, JSON.stringify(bad)); hasError(r);
  }
  const r = ok(await reserve(e.id, '5'), 201);
  assert.equal(ok(await app.call('GET', `/events/${e.id}/reservations`), 200).length, 1);
  assert.equal((await app.call('DELETE', `/events/${e.id}`)).status, 204);
  assert.equal((await app.call('GET', `/reservations/${r.id}`)).status, 404);
});

test('the price for a couple is two tickets, worked out and kept exact; it follows the ticket price', async () => {
  const e = ok(await make({ ticketPrice: '12.35' }), 201);
  assert.equal(e.couplePrice, '24.70');
  assert.equal(ok(await app.call('PATCH', `/events/${e.id}`, { ticketPrice: '0.01' }), 200).couplePrice, '0.02');
  assert.equal(ok(await app.call('GET', `/events/${e.id}`), 200).couplePrice, '0.02');
  const client = await make({ couplePrice: '1.00' }); // never typed: ignored or refused, but never stored
  if (client.status === 201) assert.equal(client.body.couplePrice, '50.00');
  assert.equal(ok(await make({ ticketPrice: '90071992547409.91' }), 201).couplePrice, '180143985094819.82', 'a result past 2^53 minor units stays exact');
});

test('a reservation is for 1 to 10 seats, one when not said, and shows its total: the amount times the seats', async () => {
  const e = ok(await make(), 201);
  const one = ok(await reserve(e.id, '10.5'), 201);
  assert.equal(one.seats, 1); assert.equal(one.total, '10.50');
  const three = ok(await app.call('POST', '/reservations', { eventId: e.id, guest: 'Bo', amount: '3.33', seats: 3 }), 201);
  assert.equal(three.total, '9.99'); assert.equal(ok(await app.call('GET', `/reservations/${three.id}`), 200).total, '9.99');
  for (const seats of [0, 11, 1.5, '2']) {
    const r = await app.call('POST', '/reservations', { eventId: e.id, guest: 'Cy', amount: '1.00', seats }); assert.equal(r.status, 400, JSON.stringify(seats)); hasError(r);
  }
  const ignored = await app.call('POST', '/reservations', { eventId: e.id, guest: 'Di', amount: '2.00', seats: 2, total: '99.00' });
  if (ignored.status === 201) assert.equal(ignored.body.total, '4.00');
});

test('an event counts the reservations paid by now: one marked as paid in the future does not count yet', async () => {
  const e = ok(await make(), 201);
  const paid = async (paidAt) => ok(await app.call('POST', '/reservations', { eventId: e.id, guest: 'Ada', amount: '1.00', ...(paidAt ? { paidAt } : {}) }), 201);
  const unpaid = await paid();
  assert.ok(unpaid.paidAt == null);
  const before = await paid('2020-01-01T10:00:00+02:00');
  assert.equal(before.paidAt, '2020-01-01T08:00:00.000Z');
  await paid('2999-01-01T00:00:00Z');
  const row = ok(await app.call('GET', `/events/${e.id}`), 200);
  assert.equal(row.reservationCount, 3); assert.equal(row.paidCount, 1);
  const r = await app.call('POST', '/reservations', { eventId: e.id, guest: 'Bo', amount: '1.00', paidAt: '2020-01-01T10:00:00' }); assert.equal(r.status, 400); hasError(r);
});
