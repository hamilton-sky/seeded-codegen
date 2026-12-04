// Written from targets/conference/requests.md only. Each test is one fact about the programme's rules, so the file
// also serves as the conference app's behaviour rubric (plans/final-trial-requests.md). Each test plans in its own
// room with its own speakers, so one test's sessions never clash with another's.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startApp, APP_DIR } from './harness.mjs';
let app; before(async () => { app = await startApp(APP_DIR, '/speakers'); }); after(() => app?.stop());

let n = 0;
const stamp = Date.now();
const hasError = (r) => assert.ok(typeof r.body?.error === 'string' && r.body.error.length > 0, `expected {"error": <message>}, got ${JSON.stringify(r.body)}`);
const ok = (r, status) => { assert.equal(r.status, status, JSON.stringify(r.body)); return r.body; };
const sameInstant = (got, want) => {
  assert.ok(typeof got === 'string' && got.endsWith('Z'), `expected a UTC time ending in Z, got ${got}`);
  assert.equal(Date.parse(got), Date.parse(want), `${got} should be the instant ${want}`);
};
const sorted = (a) => [...a].sort();

const speaker = async (extra = {}) => ok(await app.call('POST', '/speakers', { fullName: `Speaker ${++n}`, email: `s${n}.${stamp}@talks.example`, ...extra }), 201);
const room = async (capacity = 100) => ok(await app.call('POST', '/rooms', { name: `Room ${stamp}-${++n}`, capacity }), 201);
const ABSTRACT = 'We show how a **small team** ships a schema change to forty services in one afternoon.';
const propose = (roomId, speakerIds, startsAt, endsAt, extra = {}) =>
  app.call('POST', '/sessions', { title: `Talk number ${++n}`, roomId, speakerIds, startsAt, endsAt, level: 'intro', tracks: ['web'], ...extra });
const session = async (...args) => ok(await propose(...args), 201);
const move = (id, step) => app.call('POST', `/sessions/${id}/${step}`);
const link = (id, speakerId, method) => app.call(method, `/sessions/${id}/speakers/${speakerId}`);

test('a speaker has an email no other speaker has, a Markdown bio kept as written, and an http(s) website', async () => {
  const bio = '# Ada\n\nWorks on *compilers*.\n\n- Talks: 12\n- [Blog](https://ada.example)';
  const s = ok(await app.call('POST', '/speakers', { fullName: 'Ada Byron', email: `ada.${stamp}@talks.example`, bio, website: 'https://ada.example' }), 201);
  assert.equal(s.bio, bio); assert.equal(s.sessionCount, 0); assert.equal(s.website, 'https://ada.example');
  const dup = await app.call('POST', '/speakers', { fullName: 'Ada Again', email: `ada.${stamp}@talks.example` });
  assert.equal(dup.status, 409, JSON.stringify(dup.body)); hasError(dup);
  for (const bad of [{ fullName: 'A' }, { fullName: 'x'.repeat(101) }, { email: 'nope' }, { bio: 'b'.repeat(3001) }, { website: 'ada.example' }, { website: 'ftp://ada.example' }]) {
    const r = await app.call('POST', '/speakers', { fullName: 'Valid Name', email: `v${++n}.${stamp}@talks.example`, ...bad });
    assert.equal(r.status, 400, JSON.stringify(bad).slice(0, 60)); hasError(r);
  }
  const none = await app.call('GET', '/speakers/nope'); assert.equal(none.status, 404); hasError(none);
});

test('a room has a name no other room has and seats 10 to 2000', async () => {
  const r = ok(await app.call('POST', '/rooms', { name: `Auditorium ${stamp}`, capacity: 2000 }), 201);
  assert.equal(r.capacity, 2000);
  assert.equal((await app.call('POST', '/rooms', { name: `Auditorium ${stamp}`, capacity: 50 })).status, 409);
  for (const capacity of [9, 2001, 12.5]) assert.equal((await app.call('POST', '/rooms', { name: `Odd ${stamp}-${capacity}`, capacity })).status, 400, String(capacity));
  ok(await app.call('POST', '/rooms', { name: `Booth ${stamp}`, capacity: 10 }), 201);
});

