// Written from targets/claims/requests.md only. Each test is one fact about the office's rules, so the file also
// serves as the claims app's behaviour rubric (plans/final-trial-requests.md).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startApp, APP_DIR } from './harness.mjs';
let app; before(async () => { app = await startApp(APP_DIR, '/policies'); }); after(() => app?.stop());

let n = 0;
/** Who is calling: a user name, and a role for staff. */
const as = (user, role) => (role ? { 'x-user-id': user, 'x-user-role': role } : { 'x-user-id': user });
const ANN = as('ann');
const BOB = as('bob');
const ADJ = as('ada', 'adjuster');
const ADJ2 = as('abe', 'adjuster');
const FIN = as('fin', 'finance');
const MGR = as('meg', 'manager');
const hasError = (r) => assert.ok(typeof r.body?.error === 'string' && r.body.error.length > 0, `expected {"error": <message>}, got ${JSON.stringify(r.body)}`);
const ok = (r, status) => { assert.equal(r.status, status, JSON.stringify(r.body)); return r.body; };

const policy = async (product = 'car') => ok(await app.call('POST', '/policies', { number: `P-${Date.now()}-${++n}`, holder: `Holder ${n}`, product, coverageLimit: 10000 }), 201);
const claim = async (policyId, who = ANN, cause = 'accident') =>
  ok(await app.call('POST', '/claims', { policyId, summary: `Claim ${++n}`, cause, incidentDate: '2026-11-03' }, who), 201);
const item = async (claimId, quantity, unitPrice, who = ANN) =>
  app.call('POST', '/claim-items', { claimId, description: `Item ${++n}`, quantity, unitPrice }, who);
const move = (id, step, who) => app.call('POST', `/claims/${id}/${step}`, undefined, who);
const assess = (claimId, who = ADJ, recommendation = 'pay') => app.call('POST', '/assessments', { claimId, recommendation, amount: 250 }, who);
const statusOf = async (id) => (await app.call('GET', `/claims/${id}`)).body.status;
/** A claim with one item, sent in and under review. */
const inReview = async (who = ANN) => {
  const p = await policy();
  const c = await claim(p.id, who);
  ok(await item(c.id, 1, 400, who), 201);
  ok(await move(c.id, 'submit', who), 200);
  ok(await move(c.id, 'review', ADJ), 200);
  return c;
};

test('a policy has a number no other policy has; an unknown id is 404', async () => {
  const p = await policy('home');
  assert.equal(p.product, 'home'); assert.equal(p.claimCount, 0); assert.ok(p.id !== undefined && p.id !== null);
  const again = await app.call('POST', '/policies', { number: p.number, holder: 'Someone', product: 'car', coverageLimit: 1 });
  assert.equal(again.status, 409, JSON.stringify(again.body)); hasError(again);
  for (const bad of [{ number: 'X-1', holder: 'H', product: 'boat', coverageLimit: 1 }, { holder: 'H', product: 'car', coverageLimit: 1 }]) {
    const r = await app.call('POST', '/policies', bad); assert.equal(r.status, 400, JSON.stringify(r.body)); hasError(r);
  }
  const none = await app.call('GET', '/policies/nope'); assert.equal(none.status, 404); hasError(none);
});

