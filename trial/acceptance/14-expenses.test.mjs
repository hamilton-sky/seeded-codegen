// Written from targets/expenses/requests.md only. Each test is one fact about the expense rules, so the file also
// serves as the expenses app's behaviour rubric (plans/final-trial-requests.md). Uploads and the CSV download are not
// JSON, so those checks use fetch on app.base.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startApp, APP_DIR } from './harness.mjs';
let app; before(async () => { app = await startApp(APP_DIR, '/cost-centres'); }); after(() => app?.stop());

let n = 0;
const stamp = Date.now();
const as = (user, role) => (role ? { 'x-user-id': user, 'x-user-role': role } : { 'x-user-id': user });
const ANN = as('ann');
const BOB = as('bob');
const MAX = as('max', 'manager');
const MIA = as('mia', 'manager');
const FIN = as('fay', 'finance');
const hasError = (r) => assert.ok(typeof r.body?.error === 'string' && r.body.error.length > 0, `expected {"error": <message>}, got ${JSON.stringify(r.body)}`);
const ok = (r, status) => { assert.equal(r.status, status, JSON.stringify(r.body)); return r.body; };

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');
const PDF = Buffer.from('%PDF-1.4\n1 0 obj\n<< /Type /Catalog >>\nendobj\ntrailer\n<< /Root 1 0 R >>\n%%EOF\n');
/** Uploads one file as a multipart form, under `file`. */
const upload = async (bytes, name, type, headers = ANN) => {
  const form = new FormData();
  form.append('file', new Blob([bytes], { type }), name);
  const r = await fetch(app.base + '/files', { method: 'POST', body: form, headers });
  const text = await r.text();
  let body; try { body = text ? JSON.parse(text) : undefined; } catch { body = undefined; }
  return { status: r.status, body };
};
const csv = async (query, headers) => {
  const r = await fetch(`${app.base}/expenses.csv${query}`, { headers });
  return { status: r.status, text: await r.text() };
};

/** A code like CC-104 no other centre in this run has: C, a letter from A to Y, and a number. ZZ- is left for the first test. */
const code = () => { ++n; return `C${String.fromCharCode(65 + Math.floor(n / 1000) % 25)}-${String(n % 1000).padStart(3, '0')}`; };
const centre = async (budget = 100000) => ok(await app.call('POST', '/cost-centres', { code: code(), name: `Centre ${n}`, budget }, FIN), 201);
const file = (costCentreId, amount = 20, who = ANN, extra = {}) =>
  app.call('POST', '/expenses', { costCentreId, description: `Taxi ${++n}`, category: 'travel', amount, spentOn: '2026-11-03', ...extra }, who);
const move = (id, step, who) => app.call('POST', `/expenses/${id}/${step}`, undefined, who);
/** An expense of `amount`, with a receipt, sent in by its owner. */
const sentIn = async (costCentreId, amount = 40, who = ANN) => {
  const receipt = ok(await upload(PNG, 'receipt.png', 'image/png', who), 201);
  const e = ok(await file(costCentreId, amount, who, { receipt: receipt.id }), 201);
  ok(await move(e.id, 'submit', who), 200);
  return e;
};

test('only finance sets up a cost centre, with a code like CC-104 that no other centre has', async () => {
  const body = { code: 'ZZ-104', name: 'Delivery', budget: 50000 };
  assert.equal((await app.call('POST', '/cost-centres', body)).status, 401);
  for (const who of [ANN, MAX]) assert.equal((await app.call('POST', '/cost-centres', body, who)).status, 403);
  const c = ok(await app.call('POST', '/cost-centres', body, FIN), 201);
  assert.equal(c.code, body.code); assert.equal(c.budget, 50000); assert.equal(c.approvedTotal, 0);
  const dup = await app.call('POST', '/cost-centres', { ...body, name: 'Copy' }, FIN);
  assert.equal(dup.status, 409, JSON.stringify(dup.body)); hasError(dup);
  for (const bad of [{ ...body, code: 'cc-104' }, { ...body, code: 'CC104' }, { ...body, code: 'CC-1040' }, { ...body, code: 'C-104' }, { ...body, budget: -1 }, { ...body, budget: 1000000.01 }]) {
    const r = await app.call('POST', '/cost-centres', bad, FIN); assert.equal(r.status, 400, JSON.stringify(bad)); hasError(r);
  }
  ok(await app.call('POST', '/cost-centres', { code: code(), name: 'Zero', budget: 0 }, FIN), 201);
  assert.equal(ok(await app.call('PATCH', `/cost-centres/${c.id}`, { budget: 60000 }, FIN), 200).budget, 60000);
  assert.equal((await app.call('PATCH', `/cost-centres/${c.id}`, { budget: 1 }, MAX)).status, 403);
  const none = await app.call('GET', '/cost-centres/nope'); assert.equal(none.status, 404); hasError(none);
});

