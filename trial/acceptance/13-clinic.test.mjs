// Written from targets/clinic/requests.md only. Each test is one fact about the clinic's rules, so the file also
// serves as the clinic app's behaviour rubric (plans/final-trial-requests.md). Appointments are booked years ahead, so
// "nobody books in the past" never trips a test by accident; each test books with its own practitioner and patient.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startApp, APP_DIR } from './harness.mjs';
let app; before(async () => { app = await startApp(APP_DIR, '/practitioners'); }); after(() => app?.stop());

let n = 0;
const as = (user, role) => (role ? { 'x-user-id': user, 'x-user-role': role } : { 'x-user-id': user });
const DESK = as('rita', 'reception');
const DOC = as('pedro', 'practitioner');
const MGR = as('marta', 'manager');
const PAT = as('paula');
const hasError = (r) => assert.ok(typeof r.body?.error === 'string' && r.body.error.length > 0, `expected {"error": <message>}, got ${JSON.stringify(r.body)}`);
const ok = (r, status) => { assert.equal(r.status, status, JSON.stringify(r.body)); return r.body; };
const sameInstant = (got, want) => {
  assert.ok(typeof got === 'string' && got.endsWith('Z'), `expected a UTC time ending in Z, got ${got}`);
  assert.equal(Date.parse(got), Date.parse(want), `${got} should be the instant ${want}`);
};

const practitioner = async (specialty = 'physio') =>
  ok(await app.call('POST', '/practitioners', { fullName: `Practitioner ${++n}`, specialty, phone: '+351 21 000 0000' }, MGR), 201);
const patient = async () => ok(await app.call('POST', '/patients', { fullName: `Patient ${++n}`, phone: '+351 91 234 5678' }), 201);
const book = (practitionerId, patientId, startsAt, minutes = 30, who = DESK, extra = {}) =>
  app.call('POST', '/appointments', { practitionerId, patientId, startsAt, minutes, ...extra }, who);
const move = (id, step, who) => app.call('POST', `/appointments/${id}/${step}`, undefined, who);
/** A practitioner and a patient of their own, so no other test's bookings get in the way. */
const pair = async () => [await practitioner(), await patient()];

test('only the manager adds a practitioner, with a known specialty and a phone number', async () => {
  const body = { fullName: 'Dr Ana Sousa', specialty: 'dental', phone: '+351 21 555 0101' };
  assert.equal((await app.call('POST', '/practitioners', body)).status, 401);
  const desk = await app.call('POST', '/practitioners', body, DESK);
  assert.equal(desk.status, 403, JSON.stringify(desk.body)); hasError(desk);
  const p = ok(await app.call('POST', '/practitioners', body, MGR), 201);
  assert.equal(p.specialty, 'dental'); assert.equal(p.fullName, 'Dr Ana Sousa'); assert.ok(p.id !== undefined && p.id !== null);
  for (const bad of [{ ...body, specialty: 'surgery' }, { ...body, phone: 'call me' }, { specialty: 'dental', phone: '+351 21 555 0101' }]) {
    const r = await app.call('POST', '/practitioners', bad, MGR); assert.equal(r.status, 400, JSON.stringify(bad)); hasError(r);
  }
  assert.equal((await app.call('PATCH', `/practitioners/${p.id}`, { phone: '+351 21 555 0102' }, DESK)).status, 403);
  assert.equal(ok(await app.call('PATCH', `/practitioners/${p.id}`, { phone: '+351 21 555 0102' }, MGR), 200).phone, '+351 21 555 0102');
  const none = await app.call('GET', '/practitioners/nope'); assert.equal(none.status, 404); hasError(none);
});

