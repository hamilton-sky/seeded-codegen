// Written from targets/contracts/requests.md only. Each test is one fact about the contract register's rules, so the
// file also serves as the contracts app's behaviour rubric (plans/final-trial-requests.md). Dates that depend on today
// are built from today with several days to spare, so the server's time zone cannot flip a result.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startApp, APP_DIR } from './harness.mjs';
let app; before(async () => { app = await startApp(APP_DIR, '/suppliers'); }); after(() => app?.stop());

let n = 0;
const stamp = Date.now();
const hasError = (r) => assert.ok(typeof r.body?.error === 'string' && r.body.error.length > 0, `expected {"error": <message>}, got ${JSON.stringify(r.body)}`);
const ok = (r, status) => { assert.equal(r.status, status, JSON.stringify(r.body)); return r.body; };
/** Today plus `days`, as YYYY-MM-DD (UTC). */
const day = (days) => new Date(Date.now() + days * 86400000).toISOString().slice(0, 10);

const PDF = Buffer.from('%PDF-1.4\n1 0 obj\n<< /Type /Catalog >>\nendobj\ntrailer\n<< /Root 1 0 R >>\n%%EOF\n');
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');
const upload = async (bytes, name, type) => {
  const form = new FormData();
  form.append('file', new Blob([bytes], { type }), name);
  const r = await fetch(app.base + '/files', { method: 'POST', body: form });
  const text = await r.text();
  let body; try { body = text ? JSON.parse(text) : undefined; } catch { body = undefined; }
  return { status: r.status, body };
};
const signedCopy = async () => ok(await upload(PDF, 'signed.pdf', 'application/pdf'), 201).id;

const supplier = async () => ok(await app.call('POST', '/suppliers', { name: `Supplier ${stamp}-${++n}` }), 201);
const contract = async (supplierId, extra = {}) =>
  ok(await app.call('POST', '/contracts', { supplierId, title: `Linen service ${++n}`, annualValue: 12000, startDate: '2030-07-01', endDate: '2031-06-30', owner: 'ops@hotels.example', ...extra }), 201);
const move = (id, step) => app.call('POST', `/contracts/${id}/${step}`);
/** An active contract: made, given its signed PDF, activated. */
const active = async (supplierId, extra = {}) => {
  const c = await contract(supplierId, { document: await signedCopy(), ...extra });
  assert.equal(ok(await move(c.id, 'activate'), 200).status, 'active');
  return c;
};

test('a supplier has a name no other supplier has, and a website only if it starts with http:// or https://', async () => {
  const s = ok(await app.call('POST', '/suppliers', { name: `Lavandaria ${stamp}`, website: 'https://lavandaria.example.pt', phone: '+351 21 444 0000' }), 201);
  assert.equal(s.contractCount, 0); assert.equal(s.activeValue, 0); assert.equal(s.website, 'https://lavandaria.example.pt');
  ok(await app.call('POST', '/suppliers', { name: `Bare ${stamp}` }), 201);
  const dup = await app.call('POST', '/suppliers', { name: `Lavandaria ${stamp}` });
  assert.equal(dup.status, 409, JSON.stringify(dup.body)); hasError(dup);
  for (const website of ['lavandaria.example.pt', 'ftp://files.example.pt', 'javascript:alert(1)']) {
    const r = await app.call('POST', '/suppliers', { name: `Web ${stamp}-${++n}`, website });
    assert.equal(r.status, 400, website); hasError(r);
    assert.ok(r.body.fields && typeof r.body.fields.website === 'string', `the answer names website under fields: ${JSON.stringify(r.body)}`);
  }
  assert.equal((await app.call('POST', '/suppliers', { name: `Phone ${stamp}`, phone: 'ring us' })).status, 400);
  const none = await app.call('GET', '/suppliers/nope'); assert.equal(none.status, 404); hasError(none);
});

test('a new contract is a draft with our reference, 60 days notice and 12 months renewal unless we say otherwise', async () => {
  const s = await supplier();
  const c = ok(await app.call('POST', '/contracts', { supplierId: s.id, title: 'Laundry 2031', annualValue: 18250.75, startDate: '2030-07-01', endDate: '2031-06-30', owner: 'rui@hotels.example', status: 'active', reference: 'CT-1999-0001', notes: 'Covers all twelve hotels.\nPrice fixed for year one.' }), 201);
  assert.equal(c.status, 'draft'); assert.equal(c.noticeDays, 60); assert.equal(c.renewalMonths, 12);
  assert.equal(c.annualValue, 18250.75); assert.equal(c.notes, 'Covers all twelve hotels.\nPrice fixed for year one.');
  assert.match(c.reference, /^CT-\d{4}-\d{4}$/); assert.notEqual(c.reference, 'CT-1999-0001');
  assert.equal(c.noticeBy, '2031-05-01');
  const own = await contract(s.id, { noticeDays: 90, renewalMonths: 24 });
  assert.equal(own.noticeDays, 90); assert.equal(own.renewalMonths, 24); assert.equal(own.noticeBy, '2031-04-01');
});

