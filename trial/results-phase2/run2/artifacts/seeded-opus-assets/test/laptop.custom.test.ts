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

export async function call(method: string, path: string, body?: unknown): Promise<{ status: number; body: any }> {
  const headers: Record<string, string> = { "x-user-id": "admin", "x-user-role": "it" };
  if (body !== undefined) headers["content-type"] = "application/json";
  const r = await fetch(base + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await r.text();
  return { status: r.status, body: text ? JSON.parse(text) : undefined };
}

let n = 0;
async function person(): Promise<string> {
  n++;
  const r = await call("POST", "/people", { fullName: "Ann Lee", email: `ann${n}@x.io`, department: "sales" });
  assert.equal(r.status, 201);
  return r.body.id;
}
function laptop(extra: Record<string, unknown> = {}) {
  n++;
  return { serial: `SER${n}X`, model: "ThinkPad", purchasedOn: "2024-01-01", warrantyEnds: "2027-01-01", ...extra };
}

test("Laptop: a purchase in the future is refused", async () => {
  const r = await call("POST", "/laptops", laptop({ purchasedOn: "2999-01-01", warrantyEnds: "2999-06-01" }));
  assert.equal(r.status, 400);
});

test("Laptop: giving one to a person makes it assigned and counts it", async () => {
  const p = await person();
  const r = await call("POST", "/laptops", laptop({ assignedToId: p }));
  assert.equal(r.status, 201);
  assert.equal(r.body.status, "assigned");
  assert.equal((await call("GET", `/people/${p}`)).body.laptopCount, 1);
});

test("Laptop: a third laptop is refused", async () => {
  const p = await person();
  assert.equal((await call("POST", "/laptops", laptop({ assignedToId: p }))).status, 201);
  assert.equal((await call("POST", "/laptops", laptop({ assignedToId: p }))).status, 201);
  assert.equal((await call("POST", "/laptops", laptop({ assignedToId: p }))).status, 409);
});

test("Laptop: repaired goes back to its person", async () => {
  const p = await person();
  const l = (await call("POST", "/laptops", laptop({ assignedToId: p }))).body;
  assert.equal((await call("POST", `/laptops/${l.id}/repair`)).body.status, "repair");
  const back = await call("POST", `/laptops/${l.id}/repaired`);
  assert.equal(back.status, 200);
  assert.equal(back.body.status, "assigned");
});

test("Laptop: only a retired laptop can be deleted, and a person with one can't be", async () => {
  const p = await person();
  const l = (await call("POST", "/laptops", laptop({ assignedToId: p }))).body;
  assert.equal((await call("DELETE", `/laptops/${l.id}`)).status, 409);
  assert.equal((await call("DELETE", `/people/${p}`)).status, 409);
});
