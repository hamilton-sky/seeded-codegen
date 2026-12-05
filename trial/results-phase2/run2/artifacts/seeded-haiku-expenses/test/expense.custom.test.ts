// Hand-written tests for Expense's hooks (beforeCreate, beforeUpdate, beforeDelete) and its submit effect.
// seeded-codegen wrote this file once and never touches it again; the gate runs it (npm test). The generated tests in
// test/app.test.ts only assert what no hook can change (every server-set and defaulted field is treated as hook-settable,
// because hookSets is absent): pin here what your hooks do.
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
  await db.$client.exec("TRUNCATE \"expenses\", \"cost_centres\" CASCADE");
});

/** Calls the app and reads the JSON answer. */
export async function call(method: string, path: string, body?: unknown, headers: Record<string, string> = {}): Promise<{ status: number; body: any }> {
  const r = await fetch(base + path, {
    method,
    headers: body === undefined ? headers : { "content-type": "application/json", ...headers },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await r.text();
  return { status: r.status, body: text ? JSON.parse(text) : undefined };
}

async function centre(budget = 1000): Promise<string> {
  const r = await call("POST", "/cost-centres", { code: "CC-104", name: "Ops", budget }, FINANCE);
  return r.body.id;
}

function expense(costCentreId: string, over: Record<string, unknown> = {}) {
  return { description: "Train to client", category: "travel", amount: 20, spentOn: "2020-01-15", costCentreId, ...over };
}

test("Expense: the app starts with its hooks loaded", async () => {
  assert.equal((await call("GET", "/expenses")).status, 200);
});

test("Expense: an amount with more than two decimals is refused on create", async () => {
  const c = await centre();
  const r = await call("POST", "/expenses", expense(c, { amount: 12.345 }), ANN);
  assert.equal(r.status, 400);
  assert.match(r.body.error, /2 decimals/);
});

test("Expense: a day in the future is refused on create", async () => {
  const c = await centre();
  const r = await call("POST", "/expenses", expense(c, { spentOn: "2999-01-01" }), ANN);
  assert.equal(r.status, 400);
  assert.match(r.body.error, /future/);
});

test("Expense: an expense over 25 EUR without a receipt cannot be sent in", async () => {
  const c = await centre();
  const made = await call("POST", "/expenses", expense(c, { amount: 30 }), ANN);
  assert.equal(made.status, 201);
  const r = await call("POST", `/expenses/${made.body.id}/submit`, undefined, ANN);
  assert.equal(r.status, 409);
  assert.match(r.body.error, /receipt/);
  assert.equal((await call("GET", `/expenses/${made.body.id}`)).body.status, "draft");
});

test("Expense: an expense of 25 EUR or less can be sent in without a receipt", async () => {
  const c = await centre();
  const made = await call("POST", "/expenses", expense(c, { amount: 25 }), ANN);
  const r = await call("POST", `/expenses/${made.body.id}/submit`, undefined, ANN);
  assert.equal(r.status, 200);
  assert.equal(r.body.status, "submitted");
});

test("Expense: a submitted expense can no longer be changed", async () => {
  const c = await centre();
  const made = await call("POST", "/expenses", expense(c), ANN);
  await call("POST", `/expenses/${made.body.id}/submit`, undefined, ANN);
  const r = await call("PATCH", `/expenses/${made.body.id}`, { notes: "late edit" }, ANN);
  assert.equal(r.status, 409);
  assert.match(r.body.error, /draft/);
});

test("Expense: a submitted expense cannot be deleted", async () => {
  const c = await centre();
  const made = await call("POST", "/expenses", expense(c), ANN);
  await call("POST", `/expenses/${made.body.id}/submit`, undefined, ANN);
  const r = await call("DELETE", `/expenses/${made.body.id}`, undefined, ANN);
  assert.equal(r.status, 409);
});

test("Expense: a draft can be changed and deleted by its owner", async () => {
  const c = await centre();
  const made = await call("POST", "/expenses", expense(c), ANN);
  const edited = await call("PATCH", `/expenses/${made.body.id}`, { notes: "fixed" }, ANN);
  assert.equal(edited.status, 200);
  const gone = await call("DELETE", `/expenses/${made.body.id}`, undefined, ANN);
  assert.equal(gone.status, 204);
});
