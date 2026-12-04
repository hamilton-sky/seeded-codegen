// Written from targets/fleet/requests.md only. Each test is one fact about the mileage log's rules, so the file also
// serves as the fleet app's behaviour rubric (plans/final-trial-requests.md). Imports are CSV, not JSON, so they use
// fetch on app.base. Every reading is in the past, as it must be.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startApp, APP_DIR } from './harness.mjs';
let app; before(async () => { app = await startApp(APP_DIR, '/vans'); }); after(() => app?.stop());

let n = 0;
const stamp = Date.now();
const hasError = (r) => assert.ok(typeof r.body?.error === 'string' && r.body.error.length > 0, `expected {"error": <message>}, got ${JSON.stringify(r.body)}`);
const ok = (r, status) => { assert.equal(r.status, status, JSON.stringify(r.body)); return r.body; };
const near = (got, want, what) => assert.ok(typeof got === 'number' && Math.abs(got - want) < 1e-9, `${what}: expected ${want}, got ${got}`);
const sameInstant = (got, want) => {
  assert.ok(typeof got === 'string' && got.endsWith('Z'), `expected a UTC time ending in Z, got ${got}`);
  assert.equal(Date.parse(got), Date.parse(want), `${got} should be the instant ${want}`);
};

/** A plate no other van in this run has: V, a counter and the run's stamp, at most 10 characters. */
const plate = () => `V${++n}-${stamp % 10000}`;
const van = async (extra = {}) => ok(await app.call('POST', '/vans', { plate: plate(), make: 'Ford Transit', fuel: 'diesel', tankLitres: 80, ...extra }), 201);
const read = (vanId, readAt, odometerKm, extra = {}) => app.call('POST', '/readings', { vanId, readAt, odometerKm, driver: 'Jo Silva', ...extra });
const getVan = async (id) => ok(await app.call('GET', `/vans/${id}`), 200);
const importCsv = async (text) => {
  const r = await fetch(app.base + '/readings/import', { method: 'POST', headers: { 'content-type': 'text/csv' }, body: text });
  const raw = await r.text();
  let body; try { body = raw ? JSON.parse(raw) : undefined; } catch { body = undefined; }
  return { status: r.status, body };
};
const HEADER = 'plate,readAt,odometerKm,litres,cost,driver';

test('a van has a plate like AB-123-CD that no other van has, a make, a fuel, and a tank unless it is electric', async () => {
  const p = `AB-${stamp % 1000}-CD`;
  const v = ok(await app.call('POST', '/vans', { plate: p, make: 'Renault Master', fuel: 'diesel', tankLitres: 100 }), 201);
  assert.equal(v.plate, p); assert.equal(v.readingCount, 0); assert.equal(v.odometerKm ?? null, null);
  near(v.litresTotal, 0, 'litres'); near(v.costTotal, 0, 'cost');
  const dup = await app.call('POST', '/vans', { plate: p, make: 'Other', fuel: 'petrol', tankLitres: 60 });
  assert.equal(dup.status, 409, JSON.stringify(dup.body)); hasError(dup);
  const base = { make: 'Ford Transit', fuel: 'diesel', tankLitres: 80 };
  for (const extra of [{ plate: 'ab-123-cd' }, { plate: 'A' }, { plate: 'ABCDEFGHIJK' }, { plate: 'AB 123' }, { make: '' }, { fuel: 'lpg' }, { tankLitres: 19 }, { tankLitres: 201 }, { tankLitres: undefined }, { fuel: 'electric' }]) {
    const r = await app.call('POST', '/vans', { plate: plate(), ...base, ...extra });
    assert.equal(r.status, 400, JSON.stringify(extra)); hasError(r);
  }
  const e = ok(await app.call('POST', '/vans', { plate: plate(), make: 'eSprinter', fuel: 'electric' }), 201);
  assert.equal(e.tankLitres ?? null, null);
  ok(await app.call('POST', '/vans', { plate: plate(), ...base, tankLitres: 20 }), 201);
  ok(await app.call('POST', '/vans', { plate: plate(), ...base, tankLitres: 200 }), 201);
  const none = await app.call('GET', '/vans/nope'); assert.equal(none.status, 404); hasError(none);
});

