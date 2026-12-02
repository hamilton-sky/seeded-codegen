import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import { openDatabase } from "../src/db/client.ts";
import { createApp } from "../src/server/app.ts";

let server: Server;
let base = "";

before(async () => {
  const db = await openDatabase();
  server = createApp(db).listen(0, "127.0.0.1");
  await once(server, "listening");
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

after(() => new Promise<void>((resolve) => server.close(() => resolve())));

async function call(method: string, path: string, body?: unknown) {
  const res = await fetch(base + path, {
    method,
    headers: body !== undefined ? { "content-type": "application/json" } : {},
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  return { status: res.status, body: text ? JSON.parse(text) : undefined };
}

async function makeProduct(name: string, price: number, stock?: number) {
  const res = await call("POST", "/products", stock === undefined ? { name, price } : { name, price, stock });
  assert.equal(res.status, 201);
  return res.body as { id: string; name: string; price: number; stock: number };
}

async function makeOrder(customer: string) {
  const res = await call("POST", "/orders", { customer, status: "placed", total: 999 });
  assert.equal(res.status, 201);
  return res.body as { id: string; status: string; total: number };
}

test("products: stock defaults to 0 and bad input is a 400", async () => {
  const p = await makeProduct("Tea", 250);
  assert.equal(p.stock, 0);
  assert.equal((await call("POST", "/products", { name: "x", price: 1.5 })).status, 400);
  assert.equal((await call("POST", "/products", { price: 1 })).status, 400);
  assert.equal((await call("POST", "/products", { name: "x", price: 1, stock: -1 })).status, 400);
  const missing = await call("GET", "/products/nope");
  assert.equal(missing.status, 404);
  assert.match(missing.body.error, /not found/);
});

test("orders: status and total are ignored on create", async () => {
  const o = await makeOrder("Ada");
  assert.equal(o.status, "draft");
  assert.equal(o.total, 0);
});

test("order lines: only on draft orders, and the order and product must exist", async () => {
  const p = await makeProduct("Mug", 500, 10);
  const o = await makeOrder("Bo");
  const bad = await call("POST", "/order-lines", { orderId: "nope", productId: p.id, quantity: 1 });
  assert.equal(bad.status, 400);
  assert.equal((await call("POST", "/order-lines", { orderId: o.id, productId: p.id, quantity: 0 })).status, 400);
  const line = await call("POST", "/order-lines", { orderId: o.id, productId: p.id, quantity: 2 });
  assert.equal(line.status, 201);
  assert.equal((await call("GET", `/orders/${o.id}/order-lines`)).body.length, 1);
  assert.equal((await call("GET", "/orders/nope/order-lines")).status, 404);
});

test("place takes stock out and sets total; a refused place changes nothing", async () => {
  const p = await makeProduct("Pen", 150, 5);
  const o = await makeOrder("Cy");
  assert.equal((await call("POST", `/orders/${o.id}/place`)).status, 409);
  await call("POST", "/order-lines", { orderId: o.id, productId: p.id, quantity: 3 });
  await call("POST", "/order-lines", { orderId: o.id, productId: p.id, quantity: 3 });
  const refused = await call("POST", `/orders/${o.id}/place`);
  assert.equal(refused.status, 409);
  assert.equal((await call("GET", `/products/${p.id}`)).body.stock, 5);
  assert.equal((await call("GET", `/orders/${o.id}`)).body.status, "draft");

  const other = await makeOrder("Di");
  await call("POST", "/order-lines", { orderId: other.id, productId: p.id, quantity: 2 });
  const placed = await call("POST", `/orders/${other.id}/place`);
  assert.equal(placed.status, 200);
  assert.equal(placed.body.status, "placed");
  assert.equal(placed.body.total, 300);
  assert.equal((await call("GET", `/products/${p.id}`)).body.stock, 3);

  assert.equal((await call("POST", `/order-lines`, { orderId: other.id, productId: p.id, quantity: 1 })).status, 409);
  assert.equal((await call("DELETE", `/products/${p.id}`)).status, 409);
});

test("cancel gives placed stock back; cancelling twice is a conflict", async () => {
  const p = await makeProduct("Cup", 100, 4);
  const o = await makeOrder("Ed");
  await call("POST", "/order-lines", { orderId: o.id, productId: p.id, quantity: 4 });
  assert.equal((await call("POST", `/orders/${o.id}/place`)).status, 200);
  assert.equal((await call("GET", `/products/${p.id}`)).body.stock, 0);
  const cancelled = await call("POST", `/orders/${o.id}/cancel`);
  assert.equal(cancelled.status, 200);
  assert.equal(cancelled.body.status, "cancelled");
  assert.equal((await call("GET", `/products/${p.id}`)).body.stock, 4);
  assert.equal((await call("POST", `/orders/${o.id}/cancel`)).status, 409);
});

test("delete a product that is on no order answers 204", async () => {
  const p = await makeProduct("Lid", 50);
  const res = await call("DELETE", `/products/${p.id}`);
  assert.equal(res.status, 204);
  assert.equal((await call("GET", `/products/${p.id}`)).status, 404);
});
