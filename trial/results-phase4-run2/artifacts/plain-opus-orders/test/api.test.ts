import { after, before, describe, test } from "node:test";
import assert from "node:assert/strict";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import { openDatabase } from "../src/db/client.ts";
import { createApp } from "../src/server/app.ts";

let server: Server;
let base: string;

before(async () => {
  const db = await openDatabase();
  server = createApp(db).listen(0);
  await new Promise<void>((resolve) => server.once("listening", () => resolve()));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

after(() => {
  server.close();
});

async function call(method: string, path: string, body?: unknown) {
  const res = await fetch(base + path, {
    method,
    headers: body === undefined ? {} : { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
    redirect: "manual",
  });
  const text = await res.text();
  const isJson = res.headers.get("content-type")?.includes("application/json");
  return { status: res.status, body: text && isJson ? JSON.parse(text) : undefined, headers: res.headers };
}

async function product(name: string, price: number, stock?: number) {
  const r = await call("POST", "/products", { name, price, stock });
  assert.equal(r.status, 201);
  return r.body as { id: string; name: string; price: number; stock: number };
}

async function order(customer = "Ada") {
  const r = await call("POST", "/orders", { customer });
  assert.equal(r.status, 201);
  return r.body as { id: string; status: string; total: number };
}

async function line(orderId: string, productId: string, quantity: number) {
  return call("POST", "/order-lines", { orderId, productId, quantity });
}

describe("products", () => {
  test("create defaults stock to 0 and validates input", async () => {
    const p = await product("Tea", 250);
    assert.equal(p.stock, 0);
    assert.equal(typeof p.id, "string");
    for (const bad of [
      {},
      { name: "", price: 1 },
      { name: "X" },
      { name: "X", price: -1 },
      { name: "X", price: 1.5 },
      { name: "X", price: "1" },
      { name: "X", price: 1, stock: -1 },
      { name: "X", price: 1, stock: 2.5 },
    ]) {
      const r = await call("POST", "/products", bad);
      assert.equal(r.status, 400, JSON.stringify(bad));
      assert.equal(typeof r.body.error, "string");
    }
  });

  test("get, list, patch, delete", async () => {
    const p = await product("Coffee", 300, 5);
    assert.equal((await call("GET", `/products/${p.id}`)).body.name, "Coffee");
    assert.ok((await call("GET", "/products")).body.some((x: { id: string }) => x.id === p.id));
    const patched = await call("PATCH", `/products/${p.id}`, { price: 350 });
    assert.equal(patched.status, 200);
    assert.deepEqual(patched.body, { id: p.id, name: "Coffee", price: 350, stock: 5 });
    assert.equal((await call("PATCH", `/products/${p.id}`, { stock: -2 })).status, 400);
    assert.equal((await call("PATCH", "/products/nope", { stock: 2 })).status, 404);
    assert.equal((await call("GET", "/products/nope")).status, 404);
    const del = await call("DELETE", `/products/${p.id}`);
    assert.equal(del.status, 204);
    assert.equal((await call("DELETE", `/products/${p.id}`)).status, 404);
  });

  test("a product on an order line cannot be deleted", async () => {
    const p = await product("Mug", 800, 3);
    const o = await order();
    assert.equal((await line(o.id, p.id, 1)).status, 201);
    assert.equal((await call("DELETE", `/products/${p.id}`)).status, 409);
  });
});

describe("orders", () => {
  test("new orders are draft with total 0, ignoring status and total", async () => {
    const r = await call("POST", "/orders", { customer: "Bo", status: "placed", total: 99 });
    assert.equal(r.status, 201);
    assert.equal(r.body.status, "draft");
    assert.equal(r.body.total, 0);
    assert.equal((await call("POST", "/orders", {})).status, 400);
    assert.equal((await call("GET", `/orders/${r.body.id}`)).status, 200);
    assert.equal((await call("GET", "/orders/nope")).status, 404);
  });

  test("lines validate their order, product and quantity", async () => {
    const p = await product("Pen", 100, 10);
    const o = await order();
    assert.equal((await line("nope", p.id, 1)).status, 400);
    assert.equal((await line(o.id, "nope", 1)).status, 400);
    assert.equal((await line(o.id, p.id, 0)).status, 400);
    assert.equal((await line(o.id, p.id, 1.5)).status, 400);
    assert.equal((await call("POST", "/order-lines", { orderId: o.id, productId: p.id })).status, 400);
    assert.equal((await call("GET", "/orders/nope/order-lines")).status, 404);
  });

  test("placing takes stock and totals; cancelling gives it back", async () => {
    const a = await product("A", 250, 5);
    const b = await product("B", 100, 10);
    const o = await order();
    assert.equal((await call("POST", `/orders/${o.id}/place`)).status, 409, "no lines");
    await line(o.id, a.id, 2);
    await line(o.id, a.id, 1);
    const l = await line(o.id, b.id, 4);
    assert.equal(l.status, 201);
    assert.equal((await call("GET", `/order-lines/${l.body.id}`)).body.quantity, 4);
    assert.equal((await call("GET", `/orders/${o.id}/order-lines`)).body.length, 3);

    const placed = await call("POST", `/orders/${o.id}/place`);
    assert.equal(placed.status, 200);
    assert.equal(placed.body.status, "placed");
    assert.equal(placed.body.total, 3 * 250 + 4 * 100);
    assert.equal((await call("GET", `/products/${a.id}`)).body.stock, 2);
    assert.equal((await call("GET", `/products/${b.id}`)).body.stock, 6);

    assert.equal((await call("POST", `/orders/${o.id}/place`)).status, 409);
    assert.equal((await line(o.id, a.id, 1)).status, 409);
    assert.equal((await call("DELETE", `/order-lines/${l.body.id}`)).status, 409);

    const cancelled = await call("POST", `/orders/${o.id}/cancel`);
    assert.equal(cancelled.status, 200);
    assert.equal(cancelled.body.status, "cancelled");
    assert.equal((await call("GET", `/products/${a.id}`)).body.stock, 5);
    assert.equal((await call("GET", `/products/${b.id}`)).body.stock, 10);
    assert.equal((await call("POST", `/orders/${o.id}/cancel`)).status, 409);
    assert.equal((await call("POST", `/orders/${o.id}/place`)).status, 409);
  });

  test("not enough stock refuses the place and changes nothing", async () => {
    const a = await product("C", 10, 5);
    const b = await product("D", 20, 2);
    const o = await order();
    await line(o.id, a.id, 1);
    await line(o.id, b.id, 2);
    await line(o.id, b.id, 1);
    assert.equal((await call("POST", `/orders/${o.id}/place`)).status, 409);
    assert.equal((await call("GET", `/products/${a.id}`)).body.stock, 5);
    assert.equal((await call("GET", `/products/${b.id}`)).body.stock, 2);
    const after = (await call("GET", `/orders/${o.id}`)).body;
    assert.equal(after.status, "draft");
    assert.equal(after.total, 0);
  });

  test("draft lines can be deleted; draft orders cancel without stock change", async () => {
    const p = await product("E", 10, 1);
    const o = await order();
    const l = await line(o.id, p.id, 1);
    assert.equal((await call("DELETE", `/order-lines/${l.body.id}`)).status, 204);
    assert.equal((await call("GET", `/order-lines/${l.body.id}`)).status, 404);
    const c = await call("POST", `/orders/${o.id}/cancel`);
    assert.equal(c.body.status, "cancelled");
    assert.equal((await call("GET", `/products/${p.id}`)).body.stock, 1);
  });
});

describe("app", () => {
  test("redirects / to /ui/ and answers unknown routes with JSON 404", async () => {
    const r = await call("GET", "/");
    assert.ok(r.status >= 300 && r.status < 400);
    assert.equal(r.headers.get("location"), "/ui/");
    const nf = await call("GET", "/nothing");
    assert.equal(nf.status, 404);
    assert.equal(typeof nf.body.error, "string");
  });

  test("serves the built UI under /ui/, with index.html for client routes", async (t) => {
    const { existsSync } = await import("node:fs");
    if (!existsSync(new URL("../dist/web/index.html", import.meta.url))) {
      t.skip("UI not built");
      return;
    }
    for (const path of ["/ui/", "/ui/orders/abc/edit", "/ui/order-lines/new"]) {
      const res = await fetch(base + path);
      assert.equal(res.status, 200, path);
      const html = await res.text();
      assert.match(html, /<div id="root">/);
      assert.match(html, /panel-frame-theme/);
    }
    const missing = await fetch(base + "/ui/assets/missing.js");
    assert.equal(missing.status, 404);
  });

  test("malformed JSON is a 400", async () => {
    const res = await fetch(base + "/products", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: "{bad",
    });
    assert.equal(res.status, 400);
    assert.equal(typeof (await res.json()).error, "string");
  });
});