test('a session starts as a draft; times come back in UTC; tracks and speakers are kept without repeats', async () => {
  const rm = await room();
  const [a, b] = [await speaker(), await speaker()];
  const s = ok(await propose(rm.id, [a.id, b.id, a.id], '2031-09-15T10:30:00+01:00', '2031-09-15T11:15:00+01:00', { tracks: ['ai', 'data', 'ai'], level: 'advanced', status: 'published', abstract: ABSTRACT }), 201);
  assert.equal(s.status, 'draft'); assert.equal(s.level, 'advanced'); assert.equal(s.abstract, ABSTRACT);
  sameInstant(s.startsAt, '2031-09-15T09:30:00Z'); sameInstant(s.endsAt, '2031-09-15T10:15:00Z');
  assert.deepEqual(sorted(s.tracks), ['ai', 'data']);
  assert.deepEqual(sorted(s.speakerIds), sorted([a.id, b.id]));
  const got = ok(await app.call('GET', `/sessions/${s.id}`), 200);
  assert.deepEqual(sorted(got.speakerIds), sorted([a.id, b.id]));
  assert.equal((await app.call('GET', `/speakers/${a.id}`)).body.sessionCount, 1);
});

test('a session is held to its limits: title, length, zone, level, one to three known tracks, one to four known speakers', async () => {
  const rm = await room();
  const sp = await Promise.all([1, 2, 3, 4, 5].map(() => speaker()));
  const at = ['2031-09-16T09:00:00Z', '2031-09-16T10:00:00Z'];
  const bad = [
    { title: 'Talk' }, { title: 't'.repeat(151) }, { abstract: 'a'.repeat(5001) }, { level: 'expert' },
    { tracks: [] }, { tracks: ['ai', 'web', 'data', 'design'] }, { tracks: ['blockchain'] },
    { speakerIds: [] }, { speakerIds: sp.map((x) => x.id) }, { speakerIds: ['nope'] }, { roomId: 'nope' },
  ];
  for (const extra of bad) {
    const r = await propose(rm.id, [sp[0].id], ...at, extra);
    assert.equal(r.status, 400, JSON.stringify(extra).slice(0, 80)); hasError(r);
  }
  for (const [startsAt, endsAt] of [['2031-09-16T09:00:00', '2031-09-16T10:00:00'], ['2031-09-16T10:00:00Z', '2031-09-16T10:00:00Z'], ['2031-09-16T10:00:00Z', '2031-09-16T09:00:00Z'], ['2031-09-16T10:00:00Z', '2031-09-16T10:10:00Z'], ['2031-09-16T10:00:00Z', '2031-09-16T13:01:00Z']]) {
    const r = await propose(rm.id, [sp[0].id], startsAt, endsAt);
    assert.equal(r.status, 400, `${startsAt} to ${endsAt}: ${JSON.stringify(r.body)}`); hasError(r);
  }
  ok(await propose(rm.id, sp.slice(0, 4).map((x) => x.id), '2031-09-16T10:00:00Z', '2031-09-16T10:15:00Z', { tracks: ['ai', 'web', 'data'] }), 201);
  ok(await propose(rm.id, [sp[4].id], '2031-09-16T11:00:00Z', '2031-09-16T14:00:00Z'), 201);
});

test('a room never hosts two sessions at once; back to back is fine', async () => {
  const rm = await room();
  ok(await propose(rm.id, [(await speaker()).id], '2031-09-17T09:00:00Z', '2031-09-17T10:00:00Z'), 201);
  for (const [s, e] of [['2031-09-17T09:30:00Z', '2031-09-17T10:30:00Z'], ['2031-09-17T08:30:00Z', '2031-09-17T09:15:00Z'], ['2031-09-17T08:00:00Z', '2031-09-17T11:00:00Z']]) {
    const r = await propose(rm.id, [(await speaker()).id], s, e);
    assert.equal(r.status, 409, `${s}..${e}: ${JSON.stringify(r.body)}`); hasError(r);
  }
  ok(await propose(rm.id, [(await speaker()).id], '2031-09-17T10:00:00Z', '2031-09-17T10:45:00Z'), 201);
  ok(await propose(rm.id, [(await speaker()).id], '2031-09-17T08:15:00Z', '2031-09-17T09:00:00Z'), 201);
});

