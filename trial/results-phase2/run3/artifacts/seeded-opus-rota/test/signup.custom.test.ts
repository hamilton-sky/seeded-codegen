// Hand-written tests for Signup's hooks (beforeCreate, afterCreate) and the cancel effect.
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
  await db.$client.exec("TRUNCATE \"signups\" CASCADE");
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

async function shift(startsAt: string, endsAt: string, cap = 2): Promise<string> {
  const r = await call("POST", "/shifts", { title: "Van driving", startsAt, endsAt, cap });
  assert.equal(r.status, 201);
  return r.body.id;
}

async function volunteer(userName: string): Promise<string> {
  const r = await call("POST", "/volunteers", { fullName: "Bo " + userName, phone: "+44 20 7946 0000", userName });
  assert.equal(r.status, 201);
  return r.body.id;
}

test("Signup: the app starts with its hooks loaded", async () => {
  assert.equal((await call("GET", "/signups")).status, 200);
});

test("Signup: signing up takes a spot, cancelling frees it", async () => {
  const s = await shift("2031-05-03T09:00:00Z", "2031-05-03T12:00:00Z", 1);
  const v = await volunteer("c1");
  const w = await volunteer("c2");
  const r = await call("POST", "/signups", { shiftId: s, volunteerId: v });
  assert.equal(r.status, 201);
  assert.equal((await call("GET", `/shifts/${s}`)).body.spotsLeft, 0);
  assert.equal((await call("POST", "/signups", { shiftId: s, volunteerId: w })).status, 409);
  assert.equal((await call("POST", `/signups/${r.body.id}/cancel`)).status, 200);
  assert.equal((await call("GET", `/shifts/${s}`)).body.spotsLeft, 1);
  assert.equal((await call("POST", "/signups", { shiftId: s, volunteerId: v })).status, 201);
});

test("Signup: the same shift twice is refused", async () => {
  const s = await shift("2031-05-03T09:00:00Z", "2031-05-03T12:00:00Z");
  const v = await volunteer("d1");
  assert.equal((await call("POST", "/signups", { shiftId: s, volunteerId: v })).status, 201);
  assert.equal((await call("POST", "/signups", { shiftId: s, volunteerId: v })).status, 409);
});

test("Signup: overlapping shifts are refused, back-to-back ones are fine", async () => {
  const a = await shift("2031-05-03T09:00:00Z", "2031-05-03T12:00:00Z");
  const b = await shift("2031-05-03T11:00:00Z", "2031-05-03T14:00:00Z");
  const c = await shift("2031-05-03T12:00:00Z", "2031-05-03T15:00:00Z");
  const v = await volunteer("e1");
  assert.equal((await call("POST", "/signups", { shiftId: a, volunteerId: v })).status, 201);
  assert.equal((await call("POST", "/signups", { shiftId: b, volunteerId: v })).status, 409);
  assert.equal((await call("POST", "/signups", { shiftId: c, volunteerId: v })).status, 201);
});

test("Signup: an unknown shift or volunteer is a 400", async () => {
  const s = await shift("2031-05-03T09:00:00Z", "2031-05-03T12:00:00Z");
  const v = await volunteer("f1");
  assert.equal((await call("POST", "/signups", { shiftId: "nope", volunteerId: v })).status, 400);
  assert.equal((await call("POST", "/signups", { shiftId: s, volunteerId: "nope" })).status, 400);
});
