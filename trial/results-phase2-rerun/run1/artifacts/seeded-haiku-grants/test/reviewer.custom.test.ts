// Hand-written tests for Reviewer's hooks (beforeDelete). seeded-codegen wrote this file once and never touches it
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
  await db.$client.exec("TRUNCATE \"reviewers\" CASCADE");
});

/** Calls the app and reads the JSON answer. */
export async function call(method: string, path: string, body?: unknown, headers: Record<string, string> = {}): Promise<{ status: number; body: unknown }> {
  const r = await fetch(base + path, { method, headers: { ...(body === undefined ? {} : { "content-type": "application/json" }), ...headers }, body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await r.text();
  return { status: r.status, body: text ? JSON.parse(text) : undefined };
}

const chair = { "x-user-id": "chair", "x-user-role": "chair" };
const ann = { "x-user-id": "ann" };

test("Reviewer: the app starts with its hooks loaded", async () => {
  assert.equal((await call("GET", "/reviewers")).status, 200);
});

test("Reviewer: a reviewer with no scores can be removed", async () => {
  const org = await call("POST", "/organisations", { name: `Org ${Date.now()}-${Math.random()}` });
  const userName = `rev-free-${Date.now()}`;
  const rev = await call("POST", "/reviewers", { userName, fullName: "Free Reviewer", organisationId: (org.body as { id: string }).id }, chair);
  assert.equal(rev.status, 201);
  assert.equal((await call("DELETE", `/reviewers/${(rev.body as { id: string }).id}`, undefined, chair)).status, 204);
});

test("Reviewer: a reviewer who has scored cannot be removed", async () => {
  const org = await call("POST", "/organisations", { name: `Org ${Date.now()}-${Math.random()}` });
  const organisationId = (org.body as { id: string }).id;
  const userName = `rev-scored-${Date.now()}`;
  const rev = await call("POST", "/reviewers", { userName, fullName: "Scoring Reviewer", organisationId }, chair);
  assert.equal(rev.status, 201);

  const p = await call("POST", "/proposals", { title: "A fine project", summary: "x".repeat(200), amountRequested: 5000, organisationId }, ann);
  const proposalId = (p.body as { id: string }).id;
  await call("POST", `/proposals/${proposalId}/submit`, undefined, ann);
  await call("POST", `/proposals/${proposalId}/review`, undefined, chair);
  assert.equal((await call("POST", "/reviews", { score: 7, proposalId }, { "x-user-id": userName, "x-user-role": "reviewer" })).status, 201);

  assert.equal((await call("DELETE", `/reviewers/${(rev.body as { id: string }).id}`, undefined, chair)).status, 409);
});