test('opening a claim needs a user (401), on a policy that exists (400); it starts a draft owned by its opener', async () => {
  const p = await policy();
  const anon = await app.call('POST', '/claims', { policyId: p.id, summary: 'Hail', cause: 'weather', incidentDate: '2026-10-10' });
  assert.equal(anon.status, 401, JSON.stringify(anon.body)); hasError(anon);
  const orphan = await app.call('POST', '/claims', { policyId: 'nope', summary: 'Hail', cause: 'weather', incidentDate: '2026-10-10' }, ANN);
  assert.equal(orphan.status, 400, JSON.stringify(orphan.body)); hasError(orphan);
  const badCause = await app.call('POST', '/claims', { policyId: p.id, summary: 'Hail', cause: 'aliens', incidentDate: '2026-10-10' }, ANN);
  assert.equal(badCause.status, 400, JSON.stringify(badCause.body));
  const c = ok(await app.call('POST', '/claims', { policyId: p.id, summary: 'Hail', cause: 'weather', incidentDate: '2026-10-10', status: 'paid', claimantId: 'mallory' }, ANN), 201);
  assert.equal(c.status, 'draft'); assert.equal(c.claimantId, 'ann'); assert.equal(c.incidentDate, '2026-10-10');
  assert.equal(c.itemCount, 0); assert.equal(c.claimedTotal, 0); assert.equal(c.assessmentCount, 0);
  assert.equal((await app.call('GET', `/policies/${p.id}`)).body.claimCount, 1);
});

test("an item's amount is the number times the price, and the claim adds its items up", async () => {
  const p = await policy();
  const c = await claim(p.id);
  const a = ok(await item(c.id, 3, 20.5), 201);
  assert.equal(a.amount, 61.5); assert.equal(a.addedBy, 'ann');
  ok(await item(c.id, 1, 100), 201);
  const got = (await app.call('GET', `/claims/${c.id}`)).body;
  assert.equal(got.itemCount, 2); assert.equal(got.claimedTotal, 161.5);
  const changed = ok(await app.call('PATCH', `/claim-items/${a.id}`, { quantity: 4 }, ANN), 200);
  assert.equal(changed.amount, 82);
  assert.equal((await app.call('GET', `/claims/${c.id}`)).body.claimedTotal, 182);
  const listed = ok(await app.call('GET', `/claims/${c.id}/claim-items`), 200);
  assert.equal(listed.length, 2);
  assert.equal((await app.call('GET', '/claims/nope/claim-items')).status, 404);
});

test('only the claimant changes a claim or its items: no user is 401, another user is 403', async () => {
  const p = await policy();
  const c = await claim(p.id);
  const i = ok(await item(c.id, 1, 10), 201);
  const anon = await app.call('PATCH', `/claims/${c.id}`, { summary: 'Changed' });
  assert.equal(anon.status, 401, JSON.stringify(anon.body));
  const other = await app.call('PATCH', `/claims/${c.id}`, { summary: 'Changed' }, BOB);
  assert.equal(other.status, 403, JSON.stringify(other.body)); hasError(other);
  assert.equal((await app.call('PATCH', `/claim-items/${i.id}`, { quantity: 5 }, BOB)).status, 403);
  assert.equal((await app.call('DELETE', `/claim-items/${i.id}`, undefined, BOB)).status, 403);
  const mine = ok(await app.call('PATCH', `/claims/${c.id}`, { summary: 'Changed' }, ANN), 200);
  assert.equal(mine.summary, 'Changed'); assert.equal(mine.status, 'draft');
  const sneaky = ok(await app.call('PATCH', `/claims/${c.id}`, { status: 'approved' }, ANN), 200);
  assert.equal(sneaky.status, 'draft');
});

test('an empty claim cannot be sent in, and only its claimant sends it in', async () => {
  const p = await policy();
  const c = await claim(p.id);
  const empty = await move(c.id, 'submit', ANN);
  assert.equal(empty.status, 409, JSON.stringify(empty.body)); hasError(empty);
  assert.equal(await statusOf(c.id), 'draft');
  ok(await item(c.id, 2, 50), 201);
  assert.equal((await move(c.id, 'submit', BOB)).status, 403);
  assert.equal((await move(c.id, 'submit', ADJ)).status, 403);
  assert.equal((await move(c.id, 'submit')).status, 401);
  assert.equal(ok(await move(c.id, 'submit', ANN), 200).status, 'submitted');
});

