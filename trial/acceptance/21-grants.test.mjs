// Written from targets/grants/requests.md only. Each test is one fact about the panel's rules, so the file also serves
// as the grants app's behaviour rubric (plans/final-trial-requests.md). Each test makes its own organisations and
// reviewers, so a reviewer's organisation never collides with another test's application by accident.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startApp, APP_DIR } from './harness.mjs';
let app; before(async () => { app = await startApp(APP_DIR, '/organisations'); }); after(() => app?.stop());

let n = 0;
const stamp = Date.now();
const as = (user, role) => (role ? { 'x-user-id': user, 'x-user-role': role } : { 'x-user-id': user });
const CHAIR = as('chloe', 'chair');
const ANN = as('ann');
const BOB = as('bob');
const SUMMARY = '## Murals for the bus station\n\nWe will paint **four murals** with young people from the estate, over twelve weekends, '
  + 'with two professional artists. The council has agreed the walls. Materials, artist fees and a closing event are included.';
const hasError = (r) => assert.ok(typeof r.body?.error === 'string' && r.body.error.length > 0, `expected {"error": <message>}, got ${JSON.stringify(r.body)}`);
const ok = (r, status) => { assert.equal(r.status, status, JSON.stringify(r.body)); return r.body; };

const org = async () => ok(await app.call('POST', '/organisations', { name: `Org ${stamp}-${++n}` }), 201);
/** A reviewer on the chair's list, from `organisationId`, with the headers they call with. */
const reviewer = async (organisationId) => {
  const userName = `rev${stamp % 100000}x${++n}`;
  const r = ok(await app.call('POST', '/reviewers', { userName, fullName: `Reviewer ${n}`, organisationId }, CHAIR), 201);
  return { ...r, who: as(userName, 'reviewer') };
};
/** Four reviewers from one organisation of their own. */
const panel = async () => { const o = await org(); return Promise.all([1, 2, 3, 4].map(() => reviewer(o.id))); };
const apply = (organisationId, who = ANN, extra = {}) =>
  app.call('POST', '/proposals', { organisationId, title: `Project ${++n}`, summary: SUMMARY, amountRequested: 12000, ...extra }, who);
const move = (id, step, who) => app.call('POST', `/proposals/${id}/${step}`, undefined, who);
const score = (proposalId, r, value = 8, extra = {}) => app.call('POST', '/reviews', { proposalId, score: value, ...extra }, r.who);
const get = async (id) => ok(await app.call('GET', `/proposals/${id}`), 200);
/** An application by Ann, submitted and sent for review. */
const inReview = async () => {
  const p = ok(await apply((await org()).id), 201);
  ok(await move(p.id, 'submit', ANN), 200);
  ok(await move(p.id, 'review', CHAIR), 200);
  return p;
};

test('anyone adds an organisation with a name no other has; only the chair changes it', async () => {
  const o = ok(await app.call('POST', '/organisations', { name: `Bus Station Arts ${stamp}`, website: 'https://busarts.example' }), 201);
  assert.equal(o.proposalCount, 0);
  assert.equal((await app.call('POST', '/organisations', { name: `Bus Station Arts ${stamp}` })).status, 409);
  assert.equal((await app.call('POST', '/organisations', { name: `Web ${stamp}`, website: 'busarts.example' })).status, 400);
  assert.equal((await app.call('PATCH', `/organisations/${o.id}`, { website: 'https://new.example' }, ANN)).status, 403);
  assert.equal(ok(await app.call('PATCH', `/organisations/${o.id}`, { website: 'https://new.example' }, CHAIR), 200).website, 'https://new.example');
  const none = await app.call('GET', '/organisations/nope'); assert.equal(none.status, 404); hasError(none);
});

test('only the chair keeps the list of reviewers, one per user name', async () => {
  const o = await org();
  const body = { userName: `rita${stamp}`, fullName: 'Rita Gomes', organisationId: o.id };
  assert.equal((await app.call('POST', '/reviewers', body)).status, 401);
  assert.equal((await app.call('POST', '/reviewers', body, as('rita', 'reviewer'))).status, 403);
  ok(await app.call('POST', '/reviewers', body, CHAIR), 201);
  assert.equal((await app.call('POST', '/reviewers', { ...body, fullName: 'Rita Again' }, CHAIR)).status, 409);
  assert.equal((await app.call('POST', '/reviewers', { ...body, userName: `x${stamp}`, organisationId: 'nope' }, CHAIR)).status, 400);
});