test('anyone may add a patient; notes are optional and at most 2000 characters', async () => {
  const p = ok(await app.call('POST', '/patients', { fullName: 'Rui Costa', phone: '912 345 678' }), 201);
  assert.equal(p.fullName, 'Rui Costa');
  const long = ok(await app.call('POST', '/patients', { fullName: 'Inês Lopes', phone: '912 345 679', email: 'ines@example.pt', notes: 'Allergic to latex.\nPrefers mornings.' }), 201);
  assert.equal(long.notes, 'Allergic to latex.\nPrefers mornings.'); assert.equal(long.email, 'ines@example.pt');
  for (const bad of [{ fullName: 'X', phone: '12' }, { fullName: 'X', phone: '912 345 670', email: 'not-an-email' }, { fullName: 'X', phone: '912 345 670', notes: 'n'.repeat(2001) }]) {
    const r = await app.call('POST', '/patients', bad); assert.equal(r.status, 400, JSON.stringify(bad)); hasError(r);
  }
});

test('only reception or the manager changes a patient', async () => {
  const p = await patient();
  assert.equal((await app.call('PATCH', `/patients/${p.id}`, { phone: '913 000 000' })).status, 401);
  assert.equal((await app.call('PATCH', `/patients/${p.id}`, { phone: '913 000 000' }, DOC)).status, 403);
  assert.equal((await app.call('PATCH', `/patients/${p.id}`, { phone: '913 000 000' }, PAT)).status, 403);
  assert.equal(ok(await app.call('PATCH', `/patients/${p.id}`, { phone: '913 000 001' }, DESK), 200).phone, '913 000 001');
  assert.equal(ok(await app.call('PATCH', `/patients/${p.id}`, { phone: '913 000 002' }, MGR), 200).phone, '913 000 002');
});

test('reception books: it starts booked, ends after its length, and the server keeps who booked it', async () => {
  const [d, p] = await pair();
  const a = ok(await book(d.id, p.id, '2031-03-03T09:00:00Z', 45, DESK, { status: 'done', bookedBy: 'mallory', reason: 'Knee pain' }), 201);
  assert.equal(a.status, 'booked'); assert.equal(a.bookedBy, 'rita'); assert.equal(a.minutes, 45); assert.equal(a.reason, 'Knee pain');
  sameInstant(a.startsAt, '2031-03-03T09:00:00Z');
  sameInstant(a.endsAt, '2031-03-03T09:45:00Z');
  const got = ok(await app.call('GET', `/appointments/${a.id}`), 200);
  sameInstant(got.endsAt, '2031-03-03T09:45:00Z'); assert.equal(got.practitionerId, d.id); assert.equal(got.patientId, p.id);
});

test('only reception or the manager books: nobody signed in is 401, anyone else 403', async () => {
  const [d, p] = await pair();
  const anon = await app.call('POST', '/appointments', { practitionerId: d.id, patientId: p.id, startsAt: '2031-03-04T09:00:00Z', minutes: 30 });
  assert.equal(anon.status, 401, JSON.stringify(anon.body)); hasError(anon);
  for (const who of [DOC, PAT]) {
    const r = await book(d.id, p.id, '2031-03-04T09:00:00Z', 30, who); assert.equal(r.status, 403, JSON.stringify(r.body)); hasError(r);
  }
  ok(await book(d.id, p.id, '2031-03-04T09:00:00Z', 30, MGR), 201);
});

test('an appointment is 15, 30, 45 or 60 minutes, nothing else', async () => {
  const [d, p] = await pair();
  for (const minutes of [0, 10, 20, 50, 75, 90, 30.5]) {
    const r = await book(d.id, p.id, '2031-03-05T09:00:00Z', minutes);
    assert.equal(r.status, 400, `${minutes} minutes: ${JSON.stringify(r.body)}`); hasError(r);
  }
  let at = 9;
  for (const minutes of [15, 30, 45, 60]) ok(await book(d.id, p.id, `2031-03-05T${String(at++ + 2).padStart(2, '0')}:00:00Z`, minutes), 201);
});

test('a time must say its zone, and is answered in UTC', async () => {
  const [d, p] = await pair();
  const bare = await book(d.id, p.id, '2031-03-06T09:30:00');
  assert.equal(bare.status, 400, JSON.stringify(bare.body)); hasError(bare);
  for (const bad of ['tomorrow', '2031-13-40T09:30:00Z', '']) assert.equal((await book(d.id, p.id, bad)).status, 400, bad);
  const a = ok(await book(d.id, p.id, '2031-03-06T10:30:00+01:00', 60), 201);
  sameInstant(a.startsAt, '2031-03-06T09:30:00Z');
  sameInstant(a.endsAt, '2031-03-06T10:30:00Z');
});

