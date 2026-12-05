import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import { fileURLToPath } from "node:url";
import { openDatabase } from "../src/db/client.ts";
import { createApp } from "../src/server/app.ts";

let server: Server;
let base = "";

before(async () => {
  const db = await openDatabase();
  const app = createApp(db, fileURLToPath(new URL("../dist/web", import.meta.url)));
  server = app.listen(0, "127.0.0.1");
  await new Promise<void>((resolve) => server.once("listening", () => resolve()));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

after(() => {
  server.closeAllConnections();
  server.close();
});

interface Who {
  id: string;
  role?: string;
}

async function call(method: string, path: string, who?: Who, body?: unknown) {
  const headers: Record<string, string> = {};
  if (who) {
    headers["x-user-id"] = who.id;
    if (who.role) headers["x-user-role"] = who.role;
  }
  if (body !== undefined) headers["content-type"] = "application/json";
  const res = await fetch(base + path, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  return { status: res.status, body: text ? JSON.parse(text) : undefined };
}

test("locations: names are unique and floors are checked", async () => {
  const ok = await call("POST", "/locations", undefined, { name: "Library", floor: 2 });
  assert.equal(ok.status, 201);
  assert.equal(ok.body.openCount, 0);
  assert.equal((await call("POST", "/locations", undefined, { name: "Library", floor: 1 })).status, 409);
  assert.equal((await call("POST", "/locations", undefined, { name: "Vault", floor: 41 })).status, 400);
});

test("work orders: reporting, due time and the technician flow", async () => {
  const loc = (await call("POST", "/locations", undefined, { name: "Hall A", floor: 0 })).body;
  const reporter: Who = { id: "ana" };

  assert.equal((await call("POST", "/work-orders", undefined, { locationId: loc.id, title: "Broken door" })).status, 401);

  const created = await call("POST", "/work-orders", reporter, {
    locationId: loc.id,
    title: "Broken door",
    priority: "urgent",
  });
  assert.equal(created.status, 201);
  assert.match(created.body.number, /^WO-\d{5}$/);
  assert.equal(created.body.status, "reported");
  assert.equal(Date.parse(created.body.dueBy) - Date.parse(created.body.createdAt), 4 * 3600000);
  const id = created.body.id;

  const tech: Who = { id: "tom", role: "technician" };
  assert.equal((await call("POST", `/work-orders/${id}/take`, reporter)).status, 403);

  const taken = await call("POST", `/work-orders/${id}/take`, tech);
  assert.equal(taken.body.status, "assigned");
  assert.equal(taken.body.assigneeId, "tom");

  assert.equal((await call("POST", `/work-orders/${id}/start`, { id: "eve", role: "technician" })).status, 403);
  assert.equal((await call("POST", `/work-orders/${id}/finish`, tech)).status, 409);

  await call("POST", `/work-orders/${id}/start`, tech);
  const done = await call("POST", `/work-orders/${id}/finish`, tech);
  assert.equal(done.body.status, "done");
  assert.ok(done.body.closedAt);

  const late = await call("POST", `/work-orders/${id}/cancel`, { id: "sue", role: "supervisor" });
  assert.equal(late.status, 409);
});
