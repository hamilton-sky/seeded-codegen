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

type User = { id: string; role?: string };

/** Calls the app and reads the JSON answer. */
export async function call(method: string, path: string, body?: unknown, user?: User): Promise<{ status: number; body: unknown }> {
  const headers: Record<string, string> = {};
  if (body !== undefined) headers["content-type"] = "application/json";
  if (user) {
    headers["x-user-id"] = user.id;
    if (user.role) headers["x-user-role"] = user.role;
  }
  const r = await fetch(base + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await r.text();
  return { status: r.status, body: text ? JSON.parse(text) : undefined };
}

const finance: User = { id: "fiona", role: "finance" };
const manager: User = { id: "max", role: "manager" };
const ann: User = { id: "ann" };
const bob: User = { id: "bob" };

const today = () => new Date().toISOString().slice(0, 10);

async function centre(budget = 1000): Promise<string> {
  const r = await call("POST", "/cost-centres", { code: "CC-104", name: "Delivery", budget }, finance);
  assert.equal(r.status, 201);
  return (r.body as { id: string }).id;
}

async function expense(costCentreId: string, user: User, extra: Record<string, unknown> = {}): Promise<Record<string, unknown>> {
  const r = await call("POST", "/expenses", { description: "Taxi", category: "travel", amount: 20, spentOn: today(), costCentreId, ...extra }, user);
  assert.equal(r.status, 201, JSON.stringify(r.body));
  return r.body as Record<string, unknown>;
}

test("Expense: the app starts with its hooks loaded", async () => {
  assert.equal((await call("GET", "/expenses")).status, 200);
});

test("Expense: an expense belongs to whoever filed it", async () => {
  const c = await centre();
  const e = await expense(c, ann, { claimantId: "someone-else" });
  assert.equal(e.claimantId, "ann");
  assert.equal(e.approvedBy, null);
  assert.equal(e.status, "draft");
});

test("Expense: a day in the future is refused", async () => {
  const c = await centre();
  const tomorrow = new Date(Date.now() + 2 * 86400000).toISOString().slice(0, 10);
  const r = await call("POST", "/expenses", { description: "Taxi", category: "travel", amount: 20, spentOn: tomorrow, costCentreId: c }, ann);
  assert.equal(r.status, 400);
});

test("Expense: an amount with more than two decimals is refused", async () => {
  const c = await centre();
  const r = await call("POST", "/expenses", { description: "Taxi", category: "travel", amount: 12.345, spentOn: today(), costCentreId: c }, ann);
  assert.equal(r.status, 400);
  const ok = await call("POST", "/expenses", { description: "Taxi", category: "travel", amount: 12.35, spentOn: today(), costCentreId: c }, ann);
  assert.equal(ok.status, 201);
});

test("Expense: an unknown cost centre is refused", async () => {
  const r = await call("POST", "/expenses", { description: "Taxi", category: "travel", amount: 20, spentOn: today(), costCentreId: "nope" }, ann);
  assert.equal(r.status, 400);
});

test("Expense: only the owner changes or deletes, and only a draft", async () => {
  const c = await centre();
  const e = await expense(c, ann);
  assert.equal((await call("PATCH", `/expenses/${e.id}`, { description: "Train" }, bob)).status, 403);
  assert.equal((await call("DELETE", `/expenses/${e.id}`, undefined, bob)).status, 403);
  assert.equal((await call("PATCH", `/expenses/${e.id}`, { description: "Train" }, ann)).status, 200);
  assert.equal((await call("POST", `/expenses/${e.id}/submit`, undefined, ann)).status, 200);
  assert.equal((await call("PATCH", `/expenses/${e.id}`, { description: "Bus" }, ann)).status, 409);
  assert.equal((await call("DELETE", `/expenses/${e.id}`, undefined, ann)).status, 409);
});

test("Expense: over 25 euros can't be sent in without a receipt", async () => {
  const c = await centre();
  const e = await expense(c, ann, { amount: 30 });
  const r = await call("POST", `/expenses/${e.id}/submit`, undefined, ann);
  assert.equal(r.status, 409);
  const got = await call("GET", `/expenses/${e.id}`);
  assert.equal((got.body as { status: string }).status, "draft");
});

test("Expense: only the owner sends it in", async () => {
  const c = await centre();
  const e = await expense(c, ann);
  assert.equal((await call("POST", `/expenses/${e.id}/submit`, undefined, bob)).status, 403);
});

test("Expense: a manager can't approve their own expense; approving remembers who", async () => {
  const c = await centre();
  const own = await expense(c, manager);
  assert.equal((await call("POST", `/expenses/${own.id}/submit`, undefined, manager)).status, 200);
  assert.equal((await call("POST", `/expenses/${own.id}/approve`, undefined, manager)).status, 403);

  const e = await expense(c, ann);
  await call("POST", `/expenses/${e.id}/submit`, undefined, ann);
  const r = await call("POST", `/expenses/${e.id}/approve`, undefined, manager);
  assert.equal(r.status, 200);
  assert.equal((r.body as { approvedBy: string }).approvedBy, "max");
  assert.equal((r.body as { status: string }).status, "approved");
});

test("Expense: approving may not take the cost centre over budget", async () => {
  const c = await centre(30);
  const a = await expense(c, ann, { amount: 20 });
  const b = await expense(c, ann, { amount: 15 });
  await call("POST", `/expenses/${a.id}/submit`, undefined, ann);
  await call("POST", `/expenses/${b.id}/submit`, undefined, ann);
  assert.equal((await call("POST", `/expenses/${a.id}/approve`, undefined, manager)).status, 200);
  assert.equal((await call("POST", `/expenses/${b.id}/approve`, undefined, manager)).status, 409);
  const got = await call("GET", `/expenses/${b.id}`);
  assert.equal((got.body as { status: string }).status, "submitted");
});

test("Expense: a rejected expense is reopened by its owner only", async () => {
  const c = await centre();
  const e = await expense(c, ann);
  await call("POST", `/expenses/${e.id}/submit`, undefined, ann);
  assert.equal((await call("POST", `/expenses/${e.id}/reject`, undefined, manager)).status, 200);
  assert.equal((await call("POST", `/expenses/${e.id}/reopen`, undefined, bob)).status, 403);
  const r = await call("POST", `/expenses/${e.id}/reopen`, undefined, ann);
  assert.equal(r.status, 200);
  assert.equal((r.body as { status: string }).status, "draft");
});