test('once sent in, items are frozen: no adding, changing or removing them', async () => {
  const p = await policy();
  const c = await claim(p.id);
  const i = ok(await item(c.id, 1, 30), 201);
  ok(await move(c.id, 'submit', ANN), 200);
  const add = await item(c.id, 1, 5);
  assert.equal(add.status, 409, JSON.stringify(add.body)); hasError(add);
  assert.equal((await app.call('PATCH', `/claim-items/${i.id}`, { quantity: 9 }, ANN)).status, 409);
  assert.equal((await app.call('DELETE', `/claim-items/${i.id}`, undefined, ANN)).status, 409);
  const got = (await app.call('GET', `/claims/${c.id}`)).body;
  assert.equal(got.itemCount, 1); assert.equal(got.claimedTotal, 30);
});

test('a claim can be pulled back while a draft or sent in, but not once under review', async () => {
  const p = await policy();
  const draft = await claim(p.id);
  assert.equal(ok(await move(draft.id, 'withdraw', ANN), 200).status, 'withdrawn');
  const sent = await claim(p.id);
  ok(await item(sent.id, 1, 1), 201);
  ok(await move(sent.id, 'submit', ANN), 200);
  assert.equal((await move(sent.id, 'withdraw', BOB)).status, 403);
  assert.equal(ok(await move(sent.id, 'withdraw', ANN), 200).status, 'withdrawn');
  const late = await inReview();
  const r = await move(late.id, 'withdraw', ANN);
  assert.equal(r.status, 409, JSON.stringify(r.body)); hasError(r);
  assert.equal(await statusOf(late.id), 'in-review');
});

test('only an adjuster starts the review, and only of a claim that was sent in', async () => {
  const p = await policy();
  const c = await claim(p.id);
  ok(await item(c.id, 1, 80), 201);
  const early = await move(c.id, 'review', ADJ);
  assert.equal(early.status, 409, JSON.stringify(early.body));
  ok(await move(c.id, 'submit', ANN), 200);
  assert.equal((await move(c.id, 'review', ANN)).status, 403);
  assert.equal((await move(c.id, 'review', FIN)).status, 403);
  assert.equal(ok(await move(c.id, 'review', ADJ), 200).status, 'in-review');
});

test('assessments are written by adjusters only, and counted on the claim', async () => {
  const c = await inReview();
  assert.equal((await assess(c.id, {})).status, 401);
  assert.equal((await assess(c.id, ANN)).status, 403);
  assert.equal((await assess(c.id, FIN)).status, 403);
  assert.equal((await assess(c.id, ADJ, 'maybe')).status, 400);
  const a = ok(await app.call('POST', '/assessments', { claimId: c.id, recommendation: 'partial', amount: 120, note: 'Receipt missing', adjusterId: 'mallory' }, ADJ), 201);
  assert.equal(a.adjusterId, 'ada'); assert.equal(a.recommendation, 'partial'); assert.equal(a.amount, 120);
  assert.equal((await app.call('GET', `/claims/${c.id}`)).body.assessmentCount, 1);
  assert.equal(ok(await app.call('GET', `/claims/${c.id}/assessments`), 200).length, 1);
  assert.ok(ok(await app.call('GET', '/assessments?recommendation=partial'), 200).some((x) => x.id === a.id));
  assert.ok(!ok(await app.call('GET', '/assessments?recommendation=pay'), 200).some((x) => x.id === a.id));
});

test('only the adjuster who wrote an assessment, or a manager, takes it back', async () => {
  const c = await inReview();
  const a = ok(await assess(c.id), 201);
  assert.equal((await app.call('DELETE', `/assessments/${a.id}`, undefined, ADJ2)).status, 403);
  assert.equal((await app.call('DELETE', `/assessments/${a.id}`, undefined, ANN)).status, 403);
  assert.equal((await app.call('DELETE', `/assessments/${a.id}`, undefined, ADJ)).status, 204);
  const b = ok(await assess(c.id), 201);
  assert.equal((await app.call('DELETE', `/assessments/${b.id}`, undefined, MGR)).status, 204);
  assert.equal((await app.call('GET', `/claims/${c.id}`)).body.assessmentCount, 0);
});

