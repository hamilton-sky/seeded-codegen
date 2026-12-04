// Written from targets/workorders/requests.md only. Each test is one fact about the facilities team's rules, so the
// file also serves as the work orders app's behaviour rubric (plans/final-trial-requests.md). Photo uploads are not
// JSON, so they use fetch on app.base.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startApp, APP_DIR } from './harness.mjs';
let app; before(async () => { app = await startApp(APP_DIR, '/locations'); }); after(() => app?.stop());

let n = 0;
const stamp = Date.now();
const as = (user, role) => (role ? { 'x-user-id': user, 'x-user-role': role } : { 'x-user-id': user });
const PROF = as('prof');
const STU = as('stu');
const TOM = as('tom', 'technician');
const TIA = as('tia', 'technician');
const SUP = as('sue', 'supervisor');
const HOUR = 3600 * 1000;
const hasError = (r) => assert.ok(typeof r.body?.error === 'string' && r.body.error.length > 0, `expected {"error": <message>}, got ${JSON.stringify(r.body)}`);
const ok = (r, status) => { assert.equal(r.status, status, JSON.stringify(r.body)); return r.body; };
const utc = (t) => assert.ok(typeof t === 'string' && t.endsWith('Z') && !Number.isNaN(Date.parse(t)), `expected a UTC time ending in Z, got ${t}`);

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');
const PDF = Buffer.from('%PDF-1.4\n1 0 obj\n<< /Type /Catalog >>\nendobj\ntrailer\n<< /Root 1 0 R >>\n%%EOF\n');
const upload = async (bytes, name, type, headers = PROF) => {
  const form = new FormData();
  form.append('file', new Blob([bytes], { type }), name);
  const r = await fetch(app.base + '/files', { method: 'POST', body: form, headers });
  const text = await r.text();
  let body; try { body = text ? JSON.parse(text) : undefined; } catch { body = undefined; }
  return { status: r.status, body };
};

const location = async () => ok(await app.call('POST', '/locations', { name: `Room ${stamp}-${++n}`, floor: 2 }), 201);
const report = (locationId, who = PROF, extra = {}) =>
  app.call('POST', '/work-orders', { locationId, title: `Broken radiator ${++n}`, ...extra }, who);
const order = async (extra = {}, who = PROF) => ok(await report((await location()).id, who, extra), 201);
const move = (id, step, who) => app.call('POST', `/work-orders/${id}/${step}`, undefined, who);
const statusOf = async (id) => (await app.call('GET', `/work-orders/${id}`)).body.status;
/** A work order Tom has taken and started. */
const underway = async () => {
  const w = await order();
  ok(await move(w.id, 'take', TOM), 200);
  ok(await move(w.id, 'start', TOM), 200);
  return w;
};

test('anyone adds a location with a name no other has, on a floor from -3 to 40; only a supervisor changes it', async () => {
  const l = ok(await app.call('POST', '/locations', { name: `Library ${stamp}`, floor: -3 }), 201);
  assert.equal(l.floor, -3); assert.equal(l.openCount, 0);
  ok(await app.call('POST', '/locations', { name: `Tower ${stamp}`, floor: 40 }), 201);
  const dup = await app.call('POST', '/locations', { name: `Library ${stamp}`, floor: 1 });
  assert.equal(dup.status, 409, JSON.stringify(dup.body)); hasError(dup);
  for (const floor of [-4, 41, 1.5]) {
    const r = await app.call('POST', '/locations', { name: `Odd ${stamp}-${floor}`, floor }); assert.equal(r.status, 400, String(floor)); hasError(r);
  }
  assert.equal((await app.call('PATCH', `/locations/${l.id}`, { floor: 0 })).status, 401);
  assert.equal((await app.call('PATCH', `/locations/${l.id}`, { floor: 0 }, TOM)).status, 403);
  assert.equal(ok(await app.call('PATCH', `/locations/${l.id}`, { floor: 0 }, SUP), 200).floor, 0);
  const none = await app.call('GET', '/locations/nope'); assert.equal(none.status, 404); hasError(none);
});