test('anyone signed in files an expense; it is a draft and belongs to whoever filed it', async () => {
  const c = await centre();
  const anon = await app.call('POST', '/expenses', { costCentreId: c.id, description: 'Train', category: 'travel', amount: 30, spentOn: '2026-11-02' });
  assert.equal(anon.status, 401, JSON.stringify(anon.body)); hasError(anon);
  const e = ok(await file(c.id, 18.4, ANN, { status: 'paid', claimantId: 'mallory', approvedBy: 'max', notes: 'Airport run' }), 201);
  assert.equal(e.status, 'draft'); assert.equal(e.claimantId, 'ann'); assert.equal(e.approvedBy ?? null, null);
  assert.equal(e.amount, 18.4); assert.equal(e.spentOn, '2026-11-03'); assert.equal(e.notes, 'Airport run'); assert.equal(e.category, 'travel');
});

test('an amount is more than zero, at most 5000, and in whole cents', async () => {
  const c = await centre();
  for (const amount of [0, -5, 5000.01, 12.345, 0.001]) {
    const r = await file(c.id, amount); assert.equal(r.status, 400, `${amount}: ${JSON.stringify(r.body)}`); hasError(r);
  }
  assert.equal(ok(await file(c.id, 5000), 201).amount, 5000);
  assert.equal(ok(await file(c.id, 0.01), 201).amount, 0.01);
  assert.equal(ok(await file(c.id, 12.5), 201).amount, 12.5);
});

test('an expense says what it was for, its kind, a day not in the future, and a cost centre that exists', async () => {
  const c = await centre();
  const tomorrow = new Date(Date.now() + 2 * 86400000).toISOString().slice(0, 10);
  for (const extra of [{ description: 'ab' }, { description: 'x'.repeat(121) }, { category: 'fun' }, { spentOn: tomorrow }, { spentOn: '03/11/2026' }, { notes: 'n'.repeat(2001) }]) {
    const r = await file(c.id, 10, ANN, extra); assert.equal(r.status, 400, JSON.stringify(extra)); hasError(r);
  }
  assert.equal((await file('nope', 10)).status, 400);
  ok(await file(c.id, 10, ANN, { description: 'abc', notes: 'n'.repeat(2000) }), 201);
});

test('a receipt is uploaded, then attached; it must be an image or a PDF that exists', async () => {
  const c = await centre();
  const png = ok(await upload(PNG, 'lunch.png', 'image/png'), 201);
  assert.ok(png.id !== undefined && png.id !== null); assert.equal(png.name, 'lunch.png'); assert.equal(png.size, PNG.length);
  assert.equal(png.contentType, 'image/png');
  const back = await fetch(`${app.base}/files/${png.id}`);
  assert.equal(back.status, 200); assert.deepEqual(Buffer.from(await back.arrayBuffer()), PNG);
  assert.equal(ok(await file(c.id, 30, ANN, { receipt: png.id }), 201).receipt, png.id);
  const pdf = ok(await upload(PDF, 'hotel.pdf', 'application/pdf'), 201);
  ok(await file(c.id, 30, ANN, { receipt: pdf.id }), 201);
  const text = await upload(Buffer.from('just some words, not a receipt'), 'note.txt', 'text/plain');
  if (text.status === 201) {
    const r = await file(c.id, 30, ANN, { receipt: text.body.id });
    assert.equal(r.status, 400, `a text file attached as a receipt: ${JSON.stringify(r.body)}`); hasError(r);
  } else assert.equal(text.status, 400, JSON.stringify(text.body));
  assert.equal((await file(c.id, 30, ANN, { receipt: 'nope' })).status, 400);
});

