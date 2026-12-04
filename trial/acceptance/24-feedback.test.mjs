// Written from targets/feedback/requests.md only. Each test is one fact about the inbox's rules, so the file also
// serves as the feedback app's behaviour rubric (plans/final-trial-requests.md). Topic names carry the run's stamp, so
// each test's topics hold only its own feedback.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startApp, APP_DIR } from './harness.mjs';
let app; before(async () => { app = await startApp(APP_DIR, '/topics'); }); after(() => app?.stop());

let n = 0;
const stamp = Date.now();
const hasError = (r) => assert.ok(typeof r.body?.error === 'string' && r.body.error.length > 0, `expected {"error": <message>}, got ${JSON.stringify(r.body)}`);
const ok = (r, status) => { assert.equal(r.status, status, JSON.stringify(r.body)); return r.body; };
const sorted = (a) => [...a].sort();
const sameInstant = (got, want) => {
  assert.ok(typeof got === 'string' && got.endsWith('Z'), `expected a UTC time ending in Z, got ${got}`);
  assert.equal(Date.parse(got), Date.parse(want), `${got} should be the instant ${want}`);
};

const topic = async () => ok(await app.call('POST', '/topics', { name: `topic ${stamp} ${++n}` }), 201);
const send = (score, extra = {}) => app.call('POST', '/feedback', { score, comment: `Comment ${++n}`, channel: 'app', ...extra });
const feedback = async (score = 5, extra = {}) => ok(await send(score, extra), 201);
const move = (id, step) => app.call('POST', `/feedback/${id}/${step}`);
const link = (id, topicId, method) => app.call(method, `/feedback/${id}/topics/${topicId}`);
const getTopic = async (id) => ok(await app.call('GET', `/topics/${id}`), 200);
/** Feedback with one topic, triaged and closed. */
const closed = async () => {
  const t = await topic();
  const f = await feedback(4, { topicIds: [t.id] });
  ok(await move(f.id, 'triage'), 200);
  ok(await move(f.id, 'close'), 200);
  return f;
};

test('a topic name is 2 to 40 characters, kept in lower case, and taken once whatever its case', async () => {
  const t = ok(await app.call('POST', '/topics', { name: `Late Driver ${stamp}` }), 201);
  assert.equal(t.name, `late driver ${stamp}`); assert.equal(t.feedbackCount, 0); assert.equal(t.averageScore ?? null, null);
  const dup = await app.call('POST', '/topics', { name: `LATE DRIVER ${stamp}` });
  assert.equal(dup.status, 409, JSON.stringify(dup.body)); hasError(dup);
  for (const name of ['x', 'y'.repeat(41)]) assert.equal((await app.call('POST', '/topics', { name })).status, 400, name);
  const none = await app.call('GET', '/topics/nope'); assert.equal(none.status, 404); hasError(none);
});

test('new feedback is new, gets now when no time is given, and is answered in UTC', async () => {
  const before = Date.now();
  const f = ok(await send(9, { status: 'closed', sentiment: 'detractor' }), 201);
  assert.equal(f.status, 'new'); assert.equal(f.score, 9); assert.equal(f.channel, 'app');
  assert.deepEqual(f.areas, []); assert.deepEqual(f.topicIds, []);
  assert.ok(f.receivedAt.endsWith('Z') && Math.abs(Date.parse(f.receivedAt) - before) < 5 * 60 * 1000, `received now: ${f.receivedAt}`);
  const g = await feedback(3, { receivedAt: '2026-11-28T19:20:00+01:00', customerEmail: 'rosa@example.com', comment: 'Driver left the bags\nin the rain.' });
  sameInstant(g.receivedAt, '2026-11-28T18:20:00Z'); assert.equal(g.customerEmail, 'rosa@example.com');
  assert.equal(g.comment, 'Driver left the bags\nin the rain.');
  const none = await app.call('GET', '/feedback/nope'); assert.equal(none.status, 404); hasError(none);
});

test('a score of 0 to 6 is a detractor, 7 or 8 passive, 9 or 10 a promoter', async () => {
  for (const [score, sentiment] of [[0, 'detractor'], [6, 'detractor'], [7, 'passive'], [8, 'passive'], [9, 'promoter'], [10, 'promoter']]) {
    assert.equal((await feedback(score)).sentiment, sentiment, `score ${score}`);
  }
  const f = await feedback(6);
  assert.equal(ok(await app.call('PATCH', `/feedback/${f.id}`, { score: 9 }), 200).sentiment, 'promoter');
});

