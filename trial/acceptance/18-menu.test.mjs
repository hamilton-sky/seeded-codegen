// Written from targets/menu/requests.md only. Each test is one fact about the kitchen's costing rules, so the file
// also serves as the menu app's behaviour rubric (plans/final-trial-requests.md). Amounts are chosen so that no
// rounding lands exactly on a half cent.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startApp, APP_DIR } from './harness.mjs';
let app; before(async () => { app = await startApp(APP_DIR, '/ingredients'); }); after(() => app?.stop());

let n = 0;
const stamp = Date.now();
const hasError = (r) => assert.ok(typeof r.body?.error === 'string' && r.body.error.length > 0, `expected {"error": <message>}, got ${JSON.stringify(r.body)}`);
const ok = (r, status) => { assert.equal(r.status, status, JSON.stringify(r.body)); return r.body; };
const near = (got, want, what) => assert.ok(typeof got === 'number' && Math.abs(got - want) < 1e-9, `${what}: expected ${want}, got ${got}`);

const ingredient = async (costPerUnit, unit = 'kg', name) => ok(await app.call('POST', '/ingredients', { name: name ?? `Ingredient ${stamp}-${++n}`, unit, costPerUnit }), 201);
const dish = async (price = 10, extra = {}) => ok(await app.call('POST', '/dishes', { name: `Dish ${stamp}-${++n}`, section: 'main', price, ...extra }), 201);
const line = (dishId, ingredientId, quantity) => app.call('POST', '/dish-lines', { dishId, ingredientId, quantity });
const get = async (id) => ok(await app.call('GET', `/dishes/${id}`), 200);
const move = (id, step) => app.call('POST', `/dishes/${id}/${step}`);
/** A dish priced 10 with one line costing 2: margin 80. */
const healthy = async () => {
  const d = await dish(10);
  ok(await line(d.id, (await ingredient(2, 'each')).id, 1), 201);
  return d;
};

test('an ingredient has a name no other has, a unit, and a price per unit in whole cents up to 1000', async () => {
  const i = ok(await app.call('POST', '/ingredients', { name: `Olive oil ${stamp}`, unit: 'l', costPerUnit: 8.9 }), 201);
  assert.equal(i.unit, 'l'); assert.equal(i.costPerUnit, 8.9);
  const dup = await app.call('POST', '/ingredients', { name: `Olive oil ${stamp}`, unit: 'kg', costPerUnit: 1 });
  assert.equal(dup.status, 409, JSON.stringify(dup.body)); hasError(dup);
  for (const bad of [{ unit: 'gram' }, { costPerUnit: 0 }, { costPerUnit: -1 }, { costPerUnit: 1000.01 }, { costPerUnit: 2.345 }]) {
    const r = await app.call('POST', '/ingredients', { name: `Bad ${stamp}-${++n}`, unit: 'kg', costPerUnit: 1, ...bad });
    assert.equal(r.status, 400, JSON.stringify(bad)); hasError(r);
  }
  ok(await app.call('POST', '/ingredients', { name: `Saffron ${stamp}`, unit: 'kg', costPerUnit: 1000 }), 201);
  const none = await app.call('GET', '/ingredients/nope'); assert.equal(none.status, 404); hasError(none);
});

test('a new dish is a draft with an empty recipe: it costs nothing and keeps all its price', async () => {
  const d = ok(await app.call('POST', '/dishes', { name: `Bacalhau ${stamp}`, section: 'main', price: 18.5, status: 'on-menu', cost: 1, margin: 99 }), 201);
  assert.equal(d.status, 'draft'); assert.equal(d.cost, 0); assert.equal(d.lineCount, 0);
  near(d.margin, 100, 'margin'); assert.equal(d.lowMargin, false); assert.equal(d.price, 18.5);
  const dup = await app.call('POST', '/dishes', { name: `Bacalhau ${stamp}`, section: 'starter', price: 5 });
  assert.equal(dup.status, 409, JSON.stringify(dup.body)); hasError(dup);
  for (const bad of [{ section: 'brunch' }, { price: 0 }, { price: 500.01 }, { price: 9.999 }]) {
    const r = await app.call('POST', '/dishes', { name: `Bad dish ${stamp}-${++n}`, section: 'main', price: 10, ...bad });
    assert.equal(r.status, 400, JSON.stringify(bad)); hasError(r);
  }
  ok(await app.call('POST', '/dishes', { name: `Tasting menu ${stamp}`, section: 'main', price: 500 }), 201);
});