test('only the owner sends it in, and over 25 euros only with a receipt', async () => {
  const c = await centre();
  const big = ok(await file(c.id, 25.01), 201);
  assert.equal((await move(big.id, 'submit')).status, 401);
  assert.equal((await move(big.id, 'submit', BOB)).status, 403);
  assert.equal((await move(big.id, 'submit', MAX)).status, 403);
  const bare = await move(big.id, 'submit', ANN);
  assert.equal(bare.status, 409, JSON.stringify(bare.body)); hasError(bare);
  const receipt = ok(await upload(PNG, 'r.png', 'image/png'), 201);
  ok(await app.call('PATCH', `/expenses/${big.id}`, { receipt: receipt.id }, ANN), 200);
  assert.equal(ok(await move(big.id, 'submit', ANN), 200).status, 'submitted');
  const small = ok(await file(c.id, 25), 201);
  assert.equal(ok(await move(small.id, 'submit', ANN), 200).status, 'submitted');
});

test('a manager approves, never their own expense, and the approval is remembered', async () => {
  const c = await centre();
  const draft = ok(await file(c.id, 10), 201);
  assert.equal((await move(draft.id, 'approve', MAX)).status, 409, 'a draft is not approved');
  const e = await sentIn(c.id);
  assert.equal((await move(e.id, 'approve', ANN)).status, 403);
  assert.equal((await move(e.id, 'approve', FIN)).status, 403);
  const approved = ok(await move(e.id, 'approve', MAX), 200);
  assert.equal(approved.status, 'approved'); assert.equal(approved.approvedBy, 'max');
  const own = await sentIn(c.id, 40, MAX);
  const self = await move(own.id, 'approve', MAX);
  assert.equal(self.status, 403, JSON.stringify(self.body)); hasError(self);
  assert.equal(ok(await move(own.id, 'approve', MIA), 200).approvedBy, 'mia');
});

test("approving may not take the cost centre over its budget; approved and paid count against it", async () => {
  const c = await centre(100);
  const a = await sentIn(c.id, 60);
  const b = await sentIn(c.id, 30);
  const d = await sentIn(c.id, 20);
  ok(await move(a.id, 'approve', MAX), 200);
  ok(await move(a.id, 'pay', FIN), 200);
  ok(await move(b.id, 'approve', MAX), 200);
  assert.equal((await app.call('GET', `/cost-centres/${c.id}`)).body.approvedTotal, 90);
  const over = await move(d.id, 'approve', MAX);
  assert.equal(over.status, 409, JSON.stringify(over.body)); hasError(over);
  assert.equal((await app.call('GET', `/expenses/${d.id}`)).body.status, 'submitted');
  ok(await move(b.id, 'reject', MAX), 409, 'b is approved, not submitted');
  ok(await move(d.id, 'reject', MAX), 200);
  const e = await sentIn(c.id, 10);
  ok(await move(e.id, 'approve', MAX), 200);
  assert.equal((await app.call('GET', `/cost-centres/${c.id}`)).body.approvedTotal, 100);
});

test('a rejected expense goes back to its owner, who reopens it, fixes it and sends it again', async () => {
  const c = await centre();
  const e = await sentIn(c.id, 40);
  assert.equal((await move(e.id, 'reject', BOB)).status, 403);
  assert.equal(ok(await move(e.id, 'reject', MAX), 200).status, 'rejected');
  assert.equal((await app.call('PATCH', `/expenses/${e.id}`, { amount: 35 }, ANN)).status, 409, 'not a draft yet');
  assert.equal((await move(e.id, 'reopen', BOB)).status, 403);
  assert.equal((await move(e.id, 'reopen', MAX)).status, 403);
  assert.equal(ok(await move(e.id, 'reopen', ANN), 200).status, 'draft');
  assert.equal(ok(await app.call('PATCH', `/expenses/${e.id}`, { amount: 35 }, ANN), 200).amount, 35);
  assert.equal(ok(await move(e.id, 'submit', ANN), 200).status, 'submitted');
  const sent = await sentIn(c.id);
  assert.equal((await move(sent.id, 'reopen', ANN)).status, 409, 'only a rejected expense reopens');
});

