import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startApp, APP_DIR } from './harness.mjs';
let app; before(async () => { app = await startApp(APP_DIR, '/products'); }); after(() => app?.stop());
let n = 0;
const product = async (price, stock) => {
  const r = await app.call('POST', '/products', stock === undefined ? { name: `Product ${++n}`, price } : { name: `Product ${++n}`, price, stock });
  assert.equal(r.status, 201, JSON.stringify(r.body)); return r.body;
};
const order = async () => { const r = await app.call('POST', '/orders', { customer: `Customer ${++n}` }); assert.equal(r.status, 201, JSON.stringify(r.body)); return r.body; };
const line = (orderId, productId, quantity) => app.call('POST', '/order-lines', { orderId, productId, quantity });
const place = (id) => app.call('POST', `/orders/${id}/place`);
const cancel = (id) => app.call('POST', `/orders/${id}/cancel`);
const stockOf = async (id) => (await app.call('GET', `/products/${id}`)).body.stock;
const hasError = (r) => assert.ok(typeof r.body?.error === 'string' && r.body.error.length > 0, `expected {"error": <message>}, got ${JSON.stringify(r.body)}`);

test('product: a required name, a required whole price of 0 or more, a whole stock of 0 or more that defaults to 0; PATCH any of them', async () => {
  const r = await app.call('POST', '/products', { name: 'Bolt', price: 250 });
  assert.equal(r.status, 201); assert.equal(r.body.name, 'Bolt'); assert.equal(r.body.price, 250); assert.equal(r.body.stock, 0);
  assert.ok(r.body.id !== undefined && r.body.id !== null);
  const free = await app.call('POST', '/products', { name: 'Sticker', price: 0, stock: 3 });
  assert.equal(free.status, 201); assert.equal(free.body.price, 0); assert.equal(free.body.stock, 3);
  for (const res of [
    await app.call('POST', '/products', { price: 1 }),
    await app.call('POST', '/products', { name: 'No price' }),
    await app.call('POST', '/products', { name: 'Half', price: 1.5 }),
    await app.call('POST', '/products', { name: 'Negative', price: -1 }),
    await app.call('POST', '/products', { name: 'Text', price: '100' }),
    await app.call('POST', '/products', { name: 'Short', price: 1, stock: -1 }),
    await app.call('POST', '/products', { name: 'Part', price: 1, stock: 2.5 }),
  ]) { assert.equal(res.status, 400, JSON.stringify(res.body)); hasError(res); }
  assert.ok((await app.call('GET', '/products')).body.some(x => x.id === r.body.id));
  const one = await app.call('GET', `/products/${r.body.id}`); assert.equal(one.status, 200); assert.equal(one.body.name, 'Bolt');
  const p = await app.call('PATCH', `/products/${r.body.id}`, { name: 'Big bolt', price: 300, stock: 9 });
  assert.equal(p.status, 200); assert.equal(p.body.name, 'Big bolt'); assert.equal(p.body.price, 300); assert.equal(p.body.stock, 9);
  const s = await app.call('PATCH', `/products/${r.body.id}`, { stock: 4 });
  assert.equal(s.status, 200); assert.equal(s.body.stock, 4); assert.equal(s.body.price, 300);
  const bad = await app.call('PATCH', `/products/${r.body.id}`, { stock: -2 }); assert.equal(bad.status, 400); hasError(bad);
  assert.equal(await stockOf(r.body.id), 4);
  assert.equal((await app.call('PATCH', '/products/nope', { stock: 1 })).status, 404);
});