test('no decision without an assessment; adjusters and managers decide, nobody else', async () => {
  const c = await inReview();
  const bare = await move(c.id, 'approve', ADJ);
  assert.equal(bare.status, 409, JSON.stringify(bare.body)); hasError(bare);
  assert.equal((await move(c.id, 'deny', ADJ)).status, 409);
  assert.equal(await statusOf(c.id), 'in-review');
  ok(await assess(c.id), 201);
  assert.equal((await move(c.id, 'approve', ANN)).status, 403);
  assert.equal((await move(c.id, 'approve', FIN)).status, 403);
  assert.equal(ok(await move(c.id, 'approve', ADJ), 200).status, 'approved');
  const d = await inReview();
  ok(await assess(d.id, ADJ, 'decline'), 201);
  assert.equal(ok(await move(d.id, 'deny', MGR), 200).status, 'denied');
});

test('assessments wait for the review: none on a draft or a submitted claim', async () => {
  const p = await policy();
  const c = await claim(p.id);
  ok(await item(c.id, 1, 100), 201);
  const early = await assess(c.id);
  assert.equal(early.status, 409, JSON.stringify(early.body)); hasError(early);
  ok(await move(c.id, 'submit', ANN), 200);
  assert.equal((await assess(c.id)).status, 409);
  ok(await move(c.id, 'review', ADJ), 200);
  ok(await assess(c.id), 201);
});

test('assessments stop once the claim is decided', async () => {
  const c = await inReview();
  const a = ok(await assess(c.id), 201);
  ok(await move(c.id, 'approve', ADJ), 200);
  const late = await assess(c.id);
  assert.equal(late.status, 409, JSON.stringify(late.body)); hasError(late);
  assert.equal((await app.call('DELETE', `/assessments/${a.id}`, undefined, ADJ)).status, 409);
  assert.equal((await app.call('GET', `/claims/${c.id}`)).body.assessmentCount, 1);
});

test('only finance pays, and only an approved claim; a paid claim stays paid', async () => {
  const c = await inReview();
  assert.equal((await move(c.id, 'pay', FIN)).status, 409, 'not approved yet');
  ok(await assess(c.id), 201);
  ok(await move(c.id, 'approve', ADJ), 200);
  assert.equal((await move(c.id, 'pay', ADJ)).status, 403);
  assert.equal((await move(c.id, 'pay', MGR)).status, 403);
  assert.equal(ok(await move(c.id, 'pay', FIN), 200).status, 'paid');
  for (const [step, who] of [['appeal', ANN], ['withdraw', ANN], ['deny', ADJ], ['review', ADJ], ['pay', FIN]]) {
    const r = await move(c.id, step, who);
    assert.equal(r.status, 409, `${step} on a paid claim: ${JSON.stringify(r.body)}`);
  }
  assert.equal(await statusOf(c.id), 'paid');
});

test('a denied claim can be appealed by its claimant, and is back under review', async () => {
  const c = await inReview();
  ok(await assess(c.id, ADJ, 'decline'), 201);
  ok(await move(c.id, 'deny', ADJ), 200);
  assert.equal((await move(c.id, 'appeal', BOB)).status, 403);
  assert.equal((await move(c.id, 'appeal', ADJ)).status, 403);
  assert.equal(ok(await move(c.id, 'appeal', ANN), 200).status, 'in-review');
  ok(await assess(c.id, ADJ2, 'pay'), 201);
  assert.equal((await app.call('GET', `/claims/${c.id}`)).body.assessmentCount, 2);
});

test('a manager can lapse a draft, and nothing but a draft', async () => {
  const p = await policy();
  const c = await claim(p.id);
  assert.equal((await move(c.id, 'lapse', ANN)).status, 403);
  assert.equal(ok(await move(c.id, 'lapse', MGR), 200).status, 'lapsed');
  const sent = await claim(p.id);
  ok(await item(sent.id, 1, 1), 201);
  ok(await move(sent.id, 'submit', ANN), 200);
  assert.equal((await move(sent.id, 'lapse', MGR)).status, 409);
});

