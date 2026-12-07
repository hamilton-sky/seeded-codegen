// Hand-written tests for WorkOrder's hooks (beforeCreate, beforeUpdate). seeded-codegen wrote this file once and never touches it
// again; the gate runs it (npm test). The generated tests in test/app.test.ts only assert what no hook can change
// (hookSets: dueBy, assigneeId, closedAt): pin here what your hooks do.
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
  await db.$client.exec("TRUNCATE \"work_orders\" CASCADE");
});

/** Calls the app and reads the JSON answer. */
export async function call(method: string, path: string, body?: unknown, headers: Record<string, string> = {}): Promise<{ status: number; body: any }> {
  const h: Record<string, string> = { ...headers };
  if (body !== undefined) h["content-type"] = "application/json";
  const r = await fetch(base + path, { method, headers: h, body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await r.text();
  return { status: r.status, body: text ? JSON.parse(text) : undefined };
}

const reporter = { "x-user-id": "reporter-1", "x-user-role": "technician" };

async function newLocation(): Promise<string> {
  const r = await call("POST", "/locations", { name: `Block ${Date.now()}-${Math.random()}`, floor: 1 });
  assert.equal(r.status, 201);
  return r.body.id;
}

test("WorkOrder: the app starts with its hooks loaded", async () => {
  assert.equal((await call("GET", "/work-orders")).status, 200);
});

test("WorkOrder: an urgent report is due 4 hours after it was reported", async () => {
  const locationId = await newLocation();
  const r = await call("POST", "/work-orders", { title: "Broken door lock", priority: "urgent", locationId }, reporter);
  assert.equal(r.status, 201);
  const gap = Date.parse(r.body.dueBy) - Date.parse(r.body.createdAt);
  assert.ok(Math.abs(gap - 4 * 60 * 60 * 1000) < 60 * 1000, `due gap was ${gap} ms`);
});

test("WorkOrder: a normal report, with no priority given, is due 3 days after it was reported", async () => {
  const locationId = await newLocation();
  const r = await call("POST", "/work-orders", { title: "Flickering light", locationId }, reporter);
  assert.equal(r.status, 201);
  const gap = Date.parse(r.body.dueBy) - Date.parse(r.body.createdAt);
  assert.ok(Math.abs(gap - 3 * 24 * 60 * 60 * 1000) < 60 * 1000, `due gap was ${gap} ms`);
});