test('finance pays an approved expense, and nothing moves a paid one', async () => {
  const c = await centre();
  const e = await sentIn(c.id);
  assert.equal((await move(e.id, 'pay', FIN)).status, 409, 'not approved yet');
  ok(await move(e.id, 'approve', MAX), 200);
  assert.equal((await move(e.id, 'pay', MAX)).status, 403);
  assert.equal((await move(e.id, 'pay', ANN)).status, 403);
  assert.equal(ok(await move(e.id, 'pay', FIN), 200).status, 'paid');
  for (const [step, who] of [['pay', FIN], ['reject', MAX], ['approve', MAX], ['reopen', ANN], ['submit', ANN]]) {
    const r = await move(e.id, step, who); assert.equal(r.status, 409, `${step} on a paid expense: ${JSON.stringify(r.body)}`);
  }
  assert.equal((await app.call('GET', `/expenses/${e.id}`)).body.status, 'paid');
});

test('only the owner changes or deletes an expense, and only while it is a draft', async () => {
  const c = await centre();
  const e = ok(await file(c.id, 15), 201);
  assert.equal((await app.call('PATCH', `/expenses/${e.id}`, { amount: 16 })).status, 401);
  assert.equal((await app.call('PATCH', `/expenses/${e.id}`, { amount: 16 }, BOB)).status, 403);
  assert.equal((await app.call('PATCH', `/expenses/${e.id}`, { amount: 16 }, MAX)).status, 403);
  const mine = ok(await app.call('PATCH', `/expenses/${e.id}`, { amount: 16, status: 'approved', claimantId: 'bob' }, ANN), 200);
  assert.equal(mine.amount, 16); assert.equal(mine.status, 'draft'); assert.equal(mine.claimantId, 'ann');
  assert.equal((await app.call('PATCH', `/expenses/${e.id}`, { amount: 16.005 }, ANN)).status, 400);
  assert.equal((await app.call('DELETE', `/expenses/${e.id}`, undefined, BOB)).status, 403);
  ok(await move(e.id, 'submit', ANN), 200);
  const late = await app.call('PATCH', `/expenses/${e.id}`, { amount: 17 }, ANN);
  assert.equal(late.status, 409, JSON.stringify(late.body)); hasError(late);
  assert.equal((await app.call('DELETE', `/expenses/${e.id}`, undefined, ANN)).status, 409);
  const d = ok(await file(c.id, 5), 201);
  const gone = await app.call('DELETE', `/expenses/${d.id}`, undefined, ANN);
  assert.equal(gone.status, 204); assert.equal(gone.body, undefined);
  assert.equal((await app.call('GET', `/expenses/${d.id}`)).status, 404);
});

test('a cost centre with expenses is not removed, and only finance removes one', async () => {
  const c = await centre();
  const e = ok(await file(c.id, 5), 201);
  assert.equal((await app.call('DELETE', `/cost-centres/${c.id}`, undefined, MAX)).status, 403);
  const held = await app.call('DELETE', `/cost-centres/${c.id}`, undefined, FIN);
  assert.equal(held.status, 409, JSON.stringify(held.body)); hasError(held);
  ok(await app.call('DELETE', `/expenses/${e.id}`, undefined, ANN), 204);
  assert.equal((await app.call('DELETE', `/cost-centres/${c.id}`, undefined, FIN)).status, 204);
  assert.equal((await app.call('GET', `/cost-centres/${c.id}`)).status, 404);
});

test("a cost centre lists its expenses", async () => {
  const c = await centre();
  const e = ok(await file(c.id, 5), 201);
  const listed = ok(await app.call('GET', `/cost-centres/${c.id}/expenses`), 200);
  assert.deepEqual(listed.map((x) => x.id), [e.id]);
  assert.equal((await app.call('GET', '/cost-centres/nope/expenses')).status, 404);
});

