// Hand-written tests for Person's hooks (beforeDelete).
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
  await db.$client.exec("TRUNCATE \"people\" CASCADE");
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

test("Person: the app starts with its hooks loaded", async () => {
  assert.equal((await call("GET", "/people")).status, 200);
});

test("Person: a person who still has a laptop can't be removed", async () => {
  const p = await person();
  const l = await call("POST", "/laptops", { serial: `PT${Date.now()}`, model: "ThinkPad X1", purchasedOn: "2026-01-01", warrantyEnds: "2028-01-01", assignedToId: p.id });
  assert.equal(l.status, 201, JSON.stringify(l.body));
  assert.equal((await call("DELETE", `/people/${p.id}`)).status, 409);
});

test("Person: a person with no laptop is removed", async () => {
  const p = await person();
  assert.equal((await call("DELETE", `/people/${p.id}`)).status, 204);
});
