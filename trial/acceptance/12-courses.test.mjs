// Written from targets/courses/requests.md only. Each test is one fact about the registry's rules, so the file also
// serves as the courses app's behaviour rubric (plans/final-trial-requests.md). A sign-up's seat is taken from the
// POST's answer and read back with a GET, and the two must agree: the answer shows the seat the request settled.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startApp, APP_DIR } from './harness.mjs';
let app; before(async () => { app = await startApp(APP_DIR, '/courses'); }); after(() => app?.stop());

let n = 0;
const stamp = Date.now();
const hasError = (r) => assert.ok(typeof r.body?.error === 'string' && r.body.error.length > 0, `expected {"error": <message>}, got ${JSON.stringify(r.body)}`);
const ok = (r, status) => { assert.equal(r.status, status, JSON.stringify(r.body)); return r.body; };

const course = async (extra = {}) =>
  ok(await app.call('POST', '/courses', { code: `C${stamp % 100000}-${++n}`, title: `Course ${n}`, department: 'math', level: 101, credits: 3, capacity: 2, ...extra }), 201);
const student = async (year = 1) => ok(await app.call('POST', '/students', { fullName: `Student ${++n}`, email: `s${n}.${stamp}@college.edu`, year }), 201);
const signUp = (courseId, studentId) => app.call('POST', '/enrolments', { courseId, studentId });
/** Signs up and answers the new sign-up; its status must be the one a GET then reads back. */
const seat = async (courseId, studentId) => {
  const e = ok(await signUp(courseId, studentId), 201);
  assert.equal((await app.call('GET', `/enrolments/${e.id}`)).body.status, e.status, 'the POST answers the seat it stored');
  return e;
};
const drop = (id) => app.call('POST', `/enrolments/${id}/drop`);
const move = (id, step) => app.call('POST', `/courses/${id}/${step}`);
const statusOf = async (id) => (await app.call('GET', `/enrolments/${id}`)).body.status;
const counts = async (path, id) => { const b = (await app.call('GET', `/${path}/${id}`)).body; return [b.enrolledCount, b.waitlistCount]; };

test('a course has a code no other course uses, valid numbers, and is open when added', async () => {
  const c = ok(await app.call('POST', '/courses', { code: `HIST-${stamp}`, title: 'Rome', department: 'history', level: 210, credits: 4, capacity: 30, status: 'archived' }), 201);
  assert.equal(c.status, 'open'); assert.equal(c.enrolledCount, 0); assert.equal(c.waitlistCount, 0);
  const dup = await app.call('POST', '/courses', { code: `HIST-${stamp}`, title: 'Copy', department: 'history', level: 210, credits: 4, capacity: 30 });
  assert.equal(dup.status, 409, JSON.stringify(dup.body)); hasError(dup);
  const base = { code: 'X-1', title: 'X', department: 'art', level: 150, credits: 2, capacity: 5 };
  for (const bad of [{ ...base, level: 99 }, { ...base, level: 500 }, { ...base, credits: 0 }, { ...base, credits: 7 }, { ...base, capacity: 0 }, { ...base, department: 'music' }, { ...base, level: 1.5 }]) {
    const r = await app.call('POST', '/courses', bad); assert.equal(r.status, 400, JSON.stringify(bad)); hasError(r);
  }
  const none = await app.call('GET', '/courses/nope'); assert.equal(none.status, 404); hasError(none);
});

test('a student has an email no other student has, and a year from 1 to 4', async () => {
  const s = await student(2);
  assert.equal(s.year, 2); assert.equal(s.enrolledCount, 0); assert.equal(s.waitlistCount, 0);
  const dup = await app.call('POST', '/students', { fullName: 'Copy', email: s.email, year: 1 });
  assert.equal(dup.status, 409, JSON.stringify(dup.body));
  for (const bad of [{ fullName: 'A', email: 'a@college.edu', year: 0 }, { fullName: 'A', email: 'a@college.edu', year: 5 }, { fullName: 'A', email: 'nope', year: 1 }]) {
    assert.equal((await app.call('POST', '/students', bad)).status, 400, JSON.stringify(bad));
  }
});

test('signing up takes a free seat; the sign-up must name a course and a student that exist', async () => {
  const c = await course();
  const s = await student();
  const e = ok(await app.call('POST', '/enrolments', { courseId: c.id, studentId: s.id, status: 'waitlisted' }), 201);
  assert.equal(e.courseId, c.id); assert.equal(e.studentId, s.id);
  assert.equal(await statusOf(e.id), 'enrolled');
  assert.deepEqual(await counts('courses', c.id), [1, 0]);
  assert.deepEqual(await counts('students', s.id), [1, 0]);
  for (const bad of [{ courseId: 'nope', studentId: s.id }, { courseId: c.id, studentId: 'nope' }, { courseId: c.id }]) {
    const r = await app.call('POST', '/enrolments', bad); assert.equal(r.status, 400, JSON.stringify(r.body)); hasError(r);
  }
  assert.equal(ok(await app.call('GET', `/courses/${c.id}/enrolments`), 200).length, 1);
  assert.equal(ok(await app.call('GET', `/students/${s.id}/enrolments`), 200).length, 1);
  assert.equal((await app.call('GET', '/courses/nope/enrolments')).status, 404);
});