test('anyone signed in reports; it is numbered, normal unless said, and the server keeps who and when', async () => {
  const l = await location();
  const anon = await app.call('POST', '/work-orders', { locationId: l.id, title: 'Leaking tap in lab' });
  assert.equal(anon.status, 401, JSON.stringify(anon.body)); hasError(anon);
  const before = Date.now();
  const w = ok(await report(l.id, STU, { details: 'Dripping since Monday.\nBucket under it.', status: 'done', reportedBy: 'x', assigneeId: 'tom', number: 'WO-99999' }), 201);
  assert.equal(w.status, 'reported'); assert.equal(w.priority, 'normal'); assert.equal(w.reportedBy, 'stu');
  assert.equal(w.assigneeId ?? null, null); assert.equal(w.closedAt ?? null, null); assert.equal(w.commentCount, 0);
  assert.equal(w.details, 'Dripping since Monday.\nBucket under it.');
  assert.match(w.number, /^WO-\d{5}$/); assert.notEqual(w.number, 'WO-99999');
  utc(w.createdAt);
  assert.ok(Math.abs(Date.parse(w.createdAt) - before) < 5 * 60 * 1000, 'reported just now');
  const next = ok(await report(l.id), 201);
  assert.equal(Number(next.number.slice(3)), Number(w.number.slice(3)) + 1, 'numbers count up');
});

test('a report is held to its limits and names a location that exists', async () => {
  const l = await location();
  for (const extra of [{ title: 'Door' }, { title: 't'.repeat(121) }, { details: 'd'.repeat(4001) }, { priority: 'asap' }]) {
    const r = await report(l.id, PROF, extra); assert.equal(r.status, 400, JSON.stringify(extra).slice(0, 80)); hasError(r);
  }
  assert.equal((await report('nope')).status, 400);
  ok(await report(l.id, PROF, { title: 'Doors', details: 'd'.repeat(4000) }), 201);
});

test('the due time is 4 hours for urgent, 3 days for normal, 10 days for low, from when it was reported', async () => {
  for (const [priority, hours] of [['urgent', 4], ['normal', 72], ['low', 240]]) {
    const w = await order({ priority });
    utc(w.dueBy);
    assert.equal(Date.parse(w.dueBy) - Date.parse(w.createdAt), hours * HOUR, `${priority} is due ${hours} hours after it was reported`);
  }
});

test('only a supervisor changes the urgency afterwards, and the due time is worked out again', async () => {
  const w = await order({ priority: 'low' });
  const mine = await app.call('PATCH', `/work-orders/${w.id}`, { priority: 'urgent' }, PROF);
  assert.equal(mine.status, 403, JSON.stringify(mine.body)); hasError(mine);
  assert.equal((await app.call('PATCH', `/work-orders/${w.id}`, { priority: 'urgent' }, TOM)).status, 403);
  const raised = ok(await app.call('PATCH', `/work-orders/${w.id}`, { priority: 'urgent' }, SUP), 200);
  assert.equal(raised.priority, 'urgent');
  assert.equal(Date.parse(raised.dueBy) - Date.parse(w.createdAt), 4 * HOUR);
  assert.equal(Date.parse(raised.createdAt), Date.parse(w.createdAt));
});

test('a photo is uploaded, then attached, and must be an image', async () => {
  const l = await location();
  const photo = ok(await upload(PNG, 'leak.png', 'image/png'), 201);
  assert.equal(ok(await report(l.id, PROF, { photo: photo.id }), 201).photo, photo.id);
  const back = await fetch(`${app.base}/files/${photo.id}`);
  assert.equal(back.status, 200); assert.deepEqual(Buffer.from(await back.arrayBuffer()), PNG);
  const pdf = await upload(PDF, 'manual.pdf', 'application/pdf');
  if (pdf.status === 201) {
    const r = await report(l.id, PROF, { photo: pdf.body.id });
    assert.equal(r.status, 400, `a PDF as the photo: ${JSON.stringify(r.body)}`); hasError(r);
  } else assert.equal(pdf.status, 400, JSON.stringify(pdf.body));
  assert.equal((await report(l.id, PROF, { photo: 'nope' })).status, 400);
});