test('only a manager deletes a claim, and its items and assessments go with it', async () => {
  const c = await inReview();
  const a = ok(await assess(c.id), 201);
  const items = ok(await app.call('GET', `/claims/${c.id}/claim-items`), 200);
  assert.equal((await app.call('DELETE', `/claims/${c.id}`, undefined, ANN)).status, 403);
  assert.equal((await app.call('DELETE', `/claims/${c.id}`, undefined, ADJ)).status, 403);
  const gone = await app.call('DELETE', `/claims/${c.id}`, undefined, MGR);
  assert.equal(gone.status, 204); assert.equal(gone.body, undefined);
  assert.equal((await app.call('GET', `/claims/${c.id}`)).status, 404);
  assert.equal((await app.call('GET', `/assessments/${a.id}`)).status, 404);
  assert.equal((await app.call('GET', `/claim-items/${items[0].id}`)).status, 404);
});

test('a policy with claims is not deleted, and only a manager deletes one', async () => {
  const p = await policy();
  const c = await claim(p.id);
  assert.equal((await app.call('DELETE', `/policies/${p.id}`)).status, 401);
  assert.equal((await app.call('DELETE', `/policies/${p.id}`, undefined, ADJ)).status, 403);
  const held = await app.call('DELETE', `/policies/${p.id}`, undefined, MGR);
  assert.equal(held.status, 409, JSON.stringify(held.body)); hasError(held);
  ok(await app.call('DELETE', `/claims/${c.id}`, undefined, MGR), 204);
  assert.equal((await app.call('DELETE', `/policies/${p.id}`, undefined, MGR)).status, 204);
  assert.equal((await app.call('GET', `/policies/${p.id}`)).status, 404);
});

test('claims are found by status, cause and policy, a page at a time', async () => {
  const p = await policy('travel');
  const other = await policy('travel');
  const made = [];
  for (let i = 0; i < 12; i++) made.push(await claim(p.id, ANN, i % 2 ? 'theft' : 'weather'));
  const mine = await claim(other.id, BOB, 'theft');
  ok(await item(made[0].id, 1, 5), 201);
  ok(await move(made[0].id, 'submit', ANN), 200);

  const first = ok(await app.call('GET', `/claims?policyId=${p.id}`), 200);
  assert.equal(first.total, 12); assert.equal(first.items.length, 10, 'ten to a page when no limit is given');
  const rest = ok(await app.call('GET', `/claims?policyId=${p.id}&limit=10&offset=10`), 200);
  assert.equal(rest.items.length, 2);
  const ids = new Set([...first.items, ...rest.items].map((x) => x.id));
  assert.equal(ids.size, 12); assert.ok(!ids.has(mine.id));

  const thefts = ok(await app.call('GET', `/claims?policyId=${p.id}&cause=theft&limit=50`), 200);
  assert.equal(thefts.total, 6); assert.ok(thefts.items.every((x) => x.cause === 'theft' && x.policyId === p.id));
  const sent = ok(await app.call('GET', `/claims?policyId=${p.id}&status=submitted`), 200);
  assert.deepEqual(sent.items.map((x) => x.id), [made[0].id]);
  const travel = ok(await app.call('GET', '/policies?product=travel'), 200);
  assert.ok(travel.some((x) => x.id === p.id) && travel.every((x) => x.product === 'travel'));
  assert.equal(ok(await app.call('GET', `/policies/${p.id}/claims`), 200).length, 12);
});

test('anyone may look claims up without saying who they are', async () => {
  const p = await policy();
  const c = await claim(p.id);
  const got = ok(await app.call('GET', `/claims/${c.id}`), 200);
  assert.equal(got.summary, c.summary);
  assert.ok(ok(await app.call('GET', `/claims?policyId=${p.id}`), 200).items.some((x) => x.id === c.id));
  const none = await app.call('GET', '/claims/nope'); assert.equal(none.status, 404); hasError(none);
});
