// Hand-written tests for Review's hooks (beforeCreate, beforeUpdate). seeded-codegen wrote this file once and never touches it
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
  await db.$client.exec("TRUNCATE \"reviews\" CASCADE");
});

/** Calls the app and reads the JSON answer. */
export async function call(method: string, path: string, body?: unknown, headers: Record<string, string> = {}): Promise<{ status: number; body: unknown }> {
  const r = await fetch(base + path, { method, headers: { ...(body === undefined ? {} : { "content-type": "application/json" }), ...headers }, body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await r.text();
  return { status: r.status, body: text ? JSON.parse(text) : undefined };
}

const chair = { "x-user-id": "chair", "x-user-role": "chair" };
const ann = { "x-user-id": "ann" };
const rev = { "x-user-id": "rev-review-test", "x-user-role": "reviewer" };

test("Review: the app starts with its hooks loaded", async () => {
  assert.equal((await call("GET", "/reviews")).status, 200);
});

test("Review: a score cannot be moved to another application", async () => {
  const org = await call("POST", "/organisations", { name: `Org ${Date.now()}-${Math.random()}` });
  const p = await call("POST", "/proposals", { title: "A fine project", summary: "x".repeat(200), amountRequested: 5000, organisationId: (org.body as { id: string }).id }, ann);
  const proposalId = (p.body as { id: string }).id;
  await call("POST", `/proposals/${proposalId}/submit`, undefined, ann);
  await call("POST", `/proposals/${proposalId}/review`, undefined, chair);

  const created = await call("POST", "/reviews", { score: 6, proposalId }, rev);
  assert.equal(created.status, 201);
  const id = (created.body as { id: string }).id;

  assert.equal((await call("PATCH", `/reviews/${id}`, { proposalId: "some-other-application" }, rev)).status, 409);
  assert.equal((await call("PATCH", `/reviews/${id}`, { score: 9 }, rev)).status, 200);
});
