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
  await db.$client.exec("TRUNCATE \"expenses\", \"cost_centres\" CASCADE");
});

const ann = { "x-user-id": "ann" };
const bob = { "x-user-id": "bob" };
const boss = { "x-user-id": "boss", "x-user-role": "manager" };
const finance = { "x-user-id": "fin", "x-user-role": "finance" };

export async function call(method: string, path: string, body?: unknown, headers: Record<string, string> = {}): Promise<{ status: number; body: any }> {
  const r = await fetch(base + path, { method, headers: { ...headers, ...(body === undefined ? {} : { "content-type": "application/json" }) }, body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await r.text();
  return { status: r.status, body: text ? JSON.parse(text) : undefined };
}

async function centre(budget = 1000): Promise<string> {
  const r = await call("POST", "/cost-centres", { code: "CC-104", name: "Ops", budget }, finance);
  assert.equal(r.status, 201);
  return r.body.id;
}

async function expense(costCentreId: string, amount: number, who = ann): Promise<any> {
  const r = await call("POST", "/expenses", { costCentreId, description: "Taxi", category: "travel", amount, spentOn: "2025-01-10" }, who);
  assert.equal(r.status, 201, JSON.stringify(r.body));
  return r.body;
}

test("Expense: the app starts with its hooks loaded", async () => {
  assert.equal((await call("GET", "/expenses")).status, 200);
});

test("Expense: belongs to whoever filed it; a day in the future and extra decimals are refused", async () => {
  const cc = await centre();
  const e = await expense(cc, 12.5);
  assert.equal(e.claimantId, "ann");
  assert.equal(e.approvedBy ?? null, null);
  const future = await call("POST", "/expenses", { costCentreId: cc, description: "Taxi", category: "travel", amount: 10, spentOn: "2999-01-01" }, ann);
  assert.equal(future.status, 400);
  const decimals = await call("POST", "/expenses", { costCentreId: cc, description: "Taxi", category: "travel", amount: 12.345, spentOn: "2025-01-01" }, ann);
  assert.equal(decimals.status, 400);
});

test("Expense: only the owner changes or deletes, only while draft", async () => {
  const cc = await centre();
  const e = await expense(cc, 10);
  assert.equal((await call("PATCH", `/expenses/${e.id}`, { description: "Bus" }, bob)).status, 403);
  assert.equal((await call("DELETE", `/expenses/${e.id}`, undefined, bob)).status, 403);
  assert.equal((await call("PATCH", `/expenses/${e.id}`, { description: "Bus" }, ann)).status, 200);
  assert.equal((await call("POST", `/expenses/${e.id}/submit`, undefined, ann)).status, 200);
  assert.equal((await call("PATCH", `/expenses/${e.id}`, { description: "Tram" }, ann)).status, 409);
  assert.equal((await call("DELETE", `/expenses/${e.id}`, undefined, ann)).status, 409);
});

test("Expense: over 25 euros needs a receipt to be sent in; only the owner sends in", async () => {
  const cc = await centre();
  const e = await expense(cc, 30);
  assert.equal((await call("POST", `/expenses/${e.id}/submit`, undefined, bob)).status, 403);
  assert.equal((await call("POST", `/expenses/${e.id}/submit`, undefined, ann)).status, 409);
  assert.equal((await call("GET", `/expenses/${e.id}`, undefined, ann)).body.status, "draft");
});

test("Expense: a manager approves, not their own, and remembers who", async () => {
  const cc = await centre();
  const own = await expense(cc, 10, boss);
  assert.equal((await call("POST", `/expenses/${own.id}/submit`, undefined, boss)).status, 200);
  assert.equal((await call("POST", `/expenses/${own.id}/approve`, undefined, boss)).status, 403);
  const e = await expense(cc, 10);
  await call("POST", `/expenses/${e.id}/submit`, undefined, ann);
  const r = await call("POST", `/expenses/${e.id}/approve`, undefined, boss);
  assert.equal(r.status, 200);
  assert.equal(r.body.status, "approved");
  assert.equal(r.body.approvedBy, "boss");
});

test("Expense: approving may not take the cost centre over budget", async () => {
  const cc = await centre(20);
  const a = await expense(cc, 15);
  const b = await expense(cc, 10);
  await call("POST", `/expenses/${a.id}/submit`, undefined, ann);
  await call("POST", `/expenses/${b.id}/submit`, undefined, ann);
  assert.equal((await call("POST", `/expenses/${a.id}/approve`, undefined, boss)).status, 200);
  assert.equal((await call("POST", `/expenses/${b.id}/approve`, undefined, boss)).status, 409);
  assert.equal((await call("GET", `/expenses/${b.id}`, undefined, ann)).body.status, "submitted");
});

test("Expense: a rejected expense is reopened by its owner as a draft", async () => {
  const cc = await centre();
  const e = await expense(cc, 10);
  await call("POST", `/expenses/${e.id}/submit`, undefined, ann);
  assert.equal((await call("POST", `/expenses/${e.id}/reject`, undefined, boss)).status, 200);
  assert.equal((await call("POST", `/expenses/${e.id}/reopen`, undefined, bob)).status, 403);
  const r = await call("POST", `/expenses/${e.id}/reopen`, undefined, ann);
  assert.equal(r.status, 200);
  assert.equal(r.body.status, "draft");
});
