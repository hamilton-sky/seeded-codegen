import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import { openDatabase, type Db } from "../src/db/client.ts";
import { createApp } from "../src/server/app.ts";

let db: Db;
let server: Server;
let base: string;

before(async () => {
  db = await openDatabase();
  server = createApp(db).listen(0, "127.0.0.1");
  await once(server, "listening");
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

after(async () => {
  server.close();
  await db.$client.close();
});

async function call(method: string, path: string, body?: unknown) {
  const res = await fetch(base + path, {
    method,
    headers: body === undefined ? {} : { "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const json = (await res.json()) as Record<string, unknown>;
  return { status: res.status, json };
}

test("create applies defaults and rejects a duplicate sku", async () => {
  const created = await call("POST", "/items", { sku: "A-1", name: "Bolt" });
  assert.equal(created.status, 201);
  assert.equal(created.json.sku, "A-1");
  assert.equal(created.json.quantity, 0);
  assert.equal(created.json.archived, false);
  assert.equal(typeof created.json.id, "string");

  const dup = await call("POST", "/items", { sku: "A-1", name: "Other" });
  assert.equal(dup.status, 409);
  assert.equal(typeof dup.json.error, "string");
});

test("create rejects bad input", async () => {
  assert.equal((await call("POST", "/items", { name: "No sku" })).status, 400);
  assert.equal((await call("POST", "/items", { sku: "B-1" })).status, 400);
  assert.equal((await call("POST", "/items", { sku: "B-2", name: "x", quantity: 1.5 })).status, 400);
  assert.equal((await call("POST", "/items", { sku: "B-3", name: "x", quantity: -1 })).status, 400);
});

test("look up, list, and unknown ids", async () => {
  const created = await call("POST", "/items", { sku: "L-1", name: "Nut", quantity: 4 });
  const id = created.json.id as string;
  const one = await call("GET", `/items/${id}`);
  assert.equal(one.status, 200);
  assert.equal(one.json.quantity, 4);

  const list = await fetch(`${base}/items`);
  assert.equal(list.status, 200);
  assert.ok(Array.isArray(await list.json()));

  const missing = await call("GET", "/items/nope");
  assert.equal(missing.status, 404);
  assert.match(String(missing.json.error), /not found/);
});

test("sku cannot be changed; name and quantity can", async () => {
  const created = await call("POST", "/items", { sku: "U-1", name: "Washer" });
  const id = created.json.id as string;
  assert.equal((await call("PATCH", `/items/${id}`, { sku: "U-2" })).status, 400);
  const renamed = await call("PATCH", `/items/${id}`, { name: "Big washer", quantity: 9 });
  assert.equal(renamed.status, 200);
  assert.equal(renamed.json.name, "Big washer");
  assert.equal(renamed.json.quantity, 9);
  assert.equal(renamed.json.sku, "U-1");
});

test("adjust moves stock and refuses to go below 0", async () => {
  const created = await call("POST", "/items", { sku: "S-1", name: "Pin", quantity: 3 });
  const id = created.json.id as string;

  const up = await call("POST", `/items/${id}/adjust`, { amount: 5 });
  assert.equal(up.status, 200);
  assert.equal(up.json.quantity, 8);

  const refused = await call("POST", `/items/${id}/adjust`, { amount: -9 });
  assert.equal(refused.status, 409);
  assert.equal((await call("GET", `/items/${id}`)).json.quantity, 8);

  assert.equal((await call("POST", `/items/${id}/adjust`, { amount: 1.5 })).status, 400);
});

test("archived items cannot be adjusted", async () => {
  const created = await call("POST", "/items", { sku: "AR-1", name: "Old", quantity: 2 });
  const id = created.json.id as string;

  const archived = await call("POST", `/items/${id}/archive`);
  assert.equal(archived.status, 200);
  assert.equal(archived.json.archived, true);

  const refused = await call("POST", `/items/${id}/adjust`, { amount: 1 });
  assert.equal(refused.status, 409);
  assert.equal((await call("GET", `/items/${id}`)).json.quantity, 2);
});

test("delete removes the item; unknown routes answer JSON", async () => {
  const created = await call("POST", "/items", { sku: "D-1", name: "Gone" });
  const id = created.json.id as string;
  assert.equal((await call("DELETE", `/items/${id}`)).status, 200);
  assert.equal((await call("GET", `/items/${id}`)).status, 404);

  const route = await call("GET", "/nothing-here");
  assert.equal(route.status, 404);
  assert.equal(route.json.error, "not found");
});