test('nobody books in the past', async () => {
  const [d, p] = await pair();
  const r = await book(d.id, p.id, '2020-01-06T09:00:00Z');
  assert.equal(r.status, 400, JSON.stringify(r.body)); hasError(r);
  const yesterday = new Date(Date.now() - 86400000).toISOString();
  assert.equal((await book(d.id, p.id, yesterday)).status, 400);
});

test('a booking names a practitioner and a patient that exist', async () => {
  const [d, p] = await pair();
  assert.equal((await book('nope', p.id, '2031-03-07T09:00:00Z')).status, 400);
  assert.equal((await book(d.id, 'nope', '2031-03-07T09:00:00Z')).status, 400);
  assert.equal((await app.call('POST', '/appointments', { practitionerId: d.id, patientId: p.id, minutes: 30 }, DESK)).status, 400);
  assert.equal((await book(d.id, p.id, '2031-03-07T09:00:00Z', 30, DESK, { reason: 'r'.repeat(501) })).status, 400, 'a reason is at most 500 characters');
  ok(await book(d.id, p.id, '2031-03-07T09:00:00Z', 30, DESK, { reason: 'r'.repeat(500) }), 201);
});

test('a practitioner is never double-booked, but one visit may start as the last ends', async () => {
  const [d, p] = await pair();
  const q = await patient();
  ok(await book(d.id, p.id, '2031-03-10T09:00:00Z', 30), 201);
  for (const [at, minutes] of [['2031-03-10T09:15:00Z', 15], ['2031-03-10T08:45:00Z', 30], ['2031-03-10T08:30:00Z', 60], ['2031-03-10T09:00:00Z', 15]]) {
    const r = await book(d.id, q.id, at, minutes);
    assert.equal(r.status, 409, `${at} for ${minutes}: ${JSON.stringify(r.body)}`); hasError(r);
  }
  ok(await book(d.id, q.id, '2031-03-10T09:30:00Z', 30), 201);
  ok(await book(d.id, q.id, '2031-03-10T08:30:00Z', 30), 201);
  const day = ok(await app.call('GET', `/appointments?practitionerId=${d.id}&limit=50`), 200);
  assert.equal(day.total, 3);
});

test('a patient is never in two places at once, even with two practitioners', async () => {
  const [d, p] = await pair();
  const other = await practitioner('dental');
  ok(await book(d.id, p.id, '2031-03-11T14:00:00Z', 60), 201);
  const clash = await book(other.id, p.id, '2031-03-11T14:30:00Z', 30);
  assert.equal(clash.status, 409, JSON.stringify(clash.body)); hasError(clash);
  ok(await book(other.id, p.id, '2031-03-11T15:00:00Z', 30), 201);
});

test('a cancelled appointment frees its time', async () => {
  const [d, p] = await pair();
  const a = ok(await book(d.id, p.id, '2031-03-12T11:00:00Z', 30), 201);
  assert.equal((await book(d.id, p.id, '2031-03-12T11:00:00Z', 30)).status, 409);
  assert.equal(ok(await move(a.id, 'cancel', DESK), 200).status, 'cancelled');
  ok(await book(d.id, p.id, '2031-03-12T11:00:00Z', 30), 201);
});

test('reception marks arrival, a practitioner marks it done, and a done visit stays done', async () => {
  const [d, p] = await pair();
  const a = ok(await book(d.id, p.id, '2031-03-13T09:00:00Z'), 201);
  const early = await move(a.id, 'finish', DOC);
  assert.equal(early.status, 409, JSON.stringify(early.body)); hasError(early);
  assert.equal((await move(a.id, 'arrive', DOC)).status, 403);
  assert.equal((await move(a.id, 'arrive')).status, 401);
  assert.equal(ok(await move(a.id, 'arrive', DESK), 200).status, 'arrived');
  assert.equal((await move(a.id, 'finish', DESK)).status, 403);
  assert.equal((await move(a.id, 'finish', MGR)).status, 403);
  assert.equal(ok(await move(a.id, 'finish', DOC), 200).status, 'done');
  for (const [step, who] of [['arrive', DESK], ['cancel', DESK], ['no-show', DESK], ['finish', DOC]]) {
    const r = await move(a.id, step, who); assert.equal(r.status, 409, `${step} on a done visit: ${JSON.stringify(r.body)}`);
  }
  assert.equal((await app.call('GET', `/appointments/${a.id}`)).body.status, 'done');
});

