// Written from targets/lab/requests.md only. Each test is one fact about the sample register's rules, so the file also
// serves as the lab app's behaviour rubric (plans/final-trial-requests.md). Collection times are in the past, as they
// must be; each test makes its own samples.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startApp, APP_DIR } from './harness.mjs';
let app; before(async () => { app = await startApp(APP_DIR, '/samples'); }); after(() => app?.stop());

let n = 0;
const stamp = Date.now();
const hasError = (r) => assert.ok(typeof r.body?.error === 'string' && r.body.error.length > 0, `expected {"error": <message>}, got ${JSON.stringify(r.body)}`);
const ok = (r, status) => { assert.equal(r.status, status, JSON.stringify(r.body)); return r.body; };
const sameInstant = (got, want) => {
  assert.ok(typeof got === 'string' && got.endsWith('Z'), `expected a UTC time ending in Z, got ${got}`);
  assert.equal(Date.parse(got), Date.parse(want), `${got} should be the instant ${want}`);
};

const sample = async (extra = {}) =>
  ok(await app.call('POST', '/samples', { kind: 'water', collectedAt: '2026-11-02T08:30:00Z', location: `Fridge ${++n}`, temperature: 4, ...extra }), 201);
const log = (sampleId, extra = {}) => app.call('POST', '/handlings', { sampleId, handledBy: 'Dr Okafor', handledAt: '2026-11-02T10:00:00Z', step: 'moved', ...extra });
const move = (id, step) => app.call('POST', `/samples/${id}/${step}`);
const get = async (id) => ok(await app.call('GET', `/samples/${id}`), 200);
/** A reported sample, ready to archive. */
const reported = async (extra) => {
  const s = await sample(extra);
  ok(await move(s.id, 'start'), 200);
  ok(await move(s.id, 'report'), 200);
  return s;
};

test("every sample gets our number: the year it came in and a count that goes up; nobody sets or changes it", async () => {
  const a = ok(await app.call('POST', '/samples', { kind: 'blood', collectedAt: '2026-11-03T07:15:00Z', location: 'Freezer A2', temperature: -20, number: 'S-1999-00001', status: 'reported', archivedAt: '2026-01-01T00:00:00Z', handlingCount: 9 }), 201);
  const b = await sample();
  const year = String(new Date().getUTCFullYear());
  const [, ya, na] = /^S-(\d{4})-(\d{5})$/.exec(a.number) ?? [];
  const [, yb, nb] = /^S-(\d{4})-(\d{5})$/.exec(b.number) ?? [];
  assert.equal(ya, year, a.number); assert.equal(yb, year, b.number);
  assert.equal(Number(nb), Number(na) + 1);
  assert.equal(a.status, 'received'); assert.equal(a.archivedAt ?? null, null); assert.equal(a.handlingCount, 0);
  const patched = ok(await app.call('PATCH', `/samples/${a.id}`, { number: 'S-2000-00007', location: 'Freezer B1' }), 200);
  assert.equal(patched.number, a.number); assert.equal(patched.location, 'Freezer B1');
  const none = await app.call('GET', '/samples/nope'); assert.equal(none.status, 404); hasError(none);
});

test('a sample is kept below 8 degrees and no colder than -90', async () => {
  for (const temperature of [8, 8.5, 12, -90.1, -200]) {
    const r = await app.call('POST', '/samples', { kind: 'soil', collectedAt: '2026-11-03T07:15:00Z', location: 'Cold room', temperature });
    assert.equal(r.status, 400, `${temperature} degrees: ${JSON.stringify(r.body)}`); hasError(r);
  }
  assert.equal((await sample({ temperature: 7.9 })).temperature, 7.9);
  assert.equal((await sample({ temperature: -90 })).temperature, -90);
  const s = await sample();
  const warm = await app.call('PATCH', `/samples/${s.id}`, { temperature: 8 });
  assert.equal(warm.status, 400, JSON.stringify(warm.body)); hasError(warm);
  assert.equal(ok(await app.call('PATCH', `/samples/${s.id}`, { temperature: 2.5 }), 200).temperature, 2.5);
  assert.equal((await get(s.id)).temperature, 2.5);
});

test('a sample has a known kind, a storage place of 1 to 60 characters, notes up to 4000, and a past collection time with its zone', async () => {
  const future = new Date(Date.now() + 3 * 86400000).toISOString();
  const bad = [{ kind: 'urine' }, { location: '' }, { location: 'l'.repeat(61) }, { notes: 'n'.repeat(4001) }, { collectedAt: '2026-11-03T07:15:00' }, { collectedAt: future }, { collectedAt: 'yesterday' }];
  for (const extra of bad) {
    const r = await app.call('POST', '/samples', { kind: 'water', collectedAt: '2026-11-02T08:30:00Z', location: 'Fridge', temperature: 4, ...extra });
    assert.equal(r.status, 400, JSON.stringify(extra).slice(0, 60)); hasError(r);
  }
  const s = await sample({ collectedAt: '2026-11-02T09:30:00+01:00', notes: 'Bottle 2 of 3.\nSeal intact.' });
  sameInstant(s.collectedAt, '2026-11-02T08:30:00Z'); assert.equal(s.notes, 'Bottle 2 of 3.\nSeal intact.');
});

