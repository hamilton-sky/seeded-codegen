import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startApp, APP_DIR } from './harness.mjs';
let app; before(async () => { app = await startApp(APP_DIR, '/teams'); }); after(() => app?.stop());
let n = 0;
const team = async () => { const r = await app.call('POST', '/teams', { name: `Team ${++n}` }); assert.equal(r.status, 201, JSON.stringify(r.body)); return r.body; };
const ticket = async (teamId, points = 3) => { const r = await app.call('POST', '/tickets', { teamId, title: `Ticket ${++n}`, points }); assert.equal(r.status, 201, JSON.stringify(r.body)); return r.body; };
const go = (id, move) => app.call('POST', `/tickets/${id}/${move}`);
const statusOf = async (id) => (await app.call('GET', `/tickets/${id}`)).body.status;
const hasError = (r) => assert.ok(typeof r.body?.error === 'string' && r.body.error.length > 0, `expected {"error": <message>}, got ${JSON.stringify(r.body)}`);

test('team: a required name; add, list and look up', async () => {
  const t = await team();
  assert.ok(t.id !== undefined && t.id !== null);
  for (const res of [await app.call('POST', '/teams', {}), await app.call('POST', '/teams', { name: 5 })]) { assert.equal(res.status, 400, JSON.stringify(res.body)); hasError(res); }
  assert.ok((await app.call('GET', '/teams')).body.some(x => x.id === t.id));
  const one = await app.call('GET', `/teams/${t.id}`); assert.equal(one.status, 200); assert.equal(one.body.name, t.name);
  const none = await app.call('GET', '/teams/nope'); assert.equal(none.status, 404); hasError(none);
});

test('ticket: an existing team, a title and whole points of 0 or more, all required (else 400)', async () => {
  const t = await team();
  for (const body of [{ title: 'No team', points: 1 }, { teamId: 'nope', title: 'Orphan', points: 1 }, { teamId: t.id, points: 1 }, { teamId: t.id, title: 'No points' },
    { teamId: t.id, title: 'Negative', points: -1 }, { teamId: t.id, title: 'Fraction', points: 1.5 }, { teamId: t.id, title: 7, points: 1 }]) {
    const res = await app.call('POST', '/tickets', body); assert.equal(res.status, 400, JSON.stringify(body)); hasError(res);
  }
  assert.equal((await app.call('GET', `/teams/${t.id}/tickets`)).body.length, 0, 'nothing was stored');
  const r = await app.call('POST', '/tickets', { teamId: t.id, title: 'Printer is down', points: 5 });
  assert.equal(r.status, 201); assert.equal(r.body.teamId, t.id); assert.equal(r.body.title, 'Printer is down'); assert.equal(r.body.points, 5);
});

test('ticket: it starts new, and a status in the create body is ignored', async () => {
  const t = await team();
  const plain = await ticket(t.id); assert.equal(plain.status, 'new');
  const sent = await app.call('POST', '/tickets', { teamId: t.id, title: 'Sent resolved', points: 1, status: 'resolved' });
  assert.equal(sent.status, 201); assert.equal(sent.body.status, 'new'); assert.equal(await statusOf(sent.body.id), 'new');
});

test('the moves: triage, start, resolve, and reopen takes a resolved ticket back to new', async () => {
  const t = await team(); const k = await ticket(t.id);
  for (const [move, status] of [['triage', 'triaged'], ['start', 'in-progress'], ['resolve', 'resolved'], ['reopen', 'new']]) {
    const r = await go(k.id, move); assert.equal(r.status, 200, `${move}: ${JSON.stringify(r.body)}`); assert.equal(r.body.status, status);
    assert.equal(r.body.title, k.title); assert.equal(await statusOf(k.id), status);
  }
});

test('a move from any other state is 409 and leaves the ticket as it was', async () => {
  const t = await team(); const k = await ticket(t.id);
  for (const move of ['start', 'resolve', 'reopen']) { const r = await go(k.id, move); assert.equal(r.status, 409, `${move} on new`); hasError(r); assert.equal(await statusOf(k.id), 'new'); }
  assert.equal((await go(k.id, 'triage')).status, 200);
  const again = await go(k.id, 'triage'); assert.equal(again.status, 409); hasError(again); assert.equal(await statusOf(k.id), 'triaged');
  const none = await go('nope', 'triage'); assert.equal(none.status, 404); hasError(none);
});

test('list: all tickets, one status, and one team; title and points change with PATCH', async () => {
  const a = await team(); const b = await team();
  const one = await ticket(a.id); const two = await ticket(b.id); await go(two.id, 'triage');
  const all = (await app.call('GET', '/tickets')).body.map(x => x.id);
  assert.ok(all.includes(one.id) && all.includes(two.id));
  const triaged = (await app.call('GET', '/tickets?status=triaged')).body.map(x => x.id);
  assert.ok(triaged.includes(two.id) && !triaged.includes(one.id));
  assert.deepEqual((await app.call('GET', `/teams/${a.id}/tickets`)).body.map(x => x.id), [one.id]);
  assert.equal((await app.call('GET', '/teams/nope/tickets')).status, 404);
  const patched = await app.call('PATCH', `/tickets/${one.id}`, { title: 'Renamed', points: 8 });
  assert.equal(patched.status, 200); assert.equal(patched.body.title, 'Renamed'); assert.equal(patched.body.points, 8); assert.equal(patched.body.status, 'new');
});

test('a team shows its ticket count and the sum of the points; it cannot be deleted while it has a ticket', async () => {
  const t = await team();
  const empty = (await app.call('GET', `/teams/${t.id}`)).body; assert.equal(empty.ticketCount, 0); assert.ok(!empty.totalPoints);
  await ticket(t.id, 3); const second = await ticket(t.id, 5);
  const one = (await app.call('GET', `/teams/${t.id}`)).body; assert.equal(one.ticketCount, 2); assert.equal(one.totalPoints, 8);
  const refused = await app.call('DELETE', `/teams/${t.id}`); assert.equal(refused.status, 409); hasError(refused);
  assert.equal((await app.call('DELETE', `/tickets/${second.id}`)).status, 204);
  assert.equal((await app.call('GET', `/teams/${t.id}`)).body.ticketCount, 1);
});
