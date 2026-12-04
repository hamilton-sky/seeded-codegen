// Written from targets/assets/requests.md only. Each test is one fact about the IT register's rules, so the file also
// serves as the assets app's behaviour rubric (plans/final-trial-requests.md). Serials and emails carry the run's stamp,
// so they never collide with another test's.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startApp, APP_DIR } from './harness.mjs';
let app; before(async () => { app = await startApp(APP_DIR, '/people'); }); after(() => app?.stop());

let n = 0;
const stamp = Date.now();
const as = (user, role) => (role ? { 'x-user-id': user, 'x-user-role': role } : { 'x-user-id': user });
const IT = as('ivan', 'it');
const SAM = as('sam');
const hasError = (r) => assert.ok(typeof r.body?.error === 'string' && r.body.error.length > 0, `expected {"error": <message>}, got ${JSON.stringify(r.body)}`);
const ok = (r, status) => { assert.equal(r.status, status, JSON.stringify(r.body)); return r.body; };

const person = async (department = 'engineering') => ok(await app.call('POST', '/people', { fullName: `Person ${++n}`, email: `p${n}.${stamp}@corp.example`, department }), 201);
const serial = () => `SN${stamp % 1000000}X${++n}`;
const laptop = async (extra = {}) => ok(await app.call('POST', '/laptops', { serial: serial(), model: 'ThinkPad T14', purchasedOn: '2025-03-01', warrantyEnds: '2028-03-01', ...extra }, IT), 201);
const give = (id, personId) => app.call('PATCH', `/laptops/${id}`, { assignedToId: personId }, IT);
const move = (id, step, who = IT) => app.call('POST', `/laptops/${id}/${step}`, undefined, who);
const get = async (path, id) => ok(await app.call('GET', `/${path}/${id}`), 200);
const licence = async (seats = 2) => ok(await app.call('POST', '/licences', { product: `Product ${++n}`, seats }, IT), 201);
const seat = (licenceId, personId, who = IT) => app.call('POST', '/licence-seats', { licenceId, personId }, who);

test('anyone adds a person, with an email no other person has; only IT changes one', async () => {
  const p = ok(await app.call('POST', '/people', { fullName: 'Noor Haddad', email: `noor.${stamp}@corp.example`, department: 'sales' }), 201);
  assert.equal(p.laptopCount, 0); assert.equal(p.seatCount, 0); assert.equal(p.department, 'sales');
  assert.equal((await app.call('POST', '/people', { fullName: 'Noor Again', email: `noor.${stamp}@corp.example`, department: 'sales' })).status, 409);
  for (const bad of [{ fullName: 'N' }, { email: 'noor' }, { department: 'legal' }]) {
    const r = await app.call('POST', '/people', { fullName: 'Valid Name', email: `v${++n}.${stamp}@corp.example`, department: 'sales', ...bad });
    assert.equal(r.status, 400, JSON.stringify(bad)); hasError(r);
  }
  assert.equal((await app.call('PATCH', `/people/${p.id}`, { department: 'finance' })).status, 401);
  assert.equal((await app.call('PATCH', `/people/${p.id}`, { department: 'finance' }, SAM)).status, 403);
  assert.equal(ok(await app.call('PATCH', `/people/${p.id}`, { department: 'finance' }, IT), 200).department, 'finance');
  const none = await app.call('GET', '/people/nope'); assert.equal(none.status, 404); hasError(none);
});

test('only IT adds laptops; a serial is one laptop whatever its case', async () => {
  const s = `CASE${stamp % 1000000}`;
  const body = { serial: s, model: 'MacBook Air', purchasedOn: '2025-01-10', warrantyEnds: '2027-01-10' };
  assert.equal((await app.call('POST', '/laptops', body)).status, 401);
  assert.equal((await app.call('POST', '/laptops', body, SAM)).status, 403);
  const l = ok(await app.call('POST', '/laptops', { ...body, status: 'retired' }, IT), 201);
  assert.equal(l.status, 'in-stock'); assert.equal(l.assignedToId ?? null, null);
  const dup = await app.call('POST', '/laptops', { ...body, serial: s.toLowerCase() }, IT);
  assert.equal(dup.status, 409, JSON.stringify(dup.body)); hasError(dup);
});

