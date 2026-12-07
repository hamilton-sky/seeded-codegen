// Hand-written tests for Proposal's hooks (beforeCreate, beforeUpdate, beforeDelete). seeded-codegen wrote this file once and never touches it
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
  await db.$client.exec("TRUNCATE \"proposals\" CASCADE");
});

/** Calls the app and reads the JSON answer. */
export async function call(method: string, path: string, body?: unknown, headers: Record<string, string> = {}): Promise<{ status: number; body: unknown }> {
  const r = await fetch(base + path, { method, headers: { ...(body === undefined ? {} : { "content-type": "application/json" }), ...headers }, body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await r.text();
  return { status: r.status, body: text ? JSON.parse(text) : undefined };
}

const ann = { "x-user-id": "ann" };
const summary = "x".repeat(200);

test("Proposal: the app starts with its hooks loaded", async () => {
  assert.equal((await call("GET", "/proposals")).status, 200);
});

test("Proposal: the applicant may change and delete a draft only", async () => {
  const org = await call("POST", "/organisations", { name: `Org ${Date.now()}-${Math.random()}` });
  assert.equal(org.status, 201);
  const created = await call("POST", "/proposals", { title: "A fine project", summary, amountRequested: 5000, organisationId: (org.body as { id: string }).id }, ann);
  assert.equal(created.status, 201);
  const id = (created.body as { id: string }).id;

  assert.equal((await call("PATCH", `/proposals/${id}`, { title: "A better project" }, ann)).status, 200);
  assert.equal((await call("POST", `/proposals/${id}/submit`, undefined, ann)).status, 200);
  assert.equal((await call("PATCH", `/proposals/${id}`, { title: "Too late" }, ann)).status, 409);
  assert.equal((await call("DELETE", `/proposals/${id}`, undefined, ann)).status, 409);
});
