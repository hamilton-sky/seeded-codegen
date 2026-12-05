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

export async function call(method: string, path: string, body?: unknown): Promise<{ status: number; body: any }> {
  const headers: Record<string, string> = { "x-user-id": "admin", "x-user-role": "it" };
  if (body !== undefined) headers["content-type"] = "application/json";
  const r = await fetch(base + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await r.text();
  return { status: r.status, body: text ? JSON.parse(text) : undefined };
}

test("Person: someone without a laptop can be removed", async () => {
  const p = (await call("POST", "/people", { fullName: "Cy Dee", email: "cy@x.io", department: "operations" })).body;
  assert.equal((await call("DELETE", `/people/${p.id}`)).status, 204);
});

test("Person: someone who still has a laptop can't be removed", async () => {
  const p = (await call("POST", "/people", { fullName: "Di Eve", email: "di@x.io", department: "engineering" })).body;
  const l = await call("POST", "/laptops", { serial: "ABCD1", model: "MacBook", purchasedOn: "2024-01-01", warrantyEnds: "2027-01-01", assignedToId: p.id });
  assert.equal(l.status, 201);
  assert.equal((await call("DELETE", `/people/${p.id}`)).status, 409);
});
