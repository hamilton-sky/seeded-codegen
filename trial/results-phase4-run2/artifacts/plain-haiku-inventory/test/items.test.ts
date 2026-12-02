import { test } from "node:test";
import assert from "node:assert/strict";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import { openDb } from "../src/db/client.ts";
import { createApp } from "../src/server/app.ts";

type Reply = { status: number; body: unknown };

async function start() {
  const { client, db } = await openDb();
  const server: Server = createApp(db).listen(0, "127.0.0.1");
  await new Promise<void>((resolve) => server.once("listening", () => resolve()));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

  async function call(method: string, path: string, body?: unknown): Promise<Reply> {
    const res = await fetch(base + path, {
      method,
      headers: body === undefined ? {} : { "content-type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const text = await res.text();
    return { status: res.status, body: text === "" ? undefined : JSON.parse(text) };
  }

  async function stop() {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await client.close();
  }

  return { call, stop };
}

test("adds an item with quantity 0 by default and lists it", async () => {
  const { call, stop } = await start();
  try {
    const created = await call("POST", "/items", { sku: "A-1", name: "Bolt" });
    assert.equal(created.status, 201);
    const item = created.body as { id: string; sku: string; name: string; quantity: number; archived: boolean };
    assert.equal(item.sku, "A-1");
    assert.equal(item.name, "Bolt");
    assert.equal(item.quantity, 0);
    assert.equal(item.archived, false);
    assert.equal(typeof item.id, "string");

    const list = await call("GET", "/items");
    assert.equal(list.status, 200);
    assert.equal((list.body as unknown[]).length, 1);
  } finally {
    await stop();
  }
});

test("refuses a duplicate sku with 409", async () => {
  const { call, stop } = await start();
  try {
    await call("POST", "/items", { sku: "A-1", name: "Bolt" });
    const again = await call("POST", "/items", { sku: "A-1", name: "Nut" });
    assert.equal(again.status, 409);
    assert.equal(typeof (again.body as { error: unknown }).error, "string");
  } finally {
    await stop();
  }
});

test("refuses bad input with 400 and a JSON error", async () => {
  const { call, stop } = await start();
  try {
    const noName = await call("POST", "/items", { sku: "B-1" });
    assert.equal(noName.status, 400);
    assert.match((noName.body as { error: string }).error, /bad request/);

    const fraction = await call("POST", "/items", { sku: "B-2", name: "x", quantity: 1.5 });
    assert.equal(fraction.status, 400);

    const negative = await call("POST", "/items", { sku: "B-3", name: "x", quantity: -1 });
    assert.equal(negative.status, 400);
  } finally {
    await stop();
  }
});

test("the sku can never be changed", async () => {
  const { call, stop } = await start();
  try {
    const { body } = await call("POST", "/items", { sku: "C-1", name: "Gear" });
    const id = (body as { id: string }).id;
    const changed = await call("PATCH", `/items/${id}`, { sku: "C-2" });
    assert.equal(changed.status, 400);
    const still = await call("GET", `/items/${id}`);
    assert.equal((still.body as { sku: string }).sku, "C-1");

    const renamed = await call("PATCH", `/items/${id}`, { name: "Cog" });
    assert.equal(renamed.status, 200);
    assert.equal((renamed.body as { name: string }).name, "Cog");
  } finally {
    await stop();
  }
});

test("adjusts stock, refusing anything that would go below 0", async () => {
  const { call, stop } = await start();
  try {
    const { body } = await call("POST", "/items", { sku: "D-1", name: "Pin", quantity: 5 });
    const id = (body as { id: string }).id;

    const up = await call("POST", `/items/${id}/adjust`, { delta: 3 });
    assert.equal(up.status, 200);
    assert.equal((up.body as { quantity: number }).quantity, 8);

    const below = await call("POST", `/items/${id}/adjust`, { delta: -20 });
    assert.equal(below.status, 409);
    const unchanged = await call("GET", `/items/${id}`);
    assert.equal((unchanged.body as { quantity: number }).quantity, 8);

    const fraction = await call("POST", `/items/${id}/adjust`, { delta: 1.5 });
    assert.equal(fraction.status, 400);
  } finally {
    await stop();
  }
});

test("an archived item cannot have its stock adjusted", async () => {
  const { call, stop } = await start();
  try {
    const { body } = await call("POST", "/items", { sku: "E-1", name: "Hub", quantity: 2 });
    const id = (body as { id: string }).id;

    const archived = await call("POST", `/items/${id}/archive`);
    assert.equal(archived.status, 200);
    assert.equal((archived.body as { archived: boolean }).archived, true);

    const adjusted = await call("POST", `/items/${id}/adjust`, { delta: 1 });
    assert.equal(adjusted.status, 409);
    const still = await call("GET", `/items/${id}`);
    assert.equal((still.body as { quantity: number }).quantity, 2);
  } finally {
    await stop();
  }
});

test("unknown ids and routes are 404 JSON, and delete answers 204", async () => {
  const { call, stop } = await start();
  try {
    const missing = await call("GET", "/items/nope");
    assert.equal(missing.status, 404);
    assert.equal((missing.body as { error: string }).error, "not found");

    const route = await call("GET", "/nothing-here");
    assert.equal(route.status, 404);
    assert.equal(typeof (route.body as { error: unknown }).error, "string");

    const { body } = await call("POST", "/items", { sku: "F-1", name: "Shim" });
    const id = (body as { id: string }).id;
    const deleted = await call("DELETE", `/items/${id}`);
    assert.equal(deleted.status, 204);
    assert.equal(deleted.body, undefined);
    const gone = await call("GET", `/items/${id}`);
    assert.equal(gone.status, 404);
  } finally {
    await stop();
  }
});
