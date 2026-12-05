// Hand-written tests for Shift's hooks (beforeCreate, beforeUpdate) and the cancel effect.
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
let seq = 0;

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
  await db.$client.exec("TRUNCATE \"shifts\" CASCADE");
});

/** Calls the app as a coordinator (or another user and role) and reads the JSON answer. */
export async function call(method: string, path: string, body?: unknown, user = "coord", role = "coordinator"): Promise<{ status: number; body: any }> {
  const headers: Record<string, string> = { "x-user-id": user };
  if (role) headers["x-user-role"] = role;
  if (body !== undefined) headers["content-type"] = "application/json";
  const r = await fetch(base + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await r.text();
  return { status: r.status, body: text ? JSON.parse(text) : undefined };
}

const shift = (over: Record<string, unknown> = {}) => ({ title: "Sorting", startsAt: "2031-05-03T09:00:00Z", endsAt: "2031-05-03T12:00:00Z", cap: 2, ...over });

async function volunteer(): Promise<string> {
  seq++;
  const r = await call("POST", "/volunteers", { fullName: `Vol ${seq}`, phone: "+44 20 7946 0000", userName: `shift-v${seq}` });
  assert.equal(r.status, 201);
  return r.body.id;
}

test("Shift: the app starts with its hooks loaded", async () => {
  assert.equal((await call("GET", "/shifts")).status, 200);
});

test("Shift: a new shift has all its spots free", async () => {
  const r = await call("POST", "/shifts", shift({ cap: 5 }));
  assert.equal(r.status, 201);
  assert.equal(r.body.filled, 0);
  assert.equal(r.body.spotsLeft, 5);
});

test("Shift: refuses a start in the past, an end before the start and more than 12 hours", async () => {
  assert.equal((await call("POST", "/shifts", shift({ startsAt: "2020-01-01T09:00:00Z", endsAt: "2020-01-01T10:00:00Z" }))).status, 400);
  assert.equal((await call("POST", "/shifts", shift({ endsAt: "2031-05-03T08:00:00Z" }))).status, 400);
  assert.equal((await call("POST", "/shifts", shift({ endsAt: "2031-05-03T21:01:00Z" }))).status, 400);
  assert.equal((await call("POST", "/shifts", shift({ endsAt: "2031-05-03T21:00:00Z" }))).status, 201);
});

test("Shift: times and a smaller cap are refused once someone signed up", async () => {
  const s = (await call("POST", "/shifts", shift())).body;
  const v1 = await volunteer();
  const v2 = await volunteer();
  assert.equal((await call("POST", "/signups", { shiftId: s.id, volunteerId: v1 })).status, 201);
  assert.equal((await call("POST", "/signups", { shiftId: s.id, volunteerId: v2 })).status, 201);
  assert.equal((await call("PATCH", `/shifts/${s.id}`, { endsAt: "2031-05-03T13:00:00Z" })).status, 409);
  assert.equal((await call("PATCH", `/shifts/${s.id}`, { cap: 1 })).status, 409);
  const r = await call("PATCH", `/shifts/${s.id}`, { cap: 4 });
  assert.equal(r.status, 200);
  assert.equal(r.body.spotsLeft, 2);
});

test("Shift: cancel cancels every sign-up, and a cancelled shift is kept as it is", async () => {
  const s = (await call("POST", "/shifts", shift())).body;
  const v = await volunteer();
  const su = (await call("POST", "/signups", { shiftId: s.id, volunteerId: v })).body;
  const r = await call("POST", `/shifts/${s.id}/cancel`);
  assert.equal(r.status, 200);
  assert.equal(r.body.status, "cancelled");
  assert.equal(r.body.filled, 0);
  assert.equal((await call("GET", `/signups/${su.id}`)).body.status, "cancelled");
  assert.equal((await call("PATCH", `/shifts/${s.id}`, { title: "Renamed" })).status, 409);
});
