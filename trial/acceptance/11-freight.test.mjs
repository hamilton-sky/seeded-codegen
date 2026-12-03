// Written from targets/freight/requests.md only. Each test is one fact about the desk's rules, so the file also
// serves as the freight app's behaviour rubric (plans/final-trial-requests.md).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startApp, APP_DIR } from './harness.mjs';
let app; before(async () => { app = await startApp(APP_DIR, '/trucks'); }); after(() => app?.stop());

let n = 0;
const stamp = Date.now();
const hasError = (r) => assert.ok(typeof r.body?.error === 'string' && r.body.error.length > 0, `expected {"error": <message>}, got ${JSON.stringify(r.body)}`);
const ok = (r, status) => { assert.equal(r.status, status, JSON.stringify(r.body)); return r.body; };
const near = (a, b) => assert.ok(typeof a === 'number' && Math.abs(a - b) < 1e-6, `${a} is not ${b}`);

const truck = async (capacityKg = 1000) => ok(await app.call('POST', '/trucks', { plate: `TR-${stamp}-${++n}`, capacityKg }), 201);
const shipment = async (truckId, extra = {}) =>
  ok(await app.call('POST', '/shipments', { reference: `SH-${stamp}-${++n}`, origin: 'Leeds', destination: 'York', truckId, ...extra }), 201);
const pkg = (shipmentId, weightKg = 10, extra = {}) =>
  app.call('POST', '/packages', { shipmentId, label: `Box ${++n}`, weightKg, lengthCm: 50, widthCm: 40, heightCm: 30, ...extra });
const move = (path, id, step) => app.call('POST', `/${path}/${id}/${step}`);
const statusOf = async (path, id) => (await app.call('GET', `/${path}/${id}`)).body.status;
/** A shipment with one package, loaded. */
const loaded = async (t, weightKg = 10) => {
  const s = await shipment(t.id);
  ok(await pkg(s.id, weightKg), 201);
  ok(await move('shipments', s.id, 'load'), 200);
  return s;
};

test('a truck has a plate no other truck has, and starts free whatever status is sent', async () => {
  const t = ok(await app.call('POST', '/trucks', { plate: `PL-${stamp}`, capacityKg: 3500, status: 'on-route' }), 201);
  assert.equal(t.status, 'available'); assert.equal(t.capacityKg, 3500); assert.equal(t.shipmentCount, 0);
  const dup = await app.call('POST', '/trucks', { plate: `PL-${stamp}`, capacityKg: 10 });
  assert.equal(dup.status, 409, JSON.stringify(dup.body)); hasError(dup);
  for (const bad of [{ plate: 'X', capacityKg: 0 }, { capacityKg: 10 }, { plate: 'Y', capacityKg: 'lots' }]) {
    assert.equal((await app.call('POST', '/trucks', bad)).status, 400, JSON.stringify(bad));
  }
  const none = await app.call('GET', '/trucks/nope'); assert.equal(none.status, 404); hasError(none);
});

test('a free truck goes to the workshop and comes back; its status is never set by hand', async () => {
  const t = await truck();
  assert.equal((await move('trucks', t.id, 'release')).status, 409, 'it is not in the workshop');
  assert.equal(ok(await move('trucks', t.id, 'service'), 200).status, 'maintenance');
  assert.equal((await move('trucks', t.id, 'service')).status, 409);
  const hand = ok(await app.call('PATCH', `/trucks/${t.id}`, { status: 'available', capacityKg: 1200 }), 200);
  assert.equal(hand.status, 'maintenance'); assert.equal(hand.capacityKg, 1200);
  assert.equal(ok(await move('trucks', t.id, 'release'), 200).status, 'available');
});

