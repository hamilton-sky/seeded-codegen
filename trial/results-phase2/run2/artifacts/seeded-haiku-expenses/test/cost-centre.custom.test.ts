// Hand-written tests for CostCentre's hooks (beforeCreate, beforeUpdate). seeded-codegen wrote this file once and never touches it
// again; the gate runs it (npm test). The generated tests in test/app.test.ts only assert what no hook can change
// (every server-set and defaulted field is treated as hook-settable, because hookSets is absent): pin here what your hooks do.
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

test("CostCentre: the app starts with its hooks loaded", async () => {
  assert.equal((await call("GET", "/cost-centres")).status, 200);
});

test("CostCentre: a code that is not CC-104 shape is refused on create and writes nothing", async () => {
  const r = await call("POST", "/cost-centres", { code: "CC104X", name: "Ops", budget: 1000 }, FINANCE);
  assert.equal(r.status, 400);
  assert.match(r.body.error, /CC-104/);
  assert.equal((await call("GET", "/cost-centres")).body.length, 0);
});

test("CostCentre: a code in CC-104 shape is accepted on create", async () => {
  const r = await call("POST", "/cost-centres", { code: "CC-104", name: "Ops", budget: 1000 }, FINANCE);
  assert.equal(r.status, 201);
});

test("CostCentre: a code in the wrong shape is refused on update", async () => {
  const made = await call("POST", "/cost-centres", { code: "CC-104", name: "Ops", budget: 1000 }, FINANCE);
  const r = await call("PATCH", `/cost-centres/${made.body.id}`, { code: "cc-104" }, FINANCE);
  assert.equal(r.status, 400);
  const still = await call("GET", `/cost-centres/${made.body.id}`);
  assert.equal(still.body.code, "CC-104");
});
