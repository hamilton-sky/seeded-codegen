// Written from targets/rota/requests.md only. Each test is one fact about the food bank's rota rules, so the file
// also serves as the rota app's behaviour rubric (plans/final-trial-requests.md). Shifts are years ahead; each test
// uses its own volunteers, so one test's sign-ups never overlap another's.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startApp, APP_DIR } from './harness.mjs';
let app; before(async () => { app = await startApp(APP_DIR, '/shifts'); }); after(() => app?.stop());

let n = 0;
const stamp = Date.now();
const as = (user, role) => (role ? { 'x-user-id': user, 'x-user-role': role } : { 'x-user-id': user });
const CO = as('cora', 'coordinator');
const hasError = (r) => assert.ok(typeof r.body?.error === 'string' && r.body.error.length > 0, `expected {"error": <message>}, got ${JSON.stringify(r.body)}`);
const ok = (r, status) => { assert.equal(r.status, status, JSON.stringify(r.body)); return r.body; };
const sameInstant = (got, want) => {
  assert.ok(typeof got === 'string' && got.endsWith('Z'), `expected a UTC time ending in Z, got ${got}`);
  assert.equal(Date.parse(got), Date.parse(want), `${got} should be the instant ${want}`);
};

/** A volunteer who signed themselves up, and the headers they call with. */
const volunteer = async () => {
  const userName = `vol${stamp % 100000}x${++n}`;
  const v = ok(await app.call('POST', '/volunteers', { fullName: `Volunteer ${n}`, phone: '+44 20 7946 0000', userName }, as(userName)), 201);
  return { ...v, who: as(userName) };
};
const shift = async (startsAt, endsAt, cap = 3, title = `Sorting ${++n}`) =>
  ok(await app.call('POST', '/shifts', { title, startsAt, endsAt, cap }, CO), 201);
const signUp = (shiftId, v, who = v.who) => app.call('POST', '/signups', { shiftId, volunteerId: v.id }, who);
const get = async (path, id) => ok(await app.call('GET', `/${path}/${id}`), 200);

test('a volunteer adds only themselves; a coordinator adds anyone; a user name is taken once', async () => {
  const body = { fullName: 'Priya Shah', phone: '07700 900123', userName: `priya${stamp}` };
  assert.equal((await app.call('POST', '/volunteers', body)).status, 401);
  const other = await app.call('POST', '/volunteers', body, as('someone-else'));
  assert.equal(other.status, 403, JSON.stringify(other.body)); hasError(other);
  const v = ok(await app.call('POST', '/volunteers', body, as(`priya${stamp}`)), 201);
  assert.equal(v.userName, `priya${stamp}`); assert.equal(v.shiftCount, 0);
  const dup = await app.call('POST', '/volunteers', { ...body, fullName: 'Priya Again' }, CO);
  assert.equal(dup.status, 409, JSON.stringify(dup.body)); hasError(dup);
  ok(await app.call('POST', '/volunteers', { fullName: 'Tom Ade', phone: '07700 900124', email: 'tom@example.org', userName: `tom${stamp}` }, CO), 201);
  for (const bad of [{ fullName: 'P' }, { phone: 'none' }, { email: 'nope' }]) {
    const r = await app.call('POST', '/volunteers', { ...body, userName: `b${++n}${stamp}`, ...bad }, CO); assert.equal(r.status, 400, JSON.stringify(bad)); hasError(r);
  }
});

test('only coordinators change or remove a volunteer', async () => {
  const v = await volunteer();
  assert.equal((await app.call('PATCH', `/volunteers/${v.id}`, { phone: '07700 900999' }, v.who)).status, 403);
  assert.equal(ok(await app.call('PATCH', `/volunteers/${v.id}`, { phone: '07700 900999' }, CO), 200).phone, '07700 900999');
  assert.equal((await app.call('DELETE', `/volunteers/${v.id}`, undefined, v.who)).status, 403);
  const none = await app.call('GET', '/volunteers/nope'); assert.equal(none.status, 404); hasError(none);
});

