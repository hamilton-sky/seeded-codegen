// Hand-written tests for Review's hooks (beforeCreate, afterCreate, afterUpdate, beforeDelete).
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
export async function call(method: string, path: string, body?: unknown): Promise<{ status: number; body: unknown }> {
  return as(undefined, undefined, method, path, body);
}

async function as(user: string | undefined, role: string | undefined, method: string, path: string, body?: unknown): Promise<{ status: number; body: any }> {
  const headers: Record<string, string> = {};
  if (body !== undefined) headers["content-type"] = "application/json";
  if (user) headers["x-user-id"] = user;
  if (role) headers["x-user-role"] = role;
  const r = await fetch(base + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await r.text();
  return { status: r.status, body: text ? JSON.parse(text) : undefined };
}

const uid = () => Math.random().toString(36).slice(2, 10);

async function makeOrg(): Promise<string> {
  const r = await as(undefined, undefined, "POST", "/organisations", { name: `Org ${uid()}` });
  assert.equal(r.status, 201);
  return r.body.id;
}

async function makeReviewer(orgId: string): Promise<string> {
  const userName = `rev-${uid()}`;
  const r = await as("chair1", "chair", "POST", "/reviewers", { userName, fullName: "A Reviewer", organisationId: orgId });
  assert.equal(r.status, 201, JSON.stringify(r.body));
  return userName;
}

async function proposalInReview(orgId: string): Promise<string> {
  const r = await as("alice", undefined, "POST", "/proposals", { organisationId: orgId, title: "Youth theatre", summary: "y".repeat(250), amountRequested: "12000.50" });
  assert.equal(r.status, 201, JSON.stringify(r.body));
  assert.equal((await as("alice", undefined, "POST", `/proposals/${r.body.id}/submit`)).status, 200);
  assert.equal((await as("chair1", "chair", "POST", `/proposals/${r.body.id}/review`)).status, 200);
  return r.body.id;
}

test("Review: the app starts with its hooks loaded", async () => {
  assert.equal((await call("GET", "/reviews")).status, 200);
});

test("Review: a reviewer not on the list is refused with 403", async () => {
  const id = await proposalInReview(await makeOrg());
  const r = await as(`stranger-${uid()}`, "reviewer", "POST", "/reviews", { proposalId: id, score: 8 });
  assert.equal(r.status, 403);
  assert.equal((await as("alice", undefined, "GET", `/proposals/${id}/reviews`)).body.length, 0);
});

test("Review: a reviewer can't score their own organisation's application", async () => {
  const org = await makeOrg();
  const reviewer = await makeReviewer(org);
  const id = await proposalInReview(org);
  const r = await as(reviewer, "reviewer", "POST", "/reviews", { proposalId: id, score: 9 });
  assert.equal(r.status, 403);
  assert.equal(typeof r.body.error, "string");
});

test("Review: a second score from the same reviewer is 409", async () => {
  const reviewer = await makeReviewer(await makeOrg());
  const id = await proposalInReview(await makeOrg());
  assert.equal((await as(reviewer, "reviewer", "POST", "/reviews", { proposalId: id, score: 8 })).status, 201);
  assert.equal((await as(reviewer, "reviewer", "POST", "/reviews", { proposalId: id, score: 5 })).status, 409);
});

test("Review: the average score follows create, change and delete", async () => {
  const revOrg = await makeOrg();
  const a = await makeReviewer(revOrg);
  const b = await makeReviewer(revOrg);
  const id = await proposalInReview(await makeOrg());
  const ra = await as(a, "reviewer", "POST", "/reviews", { proposalId: id, score: 8 });
  assert.equal(ra.status, 201);
  const rb = await as(b, "reviewer", "POST", "/reviews", { proposalId: id, score: 5 });
  assert.equal(rb.status, 201);
  assert.equal((await as("alice", undefined, "GET", `/proposals/${id}`)).body.averageScore, 6.5);
  assert.equal((await as(b, "reviewer", "PATCH", `/reviews/${rb.body.id}`, { score: 9 })).status, 200);
  assert.equal((await as("alice", undefined, "GET", `/proposals/${id}`)).body.averageScore, 8.5);
  assert.equal((await as(a, "reviewer", "DELETE", `/reviews/${ra.body.id}`)).status, 204);
  assert.equal((await as("alice", undefined, "GET", `/proposals/${id}`)).body.averageScore, 9);
  assert.equal((await as(b, "reviewer", "DELETE", `/reviews/${rb.body.id}`)).status, 204);
  assert.equal((await as("alice", undefined, "GET", `/proposals/${id}`)).body.averageScore ?? null, null);
});
