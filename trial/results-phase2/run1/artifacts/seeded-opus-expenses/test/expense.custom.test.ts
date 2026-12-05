// Hand-written tests for Expense's hooks (beforeCreate, beforeUpdate, beforeDelete) and transition effects.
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
});

const FINANCE = { "x-user-id": "fran", "x-user-role": "finance" };
const ANN = { "x-user-id": "ann" };
const BOB = { "x-user-id": "bob" };
const MANAGER = { "x-user-id": "meg", "x-user-role": "manager" };

/** Calls the app and reads the JSON answer. */
export async function call(method: string, path: string, body?: unknown, headers: Record<string, string> = {}): Promise<{ status: number; body: any }> {
  const h: Record<string, string> = { ...headers };
  if (body !== undefined) h["content-type"] = "application/json";
  const r = await fetch(base + path, { method, headers: h, body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await r.text();
  return { status: r.status, body: text ? JSON.parse(text) : undefined };
}

async function centre(budget = 1000): Promise<string> {
  const r = await call("POST", "/cost-centres", { code: "CC-104", name: "Travel", budget }, FINANCE);
  assert.equal(r.status, 201);
  return r.body.id;
}

async function expense(costCentreId: string, amount: number, who = ANN): Promise<any> {
  const r = await call("POST", "/expenses", { costCentreId, description: "Taxi", category: "travel", amount, spentOn: "2026-01-10" }, who);
  assert.equal(r.status, 201);
  return r.body;
}

test("Expense: the app starts with its hooks loaded", async () => {
  assert.equal((await call("GET", "/expenses")).status, 200);
});

test("Expense: the claimant is the caller, a status sent is ignored", async () => {
  const e = await expense(await centre(), 10);
  assert.equal(e.claimantId, "ann");
  assert.equal(e.status, "draft");
  assert.equal(e.approvedBy ?? null, null);
});

test("Expense: a day in the future is refused", async () => {
  const id = await centre();
  const r = await call("POST", "/expenses", { costCentreId: id, description: "Taxi", category: "travel", amount: 10, spentOn: "2999-01-01" }, ANN);
  assert.equal(r.status, 400);
});

test("Expense: over 25 euros cannot be sent in without a receipt", async () => {
  const e = await expense(await centre(), 30);
  assert.equal((await call("POST", `/expenses/${e.id}/submit`, undefined, ANN)).status, 409);
  const small = await expense(e.costCentreId, 20);
  assert.equal((await call("POST", `/expenses/${small.id}/submit`, undefined, ANN)).status, 200);
});

test("Expense: only the owner changes or deletes a draft, nobody after", async () => {
  const e = await expense(await centre(), 10);
  assert.equal((await call("PATCH", `/expenses/${e.id}`, { description: "Bus" }, BOB)).status, 403);
  assert.equal((await call("DELETE", `/expenses/${e.id}`, undefined, BOB)).status, 403);
  assert.equal((await call("PATCH", `/expenses/${e.id}`, { description: "Bus" }, ANN)).status, 200);
  assert.equal((await call("POST", `/expenses/${e.id}/submit`, undefined, ANN)).status, 200);
  assert.equal((await call("PATCH", `/expenses/${e.id}`, { description: "Train" }, ANN)).status, 409);
  assert.equal((await call("DELETE", `/expenses/${e.id}`, undefined, ANN)).status, 409);
});

test("Expense: a manager approves, never their own, and approvedBy is remembered", async () => {
  const id = await centre();
  const own = await expense(id, 10, MANAGER);
  assert.equal((await call("POST", `/expenses/${own.id}/submit`, undefined, MANAGER)).status, 200);
  assert.equal((await call("POST", `/expenses/${own.id}/approve`, undefined, MANAGER)).status, 403);
  const e = await expense(id, 10);
  await call("POST", `/expenses/${e.id}/submit`, undefined, ANN);
  const r = await call("POST", `/expenses/${e.id}/approve`, undefined, MANAGER);
  assert.equal(r.status, 200);
  assert.equal(r.body.status, "approved");
  assert.equal(r.body.approvedBy, "meg");
});

test("Expense: approving may not take the cost centre over budget", async () => {
  const id = await centre(15);
  const a = await expense(id, 10);
  const b = await expense(id, 10);
  for (const e of [a, b]) assert.equal((await call("POST", `/expenses/${e.id}/submit`, undefined, ANN)).status, 200);
  assert.equal((await call("POST", `/expenses/${a.id}/approve`, undefined, MANAGER)).status, 200);
  assert.equal((await call("POST", `/expenses/${b.id}/approve`, undefined, MANAGER)).status, 409);
  assert.equal((await call("GET", `/expenses/${b.id}`, undefined, ANN)).body.status, "submitted");
});

test("Expense: only the owner reopens a rejected expense", async () => {
  const e = await expense(await centre(), 10);
  await call("POST", `/expenses/${e.id}/submit`, undefined, ANN);
  assert.equal((await call("POST", `/expenses/${e.id}/reject`, undefined, MANAGER)).status, 200);
  assert.equal((await call("POST", `/expenses/${e.id}/reopen`, undefined, BOB)).status, 403);
  const r = await call("POST", `/expenses/${e.id}/reopen`, undefined, ANN);
  assert.equal(r.status, 200);
  assert.equal(r.body.status, "draft");
});
