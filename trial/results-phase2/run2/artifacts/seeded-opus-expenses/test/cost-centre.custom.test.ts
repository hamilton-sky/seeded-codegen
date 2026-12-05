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

const finance = { "x-user-id": "fin", "x-user-role": "finance" };

export async function call(method: string, path: string, body?: unknown, headers: Record<string, string> = {}): Promise<{ status: number; body: any }> {
  const r = await fetch(base + path, { method, headers: { ...headers, ...(body === undefined ? {} : { "content-type": "application/json" }) }, body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await r.text();
  return { status: r.status, body: text ? JSON.parse(text) : undefined };
}

test("CostCentre: the app starts with its hooks loaded", async () => {
  assert.equal((await call("GET", "/cost-centres")).status, 200);
});

test("CostCentre: a code like CC-104 is taken, others are refused", async () => {
  assert.equal((await call("POST", "/cost-centres", { code: "CC-104", name: "Ops", budget: 1000 }, finance)).status, 201);
  for (const code of ["cc-105", "C1-105", "CC-1A5", "CCC105"]) {
    const r = await call("POST", "/cost-centres", { code, name: "Bad", budget: 1 }, finance);
    assert.equal(r.status, 400, code);
  }
});

test("CostCentre: a change to a bad code is refused", async () => {
  const c = await call("POST", "/cost-centres", { code: "CC-200", name: "Ops", budget: 1000 }, finance);
  const r = await call("PATCH", `/cost-centres/${c.body.id}`, { code: "xx-200" }, finance);
  assert.equal(r.status, 400);
});
