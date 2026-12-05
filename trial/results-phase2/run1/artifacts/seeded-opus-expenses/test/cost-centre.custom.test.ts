// Hand-written tests for CostCentre's hooks (beforeCreate, beforeUpdate).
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

/** Calls the app and reads the JSON answer. */
export async function call(method: string, path: string, body?: unknown, headers: Record<string, string> = {}): Promise<{ status: number; body: unknown }> {
  const h: Record<string, string> = { ...headers };
  if (body !== undefined) h["content-type"] = "application/json";
  const r = await fetch(base + path, { method, headers: h, body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await r.text();
  return { status: r.status, body: text ? JSON.parse(text) : undefined };
}

test("CostCentre: the app starts with its hooks loaded", async () => {
  assert.equal((await call("GET", "/cost-centres")).status, 200);
});

test("CostCentre: a code like CC-104 is taken", async () => {
  const r = await call("POST", "/cost-centres", { code: "CC-104", name: "Travel", budget: 1000 }, FINANCE);
  assert.equal(r.status, 201);
});

test("CostCentre: a code not like CC-104 is refused on create and update", async () => {
  assert.equal((await call("POST", "/cost-centres", { code: "cc-104", name: "Travel", budget: 1000 }, FINANCE)).status, 400);
  assert.equal((await call("POST", "/cost-centres", { code: "CC1045", name: "Travel", budget: 1000 }, FINANCE)).status, 400);
  const ok = await call("POST", "/cost-centres", { code: "CC-105", name: "Meals", budget: 1000 }, FINANCE);
  const id = (ok.body as { id: string }).id;
  assert.equal((await call("PATCH", `/cost-centres/${id}`, { code: "C-1055" }, FINANCE)).status, 400);
});
