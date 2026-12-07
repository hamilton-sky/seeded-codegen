// Hand-written tests for Expense's hooks (beforeCreate, beforeUpdate, beforeDelete) and its submit effect.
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

const FINANCE = { "x-user-id": "fin-1", "x-user-role": "finance" };
const STAFF = { "x-user-id": "emp-1" };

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

/** Calls the app with optional headers and reads the JSON answer. */
export async function call(
  method: string,
  path: string,
  body?: unknown,
  headers: Record<string, string> = {},
): Promise<{ status: number; body: unknown }> {
  const r = await fetch(base + path, {
    method,
    headers: body === undefined ? headers : { "content-type": "application/json", ...headers },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await r.text();
  return { status: r.status, body: text ? JSON.parse(text) : undefined };
}

async function centre(): Promise<string> {
  const r = await call("POST", "/cost-centres", { code: "CC-104", name: "Travel", budget: 1000 }, FINANCE);
  return (r.body as { id: string }).id;
}

function expense(costCentreId: string, over: Record<string, unknown> = {}) {
  return { description: "Train to client", category: "travel", amount: 12.5, spentOn: "2026-11-20", costCentreId, ...over };
}

test("Expense: an amount with more than two decimals is refused", async () => {
  const c = await centre();
  const r = await call("POST", "/expenses", expense(c, { amount: 12.345 }), STAFF);
  assert.equal(r.status, 400);
});

test("Expense: a day in the future is refused", async () => {
  const c = await centre();
  const r = await call("POST", "/expenses", expense(c, { spentOn: "2099-01-01" }), STAFF);
  assert.equal(r.status, 400);
});

test("Expense: an unknown cost centre is refused", async () => {
  const r = await call("POST", "/expenses", expense("no-such-centre"), STAFF);
  assert.equal(r.status, 400);
});

test("Expense: sending in an expense over 25 euros without a receipt is refused and it stays a draft", async () => {
  const c = await centre();
  const made = await call("POST", "/expenses", expense(c, { amount: 30 }), STAFF);
  assert.equal(made.status, 201);
  const id = (made.body as { id: string }).id;
  const r = await call("POST", `/expenses/${id}/submit`, undefined, STAFF);
  assert.equal(r.status, 409);
  const after = await call("GET", `/expenses/${id}`, undefined, STAFF);
  assert.equal((after.body as { status: string }).status, "draft");
});

test("Expense: a submitted expense cannot be changed", async () => {
  const c = await centre();
  const made = await call("POST", "/expenses", expense(c, { amount: 10 }), STAFF);
  const id = (made.body as { id: string }).id;
  const sent = await call("POST", `/expenses/${id}/submit`, undefined, STAFF);
  assert.equal(sent.status, 200);
  const r = await call("PATCH", `/expenses/${id}`, { notes: "changed" }, STAFF);
  assert.equal(r.status, 409);
});

test("Expense: a submitted expense cannot be deleted", async () => {
  const c = await centre();
  const made = await call("POST", "/expenses", expense(c, { amount: 10 }), STAFF);
  const id = (made.body as { id: string }).id;
  await call("POST", `/expenses/${id}/submit`, undefined, STAFF);
  const r = await call("DELETE", `/expenses/${id}`, undefined, STAFF);
  assert.equal(r.status, 409);
});