test('a reading is answered in UTC, and the van shows its latest odometer, its count and its fuel totals', async () => {
  const v = await van();
  const a = ok(await read(v.id, '2026-03-02T08:45:00+01:00', 41200, { litres: 52.5, cost: 81.38 }), 201);
  sameInstant(a.readAt, '2026-03-02T07:45:00Z'); assert.equal(a.odometerKm, 41200); assert.equal(a.driver, 'Jo Silva');
  ok(await read(v.id, '2026-03-09T07:30:00Z', 41950), 201);
  ok(await read(v.id, '2026-03-16T07:30:00Z', 42610, { litres: 60, cost: 92.4 }), 201);
  const got = await getVan(v.id);
  assert.equal(got.odometerKm, 42610); assert.equal(got.readingCount, 3);
  near(got.litresTotal, 112.5, 'litres'); near(got.costTotal, 173.78, 'cost');
});

test('a reading is held to its limits', async () => {
  const v = await van();
  const future = new Date(Date.now() + 2 * 86400000).toISOString();
  const bad = [
    { readAt: '2026-03-02T07:45:00' }, { readAt: future }, { odometerKm: -1 }, { odometerKm: 2000001 }, { odometerKm: 100.5 },
    { litres: 0 }, { litres: -3 }, { cost: -0.01 }, { cost: 1000.01 }, { cost: 10.005 }, { driver: 'J' }, { driver: 'd'.repeat(81) },
  ];
  for (const extra of bad) {
    const r = await read(v.id, '2026-03-02T07:45:00Z', 1000, extra);
    assert.equal(r.status, 400, JSON.stringify(extra)); hasError(r);
  }
  assert.equal((await read('nope', '2026-03-02T07:45:00Z', 1000)).status, 400);
  ok(await read(v.id, '2026-03-02T07:45:00Z', 0, { cost: 0, litres: 0.1 }), 201);
  ok(await read(v.id, '2026-03-03T07:45:00Z', 2000000, { cost: 1000 }), 201);
  assert.equal((await getVan(v.id)).readingCount, 2);
});

test('no more litres than the tank holds, and none for an electric van', async () => {
  const v = await van({ tankLitres: 70 });
  const over = await read(v.id, '2026-04-01T08:00:00Z', 5000, { litres: 70.5 });
  assert.equal(over.status, 409, JSON.stringify(over.body)); hasError(over);
  ok(await read(v.id, '2026-04-01T08:00:00Z', 5000, { litres: 70 }), 201);
  const e = await van({ fuel: 'electric', tankLitres: undefined });
  const fuelled = await read(e.id, '2026-04-01T08:00:00Z', 300, { litres: 5 });
  assert.equal(fuelled.status, 409, JSON.stringify(fuelled.body)); hasError(fuelled);
  ok(await read(e.id, '2026-04-01T08:00:00Z', 300), 201);
});

test('the odometer only goes up: never below an earlier reading, never above a later one', async () => {
  const v = await van();
  ok(await read(v.id, '2026-05-01T08:00:00Z', 10000), 201);
  ok(await read(v.id, '2026-05-10T08:00:00Z', 11000), 201);
  const low = await read(v.id, '2026-05-20T08:00:00Z', 10999);
  assert.equal(low.status, 409, JSON.stringify(low.body)); hasError(low);
  const between = await read(v.id, '2026-05-05T08:00:00Z', 11500);
  assert.equal(between.status, 409, 'higher than the reading after it');
  assert.equal((await read(v.id, '2026-04-20T08:00:00Z', 10001)).status, 409, 'higher than the reading after it');
  ok(await read(v.id, '2026-05-05T08:00:00Z', 10400), 201);
  ok(await read(v.id, '2026-05-20T08:00:00Z', 11000), 201, 'the same as the last is not lower');
  const other = await van();
  ok(await read(other.id, '2026-05-20T08:00:00Z', 500), 201, 'another van has its own odometer');
  assert.equal((await getVan(v.id)).odometerKm, 11000);
});