test('references carry the year entered and count up through the year, and never change', async () => {
  const s = await supplier();
  const a = await contract(s.id);
  const b = await contract(s.id);
  const [, ya, na] = /^CT-(\d{4})-(\d{4})$/.exec(a.reference);
  const [, yb, nb] = /^CT-(\d{4})-(\d{4})$/.exec(b.reference);
  assert.equal(ya, String(new Date().getUTCFullYear())); assert.equal(yb, ya);
  assert.equal(Number(nb), Number(na) + 1);
  const patched = ok(await app.call('PATCH', `/contracts/${a.id}`, { reference: 'CT-2000-9999', title: 'Renamed' }), 200);
  assert.equal(patched.reference, a.reference); assert.equal(patched.title, 'Renamed');
});

test('a contract is held to its limits, and the answer says which field was wrong', async () => {
  const s = await supplier();
  const base = { supplierId: s.id, title: 'Food delivery', annualValue: 100, startDate: '2030-01-01', endDate: '2030-12-31', owner: 'a@hotels.example' };
  const bad = [
    ['title', { title: 'ab' }], ['title', { title: 't'.repeat(121) }],
    ['annualValue', { annualValue: -1 }], ['annualValue', { annualValue: 10000000.01 }], ['annualValue', { annualValue: 1.234 }],
    ['noticeDays', { noticeDays: 366 }], ['noticeDays', { noticeDays: -1 }], ['noticeDays', { noticeDays: 1.5 }],
    ['renewalMonths', { renewalMonths: 0 }], ['renewalMonths', { renewalMonths: 61 }],
    ['owner', { owner: 'not an email' }], ['notes', { notes: 'n'.repeat(5001) }], ['startDate', { startDate: '2030-02-30' }],
  ];
  for (const [field, extra] of bad) {
    const r = await app.call('POST', '/contracts', { ...base, ...extra });
    assert.equal(r.status, 400, JSON.stringify(extra)); hasError(r);
    assert.ok(r.body.fields && typeof r.body.fields[field] === 'string', `fields names ${field}: ${JSON.stringify(r.body)}`);
  }
  for (const endDate of ['2030-01-01', '2029-12-31']) {
    const r = await app.call('POST', '/contracts', { ...base, endDate });
    assert.equal(r.status, 400, `ends ${endDate}`); hasError(r);
    assert.ok(r.body.fields && Object.keys(r.body.fields).length > 0, JSON.stringify(r.body));
  }
  assert.equal((await app.call('POST', '/contracts', { ...base, supplierId: 'nope' })).status, 400);
  ok(await app.call('POST', '/contracts', { ...base, annualValue: 0, noticeDays: 0, renewalMonths: 60, title: 'abc' }), 201);
  ok(await app.call('POST', '/contracts', { ...base, annualValue: 10000000, noticeDays: 365, renewalMonths: 1 }), 201);
});

test("the last notice day follows the end date and the notice days", async () => {
  const s = await supplier();
  const c = await contract(s.id);
  assert.equal(ok(await app.call('PATCH', `/contracts/${c.id}`, { noticeDays: 30 }), 200).noticeBy, '2031-05-31');
  assert.equal(ok(await app.call('PATCH', `/contracts/${c.id}`, { endDate: '2031-12-31' }), 200).noticeBy, '2031-12-01');
  assert.equal((await app.call('PATCH', `/contracts/${c.id}`, { endDate: '2030-06-30' })).status, 400, 'the end must stay after the start');
  assert.equal((await app.call('GET', `/contracts/${c.id}`)).body.noticeBy, '2031-12-01');
});

test('the signed copy must be a PDF that was uploaded', async () => {
  const s = await supplier();
  const id = await signedCopy();
  const back = await fetch(`${app.base}/files/${id}`);
  assert.equal(back.status, 200); assert.deepEqual(Buffer.from(await back.arrayBuffer()), PDF);
  assert.equal((await contract(s.id, { document: id })).document, id);
  const png = await upload(PNG, 'photo.png', 'image/png');
  if (png.status === 201) {
    const r = await app.call('POST', '/contracts', { supplierId: s.id, title: 'Pictures', annualValue: 1, startDate: '2030-01-01', endDate: '2030-12-31', owner: 'a@hotels.example', document: png.body.id });
    assert.equal(r.status, 400, `a PNG as the signed copy: ${JSON.stringify(r.body)}`); hasError(r);
  } else assert.equal(png.status, 400, JSON.stringify(png.body));
  const r = await app.call('POST', '/contracts', { supplierId: s.id, title: 'Missing', annualValue: 1, startDate: '2030-01-01', endDate: '2030-12-31', owner: 'a@hotels.example', document: 'nope' });
  assert.equal(r.status, 400, JSON.stringify(r.body));
});

