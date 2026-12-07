// Hand-written tests for Laptop's hooks (beforeCreate, beforeUpdate, beforeDelete) and its repaired effect.
// seeded-codegen wrote this file once and never touches it again; the gate runs it (npm test).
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
  const headers: Record<string, string> = { "x-user-id": "it-1", "x-user-role": "it" };
  if (body !== undefined) headers["content-type"] = "application/json";
  const r = await fetch(base + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await r.text();
  return { status: r.status, body: text ? JSON.parse(text) : undefined };
}

async function person(): Promise<string> {
  const r = await call("POST", "/people", { fullName: "Ann Lee", email: `ann${Date.now()}${Math.floor(Math.random() * 1e6)}@x.io`, department: "engineering" });
  assert.equal(r.status, 201);
  return (r.body as { id: string }).id;
}

function laptop(extra: Record<string, unknown> = {}) {
  return { serial: `SN${Date.now()}${Math.floor(Math.random() * 1e6)}`, model: "ThinkPad", purchasedOn: "2026-01-10", warrantyEnds: "2029-01-10", ...extra };
}

test("Laptop: the app starts with its hooks loaded", async () => {
  assert.equal((await call("GET", "/laptops")).status, 200);
});

test("Laptop: given out at creation it is assigned", async () => {
  const pid = await person();
  const r = await call("POST", "/laptops", laptop({ assignedToId: pid }));
  assert.equal(r.status, 201);
  assert.equal((r.body as { status: string }).status, "assigned");
});

test("Laptop: a purchase in the future is refused", async () => {
  const r = await call("POST", "/laptops", laptop({ purchasedOn: "2999-01-01", warrantyEnds: "3000-01-01" }));
  assert.equal(r.status, 400);
});

test("Laptop: a third laptop for one person is refused", async () => {
  const pid = await person();
  assert.equal((await call("POST", "/laptops", laptop({ assignedToId: pid }))).status, 201);
  assert.equal((await call("POST", "/laptops", laptop({ assignedToId: pid }))).status, 201);
  assert.equal((await call("POST", "/laptops", laptop({ assignedToId: pid }))).status, 409);
});

test("Laptop: giving a laptop in repair to someone is refused", async () => {
  const pid = await person();
  const created = (await call("POST", "/laptops", laptop())).body as { id: string };
  assert.equal((await call("POST", `/laptops/${created.id}/repair`)).status, 200);
  assert.equal((await call("PATCH", `/laptops/${created.id}`, { assignedToId: pid })).status, 409);
});

test("Laptop: back from repair it returns to its holder, or to stock with nobody", async () => {
  const pid = await person();
  const held = (await call("POST", "/laptops", laptop({ assignedToId: pid }))).body as { id: string };
  assert.equal((await call("POST", `/laptops/${held.id}/repair`)).status, 200);
  const back = await call("POST", `/laptops/${held.id}/repaired`);
  assert.equal(back.status, 200);
  assert.equal((back.body as { status: string }).status, "assigned");

  const spare = (await call("POST", "/laptops", laptop())).body as { id: string };
  assert.equal((await call("POST", `/laptops/${spare.id}/repair`)).status, 200);
  const stock = await call("POST", `/laptops/${spare.id}/repaired`);
  assert.equal((stock.body as { status: string }).status, "in-stock");
});

test("Laptop: a retired laptop can't be changed and is deleted only once retired", async () => {
  const created = (await call("POST", "/laptops", laptop())).body as { id: string };
  assert.equal((await call("DELETE", `/laptops/${created.id}`)).status, 409);
  assert.equal((await call("POST", `/laptops/${created.id}/retire`)).status, 200);
  assert.equal((await call("PATCH", `/laptops/${created.id}`, { model: "Other" })).status, 409);
  assert.equal((await call("DELETE", `/laptops/${created.id}`)).status, 204);
});