test('anyone signed in applies; it is a draft that belongs to them, with no reviews yet', async () => {
  const o = await org();
  const anon = await app.call('POST', '/proposals', { organisationId: o.id, title: 'Murals', summary: SUMMARY, amountRequested: 5000 });
  assert.equal(anon.status, 401, JSON.stringify(anon.body)); hasError(anon);
  const p = ok(await apply(o.id, ANN, { status: 'funded', applicantId: 'mallory', averageScore: 10 }), 201);
  assert.equal(p.status, 'draft'); assert.equal(p.applicantId, 'ann'); assert.equal(p.summary, SUMMARY);
  assert.equal(p.reviewCount, 0); assert.equal(p.averageScore ?? null, null); assert.equal(p.amountRequested, 12000);
  assert.equal((await app.call('GET', `/organisations/${o.id}`)).body.proposalCount, 1);
});

test('an application is held to its limits', async () => {
  const o = await org();
  const bad = [{ title: 'Art' }, { title: 't'.repeat(151) }, { summary: 's'.repeat(199) }, { summary: 's'.repeat(20001) },
    { amountRequested: 999.99 }, { amountRequested: 250000.01 }, { amountRequested: 1500.555 }, { organisationId: 'nope' }];
  for (const extra of bad) {
    const r = await apply(o.id, ANN, extra); assert.equal(r.status, 400, JSON.stringify(extra).slice(0, 60)); hasError(r);
  }
  ok(await apply(o.id, ANN, { amountRequested: 1000, summary: 's'.repeat(200) }), 201);
  ok(await apply(o.id, ANN, { amountRequested: 250000, summary: 's'.repeat(20000) }), 201);
});

test('only the applicant changes or deletes an application, and only while it is a draft', async () => {
  const p = ok(await apply((await org()).id), 201);
  assert.equal((await app.call('PATCH', `/proposals/${p.id}`, { amountRequested: 9000 }, BOB)).status, 403);
  assert.equal((await app.call('PATCH', `/proposals/${p.id}`, { amountRequested: 9000 }, CHAIR)).status, 403);
  const mine = ok(await app.call('PATCH', `/proposals/${p.id}`, { amountRequested: 9000, status: 'funded' }, ANN), 200);
  assert.equal(mine.amountRequested, 9000); assert.equal(mine.status, 'draft');
  ok(await move(p.id, 'submit', ANN), 200);
  const late = await app.call('PATCH', `/proposals/${p.id}`, { title: 'Changed after sending' }, ANN);
  assert.equal(late.status, 409, JSON.stringify(late.body)); hasError(late);
  assert.equal((await app.call('DELETE', `/proposals/${p.id}`, undefined, ANN)).status, 409);
  const d = ok(await apply((await org()).id), 201);
  assert.equal((await app.call('DELETE', `/proposals/${d.id}`, undefined, BOB)).status, 403);
  const gone = await app.call('DELETE', `/proposals/${d.id}`, undefined, ANN);
  assert.equal(gone.status, 204); assert.equal(gone.body, undefined);
});

test('the applicant submits, the chair sends it for review, nobody else does either', async () => {
  const p = ok(await apply((await org()).id), 201);
  assert.equal((await move(p.id, 'review', CHAIR)).status, 409, 'not submitted yet');
  assert.equal((await move(p.id, 'submit', BOB)).status, 403);
  assert.equal((await move(p.id, 'submit')).status, 401);
  assert.equal(ok(await move(p.id, 'submit', ANN), 200).status, 'submitted');
  assert.equal((await move(p.id, 'review', ANN)).status, 403);
  assert.equal(ok(await move(p.id, 'review', CHAIR), 200).status, 'in-review');
});

test('the applicant withdraws before review starts, never after', async () => {
  const draft = ok(await apply((await org()).id), 201);
  assert.equal(ok(await move(draft.id, 'withdraw', ANN), 200).status, 'withdrawn');
  assert.equal((await move(draft.id, 'submit', ANN)).status, 409, 'nothing happens after withdrawing');
  const sent = ok(await apply((await org()).id), 201);
  ok(await move(sent.id, 'submit', ANN), 200);
  assert.equal((await move(sent.id, 'withdraw', BOB)).status, 403);
  assert.equal(ok(await move(sent.id, 'withdraw', ANN), 200).status, 'withdrawn');
  const p = await inReview();
  const late = await move(p.id, 'withdraw', ANN);
  assert.equal(late.status, 409, JSON.stringify(late.body)); hasError(late);
});