test('only a booked appointment is cancelled, and only by reception or the manager', async () => {
  const [d, p] = await pair();
  const a = ok(await book(d.id, p.id, '2031-03-14T09:00:00Z'), 201);
  assert.equal((await move(a.id, 'cancel', DOC)).status, 403);
  assert.equal((await move(a.id, 'cancel', PAT)).status, 403);
  ok(await move(a.id, 'arrive', DESK), 200);
  const late = await move(a.id, 'cancel', DESK);
  assert.equal(late.status, 409, JSON.stringify(late.body)); hasError(late);
  const b = ok(await book(d.id, p.id, '2031-03-14T10:00:00Z'), 201);
  assert.equal(ok(await move(b.id, 'cancel', MGR), 200).status, 'cancelled');
  assert.equal((await move(b.id, 'arrive', DESK)).status, 409);
});

test('a no-show is marked only once the start time has passed', async () => {
  const [d, p] = await pair();
  const a = ok(await book(d.id, p.id, '2031-03-17T09:00:00Z'), 201);
  assert.equal((await move(a.id, 'no-show', DOC)).status, 403);
  const early = await move(a.id, 'no-show', DESK);
  assert.equal(early.status, 409, JSON.stringify(early.body)); hasError(early);
  assert.equal((await app.call('GET', `/appointments/${a.id}`)).body.status, 'booked');
});

test('a booked appointment can be moved, and the move is held to the same rules', async () => {
  const [d, p] = await pair();
  const a = ok(await book(d.id, p.id, '2031-03-18T09:00:00Z', 30), 201);
  ok(await book(d.id, await patient().then((x) => x.id), '2031-03-18T11:00:00Z', 30), 201);
  assert.equal((await app.call('PATCH', `/appointments/${a.id}`, { startsAt: '2031-03-18T10:00:00Z' }, DOC)).status, 403);
  const moved = ok(await app.call('PATCH', `/appointments/${a.id}`, { startsAt: '2031-03-18T10:00:00Z', minutes: 60, status: 'done' }, DESK), 200);
  sameInstant(moved.startsAt, '2031-03-18T10:00:00Z'); sameInstant(moved.endsAt, '2031-03-18T11:00:00Z'); assert.equal(moved.status, 'booked');
  const clash = await app.call('PATCH', `/appointments/${a.id}`, { minutes: 45, startsAt: '2031-03-18T10:30:00Z' }, DESK);
  assert.equal(clash.status, 409, JSON.stringify(clash.body)); hasError(clash);
  assert.equal((await app.call('PATCH', `/appointments/${a.id}`, { minutes: 20 }, DESK)).status, 400);
  assert.equal((await app.call('PATCH', `/appointments/${a.id}`, { startsAt: '2020-03-18T10:00:00Z' }, DESK)).status, 400);
  const longer = ok(await app.call('PATCH', `/appointments/${a.id}`, { minutes: 15 }, DESK), 200);
  sameInstant(longer.endsAt, '2031-03-18T10:15:00Z');
  ok(await move(a.id, 'arrive', DESK), 200);
  const after = await app.call('PATCH', `/appointments/${a.id}`, { minutes: 30 }, DESK);
  assert.equal(after.status, 409, JSON.stringify(after.body)); hasError(after);
});