test('a shipment is planned onto a truck that exists and is not in the workshop', async () => {
  const t = await truck();
  const s = ok(await app.call('POST', '/shipments', { reference: `R-${stamp}`, origin: 'Hull', destination: 'Bath', truckId: t.id, status: 'delivered' }), 201);
  assert.equal(s.status, 'planned'); assert.equal(s.priority, 'standard'); assert.equal(s.truckId, t.id);
  assert.equal(s.packageCount, 0); assert.equal(s.fragileCount, 0); near(s.totalWeightKg, 0);
  const dup = await app.call('POST', '/shipments', { reference: `R-${stamp}`, origin: 'A', destination: 'B', truckId: t.id });
  assert.equal(dup.status, 409, JSON.stringify(dup.body));
  for (const bad of [{ reference: 'Q1', origin: 'A', destination: 'B', truckId: 'nope' }, { reference: 'Q2', origin: 'A', destination: 'B', truckId: t.id, priority: 'overnight' }, { reference: 'Q3', origin: 'A', truckId: t.id }]) {
    const r = await app.call('POST', '/shipments', bad); assert.equal(r.status, 400, JSON.stringify(r.body)); hasError(r);
  }
  assert.equal((await app.call('GET', `/trucks/${t.id}`)).body.shipmentCount, 1);
  const shop = await truck();
  ok(await move('trucks', shop.id, 'service'), 200);
  const refused = await app.call('POST', '/shipments', { reference: `R2-${stamp}`, origin: 'A', destination: 'B', truckId: shop.id });
  assert.equal(refused.status, 409, JSON.stringify(refused.body)); hasError(refused);
  assert.equal((await app.call('GET', `/trucks/${shop.id}`)).body.shipmentCount, 0, 'nothing was stored');
});

test('packages: volume in cubic metres, and the shipment adds up count, fragile count, weight and volume', async () => {
  const t = await truck();
  const s = await shipment(t.id, { priority: 'express' });
  const a = ok(await pkg(s.id, 12.5, { lengthCm: 100, widthCm: 50, heightCm: 40 }), 201);
  near(a.volumeM3, 0.2); assert.equal(a.fragile, false);
  const b = ok(await pkg(s.id, 7.5, { lengthCm: 20, widthCm: 20, heightCm: 20, fragile: true }), 201);
  near(b.volumeM3, 0.008);
  let got = (await app.call('GET', `/shipments/${s.id}`)).body;
  assert.equal(got.packageCount, 2); assert.equal(got.fragileCount, 1); near(got.totalWeightKg, 20); near(got.totalVolumeM3, 0.208);
  ok(await app.call('PATCH', `/packages/${a.id}`, { heightCm: 80 }), 200);
  got = (await app.call('GET', `/shipments/${s.id}`)).body;
  near(got.totalVolumeM3, 0.408);
  for (const bad of [{ shipmentId: 'nope', label: 'x', weightKg: 1, lengthCm: 1, widthCm: 1, heightCm: 1 }, { shipmentId: s.id, label: 'x', weightKg: -1, lengthCm: 1, widthCm: 1, heightCm: 1 }, { shipmentId: s.id, label: 'x', weightKg: 1, lengthCm: 0, widthCm: 1, heightCm: 1 }]) {
    assert.equal((await app.call('POST', '/packages', bad)).status, 400, JSON.stringify(bad));
  }
  assert.equal(ok(await app.call('GET', `/shipments/${s.id}/packages`), 200).length, 2);
  assert.equal((await app.call('GET', '/shipments/nope/packages')).status, 404);
  const fragile = ok(await app.call('GET', `/packages?shipmentId=${s.id}&fragile=true`), 200);
  assert.deepEqual(fragile.map((x) => x.id), [b.id]);
});

test('loading needs a package', async () => {
  const t = await truck();
  const s = await shipment(t.id);
  const empty = await move('shipments', s.id, 'load');
  assert.equal(empty.status, 409, JSON.stringify(empty.body)); hasError(empty);
  assert.equal(await statusOf('shipments', s.id), 'planned');
  ok(await pkg(s.id), 201);
  assert.equal(ok(await move('shipments', s.id, 'load'), 200).status, 'loading');
  assert.equal(ok(await pkg(s.id), 201).shipmentId, s.id, 'packages can still be added while loading');
});