test('order: a required customer; it starts draft with total 0, whatever status and total the body sends', async () => {
  const r = await app.call('POST', '/orders', { customer: 'Ada', status: 'placed', total: 999 });
  assert.equal(r.status, 201); assert.equal(r.body.customer, 'Ada'); assert.equal(r.body.status, 'draft'); assert.equal(r.body.total, 0);
  assert.ok(r.body.id !== undefined && r.body.id !== null);
  const plain = await app.call('POST', '/orders', { customer: 'Bo' });
  assert.equal(plain.status, 201); assert.equal(plain.body.status, 'draft'); assert.equal(plain.body.total, 0);
  const bad = await app.call('POST', '/orders', {}); assert.equal(bad.status, 400); hasError(bad);
  assert.ok((await app.call('GET', '/orders')).body.some(x => x.id === r.body.id));
  const one = await app.call('GET', `/orders/${r.body.id}`);
  assert.equal(one.status, 200); assert.equal(one.body.status, 'draft'); assert.equal(one.body.total, 0);
  assert.equal((await app.call('GET', '/orders/nope')).status, 404);
});

test('order line: an existing order and product, a whole quantity of 1 or more; only while the order is draft', async () => {
  const p = await product(100, 5); const o = await order();
  for (const res of [
    await line('nope', p.id, 1),
    await line(o.id, 'nope', 1),
    await line(o.id, p.id, 0),
    await line(o.id, p.id, -1),
    await line(o.id, p.id, 1.5),
    await app.call('POST', '/order-lines', { orderId: o.id, productId: p.id }),
    await app.call('POST', '/order-lines', { productId: p.id, quantity: 1 }),
    await app.call('POST', '/order-lines', { orderId: o.id, quantity: 1 }),
  ]) { assert.equal(res.status, 400, JSON.stringify(res.body)); hasError(res); }
  const l = await line(o.id, p.id, 2);
  assert.equal(l.status, 201); assert.equal(l.body.orderId, o.id); assert.equal(l.body.productId, p.id); assert.equal(l.body.quantity, 2);
  assert.ok(l.body.id !== undefined && l.body.id !== null);
  assert.equal((await line(o.id, p.id, 1)).status, 201, 'the same product may be on two lines');
  assert.equal((await place(o.id)).status, 200);
  const late = await line(o.id, p.id, 1); assert.equal(late.status, 409); hasError(late);
  const gone = await app.call('DELETE', `/order-lines/${l.body.id}`); assert.equal(gone.status, 409); hasError(gone);
  assert.equal((await app.call('GET', `/order-lines/${l.body.id}`)).status, 200);
  const c = await order(); assert.equal((await line(c.id, p.id, 1)).status, 201);
  assert.equal((await cancel(c.id)).status, 200);
  const onCancelled = await line(c.id, p.id, 1); assert.equal(onCancelled.status, 409); hasError(onCancelled);
  assert.equal((await app.call('GET', `/orders/${c.id}/order-lines`)).body.length, 1);
  assert.equal((await app.call('GET', `/orders/${o.id}/order-lines`)).body.length, 2);
});

test('the lines of an order, a line looked up, and 404s', async () => {
  const p = await product(100, 5); const o = await order(); const other = await order();
  const l = (await line(o.id, p.id, 3)).body;
  await line(other.id, p.id, 1);
  const mine = await app.call('GET', `/orders/${o.id}/order-lines`);
  assert.equal(mine.status, 200); assert.equal(mine.body.length, 1); assert.equal(mine.body[0].id, l.id);
  assert.ok(mine.body.every(x => x.orderId === o.id));
  const one = await app.call('GET', `/order-lines/${l.id}`);
  assert.equal(one.status, 200); assert.equal(one.body.quantity, 3); assert.equal(one.body.productId, p.id);
  const none = await app.call('GET', '/orders/nope/order-lines'); assert.equal(none.status, 404); hasError(none);
  assert.equal((await app.call('GET', '/order-lines/nope')).status, 404);
  assert.equal((await app.call('GET', '/products/nope')).status, 404);
  assert.equal((await place('nope')).status, 404);
  assert.equal((await cancel('nope')).status, 404);
});

