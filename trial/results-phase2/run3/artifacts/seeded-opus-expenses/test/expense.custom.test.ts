// Hand-written tests for Expense's hooks and transition effects.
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
  await db.$client.exec("TRUNCATE \"cost_centres\" CASCADE");
  await db.$client.exec("TRUNCATE \"expenses\" CASCADE");
});

/** Calls the app and reads the JSON answer. */
export async function call(method: string, path: string, body?: unknown, headers: Record<string, string> = {}): Promise<{ status: number; body: any }> {
  const h: Record<string, string> = { ...headers };
  if (body !== undefined) h["content-type"] = "application/json";
  const r = await fetch(base + path, { method, headers: h, body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await r.text();
  return { status: r.status, body: text ? JSON.parse(text) : undefined };
}

const finance = { "x-user-id": "fran", "x-user-role": "finance" };
const alice = { "x-user-id": "alice" };
const bob = { "x-user-id": "bob" };
const manager = { "x-user-id": "mona", "x-user-role": "manager" };

async function centre(budget = 1000): Promise<string> {
  const r = await call("POST", "/cost-centres", { code: "CC-104", name: "Travel", budget }, finance);
  assert.equal(r.status, 201);
  return r.body.id;
}

function expense(costCentreId: string, amount = 20) {
  return { costCentreId, description: "Train ticket", category: "travel", amount, spentOn: "2025-01-15" };
}

test("Expense: the app starts with its hooks loaded", async () => {
  assert.equal((await call("GET", "/expenses")).status, 200);
});

test("Expense: the claimant is the caller; future days and part cents are 400", async () => {
  const cc = await centre();
  const r = await call("POST", "/expenses", { ...expense(cc), claimantId: "mallory" }, alice);
  assert.equal(r.status, 201);
  assert.equal(r.body.claimantId, "alice");
  assert.equal(r.body.approvedBy, null);
  const future = new Date(Date.now() + 3 * 86400000).toISOString().slice(0, 10);
  assert.equal((await call("POST", "/expenses", { ...expense(cc), spentOn: future }, alice)).status, 400);
  assert.equal((await call("POST", "/expenses", expense(cc, 12.345), alice)).status, 400);
});

test("Expense: only the owner changes or deletes, only while a draft", async () => {
  const cc = await centre();
  const id = (await call("POST", "/expenses", expense(cc), alice)).body.id;
  assert.equal((await call("PATCH", `/expenses/${id}`, { description: "Bus ticket" }, bob)).status, 403);
  assert.equal((await call("DELETE", `/expenses/${id}`, undefined, bob)).status, 403);
  assert.equal((await call("PATCH", `/expenses/${id}`, { description: "Bus ticket" }, alice)).status, 200);
  assert.equal((await call("POST", `/expenses/${id}/submit`, undefined, alice)).status, 200);
  assert.equal((await call("PATCH", `/expenses/${id}`, { description: "Taxi" }, alice)).status, 409);
  assert.equal((await call("DELETE", `/expenses/${id}`, undefined, alice)).status, 409);
});

test("Expense: over 25 euros needs a receipt to be sent in; only the owner sends it in", async () => {
  const cc = await centre();
  const id = (await call("POST", "/expenses", expense(cc, 40), alice)).body.id;
  assert.equal((await call("POST", `/expenses/${id}/submit`, undefined, bob)).status, 403);
  assert.equal((await call("POST", `/expenses/${id}/submit`, undefined, alice)).status, 409);
  assert.equal((await call("GET", `/expenses/${id}`)).body.status, "draft");
});

test("Expense: a manager never approves their own, approval records the approver and keeps the budget", async () => {
  const cc = await centre(30);
  const own = (await call("POST", "/expenses", expense(cc, 10), manager)).body.id;
  await call("POST", `/expenses/${own}/submit`, undefined, manager);
  assert.equal((await call("POST", `/expenses/${own}/approve`, undefined, manager)).status, 403);

  const a = (await call("POST", "/expenses", expense(cc, 20), alice)).body.id;
  await call("POST", `/expenses/${a}/submit`, undefined, alice);
  const ok = await call("POST", `/expenses/${a}/approve`, undefined, manager);
  assert.equal(ok.status, 200);
  assert.equal(ok.body.status, "approved");
  assert.equal(ok.body.approvedBy, "mona");

  const b = (await call("POST", "/expenses", expense(cc, 15), alice)).body.id;
  await call("POST", `/expenses/${b}/submit`, undefined, alice);
  assert.equal((await call("POST", `/expenses/${b}/approve`, undefined, manager)).status, 409);
  assert.equal((await call("GET", `/expenses/${b}`)).body.status, "submitted");
});

test("Expense: a rejected expense is reopened by its owner only", async () => {
  const cc = await centre();
  const id = (await call("POST", "/expenses", expense(cc), alice)).body.id;
  await call("POST", `/expenses/${id}/submit`, undefined, alice);
  assert.equal((await call("POST", `/expenses/${id}/reject`, undefined, manager)).status, 200);
  assert.equal((await call("POST", `/expenses/${id}/reopen`, undefined, bob)).status, 403);
  const r = await call("POST", `/expenses/${id}/reopen`, undefined, alice);
  assert.equal(r.status, 200);
  assert.equal(r.body.status, "draft");
});
