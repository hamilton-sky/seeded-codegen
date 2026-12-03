// Written from targets/hiring/requests.md only. Each test is one fact about the pipeline's rules, so the file also
// serves as the hiring app's behaviour rubric (plans/final-trial-requests.md).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startApp, APP_DIR } from './harness.mjs';
let app; before(async () => { app = await startApp(APP_DIR, '/openings'); }); after(() => app?.stop());

let n = 0;
const as = (user, role) => (role ? { 'x-user-id': user, 'x-user-role': role } : { 'x-user-id': user });
const MGR = as('mia', 'manager');
const REC = as('rex', 'recruiter');
const INT1 = as('ivy', 'interviewer');
const INT2 = as('ike', 'interviewer');
const INT3 = as('ian', 'interviewer');
const NOBODY = {};
const hasError = (r) => assert.ok(typeof r.body?.error === 'string' && r.body.error.length > 0, `expected {"error": <message>}, got ${JSON.stringify(r.body)}`);
const ok = (r, status) => { assert.equal(r.status, status, JSON.stringify(r.body)); return r.body; };

const opening = async (extra = {}) =>
  ok(await app.call('POST', '/openings', { title: `Engineer ${++n}`, department: 'engineering', location: 'Lisbon', headcount: 1, ...extra }, MGR), 201);
const candidate = async (source = 'referral') =>
  ok(await app.call('POST', '/candidates', { fullName: `Person ${++n}`, email: `person${n}.${Date.now()}@example.com`, source }), 201);
const apply = (openingId, candidateId) => app.call('POST', '/applications', { openingId, candidateId });
const move = (path, id, step, who) => app.call('POST', `/${path}/${id}/${step}`, undefined, who);
const write = (applicationId, score, passed, who) => app.call('POST', '/interviews', { applicationId, score, passed, notes: `Notes ${++n}` }, who);
const stage = async (id) => (await app.call('GET', `/applications/${id}`)).body.stage;
const status = async (id) => (await app.call('GET', `/openings/${id}`)).body.status;
/** An application moved to interview, on a fresh role (or the one given). */
const interviewing = async (o) => {
  const role = o ?? (await opening());
  const c = await candidate();
  const a = ok(await apply(role.id, c.id), 201);
  ok(await move('applications', a.id, 'screen', REC), 200);
  ok(await move('applications', a.id, 'invite', REC), 200);
  return { role, c, a };
};
/** Two passing write-ups, then an offer. */
const offered = async (o) => {
  const x = await interviewing(o);
  ok(await write(x.a.id, 4, true, INT1), 201);
  ok(await write(x.a.id, 5, true, INT2), 201);
  ok(await move('applications', x.a.id, 'offer', MGR), 200);
  return x;
};

test('only a manager opens a role; it is open from the start, whatever status is sent', async () => {
  const body = { title: 'Designer', department: 'design', location: 'Remote', headcount: 2, closesOn: '2027-03-01', status: 'closed' };
  assert.equal((await app.call('POST', '/openings', body)).status, 401);
  const rec = await app.call('POST', '/openings', body, REC); assert.equal(rec.status, 403, JSON.stringify(rec.body)); hasError(rec);
  const o = ok(await app.call('POST', '/openings', body, MGR), 201);
  assert.equal(o.status, 'open'); assert.equal(o.headcount, 2); assert.equal(o.closesOn, '2027-03-01');
  assert.equal(o.applicationCount, 0); assert.equal(o.hiredCount, 0);
  for (const bad of [{ ...body, department: 'legal' }, { ...body, headcount: 0 }, { department: 'design', location: 'X' }]) {
    assert.equal((await app.call('POST', '/openings', bad, MGR)).status, 400, JSON.stringify(bad));
  }
  const none = await app.call('GET', '/openings/nope'); assert.equal(none.status, 404); hasError(none);
});

test('a candidate is anyone, with an email no other candidate has', async () => {
  const c = await candidate('agency');
  assert.equal(c.source, 'agency'); assert.equal(c.applicationCount, 0);
  const dup = await app.call('POST', '/candidates', { fullName: 'Copy', email: c.email, source: 'referral' });
  assert.equal(dup.status, 409, JSON.stringify(dup.body)); hasError(dup);
  for (const bad of [{ fullName: 'X', email: 'not-an-email', source: 'referral' }, { fullName: 'X', email: 'x@example.com', source: 'radio' }]) {
    assert.equal((await app.call('POST', '/candidates', bad)).status, 400, JSON.stringify(bad));
  }
  assert.equal((await app.call('PATCH', `/candidates/${c.id}`, { phone: '555-0100' })).status, 401);
  assert.equal((await app.call('PATCH', `/candidates/${c.id}`, { phone: '555-0100' }, INT1)).status, 403);
  assert.equal(ok(await app.call('PATCH', `/candidates/${c.id}`, { phone: '555-0100' }, REC), 200).phone, '555-0100');
});

