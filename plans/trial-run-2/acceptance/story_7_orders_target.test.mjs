// Story 7: Orders target.
//
// The rules the reference app is held to are spec.md § Interfaces, "The three targets' requests": the common rules and
// the orders rules. The reference app is built as accept-backend builds it.
import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import {
  ACCEPT_BACKEND, ACCEPT_UI, MIN, REPO, STEPPER_MJS, dist, exclusive, existsSync, join, lines, node, readJson,
  referenceApp, tail,
} from './helpers.mjs';
import { assertRequestsName, assertStatusesNamed, assertTargetFiles } from './targets.mjs';

const T = 'orders';

// - [ ] `targets/orders/` is wired like booking (Interfaces): `trial/acceptance/07-orders.test.mjs` and
//       `workflows/orders_stock.json`.
describe('targets/orders/ is wired like booking', () => {
  test('target.json, requests.md, spec.json, custom files and workflows/orders_stock.json', () => {
    assertTargetFiles(T, { acceptance: 'trial/acceptance/07-orders.test.mjs', workflow: 'orders_stock' });
  });

  test('spec.json is a valid house spec with the place and cancel actions on orders, and order lines as a resource', () => {
    assert.ok(existsSync(join(REPO, 'targets', T, 'spec.json')), `targets/${T}/spec.json should exist`);
    const spec = readJson(join(REPO, 'targets', T, 'spec.json'));
    assert.deepEqual(dist('http/spec.js').validateHouseSpec(spec), []);
    const orders = spec.resources.find((r) => r.path === 'orders');
    assert.ok(orders, 'the spec should have an orders resource');
    for (const a of ['place', 'cancel']) assert.ok((orders.actions ?? []).some((x) => x.name === a), `orders should have the ${a} action`);
    assert.ok(spec.resources.some((r) => r.path === 'products'), 'the spec should have a products resource');
    assert.ok(spec.resources.some((r) => r.path === 'order-lines'), 'order lines should be their own resource at /order-lines');
  });

  test('requests.md states the rules, every name in backticks', () => {
    assertRequestsName(T, ['/products', '/orders', '/order-lines', 'name', 'price', 'stock', 'customer', 'status', 'total',
      'draft', 'placed', 'cancelled', 'orderId', 'productId', 'quantity', 'place', 'cancel', 'PATCH', 'id', 'error']);
    assertStatusesNamed(T, [201, 200, 204, 400, 404, 409]);
  });
});