test('a contract is activated only once its signed PDF is attached', async () => {
  const s = await supplier();
  const c = await contract(s.id);
  const bare = await move(c.id, 'activate');
  assert.equal(bare.status, 409, JSON.stringify(bare.body)); hasError(bare);
  assert.equal((await app.call('GET', `/contracts/${c.id}`)).body.status, 'draft');
  ok(await app.call('PATCH', `/contracts/${c.id}`, { document: await signedCopy() }), 200);
  assert.equal(ok(await move(c.id, 'activate'), 200).status, 'active');
  assert.equal((await move(c.id, 'activate')).status, 409);
});

test('renewing an active contract moves its end on by its renewal months', async () => {
  const s = await supplier();
  const draft = await contract(s.id);
  assert.equal((await move(draft.id, 'renew')).status, 409, 'a draft is not renewed');
  const c = await active(s.id);
  const once = ok(await move(c.id, 'renew'), 200);
  assert.equal(once.endDate, '2032-06-30'); assert.equal(once.noticeBy, '2032-05-01'); assert.equal(once.status, 'active');
  const half = await active(s.id, { startDate: '2030-01-15', endDate: '2031-01-15', renewalMonths: 6 });
  assert.equal(ok(await move(half.id, 'renew'), 200).endDate, '2031-07-15');
});

test('an active contract is terminated up to its last notice day, never after', async () => {
  const s = await supplier();
  assert.equal((await move((await contract(s.id)).id, 'terminate')).status, 409, 'a draft is not terminated');
  const early = await active(s.id, { startDate: day(-300), endDate: day(200), noticeDays: 60 });
  assert.equal(ok(await move(early.id, 'terminate'), 200).status, 'terminated');
  const late = await active(s.id, { startDate: day(-300), endDate: day(30), noticeDays: 60 });
  const r = await move(late.id, 'terminate');
  assert.equal(r.status, 409, JSON.stringify(r.body)); hasError(r);
  assert.equal((await app.call('GET', `/contracts/${late.id}`)).body.status, 'active');
  const zero = await active(s.id, { startDate: day(-300), endDate: day(5), noticeDays: 0 });
  assert.equal(ok(await move(zero.id, 'terminate'), 200).status, 'terminated');
});

test('an active contract is marked expired only once its end date has passed', async () => {
  const s = await supplier();
  const running = await active(s.id, { startDate: day(-100), endDate: day(10) });
  const r = await move(running.id, 'expire');
  assert.equal(r.status, 409, JSON.stringify(r.body)); hasError(r);
  const old = await active(s.id, { startDate: '2020-01-01', endDate: '2021-01-01' });
  assert.equal(ok(await move(old.id, 'expire'), 200).status, 'expired');
  assert.equal((await move((await contract(s.id, { startDate: '2020-01-01', endDate: '2021-01-01' })).id, 'expire')).status, 409, 'a draft is not expired');
});

test('terminated and expired contracts are kept as they are', async () => {
  const s = await supplier();
  const t = await active(s.id, { startDate: day(-300), endDate: day(200) });
  ok(await move(t.id, 'terminate'), 200);
  const e = await active(s.id, { startDate: '2020-01-01', endDate: '2021-01-01' });
  ok(await move(e.id, 'expire'), 200);
  for (const c of [t, e]) {
    const r = await app.call('PATCH', `/contracts/${c.id}`, { title: 'Changed later' });
    assert.equal(r.status, 409, JSON.stringify(r.body)); hasError(r);
    for (const step of ['renew', 'activate', 'terminate', 'expire']) assert.equal((await move(c.id, step)).status, 409, step);
    assert.equal((await app.call('DELETE', `/contracts/${c.id}`)).status, 409);
  }
  assert.equal((await app.call('GET', `/contracts/${t.id}`)).body.status, 'terminated');
  assert.equal((await app.call('GET', `/contracts/${e.id}`)).body.title, e.title);
});

test('only a draft is deleted', async () => {
  const s = await supplier();
  const c = await active(s.id);
  const r = await app.call('DELETE', `/contracts/${c.id}`);
  assert.equal(r.status, 409, JSON.stringify(r.body)); hasError(r);
  const d = await contract(s.id);
  const gone = await app.call('DELETE', `/contracts/${d.id}`);
  assert.equal(gone.status, 204); assert.equal(gone.body, undefined);
  assert.equal((await app.call('GET', `/contracts/${d.id}`)).status, 404);
});