test('no speaker is in two sessions at once, in any room', async () => {
  const [r1, r2] = [await room(), await room()];
  const a = await speaker();
  ok(await propose(r1.id, [a.id], '2031-09-18T09:00:00Z', '2031-09-18T10:00:00Z'), 201);
  const clash = await propose(r2.id, [(await speaker()).id, a.id], '2031-09-18T09:45:00Z', '2031-09-18T10:30:00Z');
  assert.equal(clash.status, 409, JSON.stringify(clash.body)); hasError(clash);
  ok(await propose(r2.id, [a.id], '2031-09-18T10:00:00Z', '2031-09-18T10:30:00Z'), 201);
});

test('the clash rules hold when a session is changed', async () => {
  const rm = await room();
  const [a, b] = [await speaker(), await speaker()];
  const first = await session(rm.id, [a.id], '2031-09-19T09:00:00Z', '2031-09-19T10:00:00Z');
  const second = await session((await room()).id, [b.id], '2031-09-19T09:00:00Z', '2031-09-19T10:00:00Z');
  assert.equal((await app.call('PATCH', `/sessions/${second.id}`, { roomId: rm.id })).status, 409, 'moved into a busy room');
  assert.equal((await app.call('PATCH', `/sessions/${second.id}`, { speakerIds: [b.id, a.id] })).status, 409, 'given a busy speaker');
  const later = ok(await app.call('PATCH', `/sessions/${second.id}`, { roomId: rm.id, startsAt: '2031-09-19T10:00:00Z', endsAt: '2031-09-19T11:00:00Z' }), 200);
  assert.equal(later.roomId, rm.id);
  const replaced = ok(await app.call('PATCH', `/sessions/${first.id}`, { speakerIds: [b.id], status: 'published' }), 200);
  assert.deepEqual(replaced.speakerIds, [b.id], 'a list sent in a change replaces the whole list'); assert.equal(replaced.status, 'draft');
  assert.equal((await app.call('GET', `/speakers/${a.id}`)).body.sessionCount, 0);
  assert.equal((await app.call('PATCH', `/sessions/${first.id}`, { endsAt: '2031-09-19T10:30:00Z' })).status, 409, 'now runs into the next session in the room');
});

test('a session is published only with an abstract', async () => {
  const s = await session((await room()).id, [(await speaker()).id], '2031-09-20T09:00:00Z', '2031-09-20T10:00:00Z');
  const bare = await move(s.id, 'publish');
  assert.equal(bare.status, 409, JSON.stringify(bare.body)); hasError(bare);
  ok(await app.call('PATCH', `/sessions/${s.id}`, { abstract: ABSTRACT }), 200);
  assert.equal(ok(await move(s.id, 'publish'), 200).status, 'published');
  assert.equal((await move(s.id, 'publish')).status, 409);
  assert.equal((await move(s.id, 'reopen')).status, 409, 'only a cancelled session reopens');
});

test("a cancelled session frees its room and speakers, can't be changed, and reopens only if they are still free", async () => {
  const rm = await room();
  const a = await speaker();
  const s = await session(rm.id, [a.id], '2031-09-21T09:00:00Z', '2031-09-21T10:00:00Z', { abstract: ABSTRACT });
  ok(await move(s.id, 'publish'), 200);
  assert.equal(ok(await move(s.id, 'cancel'), 200).status, 'cancelled');
  assert.equal((await app.call('GET', `/speakers/${a.id}`)).body.sessionCount, 0, 'cancelled sessions are not counted');
  const frozen = await app.call('PATCH', `/sessions/${s.id}`, { title: 'Renamed while cancelled' });
  assert.equal(frozen.status, 409, JSON.stringify(frozen.body)); hasError(frozen);
  assert.equal((await move(s.id, 'cancel')).status, 409);
  const taker = await session(rm.id, [(await speaker()).id], '2031-09-21T09:30:00Z', '2031-09-21T10:30:00Z');
  const blocked = await move(s.id, 'reopen');
  assert.equal(blocked.status, 409, JSON.stringify(blocked.body)); hasError(blocked);
  ok(await move(taker.id, 'cancel'), 200);
  assert.equal(ok(await move(s.id, 'reopen'), 200).status, 'draft');
  const d = await session((await room()).id, [(await speaker()).id], '2031-09-21T12:00:00Z', '2031-09-21T13:00:00Z');
  assert.equal(ok(await move(d.id, 'cancel'), 200).status, 'cancelled', 'a draft can be cancelled');
});

