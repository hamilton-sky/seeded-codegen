// Hand-written tests for Expense's hooks (beforeCreate, beforeUpdate, beforeDelete, submit). seeded-codegen wrote this file once and never touches it
// again; the gate runs it (npm test). The generated tests in test/app.test.ts only assert what no hook can change
// (hookSets: approvedBy): pin here what your hooks do.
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
const ANN = { "x-user-id": "ann" };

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

/** Calls the app with optional headers and reads the JSON answer. */
export async function call(method: string, path: string, body?: unknown, headers: Record<string, string> = {}): Promise<{ status: number; body: any }> {
  const r = await fetch(base + path, {
    method,
    headers: body === undefined ? headers : { ...headers, "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await r.text();
  return { status: r.status, body: text ? JSON.parse(text) : undefined };
}

/** A cost centre for the expenses to hang off. */
async function centre(): Promise<string> {
  const r = await call("POST", "/cost-centres", { code: "CC-200", name: "Ops", budget: 100000 }, FINANCE);
  assert.equal(r.status, 201);
  return r.body.id;
}

function expense(costCentreId: string, over: Record<string, unknown> = {}) {
  return { description: "Train to client", category: "travel", amount: 20, spentOn: "2026-01-10", costCentreId, ...over };
}

test("Expense: the app starts with its hooks loaded", async () => {
  assert.equal((await call("GET", "/expenses")).status, 200);
});

test("Expense: an amount is whole cents", async () => {
  const c = await centre();
  const r = await call("POST", "/expenses", expense(c, { amount: 12.345 }), ANN);
  assert.equal(r.status, 400);
  const ok = await call("POST", "/expenses", expense(c, { amount: 12.34 }), ANN);
  assert.equal(ok.status, 201);
});

test("Expense: the day spent may not be in the future", async () => {
  const c = await centre();
  const r = await call("POST", "/expenses", expense(c, { spentOn: "2999-01-01" }), ANN);
  assert.equal(r.status, 400);
  assert.match(r.body.error, /future/);
});

test("Expense: sending in an expense over 25 euros needs a receipt", async () => {
  const c = await centre();
  const big = await call("POST", "/expenses", expense(c, { amount: 30 }), ANN);
  assert.equal(big.status, 201);
  const refused = await call("POST", `/expenses/${big.body.id}/submit`, undefined, ANN);
  assert.equal(refused.status, 409);
  assert.match(refused.body.error, /receipt/);

  const small = await call("POST", "/expenses", expense(c, { amount: 20 }), ANN);
  const sent = await call("POST", `/expenses/${small.body.id}/submit`, undefined, ANN);
  assert.equal(sent.status, 200);
  assert.equal(sent.body.status, "submitted");
});

test("Expense: only a draft can be changed or deleted", async () => {
  const c = await centre();
  const made = await call("POST", "/expenses", expense(c), ANN);
  assert.equal((await call("POST", `/expenses/${made.body.id}/submit`, undefined, ANN)).status, 200);

  const edit = await call("PATCH", `/expenses/${made.body.id}`, { amount: 21 }, ANN);
  assert.equal(edit.status, 409);
  const del = await call("DELETE", `/expenses/${made.body.id}`, undefined, ANN);
  assert.equal(del.status, 409);
});
