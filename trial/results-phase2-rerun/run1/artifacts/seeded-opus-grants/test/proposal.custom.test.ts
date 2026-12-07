// Hand-written tests for Proposal's hooks (beforeCreate, beforeUpdate, beforeDelete) and the fund effect.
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

async function makeProposal(orgId: string, user = "alice"): Promise<string> {
  const r = await as(user, undefined, "POST", "/proposals", { organisationId: orgId, title: "Community mural", summary: "x".repeat(250), amountRequested: "5000.00" });
  assert.equal(r.status, 201, JSON.stringify(r.body));
  return r.body.id;
}

test("Proposal: the app starts with its hooks loaded", async () => {
  assert.equal((await call("GET", "/proposals")).status, 200);
});

test("Proposal: a new application is a draft with no average score", async () => {
  const org = await makeOrg();
  const id = await makeProposal(org);
  const r = await as("alice", undefined, "GET", `/proposals/${id}`);
  assert.equal(r.body.status, "draft");
  assert.equal(r.body.averageScore ?? null, null);
});

test("Proposal: the applicant changes a draft but not a submitted application", async () => {
  const org = await makeOrg();
  const id = await makeProposal(org);
  assert.equal((await as("alice", undefined, "PATCH", `/proposals/${id}`, { title: "Community mural 2" })).status, 200);
  assert.equal((await as("alice", undefined, "POST", `/proposals/${id}/submit`)).status, 200);
  const r = await as("alice", undefined, "PATCH", `/proposals/${id}`, { title: "Changed after submit" });
  assert.equal(r.status, 409);
  assert.equal(typeof r.body.error, "string");
});

test("Proposal: only a draft can be deleted", async () => {
  const org = await makeOrg();
  const draft = await makeProposal(org);
  assert.equal((await as("alice", undefined, "DELETE", `/proposals/${draft}`)).status, 204);
  const sent = await makeProposal(org);
  assert.equal((await as("alice", undefined, "POST", `/proposals/${sent}/submit`)).status, 200);
  assert.equal((await as("alice", undefined, "DELETE", `/proposals/${sent}`)).status, 409);
});

test("Proposal: funding needs an average of at least 7; declining does not", async () => {
  const applicantOrg = await makeOrg();
  const reviewerOrg = await makeOrg();
  const names: string[] = [];
  for (let i = 0; i < 3; i++) {
    const userName = `rev-${uid()}`;
    names.push(userName);
    const r = await as("chair1", "chair", "POST", "/reviewers", { userName, fullName: `Reviewer ${i}`, organisationId: reviewerOrg });
    assert.equal(r.status, 201, JSON.stringify(r.body));
  }
  const id = await makeProposal(applicantOrg);
  assert.equal((await as("alice", undefined, "POST", `/proposals/${id}/submit`)).status, 200);
  assert.equal((await as("chair1", "chair", "POST", `/proposals/${id}/review`)).status, 200);
  for (const [i, n] of names.entries()) {
    const r = await as(n, "reviewer", "POST", "/reviews", { proposalId: id, score: [6, 7, 7][i] });
    assert.equal(r.status, 201, JSON.stringify(r.body));
  }
  const got = await as("alice", undefined, "GET", `/proposals/${id}`);
  assert.equal(got.body.averageScore, 6.67);
  assert.equal((await as("chair1", "chair", "POST", `/proposals/${id}/fund`)).status, 409);
  const declined = await as("chair1", "chair", "POST", `/proposals/${id}/decline`);
  assert.equal(declined.status, 200);
  assert.equal(declined.body.status, "declined");
});