test('only coordinators add shifts: a title, a zone, an end after the start, at most 12 hours, 1 to 50 people, not in the past', async () => {
  const v = await volunteer();
  const body = { title: 'Saturday distribution', startsAt: '2031-05-03T09:00:00+01:00', endsAt: '2031-05-03T13:00:00+01:00', cap: 12 };
  assert.equal((await app.call('POST', '/shifts', body)).status, 401);
  assert.equal((await app.call('POST', '/shifts', body, v.who)).status, 403);
  const s = ok(await app.call('POST', '/shifts', { ...body, status: 'cancelled' }, CO), 201);
  sameInstant(s.startsAt, '2031-05-03T08:00:00Z'); sameInstant(s.endsAt, '2031-05-03T12:00:00Z');
  assert.equal(s.status, 'open'); assert.equal(s.filled, 0); assert.equal(s.spotsLeft, 12);
  const bad = [
    { title: 'Go' }, { title: 't'.repeat(81) }, { cap: 0 }, { cap: 51 }, { cap: 2.5 },
    { startsAt: '2031-05-03T09:00:00' }, { endsAt: '2031-05-03T07:00:00Z' }, { endsAt: '2031-05-03T08:00:00Z' },
    { endsAt: '2031-05-03T20:00:01Z' }, { startsAt: '2020-05-03T09:00:00Z', endsAt: '2020-05-03T10:00:00Z' },
  ];
  for (const extra of bad) {
    const r = await app.call('POST', '/shifts', { ...body, startsAt: '2031-05-03T08:00:00Z', ...extra }, CO);
    assert.equal(r.status, 400, JSON.stringify(extra)); hasError(r);
  }
  ok(await app.call('POST', '/shifts', { ...body, startsAt: '2031-05-03T08:00:00Z', endsAt: '2031-05-03T20:00:00Z', cap: 50 }, CO), 201);
  ok(await app.call('POST', '/shifts', { ...body, startsAt: '2031-05-03T08:00:00Z', cap: 1 }, CO), 201);
});

test('a volunteer signs themselves up; a coordinator signs up anyone; nobody signs up someone else', async () => {
  const s = await shift('2031-06-01T09:00:00Z', '2031-06-01T12:00:00Z');
  const [a, b] = [await volunteer(), await volunteer()];
  assert.equal((await app.call('POST', '/signups', { shiftId: s.id, volunteerId: a.id })).status, 401);
  const other = await signUp(s.id, a, b.who);
  assert.equal(other.status, 403, JSON.stringify(other.body)); hasError(other);
  const mine = ok(await app.call('POST', '/signups', { shiftId: s.id, volunteerId: a.id, status: 'cancelled', signedUpBy: 'x' }, a.who), 201);
  assert.equal(mine.status, 'confirmed'); assert.equal(mine.signedUpBy, a.userName);
  const forB = ok(await signUp(s.id, b, CO), 201);
  assert.equal(forB.signedUpBy, 'cora');
  const got = await get('shifts', s.id);
  assert.equal(got.filled, 2); assert.equal(got.spotsLeft, 1);
  assert.equal((await get('volunteers', a.id)).shiftCount, 1);
  assert.equal((await signUp('nope', a)).status, 400);
  assert.equal((await app.call('POST', '/signups', { shiftId: s.id, volunteerId: 'nope' }, CO)).status, 400);
});

test('a full shift takes nobody more, and nobody is on a shift twice', async () => {
  const s = await shift('2031-06-02T09:00:00Z', '2031-06-02T12:00:00Z', 2);
  const [a, b, c] = [await volunteer(), await volunteer(), await volunteer()];
  ok(await signUp(s.id, a), 201);
  const twice = await signUp(s.id, a);
  assert.equal(twice.status, 409, JSON.stringify(twice.body)); hasError(twice);
  ok(await signUp(s.id, b), 201);
  const full = await signUp(s.id, c);
  assert.equal(full.status, 409, JSON.stringify(full.body)); hasError(full);
  assert.equal((await signUp(s.id, c, CO)).status, 409, 'not for a coordinator either');
  assert.equal((await get('shifts', s.id)).spotsLeft, 0);
});