test('a laptop is held to its limits: serial, model, a purchase not in the future, a warranty after it', async () => {
  const future = new Date(Date.now() + 5 * 86400000).toISOString().slice(0, 10);
  const bad = [{ serial: 'AB1' }, { serial: 'S'.repeat(31) }, { serial: 'AB-123' }, { model: 'X' }, { model: 'm'.repeat(81) },
    { purchasedOn: future, warrantyEnds: '2099-01-01' }, { warrantyEnds: '2025-03-01' }, { warrantyEnds: '2024-12-31' }, { assignedToId: 'nope' }];
  for (const extra of bad) {
    const r = await app.call('POST', '/laptops', { serial: serial(), model: 'ThinkPad T14', purchasedOn: '2025-03-01', warrantyEnds: '2028-03-01', ...extra }, IT);
    assert.equal(r.status, 400, JSON.stringify(extra)); hasError(r);
  }
  ok(await app.call('POST', '/laptops', { serial: `abcd${n}`, model: 'XP', purchasedOn: '2025-03-01', warrantyEnds: '2025-03-02' }, IT), 201);
});

test('giving a laptop to someone makes it theirs; taking it back puts it in stock', async () => {
  const p = await person();
  const l = await laptop();
  assert.equal((await app.call('PATCH', `/laptops/${l.id}`, { assignedToId: p.id }, SAM)).status, 403);
  const given = ok(await give(l.id, p.id), 200);
  assert.equal(given.status, 'assigned'); assert.equal(given.assignedToId, p.id);
  assert.equal((await get('people', p.id)).laptopCount, 1);
  assert.deepEqual(ok(await app.call('GET', `/people/${p.id}/laptops`), 200).map((x) => x.id), [l.id]);
  const back = ok(await give(l.id, null), 200);
  assert.equal(back.status, 'in-stock'); assert.equal(back.assignedToId ?? null, null);
  assert.equal((await get('people', p.id)).laptopCount, 0);
  const born = await laptop({ assignedToId: p.id });
  assert.equal(born.status, 'assigned', 'a new laptop given to someone is theirs');
  assert.equal((await app.call('GET', '/people/nope/laptops')).status, 404);
});

test('nobody has more than two laptops', async () => {
  const p = await person();
  ok(await give((await laptop()).id, p.id), 200);
  ok(await give((await laptop()).id, p.id), 200);
  const third = await laptop();
  const r = await give(third.id, p.id);
  assert.equal(r.status, 409, JSON.stringify(r.body)); hasError(r);
  assert.equal((await get('laptops', third.id)).status, 'in-stock');
  assert.equal((await app.call('POST', '/laptops', { serial: serial(), model: 'ThinkPad T14', purchasedOn: '2025-03-01', warrantyEnds: '2028-03-01', assignedToId: p.id }, IT)).status, 409);
  assert.equal((await get('people', p.id)).laptopCount, 2);
});

test('repair goes from stock or from a person, and comes back to where it was', async () => {
  const p = await person();
  const l = await laptop({ assignedToId: p.id });
  assert.equal((await move(l.id, 'repair', SAM)).status, 403);
  const inRepair = ok(await move(l.id, 'repair'), 200);
  assert.equal(inRepair.status, 'repair'); assert.equal(inRepair.assignedToId, p.id);
  assert.equal((await move(l.id, 'repair')).status, 409);
  const home = ok(await move(l.id, 'repaired'), 200);
  assert.equal(home.status, 'assigned'); assert.equal(home.assignedToId, p.id);
  const spare = await laptop();
  ok(await move(spare.id, 'repair'), 200);
  assert.equal(ok(await move(spare.id, 'repaired'), 200).status, 'in-stock');
  assert.equal((await move(spare.id, 'repaired')).status, 409, 'not in repair');
});

test('a laptop in repair or retired is given to nobody', async () => {
  const p = await person();
  const l = await laptop();
  ok(await move(l.id, 'repair'), 200);
  const r = await give(l.id, p.id);
  assert.equal(r.status, 409, JSON.stringify(r.body)); hasError(r);
  ok(await move(l.id, 'repaired'), 200);
  ok(await move(l.id, 'retire'), 200);
  assert.equal((await give(l.id, p.id)).status, 409);
  assert.equal((await get('people', p.id)).laptopCount, 0);
});