test("only listed reviewers score, from 1 to 10, while it is under review, and the server keeps who scored", async () => {
  const [r1] = await panel();
  const p = ok(await apply((await org()).id), 201);
  assert.equal((await score(p.id, r1)).status, 409, 'not under review: a draft');
  ok(await move(p.id, 'submit', ANN), 200);
  assert.equal((await score(p.id, r1)).status, 409, 'not under review: submitted');
  ok(await move(p.id, 'review', CHAIR), 200);
  assert.equal((await app.call('POST', '/reviews', { proposalId: p.id, score: 8 })).status, 401);
  const stranger = await app.call('POST', '/reviews', { proposalId: p.id, score: 8 }, as('walkin', 'reviewer'));
  assert.equal(stranger.status, 403, JSON.stringify(stranger.body)); hasError(stranger);
  assert.equal((await app.call('POST', '/reviews', { proposalId: p.id, score: 8 }, ANN)).status, 403);
  for (const value of [0, 11, 7.5]) assert.equal((await score(p.id, r1, value)).status, 400, String(value));
  assert.equal((await score(p.id, r1, 8, { comments: 'c'.repeat(5001) })).status, 400);
  assert.equal((await score('nope', r1)).status, 400);
  const s = ok(await score(p.id, r1, 9, { comments: 'Strong community reach.', reviewerId: 'mallory' }), 201);
  assert.equal(s.reviewerId, r1.userName); assert.equal(s.score, 9); assert.equal(s.comments, 'Strong community reach.');
});

test('nobody scores an application from their own organisation', async () => {
  const home = await org();
  const insider = await reviewer(home.id);
  const p = ok(await apply(home.id), 201);
  ok(await move(p.id, 'submit', ANN), 200);
  ok(await move(p.id, 'review', CHAIR), 200);
  const r = await score(p.id, insider);
  assert.equal(r.status, 403, JSON.stringify(r.body)); hasError(r);
  assert.equal((await get(p.id)).reviewCount, 0);
});

test('a reviewer scores an application once, and it gets three scores, no more', async () => {
  const [r1, r2, r3, r4] = await panel();
  const p = await inReview();
  ok(await score(p.id, r1), 201);
  const twice = await score(p.id, r1, 5);
  assert.equal(twice.status, 409, JSON.stringify(twice.body)); hasError(twice);
  ok(await score(p.id, r2), 201);
  ok(await score(p.id, r3), 201);
  const fourth = await score(p.id, r4);
  assert.equal(fourth.status, 409, JSON.stringify(fourth.body)); hasError(fourth);
  assert.equal((await get(p.id)).reviewCount, 3);
  assert.equal(ok(await app.call('GET', `/proposals/${p.id}/reviews`), 200).length, 3);
  assert.equal((await app.call('GET', '/proposals/nope/reviews')).status, 404);
});

test('the average is the mean of the scores, to two decimals', async () => {
  const [r1, r2, r3] = await panel();
  const p = await inReview();
  ok(await score(p.id, r1, 7), 201);
  assert.equal((await get(p.id)).averageScore, 7);
  ok(await score(p.id, r2, 8), 201);
  assert.equal((await get(p.id)).averageScore, 7.5);
  ok(await score(p.id, r3, 8), 201);
  const got = await get(p.id);
  assert.equal(got.averageScore, 7.67); assert.equal(got.reviewCount, 3);
});

test('a reviewer changes or takes back only their own score, and only while under review', async () => {
  const [r1, r2, r3] = await panel();
  const p = await inReview();
  const s = ok(await score(p.id, r1, 4), 201);
  assert.equal((await app.call('PATCH', `/reviews/${s.id}`, { score: 9 }, r2.who)).status, 403);
  assert.equal((await app.call('PATCH', `/reviews/${s.id}`, { score: 9 }, CHAIR)).status, 403);
  assert.equal(ok(await app.call('PATCH', `/reviews/${s.id}`, { score: 9 }, r1.who), 200).score, 9);
  assert.equal((await get(p.id)).averageScore, 9);
  assert.equal((await app.call('DELETE', `/reviews/${s.id}`, undefined, r2.who)).status, 403);
  assert.equal((await app.call('DELETE', `/reviews/${s.id}`, undefined, r1.who)).status, 204);
  assert.equal((await get(p.id)).reviewCount, 0);
  const a = ok(await score(p.id, r1, 8), 201);
  ok(await score(p.id, r2, 8), 201);
  ok(await score(p.id, r3, 8), 201);
  ok(await move(p.id, 'fund', CHAIR), 200);
  assert.equal((await app.call('PATCH', `/reviews/${a.id}`, { score: 1 }, r1.who)).status, 409);
  assert.equal((await app.call('DELETE', `/reviews/${a.id}`, undefined, r1.who)).status, 409);
  assert.equal((await get(p.id)).averageScore, 8);
});

