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
const COORD = { "x-user-id": "boss", "x-user-role": "coordinator" };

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
  await db.$client.exec('TRUNCATE "signups", "shifts", "volunteers" CASCADE');
});

export async function call(method: string, path: string, body?: unknown, headers: Record<string, string> = COORD): Promise<{ status: number; body: any }> {
  const h: Record<string, string> = { ...headers };
  if (body !== undefined) h["content-type"] = "application/json";
  const r = await fetch(base + path, { method, headers: h, body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await r.text();
  return { status: r.status, body: text ? JSON.parse(text) : undefined };
}

test("Shift: the app starts with its hooks loaded", async () => {
  assert.equal((await call("GET", "/shifts")).status, 200);
});

test("Shift: a new shift can't start in the past", async () => {
  const r = await call("POST", "/shifts", { title: "Sorting", startsAt: "2020-01-01T09:00:00Z", endsAt: "2020-01-01T12:00:00Z", cap: 3 });
  assert.equal(r.status, 400);
});

test("Shift: a shift longer than 12 hours is refused", async () => {
  const r = await call("POST", "/shifts", { title: "Sorting", startsAt: "2031-05-03T06:00:00Z", endsAt: "2031-05-03T18:00:01Z", cap: 3 });
  assert.equal(r.status, 400);
  const ok = await call("POST", "/shifts", { title: "Sorting", startsAt: "2031-05-03T06:00:00Z", endsAt: "2031-05-03T18:00:00Z", cap: 3 });
  assert.equal(ok.status, 201);
});

test("Shift: times and cap are locked by sign-ups; cancel frees every spot", async () => {
  const s = await call("POST", "/shifts", { title: "Van", startsAt: "2031-05-03T09:00:00Z", endsAt: "2031-05-03T12:00:00Z", cap: 3 });
  const v1 = await call("POST", "/volunteers", { fullName: "Ann Lee", phone: "+44 20 7946 0000", userName: "ann" });
  const v2 = await call("POST", "/volunteers", { fullName: "Bo Ray", phone: "+44 20 7946 0001", userName: "bo" });
  assert.equal((await call("POST", "/signups", { shiftId: s.body.id, volunteerId: v1.body.id })).status, 201);
  assert.equal((await call("POST", "/signups", { shiftId: s.body.id, volunteerId: v2.body.id })).status, 201);
  const got = await call("GET", `/shifts/${s.body.id}`);
  assert.equal(got.body.filled, 2);
  assert.equal(got.body.spotsLeft, 1);
  assert.equal((await call("PATCH", `/shifts/${s.body.id}`, { startsAt: "2031-05-03T08:00:00Z" })).status, 409);
  assert.equal((await call("PATCH", `/shifts/${s.body.id}`, { cap: 1 })).status, 409);
  const up = await call("PATCH", `/shifts/${s.body.id}`, { cap: 5 });
  assert.equal(up.status, 200);
  assert.equal(up.body.spotsLeft, 3);
  const c = await call("POST", `/shifts/${s.body.id}/cancel`);
  assert.equal(c.status, 200);
  assert.equal(c.body.status, "cancelled");
  assert.equal(c.body.filled, 0);
  const list = await call("GET", `/signups?shiftId=${s.body.id}&status=confirmed`);
  assert.equal(list.body.length, 0);
  assert.equal((await call("PATCH", `/shifts/${s.body.id}`, { title: "Van run" })).status, 409);
});
