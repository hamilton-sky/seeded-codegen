// Hand-written tests for Person's hooks (beforeDelete). seeded-codegen wrote this file once and never touches it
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
  await db.$client.exec("TRUNCATE \"people\" CASCADE");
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
  const r = await call("POST", "/people", { fullName: "Ann Lee", email: `ann${Date.now()}${Math.floor(Math.random() * 1e6)}@x.io`, department: "finance" });
  return (r.body as { id: string }).id;
}

test("Person: the app starts with its hooks loaded", async () => {
  assert.equal((await call("GET", "/people")).status, 200);
});

test("Person: someone who still has a laptop can't be deleted", async () => {
  const pid = await person();
  const r = await call("POST", "/laptops", { serial: `SN${Date.now()}`, model: "ThinkPad", purchasedOn: "2026-01-10", warrantyEnds: "2029-01-10", assignedToId: pid });
  assert.equal(r.status, 201);
  assert.equal((await call("DELETE", `/people/${pid}`)).status, 409);
});

test("Person: someone with no laptop can be deleted", async () => {
  const pid = await person();
  assert.equal((await call("DELETE", `/people/${pid}`)).status, 204);
});