test('a log entry says who, when (in UTC), what and an optional note, and the sample counts it', async () => {
  const s = await sample();
  const h = ok(await log(s.id, { handledAt: '2026-11-02T11:00:00+01:00', step: 'aliquoted', note: 'Three aliquots, rack 4' }), 201);
  assert.equal(h.sampleId, s.id); assert.equal(h.handledBy, 'Dr Okafor'); assert.equal(h.step, 'aliquoted'); assert.equal(h.note, 'Three aliquots, rack 4');
  sameInstant(h.handledAt, '2026-11-02T10:00:00Z');
  ok(await log(s.id), 201);
  assert.equal((await get(s.id)).handlingCount, 2);
  assert.equal(ok(await app.call('GET', `/handlings/${h.id}`), 200).step, 'aliquoted');
});

test('a log entry is held to its limits: a known sample and step, a name of 2 to 80 characters, a note up to 500, not in the future', async () => {
  const s = await sample();
  const future = new Date(Date.now() + 3 * 86400000).toISOString();
  for (const extra of [{ handledBy: 'X' }, { handledBy: 'x'.repeat(81) }, { step: 'stirred' }, { note: 'n'.repeat(501) }, { handledAt: future }, { handledAt: '2026-11-02T10:00:00' }]) {
    const r = await log(s.id, extra); assert.equal(r.status, 400, JSON.stringify(extra).slice(0, 60)); hasError(r);
  }
  assert.equal((await log('nope')).status, 400);
  assert.equal((await get(s.id)).handlingCount, 0);
});

test('nobody handles a sample before it was collected', async () => {
  const s = await sample({ collectedAt: '2026-11-02T08:30:00Z' });
  const early = await log(s.id, { handledAt: '2026-11-02T08:29:00Z' });
  assert.equal(early.status, 409, JSON.stringify(early.body)); hasError(early);
  ok(await log(s.id, { handledAt: '2026-11-02T08:30:00Z', step: 'received' }), 201);
});

test('a sample lists its log in the order things happened, and entries are found by who', async () => {
  const s = await sample();
  const who = `Tech ${stamp}`;
  const late = ok(await log(s.id, { handledAt: '2026-11-04T09:00:00Z', step: 'analysed', handledBy: who }), 201);
  const first = ok(await log(s.id, { handledAt: '2026-11-02T09:00:00Z', step: 'received' }), 201);
  const mid = ok(await log(s.id, { handledAt: '2026-11-03T09:00:00Z', step: 'moved', handledBy: who }), 201);
  assert.deepEqual(ok(await app.call('GET', `/samples/${s.id}/handlings`), 200).map((x) => x.id), [first.id, mid.id, late.id]);
  assert.equal((await app.call('GET', '/samples/nope/handlings')).status, 404);
  const byWho = ok(await app.call('GET', `/handlings?handledBy=${encodeURIComponent(who)}`), 200);
  assert.deepEqual(byWho.map((x) => x.id).sort(), [late.id, mid.id].sort());
});

test('a log entry is never changed or removed', async () => {
  const s = await sample();
  const h = ok(await log(s.id, { note: 'Original' }), 201);
  const change = await app.call('PATCH', `/handlings/${h.id}`, { note: 'Rewritten' });
  assert.ok(change.status >= 400, `a change is refused, got ${change.status}`);
  const remove = await app.call('DELETE', `/handlings/${h.id}`);
  assert.ok(remove.status >= 400, `a removal is refused, got ${remove.status}`);
  const still = ok(await app.call('GET', `/handlings/${h.id}`), 200);
  assert.equal(still.note, 'Original');
  assert.equal((await get(s.id)).handlingCount, 1);
});

test('a sample goes received, in analysis, reported, in that order', async () => {
  const s = await sample();
  assert.equal((await move(s.id, 'report')).status, 409, 'not before analysis');
  assert.equal(ok(await move(s.id, 'start'), 200).status, 'in-analysis');
  assert.equal((await move(s.id, 'start')).status, 409);
  assert.equal(ok(await move(s.id, 'report'), 200).status, 'reported');
  assert.equal((await move(s.id, 'report')).status, 409);
});

test('a received or reported sample can be disposed of, never one in analysis, and nothing happens after', async () => {
  const fresh = await sample();
  assert.equal(ok(await move(fresh.id, 'dispose'), 200).status, 'disposed');
  for (const step of ['start', 'report', 'dispose']) assert.equal((await move(fresh.id, step)).status, 409, `${step} after disposal`);
  const busy = await sample();
  ok(await move(busy.id, 'start'), 200);
  const r = await move(busy.id, 'dispose');
  assert.equal(r.status, 409, JSON.stringify(r.body)); hasError(r);
  assert.equal((await get(busy.id)).status, 'in-analysis');
  const done = await reported();
  assert.equal(ok(await move(done.id, 'dispose'), 200).status, 'disposed');
});

