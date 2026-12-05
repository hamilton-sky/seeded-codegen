// Hand-written tests for Licence's hooks (beforeUpdate).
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
  await db.$client.exec("TRUNCATE \"licences\" CASCADE");
});

/** Calls the app as IT staff and reads the JSON answer. */
async function call(method: string, path: string, body?: unknown): Promise<{ status: number; body: any }> {
  const headers: Record<string, string> = { ...IT };
  if (body !== undefined) headers["content-type"] = "application/json";
  const r = await fetch(base + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await r.text();
  return { status: r.status, body: text ? JSON.parse(text) : undefined };
}

async function person(): Promise<any> {
  const r = await call("POST", "/people", { fullName: "Ada Lovelace", email: `ada-${crypto.randomUUID()}@example.com`, department: "engineering" });
  assert.equal(r.status, 201, JSON.stringify(r.body));
  return r.body;
}

test("Licence: the app starts with its hooks loaded", async () => {
  assert.equal((await call("GET", "/licences")).status, 200);
});

test("Licence: the seat count may not go below the seats in use", async () => {
  const lic = await call("POST", "/licences", { product: "Office suite", seats: 2 });
  assert.equal(lic.status, 201, JSON.stringify(lic.body));
  const p1 = await person();
  const p2 = await person();
  assert.equal((await call("POST", "/licence-seats", { licenceId: lic.body.id, personId: p1.id })).status, 201);
  assert.equal((await call("POST", "/licence-seats", { licenceId: lic.body.id, personId: p2.id })).status, 201);
  assert.equal((await call("PATCH", `/licences/${lic.body.id}`, { seats: 1 })).status, 409);
  assert.equal((await call("PATCH", `/licences/${lic.body.id}`, { seats: 2 })).status, 200);
});
