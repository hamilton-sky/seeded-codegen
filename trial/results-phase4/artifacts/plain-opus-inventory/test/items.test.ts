import { after, before, describe, test } from "node:test";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { openDatabase } from "../src/db/client.ts";
import { createApp } from "../src/server/app.ts";

let server: Server;
let base: string;
let close: () => Promise<void>;

before(async () => {
  const database = await openDatabase();
  close = database.close;
  server = createApp(database.db).listen(0);
  await new Promise<void>((resolve) => server.once("listening", () => resolve()));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

after(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
  await close();
});

async function call(method: string, path: string, body?: unknown) {
  const response = await fetch(base + path, {
    method,
    headers: body === undefined ? {} : { "Content-Type": "application/json" },
    body: body === undefined ? undefined : typeof body === "string" ? body : JSON.stringify(body),
    redirect: "manual",
  });
  const text = await response.text();
  return { status: response.status, body: text ? JSON.parse(text) : undefined, headers: response.headers };
}

describe("items", () => {
  test("creates an item with quantity defaulting to 0", async () => {
    const res = await call("POST", "/items", { sku: "A-1", name: "Bolt" });
    assert.equal(res.status, 201);
    assert.equal(res.body.quantity, 0);
    assert.equal(res.body.archived, false);
    assert.equal(typeof res.body.id, "string");
  });

  test("refuses a duplicate SKU with 409", async () => {
    await call("POST", "/items", { sku: "DUP", name: "One" });
    const res = await call("POST", "/items", { sku: "DUP", name: "Two" });
    assert.equal(res.status, 409);
    assert.equal(typeof res.body.error, "string");
  });

  test("refuses bad input with 400", async () => {
    for (const body of [{ name: "x" }, { sku: "x" }, { sku: "B", name: "b", quantity: -1 }, { sku: "C", name: "c", quantity: 1.5 }, { sku: "D", name: "d", quantity: "3" }]) {
      const res = await call("POST", "/items", body);
      assert.equal(res.status, 400, JSON.stringify(body));
      assert.equal(typeof res.body.error, "string");
    }
    const malformed = await call("POST", "/items", "{oops");
    assert.equal(malformed.status, 400);
  });

  test("lists, looks up, updates and deletes", async () => {
    const created = (await call("POST", "/items", { sku: "L-1", name: "Nut", quantity: 4 })).body;
    const list = await call("GET", "/items");
    assert.ok(list.body.some((item: { id: string }) => item.id === created.id));
    assert.equal((await call("GET", `/items/${created.id}`)).body.name, "Nut");

    const updated = await call("PATCH", `/items/${created.id}`, { name: "Hex nut", quantity: 9 });
    assert.equal(updated.status, 200);
    assert.equal(updated.body.name, "Hex nut");
    assert.equal(updated.body.quantity, 9);

    const skuChange = await call("PATCH", `/items/${created.id}`, { sku: "OTHER" });
    assert.equal(skuChange.status, 400);
    assert.equal((await call("GET", `/items/${created.id}`)).body.sku, "L-1");

    assert.equal((await call("DELETE", `/items/${created.id}`)).status, 204);
    assert.equal((await call("GET", `/items/${created.id}`)).status, 404);
  });

  test("unknown ids and routes are 404 JSON", async () => {
    for (const [method, path] of [["GET", "/items/nope"], ["PATCH", "/items/nope"], ["DELETE", "/items/nope"], ["POST", "/items/nope/adjust"], ["POST", "/items/nope/archive"], ["GET", "/nothing"]] as const) {
      const res = await call(method, path, method === "GET" || method === "DELETE" ? undefined : { amount: 1 });
      assert.equal(res.status, 404, `${method} ${path}`);
      assert.equal(typeof res.body.error, "string");
    }
  });

  test("adjusts stock and refuses going below 0", async () => {
    const item = (await call("POST", "/items", { sku: "ADJ", name: "Washer", quantity: 2 })).body;
    const up = await call("POST", `/items/${item.id}/adjust`, { amount: 5 });
    assert.equal(up.status, 200);
    assert.equal(up.body.quantity, 7);
    const down = await call("POST", `/items/${item.id}/adjust`, { amount: -8 });
    assert.equal(down.status, 409);
    assert.equal((await call("GET", `/items/${item.id}`)).body.quantity, 7);
    assert.equal((await call("POST", `/items/${item.id}/adjust`, { amount: 1.5 })).status, 400);
    assert.equal((await call("POST", `/items/${item.id}/adjust`, { amount: "2" })).status, 400);
    assert.equal((await call("POST", `/items/${item.id}/adjust`, { amount: -7 })).body.quantity, 0);
  });

  test("an archived item cannot be adjusted", async () => {
    const item = (await call("POST", "/items", { sku: "ARC", name: "Old", quantity: 3 })).body;
    const archived = await call("POST", `/items/${item.id}/archive`);
    assert.equal(archived.status, 200);
    assert.equal(archived.body.archived, true);
    const res = await call("POST", `/items/${item.id}/adjust`, { amount: 1 });
    assert.equal(res.status, 409);
    assert.equal((await call("GET", `/items/${item.id}`)).body.quantity, 3);
  });

  test("serves the built UI under /ui/", { skip: !existsSync(new URL("../dist/web/index.html", import.meta.url)) }, async () => {
    for (const path of ["/ui/", "/ui/items", "/ui/items/new", "/ui/items/abc/edit"]) {
      const res = await fetch(base + path);
      assert.equal(res.status, 200, path);
      assert.match(res.headers.get("content-type") ?? "", /text\/html/);
      assert.match(await res.text(), /<div id="root">/);
    }
    const missing = await call("GET", "/ui/assets/missing.js");
    assert.equal(missing.status, 404);
  });

  test("/ redirects to /ui/", async () => {
    const res = await fetch(base + "/", { redirect: "manual" });
    assert.equal(res.status, 302);
    assert.equal(res.headers.get("location"), "/ui/");
  });
});