test('only a reported or disposed sample is archived', async () => {
  const s = await sample();
  assert.equal((await move(s.id, 'archive')).status, 409);
  ok(await move(s.id, 'start'), 200);
  assert.equal((await move(s.id, 'archive')).status, 409);
  ok(await move(s.id, 'report'), 200);
  const a = ok(await move(s.id, 'archive'), 200);
  assert.ok(typeof a.archivedAt === 'string' && a.archivedAt.endsWith('Z'), `archivedAt is a UTC time: ${a.archivedAt}`);
  assert.equal(a.status, 'reported');
  assert.equal((await move(s.id, 'archive')).status, 409, 'already archived');
  const d = await sample();
  ok(await move(d.id, 'dispose'), 200);
  ok(await move(d.id, 'archive'), 200);
});

test('archived samples drop out of the lists unless asked for, and come back when restored', async () => {
  const word = `ARC${stamp % 100000}`;
  const s = await reported({ location: `Shelf ${word}` });
  const live = await sample({ location: `Shelf ${word} B` });
  ok(await move(s.id, 'archive'), 200);
  const plain = ok(await app.call('GET', `/samples?q=${word}`), 200);
  assert.deepEqual(plain.items.map((x) => x.id), [live.id]); assert.equal(plain.total, 1);
  const all = ok(await app.call('GET', `/samples?q=${word}&archived=include`), 200);
  assert.equal(all.total, 2);
  assert.equal(ok(await app.call('GET', `/samples/${s.id}`), 200).id, s.id, 'still found by its id');
  assert.equal((await move(live.id, 'restore')).status, 409, 'only an archived sample is restored');
  const back = ok(await move(s.id, 'restore'), 200);
  assert.equal(back.archivedAt ?? null, null);
  assert.equal(ok(await app.call('GET', `/samples?q=${word}`), 200).total, 2);
});

test('an archived sample changes in nothing, takes no log entries and no moves until restored', async () => {
  const s = await sample();
  ok(await move(s.id, 'dispose'), 200);
  ok(await move(s.id, 'archive'), 200);
  const change = await app.call('PATCH', `/samples/${s.id}`, { location: 'Elsewhere' });
  assert.equal(change.status, 409, JSON.stringify(change.body)); hasError(change);
  const entry = await log(s.id);
  assert.equal(entry.status, 409, JSON.stringify(entry.body)); hasError(entry);
  const r = await reported();
  ok(await move(r.id, 'archive'), 200);
  assert.equal((await move(r.id, 'dispose')).status, 409);
  assert.equal((await get(r.id)).status, 'reported');
  ok(await move(r.id, 'restore'), 200);
  ok(await log(r.id), 201);
  ok(await app.call('PATCH', `/samples/${r.id}`, { notes: 'Back from archive' }), 200);
  assert.equal(ok(await move(r.id, 'dispose'), 200).status, 'disposed');
});

test('samples are searched by number, place or notes, and found by kind, status and collection time, newest first, a page at a time', async () => {
  const word = `rack${stamp % 100000}`;
  const made = [];
  for (let i = 0; i < 27; i++) {
    const day = String(1 + i).padStart(2, '0');
    made.push(await sample({ location: `${word}-${i}`, kind: i % 3 ? 'water' : 'soil', collectedAt: `2026-10-${day}T12:00:00Z` }));
  }
  const first = ok(await app.call('GET', `/samples?q=${word.toUpperCase()}`), 200);
  assert.equal(first.total, 27); assert.equal(first.items.length, 25, 'twenty-five to a page when no limit is given');
  const rest = ok(await app.call('GET', `/samples?q=${word}&limit=25&offset=25`), 200);
  const times = [...first.items, ...rest.items].map((x) => Date.parse(x.collectedAt));
  assert.deepEqual(times, [...times].sort((a, b) => b - a), 'most recently collected first');
  const soil = ok(await app.call('GET', `/samples?q=${word}&kind=soil&limit=50`), 200);
  assert.equal(soil.total, 9); assert.ok(soil.items.every((x) => x.kind === 'soil'));
  const week = ok(await app.call('GET', `/samples?q=${word}&collectedAt.gte=2026-10-05T00:00:00Z&collectedAt.lt=2026-10-12T00:00:00Z`), 200);
  assert.equal(week.total, 7);
  const byNumber = ok(await app.call('GET', `/samples?q=${made[3].number}`), 200);
  assert.ok(byNumber.items.some((x) => x.id === made[3].id));
  ok(await app.call('PATCH', `/samples/${made[5].id}`, { notes: `Haemolysed ${word}x` }), 200);
  assert.ok(ok(await app.call('GET', `/samples?q=${word}x`), 200).items.some((x) => x.id === made[5].id), 'found by its notes');
  ok(await move(made[0].id, 'start'), 200);
  const busy = ok(await app.call('GET', `/samples?q=${word}&status=in-analysis`), 200);
  assert.deepEqual(busy.items.map((x) => x.id), [made[0].id]);
});