test('anyone applies to an open role; the application starts applied and is counted', async () => {
  const o = await opening();
  const c = await candidate();
  const a = ok(await app.call('POST', '/applications', { openingId: o.id, candidateId: c.id, coverNote: 'Hi', stage: 'hired' }), 201);
  assert.equal(a.stage, 'applied'); assert.equal(a.coverNote, 'Hi'); assert.equal(a.interviewCount, 0); assert.equal(a.passCount, 0);
  assert.equal((await app.call('GET', `/openings/${o.id}`)).body.applicationCount, 1);
  assert.equal((await app.call('GET', `/candidates/${c.id}`)).body.applicationCount, 1);
  for (const bad of [{ openingId: 'nope', candidateId: c.id }, { openingId: o.id, candidateId: 'nope' }, { openingId: o.id }]) {
    const r = await app.call('POST', '/applications', bad); assert.equal(r.status, 400, JSON.stringify(r.body)); hasError(r);
  }
  assert.equal(ok(await app.call('GET', `/openings/${o.id}/applications`), 200).length, 1);
  assert.equal(ok(await app.call('GET', `/candidates/${c.id}/applications`), 200).length, 1);
  assert.equal((await app.call('GET', '/openings/nope/applications')).status, 404);
});

test('nobody applies to a role on hold or closed', async () => {
  const o = await opening();
  const c = await candidate();
  ok(await move('openings', o.id, 'hold', REC), 200);
  const held = await apply(o.id, c.id); assert.equal(held.status, 409, JSON.stringify(held.body)); hasError(held);
  ok(await move('openings', o.id, 'resume', REC), 200);
  ok(await move('openings', o.id, 'close', MGR), 200);
  assert.equal((await apply(o.id, c.id)).status, 409);
  assert.equal((await app.call('GET', `/openings/${o.id}`)).body.applicationCount, 0, 'nothing was stored');
  ok(await move('openings', o.id, 'reopen', MGR), 200);
  assert.equal((await apply(o.id, c.id)).status, 201);
});

test('a candidate applies to a role once, and again only after being turned down or withdrawing', async () => {
  const o = await opening(); const other = await opening();
  const c = await candidate();
  const first = ok(await apply(o.id, c.id), 201);
  const twice = await apply(o.id, c.id);
  assert.equal(twice.status, 409, JSON.stringify(twice.body)); hasError(twice);
  ok(await apply(other.id, c.id), 201);
  ok(await move('applications', first.id, 'reject', REC), 200);
  const again = ok(await apply(o.id, c.id), 201);
  ok(await move('applications', again.id, 'withdraw', NOBODY), 200);
  ok(await apply(o.id, c.id), 201);
  assert.equal((await app.call('GET', `/openings/${o.id}`)).body.applicationCount, 3);
});

test('who moves a role: recruiters hold and resume, managers close and reopen', async () => {
  const o = await opening();
  assert.equal((await move('openings', o.id, 'hold', INT1)).status, 403);
  assert.equal(ok(await move('openings', o.id, 'hold', REC), 200).status, 'on-hold');
  assert.equal((await move('openings', o.id, 'hold', REC)).status, 409, 'already on hold');
  assert.equal(ok(await move('openings', o.id, 'resume', MGR), 200).status, 'open');
  assert.equal((await move('openings', o.id, 'close', REC)).status, 403);
  assert.equal(ok(await move('openings', o.id, 'close', MGR), 200).status, 'closed');
  assert.equal((await move('openings', o.id, 'resume', REC)).status, 409);
  assert.equal((await move('openings', o.id, 'reopen', REC)).status, 403);
  assert.equal(ok(await move('openings', o.id, 'reopen', MGR), 200).status, 'open');
  const sneaky = ok(await app.call('PATCH', `/openings/${o.id}`, { status: 'filled', location: 'Porto' }, REC), 200);
  assert.equal(sneaky.status, 'open'); assert.equal(sneaky.location, 'Porto');
});

test('the stages go in order, and recruiters run the early ones', async () => {
  const o = await opening();
  const c = await candidate();
  const a = ok(await apply(o.id, c.id), 201);
  assert.equal((await move('applications', a.id, 'invite', REC)).status, 409, 'not screened yet');
  assert.equal((await move('applications', a.id, 'screen', NOBODY)).status, 401);
  assert.equal((await move('applications', a.id, 'screen', INT1)).status, 403);
  assert.equal(ok(await move('applications', a.id, 'screen', REC), 200).stage, 'screening');
  assert.equal(ok(await move('applications', a.id, 'invite', MGR), 200).stage, 'interview');
  const sneaky = ok(await app.call('PATCH', `/applications/${a.id}`, { stage: 'hired', coverNote: 'Edited' }, REC), 200);
  assert.equal(sneaky.stage, 'interview'); assert.equal(sneaky.coverNote, 'Edited');
  assert.equal((await app.call('PATCH', `/applications/${a.id}`, { coverNote: 'Mine' })).status, 401);
});

