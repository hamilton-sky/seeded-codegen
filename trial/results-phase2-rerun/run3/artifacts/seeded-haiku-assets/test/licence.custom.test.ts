// Hand-written tests for Licence's hooks (beforeUpdate). seeded-codegen wrote this file once and never touches it
// again; the gate runs it (npm test).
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
  await db.$client.exec("TRUNCATE \"licences\", \"people\" CASCADE");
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
  const r = await call("POST", "/people", { fullName: "Ann Lee", email: `ann${Date.now()}${Math.floor(Math.random() * 1e6)}@x.io`, department: "sales" });
  return (r.body as { id: string }).id;
}

test("Licence: the app starts with its hooks loaded", async () => {
  assert.equal((await call("GET", "/licences")).status, 200);
});

test("Licence: the seat count may not go below the seats in use", async () => {
  const lic = (await call("POST", "/licences", { product: "Office", seats: 3 })).body as { id: string };
  for (const pid of [await person(), await person()]) {
    assert.equal((await call("POST", "/licence-seats", { licenceId: lic.id, personId: pid })).status, 201);
  }
  assert.equal((await call("PATCH", `/licences/${lic.id}`, { seats: 1 })).status, 409);
  assert.equal((await call("PATCH", `/licences/${lic.id}`, { seats: 2 })).status, 200);
});