test('a technician takes a work order and it is theirs; nobody else takes it', async () => {
  const w = await order();
  for (const who of [PROF, SUP]) assert.equal((await move(w.id, 'take', who)).status, 403);
  assert.equal((await move(w.id, 'take')).status, 401);
  const taken = ok(await move(w.id, 'take', TOM), 200);
  assert.equal(taken.status, 'assigned'); assert.equal(taken.assigneeId, 'tom');
  const again = await move(w.id, 'take', TIA);
  assert.equal(again.status, 409, JSON.stringify(again.body)); hasError(again);
  assert.equal((await app.call('GET', `/work-orders/${w.id}`)).body.assigneeId, 'tom');
});

test('the technician can give it back before starting, and it is reported with nobody on it', async () => {
  const w = await order();
  assert.equal((await move(w.id, 'release', TOM)).status, 409, 'nobody has it yet');
  ok(await move(w.id, 'take', TOM), 200);
  assert.equal((await move(w.id, 'release', TIA)).status, 403);
  const back = ok(await move(w.id, 'release', TOM), 200);
  assert.equal(back.status, 'reported'); assert.equal(back.assigneeId ?? null, null);
  ok(await move(w.id, 'take', TIA), 200);
  ok(await move(w.id, 'start', TIA), 200);
  assert.equal((await move(w.id, 'release', TIA)).status, 409, 'not once started');
});

test('only its technician starts, holds, resumes and finishes it, in that order; finishing is remembered', async () => {
  const w = await order();
  ok(await move(w.id, 'take', TOM), 200);
  assert.equal((await move(w.id, 'start', TIA)).status, 403);
  assert.equal((await move(w.id, 'start', SUP)).status, 403);
  assert.equal((await move(w.id, 'finish', TOM)).status, 409, 'not started');
  assert.equal(ok(await move(w.id, 'start', TOM), 200).status, 'in-progress');
  assert.equal((await move(w.id, 'resume', TOM)).status, 409);
  assert.equal((await move(w.id, 'hold', TIA)).status, 403);
  assert.equal(ok(await move(w.id, 'hold', TOM), 200).status, 'on-hold');
  assert.equal((await move(w.id, 'finish', TOM)).status, 409, 'not while on hold');
  assert.equal(ok(await move(w.id, 'resume', TOM), 200).status, 'in-progress');
  const done = ok(await move(w.id, 'finish', TOM), 200);
  assert.equal(done.status, 'done'); utc(done.closedAt);
  for (const [step, who] of [['take', TIA], ['start', TOM], ['hold', TOM], ['resume', TOM], ['finish', TOM], ['release', TOM], ['cancel', SUP]]) {
    assert.equal((await move(w.id, step, who)).status, 409, `${step} on a done work order`);
  }
  assert.equal(await statusOf(w.id), 'done');
});

test('a supervisor cancels before it is done; its reporter only while nobody has taken it', async () => {
  const a = await order({}, STU);
  assert.equal((await move(a.id, 'cancel', PROF)).status, 403, 'not the reporter');
  assert.equal((await move(a.id, 'cancel', TOM)).status, 403);
  assert.equal(ok(await move(a.id, 'cancel', STU), 200).status, 'cancelled');
  assert.equal((await move(a.id, 'take', TOM)).status, 409, 'nothing happens after cancelling');
  const b = await order({}, STU);
  ok(await move(b.id, 'take', TOM), 200);
  const late = await move(b.id, 'cancel', STU);
  assert.ok([403, 409].includes(late.status), `the reporter cancels only while nobody has it: ${late.status} ${JSON.stringify(late.body)}`); hasError(late);
  assert.equal(await statusOf(b.id), 'assigned');
  const c = await underway();
  ok(await move(c.id, 'hold', TOM), 200);
  assert.equal(ok(await move(c.id, 'cancel', SUP), 200).status, 'cancelled');
});