test('each line costs its amount times the ingredient price, to the cent, and the dish adds its lines up', async () => {
  const cod = await ingredient(12.4, 'kg');
  const cream = await ingredient(4.5, 'l');
  const d = await dish(9);
  const a = ok(await line(d.id, cod.id, 0.125), 201);
  near(a.lineCost, 1.55, '0.125 kg at 12.40');
  const b = ok(await line(d.id, cream.id, 0.333), 201);
  near(b.lineCost, 1.5, '0.333 l at 4.50 is 1.4985, rounded to the cent');
  const got = await get(d.id);
  near(got.cost, 3.05, 'cost'); assert.equal(got.lineCount, 2);
  near(got.margin, 66.11, 'margin: 5.95 kept of 9.00'); assert.equal(got.lowMargin, false);
  const listed = ok(await app.call('GET', `/dishes/${d.id}/dish-lines`), 200);
  assert.equal(listed.length, 2);
  assert.equal((await app.call('GET', '/dishes/nope/dish-lines')).status, 404);
});

test('an amount is more than zero, at most 100, with up to three decimals, of an ingredient and a dish that exist', async () => {
  const d = await dish();
  const ing = [];
  for (let i = 0; i < 2; i++) ing.push(await ingredient(1));
  for (const quantity of [0, -1, 100.001, 0.0005]) {
    const r = await line(d.id, ing[0].id, quantity); assert.equal(r.status, 400, String(quantity)); hasError(r);
  }
  assert.equal((await line('nope', ing[0].id, 1)).status, 400);
  assert.equal((await line(d.id, 'nope', 1)).status, 400);
  near(ok(await line(d.id, ing[0].id, 100), 201).quantity, 100, 'quantity');
  near(ok(await line(d.id, ing[1].id, 0.001), 201).quantity, 0.001, 'quantity');
});

test('an ingredient is in a recipe once at most', async () => {
  const d = await dish();
  const salt = await ingredient(0.8);
  ok(await line(d.id, salt.id, 0.01), 201);
  const again = await line(d.id, salt.id, 0.02);
  assert.equal(again.status, 409, JSON.stringify(again.body)); hasError(again);
  ok(await line((await dish()).id, salt.id, 0.02), 201);
  assert.equal((await get(d.id)).lineCount, 1);
});

test('a margin below 65% is flagged; exactly 65% is not', async () => {
  const d = await dish(10);
  const l = ok(await line(d.id, (await ingredient(3.6, 'each')).id, 1), 201);
  let got = await get(d.id);
  near(got.margin, 64, 'margin'); assert.equal(got.lowMargin, true);
  ok(await app.call('PATCH', `/dish-lines/${l.id}`, { quantity: 0.875 }), 200);
  got = await get(d.id);
  near(got.cost, 3.15, 'cost'); near(got.margin, 68.5, 'margin'); assert.equal(got.lowMargin, false);
  const e = await dish(10);
  ok(await line(e.id, (await ingredient(3.5, 'each')).id, 1), 201);
  got = await get(e.id);
  near(got.margin, 65, 'margin'); assert.equal(got.lowMargin, false);
  const loss = await dish(2);
  ok(await line(loss.id, (await ingredient(3, 'each')).id, 1), 201);
  near((await get(loss.id)).margin, -50, 'a dish that costs more than its price');
});