test('interview write-ups belong to their writer, and the application sums them up', async () => {
  const { a } = await interviewing();
  assert.equal((await write(a.id, 4, true, NOBODY)).status, 401);
  assert.equal((await write(a.id, 4, true, REC)).status, 403);
  assert.equal((await write(a.id, 6, true, INT1)).status, 400);
  assert.equal((await write(a.id, 0, true, INT1)).status, 400);
  const w1 = ok(await app.call('POST', '/interviews', { applicationId: a.id, score: 4, passed: true, interviewerId: 'mallory' }, INT1), 201);
  assert.equal(w1.interviewerId, 'ivy');
  ok(await write(a.id, 2, false, INT2), 201);
  let got = (await app.call('GET', `/applications/${a.id}`)).body;
  assert.equal(got.interviewCount, 2); assert.equal(got.passCount, 1); assert.equal(got.averageScore, 3);
  assert.equal((await app.call('PATCH', `/interviews/${w1.id}`, { score: 5 }, INT2)).status, 403);
  assert.equal(ok(await app.call('PATCH', `/interviews/${w1.id}`, { score: 5 }, INT1), 200).score, 5);
  got = (await app.call('GET', `/applications/${a.id}`)).body;
  assert.equal(got.averageScore, 3.5);
  assert.equal((await app.call('DELETE', `/interviews/${w1.id}`, undefined, INT2)).status, 403);
  assert.equal((await app.call('DELETE', `/interviews/${w1.id}`, undefined, MGR)).status, 204);
  assert.equal(ok(await app.call('GET', `/applications/${a.id}/interviews`), 200).length, 1);
  const passed = ok(await app.call('GET', `/interviews?applicationId=${a.id}&passed=false`), 200);
  assert.ok(passed.length === 1 && passed[0].passed === false);
});

test('no offer without two passing interviews, and only a manager makes it', async () => {
  const { a } = await interviewing();
  ok(await write(a.id, 5, true, INT1), 201);
  ok(await write(a.id, 1, false, INT2), 201);
  const short = await move('applications', a.id, 'offer', MGR);
  assert.equal(short.status, 409, JSON.stringify(short.body)); hasError(short);
  assert.equal(await stage(a.id), 'interview');
  ok(await write(a.id, 4, true, INT3), 201);
  assert.equal((await move('applications', a.id, 'offer', REC)).status, 403);
  assert.equal(ok(await move('applications', a.id, 'offer', MGR), 200).stage, 'offer');
});

test('write-ups stop once an offer is made', async () => {
  const { a } = await offered();
  const w = ok(await app.call('GET', `/applications/${a.id}/interviews`), 200)[0];
  const late = await write(a.id, 3, true, INT3);
  assert.equal(late.status, 409, JSON.stringify(late.body)); hasError(late);
  assert.equal((await app.call('PATCH', `/interviews/${w.id}`, { score: 1 }, as(w.interviewerId, 'interviewer'))).status, 409);
  assert.equal((await app.call('DELETE', `/interviews/${w.id}`, undefined, MGR)).status, 409);
  assert.equal((await app.call('GET', `/applications/${a.id}`)).body.interviewCount, 2);
});

test('hiring the last person a role needs fills it by itself', async () => {
  const o = await opening({ headcount: 2 });
  const first = await offered(o);
  assert.equal((await move('applications', first.a.id, 'hire', REC)).status, 403);
  assert.equal(ok(await move('applications', first.a.id, 'hire', MGR), 200).stage, 'hired');
  let role = (await app.call('GET', `/openings/${o.id}`)).body;
  assert.equal(role.status, 'open'); assert.equal(role.hiredCount, 1);
  const second = await offered(o);
  ok(await move('applications', second.a.id, 'hire', MGR), 200);
  role = (await app.call('GET', `/openings/${o.id}`)).body;
  assert.equal(role.status, 'filled'); assert.equal(role.hiredCount, 2);
});

test('nobody is hired into a role that is no longer open', async () => {
  const o = await opening({ headcount: 3 });
  const { a } = await offered(o);
  ok(await move('openings', o.id, 'hold', REC), 200);
  const r = await move('applications', a.id, 'hire', MGR);
  assert.equal(r.status, 409, JSON.stringify(r.body)); hasError(r);
  assert.equal(await stage(a.id), 'offer');
  assert.equal(await status(o.id), 'on-hold');
});