test('packages are fixed once the shipment has left', async () => {
  const t = await truck();
  const s = await loaded(t);
  const p = ok(await app.call('GET', `/shipments/${s.id}/packages`), 200)[0];
  ok(await move('shipments', s.id, 'depart'), 200);
  const add = await pkg(s.id);
  assert.equal(add.status, 409, JSON.stringify(add.body)); hasError(add);
  assert.equal((await app.call('PATCH', `/packages/${p.id}`, { weightKg: 1 })).status, 409);
  assert.equal((await app.call('DELETE', `/packages/${p.id}`)).status, 409);
  assert.equal((await app.call('GET', `/shipments/${s.id}`)).body.packageCount, 1);
});

test('leaving puts the truck on the road; it cannot take a second shipment out or go to the workshop', async () => {
  const t = await truck();
  const first = await loaded(t);
  const second = await loaded(t);
  assert.equal((await move('shipments', first.id, 'deliver')).status, 409, 'it has not left yet');
  assert.equal(ok(await move('shipments', first.id, 'depart'), 200).status, 'in-transit');
  assert.equal(await statusOf('trucks', t.id), 'on-route');
  const busy = await move('shipments', second.id, 'depart');
  assert.equal(busy.status, 409, JSON.stringify(busy.body)); hasError(busy);
  assert.equal(await statusOf('shipments', second.id), 'loading');
  assert.equal((await move('trucks', t.id, 'service')).status, 409);
});

test('a truck in the workshop cannot leave', async () => {
  const t = await truck();
  const s = await loaded(t);
  ok(await move('trucks', t.id, 'service'), 200);
  assert.equal((await move('shipments', s.id, 'depart')).status, 409);
  assert.equal(await statusOf('shipments', s.id), 'loading');
  ok(await move('trucks', t.id, 'release'), 200);
  assert.equal(ok(await move('shipments', s.id, 'depart'), 200).status, 'in-transit');
});

test('the packages may not weigh more than the truck carries', async () => {
  const t = await truck(100);
  const s = await shipment(t.id);
  ok(await pkg(s.id, 60), 201);
  ok(await pkg(s.id, 45), 201);
  ok(await move('shipments', s.id, 'load'), 200);
  const heavy = await move('shipments', s.id, 'depart');
  assert.equal(heavy.status, 409, JSON.stringify(heavy.body)); hasError(heavy);
  assert.equal(await statusOf('shipments', s.id), 'loading');
  assert.equal(await statusOf('trucks', t.id), 'available', 'a refused departure leaves the truck free');
  const p = ok(await app.call('GET', `/packages?shipmentId=${s.id}`), 200).find((x) => x.weightKg === 45);
  ok(await app.call('PATCH', `/packages/${p.id}`, { weightKg: 40 }), 200);
  assert.equal(ok(await move('shipments', s.id, 'depart'), 200).status, 'in-transit', 'exactly the capacity may leave');
});

test('delivered or refused, the truck is free again, and finished shipments never move', async () => {
  const t = await truck();
  const a = await loaded(t);
  ok(await move('shipments', a.id, 'depart'), 200);
  assert.equal(ok(await move('shipments', a.id, 'deliver'), 200).status, 'delivered');
  assert.equal(await statusOf('trucks', t.id), 'available');
  const b = await loaded(t);
  ok(await move('shipments', b.id, 'depart'), 200);
  assert.equal(ok(await move('shipments', b.id, 'refuse'), 200).status, 'refused');
  assert.equal(await statusOf('trucks', t.id), 'available');
  for (const [id, steps] of [[a.id, ['refuse', 'cancel', 'depart', 'load']], [b.id, ['deliver', 'cancel', 'load']]]) {
    for (const step of steps) assert.equal((await move('shipments', id, step)).status, 409, `${step} on a finished shipment`);
  }
});