test("a new ingredient price shows at once in every dish that uses it", async () => {
  const butter = await ingredient(9.6, 'kg');
  const a = await dish(12);
  const b = await dish(6);
  const la = ok(await line(a.id, butter.id, 0.05), 201);
  ok(await line(b.id, butter.id, 0.1), 201);
  near((await get(a.id)).cost, 0.48, 'before'); near((await get(b.id)).cost, 0.96, 'before');
  ok(await app.call('PATCH', `/ingredients/${butter.id}`, { costPerUnit: 14.2 }), 200);
  const ga = await get(a.id); const gb = await get(b.id);
  near(ga.cost, 0.71, '0.05 kg at 14.20'); near(gb.cost, 1.42, '0.1 kg at 14.20');
  near(ga.margin, 94.08, 'a: 11.29 of 12'); near(gb.margin, 76.33, 'b: 4.58 of 6');
  near(ok(await app.call('GET', `/dish-lines/${la.id}`), 200).lineCost, 0.71, 'the line shows it too');
});

test('changing the price or the recipe moves the cost and margin; removing a line takes it out', async () => {
  const d = await dish(8);
  const l1 = ok(await line(d.id, (await ingredient(2, 'each')).id, 1), 201);
  ok(await line(d.id, (await ingredient(1, 'each')).id, 1), 201);
  near((await get(d.id)).margin, 62.5, 'margin');
  const repriced = ok(await app.call('PATCH', `/dishes/${d.id}`, { price: 9 }), 200);
  near(repriced.margin, 66.67, '6 kept of 9');
  ok(await app.call('DELETE', `/dish-lines/${l1.id}`), 204);
  const got = await get(d.id);
  near(got.cost, 1, 'cost'); assert.equal(got.lineCount, 1); near(got.margin, 88.89, '8 kept of 9');
});

test('a dish goes on the menu only with a recipe and a margin at or above the floor', async () => {
  const empty = await dish();
  const r = await move(empty.id, 'publish');
  assert.equal(r.status, 409, JSON.stringify(r.body)); hasError(r);
  const thin = await dish(10);
  ok(await line(thin.id, (await ingredient(4, 'each')).id, 1), 201);
  const low = await move(thin.id, 'publish');
  assert.equal(low.status, 409, JSON.stringify(low.body)); hasError(low);
  assert.equal((await get(thin.id)).status, 'draft');
  const d = await healthy();
  assert.equal(ok(await move(d.id, 'publish'), 200).status, 'on-menu');
  assert.equal((await move(d.id, 'publish')).status, 409);
});

test("a dish on the menu keeps its recipe until it is taken back to draft", async () => {
  const d = await healthy();
  const [l] = ok(await app.call('GET', `/dishes/${d.id}/dish-lines`), 200);
  ok(await move(d.id, 'publish'), 200);
  const add = await line(d.id, (await ingredient(1)).id, 1);
  assert.equal(add.status, 409, JSON.stringify(add.body)); hasError(add);
  assert.equal((await app.call('PATCH', `/dish-lines/${l.id}`, { quantity: 2 })).status, 409);
  assert.equal((await app.call('DELETE', `/dish-lines/${l.id}`)).status, 409);
  assert.equal((await get(d.id)).lineCount, 1);
  assert.equal(ok(await move(d.id, 'rework'), 200).status, 'draft');
  ok(await app.call('PATCH', `/dish-lines/${l.id}`, { quantity: 2 }), 200);
  near((await get(d.id)).cost, 4, 'cost');
});

test('a dish on the menu can be retired, and a retired dish brought back as a draft', async () => {
  const draft = await healthy();
  assert.equal((await move(draft.id, 'retire')).status, 409, 'only a dish on the menu is retired');
  ok(await move(draft.id, 'publish'), 200);
  assert.equal(ok(await move(draft.id, 'retire'), 200).status, 'retired');
  assert.equal((await move(draft.id, 'retire')).status, 409);
  assert.equal(ok(await move(draft.id, 'rework'), 200).status, 'draft');
  assert.equal((await move(draft.id, 'rework')).status, 409, 'already a draft');
});

test("a price cut on a dish on the menu is allowed, and flags it when the margin drops below the floor", async () => {
  const d = await healthy();
  ok(await move(d.id, 'publish'), 200);
  const cut = ok(await app.call('PATCH', `/dishes/${d.id}`, { price: 5 }), 200);
  near(cut.margin, 60, '3 kept of 5'); assert.equal(cut.lowMargin, true); assert.equal(cut.status, 'on-menu');
});