test('a reading can be corrected or removed, and the odometer rule holds for a correction', async () => {
  const v = await van();
  const a = ok(await read(v.id, '2026-06-01T08:00:00Z', 20000, { litres: 40, cost: 60 }), 201);
  const b = ok(await read(v.id, '2026-06-08T08:00:00Z', 20700), 201);
  ok(await read(v.id, '2026-06-15T08:00:00Z', 21300), 201);
  const bad = await app.call('PATCH', `/readings/${b.id}`, { odometerKm: 21400 });
  assert.equal(bad.status, 409, JSON.stringify(bad.body)); hasError(bad);
  assert.equal((await app.call('PATCH', `/readings/${b.id}`, { readAt: '2026-05-25T08:00:00Z' })).status, 409, 'moved to before a reading it is above');
  assert.equal(ok(await app.call('PATCH', `/readings/${b.id}`, { odometerKm: 20750 }), 200).odometerKm, 20750);
  assert.equal((await app.call('PATCH', `/readings/${a.id}`, { litres: 81 })).status, 409, 'more than the tank');
  near(ok(await app.call('PATCH', `/readings/${a.id}`, { litres: 45, cost: 67.5 }), 200).litres, 45, 'litres');
  near((await getVan(v.id)).litresTotal, 45, 'litres');
  const gone = await app.call('DELETE', `/readings/${a.id}`);
  assert.equal(gone.status, 204); assert.equal(gone.body, undefined);
  const got = await getVan(v.id);
  assert.equal(got.readingCount, 2); near(got.litresTotal, 0, 'litres'); near(got.costTotal, 0, 'cost');
});

test('a van with readings is not removed', async () => {
  const v = await van();
  const r = ok(await read(v.id, '2026-06-01T08:00:00Z', 100), 201);
  const held = await app.call('DELETE', `/vans/${v.id}`);
  assert.equal(held.status, 409, JSON.stringify(held.body)); hasError(held);
  ok(await app.call('DELETE', `/readings/${r.id}`), 204);
  assert.equal((await app.call('DELETE', `/vans/${v.id}`)).status, 204);
  assert.equal((await app.call('GET', `/vans/${v.id}`)).status, 404);
});

test("last year's spreadsheet goes in as CSV, all of it", async () => {
  const a = await van();
  const b = await van({ fuel: 'electric', tankLitres: undefined });
  const csv = [HEADER,
    `${a.plate},2025-01-06T07:00:00Z,30000,55.2,84.1,Jo Silva`,
    `${a.plate},2025-01-13T07:00:00+01:00,30640,,,Rui Lopes`,
    `${b.plate},2025-01-06T07:00:00Z,1200,,,Ana Reis`,
    `${a.plate},2025-01-20T07:00:00Z,31310,60,91.8,Jo Silva`,
  ].join('\n') + '\n';
  const r = await importCsv(csv);
  assert.equal(r.status, 201, JSON.stringify(r.body)); assert.equal(r.body.imported, 4);
  const got = await getVan(a.id);
  assert.equal(got.readingCount, 3); assert.equal(got.odometerKm, 31310);
  near(got.litresTotal, 115.2, 'litres'); near(got.costTotal, 175.9, 'cost');
  const log = ok(await app.call('GET', `/vans/${a.id}/readings`), 200);
  assert.deepEqual(log.map((x) => x.odometerKm), [30000, 30640, 31310]);
  sameInstant(log[1].readAt, '2025-01-13T06:00:00Z');
  assert.equal((await getVan(b.id)).readingCount, 1);
  assert.equal((await app.call('GET', '/vans/nope/readings')).status, 404);
});

test('a CSV with any bad row imports nothing and names the line', async () => {
  const a = await van({ tankLitres: 60 });
  const cases = [
    [`${a.plate},2025-02-03T07:00:00Z,1000,,,Jo Silva`, `NO-SUCH,2025-02-04T07:00:00Z,1100,,,Jo Silva`],
    [`${a.plate},2025-02-03T07:00:00Z,1000,,,Jo Silva`, `${a.plate},2025-02-04T07:00:00Z,900,,,Jo Silva`],
    [`${a.plate},2025-02-03T07:00:00Z,1000,,,Jo Silva`, `${a.plate},2025-02-04T07:00:00Z,1100,75,90,Jo Silva`],
    [`${a.plate},2025-02-03T07:00:00Z,1000,,,Jo Silva`, `${a.plate},not a time,1100,,,Jo Silva`],
  ];
  for (const rows of cases) {
    const r = await importCsv([HEADER, ...rows].join('\n') + '\n');
    assert.equal(r.status, 400, `${rows[1]}: ${JSON.stringify(r.body)}`); hasError(r);
    assert.match(r.body.error, /\b3\b/, `the error names line 3: ${r.body.error}`);
  }
  const got = await getVan(a.id);
  assert.equal(got.readingCount, 0, 'nothing was imported'); assert.equal(got.odometerKm ?? null, null);
});