test('place: an order with no line is 409, and stays a draft', async () => {
  const o = await order();
  const r = await place(o.id); assert.equal(r.status, 409); hasError(r);
  const now = (await app.call('GET', `/orders/${o.id}`)).body; assert.equal(now.status, 'draft'); assert.equal(now.total, 0);
  const p = await product(100, 5); const emptied = await order();
  const l = (await line(emptied.id, p.id, 1)).body;
  assert.equal((await app.call('DELETE', `/order-lines/${l.id}`)).status, 204);
  assert.equal((await place(emptied.id)).status, 409, 'its only line was deleted');
  assert.equal(await stockOf(p.id), 5);
});

test('place: one product short of the order\'s lines added together is 409, and nothing changes', async () => {
  const a = await product(100, 5); const b = await product(200, 3); const c = await product(50, 10);
  const o = await order();
  assert.equal((await line(o.id, a.id, 2)).status, 201);
  assert.equal((await line(o.id, b.id, 2)).status, 201);
  assert.equal((await line(o.id, c.id, 4)).status, 201);
  assert.equal((await line(o.id, b.id, 2)).status, 201);
  const r = await place(o.id); assert.equal(r.status, 409, 'b has 3 in stock and the order wants 4 of it'); hasError(r);
  assert.equal(await stockOf(a.id), 5); assert.equal(await stockOf(b.id), 3); assert.equal(await stockOf(c.id), 10);
  const now = (await app.call('GET', `/orders/${o.id}`)).body; assert.equal(now.status, 'draft'); assert.equal(now.total, 0);
  assert.equal((await app.call('PATCH', `/products/${b.id}`, { stock: 4 })).status, 200);
  assert.equal((await place(o.id)).status, 200, 'with enough stock the same order places');
  assert.equal(await stockOf(b.id), 0);
});

test('place: each product\'s stock goes down by its quantity, total is quantity × price at that moment, and it is placed', async () => {
  const a = await product(250, 10); const b = await product(100, 3); const untouched = await product(999, 7);
  const o = await order();
  assert.equal((await line(o.id, a.id, 2)).status, 201);
  assert.equal((await line(o.id, b.id, 3)).status, 201);
  assert.equal((await line(o.id, a.id, 1)).status, 201);
  assert.equal((await app.call('PATCH', `/products/${a.id}`, { price: 300 })).status, 200);
  const r = await place(o.id);
  assert.equal(r.status, 200, JSON.stringify(r.body)); assert.equal(r.body.id, o.id);
  assert.equal(r.body.status, 'placed'); assert.equal(r.body.total, 3 * 300 + 3 * 100); assert.equal(r.body.customer, o.customer);
  assert.equal(await stockOf(a.id), 7); assert.equal(await stockOf(b.id), 0); assert.equal(await stockOf(untouched.id), 7);
  const now = (await app.call('GET', `/orders/${o.id}`)).body; assert.equal(now.status, 'placed'); assert.equal(now.total, 1200);
  assert.equal((await app.call('PATCH', `/products/${a.id}`, { price: 1 })).status, 200);
  assert.equal((await app.call('GET', `/orders/${o.id}`)).body.total, 1200, 'a later price change leaves a placed total alone');
});

test('place: placing twice is 409 and takes no more stock', async () => {
  const a = await product(100, 5); const o = await order();
  assert.equal((await line(o.id, a.id, 2)).status, 201);
  assert.equal((await place(o.id)).status, 200);
  const again = await place(o.id); assert.equal(again.status, 409); hasError(again);
  assert.equal(await stockOf(a.id), 3);
  const now = (await app.call('GET', `/orders/${o.id}`)).body; assert.equal(now.status, 'placed'); assert.equal(now.total, 200);
});

test('place: two orders placed at once for stock that covers one of them: one 200, one 409, and the stock taken once', async () => {
  const a = await product(100, 3); const one = await order(); const two = await order();
  assert.equal((await line(one.id, a.id, 2)).status, 201);
  assert.equal((await line(two.id, a.id, 2)).status, 201);
  const both = await Promise.all([place(one.id), place(two.id)]);
  assert.deepEqual(both.map(x => x.status).sort(), [200, 409], JSON.stringify(both));
  hasError(both.find(x => x.status === 409));
  assert.equal(await stockOf(a.id), 1);
});