test('a dish on the menu is not deleted; deleting another takes its recipe with it', async () => {
  const d = await healthy();
  ok(await move(d.id, 'publish'), 200);
  const held = await app.call('DELETE', `/dishes/${d.id}`);
  assert.equal(held.status, 409, JSON.stringify(held.body)); hasError(held);
  const e = await healthy();
  const [l] = ok(await app.call('GET', `/dishes/${e.id}/dish-lines`), 200);
  const gone = await app.call('DELETE', `/dishes/${e.id}`);
  assert.equal(gone.status, 204); assert.equal(gone.body, undefined);
  assert.equal((await app.call('GET', `/dishes/${e.id}`)).status, 404);
  assert.equal((await app.call('GET', `/dish-lines/${l.id}`)).status, 404);
});

test('an ingredient used in a dish is not removed', async () => {
  const used = await ingredient(3);
  const d = await dish();
  const l = ok(await line(d.id, used.id, 1), 201);
  const held = await app.call('DELETE', `/ingredients/${used.id}`);
  assert.equal(held.status, 409, JSON.stringify(held.body)); hasError(held);
  ok(await app.call('DELETE', `/dish-lines/${l.id}`), 204);
  assert.equal((await app.call('DELETE', `/ingredients/${used.id}`)).status, 204);
});

test('dishes are found by section, status, price, margin and below-floor, and searched by a word in the name', async () => {
  const word = `Qz${stamp % 100000}`;
  const made = [];
  for (const [section, price, costs] of [['starter', 6, 1], ['starter', 8, 3.2], ['main', 15, 6], ['main', 22, 5], ['dessert', 7, 3]]) {
    const d = await dish(price, { section, name: `${word} ${section} ${price}` });
    ok(await line(d.id, (await ingredient(costs, 'each')).id, 1), 201);
    made.push(d);
  }
  const ids = (r) => r.map((x) => x.id).sort();
  const mine = (r) => r.filter((x) => x.name.startsWith(word));
  assert.equal(mine(ok(await app.call('GET', `/dishes?q=${word.toLowerCase()}`), 200)).length, 5);
  assert.deepEqual(ids(mine(ok(await app.call('GET', `/dishes?q=${word}&section=starter`), 200))), ids(made.slice(0, 2)));
  const low = mine(ok(await app.call('GET', `/dishes?q=${word}&lowMargin=true`), 200));
  assert.deepEqual(ids(low), ids([made[1], made[2], made[4]]), 'margins 60, 60 and 57.14');
  const band = mine(ok(await app.call('GET', `/dishes?q=${word}&margin.gte=60&margin.lt=80`), 200));
  assert.deepEqual(ids(band), ids([made[1], made[2], made[3]]), 'margins 60, 60 and 77.27');
  const pricey = mine(ok(await app.call('GET', `/dishes?q=${word}&price.gte=8&price.lte=15`), 200));
  assert.deepEqual(ids(pricey), ids([made[1], made[2]]));
  ok(await move(made[0].id, 'publish'), 200);
  assert.deepEqual(ids(mine(ok(await app.call('GET', `/dishes?q=${word}&status=on-menu`), 200))), [made[0].id]);
});

test('ingredients are found by unit and a word in the name, and lines by ingredient', async () => {
  const word = `Wx${stamp % 100000}`;
  const kg = await ingredient(5, 'kg', `${word} flour`);
  const l = await ingredient(2, 'l', `${word} milk`);
  const byWord = ok(await app.call('GET', `/ingredients?q=${word.toUpperCase()}`), 200);
  assert.deepEqual(byWord.map((x) => x.id).sort(), [kg.id, l.id].sort());
  const litres = ok(await app.call('GET', `/ingredients?q=${word}&unit=l`), 200);
  assert.deepEqual(litres.map((x) => x.id), [l.id]);
  const d = await dish();
  const ln = ok(await line(d.id, kg.id, 0.2), 201);
  assert.deepEqual(ok(await app.call('GET', `/dish-lines?ingredientId=${kg.id}`), 200).map((x) => x.id), [ln.id]);
});