test('a manager fills a role early only once someone was hired', async () => {
  const o = await opening({ headcount: 3 });
  const early = await move('openings', o.id, 'fill', MGR);
  assert.equal(early.status, 409, JSON.stringify(early.body)); hasError(early);
  const { a } = await offered(o);
  ok(await move('applications', a.id, 'hire', MGR), 200);
  assert.equal(await status(o.id), 'open', 'one of three is not filled yet');
  assert.equal((await move('openings', o.id, 'fill', REC)).status, 403);
  assert.equal(ok(await move('openings', o.id, 'fill', MGR), 200).status, 'filled');
});

test('reject and withdraw end an application before it is decided, and decided ones never move', async () => {
  const o = await opening();
  const c1 = await candidate(); const c2 = await candidate();
  const a1 = ok(await apply(o.id, c1.id), 201);
  assert.equal((await move('applications', a1.id, 'reject', INT1)).status, 403);
  assert.equal(ok(await move('applications', a1.id, 'reject', REC), 200).stage, 'rejected');
  const a2 = ok(await apply(o.id, c2.id), 201);
  ok(await move('applications', a2.id, 'screen', REC), 200);
  assert.equal(ok(await move('applications', a2.id, 'withdraw', NOBODY), 200).stage, 'withdrawn');
  const { a: hired } = await offered();
  ok(await move('applications', hired.id, 'hire', MGR), 200);
  for (const [id, steps] of [[a1.id, ['screen', 'withdraw', 'reject']], [a2.id, ['screen', 'reject', 'withdraw']], [hired.id, ['reject', 'withdraw', 'offer']]]) {
    for (const s of steps) assert.equal((await move('applications', id, s, MGR)).status, 409, `${s} on a decided application`);
  }
});

test('only managers delete; a candidate takes their applications and write-ups along, a role with applications stays', async () => {
  const { role, c, a } = await interviewing();
  const w = ok(await write(a.id, 3, true, INT1), 201);
  assert.equal((await app.call('DELETE', `/candidates/${c.id}`, undefined, REC)).status, 403);
  const held = await app.call('DELETE', `/openings/${role.id}`, undefined, MGR);
  assert.equal(held.status, 409, JSON.stringify(held.body)); hasError(held);
  const gone = await app.call('DELETE', `/candidates/${c.id}`, undefined, MGR);
  assert.equal(gone.status, 204); assert.equal(gone.body, undefined);
  assert.equal((await app.call('GET', `/applications/${a.id}`)).status, 404);
  assert.equal((await app.call('GET', `/interviews/${w.id}`)).status, 404);
  assert.equal((await app.call('DELETE', `/openings/${role.id}`, undefined, REC)).status, 403);
  assert.equal((await app.call('DELETE', `/openings/${role.id}`, undefined, MGR)).status, 204);
});

test('roles, candidates and applications are found by their filters, applications a page at a time', async () => {
  const where = `City ${Date.now()}`;
  const eng = await opening({ location: where });
  const sales = await opening({ department: 'sales', location: where });
  ok(await move('openings', sales.id, 'hold', REC), 200);
  const byPlace = ok(await app.call('GET', `/openings?location=${encodeURIComponent(where)}`), 200);
  assert.deepEqual(byPlace.map((x) => x.id).sort(), [eng.id, sales.id].sort());
  const held = ok(await app.call('GET', `/openings?location=${encodeURIComponent(where)}&status=on-hold`), 200);
  assert.deepEqual(held.map((x) => x.id), [sales.id]);
  const salesOnly = ok(await app.call('GET', '/openings?department=sales'), 200);
  assert.ok(salesOnly.some((x) => x.id === sales.id) && salesOnly.every((x) => x.department === 'sales'));
  const agencyC = await candidate('agency');
  const viaAgency = ok(await app.call('GET', '/candidates?source=agency'), 200);
  assert.ok(viaAgency.some((x) => x.id === agencyC.id) && viaAgency.every((x) => x.source === 'agency'));

  const made = [];
  for (let i = 0; i < 23; i++) made.push(ok(await apply(eng.id, (await candidate()).id), 201));
  for (const a of made.slice(0, 3)) ok(await move('applications', a.id, 'screen', REC), 200);
  const page = ok(await app.call('GET', `/applications?openingId=${eng.id}`), 200);
  assert.equal(page.total, 23); assert.equal(page.items.length, 20, 'twenty to a page when no limit is given');
  const rest = ok(await app.call('GET', `/applications?openingId=${eng.id}&offset=20`), 200);
  assert.equal(rest.items.length, 3);
  const screening = ok(await app.call('GET', `/applications?openingId=${eng.id}&stage=screening`), 200);
  assert.equal(screening.total, 3); assert.ok(screening.items.every((x) => x.stage === 'screening'));
  const one = ok(await app.call('GET', `/applications?candidateId=${made[5].candidateId}`), 200);
  assert.deepEqual(one.items.map((x) => x.id), [made[5].id]);
});