test('cancel: a placed order gives its stock back and is cancelled', async () => {
  const a = await product(100, 5); const b = await product(40, 2); const o = await order();
  assert.equal((await line(o.id, a.id, 3)).status, 201);
  assert.equal((await line(o.id, b.id, 2)).status, 201);
  assert.equal((await line(o.id, a.id, 1)).status, 201);
  assert.equal((await place(o.id)).status, 200);
  assert.equal(await stockOf(a.id), 1); assert.equal(await stockOf(b.id), 0);
  const c = await cancel(o.id);
  assert.equal(c.status, 200); assert.equal(c.body.id, o.id); assert.equal(c.body.status, 'cancelled');
  assert.equal(await stockOf(a.id), 5); assert.equal(await stockOf(b.id), 2);
  assert.equal((await app.call('GET', `/orders/${o.id}`)).body.status, 'cancelled');
  assert.equal((await place(o.id)).status, 409, 'a cancelled order cannot be placed');
  assert.equal(await stockOf(a.id), 5);
});

test('cancel: a draft order is cancelled, and no stock moves', async () => {
  const a = await product(100, 5); const o = await order();
  assert.equal((await line(o.id, a.id, 2)).status, 201);
  const c = await cancel(o.id);
  assert.equal(c.status, 200); assert.equal(c.body.status, 'cancelled');
  assert.equal(await stockOf(a.id), 5);
  const bare = await order(); const d = await cancel(bare.id); assert.equal(d.status, 200); assert.equal(d.body.status, 'cancelled');
});

test('cancel: cancelling a cancelled order is 409, and gives no stock back twice', async () => {
  const a = await product(100, 5); const o = await order();
  assert.equal((await line(o.id, a.id, 2)).status, 201);
  assert.equal((await place(o.id)).status, 200);
  assert.equal((await cancel(o.id)).status, 200);
  const again = await cancel(o.id); assert.equal(again.status, 409); hasError(again);
  assert.equal(await stockOf(a.id), 5);
  assert.equal((await app.call('GET', `/orders/${o.id}`)).body.status, 'cancelled');
});

test('a product on any order line cannot be deleted (409), whatever the order\'s status', async () => {
  const a = await product(100, 5); const b = await product(100, 5);
  const o = await order(); assert.equal((await line(o.id, a.id, 1)).status, 201);
  const del = await app.call('DELETE', `/products/${a.id}`); assert.equal(del.status, 409); hasError(del);
  const p = await order(); assert.equal((await line(p.id, b.id, 1)).status, 201);
  assert.equal((await place(p.id)).status, 200); assert.equal((await cancel(p.id)).status, 200);
  assert.equal((await app.call('DELETE', `/products/${b.id}`)).status, 409, 'its order is cancelled, the line is still there');
  assert.equal((await app.call('GET', `/products/${a.id}`)).status, 200);
  assert.equal((await app.call('GET', `/products/${b.id}`)).status, 200);
});

test('deletes answer 204 with no body', async () => {
  const p = await product(100, 5);
  const o = await order(); const l = (await line(o.id, p.id, 1)).body;
  const dl = await app.call('DELETE', `/order-lines/${l.id}`); assert.equal(dl.status, 204); assert.equal(dl.body, undefined);
  assert.equal((await app.call('GET', `/order-lines/${l.id}`)).status, 404);
  assert.equal((await app.call('DELETE', `/order-lines/${l.id}`)).status, 404);
  const dp = await app.call('DELETE', `/products/${p.id}`); assert.equal(dp.status, 204); assert.equal(dp.body, undefined);
  assert.equal((await app.call('GET', `/products/${p.id}`)).status, 404);
  assert.equal((await app.call('DELETE', `/products/${p.id}`)).status, 404);
});