test('a full course puts newcomers on its waiting list', async () => {
  const c = await course({ capacity: 2 });
  const a = await seat(c.id, (await student()).id);
  const b = await seat(c.id, (await student()).id);
  const w1 = await seat(c.id, (await student()).id);
  const w2 = await seat(c.id, (await student()).id);
  assert.deepEqual([a.status, b.status, w1.status, w2.status], ['enrolled', 'enrolled', 'waitlisted', 'waitlisted']);
  assert.deepEqual(await counts('courses', c.id), [2, 2]);
  assert.deepEqual(await counts('students', w1.studentId), [0, 1]);
  const waiting = ok(await app.call('GET', `/enrolments?courseId=${c.id}&status=waitlisted`), 200);
  assert.deepEqual(waiting.map((x) => x.id), [w1.id, w2.id]);
});

test('a dropped seat goes to whoever has waited longest; dropping from the list frees nothing', async () => {
  const c = await course({ capacity: 1 });
  const holder = await seat(c.id, (await student()).id);
  const first = await seat(c.id, (await student()).id);
  const second = await seat(c.id, (await student()).id);
  const third = await seat(c.id, (await student()).id);
  assert.equal(ok(await drop(second.id), 200).status, 'dropped');
  assert.equal(await statusOf(first.id), 'waitlisted', 'leaving the list gives nobody a seat');
  assert.equal(ok(await drop(holder.id), 200).status, 'dropped');
  assert.equal(await statusOf(first.id), 'enrolled');
  assert.equal(await statusOf(third.id), 'waitlisted');
  assert.deepEqual(await counts('courses', c.id), [1, 1]);
  const again = await drop(holder.id);
  assert.equal(again.status, 409, JSON.stringify(again.body)); hasError(again);
  assert.equal(await statusOf(third.id), 'waitlisted', 'a refused drop frees nothing');
});

test('more seats go to the waiting list in order; fewer seats take nobody\'s seat', async () => {
  const c = await course({ capacity: 1 });
  const held = await seat(c.id, (await student()).id);
  const w = [];
  for (let i = 0; i < 3; i++) w.push(await seat(c.id, (await student()).id));
  const bigger = ok(await app.call('PATCH', `/courses/${c.id}`, { capacity: 3 }), 200);
  assert.equal(bigger.capacity, 3);
  assert.deepEqual([await statusOf(w[0].id), await statusOf(w[1].id), await statusOf(w[2].id)], ['enrolled', 'enrolled', 'waitlisted']);
  ok(await app.call('PATCH', `/courses/${c.id}`, { capacity: 1 }), 200);
  assert.deepEqual(await counts('courses', c.id), [3, 1], 'nobody loses a seat');
  ok(await drop(held.id), 200);
  assert.equal(await statusOf(w[2].id), 'waitlisted', 'still over the new capacity, so nobody new gets a seat');
  ok(await drop(w[0].id), 200);
  ok(await drop(w[1].id), 200);
  assert.equal(await statusOf(w[2].id), 'enrolled', 'once under capacity the seat goes to the list again');
});

test('a closed or archived course takes no sign-ups; reopened, it does', async () => {
  const c = await course();
  const s = await student();
  assert.equal(ok(await move(c.id, 'close'), 200).status, 'closed');
  const shut = await signUp(c.id, s.id);
  assert.equal(shut.status, 409, JSON.stringify(shut.body)); hasError(shut);
  assert.deepEqual(await counts('students', s.id), [0, 0], 'nothing was stored');
  assert.equal(ok(await move(c.id, 'reopen'), 200).status, 'open');
  assert.equal((await seat(c.id, s.id)).status, 'enrolled');
  assert.equal((await move(c.id, 'reopen')).status, 409, 'already open');
  const sneaky = ok(await app.call('PATCH', `/courses/${c.id}`, { status: 'archived', title: 'Renamed' }), 200);
  assert.equal(sneaky.status, 'open'); assert.equal(sneaky.title, 'Renamed');
});

test('archiving waits for an empty waiting list, needs a closed course, and is final', async () => {
  const c = await course({ capacity: 1 });
  await seat(c.id, (await student()).id);
  const waiting = await seat(c.id, (await student()).id);
  assert.equal((await move(c.id, 'archive')).status, 409, 'an open course is not archived');
  ok(await move(c.id, 'close'), 200);
  const blocked = await move(c.id, 'archive');
  assert.equal(blocked.status, 409, JSON.stringify(blocked.body)); hasError(blocked);
  ok(await drop(waiting.id), 200);
  assert.equal(ok(await move(c.id, 'archive'), 200).status, 'archived');
  for (const step of ['reopen', 'close', 'archive']) assert.equal((await move(c.id, step)).status, 409, `${step} on an archived course`);
  assert.equal((await signUp(c.id, (await student()).id)).status, 409);
});