test('nobody works two shifts that overlap; back to back is fine', async () => {
  const a = await volunteer();
  const morning = await shift('2031-06-03T09:00:00Z', '2031-06-03T12:00:00Z');
  const lunch = await shift('2031-06-03T11:00:00Z', '2031-06-03T14:00:00Z');
  const afternoon = await shift('2031-06-03T12:00:00Z', '2031-06-03T15:00:00Z');
  ok(await signUp(morning.id, a), 201);
  const clash = await signUp(lunch.id, a);
  assert.equal(clash.status, 409, JSON.stringify(clash.body)); hasError(clash);
  ok(await signUp(afternoon.id, a), 201);
  assert.equal((await get('volunteers', a.id)).shiftCount, 2);
});

test('a cancelled sign-up frees the spot, and its volunteer can sign up again', async () => {
  const s = await shift('2031-06-04T09:00:00Z', '2031-06-04T12:00:00Z', 1);
  const [a, b, c] = [await volunteer(), await volunteer(), await volunteer()];
  const mine = ok(await signUp(s.id, a), 201);
  assert.equal((await app.call('POST', `/signups/${mine.id}/cancel`, undefined, b.who)).status, 403);
  assert.equal(ok(await app.call('POST', `/signups/${mine.id}/cancel`, undefined, a.who), 200).status, 'cancelled');
  const again = await app.call('POST', `/signups/${mine.id}/cancel`, undefined, a.who);
  assert.equal(again.status, 409, JSON.stringify(again.body)); hasError(again);
  assert.equal((await get('shifts', s.id)).spotsLeft, 1);
  assert.equal((await get('volunteers', a.id)).shiftCount, 0);
  const forB = ok(await signUp(s.id, b), 201);
  assert.equal(ok(await app.call('POST', `/signups/${forB.id}/cancel`, undefined, CO), 200).status, 'cancelled');
  ok(await signUp(s.id, a), 201);
  assert.equal((await signUp(s.id, c)).status, 409);
});

test("once someone has signed up, a shift's times stay, and it never takes fewer than have signed up", async () => {
  const s = await shift('2031-06-05T09:00:00Z', '2031-06-05T12:00:00Z', 3);
  const v = await volunteer();
  assert.equal((await app.call('PATCH', `/shifts/${s.id}`, { title: 'Van run' }, v.who)).status, 403);
  sameInstant(ok(await app.call('PATCH', `/shifts/${s.id}`, { startsAt: '2031-06-05T08:00:00Z' }, CO), 200).startsAt, '2031-06-05T08:00:00Z');
  ok(await signUp(s.id, v), 201);
  ok(await signUp(s.id, await volunteer()), 201);
  const moved = await app.call('PATCH', `/shifts/${s.id}`, { endsAt: '2031-06-05T13:00:00Z' }, CO);
  assert.equal(moved.status, 409, JSON.stringify(moved.body)); hasError(moved);
  const fewer = await app.call('PATCH', `/shifts/${s.id}`, { cap: 1 }, CO);
  assert.equal(fewer.status, 409, JSON.stringify(fewer.body)); hasError(fewer);
  const got = ok(await app.call('PATCH', `/shifts/${s.id}`, { cap: 2, title: 'Morning sort' }, CO), 200);
  assert.equal(got.cap, 2); assert.equal(got.spotsLeft, 0); assert.equal(got.title, 'Morning sort');
});

test('a shift with sign-ups is cancelled, not removed, and cancelling it cancels every sign-up on it', async () => {
  const s = await shift('2031-06-06T09:00:00Z', '2031-06-06T12:00:00Z', 3);
  const [a, b] = [await volunteer(), await volunteer()];
  const sa = ok(await signUp(s.id, a), 201);
  const sb = ok(await signUp(s.id, b), 201);
  assert.equal((await app.call('DELETE', `/shifts/${s.id}`, undefined, a.who)).status, 403);
  const held = await app.call('DELETE', `/shifts/${s.id}`, undefined, CO);
  assert.equal(held.status, 409, JSON.stringify(held.body)); hasError(held);
  assert.equal((await app.call('POST', `/shifts/${s.id}/cancel`, undefined, a.who)).status, 403);
  const c = ok(await app.call('POST', `/shifts/${s.id}/cancel`, undefined, CO), 200);
  assert.equal(c.status, 'cancelled'); assert.equal(c.filled, 0);
  assert.equal((await get('signups', sa.id)).status, 'cancelled');
  assert.equal((await get('signups', sb.id)).status, 'cancelled');
  assert.equal((await get('volunteers', a.id)).shiftCount, 0);
  const late = await signUp(s.id, await volunteer());
  assert.equal(late.status, 409, JSON.stringify(late.body)); hasError(late);
  assert.equal((await app.call('PATCH', `/shifts/${s.id}`, { title: 'Back on' }, CO)).status, 409, 'a cancelled shift is kept as it is');
  assert.equal((await app.call('POST', `/shifts/${s.id}/cancel`, undefined, CO)).status, 409);
  const empty = await shift('2031-06-06T13:00:00Z', '2031-06-06T14:00:00Z');
  const gone = await app.call('DELETE', `/shifts/${empty.id}`, undefined, CO);
  assert.equal(gone.status, 204); assert.equal(gone.body, undefined);
});

