// Hand-written tests for WorkOrder's hooks and transition effects.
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
let n = 0;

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

type Who = { id: string; role?: string } | undefined;

/** Calls the app and reads the JSON answer. */
export async function call(method: string, path: string, body?: unknown, who?: Who): Promise<{ status: number; body: any }> {
  const headers: Record<string, string> = {};
  if (body !== undefined) headers["content-type"] = "application/json";
  if (who) {
    headers["x-user-id"] = who.id;
    if (who.role) headers["x-user-role"] = who.role;
  }
  const r = await fetch(base + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await r.text();
  return { status: r.status, body: text ? JSON.parse(text) : undefined };
}

const ann: Who = { id: "ann" };
const tom: Who = { id: "tom", role: "technician" };
const tia: Who = { id: "tia", role: "technician" };
const sue: Who = { id: "sue", role: "supervisor" };

async function newOrder(priority?: string): Promise<any> {
  const loc = await call("POST", "/locations", { name: `Room ${++n}-${Date.now()}`, floor: 1 }, sue);
  assert.equal(loc.status, 201);
  const body: Record<string, unknown> = { title: "Broken radiator", locationId: loc.body.id };
  if (priority) body.priority = priority;
  const r = await call("POST", "/work-orders", body, ann);
  assert.equal(r.status, 201);
  return r.body;
}

const hoursBetween = (a: string, b: string) => (Date.parse(b) - Date.parse(a)) / 3600_000;

test("WorkOrder: the app starts with its hooks loaded", async () => {
  assert.equal((await call("GET", "/work-orders")).status, 200);
});

test("WorkOrder: due time follows urgency", async () => {
  const u = await newOrder("urgent");
  assert.ok(Math.abs(hoursBetween(u.createdAt, u.dueBy) - 4) < 0.1);
  const d = await newOrder();
  assert.ok(Math.abs(hoursBetween(d.createdAt, d.dueBy) - 72) < 0.1);
  const l = await newOrder("low");
  assert.ok(Math.abs(hoursBetween(l.createdAt, l.dueBy) - 240) < 0.1);
  assert.equal(d.assigneeId, null);
  assert.equal(d.closedAt, null);
});

test("WorkOrder: take sets the assignee, release clears it", async () => {
  const w = await newOrder();
  const t = await call("POST", `/work-orders/${w.id}/take`, undefined, tom);
  assert.equal(t.status, 200);
  assert.equal(t.body.assigneeId, "tom");
  assert.equal((await call("POST", `/work-orders/${w.id}/release`, undefined, tia)).status, 403);
  const r = await call("POST", `/work-orders/${w.id}/release`, undefined, tom);
  assert.equal(r.status, 200);
  assert.equal(r.body.status, "reported");
  assert.equal(r.body.assigneeId, null);
});

test("WorkOrder: only the assignee works on it; finish records the time", async () => {
  const w = await newOrder();
  await call("POST", `/work-orders/${w.id}/take`, undefined, tom);
  assert.equal((await call("POST", `/work-orders/${w.id}/start`, undefined, tia)).status, 403);
  assert.equal((await call("POST", `/work-orders/${w.id}/start`, undefined, tom)).status, 200);
  assert.equal((await call("POST", `/work-orders/${w.id}/hold`, undefined, tom)).status, 200);
  assert.equal((await call("POST", `/work-orders/${w.id}/resume`, undefined, tom)).status, 200);
  const f = await call("POST", `/work-orders/${w.id}/finish`, undefined, tom);
  assert.equal(f.status, 200);
  assert.equal(f.body.status, "done");
  assert.equal(typeof f.body.closedAt, "string");
  assert.equal((await call("POST", `/work-orders/${w.id}/cancel`, undefined, sue)).status, 409);
});

test("WorkOrder: the reporter cancels only while nobody has taken it", async () => {
  const w = await newOrder();
  await call("POST", `/work-orders/${w.id}/take`, undefined, tom);
  assert.equal((await call("POST", `/work-orders/${w.id}/cancel`, undefined, ann)).status, 409);
  assert.equal((await call("POST", `/work-orders/${w.id}/cancel`, undefined, sue)).status, 200);
  const w2 = await newOrder();
  const c = await call("POST", `/work-orders/${w2.id}/cancel`, undefined, ann);
  assert.equal(c.status, 200);
  assert.equal(c.body.status, "cancelled");
});

test("WorkOrder: content can be edited only until work starts", async () => {
  const w = await newOrder();
  assert.equal((await call("PATCH", `/work-orders/${w.id}`, { title: "Radiator leaking" }, ann)).status, 200);
  await call("POST", `/work-orders/${w.id}/take`, undefined, tom);
  await call("POST", `/work-orders/${w.id}/start`, undefined, tom);
  assert.equal((await call("PATCH", `/work-orders/${w.id}`, { title: "Radiator still leaking" }, sue)).status, 409);
});

test("WorkOrder: only a supervisor changes urgency, and the due time follows", async () => {
  const w = await newOrder();
  assert.equal((await call("PATCH", `/work-orders/${w.id}`, { priority: "urgent" }, ann)).status, 403);
  const r = await call("PATCH", `/work-orders/${w.id}`, { priority: "urgent" }, sue);
  assert.equal(r.status, 200);
  assert.equal(r.body.priority, "urgent");
  assert.ok(Math.abs(hoursBetween(r.body.createdAt, r.body.dueBy) - 4) < 0.1);
});