test('only a laptop in stock is retired, and a retired laptop is kept as it is', async () => {
  const p = await person();
  const l = await laptop({ assignedToId: p.id });
  const busy = await move(l.id, 'retire');
  assert.equal(busy.status, 409, JSON.stringify(busy.body)); hasError(busy);
  ok(await move(l.id, 'repair'), 200);
  assert.equal((await move(l.id, 'retire')).status, 409, 'not from repair');
  ok(await move(l.id, 'repaired'), 200);
  ok(await give(l.id, null), 200);
  assert.equal((await move(l.id, 'retire', SAM)).status, 403);
  assert.equal(ok(await move(l.id, 'retire'), 200).status, 'retired');
  assert.equal((await app.call('PATCH', `/laptops/${l.id}`, { model: 'Renamed' }, IT)).status, 409);
  for (const step of ['repair', 'repaired', 'retire']) assert.equal((await move(l.id, step)).status, 409, step);
});

test('only a retired laptop is deleted, and only by IT', async () => {
  const l = await laptop();
  const live = await app.call('DELETE', `/laptops/${l.id}`, undefined, IT);
  assert.equal(live.status, 409, JSON.stringify(live.body)); hasError(live);
  ok(await move(l.id, 'retire'), 200);
  assert.equal((await app.call('DELETE', `/laptops/${l.id}`, undefined, SAM)).status, 403);
  const gone = await app.call('DELETE', `/laptops/${l.id}`, undefined, IT);
  assert.equal(gone.status, 204); assert.equal(gone.body, undefined);
  assert.equal((await app.call('GET', `/laptops/${l.id}`)).status, 404);
});

test('a person with a laptop is not removed; their seats go with them', async () => {
  const p = await person();
  const l = await laptop({ assignedToId: p.id });
  const lic = await licence(3);
  const s = ok(await seat(lic.id, p.id), 201);
  assert.equal((await app.call('DELETE', `/people/${p.id}`, undefined, SAM)).status, 403);
  const held = await app.call('DELETE', `/people/${p.id}`, undefined, IT);
  assert.equal(held.status, 409, JSON.stringify(held.body)); hasError(held);
  ok(await give(l.id, null), 200);
  assert.equal((await app.call('DELETE', `/people/${p.id}`, undefined, IT)).status, 204);
  assert.equal((await app.call('GET', `/licence-seats/${s.id}`)).status, 404);
  assert.equal((await get('licences', lic.id)).seatsUsed, 0);
});

test('only IT keeps licences: a product, an http(s) vendor page, 1 to 10,000 seats', async () => {
  const body = { product: 'Figma', vendorUrl: 'https://figma.example', seats: 25, expiresOn: '2027-06-30' };
  assert.equal((await app.call('POST', '/licences', body, SAM)).status, 403);
  const l = ok(await app.call('POST', '/licences', body, IT), 201);
  assert.equal(l.seatsUsed, 0); assert.equal(l.expiresOn, '2027-06-30'); assert.equal(l.vendorUrl, 'https://figma.example');
  for (const bad of [{ product: 'F' }, { seats: 0 }, { seats: 10001 }, { seats: 2.5 }, { vendorUrl: 'figma.example' }]) {
    const r = await app.call('POST', '/licences', { ...body, ...bad }, IT); assert.equal(r.status, 400, JSON.stringify(bad)); hasError(r);
  }
  ok(await app.call('POST', '/licences', { product: 'Slack', seats: 10000 }, IT), 201);
});

