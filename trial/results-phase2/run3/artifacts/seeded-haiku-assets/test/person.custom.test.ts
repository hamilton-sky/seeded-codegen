// Hand-written tests for Person's hooks (beforeDelete). seeded-codegen wrote this file once and never touches it
// again; the gate runs it (npm test). The generated tests in test/app.test.ts only assert what no hook can change
// (every server-set and defaulted field is treated as hook-settable, because hookSets is absent): pin here what your hooks do.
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
  await db.$client.exec("TRUNCATE \"people\", \"laptops\" CASCADE");
});

/** Calls the app as IT staff and reads the JSON answer. */
export async function call(method: string, path: string, body?: unknown): Promise<{ status: number; body: unknown }> {
  const headers: Record<string, string> = { "x-user-id": "it-test", "x-user-role": "it" };
  if (body !== undefined) headers["content-type"] = "application/json";
  const r = await fetch(base + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await r.text();
  return { status: r.status, body: text ? JSON.parse(text) : undefined };
}

test("Person: the app starts with its hooks loaded", async () => {
  assert.equal((await call("GET", "/people")).status, 200);
});

test("Person: a person who still has a laptop can't be deleted (409)", async () => {
  const p = (await call("POST", "/people", { fullName: "Ann Lee", email: `ann${++seq}@x.io`, department: "finance" })).body as { id: string };
  const made = await call("POST", "/laptops", {
    serial: `SN${seq}ABCD`, model: "ThinkPad", purchasedOn: "2025-01-10", warrantyEnds: "2028-01-10", assignedToId: p.id,
  });
  assert.equal(made.status, 201);
  assert.equal((await call("DELETE", `/people/${p.id}`)).status, 409);
});

test("Person: a person with no laptop can be deleted (204)", async () => {
  const p = (await call("POST", "/people", { fullName: "Bo Chen", email: `bo${++seq}@x.io`, department: "sales" })).body as { id: string };
  assert.equal((await call("DELETE", `/people/${p.id}`)).status, 204);
});