test('the chair decides only with three scores, and funds only an average of 7 or more', async () => {
  const [r1, r2, r3] = await panel();
  const p = await inReview();
  ok(await score(p.id, r1, 7), 201);
  ok(await score(p.id, r2, 7), 201);
  for (const step of ['fund', 'decline']) {
    const r = await move(p.id, step, CHAIR);
    assert.equal(r.status, 409, `${step} with two scores: ${JSON.stringify(r.body)}`); hasError(r);
  }
  ok(await score(p.id, r3, 6), 201);
  const low = await move(p.id, 'fund', CHAIR);
  assert.equal(low.status, 409, `an average of 6.67: ${JSON.stringify(low.body)}`); hasError(low);
  assert.equal((await move(p.id, 'decline', ANN)).status, 403);
  assert.equal((await move(p.id, 'decline', r1.who)).status, 403);
  assert.equal(ok(await move(p.id, 'decline', CHAIR), 200).status, 'declined');
  const q = await inReview();
  for (const r of [r1, r2, r3]) ok(await score(q.id, r, 7), 201);
  assert.equal((await move(q.id, 'fund', r1.who)).status, 403);
  assert.equal(ok(await move(q.id, 'fund', CHAIR), 200).status, 'funded');
  for (const [step, who] of [['decline', CHAIR], ['withdraw', ANN], ['review', CHAIR], ['submit', ANN]]) {
    assert.equal((await move(q.id, step, who)).status, 409, `${step} after funding`);
  }
});

test('an organisation or reviewer still in use is not removed, and only the chair removes them', async () => {
  const o = await org();
  ok(await apply(o.id), 201);
  assert.equal((await app.call('DELETE', `/organisations/${o.id}`, undefined, ANN)).status, 403);
  assert.equal((await app.call('DELETE', `/organisations/${o.id}`, undefined, CHAIR)).status, 409);
  const ro = await org();
  const r = await reviewer(ro.id);
  assert.equal((await app.call('DELETE', `/organisations/${ro.id}`, undefined, CHAIR)).status, 409, 'it has a reviewer');
  const p = await inReview();
  ok(await score(p.id, r), 201);
  assert.equal((await app.call('DELETE', `/reviewers/${r.id}`, undefined, CHAIR)).status, 409, 'they have scored');
  const idle = await reviewer(ro.id);
  assert.equal((await app.call('DELETE', `/reviewers/${idle.id}`, undefined, ANN)).status, 403);
  assert.equal((await app.call('DELETE', `/reviewers/${idle.id}`, undefined, CHAIR)).status, 204);
  const empty = await org();
  assert.equal((await app.call('DELETE', `/organisations/${empty.id}`, undefined, CHAIR)).status, 204);
});

test('applications are searched by words and found by status, organisation, amount and lowest average, a page at a time', async () => {
  const o = await org();
  const word = `gx${stamp % 100000}`;
  const made = [];
  for (let i = 0; i < 12; i++) made.push(ok(await apply(o.id, ANN, { amountRequested: 1000 * (i + 1), title: i < 2 ? `Choir ${word} tour ${i}` : `Project ${word} ${i}` }), 201));
  const first = ok(await app.call('GET', `/proposals?organisationId=${o.id}`), 200);
  assert.equal(first.total, 12); assert.equal(first.items.length, 10, 'ten to a page when no limit is given');
  assert.equal(ok(await app.call('GET', `/proposals?organisationId=${o.id}&limit=10&offset=10`), 200).items.length, 2);
  const mid = ok(await app.call('GET', `/proposals?organisationId=${o.id}&amountRequested.gte=3000&amountRequested.lte=5000`), 200);
  assert.equal(mid.total, 3);
  const hits = ok(await app.call('GET', `/proposals?q=TOUR%20${word}`), 200);
  assert.deepEqual(hits.items.map((x) => x.id).sort(), [made[0].id, made[1].id].sort());
  const [r1, r2, r3] = await panel();
  for (const [p, scores] of [[made[0], [9, 9, 8]], [made[1], [5, 6, 7]]]) {
    ok(await move(p.id, 'submit', ANN), 200);
    ok(await move(p.id, 'review', CHAIR), 200);
    for (const [i, r] of [r1, r2, r3].entries()) ok(await score(p.id, r, scores[i]), 201);
  }
  const strong = ok(await app.call('GET', `/proposals?organisationId=${o.id}&averageScore.gte=7`), 200);
  assert.deepEqual(strong.items.map((x) => x.id), [made[0].id]);
  const reviewing = ok(await app.call('GET', `/proposals?organisationId=${o.id}&status=in-review`), 200);
  assert.equal(reviewing.total, 2);
});
