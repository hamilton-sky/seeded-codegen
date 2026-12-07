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

async function shift(startsAt: string, endsAt: string, cap = 3): Promise<string> {
  const r = await call("POST", "/shifts", { title: "Shift", startsAt, endsAt, cap });
  assert.equal(r.status, 201);
  return r.body.id;
}

async function volunteer(userName: string): Promise<string> {
  const r = await call("POST", "/volunteers", { fullName: "Vol " + userName, phone: "+44 20 7946 0000", userName });
  assert.equal(r.status, 201);
  return r.body.id;
}

test("Signup: the app starts with its hooks loaded", async () => {
  assert.equal((await call("GET", "/signups")).status, 200);
});

test("Signup: overlapping shifts are refused, back-to-back ones are fine", async () => {
  const a = await shift("2031-05-03T09:00:00Z", "2031-05-03T12:00:00Z");
  const b = await shift("2031-05-03T11:00:00Z", "2031-05-03T13:00:00Z");
  const c = await shift("2031-05-03T12:00:00Z", "2031-05-03T14:00:00Z");
  const v = await volunteer("ann");
  assert.equal((await call("POST", "/signups", { shiftId: a, volunteerId: v })).status, 201);
  assert.equal((await call("POST", "/signups", { shiftId: b, volunteerId: v })).status, 409);
  assert.equal((await call("POST", "/signups", { shiftId: c, volunteerId: v })).status, 201);
});

test("Signup: a cancelled sign-up frees its spot and may be made again", async () => {
  const s = await shift("2031-05-04T09:00:00Z", "2031-05-04T12:00:00Z", 1);
  const v = await volunteer("bo");
  const w = await volunteer("cy");
  const first = await call("POST", "/signups", { shiftId: s, volunteerId: v });
  assert.equal(first.status, 201);
  assert.equal((await call("GET", `/shifts/${s}`)).body.spotsLeft, 0);
  assert.equal((await call("POST", "/signups", { shiftId: s, volunteerId: w })).status, 409);
  assert.equal((await call("POST", `/signups/${first.body.id}/cancel`)).status, 200);
  const after = await call("GET", `/shifts/${s}`);
  assert.equal(after.body.filled, 0);
  assert.equal(after.body.spotsLeft, 1);
  assert.equal((await call("POST", "/signups", { shiftId: s, volunteerId: v })).status, 201);
});