test('the reporter or a supervisor changes the details, until work has started', async () => {
  const w = await order({}, STU);
  assert.equal((await app.call('PATCH', `/work-orders/${w.id}`, { title: 'Radiator cold' }, PROF)).status, 403);
  assert.equal((await app.call('PATCH', `/work-orders/${w.id}`, { title: 'Radiator cold' }, TOM)).status, 403);
  const mine = ok(await app.call('PATCH', `/work-orders/${w.id}`, { title: 'Radiator cold', status: 'done' }, STU), 200);
  assert.equal(mine.title, 'Radiator cold'); assert.equal(mine.status, 'reported');
  ok(await move(w.id, 'take', TOM), 200);
  assert.equal(ok(await app.call('PATCH', `/work-orders/${w.id}`, { details: 'Room 2.14' }, SUP), 200).details, 'Room 2.14');
  ok(await move(w.id, 'start', TOM), 200);
  for (const who of [STU, SUP]) {
    const r = await app.call('PATCH', `/work-orders/${w.id}`, { title: 'Too late now' }, who);
    assert.equal(r.status, 409, JSON.stringify(r.body)); hasError(r);
  }
});

test('anyone signed in comments while it is open; only the writer or a supervisor takes a comment back', async () => {
  const w = await order();
  assert.equal((await app.call('POST', '/comments', { workOrderId: w.id, body: 'Still leaking' })).status, 401);
  const c = ok(await app.call('POST', '/comments', { workOrderId: w.id, body: 'Still leaking', authorId: 'mallory' }, STU), 201);
  assert.equal(c.authorId, 'stu'); assert.equal(c.body, 'Still leaking');
  ok(await app.call('POST', '/comments', { workOrderId: w.id, body: 'Part ordered' }, TOM), 201);
  for (const body of ['', 'b'.repeat(2001)]) assert.equal((await app.call('POST', '/comments', { workOrderId: w.id, body }, STU)).status, 400);
  assert.equal((await app.call('POST', '/comments', { workOrderId: 'nope', body: 'Hello' }, STU)).status, 400);
  assert.equal((await app.call('GET', `/work-orders/${w.id}`)).body.commentCount, 2);
  assert.equal(ok(await app.call('GET', `/work-orders/${w.id}/comments`), 200).length, 2);
  assert.equal((await app.call('GET', '/work-orders/nope/comments')).status, 404);
  assert.equal((await app.call('DELETE', `/comments/${c.id}`, undefined, TOM)).status, 403);
  assert.equal((await app.call('DELETE', `/comments/${c.id}`, undefined, STU)).status, 204);
  const d = ok(await app.call('POST', '/comments', { workOrderId: w.id, body: 'Ping' }, STU), 201);
  assert.equal((await app.call('DELETE', `/comments/${d.id}`, undefined, SUP)).status, 204);
  assert.equal((await app.call('GET', `/work-orders/${w.id}`)).body.commentCount, 1);
  ok(await move(w.id, 'cancel', SUP), 200);
  const closed = await app.call('POST', '/comments', { workOrderId: w.id, body: 'Too late' }, STU);
  assert.equal(closed.status, 409, JSON.stringify(closed.body)); hasError(closed);
});

test('only a supervisor deletes a work order, and its comments go with it', async () => {
  const w = await order();
  const c = ok(await app.call('POST', '/comments', { workOrderId: w.id, body: 'Noted' }, STU), 201);
  assert.equal((await app.call('DELETE', `/work-orders/${w.id}`, undefined, PROF)).status, 403);
  assert.equal((await app.call('DELETE', `/work-orders/${w.id}`, undefined, TOM)).status, 403);
  const gone = await app.call('DELETE', `/work-orders/${w.id}`, undefined, SUP);
  assert.equal(gone.status, 204); assert.equal(gone.body, undefined);
  assert.equal((await app.call('GET', `/work-orders/${w.id}`)).status, 404);
  assert.equal((await app.call('GET', `/comments/${c.id}`)).status, 404);
});

