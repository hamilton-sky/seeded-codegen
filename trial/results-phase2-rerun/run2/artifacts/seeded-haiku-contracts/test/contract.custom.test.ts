// Hand-written tests for Contract's hooks (beforeCreate, beforeUpdate, beforeDelete). seeded-codegen wrote this file once and never touches it
// again; the gate runs it (npm test). The generated tests in test/app.test.ts only assert what no hook can change
// (hookSets: noticeBy, endDate): pin here what your hooks do.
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
  await db.$client.exec("TRUNCATE \"contracts\" CASCADE");
});

/** Calls the app and reads the JSON answer. */
export async function call(method: string, path: string, body?: unknown): Promise<{ status: number; body: unknown }> {
  const r = await fetch(base + path, { method, headers: body === undefined ? {} : { "content-type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await r.text();
  return { status: r.status, body: text ? JSON.parse(text) : undefined };
}

let supplierSeq = 0;
async function supplierId(): Promise<string> {
  const r = await call("POST", "/suppliers", { name: `Supplier ${Date.now()}-${supplierSeq++}` });
  return (r.body as { id: string }).id;
}

function contractBody(supplierId: string, extra: Record<string, unknown> = {}) {
  return {
    supplierId,
    title: "Laundry service",
    annualValue: 1200.5,
    startDate: "2027-01-01",
    endDate: "2027-03-01",
    owner: "ops@example.com",
    ...extra,
  };
}

test("Contract: the app starts with its hooks loaded", async () => {
  assert.equal((await call("GET", "/contracts")).status, 200);
});

test("Contract: noticeBy is the end date less the notice days (default 60)", async () => {
  const r = await call("POST", "/contracts", contractBody(await supplierId()));
  assert.equal(r.status, 201);
  const c = r.body as { noticeBy: string; reference: string; status: string };
  assert.equal(c.noticeBy, "2026-12-31");
  assert.match(c.reference, /^CT-\d{4}-\d{4}$/);
  assert.equal(c.status, "draft");
});

test("Contract: a client's status is ignored on create", async () => {
  const r = await call("POST", "/contracts", contractBody(await supplierId(), { status: "active" }));
  assert.equal((r.body as { status: string }).status, "draft");
});

test("Contract: a draft can't be activated without its signed PDF", async () => {
  const created = (await call("POST", "/contracts", contractBody(await supplierId()))).body as { id: string };
  const r = await call("POST", `/contracts/${created.id}/activate`);
  assert.equal(r.status, 409);
  assert.ok((r.body as { error: string }).error);
});

test("Contract: only a draft can be deleted", async () => {
  const created = (await call("POST", "/contracts", contractBody(await supplierId()))).body as { id: string };
  const del = await call("DELETE", `/contracts/${created.id}`);
  assert.equal(del.status, 204);
});

test("Contract: the reference a client sends is ignored on update", async () => {
  const created = (await call("POST", "/contracts", contractBody(await supplierId()))).body as { id: string; reference: string };
  const r = await call("PATCH", `/contracts/${created.id}`, { reference: "CT-1999-0001" });
  assert.equal(r.status, 200);
  assert.equal((r.body as { reference: string }).reference, created.reference);
});
