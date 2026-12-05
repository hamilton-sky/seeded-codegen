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

const IT = { "x-user-id": "it-1", "x-user-role": "it" };

/** Calls the app and reads the JSON answer. */
export async function call(method: string, path: string, body?: unknown): Promise<{ status: number; body: unknown }> {
  const r = await fetch(base + path, {
    method,
    headers: body === undefined ? IT : { ...IT, "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await r.text();
  return { status: r.status, body: text ? JSON.parse(text) : undefined };
}

test("Person: the app starts with its hooks loaded", async () => {
  assert.equal((await call("GET", "/people")).status, 200);
});

test("Person: someone who still has a laptop can't be removed", async () => {
  const p = await call("POST", "/people", { fullName: "Ann Lee", email: "ann@example.com", department: "sales" });
  const id = (p.body as { id: string }).id;
  const made = await call("POST", "/laptops", { serial: "SN0001", model: "ThinkPad T14", purchasedOn: "2026-01-10", warrantyEnds: "2029-01-10", assignedToId: id });
  assert.equal(made.status, 201);
  assert.equal((await call("DELETE", `/people/${id}`)).status, 409);
});

test("Person: someone with no laptop can be removed", async () => {
  const p = await call("POST", "/people", { fullName: "Bo Chan", email: "bo@example.com", department: "finance" });
  assert.equal((await call("DELETE", `/people/${(p.body as { id: string }).id}`)).status, 204);
});
