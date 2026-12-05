// Hand-written tests for Laptop's hooks and the repaired effect.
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
  await db.$client.exec("TRUNCATE \"laptops\", \"people\" CASCADE");
});

/** Calls the app as IT staff and reads the JSON answer. */
export async function call(method: string, path: string, body?: unknown): Promise<{ status: number; body: any }> {
  const headers: Record<string, string> = { "x-user-id": "it-admin", "x-user-role": "it" };
  if (body !== undefined) headers["content-type"] = "application/json";
  const r = await fetch(base + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await r.text();
  return { status: r.status, body: text ? JSON.parse(text) : undefined };
}

let n = 0;
async function person(): Promise<string> {
  n++;
  const r = await call("POST", "/people", { fullName: `Person ${n}`, email: `p${n}@example.com`, department: "sales" });
  assert.equal(r.status, 201);
  return r.body.id;
}

let s = 0;
function laptop(extra: Record<string, unknown> = {}) {
  s++;
  return { serial: `SER${1000 + s}`, model: "ThinkPad X1", purchasedOn: "2024-01-10", warrantyEnds: "2027-01-10", ...extra };
}

async function statusOf(id: string): Promise<string> {
  return (await call("GET", `/laptops/${id}`)).body.status;
}

test("Laptop: the app starts with its hooks loaded", async () => {
  assert.equal((await call("GET", "/laptops")).status, 200);
});

test("Laptop: a new laptop with nobody is in stock; with a person it is assigned and counted", async () => {
  const a = await call("POST", "/laptops", laptop());
  assert.equal(a.status, 201);
  assert.equal(await statusOf(a.body.id), "in-stock");
  const p = await person();
  const b = await call("POST", "/laptops", laptop({ assignedToId: p }));
  assert.equal(b.status, 201);
  assert.equal(await statusOf(b.body.id), "assigned");
  assert.equal((await call("GET", `/people/${p}`)).body.laptopCount, 1);
});

test("Laptop: a purchase in the future is a 400", async () => {
  const r = await call("POST", "/laptops", laptop({ purchasedOn: "2999-01-01", warrantyEnds: "2999-06-01" }));
  assert.equal(r.status, 400);
});

test("Laptop: an unknown person is a 400, a third laptop a 409", async () => {
  assert.equal((await call("POST", "/laptops", laptop({ assignedToId: "nobody" }))).status, 400);
  const p = await person();
  assert.equal((await call("POST", "/laptops", laptop({ assignedToId: p }))).status, 201);
  assert.equal((await call("POST", "/laptops", laptop({ assignedToId: p }))).status, 201);
  const third = await call("POST", "/laptops", laptop());
  assert.equal(third.status, 201);
  assert.equal((await call("PATCH", `/laptops/${third.body.id}`, { assignedToId: p })).status, 409);
});

test("Laptop: giving a stocked laptop assigns it; repair and back returns it to its person", async () => {
  const p = await person();
  const l = await call("POST", "/laptops", laptop());
  const g = await call("PATCH", `/laptops/${l.body.id}`, { assignedToId: p });
  assert.equal(g.status, 200);
  assert.equal(await statusOf(l.body.id), "assigned");
  assert.equal((await call("POST", `/laptops/${l.body.id}/repair`)).status, 200);
  assert.equal(await statusOf(l.body.id), "repair");
  const other = await person();
  assert.equal((await call("PATCH", `/laptops/${l.body.id}`, { assignedToId: other })).status, 409);
  const back = await call("POST", `/laptops/${l.body.id}/repaired`);
  assert.equal(back.status, 200);
  assert.equal(await statusOf(l.body.id), "assigned");
});

test("Laptop: a stocked laptop back from repair is in stock", async () => {
  const l = await call("POST", "/laptops", laptop());
  assert.equal((await call("POST", `/laptops/${l.body.id}/repair`)).status, 200);
  assert.equal((await call("POST", `/laptops/${l.body.id}/repaired`)).status, 200);
  assert.equal(await statusOf(l.body.id), "in-stock");
});

test("Laptop: only a retired laptop is deleted, and a retired one can't be changed", async () => {
  const l = await call("POST", "/laptops", laptop());
  assert.equal((await call("DELETE", `/laptops/${l.body.id}`)).status, 409);
  assert.equal((await call("POST", `/laptops/${l.body.id}/retire`)).status, 200);
  assert.equal((await call("PATCH", `/laptops/${l.body.id}`, { model: "Other model" })).status, 409);
  assert.equal((await call("DELETE", `/laptops/${l.body.id}`)).status, 204);
});
