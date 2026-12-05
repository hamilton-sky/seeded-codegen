// Hand-written tests for Person's beforeDelete: someone who still has a laptop can't be removed.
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
  await db.$client.exec("TRUNCATE \"people\", \"laptops\" CASCADE");
});

/** Calls the app as IT staff and reads the JSON answer. */
export async function call(method: string, path: string, body?: unknown): Promise<{ status: number; body: any }> {
  const headers: Record<string, string> = { "x-user-id": "it-admin", "x-user-role": "it" };
  if (body !== undefined) headers["content-type"] = "application/json";
  const r = await fetch(base + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await r.text();
  return { status: r.status, body: text ? JSON.parse(text) : undefined };
}

test("Person: the app starts with its hooks loaded", async () => {
  assert.equal((await call("GET", "/people")).status, 200);
});

test("Person: someone with a laptop can't be removed; without one they can", async () => {
  const p = await call("POST", "/people", { fullName: "Ada Lovelace", email: "ada@example.com", department: "engineering" });
  assert.equal(p.status, 201);
  const l = await call("POST", "/laptops", { serial: "ADA0001", model: "MacBook Pro", purchasedOn: "2024-02-01", warrantyEnds: "2027-02-01", assignedToId: p.body.id });
  assert.equal(l.status, 201);
  const refused = await call("DELETE", `/people/${p.body.id}`);
  assert.equal(refused.status, 409);
  assert.equal(typeof refused.body.error, "string");
  await db.$client.exec("DELETE FROM \"laptops\"");
  assert.equal((await call("DELETE", `/people/${p.body.id}`)).status, 204);
});