describe('the reference orders app keeps the orders rules', () => {
  const ref = referenceApp(T, '/products');
  before(async () => { await ref.start(); }, { timeout: 20 * MIN });
  after(() => ref.stop());
  let n = 0;
  const isError = (r) => assert.ok(r.body && typeof r.body.error === 'string' && r.body.error.length > 0, `an error answers {"error": <message>}, got ${r.text}`);
  const product = async (price, stock) => {
    const r = await ref.call('POST', '/products', { name: `Product ${++n}`, price, ...(stock === undefined ? {} : { stock }) });
    assert.equal(r.status, 201, r.text);
    return r.body;
  };
  const order = async () => {
    const r = await ref.call('POST', '/orders', { customer: `Customer ${++n}` });
    assert.equal(r.status, 201, r.text);
    return r.body;
  };
  const line = (orderId, productId, quantity) => ref.call('POST', '/order-lines', { orderId, productId, quantity });
  const stockOf = async (id) => (await ref.call('GET', `/products/${id}`)).body.stock;

  test('a product has a required name, a required whole price of 0 or more, and a stock of 0 or more that starts at 0', async () => {
    ref.need();
    const p = await ref.call('POST', '/products', { name: 'Bolt', price: 250 });
    assert.equal(p.status, 201);
    assert.equal(p.body.stock, 0);
    assert.equal(p.body.price, 250);
    assert.ok(p.body.id !== undefined && p.body.id !== null, 'the server picks the id');
    assert.equal((await ref.call('POST', '/products', { name: 'Free', price: 0, stock: 3 })).status, 201);
    for (const [what, body] of [
      ['no name', { price: 1 }], ['no price', { name: 'x' }], ['a price that is not whole', { name: 'x', price: 1.5 }],
      ['a negative price', { name: 'x', price: -1 }], ['a negative stock', { name: 'x', price: 1, stock: -1 }],
      ['a stock that is not whole', { name: 'x', price: 1, stock: 2.5 }],
    ]) {
      const r = await ref.call('POST', '/products', body);
      assert.equal(r.status, 400, `${what} should be 400`);
      isError(r);
    }
  });

  test('products: list, look up, PATCH name, price or stock, and delete (204, no body)', async () => {
    ref.need();
    const p = await product(100, 2);
    assert.ok((await ref.call('GET', '/products')).body.some((x) => x.id === p.id));
    assert.equal((await ref.call('GET', `/products/${p.id}`)).status, 200);
    const patched = await ref.call('PATCH', `/products/${p.id}`, { name: 'Renamed', price: 120, stock: 9 });
    assert.equal(patched.status, 200);
    assert.deepEqual([patched.body.name, patched.body.price, patched.body.stock], ['Renamed', 120, 9]);
    const del = await ref.call('DELETE', `/products/${p.id}`);
    assert.equal(del.status, 204);
    assert.equal(del.text, '');
    assert.equal((await ref.call('GET', `/products/${p.id}`)).status, 404);
  });

  test('a product on any order line cannot be deleted (409)', async () => {
    ref.need();
    const p = await product(100, 5);
    const o = await order();
    assert.equal((await line(o.id, p.id, 1)).status, 201);
    const del = await ref.call('DELETE', `/products/${p.id}`);
    assert.equal(del.status, 409);
    isError(del);
  });

  test('an order needs a customer and starts draft with total 0, whatever the body says', async () => {
    ref.need();
    const r = await ref.call('POST', '/orders', { customer: 'Ada', status: 'placed', total: 999 });
    assert.equal(r.status, 201);
    assert.equal(r.body.status, 'draft');
    assert.equal(r.body.total, 0);
    assert.equal(r.body.customer, 'Ada');
    const bad = await ref.call('POST', '/orders', {});
    assert.equal(bad.status, 400);
    isError(bad);
    assert.ok((await ref.call('GET', '/orders')).body.some((x) => x.id === r.body.id));
    assert.equal((await ref.call('GET', `/orders/${r.body.id}`)).status, 200);
    assert.equal((await ref.call('GET', '/orders/no-such-order')).status, 404);
  });

  test('an order line needs an existing order and product (else 400) and a whole quantity of 1 or more (else 400)', async () => {
    ref.need();
    const p = await product(100, 5);
    const o = await order();
    for (const [what, r] of [
      ['an unknown order', await line('no-such-order', p.id, 1)], ['an unknown product', await line(o.id, 'no-such-product', 1)],
      ['quantity 0', await line(o.id, p.id, 0)], ['a quantity that is not whole', await line(o.id, p.id, 1.5)],
      ['no quantity', await ref.call('POST', '/order-lines', { orderId: o.id, productId: p.id })],
    ]) {
      assert.equal(r.status, 400, `${what} should be 400, got ${r.status} ${r.text}`);
      isError(r);
    }
    const ok = await line(o.id, p.id, 2);
    assert.equal(ok.status, 201);
    assert.equal(ok.body.quantity, 2);
  });

  test('lines are listed under their order (404 for an unknown order), looked up, and deleted while draft', async () => {
    ref.need();
    const p = await product(100, 5);
    const o = await order();
    const l = (await line(o.id, p.id, 1)).body;
    const list = await ref.call('GET', `/orders/${o.id}/order-lines`);
    assert.equal(list.status, 200);
    assert.deepEqual(list.body.map((x) => x.id), [l.id]);
    assert.equal((await ref.call('GET', '/orders/no-such-order/order-lines')).status, 404);
    assert.equal((await ref.call('GET', `/order-lines/${l.id}`)).status, 200);
    const del = await ref.call('DELETE', `/order-lines/${l.id}`);
    assert.equal(del.status, 204);
    assert.deepEqual((await ref.call('GET', `/orders/${o.id}/order-lines`)).body, []);
  });

  test('placing a draft order with no line is 409', async () => {
    ref.need();
    const o = await order();
    const r = await ref.call('POST', `/orders/${o.id}/place`);
    assert.equal(r.status, 409);
    isError(r);
    assert.equal((await ref.call('GET', `/orders/${o.id}`)).body.status, 'draft');
  });

  test('placing takes each product\'s stock, totals quantity × price, and makes the order placed', async () => {
    ref.need();
    const a = await product(250, 10);
    const b = await product(100, 3);
    const o = await order();
    assert.equal((await line(o.id, a.id, 2)).status, 201);
    assert.equal((await line(o.id, b.id, 3)).status, 201);
    assert.equal((await line(o.id, a.id, 1)).status, 201);
    const r = await ref.call('POST', `/orders/${o.id}/place`);
    assert.equal(r.status, 200, r.text);
    assert.equal(r.body.status, 'placed');
    assert.equal(r.body.total, 3 * 250 + 3 * 100);
    assert.equal(await stockOf(a.id), 7);
    assert.equal(await stockOf(b.id), 0);
  });

  test('the total uses the price at the moment of placing', async () => {
    ref.need();
    const a = await product(100, 5);
    const o = await order();
    assert.equal((await line(o.id, a.id, 2)).status, 201);
    assert.equal((await ref.call('PATCH', `/products/${a.id}`, { price: 300 })).status, 200);
    const r = await ref.call('POST', `/orders/${o.id}/place`);
    assert.equal(r.status, 200);
    assert.equal(r.body.total, 600);
  });

  test('a product short of the order\'s total quantity of it: 409 and nothing changes', async () => {
    ref.need();
    const a = await product(100, 5);
    const b = await product(100, 3);
    const o = await order();
    assert.equal((await line(o.id, a.id, 1)).status, 201);
    assert.equal((await line(o.id, b.id, 2)).status, 201);
    assert.equal((await line(o.id, b.id, 2)).status, 201);
    const r = await ref.call('POST', `/orders/${o.id}/place`);
    assert.equal(r.status, 409, 'b has 3 in stock and the order wants 4 of it');
    isError(r);
    assert.equal(await stockOf(a.id), 5);
    assert.equal(await stockOf(b.id), 3);
    const now = (await ref.call('GET', `/orders/${o.id}`)).body;
    assert.equal(now.status, 'draft');
    assert.equal(now.total, 0);
  });

  test('a placed order takes no new line, keeps its lines, and cannot be placed again (409)', async () => {
    ref.need();
    const a = await product(100, 5);
    const o = await order();
    const l = (await line(o.id, a.id, 1)).body;
    assert.equal((await ref.call('POST', `/orders/${o.id}/place`)).status, 200);
    assert.equal((await line(o.id, a.id, 1)).status, 409);
    assert.equal((await ref.call('DELETE', `/order-lines/${l.id}`)).status, 409);
    assert.equal((await ref.call('POST', `/orders/${o.id}/place`)).status, 409);
    assert.equal(await stockOf(a.id), 4);
  });

  test('cancel: a placed order gives its stock back, a draft one is cancelled, a cancelled one is 409', async () => {
    ref.need();
    const a = await product(100, 5);
    const placed = await order();
    assert.equal((await line(placed.id, a.id, 3)).status, 201);
    assert.equal((await ref.call('POST', `/orders/${placed.id}/place`)).status, 200);
    assert.equal(await stockOf(a.id), 2);
    const c = await ref.call('POST', `/orders/${placed.id}/cancel`);
    assert.equal(c.status, 200);
    assert.equal(c.body.status, 'cancelled');
    assert.equal(await stockOf(a.id), 5, 'a cancelled placed order gives its stock back');
    const draft = await order();
    const d = await ref.call('POST', `/orders/${draft.id}/cancel`);
    assert.equal(d.status, 200);
    assert.equal(d.body.status, 'cancelled');
    const again = await ref.call('POST', `/orders/${draft.id}/cancel`);
    assert.equal(again.status, 409);
    isError(again);
    assert.equal(await stockOf(a.id), 5);
    assert.equal((await ref.call('POST', '/orders/no-such-order/cancel')).status, 404);
  });
});

