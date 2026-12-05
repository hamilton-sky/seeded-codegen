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
  await db.$client.exec("TRUNCATE \"volunteers\" CASCADE");
});

const COORD = { "x-user-id": "coord", "x-user-role": "coordinator" };

/** Calls the app and reads the JSON answer. */
export async function call(method: string, path: string, body?: unknown, headers: Record<string, string> = COORD): Promise<{ status: number; body: any }> {
  const h: Record<string, string> = { ...headers };
  if (body !== undefined) h["content-type"] = "application/json";
  const r = await fetch(base + path, { method, headers: h, body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await r.text();
  return { status: r.status, body: text ? JSON.parse(text) : undefined };
}

const shiftBody = { title: "Saturday distribution", startsAt: "2031-05-03T09:00:00Z", endsAt: "2031-05-03T13:00:00Z", cap: 2 };

async function volunteer(userName: string): Promise<string> {
  const r = await call("POST", "/volunteers", { fullName: "Ann " + userName, phone: "+44 20 7946 0000", userName });
  assert.equal(r.status, 201);
  return r.body.id;
}

test("Shift: the app starts with its hooks loaded", async () => {
  assert.equal((await call("GET", "/shifts")).status, 200);
});

test("Shift: a new shift starts with every spot left", async () => {
  const r = await call("POST", "/shifts", shiftBody);
  assert.equal(r.status, 201);
  assert.equal(r.body.spotsLeft, 2);
});

test("Shift: a shift in the past is refused", async () => {
  const r = await call("POST", "/shifts", { ...shiftBody, startsAt: "2020-01-01T09:00:00Z", endsAt: "2020-01-01T10:00:00Z" });
  assert.equal(r.status, 400);
});

test("Shift: a shift longer than 12 hours is refused", async () => {
  const r = await call("POST", "/shifts", { ...shiftBody, endsAt: "2031-05-03T21:00:01Z" });
  assert.equal(r.status, 400);
  const ok = await call("POST", "/shifts", { ...shiftBody, endsAt: "2031-05-03T21:00:00Z" });
  assert.equal(ok.status, 201);
});

test("Shift: with sign-ups, times are fixed and cap can't drop below them", async () => {
  const s = (await call("POST", "/shifts", shiftBody)).body;
  const v1 = await volunteer("a1");
  const v2 = await volunteer("a2");
  assert.equal((await call("POST", "/signups", { shiftId: s.id, volunteerId: v1 })).status, 201);
  assert.equal((await call("POST", "/signups", { shiftId: s.id, volunteerId: v2 })).status, 201);
  assert.equal((await call("PATCH", `/shifts/${s.id}`, { startsAt: "2031-05-03T10:00:00Z" })).status, 409);
  assert.equal((await call("PATCH", `/shifts/${s.id}`, { cap: 1 })).status, 409);
  const r = await call("PATCH", `/shifts/${s.id}`, { cap: 5 });
  assert.equal(r.status, 200);
  assert.equal((await call("GET", `/shifts/${s.id}`)).body.spotsLeft, 3);
});

test("Shift: cancelling a shift cancels its sign-ups and freezes it", async () => {
  const s = (await call("POST", "/shifts", shiftBody)).body;
  const v1 = await volunteer("b1");
  await call("POST", "/signups", { shiftId: s.id, volunteerId: v1 });
  const r = await call("POST", `/shifts/${s.id}/cancel`);
  assert.equal(r.status, 200);
  assert.equal(r.body.status, "cancelled");
  const list = await call("GET", `/signups?shiftId=${s.id}`);
  assert.ok(list.body.every((x: any) => x.status === "cancelled"));
  assert.equal((await call("PATCH", `/shifts/${s.id}`, { title: "Changed title" })).status, 409);
});