test('speakers are added and taken off one at a time; repeating either changes nothing', async () => {
  const s = await session((await room()).id, [(await speaker()).id], '2031-09-22T09:00:00Z', '2031-09-22T10:00:00Z');
  const b = await speaker();
  const added = ok(await link(s.id, b.id, 'PUT'), 200);
  assert.ok(added.speakerIds.includes(b.id)); assert.equal(added.speakerIds.length, 2);
  assert.equal(ok(await link(s.id, b.id, 'PUT'), 200).speakerIds.length, 2);
  assert.ok(ok(await app.call('GET', `/speakers/${b.id}/sessions`), 200).some((x) => x.id === s.id));
  const removed = ok(await link(s.id, b.id, 'DELETE'), 200);
  assert.ok(!removed.speakerIds.includes(b.id)); assert.equal(removed.speakerIds.length, 1);
  assert.equal(ok(await link(s.id, b.id, 'DELETE'), 200).speakerIds.length, 1);
  assert.equal((await link(s.id, 'nope', 'PUT')).status, 404);
  assert.equal((await link('nope', b.id, 'PUT')).status, 404);
  assert.equal((await app.call('GET', '/speakers/nope/sessions')).status, 404);
});

test('a session never has more than four speakers or fewer than one, and a linked speaker must be free', async () => {
  const rm = await room();
  const four = await Promise.all([1, 2, 3, 4].map(() => speaker()));
  const s = await session(rm.id, four.map((x) => x.id), '2031-09-23T09:00:00Z', '2031-09-23T10:00:00Z');
  const fifth = await link(s.id, (await speaker()).id, 'PUT');
  assert.equal(fifth.status, 409, JSON.stringify(fifth.body)); hasError(fifth);
  const lone = await session((await room()).id, [(await speaker()).id], '2031-09-23T09:00:00Z', '2031-09-23T10:00:00Z');
  const last = await link(lone.id, lone.speakerIds[0], 'DELETE');
  assert.equal(last.status, 409, JSON.stringify(last.body)); hasError(last);
  const busy = await link(lone.id, four[0].id, 'PUT');
  assert.equal(busy.status, 409, 'that speaker is in the other room at the same time');
});

test("removing a speaker takes them off their sessions, unless one would be left with nobody", async () => {
  const [a, b, c] = [await speaker(), await speaker(), await speaker()];
  const shared = await session((await room()).id, [a.id, b.id], '2031-09-24T09:00:00Z', '2031-09-24T10:00:00Z');
  const gone = await app.call('DELETE', `/speakers/${a.id}`);
  assert.equal(gone.status, 204); assert.equal(gone.body, undefined);
  assert.deepEqual(ok(await app.call('GET', `/sessions/${shared.id}`), 200).speakerIds, [b.id]);
  const held = await app.call('DELETE', `/speakers/${b.id}`);
  assert.equal(held.status, 409, JSON.stringify(held.body)); hasError(held);
  const solo = await session((await room()).id, [c.id], '2031-09-24T11:00:00Z', '2031-09-24T12:00:00Z');
  ok(await move(solo.id, 'cancel'), 200);
  assert.equal((await app.call('DELETE', `/speakers/${c.id}`)).status, 204, 'a cancelled session may be left with nobody');
  assert.equal((await app.call('GET', `/speakers/${c.id}`)).status, 404);
});