test('a location counts its open work orders, and is not removed while it has any', async () => {
  const l = await location();
  const a = ok(await report(l.id), 201);
  const b = ok(await report(l.id), 201);
  ok(await report(l.id), 201);
  ok(await move(a.id, 'cancel', SUP), 200);
  ok(await move(b.id, 'take', TOM), 200);
  assert.equal((await app.call('GET', `/locations/${l.id}`)).body.openCount, 2);
  assert.equal((await app.call('DELETE', `/locations/${l.id}`, undefined, TOM)).status, 403);
  const held = await app.call('DELETE', `/locations/${l.id}`, undefined, SUP);
  assert.equal(held.status, 409, JSON.stringify(held.body)); hasError(held);
  const empty = await location();
  assert.equal((await app.call('DELETE', `/locations/${empty.id}`, undefined, SUP)).status, 204);
});

test("a technician lists their own work orders with assigneeId=me", async () => {
  const l = await location();
  const mine = ok(await report(l.id), 201);
  const hers = ok(await report(l.id), 201);
  ok(await move(mine.id, 'take', TOM), 200);
  ok(await move(hers.id, 'take', TIA), 200);
  const tom = ok(await app.call('GET', `/work-orders?assigneeId=me&locationId=${l.id}`, undefined, TOM), 200);
  assert.deepEqual(tom.items.map((x) => x.id), [mine.id]);
  const tia = ok(await app.call('GET', `/work-orders?assigneeId=me&locationId=${l.id}`, undefined, TIA), 200);
  assert.deepEqual(tia.items.map((x) => x.id), [hers.id]);
  const byName = ok(await app.call('GET', `/work-orders?assigneeId=tom&locationId=${l.id}`), 200);
  assert.deepEqual(byName.items.map((x) => x.id), [mine.id]);
});

test('work orders are searched by words and found by status, urgency and due time, soonest due first, a page at a time', async () => {
  const l = await location();
  const word = `qx${stamp % 100000}`;
  const made = [];
  for (let i = 0; i < 27; i++) made.push(ok(await report(l.id, PROF, { priority: ['low', 'normal', 'urgent'][i % 3], title: `Lamp ${word} ${i}` }), 201));
  const first = ok(await app.call('GET', `/work-orders?locationId=${l.id}`), 200);
  assert.equal(first.total, 27); assert.equal(first.items.length, 25, 'twenty-five to a page when no limit is given');
  const rest = ok(await app.call('GET', `/work-orders?locationId=${l.id}&limit=25&offset=25`), 200);
  const due = [...first.items, ...rest.items].map((x) => Date.parse(x.dueBy));
  assert.deepEqual(due, [...due].sort((a, b) => a - b), 'soonest due first');
  assert.equal(first.items[0].priority, 'urgent');
  const urgent = ok(await app.call('GET', `/work-orders?locationId=${l.id}&priority=urgent&limit=50`), 200);
  assert.equal(urgent.total, 9); assert.ok(urgent.items.every((x) => x.priority === 'urgent'));
  const soon = new Date(Date.now() + 24 * HOUR).toISOString();
  const today = ok(await app.call('GET', `/work-orders?locationId=${l.id}&dueBy.lt=${soon}&limit=50`), 200);
  assert.equal(today.total, 9, 'only the urgent ones are due within a day');
  const later = ok(await app.call('GET', `/work-orders?locationId=${l.id}&dueBy.gte=${soon}&limit=50`), 200);
  assert.equal(later.total, 18);
  ok(await app.call('PATCH', `/work-orders/${made[4].id}`, { details: `Flickering, ${word.toUpperCase()} model B` }, PROF), 200);
  const hits = ok(await app.call('GET', `/work-orders?q=model%20${word}`), 200);
  assert.deepEqual(hits.items.map((x) => x.id), [made[4].id]);
  ok(await move(made[0].id, 'take', TOM), 200);
  const assigned = ok(await app.call('GET', `/work-orders?locationId=${l.id}&status=assigned`), 200);
  assert.deepEqual(assigned.items.map((x) => x.id), [made[0].id]);
});

test('anyone may look work orders up without saying who they are', async () => {
  const w = await order();
  assert.equal(ok(await app.call('GET', `/work-orders/${w.id}`), 200).title, w.title);
  assert.ok(ok(await app.call('GET', `/work-orders?locationId=${w.locationId}`), 200).items.some((x) => x.id === w.id));
  const none = await app.call('GET', '/work-orders/nope'); assert.equal(none.status, 404); hasError(none);
});
