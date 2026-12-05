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
  await db.$client.exec("TRUNCATE \"laptops\", \"people\" CASCADE");
});

const IT = { "x-user-id": "it-1", "x-user-role": "it" };

/** Calls the app as IT staff and reads the JSON answer. */
export async function call(method: string, path: string, body?: unknown): Promise<{ status: number; body: unknown }> {
  const r = await fetch(base + path, {
    method,
    headers: body === undefined ? IT : { ...IT, "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await r.text();
  return { status: r.status, body: text ? JSON.parse(text) : undefined };
}

async function person(): Promise<string> {
  seq++;
  const r = await call("POST", "/people", { fullName: "Ann Lee", email: `ann${seq}@example.com`, department: "sales" });
  assert.equal(r.status, 201);
  return (r.body as { id: string }).id;
}

function laptopBody(extra: Record<string, unknown> = {}) {
  seq++;
  return { serial: `SN${1000 + seq}`, model: "ThinkPad T14", purchasedOn: "2026-01-10", warrantyEnds: "2029-01-10", ...extra };
}

test("Laptop: the app starts with its hooks loaded", async () => {
  assert.equal((await call("GET", "/laptops")).status, 200);
});

test("Laptop: given out on create, it is assigned and counts on the person", async () => {
  const p = await person();
  const r = await call("POST", "/laptops", laptopBody({ assignedToId: p }));
  assert.equal(r.status, 201);
  assert.equal((r.body as { status: string }).status, "assigned");
  const who = await call("GET", `/people/${p}`);
  assert.equal((who.body as { laptopCount: number }).laptopCount, 1);
});

test("Laptop: a third laptop for one person is refused with 409", async () => {
  const p = await person();
  for (let i = 0; i < 2; i++) assert.equal((await call("POST", "/laptops", laptopBody({ assignedToId: p }))).status, 201);
  assert.equal((await call("POST", "/laptops", laptopBody({ assignedToId: p }))).status, 409);
});

test("Laptop: sent to repair keeps its person, and comes back to them", async () => {
  const p = await person();
  const made = await call("POST", "/laptops", laptopBody({ assignedToId: p }));
  const id = (made.body as { id: string }).id;
  assert.equal((await call("POST", `/laptops/${id}/repair`)).status, 200);
  const back = await call("POST", `/laptops/${id}/repaired`);
  assert.equal(back.status, 200);
  assert.equal((back.body as { status: string }).status, "assigned");
  assert.equal((back.body as { assignedToId: string }).assignedToId, p);
});

test("Laptop: a laptop in repair can't be given to anyone", async () => {
  const p = await person();
  const made = await call("POST", "/laptops", laptopBody());
  const id = (made.body as { id: string }).id;
  assert.equal((await call("POST", `/laptops/${id}/repair`)).status, 200);
  assert.equal((await call("PATCH", `/laptops/${id}`, { assignedToId: p })).status, 409);
});

test("Laptop: retired is kept as it is and only a retired laptop can be deleted", async () => {
  const made = await call("POST", "/laptops", laptopBody());
  const id = (made.body as { id: string }).id;
  assert.equal((await call("DELETE", `/laptops/${id}`)).status, 409);
  const retired = await call("POST", `/laptops/${id}/retire`);
  assert.equal((retired.body as { status: string }).status, "retired");
  assert.equal((await call("PATCH", `/laptops/${id}`, { model: "ThinkPad X1" })).status, 409);
  assert.equal((await call("DELETE", `/laptops/${id}`)).status, 204);
});