test('feedback is held to its limits', async () => {
  const future = new Date(Date.now() + 2 * 86400000).toISOString();
  const bad = [{ score: -1 }, { score: 11 }, { score: 7.5 }, { comment: '' }, { comment: 'c'.repeat(5001) }, { channel: 'fax' },
    { areas: ['parking'] }, { areas: ['billing', 'delivery', 'product', 'support', 'website', 'returns'] }, { customerEmail: 'rosa' },
    { receivedAt: future }, { receivedAt: '2026-11-28T18:20:00' }, { topicIds: ['nope'] }];
  for (const extra of bad) {
    const r = await send(5, extra); assert.equal(r.status, 400, JSON.stringify(extra).slice(0, 80)); hasError(r);
  }
  const all = await feedback(10, { areas: ['billing', 'delivery', 'product', 'support', 'website'], comment: 'c'.repeat(5000) });
  assert.equal(all.areas.length, 5);
  assert.deepEqual(sorted((await feedback(5, { areas: ['delivery', 'delivery', 'support'] })).areas), ['delivery', 'support'], 'one area twice counts once');
});

test('a piece of feedback has up to five topics, each once; a list sent in a change replaces the old one', async () => {
  const ts = [];
  for (let i = 0; i < 6; i++) ts.push(await topic());
  const f = await feedback(4, { topicIds: [ts[0].id, ts[1].id, ts[0].id] });
  assert.deepEqual(sorted(f.topicIds), sorted([ts[0].id, ts[1].id]));
  assert.equal((await send(4, { topicIds: ts.map((t) => t.id) })).status, 400, 'six topics');
  const changed = ok(await app.call('PATCH', `/feedback/${f.id}`, { topicIds: [ts[2].id] }), 200);
  assert.deepEqual(changed.topicIds, [ts[2].id]);
  assert.equal((await getTopic(ts[0].id)).feedbackCount, 0);
  assert.equal((await getTopic(ts[2].id)).feedbackCount, 1);
});

test('topics are added and taken off one at a time; repeating either changes nothing; never more than five', async () => {
  const ts = [];
  for (let i = 0; i < 6; i++) ts.push(await topic());
  const f = await feedback();
  assert.deepEqual(ok(await link(f.id, ts[0].id, 'PUT'), 200).topicIds, [ts[0].id]);
  assert.deepEqual(ok(await link(f.id, ts[0].id, 'PUT'), 200).topicIds, [ts[0].id]);
  for (const t of ts.slice(1, 5)) ok(await link(f.id, t.id, 'PUT'), 200);
  const sixth = await link(f.id, ts[5].id, 'PUT');
  assert.equal(sixth.status, 409, JSON.stringify(sixth.body)); hasError(sixth);
  assert.equal(ok(await link(f.id, ts[0].id, 'DELETE'), 200).topicIds.length, 4);
  assert.equal(ok(await link(f.id, ts[0].id, 'DELETE'), 200).topicIds.length, 4);
  assert.equal((await link(f.id, 'nope', 'PUT')).status, 404);
  assert.equal((await link('nope', ts[0].id, 'PUT')).status, 404);
  assert.ok(ok(await app.call('GET', `/topics/${ts[1].id}/feedback`), 200).some((x) => x.id === f.id));
  assert.equal((await app.call('GET', '/topics/nope/feedback')).status, 404);
});

test("each topic shows how much feedback has it and the average score, to two decimals", async () => {
  const t = await topic();
  const a = await feedback(3, { topicIds: [t.id] });
  assert.equal((await getTopic(t.id)).averageScore, 3);
  const b = await feedback(4);
  ok(await link(b.id, t.id, 'PUT'), 200);
  await feedback(4, { topicIds: [t.id] });
  let got = await getTopic(t.id);
  assert.equal(got.feedbackCount, 3); assert.equal(got.averageScore, 3.67);
  ok(await app.call('PATCH', `/feedback/${a.id}`, { score: 10 }), 200);
  assert.equal((await getTopic(t.id)).averageScore, 6);
  ok(await link(b.id, t.id, 'DELETE'), 200);
  got = await getTopic(t.id);
  assert.equal(got.feedbackCount, 2); assert.equal(got.averageScore, 7);
});

test('deleting a topic takes it off every piece of feedback that had it', async () => {
  const [t, u] = [await topic(), await topic()];
  const f = await feedback(5, { topicIds: [t.id, u.id] });
  const gone = await app.call('DELETE', `/topics/${t.id}`);
  assert.equal(gone.status, 204); assert.equal(gone.body, undefined);
  assert.deepEqual(ok(await app.call('GET', `/feedback/${f.id}`), 200).topicIds, [u.id]);
  assert.equal((await app.call('GET', `/topics/${t.id}`)).status, 404);
});

test('feedback is triaged once it has a topic, closed, and reopened back to triaged', async () => {
  const f = await feedback();
  assert.equal((await move(f.id, 'close')).status, 409, 'not triaged yet');
  const bare = await move(f.id, 'triage');
  assert.equal(bare.status, 409, JSON.stringify(bare.body)); hasError(bare);
  ok(await link(f.id, (await topic()).id, 'PUT'), 200);
  assert.equal(ok(await move(f.id, 'triage'), 200).status, 'triaged');
  assert.equal((await move(f.id, 'triage')).status, 409);
  assert.equal((await move(f.id, 'reopen')).status, 409, 'only closed feedback reopens');
  assert.equal(ok(await move(f.id, 'close'), 200).status, 'closed');
  assert.equal(ok(await move(f.id, 'reopen'), 200).status, 'triaged');
});

