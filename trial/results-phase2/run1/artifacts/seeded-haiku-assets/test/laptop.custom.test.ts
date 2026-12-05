// Hand-written tests for Laptop's hooks (beforeCreate, beforeUpdate, beforeDelete) and the repaired effect.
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
const IT = { "x-user-id": "it-1", "x-user-role": "it" };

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
async function call(method: string, path: string, body?: unknown): Promise<{ status: number; body: any }> {
  const headers: Record<string, string> = { ...IT };
  if (body !== undefined) headers["content-type"] = "application/json";
  const r = await fetch(base + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await r.text();
  return { status: r.status, body: text ? JSON.parse(text) : undefined };
}

let seq = 0;
async function laptop(extra: Record<string, unknown> = {}): Promise<any> {
  seq += 1;
  const r = await call("POST", "/laptops", { serial: `LT${Date.now()}${seq}`, model: "ThinkPad X1", purchasedOn: "2026-01-01", warrantyEnds: "2028-01-01", ...extra });
  assert.equal(r.status, 201, JSON.stringify(r.body));
  return r.body;
}

async function person(): Promise<any> {
  const r = await call("POST", "/people", { fullName: "Ada Lovelace", email: `ada-${crypto.randomUUID()}@example.com`, department: "engineering" });
  assert.equal(r.status, 201, JSON.stringify(r.body));
  return r.body;
}

test("Laptop: the app starts with its hooks loaded", async () => {
  assert.equal((await call("GET", "/laptops")).status, 200);
});

test("Laptop: giving a laptop in stock to someone makes it assigned", async () => {
  const p = await person();
  const l = await laptop();
  assert.equal(l.status, "in-stock");
  const r = await call("PATCH", `/laptops/${l.id}`, { assignedToId: p.id });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.status, "assigned");
});

test("Laptop: nobody has more than two laptops", async () => {
  const p = await person();
  await laptop({ assignedToId: p.id });
  await laptop({ assignedToId: p.id });
  const r = await call("POST", "/laptops", { serial: `LT3${Date.now()}`, model: "ThinkPad X1", purchasedOn: "2026-01-01", warrantyEnds: "2028-01-01", assignedToId: p.id });
  assert.equal(r.status, 409);
});

test("Laptop: an unknown person is refused with 400", async () => {
  const r = await call("POST", "/laptops", { serial: `LT4${Date.now()}`, model: "ThinkPad X1", purchasedOn: "2026-01-01", warrantyEnds: "2028-01-01", assignedToId: "nobody-here" });
  assert.equal(r.status, 400);
});

test("Laptop: a laptop in repair keeps its person and returns to them", async () => {
  const p = await person();
  const l = await laptop({ assignedToId: p.id });
  assert.equal((await call("POST", `/laptops/${l.id}/repair`)).status, 200);
  const back = await call("POST", `/laptops/${l.id}/repaired`);
  assert.equal(back.status, 200, JSON.stringify(back.body));
  assert.equal(back.body.status, "assigned");
  assert.equal(back.body.assignedToId, p.id);
});

test("Laptop: a laptop in repair can't be given to anyone", async () => {
  const p = await person();
  const l = await laptop();
  assert.equal((await call("POST", `/laptops/${l.id}/repair`)).status, 200);
  const r = await call("PATCH", `/laptops/${l.id}`, { assignedToId: p.id });
  assert.equal(r.status, 409);
});

test("Laptop: a retired laptop is kept as it is and only a retired one is deleted", async () => {
  const l = await laptop();
  assert.equal((await call("DELETE", `/laptops/${l.id}`)).status, 409);
  const retired = await call("POST", `/laptops/${l.id}/retire`);
  assert.equal(retired.status, 200);
  assert.equal((await call("PATCH", `/laptops/${l.id}`, { model: "ThinkPad X2" })).status, 409);
  assert.equal((await call("DELETE", `/laptops/${l.id}`)).status, 204);
});