test('a supplier counts its contracts, adds up its active ones, and is not removed while it has any', async () => {
  const s = await supplier();
  const a = await active(s.id, { annualValue: 1000.5 });
  await active(s.id, { annualValue: 250 });
  await contract(s.id, { annualValue: 99999 });
  let got = (await app.call('GET', `/suppliers/${s.id}`)).body;
  assert.equal(got.contractCount, 3); assert.equal(got.activeValue, 1250.5);
  ok(await move(a.id, 'terminate'), 200);
  got = (await app.call('GET', `/suppliers/${s.id}`)).body;
  assert.equal(got.activeValue, 250);
  const held = await app.call('DELETE', `/suppliers/${s.id}`);
  assert.equal(held.status, 409, JSON.stringify(held.body)); hasError(held);
  const empty = await supplier();
  assert.equal((await app.call('DELETE', `/suppliers/${empty.id}`)).status, 204);
  assert.equal(ok(await app.call('GET', `/suppliers/${s.id}/contracts`), 200).length, 3);
  assert.equal((await app.call('GET', '/suppliers/nope/contracts')).status, 404);
});

test('contracts are searched by words in the title or notes, in any order and any case', async () => {
  const s = await supplier();
  const word = `zq${stamp % 100000}`;
  const a = await contract(s.id, { title: `Kitchen ${word} equipment lease` });
  const b = await contract(s.id, { title: 'Pool chemicals', notes: `Includes ${word.toUpperCase()} dosing pumps and LEASE of the controller` });
  const c = await contract(s.id, { title: `Kitchen ${word} cleaning` });
  const other = await supplier();
  const d = await contract(other.id, { title: `Lease ${word} vans` });
  const ids = (r) => new Set(r.items.map((x) => x.id));
  const both = ok(await app.call('GET', `/contracts?q=lease%20${word}&limit=50`), 200);
  assert.deepEqual(ids(both), new Set([a.id, b.id, d.id]));
  const reversed = ok(await app.call('GET', `/contracts?q=${word.toUpperCase()}%20Lease&limit=50`), 200);
  assert.deepEqual(ids(reversed), new Set([a.id, b.id, d.id]));
  const narrowed = ok(await app.call('GET', `/contracts?q=lease%20${word}&supplierId=${s.id}`), 200);
  assert.deepEqual(ids(narrowed), new Set([a.id, b.id])); assert.equal(narrowed.total, 2);
  assert.ok(ids(ok(await app.call('GET', `/contracts?q=${word}%20cleaning`), 200)).has(c.id));
});

test('contracts are found by status and ranges of end date, last notice day and value, soonest end first, a page at a time', async () => {
  const s = await supplier();
  const made = [];
  for (let i = 0; i < 12; i++) {
    const m = String(i + 1).padStart(2, '0');
    made.push(await contract(s.id, { startDate: '2034-01-01', endDate: `2035-${m}-28`, annualValue: 1000 * (i + 1), noticeDays: 30 }));
  }
  const first = ok(await app.call('GET', `/contracts?supplierId=${s.id}`), 200);
  assert.equal(first.total, 12); assert.equal(first.items.length, 10, 'ten to a page when no limit is given');
  const rest = ok(await app.call('GET', `/contracts?supplierId=${s.id}&limit=10&offset=10`), 200);
  const ends = [...first.items, ...rest.items].map((x) => x.endDate);
  assert.deepEqual(ends, [...ends].sort(), 'soonest end first');
  const spring = ok(await app.call('GET', `/contracts?supplierId=${s.id}&endDate.gte=2035-03-01&endDate.lte=2035-05-31`), 200);
  assert.equal(spring.total, 3);
  const notice = ok(await app.call('GET', `/contracts?supplierId=${s.id}&noticeBy.gte=2035-01-01&noticeBy.lte=2035-01-31`), 200);
  assert.deepEqual(notice.items.map((x) => x.id), [made[1].id], 'only the one ending 28 Feb has its notice day in January');
  const value = ok(await app.call('GET', `/contracts?supplierId=${s.id}&annualValue.gte=4000&annualValue.lte=6000`), 200);
  assert.equal(value.total, 3); assert.ok(value.items.every((x) => x.annualValue >= 4000 && x.annualValue <= 6000));
  const doc = await signedCopy();
  ok(await app.call('PATCH', `/contracts/${made[0].id}`, { document: doc }), 200);
  ok(await move(made[0].id, 'activate'), 200);
  const live = ok(await app.call('GET', `/contracts?supplierId=${s.id}&status=active`), 200);
  assert.deepEqual(live.items.map((x) => x.id), [made[0].id]);
});