test("removing a volunteer removes their sign-ups too", async () => {
  const s = await shift('2031-06-07T09:00:00Z', '2031-06-07T12:00:00Z', 2);
  const v = await volunteer();
  const su = ok(await signUp(s.id, v), 201);
  assert.equal((await app.call('DELETE', `/volunteers/${v.id}`, undefined, CO)).status, 204);
  assert.equal((await app.call('GET', `/volunteers/${v.id}`)).status, 404);
  assert.equal((await app.call('GET', `/signups/${su.id}`)).status, 404);
  assert.equal((await get('shifts', s.id)).spotsLeft, 2);
});

test('a row lists its sign-ups, and sign-ups are found by shift, volunteer and status', async () => {
  const s = await shift('2031-06-08T09:00:00Z', '2031-06-08T12:00:00Z');
  const [a, b] = [await volunteer(), await volunteer()];
  const sa = ok(await signUp(s.id, a), 201);
  const sb = ok(await signUp(s.id, b), 201);
  ok(await app.call('POST', `/signups/${sb.id}/cancel`, undefined, b.who), 200);
  assert.equal(ok(await app.call('GET', `/shifts/${s.id}/signups`), 200).length, 2);
  assert.deepEqual(ok(await app.call('GET', `/volunteers/${a.id}/signups`), 200).map((x) => x.id), [sa.id]);
  assert.equal((await app.call('GET', '/shifts/nope/signups')).status, 404);
  assert.equal((await app.call('GET', '/volunteers/nope/signups')).status, 404);
  const live = ok(await app.call('GET', `/signups?shiftId=${s.id}&status=confirmed`), 200);
  assert.deepEqual(live.map((x) => x.id), [sa.id]);
  assert.deepEqual(ok(await app.call('GET', `/signups?volunteerId=${b.id}`), 200).map((x) => x.id), [sb.id]);
});

test('shifts are found by status, a range of start times and spots left, in time order', async () => {
  const day = '2031-07-1';
  const made = [];
  for (let i = 0; i < 5; i++) made.push(await shift(`${day}${i}T15:00:00Z`, `${day}${i}T17:00:00Z`, 1));
  ok(await signUp(made[1].id, await volunteer()), 201);
  ok(await app.call('POST', `/shifts/${made[3].id}/cancel`, undefined, CO), 200);
  const range = `startsAt.gte=${day}0T00:00:00Z&startsAt.lt=${day}5T00:00:00Z`;
  const all = ok(await app.call('GET', `/shifts?${range}`), 200);
  const times = all.map((x) => Date.parse(x.startsAt));
  assert.deepEqual(times, [...times].sort((a, b) => a - b), 'in time order');
  assert.ok(made.every((m) => all.some((x) => x.id === m.id)));
  const need = ok(await app.call('GET', `/shifts?${range}&status=open&spotsLeft.gte=1`), 200);
  const mine = need.filter((x) => made.some((m) => m.id === x.id)).map((x) => x.id).sort();
  assert.deepEqual(mine, [made[0].id, made[2].id, made[4].id].sort());
  const cancelled = ok(await app.call('GET', `/shifts?${range}&status=cancelled`), 200);
  assert.ok(cancelled.some((x) => x.id === made[3].id) && cancelled.every((x) => x.status === 'cancelled'));
});