test('closed feedback is kept as it is, its topics included', async () => {
  const f = await closed();
  const t = await topic();
  const change = await app.call('PATCH', `/feedback/${f.id}`, { score: 10 });
  assert.equal(change.status, 409, JSON.stringify(change.body)); hasError(change);
  assert.equal((await app.call('PATCH', `/feedback/${f.id}`, { topicIds: [t.id] })).status, 409);
  assert.equal((await link(f.id, t.id, 'PUT')).status, 409);
  assert.equal((await link(f.id, f.topicIds[0], 'DELETE')).status, 409);
  const got = ok(await app.call('GET', `/feedback/${f.id}`), 200);
  assert.equal(got.score, 4); assert.deepEqual(got.topicIds, f.topicIds);
});

test('only new feedback is deleted', async () => {
  const spam = await feedback(0, { comment: 'Buy cheap watches' });
  const gone = await app.call('DELETE', `/feedback/${spam.id}`);
  assert.equal(gone.status, 204); assert.equal(gone.body, undefined);
  assert.equal((await app.call('GET', `/feedback/${spam.id}`)).status, 404);
  const t = await topic();
  const f = await feedback(5, { topicIds: [t.id] });
  ok(await move(f.id, 'triage'), 200);
  const held = await app.call('DELETE', `/feedback/${f.id}`);
  assert.equal(held.status, 409, JSON.stringify(held.body)); hasError(held);
  assert.equal((await app.call('DELETE', `/feedback/${(await closed()).id}`)).status, 409);
});

test('feedback is searched by words and found by channel, every picked area, topic, status, group, score and time, newest first, a page at a time', async () => {
  const word = `fz${stamp % 100000}`;
  const t = await topic();
  const made = [];
  for (let i = 0; i < 23; i++) {
    const day = String(1 + i).padStart(2, '0');
    made.push(await feedback(i % 11, {
      comment: `Order ${word} ref-${i}x`, channel: i % 2 ? 'email' : 'phone', receivedAt: `2026-10-${day}T10:00:00Z`,
      areas: i % 3 === 0 ? ['billing', 'delivery'] : ['delivery'], topicIds: i < 4 ? [t.id] : [],
    }));
  }
  const first = ok(await app.call('GET', `/feedback?q=${word.toUpperCase()}`), 200);
  assert.equal(first.total, 23); assert.equal(first.items.length, 20, 'twenty to a page when no limit is given');
  const rest = ok(await app.call('GET', `/feedback?q=${word}&limit=20&offset=20`), 200);
  const times = [...first.items, ...rest.items].map((x) => Date.parse(x.receivedAt));
  assert.deepEqual(times, [...times].sort((a, b) => b - a), 'newest first');
  const words = ok(await app.call('GET', `/feedback?q=REF-17X%20${word}`), 200);
  assert.deepEqual(words.items.map((x) => x.id), [made[17].id]);
  const both = ok(await app.call('GET', `/feedback?q=${word}&areas=billing&areas=delivery&limit=50`), 200);
  assert.equal(both.total, 8);
  assert.equal(ok(await app.call('GET', `/feedback?q=${word}&areas=delivery&limit=50`), 200).total, 23);
  assert.equal(ok(await app.call('GET', `/feedback?q=${word}&channel=email&limit=50`), 200).total, 11);
  assert.equal(ok(await app.call('GET', `/feedback?topicIds=${t.id}&limit=50`), 200).total, 4);
  const promoters = ok(await app.call('GET', `/feedback?q=${word}&sentiment=promoter&limit=50`), 200);
  assert.ok(promoters.total > 0 && promoters.items.every((x) => x.score >= 9));
  assert.equal(promoters.total, made.filter((m) => m.score >= 9).length);
  const mid = ok(await app.call('GET', `/feedback?q=${word}&score.gte=4&score.lte=6&limit=50`), 200);
  assert.equal(mid.total, made.filter((m) => m.score >= 4 && m.score <= 6).length);
  const week = ok(await app.call('GET', `/feedback?q=${word}&receivedAt.gte=2026-10-08T00:00:00Z&receivedAt.lt=2026-10-15T00:00:00Z`), 200);
  assert.equal(week.total, 7);
  ok(await move(made[0].id, 'triage'), 200);
  assert.deepEqual(ok(await app.call('GET', `/feedback?q=${word}&status=triaged`), 200).items.map((x) => x.id), [made[0].id]);
  const customer = await feedback(2, { customerEmail: `someone.${word}@example.com` });
  assert.ok(ok(await app.call('GET', `/feedback?q=someone.${word}`), 200).items.some((x) => x.id === customer.id), 'found by the email');
});
