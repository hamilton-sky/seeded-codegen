// Hand-written tests for Laptop's hooks (beforeCreate, afterCreate, beforeUpdate, afterUpdate, beforeDelete). seeded-codegen wrote this file once and never touches it
// again; the gate runs it (npm test). The generated tests in test/app.test.ts only assert what no hook can change
// (hookSets: status): pin here what your hooks do.
import { after, before, beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { openDb, type Db } from "../src/db/client.ts";
import { createApp } from "../src/server/app.ts";

let db: Db;
let server: Server;
let base: string;
let seq = 0;

before(async () => {
  db = await openDb();
  server = createApp(db).listen(0, "127.0.0.1");
  await once(server, "listening");
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

after(async () => {
  server.close();
  await db.$client.close();
});

beforeEach(async () => {
  await db.$client.exec("TRUNCATE \"laptops\" CASCADE");
});

/** Calls the app as IT staff and reads the JSON answer. */
export async function call(method: string, path: string, body?: unknown): Promise<{ status: number; body: unknown }> {
  const headers: Record<string, string> = { "x-user-id": "it-test", "x-user-role": "it" };
  if (body !== undefined) headers["content-type"] = "application/json";
  const r = await fetch(base + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await r.text();
  return { status: r.status, body: text ? JSON.parse(text) : undefined };
}

function n(): number {
  return ++seq;
}

async function person(): Promise<string> {
  const r = await call("POST", "/people", { fullName: "Ann Lee", email: `ann${n()}@x.io`, department: "engineering" });
  return (r.body as { id: string }).id;
}

function laptopBody(extra: Record<string, unknown> = {}) {
  return { serial: `SN${n()}ABCD`, model: "ThinkPad", purchasedOn: "2025-01-10", warrantyEnds: "2028-01-10", ...extra };
}

test("Laptop: the app starts with its hooks loaded", async () => {
  assert.equal((await call("GET", "/laptops")).status, 200);
});

test("Laptop: a serial with a symbol is refused with 400", async () => {
  const r = await call("POST", "/laptops", laptopBody({ serial: "AB-1234" }));
  assert.equal(r.status, 400);
});

test("Laptop: a purchase in the future is refused with 400", async () => {
  const r = await call("POST", "/laptops", laptopBody({ purchasedOn: "2999-01-01", warrantyEnds: "3000-01-01" }));
  assert.equal(r.status, 400);
});

test("Laptop: a laptop given at creation is assigned, one without a holder is in stock", async () => {
  const p = await person();
  const a = await call("POST", "/laptops", laptopBody({ assignedToId: p }));
  assert.equal(a.status, 201);
  assert.equal((a.body as { status: string }).status, "assigned");
  const b = await call("POST", "/laptops", laptopBody());
  assert.equal((b.body as { status: string }).status, "in-stock");
});

test("Laptop: a status sent on create is ignored", async () => {
  const r = await call("POST", "/laptops", laptopBody({ status: "retired" }));
  assert.equal((r.body as { status: string }).status, "in-stock");
});

test("Laptop: a third laptop for one person is refused with 409", async () => {
  const p = await person();
  assert.equal((await call("POST", "/laptops", laptopBody({ assignedToId: p }))).status, 201);
  assert.equal((await call("POST", "/laptops", laptopBody({ assignedToId: p }))).status, 201);
  assert.equal((await call("POST", "/laptops", laptopBody({ assignedToId: p }))).status, 409);
});

test("Laptop: giving a laptop in stock to someone makes it assigned", async () => {
  const p = await person();
  const made = (await call("POST", "/laptops", laptopBody())).body as { id: string };
  const r = await call("PATCH", `/laptops/${made.id}`, { assignedToId: p });
  assert.equal(r.status, 200);
  assert.equal((r.body as { status: string }).status, "assigned");
});

test("Laptop: a laptop in repair can't be given to anyone", async () => {
  const p = await person();
  const q = await person();
  const made = (await call("POST", "/laptops", laptopBody({ assignedToId: p }))).body as { id: string };
  assert.equal((await call("POST", `/laptops/${made.id}/repair`)).status, 200);
  assert.equal((await call("PATCH", `/laptops/${made.id}`, { assignedToId: q })).status, 409);
});

test("Laptop: a retired laptop can't be changed or deleted except when retired", async () => {
  const made = (await call("POST", "/laptops", laptopBody())).body as { id: string };
  assert.equal((await call("DELETE", `/laptops/${made.id}`)).status, 409);
  assert.equal((await call("POST", `/laptops/${made.id}/retire`)).status, 200);
  assert.equal((await call("PATCH", `/laptops/${made.id}`, { model: "Other" })).status, 409);
  assert.equal((await call("DELETE", `/laptops/${made.id}`)).status, 204);
});

test("Laptop: a laptop sent to repair with nobody comes back to stock", async () => {
  const made = (await call("POST", "/laptops", laptopBody())).body as { id: string };
  await call("POST", `/laptops/${made.id}/repair`);
  const r = await call("POST", `/laptops/${made.id}/repaired`);
  assert.equal(r.status, 200);
  assert.equal((r.body as { status: string }).status, "in-stock");
});
