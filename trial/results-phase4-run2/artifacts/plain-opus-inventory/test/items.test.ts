import { after, before, describe, test } from "node:test";
import assert from "node:assert/strict";
import type { AddressInfo } from "node:net";
import { existsSync } from "node:fs";
import path from "node:path";
import type { Server } from "node:http";
import { openDatabase } from "../src/db/client.ts";
import { createApp } from "../src/server/app.ts";

const distIndex = path.join(import.meta.dirname, "../dist/web/index.html");
let server: Server;
let base = "";

before(async () => {
  const { db } = await openDatabase();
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
    headers: body === undefined ? {} : { "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  return { status: res.status, body: text ? JSON.parse(text) : undefined };
}

describe("server", () => {
  test("/ redirects to /ui/", async () => {
    const res = await fetch(base + "/", { redirect: "manual" });
    assert.equal(res.status, 302);
    assert.equal(res.headers.get("location"), "/ui/");
  });

  test("client routes under /ui get index.html", { skip: !existsSync(distIndex) }, async () => {
    for (const p of ["/ui/", "/ui/items", "/ui/items/new", "/ui/items/abc/edit"]) {
      const res = await fetch(base + p);
      assert.equal(res.status, 200, p);
      assert.match(await res.text(), /<div id="root">/);
    }
    const missing = await fetch(base + "/ui/assets/missing.js");
    assert.equal(missing.status, 404);
  });

  test("invalid JSON is a 400 with an error", async () => {
    const res = await fetch(base + "/items", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: "{bad",
    });
    assert.equal(res.status, 400);
    const body = (await res.json()) as { error?: unknown };
    assert.equal(typeof body.error, "string");
  });
});

describe("items", () => {
  test("create, read, list, update, delete", async () => {
    const created = await call("POST", "/items", { sku: "A-1", name: "Bolt" });
    assert.equal(created.status, 201);
    assert.equal(created.body.quantity, 0);
    assert.equal(created.body.archived, false);
    assert.equal(typeof created.body.id, "string");
    const id = created.body.id;

    assert.equal((await call("GET", `/items/${id}`)).body.name, "Bolt");
    const list = await call("GET", "/items");
    assert.equal(list.status, 200);
    assert.ok(list.body.some((i: { id: string }) => i.id === id));

    const updated = await call("PATCH", `/items/${id}`, { name: "Big bolt", quantity: 4 });
    assert.equal(updated.status, 200);
    assert.equal(updated.body.name, "Big bolt");
    assert.equal(updated.body.quantity, 4);

    assert.equal((await call("PATCH", `/items/${id}`, { sku: "B-2" })).status, 400);
    assert.equal((await call("PATCH", `/items/${id}`, { quantity: -1 })).status, 400);

    const del = await call("DELETE", `/items/${id}`);
    assert.equal(del.status, 204);
    assert.equal(del.body, undefined);
    assert.equal((await call("GET", `/items/${id}`)).status, 404);
  });

  test("validation and conflicts", async () => {
    assert.equal((await call("POST", "/items", { name: "x" })).status, 400);
    assert.equal((await call("POST", "/items", { sku: "Q", name: "x", quantity: 1.5 })).status, 400);
    assert.equal((await call("POST", "/items", { sku: "Q", name: "x", quantity: -1 })).status, 400);
    assert.equal((await call("POST", "/items", { sku: "DUP", name: "x" })).status, 201);
    const dup = await call("POST", "/items", { sku: "DUP", name: "y" });
    assert.equal(dup.status, 409);
    assert.equal(typeof dup.body.error, "string");
    const missing = await call("GET", "/items/nope");
    assert.equal(missing.status, 404);
    assert.equal(typeof missing.body.error, "string");
    assert.equal((await call("GET", "/nothing")).status, 404);
  });

  test("adjust and archive", async () => {
    const { body: item } = await call("POST", "/items", { sku: "ADJ", name: "Nut", quantity: 2 });
    const up = await call("POST", `/items/${item.id}/adjust`, { delta: 3 });
    assert.equal(up.status, 200);
    assert.equal(up.body.quantity, 5);
    assert.equal((await call("POST", `/items/${item.id}/adjust`, { delta: -6 })).status, 409);
    assert.equal((await call("POST", `/items/${item.id}/adjust`, { delta: 1.5 })).status, 400);
    assert.equal((await call("GET", `/items/${item.id}`)).body.quantity, 5);

    const archived = await call("POST", `/items/${item.id}/archive`);
    assert.equal(archived.status, 200);
    assert.equal(archived.body.archived, true);
    assert.equal((await call("POST", `/items/${item.id}/adjust`, { delta: 1 })).status, 409);
    assert.equal((await call("GET", `/items/${item.id}`)).body.quantity, 5);
    assert.equal((await call("POST", "/items/nope/adjust", { delta: 1 })).status, 404);
  });
});