test('never more seats in use than we pay for, nor the same person twice', async () => {
  const lic = await licence(2);
  const [a, b, c] = [await person(), await person(), await person()];
  assert.equal((await seat(lic.id, a.id, SAM)).status, 403);
  assert.equal((await seat(lic.id, a.id, {})).status, 401);
  const sa = ok(await seat(lic.id, a.id), 201);
  assert.equal(sa.licenceId, lic.id); assert.equal(sa.personId, a.id);
  const twice = await seat(lic.id, a.id);
  assert.equal(twice.status, 409, JSON.stringify(twice.body)); hasError(twice);
  ok(await seat(lic.id, b.id), 201);
  const over = await seat(lic.id, c.id);
  assert.equal(over.status, 409, JSON.stringify(over.body)); hasError(over);
  assert.equal((await get('licences', lic.id)).seatsUsed, 2);
  assert.equal((await get('people', a.id)).seatCount, 1);
  assert.equal((await seat('nope', c.id)).status, 400);
  assert.equal((await seat(lic.id, 'nope')).status, 400);
  assert.equal((await app.call('DELETE', `/licence-seats/${sa.id}`, undefined, SAM)).status, 403);
  assert.equal((await app.call('DELETE', `/licence-seats/${sa.id}`, undefined, IT)).status, 204);
  ok(await seat(lic.id, c.id), 201);
  assert.equal(ok(await app.call('GET', `/licences/${lic.id}/licence-seats`), 200).length, 2);
  assert.equal((await app.call('GET', '/licences/nope/licence-seats')).status, 404);
});

test('the seat count never drops below the seats in use; deleting a licence takes its seats', async () => {
  const lic = await licence(3);
  const seats = [];
  for (let i = 0; i < 2; i++) seats.push(ok(await seat(lic.id, (await person()).id), 201));
  const r = await app.call('PATCH', `/licences/${lic.id}`, { seats: 1 }, IT);
  assert.equal(r.status, 409, JSON.stringify(r.body)); hasError(r);
  assert.equal(ok(await app.call('PATCH', `/licences/${lic.id}`, { seats: 2 }, IT), 200).seats, 2);
  assert.equal((await app.call('DELETE', `/licences/${lic.id}`, undefined, SAM)).status, 403);
  assert.equal((await app.call('DELETE', `/licences/${lic.id}`, undefined, IT)).status, 204);
  for (const s of seats) assert.equal((await app.call('GET', `/licence-seats/${s.id}`)).status, 404);
});

test('laptops are searched by serial or model and found by status, holder and warranty end, a page at a time', async () => {
  const word = `Zb${stamp % 100000}`;
  const p = await person();
  const made = [];
  for (let i = 0; i < 22; i++) {
    const month = String((i % 12) + 1).padStart(2, '0');
    made.push(await laptop({ model: `Latitude ${word} ${i}`, warrantyEnds: `${i < 12 ? 2027 : 2028}-${month}-15` }));
  }
  const first = ok(await app.call('GET', `/laptops?q=${word.toUpperCase()}`), 200);
  assert.equal(first.total, 22); assert.equal(first.items.length, 20, 'twenty to a page when no limit is given');
  assert.equal(ok(await app.call('GET', `/laptops?q=${word}&limit=20&offset=20`), 200).items.length, 2);
  const quarter = ok(await app.call('GET', `/laptops?q=${word}&warrantyEnds.gte=2027-01-01&warrantyEnds.lt=2027-04-01`), 200);
  assert.equal(quarter.total, 3); assert.ok(quarter.items.every((x) => x.warrantyEnds >= '2027-01-01' && x.warrantyEnds < '2027-04-01'));
  const bySerial = ok(await app.call('GET', `/laptops?q=${made[7].serial.toLowerCase()}`), 200);
  assert.ok(bySerial.items.some((x) => x.id === made[7].id));
  ok(await give(made[0].id, p.id), 200);
  ok(await move(made[1].id, 'repair'), 200);
  assert.deepEqual(ok(await app.call('GET', `/laptops?assignedToId=${p.id}`), 200).items.map((x) => x.id), [made[0].id]);
  assert.deepEqual(ok(await app.call('GET', `/laptops?q=${word}&status=repair`), 200).items.map((x) => x.id), [made[1].id]);
  const sales = await person('sales');
  const inSales = ok(await app.call('GET', '/people?department=sales'), 200);
  assert.ok(inSales.some((x) => x.id === sales.id) && inSales.every((x) => x.department === 'sales'));
  const lic = await licence(5);
  const s = ok(await seat(lic.id, sales.id), 201);
  assert.deepEqual(ok(await app.call('GET', `/licence-seats?personId=${sales.id}`), 200).map((x) => x.id), [s.id]);
  assert.deepEqual(ok(await app.call('GET', `/licence-seats?licenceId=${lic.id}`), 200).map((x) => x.id), [s.id]);
});
