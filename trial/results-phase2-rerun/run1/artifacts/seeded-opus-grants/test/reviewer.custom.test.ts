// Hand-written tests for Reviewer's hooks (beforeDelete).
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

async function makeReviewer(orgId: string): Promise<{ id: string; userName: string }> {
  const userName = `rev-${uid()}`;
  const r = await as("chair1", "chair", "POST", "/reviewers", { userName, fullName: "A Reviewer", organisationId: orgId });
  assert.equal(r.status, 201, JSON.stringify(r.body));
  return { id: r.body.id, userName };
}

test("Reviewer: the app starts with its hooks loaded", async () => {
  assert.equal((await call("GET", "/reviewers")).status, 200);
});

test("Reviewer: one who has scored nothing can be removed", async () => {
  const rev = await makeReviewer(await makeOrg());
  assert.equal((await as("chair1", "chair", "DELETE", `/reviewers/${rev.id}`)).status, 204);
});

test("Reviewer: one who has scored can't be removed", async () => {
  const rev = await makeReviewer(await makeOrg());
  const org = await makeOrg();
  const p = await as("alice", undefined, "POST", "/proposals", { organisationId: org, title: "River clean-up", summary: "z".repeat(250), amountRequested: "2000.00" });
  assert.equal(p.status, 201, JSON.stringify(p.body));
  assert.equal((await as("alice", undefined, "POST", `/proposals/${p.body.id}/submit`)).status, 200);
  assert.equal((await as("chair1", "chair", "POST", `/proposals/${p.body.id}/review`)).status, 200);
  assert.equal((await as(rev.userName, "reviewer", "POST", "/reviews", { proposalId: p.body.id, score: 7 })).status, 201);
  const r = await as("chair1", "chair", "DELETE", `/reviewers/${rev.id}`);
  assert.equal(r.status, 409);
  assert.equal(typeof r.body.error, "string");
});
