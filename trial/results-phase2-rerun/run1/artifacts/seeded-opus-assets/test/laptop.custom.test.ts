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
  await db.$client.exec('TRUNCATE "laptops", "licence_seats", "people" CASCADE');
});

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Body = any;

/** Calls the app as IT staff and reads the JSON answer. */
export async function call(method: string, path: string, body?: unknown): Promise<{ status: number; body: Body }> {
  const headers: Record<string, string> = { "x-user-id": "it-admin", "x-user-role": "it" };
  if (body !== undefined) headers["content-type"] = "application/json";
  const r = await fetch(base + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await r.text();
  return { status: r.status, body: text ? JSON.parse(text) : undefined };
}

let n = 0;
async function person(): Promise<string> {
  n++;
  const r = await call("POST", "/people", { fullName: `Person ${n}`, email: `p${n}-${Date.now()}@example.com`, department: "sales" });
  assert.equal(r.status, 201);
  return r.body.id;
}
async function laptop(extra: Record<string, unknown> = {}): Promise<Body> {
  n++;
  return call("POST", "/laptops", { serial: `SER${n}X${Date.now() % 100000}`, model: "ThinkPad X1", purchasedOn: "2024-01-10", warrantyEnds: "2027-01-10", ...extra });
}

test("Laptop: the app starts with its hooks loaded", async () => {
  assert.equal((await call("GET", "/laptops")).status, 200);
});

test("Laptop: a new laptop with a person is assigned and counted", async () => {
  const p = await person();
  const r = await laptop({ assignedToId: p });
  assert.equal(r.status, 201);
  assert.equal(r.body.status, "assigned");
  assert.equal((await call("GET", `/people/${p}`)).body.laptopCount, 1);
});

test("Laptop: a new laptop with nobody is in stock", async () => {
  const r = await laptop();
  assert.equal(r.status, 201);
  assert.equal(r.body.status, "in-stock");
});

test("Laptop: an unknown person is a 400", async () => {
  const r = await laptop({ assignedToId: "nobody" });
  assert.equal(r.status, 400);
});

test("Laptop: a purchase in the future is a 400", async () => {
  const r = await laptop({ purchasedOn: "2999-01-01", warrantyEnds: "2999-06-01" });
  assert.equal(r.status, 400);
});

test("Laptop: giving and taking back moves the status", async () => {
  const p = await person();
  const l = (await laptop()).body;
  const g = await call("PATCH", `/laptops/${l.id}`, { assignedToId: p });
  assert.equal(g.status, 200);
  assert.equal(g.body.status, "assigned");
  const t = await call("PATCH", `/laptops/${l.id}`, { assignedToId: null });
  assert.equal(t.status, 200);
  assert.equal(t.body.status, "in-stock");
  assert.equal((await call("GET", `/people/${p}`)).body.laptopCount, 0);
});

test("Laptop: back from repair it returns to its person, or to stock", async () => {
  const p = await person();
  const a = (await laptop({ assignedToId: p })).body;
  assert.equal((await call("POST", `/laptops/${a.id}/repair`)).body.status, "repair");
  const back = await call("POST", `/laptops/${a.id}/repaired`);
  assert.equal(back.status, 200);
  assert.equal(back.body.status, "assigned");
  assert.equal(back.body.assignedToId, p);

  const s = (await laptop()).body;
  await call("POST", `/laptops/${s.id}/repair`);
  assert.equal((await call("POST", `/laptops/${s.id}/repaired`)).body.status, "in-stock");
});

test("Laptop: a laptop in repair can't be given to anyone", async () => {
  const p = await person();
  const l = (await laptop()).body;
  await call("POST", `/laptops/${l.id}/repair`);
  assert.equal((await call("PATCH", `/laptops/${l.id}`, { assignedToId: p })).status, 409);
});

test("Laptop: a retired laptop can't be changed or given out, and only it can be deleted", async () => {
  const p = await person();
  const l = (await laptop()).body;
  assert.equal((await call("DELETE", `/laptops/${l.id}`)).status, 409);
  assert.equal((await call("POST", `/laptops/${l.id}/retire`)).status, 200);
  assert.equal((await call("PATCH", `/laptops/${l.id}`, { model: "Other model" })).status, 409);
  assert.equal((await call("PATCH", `/laptops/${l.id}`, { assignedToId: p })).status, 409);
  assert.equal((await call("DELETE", `/laptops/${l.id}`)).status, 204);
});