test('readings are found by van, driver, time and odometer, in time order, a page at a time; vans by fuel', async () => {
  const v = await van();
  const rows = [HEADER];
  for (let i = 0; i < 55; i++) {
    const day = new Date(Date.UTC(2025, 6, 1) + i * 86400000).toISOString().slice(0, 10);
    rows.push(`${v.plate},${day}T07:00:00Z,${50000 + i * 100},,,${i % 5 ? 'Jo Silva' : 'Ana Reis'}`);
  }
  assert.equal((await importCsv(rows.join('\n') + '\n')).status, 201);
  const first = ok(await app.call('GET', `/readings?vanId=${v.id}`), 200);
  assert.equal(first.total, 55); assert.equal(first.items.length, 50, 'fifty to a page when no limit is given');
  const rest = ok(await app.call('GET', `/readings?vanId=${v.id}&limit=50&offset=50`), 200);
  const times = [...first.items, ...rest.items].map((x) => Date.parse(x.readAt));
  assert.deepEqual(times, [...times].sort((a, b) => a - b), 'in time order');
  const ana = ok(await app.call('GET', `/readings?vanId=${v.id}&driver=${encodeURIComponent('Ana Reis')}`), 200);
  assert.equal(ana.total, 11); assert.ok(ana.items.every((x) => x.driver === 'Ana Reis'));
  const july = ok(await app.call('GET', `/readings?vanId=${v.id}&readAt.gte=2025-07-10T00:00:00Z&readAt.lt=2025-07-20T00:00:00Z`), 200);
  assert.equal(july.total, 10);
  const km = ok(await app.call('GET', `/readings?vanId=${v.id}&odometerKm.gte=51000&odometerKm.lte=51500`), 200);
  assert.deepEqual(km.items.map((x) => x.odometerKm), [51000, 51100, 51200, 51300, 51400, 51500]);
});

test('vans are found by fuel', async () => {
  const e = await van({ fuel: 'electric', tankLitres: undefined });
  const d = await van();
  const electric = ok(await app.call('GET', '/vans?fuel=electric'), 200);
  assert.ok(electric.some((x) => x.id === e.id) && electric.every((x) => x.fuel === 'electric'));
  assert.ok(!electric.some((x) => x.id === d.id));
});

test('the tank rule holds when a van is changed', async () => {
  const v = await van();
  const r = await app.call('PATCH', `/vans/${v.id}`, { fuel: 'electric' });
  assert.equal(r.status, 400, `an electric van with a tank: ${JSON.stringify(r.body)}`); hasError(r);
  const e = await van({ fuel: 'electric', tankLitres: undefined });
  assert.equal((await app.call('PATCH', `/vans/${e.id}`, { fuel: 'petrol' })).status, 400, 'a petrol van with no tank');
  const p = ok(await app.call('PATCH', `/vans/${e.id}`, { fuel: 'petrol', tankLitres: 65 }), 200);
  assert.equal(p.fuel, 'petrol'); assert.equal(p.tankLitres, 65);
});

test('imported rows are held to the readings already there and to each other, in any order in the file', async () => {
  const v = await van();
  ok(await read(v.id, '2025-03-10T07:00:00Z', 5000), 201);
  const shuffled = [HEADER,
    `${v.plate},2025-03-20T07:00:00Z,5900,,,Jo Silva`,
    `${v.plate},2025-03-15T07:00:00Z,5400,,,Jo Silva`,
  ].join('\n') + '\n';
  const r = await importCsv(shuffled);
  assert.equal(r.status, 201, JSON.stringify(r.body)); assert.equal(r.body.imported, 2);
  assert.deepEqual(ok(await app.call('GET', `/vans/${v.id}/readings`), 200).map((x) => x.odometerKm), [5000, 5400, 5900]);
  const below = [HEADER,
    `${v.plate},2025-03-25T07:00:00Z,6000,,,Jo Silva`,
    `${v.plate},2025-03-12T07:00:00Z,5500,,,Jo Silva`,
  ].join('\n') + '\n';
  const bad = await importCsv(below);
  assert.equal(bad.status, 400, `5500 on the 12th is above the 5400 of the 15th: ${JSON.stringify(bad.body)}`); hasError(bad);
  assert.match(bad.body.error, /\b3\b/, `the error names line 3: ${bad.body.error}`);
  assert.equal((await getVan(v.id)).readingCount, 3, 'nothing was imported');
});