test('only the manager removes a practitioner or a patient, and never one with appointments', async () => {
  const [d, p] = await pair();
  ok(await book(d.id, p.id, '2031-03-19T09:00:00Z'), 201);
  assert.equal((await app.call('DELETE', `/practitioners/${d.id}`, undefined, DESK)).status, 403);
  const held = await app.call('DELETE', `/practitioners/${d.id}`, undefined, MGR);
  assert.equal(held.status, 409, JSON.stringify(held.body)); hasError(held);
  assert.equal((await app.call('DELETE', `/patients/${p.id}`, undefined, DESK)).status, 403);
  assert.equal((await app.call('DELETE', `/patients/${p.id}`, undefined, MGR)).status, 409);
  const [d2, p2] = await pair();
  const gone = await app.call('DELETE', `/practitioners/${d2.id}`, undefined, MGR);
  assert.equal(gone.status, 204); assert.equal(gone.body, undefined);
  assert.equal((await app.call('DELETE', `/patients/${p2.id}`, undefined, MGR)).status, 204);
  assert.equal((await app.call('GET', `/practitioners/${d2.id}`)).status, 404);
  assert.equal((await app.call('GET', `/patients/${p2.id}`)).status, 404);
});

test("the day's list: by practitioner, status and a range of start times, in time order, a page at a time", async () => {
  const d = await practitioner();
  const ids = [];
  for (let h = 16; h >= 8; h--) {
    const p = await patient();
    ids.push(ok(await book(d.id, p.id, `2031-04-02T${String(h).padStart(2, '0')}:00:00Z`, 30), 201).id);
  }
  const p = await patient();
  const nextDay = ok(await book(d.id, p.id, '2031-04-03T09:00:00Z', 30), 201);
  ok(await move(ids[0], 'cancel', DESK), 200);

  const day = `/appointments?practitionerId=${d.id}&startsAt.gte=2031-04-02T00:00:00Z&startsAt.lt=2031-04-03T00:00:00Z`;
  const first = ok(await app.call('GET', `${day}&limit=5`), 200);
  assert.equal(first.total, 9); assert.equal(first.items.length, 5);
  const rest = ok(await app.call('GET', `${day}&limit=5&offset=5`), 200);
  assert.equal(rest.items.length, 4);
  const all = [...first.items, ...rest.items];
  const times = all.map((x) => Date.parse(x.startsAt));
  assert.deepEqual(times, [...times].sort((a, b) => a - b), 'sorted by start time');
  assert.ok(!all.some((x) => x.id === nextDay.id));
  const booked = ok(await app.call('GET', `${day}&status=booked`), 200);
  assert.equal(booked.total, 8); assert.ok(booked.items.every((x) => x.status === 'booked' && x.practitionerId === d.id));
  const byPatient = ok(await app.call('GET', `/appointments?patientId=${p.id}`), 200);
  assert.deepEqual(byPatient.items.map((x) => x.id), [nextDay.id]);
  const twenty = ok(await app.call('GET', `/appointments?practitionerId=${d.id}`), 200);
  assert.equal(twenty.items.length, 10, 'up to twenty to a page when no limit is given; this practitioner has ten');
});

test('the list gives twenty appointments to a page when no limit is given', async () => {
  const d = await practitioner();
  for (let i = 0; i < 22; i++) ok(await book(d.id, (await patient()).id, `2031-05-0${1 + Math.floor(i / 10)}T${String(8 + (i % 10)).padStart(2, '0')}:00:00Z`), 201);
  const page = ok(await app.call('GET', `/appointments?practitionerId=${d.id}`), 200);
  assert.equal(page.total, 22); assert.equal(page.items.length, 20);
  assert.equal(ok(await app.call('GET', `/appointments?practitionerId=${d.id}&offset=20`), 200).items.length, 2);
});

test('anyone may look appointments up without saying who they are', async () => {
  const [d, p] = await pair();
  const a = ok(await book(d.id, p.id, '2031-04-04T09:00:00Z'), 201);
  assert.equal(ok(await app.call('GET', `/appointments/${a.id}`), 200).id, a.id);
  assert.ok(ok(await app.call('GET', `/appointments?patientId=${p.id}`), 200).items.some((x) => x.id === a.id));
  const none = await app.call('GET', '/appointments/nope'); assert.equal(none.status, 404); hasError(none);
});