test('a student carries at most 18 credits, waiting-list places included', async () => {
  const s = await student(3);
  for (let i = 0; i < 3; i++) await seat((await course({ credits: 5, capacity: 5 })).id, s.id);
  const full = await course({ credits: 1, capacity: 1 });
  await seat(full.id, (await student()).id);
  assert.equal((await seat(full.id, s.id)).status, 'waitlisted');
  const over = await signUp((await course({ credits: 3 })).id, s.id);
  assert.equal(over.status, 409, JSON.stringify(over.body)); hasError(over);
  const exact = await seat((await course({ credits: 2 })).id, s.id);
  assert.equal(exact.status, 'enrolled', '15 + 1 + 2 is exactly 18');
  assert.deepEqual(await counts('students', s.id), [4, 1]);
  ok(await drop(exact.id), 200);
  assert.equal((await seat((await course({ credits: 2 })).id, s.id)).status, 'enrolled', 'a dropped course counts for nothing');
});

test('400-level courses are for third- and fourth-year students', async () => {
  const c = await course({ level: 410 });
  const young = await student(2);
  const r = await signUp(c.id, young.id);
  assert.equal(r.status, 409, JSON.stringify(r.body)); hasError(r);
  assert.equal((await seat(c.id, (await student(3)).id)).status, 'enrolled');
  assert.equal((await seat(c.id, (await student(4)).id)).status, 'enrolled');
  assert.equal((await seat((await course({ level: 399 })).id, young.id)).status, 'enrolled');
});

test('a course with sign-ups stays; removing a student removes their sign-ups', async () => {
  const c = await course();
  const s = await student();
  const e = await seat(c.id, s.id);
  ok(await drop(e.id), 200);
  const held = await app.call('DELETE', `/courses/${c.id}`);
  assert.equal(held.status, 409, JSON.stringify(held.body)); hasError(held);
  const gone = await app.call('DELETE', `/students/${s.id}`);
  assert.equal(gone.status, 204); assert.equal(gone.body, undefined);
  assert.equal((await app.call('GET', `/enrolments/${e.id}`)).status, 404);
  assert.equal((await app.call('DELETE', `/courses/${c.id}`)).status, 204);
  const empty = await course();
  assert.equal((await app.call('DELETE', `/courses/${empty.id}`)).status, 204);
});

test('courses come sorted by code a page at a time, and are found by department, status and level', async () => {
  const dept = 'physics';
  const prefix = `PHY${stamp % 100000}`;
  const made = [];
  for (const k of [7, 3, 11, 1, 9, 5, 12, 2, 8, 4, 10, 6]) made.push(await course({ code: `${prefix}-${String(k).padStart(2, '0')}`, department: dept, level: k % 2 ? 301 : 202 }));
  ok(await move(made[0].id, 'close'), 200);
  const all = ok(await app.call('GET', '/courses?department=physics&limit=50'), 200);
  const ours = all.items.filter((x) => x.code.startsWith(prefix)).map((x) => x.code);
  assert.deepEqual(ours, [...ours].sort(), 'sorted by code');
  assert.equal(ours.length, 12);
  const page = ok(await app.call('GET', '/courses?department=physics'), 200);
  assert.equal(page.items.length, 10, 'ten to a page when no limit is given'); assert.equal(page.total, all.total);
  const codes = page.items.map((x) => x.code);
  assert.deepEqual(codes, [...codes].sort());
  const next = ok(await app.call('GET', '/courses?department=physics&offset=10'), 200);
  assert.ok(next.items.every((x) => x.code > codes[codes.length - 1]));
  const odd = ok(await app.call('GET', '/courses?department=physics&level=301&limit=50'), 200);
  assert.equal(odd.items.filter((x) => x.code.startsWith(prefix)).length, 6);
  assert.ok(odd.items.every((x) => x.level === 301));
  const closed = ok(await app.call('GET', '/courses?department=physics&status=closed&limit=50'), 200);
  assert.ok(closed.items.some((x) => x.id === made[0].id) && closed.items.every((x) => x.status === 'closed'));
  const s = await student(4);
  const year4 = ok(await app.call('GET', '/students?year=4'), 200);
  assert.ok(year4.some((x) => x.id === s.id) && year4.every((x) => x.year === 4));
  const e = await seat(made[1].id, s.id);
  assert.deepEqual(ok(await app.call('GET', `/enrolments?studentId=${s.id}`), 200).map((x) => x.id), [e.id]);
});
