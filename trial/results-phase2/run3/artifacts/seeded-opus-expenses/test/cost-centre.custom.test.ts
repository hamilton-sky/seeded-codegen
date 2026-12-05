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

/** Calls the app and reads the JSON answer. */
export async function call(method: string, path: string, body?: unknown, headers: Record<string, string> = {}): Promise<{ status: number; body: unknown }> {
  const h: Record<string, string> = { ...headers };
  if (body !== undefined) h["content-type"] = "application/json";
  const r = await fetch(base + path, { method, headers: h, body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await r.text();
  return { status: r.status, body: text ? JSON.parse(text) : undefined };
}

const finance = { "x-user-id": "fran", "x-user-role": "finance" };

test("CostCentre: the app starts with its hooks loaded", async () => {
  assert.equal((await call("GET", "/cost-centres")).status, 200);
});

test("CostCentre: a code like CC-104 is taken, others are 400", async () => {
  const ok = await call("POST", "/cost-centres", { code: "CC-104", name: "Travel", budget: 1000 }, finance);
  assert.equal(ok.status, 201);
  for (const code of ["cc-104", "C1-104", "CC_104", "CC-10A"]) {
    const r = await call("POST", "/cost-centres", { code, name: "Bad", budget: 1000 }, finance);
    assert.equal(r.status, 400, code);
  }
  const id = (ok.body as { id: string }).id;
  const p = await call("PATCH", `/cost-centres/${id}`, { code: "xx-999" }, finance);
  assert.equal(p.status, 400);
});