test('expenses are found by status, kind, centre, owner, amount and day, a page at a time', async () => {
  const c = await centre();
  const made = [];
  for (let i = 0; i < 23; i++) {
    const who = i % 3 === 0 ? BOB : ANN;
    made.push(ok(await file(c.id, 10 + i, who, { category: i % 2 ? 'meals' : 'travel', spentOn: `2026-10-${String(i + 1).padStart(2, '0')}` }), 201));
  }
  const page = ok(await app.call('GET', `/expenses?costCentreId=${c.id}`), 200);
  assert.equal(page.total, 23); assert.equal(page.items.length, 20, 'twenty to a page when no limit is given');
  const rest = ok(await app.call('GET', `/expenses?costCentreId=${c.id}&limit=20&offset=20`), 200);
  assert.equal(rest.items.length, 3);
  assert.equal(new Set([...page.items, ...rest.items].map((x) => x.id)).size, 23);
  const meals = ok(await app.call('GET', `/expenses?costCentreId=${c.id}&category=meals&limit=50`), 200);
  assert.equal(meals.total, 11); assert.ok(meals.items.every((x) => x.category === 'meals'));
  const bobs = ok(await app.call('GET', `/expenses?costCentreId=${c.id}&claimantId=bob&limit=50`), 200);
  assert.equal(bobs.total, 8); assert.ok(bobs.items.every((x) => x.claimantId === 'bob'));
  const mid = ok(await app.call('GET', `/expenses?costCentreId=${c.id}&amount.gte=15&amount.lte=20&limit=50`), 200);
  assert.equal(mid.total, 6); assert.ok(mid.items.every((x) => x.amount >= 15 && x.amount <= 20));
  const days = ok(await app.call('GET', `/expenses?costCentreId=${c.id}&spentOn.gte=2026-10-05&spentOn.lt=2026-10-10&limit=50`), 200);
  assert.equal(days.total, 5); assert.ok(days.items.every((x) => x.spentOn >= '2026-10-05' && x.spentOn < '2026-10-10'));
  ok(await move(made[1].id, 'submit', ANN), 200);
  const sent = ok(await app.call('GET', `/expenses?costCentreId=${c.id}&status=submitted`), 200);
  assert.deepEqual(sent.items.map((x) => x.id), [made[1].id]);
});

test('finance and managers download the approved expenses for a range of days as CSV', async () => {
  const c = await centre();
  const keep = [];
  for (const [day, amount] of [['2026-09-05', 41.5], ['2026-09-20', 42], ['2026-10-02', 43]]) {
    const receipt = ok(await upload(PNG, 'r.png', 'image/png'), 201);
    const e = ok(await file(c.id, amount, ANN, { receipt: receipt.id, spentOn: day, description: `CSV check ${stamp} ${day}` }), 201);
    ok(await move(e.id, 'submit', ANN), 200);
    ok(await move(e.id, 'approve', MAX), 200);
    keep.push(e);
  }
  ok(await file(c.id, 9, ANN, { spentOn: '2026-09-10' }), 201);
  const query = `?costCentreId=${c.id}&status=approved&spentOn.gte=2026-09-01&spentOn.lt=2026-10-01`;
  assert.equal((await csv(query, {})).status, 401);
  assert.equal((await csv(query, ANN)).status, 403);
  for (const who of [FIN, MAX]) {
    const got = await csv(query, who);
    assert.equal(got.status, 200, got.text);
    const lines = got.text.trim().split(/\r?\n/);
    const header = lines[0].split(',').map((h) => h.trim().replace(/^"|"$/g, ''));
    for (const col of ['description', 'category', 'amount', 'spentOn', 'claimantId']) assert.ok(header.includes(col), `the header names ${col}: ${lines[0]}`);
    assert.equal(lines.length, 3, `a header and the two approved September expenses:\n${got.text}`);
    assert.ok(lines.some((l) => l.includes(`CSV check ${stamp} 2026-09-05`)) && lines.some((l) => l.includes(`CSV check ${stamp} 2026-09-20`)));
    assert.ok(!got.text.includes('2026-10-02'));
  }
});

test('anyone may look expenses up without saying who they are', async () => {
  const c = await centre();
  const e = ok(await file(c.id, 7), 201);
  assert.equal(ok(await app.call('GET', `/expenses/${e.id}`), 200).description, e.description);
  assert.ok(ok(await app.call('GET', `/expenses?costCentreId=${c.id}`), 200).items.some((x) => x.id === e.id));
  const none = await app.call('GET', '/expenses/nope'); assert.equal(none.status, 404); hasError(none);
});