test('a room with sessions is not removed', async () => {
  const rm = await room();
  const s = await session(rm.id, [(await speaker()).id], '2031-09-25T09:00:00Z', '2031-09-25T10:00:00Z');
  const held = await app.call('DELETE', `/rooms/${rm.id}`);
  assert.equal(held.status, 409, JSON.stringify(held.body)); hasError(held);
  assert.equal((await app.call('DELETE', `/sessions/${s.id}`)).status, 204);
  assert.equal((await app.call('DELETE', `/rooms/${rm.id}`)).status, 204);
});

test('sessions are searched by words in the title or abstract, in any order and any case', async () => {
  const rm = await room();
  const word = `zk${stamp % 100000}`;
  const a = await session(rm.id, [(await speaker()).id], '2031-09-26T09:00:00Z', '2031-09-26T10:00:00Z', { title: `Scaling ${word} queues` });
  const b = await session(rm.id, [(await speaker()).id], '2031-09-26T10:00:00Z', '2031-09-26T11:00:00Z', { abstract: `How we keep ${word.toUpperCase()} QUEUES short.` });
  await session(rm.id, [(await speaker()).id], '2031-09-26T11:00:00Z', '2031-09-26T12:00:00Z', { title: `Scaling ${word} caches` });
  const hits = ok(await app.call('GET', `/sessions?q=queues%20${word.toUpperCase()}`), 200);
  assert.deepEqual(sorted(hits.items.map((x) => x.id)), sorted([a.id, b.id]));
});

test('sessions are found by room, speaker, every picked track, level, status and start time, in time order, a page at a time', async () => {
  const rm = await room();
  const star = await speaker();
  const made = [];
  for (let i = 0; i < 22; i++) {
    const h = String(8 + Math.floor(i / 2)).padStart(2, '0');
    const m = i % 2 ? '30' : '00';
    const tracks = i % 3 === 0 ? ['ai', 'data'] : i % 3 === 1 ? ['ai'] : ['data', 'security'];
    const ids = i < 3 ? [star.id] : [(await speaker()).id];
    made.push(await session(rm.id, ids, `2031-10-0${i % 2 ? 2 : 1}T${h}:${m}:00Z`, `2031-10-0${i % 2 ? 2 : 1}T${h}:${i % 2 ? '59' : '29'}:00Z`, { tracks, level: i % 2 ? 'advanced' : 'intro' }));
  }
  const first = ok(await app.call('GET', `/sessions?roomId=${rm.id}`), 200);
  assert.equal(first.total, 22); assert.equal(first.items.length, 20, 'twenty to a page when no limit is given');
  const rest = ok(await app.call('GET', `/sessions?roomId=${rm.id}&limit=20&offset=20`), 200);
  const times = [...first.items, ...rest.items].map((x) => Date.parse(x.startsAt));
  assert.deepEqual(times, [...times].sort((a, b) => a - b), 'in time order');
  const both = ok(await app.call('GET', `/sessions?roomId=${rm.id}&tracks=ai&tracks=data&limit=50`), 200);
  assert.equal(both.total, 8); assert.ok(both.items.every((x) => x.tracks.includes('ai') && x.tracks.includes('data')));
  const ai = ok(await app.call('GET', `/sessions?roomId=${rm.id}&tracks=ai&limit=50`), 200);
  assert.equal(ai.total, 15);
  const theirs = ok(await app.call('GET', `/sessions?speakerIds=${star.id}`), 200);
  assert.deepEqual(sorted(theirs.items.map((x) => x.id)), sorted(made.slice(0, 3).map((x) => x.id)));
  const dayTwo = ok(await app.call('GET', `/sessions?roomId=${rm.id}&startsAt.gte=2031-10-02T00:00:00Z&startsAt.lt=2031-10-03T00:00:00Z&limit=50`), 200);
  assert.equal(dayTwo.total, 11); assert.ok(dayTwo.items.every((x) => x.level === 'advanced'));
  const intro = ok(await app.call('GET', `/sessions?roomId=${rm.id}&level=intro&limit=50`), 200);
  assert.equal(intro.total, 11);
  ok(await move(made[0].id, 'cancel'), 200);
  const cancelled = ok(await app.call('GET', `/sessions?roomId=${rm.id}&status=cancelled`), 200);
  assert.deepEqual(cancelled.items.map((x) => x.id), [made[0].id]);
});