// - [ ] `node trial/accept-backend.mjs orders` prints `orders: <N> passed, 0 failed`, and `node trial/accept-ui.mjs
//       orders` passes `orders_stock`.
test('node trial/accept-backend.mjs orders passes', { timeout: 120 * MIN }, async () => {
  assert.ok(existsSync(join(REPO, 'trial', 'acceptance', '07-orders.test.mjs')), 'trial/acceptance/07-orders.test.mjs should exist');
  const r = await exclusive(() => node(ACCEPT_BACKEND, [T], { timeoutMs: 60 * MIN }));
  assert.equal(r.status, 0, tail(r));
  const m = lines(r.stdout).map((l) => /^orders: (\d+) passed, 0 failed$/.exec(l)).find(Boolean);
  assert.ok(m && Number(m[1]) > 0, `expected "orders: <N> passed, 0 failed" in:\n${r.stdout}`);
});

test('node trial/accept-ui.mjs orders passes orders_stock, which trial/stepper.mjs validate reports valid', { timeout: 120 * MIN }, async () => {
  const wf = join(REPO, 'targets', T, 'workflows', 'orders_stock.json');
  assert.ok(existsSync(wf), 'targets/orders/workflows/orders_stock.json should exist');
  const v = await node(STEPPER_MJS, ['validate', '--spec', join(REPO, 'targets', T, 'spec.json'), '--name', T, wf], { timeoutMs: 10 * MIN });
  assert.equal(v.status, 0, tail(v));
  assert.ok(lines(v.stdout).includes('orders_stock: valid'), v.stdout);
  const r = await exclusive(() => node(ACCEPT_UI, [T], { timeoutMs: 90 * MIN }));
  assert.equal(r.status, 0, tail(r));
  assert.ok(lines(r.stdout).some((l) => /^orders: \d+ workflows passed, 0 failed, \d+ screenshots$/.test(l)), r.stdout);
  assert.match(r.stdout, /^\s*orders_stock: passed$/m, 'orders_stock should pass');
});