test('a shipment is cancelled before it leaves, not after', async () => {
  const t = await truck();
  const planned = await shipment(t.id);
  assert.equal(ok(await move('shipments', planned.id, 'cancel'), 200).status, 'cancelled');
  const loading = await loaded(t);
  assert.equal(ok(await move('shipments', loading.id, 'cancel'), 200).status, 'cancelled');
  const gone = await loaded(t);
  ok(await move('shipments', gone.id, 'depart'), 200);
  const r = await move('shipments', gone.id, 'cancel');
  assert.equal(r.status, 409, JSON.stringify(r.body)); hasError(r);
  assert.equal(await statusOf('shipments', gone.id), 'in-transit');
  const sneaky = ok(await app.call('PATCH', `/shipments/${gone.id}`, { status: 'delivered', destination: 'Bristol' }), 200);
  assert.equal(sneaky.status, 'in-transit'); assert.equal(sneaky.destination, 'Bristol');
});

test('a truck with shipments stays; removing a shipment removes its packages', async () => {
  const t = await truck();
  const s = await shipment(t.id);
  const p = ok(await pkg(s.id), 201);
  const held = await app.call('DELETE', `/trucks/${t.id}`);
  assert.equal(held.status, 409, JSON.stringify(held.body)); hasError(held);
  const gone = await app.call('DELETE', `/shipments/${s.id}`);
  assert.equal(gone.status, 204); assert.equal(gone.body, undefined);
  assert.equal((await app.call('GET', `/packages/${p.id}`)).status, 404);
  assert.equal((await app.call('DELETE', `/trucks/${t.id}`)).status, 204);
  assert.equal((await app.call('GET', `/trucks/${t.id}`)).status, 404);
});

test('shipments are found by status, priority, destination and truck, a page at a time', async () => {
  const t = await truck(); const other = await truck();
  const made = [];
  for (let i = 0; i < 18; i++) made.push(await shipment(t.id, { destination: i < 5 ? 'Glasgow' : 'Cardiff', priority: i % 3 === 0 ? 'express' : 'standard' }));
  const elsewhere = await shipment(other.id, { destination: 'Glasgow' });
  ok(await pkg(made[0].id), 201); ok(await move('shipments', made[0].id, 'load'), 200);

  const page = ok(await app.call('GET', `/shipments?truckId=${t.id}`), 200);
  assert.equal(page.total, 18); assert.equal(page.items.length, 15, 'fifteen to a page when no limit is given');
  const rest = ok(await app.call('GET', `/shipments?truckId=${t.id}&limit=15&offset=15`), 200);
  assert.equal(rest.items.length, 3);
  assert.equal(new Set([...page.items, ...rest.items].map((x) => x.id)).size, 18);
  const glasgow = ok(await app.call('GET', `/shipments?truckId=${t.id}&destination=Glasgow`), 200);
  assert.equal(glasgow.total, 5); assert.ok(!glasgow.items.some((x) => x.id === elsewhere.id));
  const express = ok(await app.call('GET', `/shipments?truckId=${t.id}&priority=express&limit=50`), 200);
  assert.equal(express.total, 6); assert.ok(express.items.every((x) => x.priority === 'express'));
  const loadingNow = ok(await app.call('GET', `/shipments?truckId=${t.id}&status=loading`), 200);
  assert.deepEqual(loadingNow.items.map((x) => x.id), [made[0].id]);
  assert.equal(ok(await app.call('GET', `/trucks/${t.id}/shipments`), 200).length, 18);
  ok(await move('trucks', other.id, 'service'), 200);
  const inShop = ok(await app.call('GET', '/trucks?status=maintenance'), 200);
  assert.ok(inShop.some((x) => x.id === other.id) && inShop.every((x) => x.status === 'maintenance'));
});
